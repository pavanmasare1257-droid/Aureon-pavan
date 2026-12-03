package com.aureon.ai;

import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.telecom.Call;
import android.telecom.CallScreeningService;

import androidx.annotation.RequiresApi;

/**
 * Android hands every incoming call to the "call screening" app BEFORE the phone rings, together with the number, and does not start
 * the ringtone until the app answers (it waits at most about 5 seconds). Aureon uses that moment to say who is calling - the name
 * comes first and the ringtone follows - and then lets the call through untouched. The call is held for at most HOLD_MAX_MS, and it is
 * released at once when the name is done, when there is nothing to say, or when anything goes wrong. Aureon never blocks or silences a call.
 * Works only after the user gives Aureon the "caller ID & spam app" role (Settings > Away mode > Caller voice check).
 */
@RequiresApi(api = Build.VERSION_CODES.N)
public class AureonCallScreeningService extends CallScreeningService {
    private static final long HOLD_MAX_MS = 1800;

    @Override
    public void onScreenCall(final Call.Details details) {
        final Handler h = new Handler(Looper.getMainLooper());
        final boolean[] responded = {false};
        final Runnable release = new Runnable() {
            @Override public void run() {
                if (responded[0]) return;
                responded[0] = true;
                try { respondToCall(details, new CallResponse.Builder().build()); } catch (Throwable ignored) { /* allow, no changes */ }
            }
        };
        h.postDelayed(release, HOLD_MAX_MS);   // never hold a call longer than this, whatever happens
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && details.getCallDirection() != Call.Details.DIRECTION_INCOMING) { h.post(release); return; }
            Uri handle = details.getHandle();
            String number = handle == null ? "" : String.valueOf(handle.getSchemeSpecificPart());
            Runnable done = new Runnable() { @Override public void run() { h.post(release); } };
            boolean holding = AureonCallAnnouncer.onScreenedCall(getApplicationContext(), number, done);
            if (!holding) h.post(release);
        } catch (Throwable t) { h.post(release); }
    }
}
