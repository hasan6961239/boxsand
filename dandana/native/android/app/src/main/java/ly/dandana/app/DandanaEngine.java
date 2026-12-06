package ly.dandana.app;

import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.ForwardingSimpleBasePlayer;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Native music engine for دندنة on Android (the twin of DandanaAudioPlugin.swift).
 *
 * The web app owns the queue. It hands the engine the current song plus the
 * songs before and after it; ExoPlayer plays that window as a playlist, so the
 * notification, the lock screen, Bluetooth and the car keep working while the
 * web view sleeps in the background. When the engine moves on by itself it
 * keeps a log that the web app reads back when it wakes up.
 *
 * Everything here runs on the main thread.
 */
public final class DandanaEngine {
    public interface Sink {
        void emit(String name, JSObject data);
    }

    private static DandanaEngine instance;

    public static synchronized DandanaEngine get(Context c) {
        if (instance == null) instance = new DandanaEngine(c.getApplicationContext());
        return instance;
    }

    static final class Item {
        String key, url, title, artist, album, artwork;
        double duration;
        boolean live;

        @Nullable
        static Item parse(@Nullable JSONObject o) {
            if (o == null) return null;
            Item it = new Item();
            it.key = o.optString("key", "");
            it.url = o.optString("url", "");
            if (it.key.isEmpty() || uriOf(it.url) == null) return null;
            it.title = o.optString("title", "");
            it.artist = o.optString("artist", "");
            it.album = o.optString("album", "");
            it.artwork = o.isNull("artwork") ? null : o.optString("artwork", null);
            it.duration = o.optDouble("duration", 0);
            if (Double.isNaN(it.duration)) it.duration = 0;
            it.live = o.optBoolean("live", false);
            return it;
        }

        static List<Item> parseAll(@Nullable JSONArray a) {
            List<Item> out = new ArrayList<>();
            if (a == null) return out;
            for (int i = 0; i < a.length(); i++) {
                Item it = parse(a.optJSONObject(i));
                if (it != null) out.add(it);
            }
            return out;
        }
    }

    @Nullable
    static Uri uriOf(@Nullable String s) {
        if (s == null || s.isEmpty()) return null;
        if (s.startsWith("/")) return Uri.fromFile(new File(s));
        if (s.startsWith("file://") || s.startsWith("http://") || s.startsWith("https://")) return Uri.parse(s);
        return null;
    }

    final Context ctx;
    final Handler main = new Handler(Looper.getMainLooper());
    final ExoPlayer exo;
    final Player sessionPlayer;
    @Nullable Sink sink;
    boolean appVisible = true;

    private final Map<String, Item> items = new HashMap<>();
    @Nullable private String currentKey;
    private boolean wantPlaying;
    private float rate = 1f;
    private boolean repeatOne;
    private double listened;
    @Nullable private Double lastTime;
    private long sleepAt; // wall clock ms, 0 = off
    private boolean sleepEndOfTrack;
    @Nullable private String pendingDir;
    private boolean loadedSent;
    private int seq;
    private final List<JSObject> log = new ArrayList<>();
    private long lastTimeEvent;
    private String lastStatus = "";
    @Nullable private String[] nowOverride; // title, artist, artwork

    private DandanaEngine(Context ctx) {
        this.ctx = ctx;
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setUserAgent("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36")
            .setConnectTimeoutMs(20000)
            .setReadTimeoutMs(30000);
        exo = new ExoPlayer.Builder(ctx)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(new DefaultDataSource.Factory(ctx, http)))
            .setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build(), true) // pause for calls and other apps, resume after
            .setHandleAudioBecomingNoisy(true) // headphones out / car disconnected: pause
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .setSeekBackIncrementMs(10000)
            .setSeekForwardIncrementMs(10000)
            .build();
        exo.addListener(new Listener());
        sessionPlayer = new SessionPlayer(exo);
        main.postDelayed(this::tick, 500);
    }

    // ------------------------------------------------------------------ JS API

    void playItem(Item item, boolean autoplay, double startAt, List<Item> upcoming, List<Item> history) {
        items.clear();
        List<MediaItem> list = new ArrayList<>();
        for (Item h : history) { items.put(h.key, h); list.add(mediaItem(h, null)); }
        items.put(item.key, item);
        list.add(mediaItem(item, null));
        for (Item u : upcoming) { items.put(u.key, u); list.add(mediaItem(u, null)); }
        nowOverride = null;
        listened = 0;
        lastTime = null;
        loadedSent = false;
        pendingDir = null;
        currentKey = item.key;
        exo.setMediaItems(list, history.size(), Math.max(0, (long) (startAt * 1000)));
        exo.setPlaybackSpeed(item.live ? 1f : rate);
        exo.setRepeatMode(repeatOne ? Player.REPEAT_MODE_ONE : Player.REPEAT_MODE_OFF);
        exo.prepare();
        wantPlaying = autoplay;
        exo.setPlayWhenReady(autoplay);
    }

    /** New songs around the current one. False when the engine has already moved past it. */
    boolean setNeighbors(@Nullable String key, List<Item> upcoming, List<Item> history) {
        if (key != null && !key.equals(currentKey)) return false;
        Item cur = current();
        if (cur == null) return false;
        int idx = exo.getCurrentMediaItemIndex();
        int n = exo.getMediaItemCount();
        if (idx + 1 < n) exo.removeMediaItems(idx + 1, n);
        if (idx > 0) exo.removeMediaItems(0, idx);
        items.clear();
        items.put(cur.key, cur);
        List<MediaItem> up = new ArrayList<>(), hist = new ArrayList<>();
        for (Item u : upcoming) { items.put(u.key, u); up.add(mediaItem(u, null)); }
        for (Item h : history) { items.put(h.key, h); hist.add(mediaItem(h, null)); }
        if (!up.isEmpty()) exo.addMediaItems(1, up);
        if (!hist.isEmpty()) exo.addMediaItems(0, hist);
        return true;
    }

    void play() {
        Item c = current();
        if (c == null) return;
        wantPlaying = true;
        int st = exo.getPlaybackState();
        if (c.live && !exo.isPlaying()) {
            // live radio always reconnects to "now"
            exo.seekToDefaultPosition();
            exo.prepare();
        } else if (st == Player.STATE_IDLE) {
            exo.prepare(); // after an error: rebuilt at the same spot
        } else if (st == Player.STATE_ENDED) {
            exo.seekTo(0);
        }
        exo.setPlayWhenReady(true);
    }

    void pause() {
        wantPlaying = false;
        exo.setPlayWhenReady(false);
    }

    void stop() {
        wantPlaying = false;
        exo.stop();
        exo.clearMediaItems();
        items.clear();
        currentKey = null;
        nowOverride = null;
    }

    void seek(double t) {
        Item c = current();
        if (c == null || c.live) return;
        double d = duration();
        double target = Math.max(0, d > 0 ? Math.min(t, d - 0.2) : t);
        lastTime = null;
        exo.seekTo((long) (target * 1000));
    }

    void setRate(double r) {
        rate = r > 0 ? (float) r : 1f;
        Item c = current();
        if (c != null && !c.live) exo.setPlaybackSpeed(rate);
    }

    void setRepeat(String mode) {
        repeatOne = "one".equals(mode);
        exo.setRepeatMode(repeatOne ? Player.REPEAT_MODE_ONE : Player.REPEAT_MODE_OFF);
    }

    void setSleep(@Nullable Double at, boolean endOfTrack) {
        sleepAt = at == null ? 0 : at.longValue();
        sleepEndOfTrack = endOfTrack;
        exo.setPauseAtEndOfMediaItems(endOfTrack);
    }

    /** Radio: show the song now on air instead of the station name. */
    void setNowPlaying(@Nullable String key, @Nullable String title, String artist, @Nullable String artwork) {
        if (key != null && !key.equals(currentKey)) return;
        Item c = current();
        if (c == null) return;
        nowOverride = title == null ? null : new String[]{title, artist == null ? "" : artist, artwork};
        int idx = exo.getCurrentMediaItemIndex();
        if (idx >= 0 && idx < exo.getMediaItemCount()) {
            // same address: ExoPlayer updates the details without restarting the stream
            exo.replaceMediaItem(idx, mediaItem(c, nowOverride));
        }
    }

    JSObject state(int since) {
        JSObject d = new JSObject();
        Item c = current();
        d.put("key", c == null ? JSONObject.NULL : c.key);
        d.put("time", currentTime());
        d.put("duration", duration());
        d.put("playing", isPlaying());
        d.put("buffering", isBuffering());
        d.put("wantPlaying", wantPlaying);
        d.put("seq", seq);
        d.put("listened", listened);
        if (since < seq) {
            JSArray a = new JSArray();
            for (JSObject e : log) if (e.optInt("seq", 0) > since) a.put(e);
            d.put("log", a);
        }
        return d;
    }

    // ------------------------------------------------------------------ playback

    @Nullable
    private Item current() {
        MediaItem mi = exo.getCurrentMediaItem();
        if (mi == null) return null;
        Item it = items.get(mi.mediaId);
        return it;
    }

    double currentTime() {
        long p = exo.getCurrentPosition();
        return p > 0 ? p / 1000.0 : 0;
    }

    double duration() {
        long d = exo.getDuration();
        if (d != C.TIME_UNSET && d > 0) return d / 1000.0;
        Item c = current();
        return c == null ? 0 : c.duration;
    }

    private boolean isPlaying() {
        int st = exo.getPlaybackState();
        return exo.getPlayWhenReady()
            && (st == Player.STATE_READY || st == Player.STATE_BUFFERING)
            && exo.getPlaybackSuppressionReason() == Player.PLAYBACK_SUPPRESSION_REASON_NONE;
    }

    private boolean isBuffering() {
        return exo.getPlayWhenReady() && exo.getPlaybackState() == Player.STATE_BUFFERING;
    }

    boolean hasCurrent() {
        return current() != null;
    }

    /** Next from the notification, Bluetooth or the car. */
    void next() {
        Item c = current();
        if (c == null) return;
        if (exo.hasNextMediaItem()) {
            pendingDir = "next";
            exo.seekToNextMediaItem();
            if (exo.getPlaybackState() == Player.STATE_IDLE) exo.prepare();
            wantPlaying = true;
            exo.setPlayWhenReady(true);
        } else {
            // nothing queued here: the web app decides (it may fetch more songs)
            JSObject d = new JSObject();
            d.put("command", "next");
            record("remote", d);
        }
    }

    /** Previous: back to the start of the song first, like the Music app. */
    void back() {
        Item c = current();
        if (c == null) return;
        if (c.live || currentTime() > 4 || !exo.hasPreviousMediaItem()) {
            seek(0);
            if (!wantPlaying) play();
            return;
        }
        pendingDir = "prev";
        exo.seekToPreviousMediaItem();
        if (exo.getPlaybackState() == Player.STATE_IDLE) exo.prepare();
        wantPlaying = true;
        exo.setPlayWhenReady(true);
    }

    private MediaItem mediaItem(Item it, @Nullable String[] override) {
        String title = override != null ? override[0] : it.title;
        String artist = override != null ? (override[1].isEmpty() ? it.title : override[1]) : it.artist;
        String art = override != null && override[2] != null ? override[2] : it.artwork;
        Uri artUri = uriOf(art);
        if (artUri == null) artUri = Uri.parse("android.resource://" + ctx.getPackageName() + "/" + R.drawable.default_art);
        MediaMetadata md = new MediaMetadata.Builder()
            .setTitle(title == null || title.isEmpty() ? "دندنة" : title)
            .setArtist(artist)
            .setAlbumTitle(it.album == null || it.album.isEmpty() ? "دندنة" : it.album)
            .setArtworkUri(artUri)
            .setIsPlayable(true)
            .setIsBrowsable(false)
            .build();
        MediaItem.Builder b = new MediaItem.Builder()
            .setMediaId(it.key)
            .setUri(uriOf(it.url))
            .setMediaMetadata(md);
        String lower = it.url.toLowerCase();
        if (lower.contains(".m3u8")) b.setMimeType(MimeTypes.APPLICATION_M3U8);
        return b.build();
    }

    private void tick() {
        main.postDelayed(this::tick, 500);
        Item c = current();
        if (c == null) return;
        double t = currentTime();
        if (lastTime != null && exo.isPlaying()) {
            double d = t - lastTime;
            if (d > 0 && d < 2) listened += d;
        }
        lastTime = t;
        long now = System.currentTimeMillis();
        if (sleepAt > 0 && now >= sleepAt) {
            sleepAt = 0;
            pause();
            emit("sleep", new JSObject());
        }
        // the web view only needs the clock while it is on screen
        if (appVisible && SystemClock.elapsedRealtime() - lastTimeEvent > 450) {
            lastTimeEvent = SystemClock.elapsedRealtime();
            JSObject d = new JSObject();
            d.put("time", t);
            d.put("duration", duration());
            d.put("key", c.key);
            emit("time", d);
        }
    }

    private void emitStatus() {
        Item c = current();
        boolean playing = isPlaying(), buffering = isBuffering();
        String k = (c == null ? "" : c.key) + "|" + playing + "|" + buffering;
        if (k.equals(lastStatus)) return;
        lastStatus = k;
        JSObject d = new JSObject();
        d.put("playing", playing);
        d.put("buffering", buffering);
        d.put("key", c == null ? "" : c.key);
        emit("status", d);
    }

    // ------------------------------------------------------------------ events

    private void emit(String name, JSObject data) {
        if (sink != null) sink.emit(name, data);
    }

    /** Events the web app must not miss: kept in a log it reads back when it wakes up. */
    private void record(String name, JSObject data) {
        seq += 1;
        data.put("seq", seq);
        data.put("type", name);
        data.put("at", (double) System.currentTimeMillis());
        log.add(data);
        while (log.size() > 400) log.remove(0);
        emit(name, data);
    }

    private final class Listener implements Player.Listener {
        @Override
        public void onMediaItemTransition(@Nullable MediaItem mi, int reason) {
            String key = mi == null ? null : mi.mediaId;
            if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_PLAYLIST_CHANGED) {
                currentKey = key;
                return;
            }
            if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT) {
                JSObject d = new JSObject();
                d.put("key", key);
                d.put("listened", listened);
                record("looped", d);
                listened = 0;
                lastTime = null;
                return;
            }
            String from = currentKey;
            double l = listened;
            listened = 0;
            lastTime = null;
            loadedSent = false;
            nowOverride = null;
            currentKey = key;
            String dir = reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO ? "auto" : (pendingDir != null ? pendingDir : "next");
            pendingDir = null;
            Item c = current();
            exo.setPlaybackSpeed(c != null && c.live ? 1f : rate);
            JSObject d = new JSObject();
            d.put("key", key);
            d.put("from", from);
            d.put("dir", dir);
            d.put("listened", l);
            record("advanced", d);
            // keep the songs behind us to a reasonable number
            int idx = exo.getCurrentMediaItemIndex();
            if (idx > 50) exo.removeMediaItems(0, idx - 50);
        }

        @Override
        public void onPlaybackStateChanged(int state) {
            Item c = current();
            if (state == Player.STATE_READY && !loadedSent && c != null) {
                loadedSent = true;
                JSObject d = new JSObject();
                d.put("key", c.key);
                d.put("duration", duration());
                emit("loaded", d);
            }
            if (state == Player.STATE_ENDED && c != null) {
                wantPlaying = false;
                JSObject d = new JSObject();
                d.put("key", c.key);
                d.put("listened", listened);
                record("ended", d);
            }
            emitStatus();
        }

        @Override
        public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
            if (!playWhenReady && reason == Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM && sleepEndOfTrack) {
                sleepEndOfTrack = false;
                exo.setPauseAtEndOfMediaItems(false);
                wantPlaying = false;
                emit("sleep", new JSObject());
            } else if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY
                || reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS) {
                wantPlaying = playWhenReady;
            }
            emitStatus();
        }

        @Override
        public void onIsPlayingChanged(boolean isPlaying) {
            emitStatus();
        }

        @Override
        public void onPlaybackSuppressionReasonChanged(int reason) {
            emitStatus();
        }

        @Override
        public void onPositionDiscontinuity(@NonNull Player.PositionInfo oldPos, @NonNull Player.PositionInfo newPos, int reason) {
            if (reason == Player.DISCONTINUITY_REASON_SEEK && oldPos.mediaItemIndex == newPos.mediaItemIndex) {
                JSObject d = new JSObject();
                d.put("time", newPos.positionMs / 1000.0);
                emit("seeked", d);
            }
        }

        @Override
        public void onPlayerError(@NonNull PlaybackException error) {
            Item c = current();
            final String key = c == null ? "" : c.key;
            boolean canSkip = wantPlaying && exo.hasNextMediaItem() && c != null && !c.live;
            JSObject d = new JSObject();
            d.put("key", key);
            d.put("message", error.getErrorCodeName() + (error.getMessage() != null ? ": " + error.getMessage() : ""));
            d.put("handled", canSkip);
            emit("error", d);
            if (canSkip) {
                main.postDelayed(() -> {
                    // not if the user paused or picked another song meanwhile
                    if (!key.equals(currentKey) || !wantPlaying) return;
                    pendingDir = "auto";
                    exo.seekToNextMediaItem();
                    exo.prepare();
                    exo.setPlayWhenReady(true);
                }, 1200);
            }
        }
    }

    // ------------------------------------------------------------------ notification, lock screen, car

    /**
     * What the media session (notification, lock screen, Bluetooth, car) talks to.
     * Next/previous always go through the engine, so "next" with nothing queued
     * still reaches the web app, and "previous" restarts the song first.
     */
    private final class SessionPlayer extends ForwardingSimpleBasePlayer {
        SessionPlayer(Player p) {
            super(p);
        }

        @NonNull
        @Override
        protected State getState() {
            State s = super.getState();
            if (!hasCurrent()) return s;
            Commands cmds = s.availableCommands.buildUpon()
                .addAll(Player.COMMAND_SEEK_TO_NEXT, Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
                    Player.COMMAND_SEEK_TO_PREVIOUS, Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
                    Player.COMMAND_PLAY_PAUSE)
                .build();
            return s.buildUpon().setAvailableCommands(cmds).build();
        }

        @NonNull
        @Override
        protected ListenableFuture<?> handleSeek(int mediaItemIndex, long positionMs, int seekCommand) {
            switch (seekCommand) {
                case Player.COMMAND_SEEK_TO_NEXT:
                case Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM:
                    next();
                    return Futures.immediateVoidFuture();
                case Player.COMMAND_SEEK_TO_PREVIOUS:
                case Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM:
                    back();
                    return Futures.immediateVoidFuture();
                default:
                    return super.handleSeek(mediaItemIndex, positionMs, seekCommand);
            }
        }

        @NonNull
        @Override
        protected ListenableFuture<?> handleSetPlayWhenReady(boolean playWhenReady) {
            if (playWhenReady) DandanaEngine.this.play();
            else DandanaEngine.this.pause();
            return Futures.immediateVoidFuture();
        }

        @NonNull
        @Override
        protected ListenableFuture<?> handlePrepare() {
            if (exo.getPlaybackState() == Player.STATE_IDLE) exo.prepare();
            return Futures.immediateVoidFuture();
        }

        @NonNull
        @Override
        protected ListenableFuture<?> handleStop() {
            DandanaEngine.this.pause();
            return Futures.immediateVoidFuture();
        }
    }
}
