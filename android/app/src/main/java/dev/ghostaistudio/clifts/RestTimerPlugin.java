package dev.ghostaistudio.clifts;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * First-party Capacitor 9 Android plugin rendering an OS-native ongoing chronometer countdown
 * notification (0% JS wakeups) with +15s and Skip action buttons.
 */
@CapacitorPlugin(name = "RestTimerLive")
public class RestTimerPlugin extends Plugin {
    public static final String CHANNEL_LIVE_ID = "clifts_rest_live";
    public static final int ONGOING_ID = 41002;
    public static final String ACTION_ADD_15 = "dev.ghostaistudio.clifts.REST_ADD_15";
    public static final String ACTION_SKIP = "dev.ghostaistudio.clifts.REST_SKIP";

    private static volatile RestTimerPlugin activeInstance;
    private static volatile String pendingAction;

    @Override
    public void load() {
        activeInstance = this;
        ensureChannel(getContext());
    }

    @Override
    protected void handleOnDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.handleOnDestroy();
    }

    static void dispatchAction(Context context, String action) {
        if ("skip".equals(action)) {
            cancelOngoing(context);
        }
        RestTimerPlugin instance = activeInstance;
        if (instance != null) {
            JSObject payload = new JSObject();
            payload.put("action", action);
            instance.notifyListeners("restTimerAction", payload, true);
        } else {
            pendingAction = action;
        }
    }

    static void cancelOngoing(Context context) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.cancel(ONGOING_ID);
        }
    }

    private static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || nm.getNotificationChannel(CHANNEL_LIVE_ID) != null) return;
        NotificationChannel ch = new NotificationChannel(
            CHANNEL_LIVE_ID,
            "Live rest countdown",
            NotificationManager.IMPORTANCE_LOW
        );
        ch.setDescription("Silent ongoing countdown notification during workout rest.");
        ch.setShowBadge(false);
        ch.enableVibration(false);
        ch.setSound(null, null);
        nm.createNotificationChannel(ch);
    }

    private boolean canPostNotifications(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true;
        return ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
            == PackageManager.PERMISSION_GRANTED;
    }

    @PluginMethod
    public void isSupported(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("supported", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void startOrUpdate(PluginCall call) {
        Context context = getContext();
        JSObject ret = new JSObject();
        if (!canPostNotifications(context)) {
            ret.put("active", false);
            call.resolve(ret);
            return;
        }

        ensureChannel(context);

        String exerciseName = call.getString("exerciseName", "Workout");
        String nextSetLabel = call.getString("nextSetLabel", "Next set ready");
        long nowMs = System.currentTimeMillis();
        long endAtMs = call.getLong("endAtMs", nowMs);
        if (endAtMs <= nowMs) {
            cancelOngoing(context);
            ret.put("active", false);
            call.resolve(ret);
            return;
        }

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentPi = PendingIntent.getActivity(
            context,
            41010,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent add15Intent = new Intent(context, RestTimerActionReceiver.class);
        add15Intent.setAction(ACTION_ADD_15);
        PendingIntent add15Pi = PendingIntent.getBroadcast(
            context,
            41011,
            add15Intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent skipIntent = new Intent(context, RestTimerActionReceiver.class);
        skipIntent.setAction(ACTION_SKIP);
        PendingIntent skipPi = PendingIntent.getBroadcast(
            context,
            41012,
            skipIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_LIVE_ID)
            .setSmallIcon(R.drawable.ic_stat_clifts_timer)
            .setColor(0xFF34D399)
            .setContentTitle(exerciseName)
            .setContentText(nextSetLabel)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setShowWhen(true)
            .setWhen(endAtMs)
            .setUsesChronometer(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(contentPi)
            .addAction(0, "+15s", add15Pi)
            .addAction(0, "Skip", skipPi);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            builder.setChronometerCountDown(true);
        }

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(ONGOING_ID, builder.build());
            ret.put("active", true);
        } else {
            ret.put("active", false);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void end(PluginCall call) {
        cancelOngoing(getContext());
        call.resolve();
    }

    @PluginMethod
    public void consumePendingAction(PluginCall call) {
        String action = pendingAction;
        pendingAction = null;
        JSObject ret = new JSObject();
        ret.put("action", action);
        call.resolve(ret);
    }
}
