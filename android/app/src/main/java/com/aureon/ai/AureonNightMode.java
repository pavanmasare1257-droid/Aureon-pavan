package com.aureon.ai;

import android.content.Context;
import android.content.SharedPreferences;

import java.util.Calendar;

/**
 * Night screening. In the night window (default 23:00 - 07:00) an incoming call is answered by Ava first (through the same Away-mode call
 * handling): she asks who is calling and what the work is, tells the caller to wait a minute, then speaks "<who> ka call hai, kaam: <purpose>"
 * and rings loudly for the owner, who can take the already connected call with one tap ("Baat karo") or end it ("Kaat do").
 * The phone's own ring is silenced for these calls only (CallResponse.setSilenceCall), and if Ava cannot answer the owner is rung loudly instead,
 * so a night call is never lost.
 * Never screened: a number that keeps calling (the "repeat caller" count is reached: that call rings loud), and optionally saved contacts.
 */
final class AureonNightMode {
    private static final String PREFS = "aureon_night";
    private static volatile boolean silenceNext = false;

    private AureonNightMode() { }

    private static SharedPreferences sp(Context c) { return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    static boolean isEnabled(Context c) { return sp(c).getBoolean("enabled", false); }

    static void configure(Context c, boolean enabled, int startMin, int endMin, boolean skipSaved, String backend, String token, String owner, String lang) {
        SharedPreferences.Editor e = sp(c).edit().putBoolean("enabled", enabled).putInt("start", clampMin(startMin, 23 * 60)).putInt("end", clampMin(endMin, 7 * 60))
                .putBoolean("skipSaved", skipSaved);
        if (backend != null) e.putString("backend", backend.replaceAll("/+$", ""));
        if (token != null) e.putString("token", token);
        if (owner != null && owner.trim().length() > 0) e.putString("owner", owner.trim());
        if (lang != null) e.putString("lang", "hi".equals(lang) ? "hi" : "en");
        e.apply();
    }

    private static int clampMin(int v, int dflt) { return (v < 0 || v >= 24 * 60) ? dflt : v; }

    static String backend(Context c) { return sp(c).getString("backend", ""); }
    static String token(Context c) { return sp(c).getString("token", ""); }
    static String owner(Context c) { return sp(c).getString("owner", "sir"); }
    static boolean english(Context c) { return !"hi".equals(sp(c).getString("lang", "en")); }
    static int startMin(Context c) { return sp(c).getInt("start", 23 * 60); }
    static int endMin(Context c) { return sp(c).getInt("end", 7 * 60); }
    static boolean skipSaved(Context c) { return sp(c).getBoolean("skipSaved", false); }

    /** Is it night right now (handles a window that crosses midnight)? */
    static boolean inWindow(Context c) {
        Calendar now = Calendar.getInstance();
        int m = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE);
        int s = startMin(c), e = endMin(c);
        if (s == e) return false;
        return s < e ? (m >= s && m < e) : (m >= s || m < e);
    }

    /**
     * Should Ava screen this ring? name = saved-contact name ("" if unknown), key = last 10 digits ("" if the number is hidden),
     * numberKnown = the number has arrived (when "skip saved contacts" is on we cannot decide before it does).
     */
    static boolean shouldScreen(Context c, String name, String key, boolean numberKnown) {
        if (!isEnabled(c) || !inWindow(c)) return false;
        if (skipSaved(c) && (!numberKnown || (name != null && name.length() > 0))) return false;
        if (key != null && key.length() > 0 && AureonRepeatCaller.peek(c, key)) return false;   // keeps calling: that is urgent, let it ring loud
        return true;
    }

    /** The screening service silences the ringtone for the next released call (night-screened calls only). */
    static void markSilence() { silenceNext = true; }

    static boolean consumeSilence() {
        boolean v = silenceNext;
        silenceNext = false;
        return v;
    }
}
