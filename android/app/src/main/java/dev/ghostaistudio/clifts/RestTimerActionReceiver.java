package dev.ghostaistudio.clifts;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Handles +15s and Skip button taps from the ongoing Android rest countdown notification. */
public class RestTimerActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();
        if (RestTimerPlugin.ACTION_ADD_15.equals(action)) {
            RestTimerPlugin.dispatchAction(context, "add15");
        } else if (RestTimerPlugin.ACTION_SKIP.equals(action)) {
            RestTimerPlugin.dispatchAction(context, "skip");
        }
    }
}
