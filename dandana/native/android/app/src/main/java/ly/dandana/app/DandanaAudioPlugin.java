package ly.dandana.app;

import android.content.ComponentName;

import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.util.concurrent.ListenableFuture;

/** The web app's handle on the native engine (same API as the iPhone app). */
@CapacitorPlugin(name = "DandanaAudio")
public class DandanaAudioPlugin extends Plugin {
    private DandanaEngine engine;
    private ListenableFuture<MediaController> controller;

    @Override
    public void load() {
        engine = DandanaEngine.get(getContext());
        engine.main.post(() -> {
            engine.sink = this::notifyListeners;
            // connecting starts the playback service (notification, lock screen, car)
            SessionToken token = new SessionToken(getContext(), new ComponentName(getContext(), DandanaPlaybackService.class));
            controller = new MediaController.Builder(getContext(), token).buildAsync();
        });
    }

    @Override
    protected void handleOnResume() {
        engine.main.post(() -> engine.appVisible = true);
    }

    @Override
    protected void handleOnPause() {
        engine.main.post(() -> engine.appVisible = false);
    }

    @Override
    protected void handleOnDestroy() {
        engine.main.post(() -> {
            engine.sink = null;
            if (controller != null) MediaController.releaseFuture(controller);
            controller = null;
        });
    }

    @PluginMethod
    public void playItem(PluginCall call) {
        DandanaEngine.Item item = DandanaEngine.Item.parse(call.getObject("item"));
        if (item == null) {
            call.reject("bad item");
            return;
        }
        boolean autoplay = call.getBoolean("autoplay", true);
        Double startAt = call.getDouble("startAt");
        java.util.List<DandanaEngine.Item> up = DandanaEngine.Item.parseAll(call.getArray("upcoming"));
        java.util.List<DandanaEngine.Item> hist = DandanaEngine.Item.parseAll(call.getArray("history"));
        engine.main.post(() -> {
            engine.playItem(item, autoplay, startAt == null ? 0 : startAt, up, hist);
            call.resolve();
        });
    }

    @PluginMethod
    public void setNeighbors(PluginCall call) {
        String key = call.getString("key");
        java.util.List<DandanaEngine.Item> up = DandanaEngine.Item.parseAll(call.getArray("upcoming"));
        java.util.List<DandanaEngine.Item> hist = DandanaEngine.Item.parseAll(call.getArray("history"));
        engine.main.post(() -> {
            JSObject r = new JSObject();
            r.put("applied", engine.setNeighbors(key, up, hist));
            call.resolve(r);
        });
    }

    @PluginMethod
    public void play(PluginCall call) {
        engine.main.post(() -> { engine.play(); call.resolve(); });
    }

    @PluginMethod
    public void pause(PluginCall call) {
        engine.main.post(() -> { engine.pause(); call.resolve(); });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        engine.main.post(() -> { engine.stop(); call.resolve(); });
    }

    @PluginMethod
    public void seek(PluginCall call) {
        Double t = call.getDouble("time");
        engine.main.post(() -> { engine.seek(t == null ? 0 : t); call.resolve(); });
    }

    @PluginMethod
    public void setRate(PluginCall call) {
        Double r = call.getDouble("rate");
        engine.main.post(() -> { engine.setRate(r == null ? 1 : r); call.resolve(); });
    }

    @PluginMethod
    public void setRepeat(PluginCall call) {
        String mode = call.getString("mode", "off");
        engine.main.post(() -> { engine.setRepeat(mode); call.resolve(); });
    }

    @PluginMethod
    public void setSleep(PluginCall call) {
        Double at = call.getData().isNull("at") ? null : call.getDouble("at");
        boolean end = call.getBoolean("endOfTrack", false);
        engine.main.post(() -> { engine.setSleep(at, end); call.resolve(); });
    }

    @PluginMethod
    public void setNowPlaying(PluginCall call) {
        String key = call.getString("key");
        String title = call.getString("title");
        String artist = call.getString("artist", "");
        String artwork = call.getString("artwork");
        engine.main.post(() -> { engine.setNowPlaying(key, title, artist, artwork); call.resolve(); });
    }

    @PluginMethod
    public void getState(PluginCall call) {
        Integer since = call.getInt("since");
        engine.main.post(() -> call.resolve(engine.state(since == null ? 0 : since)));
    }
}
