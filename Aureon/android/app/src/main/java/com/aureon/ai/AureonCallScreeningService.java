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
 * released at once when the name is done, when there is nothing to say, or when anything goes wrong. Aureon never blocks a call; it silences the ringtone only for a call that the owner's Night screening is handling.
 * Works only after the user gives Aureon the "caller ID & spam app" role (Settings > Away mode > Caller voice check).
 */
@RequiresApi(api = Build.VERSION_CODES.N)
public class AureonCallScreeningService extends CallScreeningService {
    private static final long HOLD_MAX_MS = 4700;   // v58: 1800ms was too short - a cold voice engine (common right after
    // the OS kills and restarts Aureon in the background, e.g. on Realme/ColorOS) can take 3+ seconds to speak the first
    // word. Android itself only auto-allows the call after roughly 5 seconds of silence from a screening app, so this
    // still stays safely under that.

    @Override
    public void onScreenCall(final Call.Details details) {
        final Handler h = new Handler(Looper.getMainLooper());
        final boolean[] responded = {false};
        final Runnable release = new Runnable() {
            @Override public void run() {
                if (responded[0]) return;
                responded[0] = true;
                try {
                    CallResponse.Builder rb = new CallResponse.Builder();
                    // ONLY for a call that Night screening is handling (owner switched it on): keep the phone quiet while Ava talks to the caller.
                    // The call is never rejected or blocked, and the owner is rung loudly afterwards (or at once if Ava cannot answer).
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && AureonNightMode.consumeSilence()) rb.setSilenceCall(true);
                    respondToCall(details, rb.build());
                } catch (Throwable ignored) { /* allow, no changes */ }
            }
        };
        h.postDelayed(release, HOLD_MAX_MS);   // never hold a call longer than this, whatever happens
        try {
            // BUG FIXED (v57): this used to skip announcing unless the direction was EXACTLY "incoming". Several phones
            // (Realme/ColorOS among them) report DIRECTION_UNKNOWN at this early moment for a perfectly normal incoming call,
            // so that line was silently skipping the fast path on those phones every time, falling back to the old, slower
            // broadcast-based announcement. Now we only skip for a call that is explicitly OUTGOING.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && details.getCallDirection() == Call.Details.DIRECTION_OUTGOING) { h.post(release); return; }
            AureonCallAnnouncer.noteScreenCalled(getApplicationContext());
            Uri handle = details.getHandle();
            String number = handle == null ? "" : String.valueOf(handle.getSchemeSpecificPart());
            Runnable done = new Runnable() { @Override public void run() { h.post(release); } };
            boolean holding = AureonCallAnnouncer.onScreenedCall(getApplicationContext(), number, done);
            if (!holding) h.post(release);
        } catch (Throwable t) { h.post(release); }
    }
}
