package ly.dandana.app;

import android.app.PendingIntent;
import android.content.Intent;

import androidx.annotation.Nullable;
import androidx.media3.session.DefaultMediaNotificationProvider;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;

/**
 * Keeps the music going with the app in the background: the media
 * notification, lock screen, Bluetooth buttons and car controls all talk to
 * the engine's player through this session.
 */
public class DandanaPlaybackService extends MediaSessionService {
    @Nullable private MediaSession session;

    @Override
    public void onCreate() {
        super.onCreate();
        DandanaEngine engine = DandanaEngine.get(this);
        Intent open = new Intent(this, MainActivity.class)
            .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        setMediaNotificationProvider(new DefaultMediaNotificationProvider.Builder(this)
            .setChannelName(R.string.playback_channel)
            .build());
        session = new MediaSession.Builder(this, engine.sessionPlayer)
            .setSessionActivity(pi)
            .build();
    }

    @Nullable
    @Override
    public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        return session;
    }

    @Override
    public void onDestroy() {
        if (session != null) {
            session.release();
            session = null;
        }
        super.onDestroy();
    }
}
