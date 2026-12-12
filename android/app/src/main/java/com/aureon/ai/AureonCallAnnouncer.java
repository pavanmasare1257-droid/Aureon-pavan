package com.aureon.ai;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.app.NotificationManager;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.ContactsContract;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.telephony.TelephonyManager;

import java.util.ArrayList;
import java.util.Locale;

import androidx.core.content.ContextCompat;

/**
 * Core "who's calling" logic, shared by AureonCallReceiver (manifest-
 * declared, works when it works) and AureonCallListenerService (a
 * persistent foreground service with its OWN dynamically-registered
 * receiver — kept alive by the foreground notification, which survives
 * OEM battery managers far more reliably than a static manifest receiver
 * alone on phones like ColorOS/Realme).
 */
final class AureonCallAnnouncer {
    private AureonCallAnnouncer() {}

    // Android 10+ sends PHONE_STATE=RINGING TWICE for one ring: first WITHOUT the
    // number, then (a moment later) WITH it. Old code announced on the first one
    // ("You have an incoming call") and its cooldown then threw away the second one
    // (the one that has the number) -> the caller's name was never spoken.
    // Now: no number -> wait a little for the numbered broadcast, number -> speak
    // the name at once; the same number is never spoken twice for one ring.
    private static final long NO_NUMBER_WAIT_MS = 900;   // fast name: the numbered broadcast usually follows within a second; a late one still replaces the generic line (QUEUE_FLUSH)
    private static final android.os.Handler MAIN = new android.os.Handler(android.os.Looper.getMainLooper());
    private static volatile boolean ringing = false;
    private static volatile Runnable screenDone;      // lets the screening service release the call once the name has been spoken
    private static volatile long screenStartMs = 0;    // when Android handed us the call: used to measure how long the name takes
    private static volatile String lastSpokenKey = "";
    private static volatile long lastSpokenAt = 0;
    private static Runnable pendingGeneric;

    /** True while a call is ringing (used so "pickup" only answers when a call is really ringing). */
    static boolean isRinging() { return ringing; }

    /** Call from any PHONE_STATE broadcast receiver, static or dynamic. */
    static void handlePhoneStateIntent(final Context context, Intent intent) {
        if (intent == null || !TelephonyManager.ACTION_PHONE_STATE_CHANGED.equals(intent.getAction())) return;

        String state = intent.getStringExtra(TelephonyManager.EXTRA_STATE);
        if (TelephonyManager.EXTRA_STATE_OFFHOOK.equals(state)) AureonAwayMode.onOffhook(context.getApplicationContext());
        else if (TelephonyManager.EXTRA_STATE_IDLE.equals(state)) AureonAwayMode.onIdle(context.getApplicationContext());
        if (!TelephonyManager.EXTRA_STATE_RINGING.equals(state)) AureonRepeatCaller.onCallEnded(context.getApplicationContext());
        if (!TelephonyManager.EXTRA_STATE_RINGING.equals(state)) {
            // IDLE / OFFHOOK = ring is over (answered, declined or missed)
            ringing = false;
            lastSpokenKey = "";
            MAIN.post(new Runnable() { @Override public void run() { stopAnswerListening(); } });
            synchronized (MAIN) {
                if (pendingGeneric != null) { MAIN.removeCallbacks(pendingGeneric); pendingGeneric = null; }
            }
            return;
        }
        beginRing(context.getApplicationContext());
        ringing = true;

        // Needs READ_CALL_LOG on Android 9+ for this extra to be filled.
        String number = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER);
        final boolean hasNumber = number != null && !number.trim().isEmpty();
        final Context app = context.getApplicationContext();

        if (!hasNumber) {
            // wait for the broadcast that carries the number; if none comes, say the generic line
            synchronized (MAIN) {
                if (pendingGeneric != null) return; // already waiting
                pendingGeneric = new Runnable() {
                    @Override public void run() {
                        synchronized (MAIN) { pendingGeneric = null; }
                        if (!ringing) return;
                        if (handledByAway(app, "", "")) return;
                        saveDiag(app, false, false, true);
                        announceOnce(app, "generic", "You have an incoming call");
                    }
                };
                MAIN.postDelayed(pendingGeneric, NO_NUMBER_WAIT_MS);
            }
            return;
        }

        synchronized (MAIN) {
            if (pendingGeneric != null) { MAIN.removeCallbacks(pendingGeneric); pendingGeneric = null; }
        }
        String digits = number.replaceAll("[^0-9]", "");
        String name = lookupContactName(app, number);
        saveDiag(app, true, name != null, false);
        if (handledByAway(app, number, name == null ? "" : name)) return;   // away mode / night screening: Ava takes the call
        String announcement = name != null
                ? callLine(name)
                : ("Incoming call from " + spellNumber(number));
        announceOnce(app, callKey(digits, number), announcement);
    }

    private static void fireScreenDone() {
        Runnable r = screenDone; screenDone = null;
        if (r != null) { try { r.run(); } catch (Throwable ignored) { } }
    }
    private static void noteLatency(Context c) {
        long st = screenStartMs;
        if (st > 0) { screenStartMs = 0; dp(c).edit().putLong("lat", System.currentTimeMillis() - st).apply(); }
    }

    /** Speak once per (ring, caller): the static receiver AND the service receiver both fire for one ring. */
    private static synchronized boolean announceOnce(Context app, String key, String text) { return announceOnce(app, key, null, null, text); }

    /** firstPart/fullFallbackText non-null: speak firstPart alone first, release the held call the instant it finishes, THEN
     *  speak the rest (the full remaining text) - so a call is only held for one short word, not the whole announcement. */
    private static synchronized boolean announceOnce(Context app, String key, String firstPart, String fullFallbackText, String text) {
        long now = System.currentTimeMillis();
        if (key.equals(lastSpokenKey) && now - lastSpokenAt < 8000) return false;
        if ("generic".equals(key) && !lastSpokenKey.isEmpty() && now - lastSpokenAt < 12000) return false;   // the name was already said
        lastSpokenKey = key;
        lastSpokenAt = now;
        if (!"generic".equals(key) && !"private".equals(key)) AureonRepeatCaller.onRing(app, key);   // 3rd call from the same number in 10 min = loud ring
        if (firstPart != null) speakSplit(app, firstPart, fullFallbackText, text); else speak(app, text);
        return true;
    }

    /** "Rahul, Rahul, Rahul is calling": the name is the very first word and said three times (so it is heard even if the ringtone starts under it). */
    private static String callLine(String name) { return name + ", " + name + ", " + name + " is calling"; }   // v59: said THREE times, not two

    /** Does Ava (not the normal ring + name announcement) take this call? Away window first, then the owner's night screening. */
    private static boolean handledByAway(Context app, String number, String name) {
        if (AureonAwayMode.isActive(app)) { AureonAwayMode.onRinging(app, number, name); return true; }
        try {
            if (AureonAwayMode.nightSessionActive()) return true;   // already screening THIS ring: never let the normal announcer start as well
            String digits = number == null ? "" : number.replaceAll("[^0-9]", "");
            String key = digits.isEmpty() ? "" : callKey(digits, number);
            if (AureonNightMode.shouldScreen(app, name, key, !digits.isEmpty())) {
                if (!key.isEmpty()) AureonRepeatCaller.record(app, key);   // screened rings still count towards "keeps calling"
                AureonAwayMode.onRingingNight(app, number, name);
                return true;
            }
        } catch (Throwable ignored) { }
        return false;
    }

    /** Same caller = same key, whether the number arrives as +91 98765 43210, 098765 43210 or 9876543210 (last 10 digits). */
    private static String callKey(String digits, String raw) {
        if (digits == null || digits.isEmpty()) return raw == null ? "" : raw;
        return digits.length() > 10 ? digits.substring(digits.length() - 10) : digits;
    }

    /** The shared TTS engine can silently die (OEM battery manager kills the speech service): drop it so the next ring builds a fresh one. */
    private static void resetEngine(Context appContext) {
        synchronized (ENGINE_LOCK) {
            try { if (sharedEngine != null) sharedEngine.shutdown(); } catch (Throwable ignored) { }
            sharedEngine = null;
            sharedEngineReady = false;
        }
        warmUp(appContext);
    }

    /** "9876543210" -> "9 8 7 6 5 4 3 2 1 0" so the voice reads digit by digit. */
    private static String spellNumber(String number) {
        String d = number.replaceAll("[^0-9+]", "");
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < d.length(); i++) { if (i > 0) sb.append(' '); sb.append(d.charAt(i)); }
        return sb.toString();
    }

    private static String lookupContactName(Context context, String phoneNumber) {
        // Primary lookup — Android's own PhoneLookup provider, which
        // normally handles country-code/formatting differences internally.
        String name = lookupViaPhoneLookup(context, phoneNumber);
        if (name != null) return name;

        // Fallback: PhoneLookup can still miss a match on some OEM ROMs when
        // the incoming number's format differs from how it's saved in
        // Contacts (e.g. incoming "9876543210" vs saved "+91 98765 43210").
        // Compare just the last 10 digits against every saved number instead.
        String digitsOnly = phoneNumber.replaceAll("[^0-9]", "");
        if (digitsOnly.length() < 10) return null;
        String last10 = digitsOnly.substring(digitsOnly.length() - 10);

        Cursor cursor = null;
        try {
            Uri uri = ContactsContract.CommonDataKinds.Phone.CONTENT_URI;
            cursor = context.getContentResolver().query(uri,
                    new String[]{ ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                            ContactsContract.CommonDataKinds.Phone.NUMBER },
                    null, null, null);
            if (cursor != null) {
                int nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                int numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                while (cursor.moveToNext()) {
                    String savedNumber = numIdx >= 0 ? cursor.getString(numIdx) : null;
                    if (savedNumber == null) continue;
                    String savedDigits = savedNumber.replaceAll("[^0-9]", "");
                    if (savedDigits.length() >= 10
                            && savedDigits.substring(savedDigits.length() - 10).equals(last10)) {
                        return nameIdx >= 0 ? cursor.getString(nameIdx) : null;
                    }
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (cursor != null) cursor.close();
        }
        return null;
    }

    private static String lookupViaPhoneLookup(Context context, String phoneNumber) {
        Cursor cursor = null;
        try {
            Uri uri = Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(phoneNumber));
            cursor = context.getContentResolver().query(uri,
                    new String[]{ ContactsContract.PhoneLookup.DISPLAY_NAME }, null, null, null);
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(ContactsContract.PhoneLookup.DISPLAY_NAME);
                if (idx >= 0) return cursor.getString(idx);
            }
        } catch (Exception ignored) {
        } finally {
            if (cursor != null) cursor.close();
        }
        return null;
    }

    // Kept alive for the whole process instead of created fresh per call —
    // TextToSpeech's async init (binding to the system TTS service) can
    // take a very noticeable moment, which was the main cause of the
    // announcement arriving well after the phone had already been ringing
    // for a while. Pre-warming it once (see warmUp()) means a ring just
    // uses an engine that's already sitting there ready to speak.
    private static volatile TextToSpeech sharedEngine;
    private static volatile boolean sharedEngineReady = false;
    private static final Object ENGINE_LOCK = new Object();

    /** Call once, early (e.g. MainActivity.onCreate / AureonCallListenerService.onCreate),
     *  to pay TTS's init cost before any call actually rings. Safe to call more than once. */
    static void warmUp(Context appContext) {
        synchronized (ENGINE_LOCK) {
            if (sharedEngine != null) return;
            sharedEngine = new TextToSpeech(appContext.getApplicationContext(), status -> {
                sharedEngineReady = (status == TextToSpeech.SUCCESS);
                if (sharedEngineReady) {
                    applyAvaVoice(sharedEngine, "en");
                    try { sharedEngine.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_ACCESSIBILITY).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()); } catch (Throwable ignored) { }
                    final Context app = appContext.getApplicationContext();
                    sharedEngine.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                        @Override public void onStart(String utteranceId) { markSpoke(app); noteLatency(app); }
                        @Override public void onStop(String utteranceId, boolean interrupted) {
                            if ("aureon_call_announce".equals(utteranceId) || "aureon_call_announce_part1".equals(utteranceId)) fireScreenDone();
                        }
                        @Override public void onError(String utteranceId) {
                            // v60: "part1" = just the name once, spoken while the call is still held (ringtone not started yet).
                            // Finishing it - even with an error - releases the call AT ONCE and the rest of the line (the two
                            // more repeats) plays over the ringtone, instead of holding the call for all three repeats.
                            if ("aureon_call_announce_part1".equals(utteranceId)) { fireScreenDone(); speakRestIfAny(app); return; }
                            releaseAudio(app);
                            if ("aureon_call_announce".equals(utteranceId)) { fireScreenDone(); startAnswerListening(app); }
                        }
                        @Override public void onDone(String utteranceId) {
                            if ("aureon_call_announce_part1".equals(utteranceId)) { fireScreenDone(); speakRestIfAny(app); return; }
                            releaseAudio(app);
                            if ("aureon_call_announce".equals(utteranceId)) { fireScreenDone(); startAnswerListening(app); }
                        }
                    });
                }
            });
        }
    }

    // ---- Hands-free answer / decline while the phone rings ("pickup", "utha lo", "decline", "kat") ----
    // Rules that make it dependable:
    //  * it does NOT wait for the name announcement to finish (that used to be the only trigger, so a silent or failed
    //    announcement meant no listening at all): a fallback starts it a few seconds after the ring begins;
    //  * it keeps listening for the whole ring (up to 45 s) instead of 5 quick tries;
    //  * it takes the microphone away from the background wake-word recognizer (Android lets only one own it);
    //  * what happened is written down (started / heard / action / error) and shown in Settings > Away mode > Caller voice check.
    private static SpeechRecognizer answerRecognizer;
    private static volatile boolean listening = false;
    private static long listenStartedAt = 0;
    private static int listenTry = 0;
    private static volatile boolean onDeviceUnavailable = false;   // set once an on-device try errors with LANGUAGE_UNAVAILABLE/NOT_SUPPORTED, so we stop wasting retries on it for this ring
    private static boolean micHeld = false;
    private static final long LISTEN_MAX_MS = 45000;

    private static void holdMic() { if (!micHeld) { micHeld = true; AureonMicCoordinator.setSessionActive(true); } }
    private static void releaseMic() { if (micHeld) { micHeld = false; AureonMicCoordinator.setSessionActive(false); } }
    private static void setL(Context c, String key, String v) { dp(c).edit().putString(key, v).apply(); }
    private static void setLBool(Context c, String key, boolean v) { dp(c).edit().putBoolean(key, v).apply(); }

    /** A new ring begins: clear the last listening record and make sure listening starts even if the announcement never finishes. */
    private static void beginRing(final Context app) {
        if (ringing) return;
        dp(app).edit().putBoolean("lStarted", false).putString("lHeard", "").putString("lAct", "").putInt("lErr", 0).putLong("lat", 0).putLong("screenAt", 0).apply();
        MAIN.postDelayed(new Runnable() { @Override public void run() { if (ringing && !listening) startAnswerListening(app); } }, 4500);
    }

    static void startAnswerListening(final Context app) {
        if (AureonAwayMode.isActive(app) || AureonAwayMode.nightSessionActive()) return;
        MAIN.post(new Runnable() { @Override public void run() {
            if (!ringing || listening) return;
            listening = true; listenStartedAt = System.currentTimeMillis(); listenTry = 0; onDeviceUnavailable = false;
            holdMic();
            setLBool(app, "lStarted", true);
            listenOnce(app);
        } });
    }

    private static void killRecognizer() {
        if (answerRecognizer != null) {
            try { answerRecognizer.cancel(); } catch (Throwable ignored) { }
            try { answerRecognizer.destroy(); } catch (Throwable ignored) { }
            answerRecognizer = null;
        }
    }

    private static void stopAnswerListening() {
        listening = false;
        killRecognizer();
        releaseMic();
    }

    private static void listenOnce(final Context app) {
        if (!ringing || !listening || System.currentTimeMillis() - listenStartedAt > LISTEN_MAX_MS) { stopAnswerListening(); return; }
        if (ContextCompat.checkSelfPermission(app, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { dp(app).edit().putInt("lErr", -1).apply(); stopAnswerListening(); return; }
        if (!SpeechRecognizer.isRecognitionAvailable(app)) { dp(app).edit().putInt("lErr", -2).apply(); stopAnswerListening(); return; }
        listenTry++;
        killRecognizer();
        try {
            // try 1-2: the phone's offline recognizer (fast); later tries alternate with the online one. Languages alternate English / Hindi.
            boolean offline = (listenTry <= 2 || listenTry % 2 == 1) && !onDeviceUnavailable;
            boolean onDevice = offline && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && SpeechRecognizer.isOnDeviceRecognitionAvailable(app);
            answerRecognizer = onDevice ? SpeechRecognizer.createOnDeviceSpeechRecognizer(app) : SpeechRecognizer.createSpeechRecognizer(app);
            answerRecognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle params) {}
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float rmsdB) {}
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onEvent(int eventType, Bundle params) {}
                @Override public void onError(int error) {
                    dp(app).edit().putInt("lErr", error).apply();
                    if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) { stopAnswerListening(); return; }
                    // this phone has no offline pack for the language just tried: stop wasting retries on it for the rest of this ring
                    if (error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE || error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED) onDeviceUnavailable = true;
                    // 8 = another app / the wake-word listener still holds the mic: wait a little longer; 6, 7 = silence: go again at once
                    long delay = error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY ? 800 : (error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT || error == SpeechRecognizer.ERROR_NO_MATCH ? 120 : 500);
                    retryListen(app, delay);
                }
                @Override public void onPartialResults(Bundle partial) { checkHeard(app, partial, false); }
                @Override public void onResults(Bundle results) { if (!checkHeard(app, results, true)) retryListen(app, 120); }
            });
            Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, listenTry % 2 == 1 ? "en-IN" : "hi-IN");
            i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, app.getPackageName());
            i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            if (offline) i.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
            i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            answerRecognizer.startListening(i);
        } catch (Throwable t) {
            dp(app).edit().putInt("lErr", -3).apply();
            retryListen(app, 600);
        }
    }

    private static void retryListen(final Context app, long delayMs) {
        MAIN.postDelayed(new Runnable() { @Override public void run() { listenOnce(app); } }, delayMs);
    }

    /** true if the user said "pickup" / "decline" (or similar) and we acted on it */
    private static boolean checkHeard(final Context app, Bundle b, boolean isFinal) {
        if (!ringing || !listening || b == null) return false;
        ArrayList<String> list = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (list == null || list.isEmpty()) return false;
        if (list.get(0) != null) setL(app, "lHeard", list.get(0).length() > 60 ? list.get(0).substring(0, 60) : list.get(0));
        for (final String heard : list) {
            if (heard == null) continue;
            if (OfflineVoiceCommandEngine.isDeclineCommand(heard)) {
                stopAnswerListening();
                setL(app, "lAct", "declining");
                if (declineRingingCall(app)) { setL(app, "lAct", "declined"); return true; }
                // endCall() refused (some phones): try the on-screen Decline button through Accessibility
                OfflineVoiceCommandEngine.handle(app, heard, new OfflineVoiceCommandEngine.Result() {
                    @Override public void onHandled(String message) {
                        boolean ok = message != null && message.startsWith("Declining");
                        setL(app, "lAct", ok ? "declined (screen button)" : "decline FAILED: " + message);
                        if (!ok && message != null) speakPlain(app, message);
                    }
                });
                return true;
            }
            if (!OfflineVoiceCommandEngine.isAnswerCommand(heard)) continue;
            stopAnswerListening();
            setL(app, "lAct", "answering");
            OfflineVoiceCommandEngine.handle(app, heard, new OfflineVoiceCommandEngine.Result() {
                @Override public void onHandled(String message) {
                    boolean ok = message != null && message.startsWith("Answering");
                    setL(app, "lAct", ok ? "answered" : "answer FAILED: " + message);
                    // say something only when answering was NOT possible (permission missing etc.)
                    if (!ok && message != null) speakPlain(app, message);
                }
            });
            return true;
        }
        return false;
    }

    /** Settings > "Test pickup / decline listening": listens 9 seconds with the same recognizer and says what it would have done. */
    interface ListenTestResult { void done(org.json.JSONObject result); }
    static void testListen(final Context app, final ListenTestResult cb) {
        MAIN.post(new Runnable() { @Override public void run() {
            final org.json.JSONObject res = new org.json.JSONObject();
            try {
                res.put("micSvc", AureonCallListenerService.micForeground);
                if (ContextCompat.checkSelfPermission(app, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { res.put("error", -1); cb.done(res); return; }
                if (!SpeechRecognizer.isRecognitionAvailable(app)) { res.put("error", -2); cb.done(res); return; }
            } catch (Exception ignored) { }
            stopAnswerListening();
            holdMic();
            final boolean[] finished = {false};
            final SpeechRecognizer[] rec = {null};
            final String[] heard = {""};
            final int[] err = {0};
            final Runnable finish = new Runnable() { @Override public void run() {
                if (finished[0]) return;
                finished[0] = true;
                try { if (rec[0] != null) { rec[0].cancel(); rec[0].destroy(); } } catch (Throwable ignored) { }
                releaseMic();
                try {
                    res.put("heard", heard[0]); res.put("error", err[0]);
                    res.put("wouldAnswer", OfflineVoiceCommandEngine.isAnswerPhrase(heard[0]));
                    res.put("wouldDecline", OfflineVoiceCommandEngine.isDeclineCommand(heard[0], false));
                } catch (Exception ignored) { }
                cb.done(res);
            } };
            try {
                boolean onDevice = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && SpeechRecognizer.isOnDeviceRecognitionAvailable(app);
                rec[0] = onDevice ? SpeechRecognizer.createOnDeviceSpeechRecognizer(app) : SpeechRecognizer.createSpeechRecognizer(app);
                rec[0].setRecognitionListener(new RecognitionListener() {
                    @Override public void onReadyForSpeech(Bundle params) {}
                    @Override public void onBeginningOfSpeech() {}
                    @Override public void onRmsChanged(float rmsdB) {}
                    @Override public void onBufferReceived(byte[] buffer) {}
                    @Override public void onEndOfSpeech() {}
                    @Override public void onEvent(int eventType, Bundle params) {}
                    @Override public void onError(int error) { err[0] = error; MAIN.post(finish); }
                    @Override public void onPartialResults(Bundle partial) {
                        ArrayList<String> l = partial == null ? null : partial.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        if (l != null && !l.isEmpty() && l.get(0) != null) heard[0] = l.get(0);
                    }
                    @Override public void onResults(Bundle results) {
                        ArrayList<String> l = results == null ? null : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        if (l != null && !l.isEmpty() && l.get(0) != null) heard[0] = l.get(0);
                        MAIN.post(finish);
                    }
                });
                Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN");
                i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, app.getPackageName());
                i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
                rec[0].startListening(i);
                MAIN.postDelayed(finish, 9000);
            } catch (Throwable t) { err[0] = -3; MAIN.post(finish); }
        } });
    }

    private static void speakPlain(Context appContext, String text) {
        warmUp(appContext);
        if (sharedEngineReady) sharedEngine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "aureon_call_msg");
    }

    private static void speak(Context appContext, String text) {
        warmUp(appContext); // no-op if already warmed/warming
        prepareAudio(appContext);
        if (sharedEngineReady) {
            applyAvaVoice(sharedEngine, text.matches("(?s).*[\\u0900-\\u097F].*") ? "hi" : "en");
            int r = sharedEngine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "aureon_call_announce");
            if (r == TextToSpeech.SUCCESS) return;
            markDiag(appContext, "speakError", r);
            resetEngine(appContext);   // the speech service died: rebuild it and speak this time through the one-off engine below
        }
        // Engine not ready yet (very first call right after boot, before
        // warmUp() finished) — fall back to a one-off engine for just this
        // announcement so the caller's name still gets spoken.
        final TextToSpeech[] fallback = new TextToSpeech[1];
        fallback[0] = new TextToSpeech(appContext.getApplicationContext(), status -> {
            if (status != TextToSpeech.SUCCESS || fallback[0] == null) return;
            applyAvaVoice(fallback[0], "en");
            try { fallback[0].setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_ACCESSIBILITY).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()); } catch (Throwable ignored) { }
            fallback[0].setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String utteranceId) { markSpoke(appContext); noteLatency(appContext); }
                @Override public void onDone(String utteranceId) { releaseAudio(appContext); shutdownQuietly(); fireScreenDone(); startAnswerListening(appContext.getApplicationContext()); }
                @Override public void onError(String utteranceId) { releaseAudio(appContext); shutdownQuietly(); fireScreenDone(); startAnswerListening(appContext.getApplicationContext()); }
                private void shutdownQuietly() {
                    if (fallback[0] != null) {
                        try { fallback[0].shutdown(); } catch (Exception ignored) {}
                        fallback[0] = null;
                    }
                }
            });
            fallback[0].speak(text, TextToSpeech.QUEUE_FLUSH, null, "aureon_call_announce");
        });
    }

    private static volatile String pendingRest;   // the remainder to speak right after "part1", set by speakSplit() and consumed by speakRestIfAny()

    /** Speaks firstPart alone (id "aureon_call_announce_part1"); its onDone/onStop/onError releases the held call and then
     *  speaks restText (id "aureon_call_announce", same as a normal single-part announcement from here on). Only the already-warm
     *  shared engine gets this treatment; the rare case where TTS was not warmed up yet falls back to speaking fullFallbackText
     *  as ONE line (like before v60) rather than risk the extra complexity on a path that is already slow either way. */
    private static void speakSplit(Context appContext, String firstPart, String fullFallbackText, String restText) {
        warmUp(appContext);
        prepareAudio(appContext);
        if (sharedEngineReady) {
            pendingRest = restText;
            applyAvaVoice(sharedEngine, firstPart.matches("(?s).*[\\u0900-\\u097F].*") ? "hi" : "en");
            int r = sharedEngine.speak(firstPart, TextToSpeech.QUEUE_FLUSH, null, "aureon_call_announce_part1");
            if (r == TextToSpeech.SUCCESS) return;
            pendingRest = null;
            markDiag(appContext, "speakError", r);
            resetEngine(appContext);
        }
        speak(appContext, fullFallbackText);
    }

    /** Runs after "part1" (the held, single-word part) is done: queues the rest of the line, or - if that is not possible for
     *  any reason - just moves on as if the whole announcement were finished. */
    private static void speakRestIfAny(Context appContext) {
        String rest = pendingRest;
        pendingRest = null;
        if (rest != null && sharedEngineReady) {
            applyAvaVoice(sharedEngine, rest.matches("(?s).*[\\u0900-\\u097F].*") ? "hi" : "en");
            int r = sharedEngine.speak(rest, TextToSpeech.QUEUE_ADD, null, "aureon_call_announce");
            if (r == TextToSpeech.SUCCESS) return;
        }
        releaseAudio(appContext);
        startAnswerListening(appContext);
    }


    /** Called by AureonCallScreeningService the moment Android announces an incoming call (with the number). */
    static void onScreenedCall(final Context app, String number) { onScreenedCall(app, number, null); }

    /** Marks that Android's call screening really reached Aureon for this ring (regardless of whether a name was spoken). */
    static void noteScreenCalled(Context app) { dp(app).edit().putLong("screenAt", System.currentTimeMillis()).apply(); }

    /** Returns true when the name is being spoken and "onDone" will run when it is finished; false = nothing to wait for, let the call through now. */
    static boolean onScreenedCall(final Context app, String number, Runnable onDone) {
        screenStartMs = System.currentTimeMillis();
        warmUp(app);
        final String num = number == null ? "" : number.trim();
        final String digits = num.replaceAll("[^0-9]", "");
        final String name = digits.isEmpty() ? null : lookupContactName(app, num);
        saveDiag(app, !digits.isEmpty(), name != null, digits.isEmpty());
        beginRing(app);
        ringing = true;                                           // the pickup / decline listener needs this
        MAIN.postDelayed(new Runnable() { @Override public void run() { ringing = false; } }, 60000);   // safety if the IDLE broadcast never comes
        if (handledByAway(app, num, name == null ? "" : name)) return false;
        screenDone = onDone;
        boolean spoke;
        if (name != null) {
            // v60: say the name ALONE first and release the held call the instant that one word is done, so the ringtone
            // can start right away; the remaining two repeats play over the ringtone instead of delaying it further.
            spoke = announceOnce(app, callKey(digits, num), name, callLine(name), name + ", " + name + " is calling");
        } else {
            String line = digits.isEmpty() ? "Unknown number is calling" : ("Incoming call from " + spellNumber(num));
            spoke = announceOnce(app, digits.isEmpty() ? "private" : callKey(digits, num), line);
        }
        if (!spoke) { screenDone = null; return false; }
        return onDone != null;
    }

    /** "decline" / "kat": rejects the ringing call (needs the Phone permission that also lets Ava answer). */
    static boolean declineRingingCall(Context app) {
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P
                    || ContextCompat.checkSelfPermission(app, Manifest.permission.ANSWER_PHONE_CALLS) != PackageManager.PERMISSION_GRANTED) return false;
            android.telecom.TelecomManager tm = (android.telecom.TelecomManager) app.getSystemService(Context.TELECOM_SERVICE);
            if (tm == null) return false;
            return tm.endCall();
        } catch (Throwable t) { return false; }
    }


    /** Ava's own voice, the same settings the in-app Ava uses: English-India (Hindi-India for Devanagari), pitch 1.12, speed 1.02. */
    static void applyAvaVoice(TextToSpeech t, String lang) {
        try {
            Locale want = "hi".equals(lang) ? new Locale("hi", "IN") : new Locale("en", "IN");
            t.setLanguage(t.isLanguageAvailable(want) >= TextToSpeech.LANG_AVAILABLE ? want : Locale.getDefault());
            t.setPitch(1.12f);
            t.setSpeechRate(1.02f);
        } catch (Throwable ignored) { /* keep the engine's default voice */ }
    }

    // ---- audibility while the phone rings + a small diagnostic record the app can show ----
    private static final String DIAG = "aureon_call_diag";
    private static int savedMusicVol = -1, savedAccVol = -1;
    private static AudioFocusRequest focusReq;

    private static SharedPreferences dp(Context c) { return c.getApplicationContext().getSharedPreferences(DIAG, Context.MODE_PRIVATE); }
    private static void saveDiag(Context c, boolean numberSeen, boolean nameFound, boolean generic) {
        dp(c).edit().putLong("at", System.currentTimeMillis()).putBoolean("numberSeen", numberSeen).putBoolean("nameFound", nameFound)
                .putBoolean("generic", generic).putBoolean("spoke", false).putBoolean("test", false).putString("note", "").apply();
    }
    private static void markSpoke(Context c) { dp(c).edit().putBoolean("spoke", true).apply(); }
    private static void markDiag(Context c, String note, int code) { dp(c).edit().putString("note", note + ":" + code).apply(); }

    /** Ask for audio focus like TalkBack does and lift a very low volume, so the voice is not drowned by (or lost to) the ringtone. */
    private static void prepareAudio(Context c) {
        try {
            AudioManager am = (AudioManager) c.getApplicationContext().getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                focusReq = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                        .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_ACCESSIBILITY).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()).build();
                am.requestAudioFocus(focusReq);
            }
            try {
                if (savedMusicVol < 0) {
                    int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC), cur = am.getStreamVolume(AudioManager.STREAM_MUSIC), floor = Math.max(1, (int) (max * 0.75));
                    if (cur < floor) { savedMusicVol = cur; am.setStreamVolume(AudioManager.STREAM_MUSIC, floor, 0); }
                }
            } catch (Throwable ignored) { }
            try {
                if (savedAccVol < 0) {
                    int max = am.getStreamMaxVolume(10), cur = am.getStreamVolume(10), floor = Math.max(1, (int) (max * 0.75));   // 10 = STREAM_ACCESSIBILITY
                    if (max > 0 && cur < floor) { savedAccVol = cur; am.setStreamVolume(10, floor, 0); }
                }
            } catch (Throwable ignored) { }
            final Context app = c.getApplicationContext();
            MAIN.postDelayed(new Runnable() { @Override public void run() { releaseAudio(app); } }, 15000);   // safety: never keep the volume raised
        } catch (Throwable ignored) { }
    }

    private static void releaseAudio(Context c) {
        try {
            AudioManager am = (AudioManager) c.getApplicationContext().getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            if (savedMusicVol >= 0) { am.setStreamVolume(AudioManager.STREAM_MUSIC, savedMusicVol, 0); savedMusicVol = -1; }
            if (savedAccVol >= 0) { am.setStreamVolume(10, savedAccVol, 0); savedAccVol = -1; }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusReq != null) { am.abandonAudioFocusRequest(focusReq); focusReq = null; }
        } catch (Throwable ignored) { }
    }

    /** What the Settings screen shows: did the last real call give us a number, was the contact found, did the voice actually start. */
    static org.json.JSONObject diag(Context c) {
        org.json.JSONObject o = new org.json.JSONObject();
        try {
            SharedPreferences p = dp(c);
            o.put("at", p.getLong("at", 0)); o.put("numberSeen", p.getBoolean("numberSeen", false)); o.put("nameFound", p.getBoolean("nameFound", false));
            o.put("generic", p.getBoolean("generic", false)); o.put("spoke", p.getBoolean("spoke", false)); o.put("note", p.getString("note", ""));
            o.put("test", p.getBoolean("test", false));
            o.put("lStarted", p.getBoolean("lStarted", false)); o.put("lHeard", p.getString("lHeard", "")); o.put("lAct", p.getString("lAct", "")); o.put("lErr", p.getInt("lErr", 0));
            o.put("micSvc", AureonCallListenerService.micForeground);
            o.put("lat", p.getLong("lat", 0));
            o.put("screenAt", p.getLong("screenAt", 0));
            o.put("ttsReady", sharedEngineReady);
            AudioManager am = (AudioManager) c.getApplicationContext().getSystemService(Context.AUDIO_SERVICE);
            if (am != null) {
                o.put("mediaVol", am.getStreamVolume(AudioManager.STREAM_MUSIC)); o.put("mediaMax", am.getStreamMaxVolume(AudioManager.STREAM_MUSIC));
                o.put("ringerMode", am.getRingerMode());
            }
            NotificationManager nm = (NotificationManager) c.getApplicationContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) o.put("dnd", nm.getCurrentInterruptionFilter() > 1);
        } catch (Exception ignored) { }
        return o;
    }

    /** Settings > "Test caller voice": speaks a sample line the same way a real call would. */
    static void testAnnounce(Context c) {
        dp(c).edit().putLong("at", System.currentTimeMillis()).putBoolean("test", true).putBoolean("numberSeen", true).putBoolean("nameFound", true)
                .putBoolean("generic", false).putBoolean("spoke", false).putString("note", "").apply();
        speak(c.getApplicationContext(), "Test caller is calling");
    }
}
