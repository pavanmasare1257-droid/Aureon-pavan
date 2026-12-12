package com.aureon.ai;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** "Baat karo" / "Kaat do" taps on the night-call notification (not exported: only this app's own PendingIntents reach it). */
public class AureonNightReceiver extends BroadcastReceiver {
    public static final String ACTION_TAKE = "com.aureon.ai.NIGHT_TAKE";
    public static final String ACTION_HANGUP = "com.aureon.ai.NIGHT_HANGUP";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        Context app = context.getApplicationContext();
        if (ACTION_TAKE.equals(intent.getAction())) AureonAwayMode.nightTakeOver(app);
        else if (ACTION_HANGUP.equals(intent.getAction())) AureonAwayMode.nightHangup(app);
    }
}
