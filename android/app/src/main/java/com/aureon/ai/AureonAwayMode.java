package com.aureon.ai;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.telecom.TelecomManager;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.Locale;

/**
 * Away mode. While the owner is busy ("nahane ja raha hu, 20 minute"), an incoming call is answered by Ava:
 * she says who she is (an AI assistant, and that the call is recorded), listens to the caller, answers with the
 * help of the server (/api/away/reply), remembers the whole talk and, when the owner is back, the app reports it.
 *
 * HOW the audio works (Android does not let apps play into / record a phone call directly): the call is put on
 * SPEAKERPHONE, Ava's voice comes out of the loudspeaker and the phone's own microphone carries it to the caller;
 * the same microphone is used to hear the caller. Some phones silence the microphone for other apps during a call —
 * then Ava notices (no audio), says goodbye, and the log says "awaaz capture nahi hui".
 */
final class AureonAwayMode {
    private static final String PREFS = "aureon_away";
    private static final String CHANNEL = "aureon_away";
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final int MAX_TURNS = 6;

    // ---- the live call ----
    private static boolean inSession = false, weAnswered = false, finishing = false, offhookHandled = false;
    private static String sNumber = "", sName = "";
    private static long sStart = 0;
    private static JSONArray sTranscript = new JSONArray();
    private static int sTurns = 0, sSilent = 0, sHardErrors = 0;
    private static Runnable pendingAnswer;
    private static TextToSpeech tts;
    private static boolean ttsReady = false;
    private static SpeechRecognizer rec;
    private static int savedVol = -1, savedCallVol = -1;
    private static boolean ttsStarted = false;
    private static boolean savedSpeaker = false;
    // ---- night screening (v59): Ava asks who/what first, then rings the owner with the purpose ----
    private static boolean sNight = false, nightHandedOff = false;
    private static int sNightTurns = 0;
    private static String sPurpose = "", sWho = "";
    private static Runnable nightTimeout;
    private static final int NIGHT_NOTI = 7433;

    private AureonAwayMode() {}

    // ================= settings / log =================

    private static SharedPreferences sp(Context c) { return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    static boolean isActive(Context c) {
        SharedPreferences p = sp(c);
        if (!p.getBoolean("active", false)) return false;
        if (p.getLong("until", 0) < System.currentTimeMillis()) { p.edit().putBoolean("active", false).apply(); return false; }
        return true;
    }

    static void start(Context c, String backendUrl, String token, String reason, String owner, long untilMs, String lang) {
        sp(c).edit().putString("lang", "hi".equals(lang) ? "hi" : "en").putBoolean("active", true).putString("backend", backendUrl.replaceAll("/+$", "")).putString("token", token)
                .putString("reason", reason).putString("owner", owner).putLong("until", untilMs).apply();
    }

    /** "en" (default) or "hi" (Hinglish): what Ava says on the call and what the notification says. Set from the app's language toggle. */
    private static boolean en(Context c) { return sNight ? AureonNightMode.english(c) : !"hi".equals(sp(c).getString("lang", "en")); }
    private static String L(Context c, String english, String hinglish) { return en(c) ? english : hinglish; }

    static void stop(Context c) { sp(c).edit().putBoolean("active", false).putString("token", "").apply(); }

    static JSONObject status(Context c) {
        JSONObject o = new JSONObject();
        try {
            SharedPreferences p = sp(c);
            o.put("active", isActive(c));
            o.put("until", p.getLong("until", 0));
            o.put("reason", p.getString("reason", ""));
            o.put("calls", new JSONArray(p.getString("log", "[]")));
        } catch (Exception ignored) { }
        return o;
    }

    static void markReported(Context c) {
        try {
            JSONArray a = new JSONArray(sp(c).getString("log", "[]"));
            for (int i = 0; i < a.length(); i++) a.getJSONObject(i).put("reported", true);
            sp(c).edit().putString("log", a.toString()).apply();
        } catch (Exception ignored) { }
    }

    private static synchronized void appendLog(Context c, JSONObject entry) {
        try {
            JSONArray a = new JSONArray(sp(c).getString("log", "[]"));
            a.put(entry);
            JSONArray keep = new JSONArray();
            for (int i = Math.max(0, a.length() - 30); i < a.length(); i++) keep.put(a.get(i));
            sp(c).edit().putString("log", keep.toString()).apply();
        } catch (Exception ignored) { }
    }

    // ================= call lifecycle (driven by AureonCallAnnouncer) =================

    /** A call is ringing and away mode is on: answer it after a short delay. */
    static void onRinging(final Context app, final String number, final String name) { beginSession(app, number, name, false); }

    /** Night screening: same as above, but Ava first asks who/what, and the ringtone is silenced until she has rung the owner. */
    static void onRingingNight(final Context app, final String number, final String name) {
        AureonNightMode.markSilence();   // read by the call screening service when it releases this call
        beginSession(app, number, name, true);
    }

    static boolean nightSessionActive() { return inSession && sNight; }

    private static void beginSession(final Context app, final String number, final String name, final boolean night) {
        MAIN.post(new Runnable() { @Override public void run() {
            if (inSession) return;
            inSession = true; weAnswered = false; finishing = false; offhookHandled = false;
            sNight = night; nightHandedOff = false; nightAnnounced = false; nightRinging = false; sNightTurns = 0; sPurpose = ""; sWho = "";
            sNumber = number == null ? "" : number; sName = name == null ? "" : name;
            sStart = System.currentTimeMillis(); sTranscript = new JSONArray();
            sTurns = 0; sSilent = 0; sHardErrors = 0; ttsStarted = false;
            initTts(app);
            pendingAnswer = new Runnable() { @Override public void run() {
                pendingAnswer = null;
                if (!inSession) return;
                if (!answerNow(app)) {
                    if (sNight) AureonRepeatCaller.ringOwner(app);   // the ringtone was silenced for Ava: never let a night call go unnoticed
                    finishSession(app, "noanswerperm");
                }
            } };
            MAIN.postDelayed(pendingAnswer, 2500);
            if (night) MAIN.postDelayed(new Runnable() { @Override public void run() {
                if (inSession && sNight && !weAnswered && !nightHandedOff) AureonRepeatCaller.ringOwner(app);   // watchdog: Ava did not pick up in time
            } }, 9000);
        } });
    }

    /** The phone went off-hook. If it was our answer, start talking; if the owner picked up by hand, step aside. */
    static void onOffhook(final Context app) {
        MAIN.post(new Runnable() { @Override public void run() {
            if (!inSession || finishing) return;
            if (!weAnswered) { cancelPending(); resetSession(app); return; }   // owner answered himself
            if (offhookHandled) return;   // the static AND the service receiver both report the same OFFHOOK
            offhookHandled = true;
            audioForCall(app, true);
            MAIN.postDelayed(new Runnable() { @Override public void run() { reassertSpeaker(app); } }, 700);
            MAIN.postDelayed(new Runnable() { @Override public void run() { reassertSpeaker(app); } }, 1800);
            MAIN.postDelayed(new Runnable() { @Override public void run() {
                if (!inSession || finishing) return;
                SharedPreferences p = sp(app);
                String owner = p.getString("owner", "sir"), reason = p.getString("reason", L(app, "is busy right now", "abhi busy hain"));
                if (sNight) {
                    String o = AureonNightMode.owner(app);
                    say(app, L(app,
                            "Hello, this is Ava, " + o + "'s AI assistant. It is night time. Please tell me your name and what the call is about. This conversation is being recorded.",
                            "Namaste, main Ava hoon, " + o + " ki AI assistant. Abhi raat ka samay hai. Aap apna naam aur kaam bata dijiye. Ye baat-cheet record ho rahi hai."),
                            "away_say");
                    return;
                }
                say(app, L(app,
                        "Hello, this is Ava, " + owner + "'s AI assistant. " + owner + " " + reason + ". This conversation is being recorded. Please tell me your name and your message.",
                        "Namaste, main Ava hoon, " + owner + " ki AI assistant. " + owner + " " + reason + ". Ye baat-cheet record ho rahi hai. Aap apna naam aur message bol dijiye."),
                        "away_say");
            } }, 1500);
        } });
    }

    /** The call is over (hang-up from either side). */
    static void onIdle(final Context app) {
        MAIN.post(new Runnable() { @Override public void run() { if (inSession) finishSession(app, null); } });
    }

    private static boolean answerNow(Context app) {
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O
                    || ContextCompat.checkSelfPermission(app, Manifest.permission.ANSWER_PHONE_CALLS) != PackageManager.PERMISSION_GRANTED) return false;
            TelecomManager tm = (TelecomManager) app.getSystemService(Context.TELECOM_SERVICE);
            if (tm == null) return false;
            weAnswered = true;
            tm.acceptRingingCall();
            return true;
        } catch (Throwable t) { weAnswered = false; return false; }
    }

    private static void endCall(Context app) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    && ContextCompat.checkSelfPermission(app, Manifest.permission.ANSWER_PHONE_CALLS) == PackageManager.PERMISSION_GRANTED) {
                TelecomManager tm = (TelecomManager) app.getSystemService(Context.TELECOM_SERVICE);
                if (tm != null) tm.endCall();
            }
        } catch (Throwable ignored) { }
    }

    private static void cancelPending() { if (pendingAnswer != null) { MAIN.removeCallbacks(pendingAnswer); pendingAnswer = null; } }

    private static void resetSession(Context app) {
        if (nightTimeout != null) { MAIN.removeCallbacks(nightTimeout); nightTimeout = null; }
        if (sNight) { AureonRepeatCaller.onCallEnded(app); cancelNightNoti(app); }
        sNight = false; nightHandedOff = false; nightAnnounced = false; nightRinging = false; sNightTurns = 0; sPurpose = ""; sWho = "";
        stopRec(); stopTtsNow(); audioForCall(app, false);
        inSession = false; weAnswered = false; finishing = false; offhookHandled = false;
    }

    // ================= talking =================

    private static void initTts(final Context app) {
        if (tts != null) return;
        tts = new TextToSpeech(app.getApplicationContext(), new TextToSpeech.OnInitListener() {
            @Override public void onInit(int status) {
                ttsReady = (status == TextToSpeech.SUCCESS);
                if (!ttsReady) return;
                try {
                    Locale want = en(app) ? new Locale("en", "IN") : new Locale("hi", "IN");
                    tts.setLanguage(tts.isLanguageAvailable(want) >= TextToSpeech.LANG_AVAILABLE ? want : Locale.getDefault());
                    tts.setPitch(1.12f); tts.setSpeechRate(1.02f);   // Ava's own voice settings
                    // VOICE_COMMUNICATION = the in-call stream. Plain MEDIA is muted or ducked by most phones while a call is active.
                    tts.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
                } catch (Throwable ignored) { }
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(String id) { ttsStarted = true; }
                    @Override public void onError(String id) { onSpoken(app, id); }
                    @Override public void onDone(String id) { onSpoken(app, id); }
                });
            }
        });
    }

    private static void onSpoken(final Context app, final String id) {
        MAIN.post(new Runnable() { @Override public void run() {
            if (!inSession) return;
            if ("night_hold".equals(id)) { nightAnnounce(app); return; }
            if ("night_announce".equals(id)) { nightRing(app); return; }
            if ("away_end".equals(id) || "away_bye".equals(id)) { MAIN.postDelayed(new Runnable() { @Override public void run() { endCall(app); } }, 600); return; }
            if (finishing) return;
            if ("away_say".equals(id)) MAIN.postDelayed(new Runnable() { @Override public void run() { listen(app); } }, 350);
        } });
    }

    private static void say(final Context app, final String text, final String utteranceId) {
        try { sTranscript.put(new JSONObject().put("who", "ava").put("text", text)); } catch (Exception ignored) { }
        if (tts != null && ttsReady) tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId);
        else MAIN.postDelayed(new Runnable() { @Override public void run() { if (tts != null && ttsReady && inSession) tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId); } }, 1200);
    }

    private static void stopTtsNow() { try { if (tts != null) tts.stop(); } catch (Throwable ignored) { } }

    private static void routeToSpeaker(AudioManager am) {
        try { am.setSpeakerphoneOn(true); } catch (Throwable ignored) { }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {   // Android 12+: setSpeakerphoneOn alone is often ignored
                for (android.media.AudioDeviceInfo d : am.getAvailableCommunicationDevices()) {
                    if (d.getType() == android.media.AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) { am.setCommunicationDevice(d); break; }
                }
            }
        } catch (Throwable ignored) { }
    }

    private static void audioForCall(Context app, boolean on) {
        try {
            AudioManager am = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            if (on) {
                if (savedVol >= 0) return;
                savedSpeaker = am.isSpeakerphoneOn();
                savedVol = am.getStreamVolume(AudioManager.STREAM_MUSIC);
                savedCallVol = am.getStreamVolume(AudioManager.STREAM_VOICE_CALL);
                routeToSpeaker(am);
                // loud enough for the phone's own microphone to carry Ava's voice to the caller
                am.setStreamVolume(AudioManager.STREAM_VOICE_CALL, am.getStreamMaxVolume(AudioManager.STREAM_VOICE_CALL), 0);
                am.setStreamVolume(AudioManager.STREAM_MUSIC, Math.max(savedVol, (int) (am.getStreamMaxVolume(AudioManager.STREAM_MUSIC) * 0.85)), 0);
            } else {
                try { am.setSpeakerphoneOn(savedSpeaker); } catch (Throwable ignored) { }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) { try { am.clearCommunicationDevice(); } catch (Throwable ignored) { } }
                if (savedVol >= 0) am.setStreamVolume(AudioManager.STREAM_MUSIC, savedVol, 0);
                if (savedCallVol >= 0) am.setStreamVolume(AudioManager.STREAM_VOICE_CALL, savedCallVol, 0);
                savedVol = -1; savedCallVol = -1;
            }
        } catch (Throwable ignored) { }
    }

    /** The phone often resets the route right after the call connects: push it to the speaker again a moment later. */
    private static void reassertSpeaker(final Context app) {
        try {
            AudioManager am = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
            if (am != null && inSession && weAnswered && !finishing) routeToSpeaker(am);
        } catch (Throwable ignored) { }
    }

    private static String diagNow(Context app) {
        try {
            AudioManager am = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
            return "speaker=" + (am != null && am.isSpeakerphoneOn()) + ", tts=" + ttsReady + ", voiceStarted=" + ttsStarted
                    + (am != null ? ", callVol=" + am.getStreamVolume(AudioManager.STREAM_VOICE_CALL) + "/" + am.getStreamMaxVolume(AudioManager.STREAM_VOICE_CALL) : "");
        } catch (Throwable t) { return "diag n/a"; }
    }

    // ================= listening =================

    private static void stopRec() {
        if (rec != null) {
            try { rec.cancel(); } catch (Throwable ignored) { }
            try { rec.destroy(); } catch (Throwable ignored) { }
            rec = null;
        }
    }

    private static void listen(final Context app) {
        if (!inSession || finishing) return;
        if (ContextCompat.checkSelfPermission(app, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED || !SpeechRecognizer.isRecognitionAvailable(app)) {
            goodbye(app, L(app, "Sorry, I cannot hear you. Please send an SMS and I will let him know.", "Maaf kijiye, mujhe aapki awaaz sunai nahi de rahi. Aap SMS bhej dijiye, main sir ko bata dungi."), "noaudio");
            return;
        }
        stopRec();
        try {
            rec = SpeechRecognizer.createSpeechRecognizer(app);
            rec.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle params) {}
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float rmsdB) {}
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onEvent(int eventType, Bundle params) {}
                @Override public void onPartialResults(Bundle partialResults) {}
                @Override public void onError(int error) { handleRecError(app, error); }
                @Override public void onResults(Bundle results) {
                    ArrayList<String> l = results == null ? null : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    String said = (l == null || l.isEmpty() || l.get(0) == null) ? "" : l.get(0).trim();
                    if (said.isEmpty()) { handleRecError(app, SpeechRecognizer.ERROR_NO_MATCH); return; }
                    sSilent = 0; sHardErrors = 0;
                    onCallerSaid(app, said);
                }
            });
            Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, en(app) ? "en-IN" : "hi-IN");
            i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, app.getPackageName());
            i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            rec.startListening(i);
        } catch (Throwable t) { handleRecError(app, SpeechRecognizer.ERROR_CLIENT); }
    }

    private static void handleRecError(final Context app, final int error) {
        MAIN.post(new Runnable() { @Override public void run() {
            if (!inSession || finishing) return;
            boolean quiet = error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT;
            if (quiet) sSilent++; else sHardErrors++;
            if (sNight && (sHardErrors >= 3 || sSilent >= 3)) { nightNoAudio(app); return; }
            if (sHardErrors >= 3) { goodbye(app, L(app, "Sorry, I cannot hear you. Please send an SMS and I will let him know.", "Maaf kijiye, mujhe aapki awaaz sunai nahi de rahi. Aap SMS bhej dijiye, main sir ko bata dungi."), "noaudio"); return; }
            if (sSilent >= 3) { goodbye(app, L(app, "I did not hear anything. I will tell him that you called. Thank you.", "Koi awaaz nahi aayi. Main sir ko bata dungi ki aapne call kiya tha. Dhanyavaad."), "silent"); return; }
            MAIN.postDelayed(new Runnable() { @Override public void run() { listen(app); } }, error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY ? 900 : 400);
        } });
    }

    private static void goodbye(Context app, String text, String reasonTag) {
        finishing = true;                  // no more listening; the call ends once this is spoken
        try { sTranscript.put(new JSONObject().put("who", "sys").put("text", "[" + reasonTag + "]")); } catch (Exception ignored) { }
        stopRec();
        finishingTag = reasonTag;
        if (tts != null && ttsReady) tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "away_bye");
        final Context a = app;
        MAIN.postDelayed(new Runnable() { @Override public void run() { endCall(a); } }, 5500);
    }
    private static String finishingTag = null;

    private static void onCallerSaid(final Context app, final String said) {
        MAIN.post(new Runnable() { @Override public void run() {
            if (!inSession || finishing) return;
            try { sTranscript.put(new JSONObject().put("who", "caller").put("text", said)); } catch (Exception ignored) { }
            if (sNight) { nightHandle(app, said); return; }
            sTurns++;
            final int turn = sTurns;
            new Thread(new Runnable() { @Override public void run() {
                final String[] r = askServer(app, said);       // {reply, end}
                MAIN.post(new Runnable() { @Override public void run() {
                    if (!inSession || finishing) return;
                    boolean end = "1".equals(r[1]) || turn >= MAX_TURNS;
                    if (end) {
                        finishing = true; stopRec();
                        try { sTranscript.put(new JSONObject().put("who", "ava").put("text", r[0])); } catch (Exception ignored) { }
                        if (tts != null && ttsReady) tts.speak(r[0], TextToSpeech.QUEUE_FLUSH, null, "away_end");
                        MAIN.postDelayed(new Runnable() { @Override public void run() { endCall(app); } }, 7000);   // safety if the voice never reports done
                    } else say(app, r[0], "away_say");
                } });
            } }).start();
        } });
    }

    /** Ask the server for Ava's next sentence; if the net is down use a simple script so the caller is never left hanging. */
    private static String[] askServer(Context app, String said) {
        HttpURLConnection c = null;
        try {
            SharedPreferences p = sp(app);
            String base = p.getString("backend", ""), token = p.getString("token", "");
            if (base.isEmpty() || token.isEmpty()) throw new Exception("no server");
            JSONArray hist = new JSONArray();
            int from = Math.max(0, sTranscript.length() - 9);
            for (int i = from; i < sTranscript.length() - 1; i++) {      // everything before the line just said
                JSONObject t = sTranscript.getJSONObject(i);
                if ("sys".equals(t.optString("who"))) continue;
                hist.put(new JSONObject().put("who", t.optString("who")).put("text", t.optString("text")));
            }
            JSONObject body = new JSONObject().put("callerSaid", said).put("history", hist).put("callerName", sName);
            c = (HttpURLConnection) new URL(base + "/api/away/reply").openConnection();
            c.setRequestMethod("POST"); c.setConnectTimeout(6000); c.setReadTimeout(11000); c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json"); c.setRequestProperty("x-away-key", token);
            try (OutputStream os = c.getOutputStream()) { os.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
            if (c.getResponseCode() != 200) throw new Exception("http " + c.getResponseCode());
            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[2048]; int n; java.io.InputStream in = c.getInputStream();
            while ((n = in.read(buf)) > 0 && bo.size() < 20000) bo.write(buf, 0, n);
            JSONObject j = new JSONObject(bo.toString("UTF-8"));
            String reply = j.optString("reply", "").trim();
            if (reply.isEmpty()) throw new Exception("empty");
            return new String[]{reply, j.optBoolean("end", false) ? "1" : "0"};
        } catch (Throwable t) {
            return sTurns <= 1
                    ? new String[]{L(app, "Okay. Please tell me your name and your message and I will pass it on.", "Theek hai. Aap apna naam aur zaroori message bata dijiye, main sir ko bata dungi."), "0"}
                    : new String[]{L(app, "Understood, I will tell him. Thank you.", "Samajh gayi, main sir ko bata dungi. Dhanyavaad."), "1"};
        } finally { if (c != null) c.disconnect(); }
    }

    // ================= night screening: ask, hold, announce, ring the owner =================

    /** The caller answered "who / what for". Ask again once if it was too short; then work out the purpose and hold the call. */
    private static void nightHandle(final Context app, final String said) {
        sNightTurns++;
        if (said.trim().length() < 8 && sNightTurns < 2) {
            say(app, L(app, "Sorry, I did not catch that. Who is speaking, and what is the work?", "Maaf kijiye, samajh nahi aaya. Aap kaun bol rahe hain aur kya kaam hai?"), "away_say");
            return;
        }
        finishing = true; stopRec();   // no more listening: the next steps are the hold line, the announcement and the ring
        new Thread(new Runnable() { @Override public void run() {
            final String[] wp = nightExtract(app, said);   // {name, purpose}
            MAIN.post(new Runnable() { @Override public void run() {
                if (!inSession) return;
                sPurpose = wp[1];
                sWho = !sName.isEmpty() ? sName : (!wp[0].isEmpty() ? wp[0] : L(app, "an unknown caller", "koi unknown caller"));
                String hold = L(app, "Thank you. Please hold on for a minute, I am calling him.", "Dhanyavaad. Ek minute rukiye, main unhe bula rahi hoon.");
                try { sTranscript.put(new JSONObject().put("who", "ava").put("text", hold)); } catch (Exception ignored) { }
                if (tts != null && ttsReady) tts.speak(hold, TextToSpeech.QUEUE_FLUSH, null, "night_hold");
                else nightAnnounce(app);
                MAIN.postDelayed(new Runnable() { @Override public void run() { if (inSession && sNight && !nightHandedOff) nightAnnounce(app); } }, 6000);   // safety if the voice never reports done
            } });
        } }).start();
    }

    /** Nothing could be heard from the caller (silent mic / silent caller): do not hang up, ring the owner with what we know. */
    private static void nightNoAudio(final Context app) {
        if (!inSession || !sNight || nightHandedOff || nightAnnounced || finishing) return;
        finishing = true; stopRec();
        sPurpose = L(app, "could not hear the caller", "caller ki awaaz nahi aayi");
        sWho = !sName.isEmpty() ? sName : (!sNumber.isEmpty() ? sNumber : L(app, "an unknown caller", "koi unknown caller"));
        String hold = L(app, "Please hold on for a minute, I am calling him.", "Ek minute rukiye, main unhe bula rahi hoon.");
        try { sTranscript.put(new JSONObject().put("who", "ava").put("text", hold)); } catch (Exception ignored) { }
        if (tts != null && ttsReady) tts.speak(hold, TextToSpeech.QUEUE_FLUSH, null, "night_hold");
        else nightAnnounce(app);
        MAIN.postDelayed(new Runnable() { @Override public void run() { if (inSession && sNight && !nightHandedOff) nightAnnounce(app); } }, 6000);
    }

    private static boolean nightAnnounced = false;

    private static void nightAnnounce(final Context app) {
        if (!inSession || !sNight || nightHandedOff || nightAnnounced) return;
        nightAnnounced = true;
        String o = AureonNightMode.owner(app);
        String line = L(app, o + ", " + sWho + " is calling. Work: " + sPurpose + ".", o + ", " + sWho + " ka call hai. Kaam: " + sPurpose + ".");
        try { sTranscript.put(new JSONObject().put("who", "ava").put("text", line)); } catch (Exception ignored) { }
        if (tts != null && ttsReady) tts.speak(line, TextToSpeech.QUEUE_FLUSH, null, "night_announce");
        else nightRing(app);
        MAIN.postDelayed(new Runnable() { @Override public void run() { if (inSession && sNight && !nightHandedOff) nightRing(app); } }, 7000);
    }

    private static boolean nightRinging = false;

    private static void nightRing(final Context app) {
        if (!inSession || !sNight || nightHandedOff || nightRinging) return;
        nightRinging = true;
        AureonRepeatCaller.ringOwner(app);                 // loud, even on silent / Do Not Disturb
        postNightNoti(app);                                // "Baat karo" / "Kaat do"
        nightTimeout = new Runnable() { @Override public void run() {
            nightTimeout = null;
            if (!inSession || nightHandedOff) return;
            AureonRepeatCaller.onCallEnded(app);
            String bye = L(app, "He cannot come to the phone right now. I have given him your message, he will get back to you. Thank you.",
                    "Wo abhi phone par nahi aa paaye. Maine aapka message de diya hai, wo aapko wapas call karenge. Dhanyavaad.");
            try { sTranscript.put(new JSONObject().put("who", "ava").put("text", bye)); } catch (Exception ignored) { }
            if (tts != null && ttsReady) tts.speak(bye, TextToSpeech.QUEUE_FLUSH, null, "away_bye");
            MAIN.postDelayed(new Runnable() { @Override public void run() { endCall(app); } }, 7000);
        } };
        MAIN.postDelayed(nightTimeout, 45000);
    }

    /** The owner tapped "Baat karo": stop the ring and Ava's voice, put the call back on the earpiece, and let him talk. */
    static void nightTakeOver(final Context app) {
        MAIN.post(new Runnable() { @Override public void run() {
            if (!inSession || !sNight || !weAnswered) return;
            nightHandedOff = true; finishing = true;
            if (nightTimeout != null) { MAIN.removeCallbacks(nightTimeout); nightTimeout = null; }
            AureonRepeatCaller.onCallEnded(app);
            stopRec(); stopTtsNow(); audioForCall(app, false);
            try { sTranscript.put(new JSONObject().put("who", "sys").put("text", "[handoff]")); } catch (Exception ignored) { }
            cancelNightNoti(app);
        } });
    }

    static void nightHangup(final Context app) {
        MAIN.post(new Runnable() { @Override public void run() { cancelNightNoti(app); if (inSession) endCall(app); } });
    }

    /** Short server call: who is it and what is the work, in a few words (it is spoken aloud). Falls back to the caller's own words. */
    private static String[] nightExtract(Context app, String said) {
        String raw = said.replaceAll("\\s+", " ").trim();
        String fallback = raw.length() > 90 ? raw.substring(0, 90) : raw;
        HttpURLConnection c = null;
        try {
            String base = AureonNightMode.backend(app), token = AureonNightMode.token(app);
            if (base.isEmpty() || token.isEmpty()) throw new Exception("no server");
            JSONObject body = new JSONObject().put("callerSaid", said).put("callerName", sName).put("lang", en(app) ? "en" : "hi");
            c = (HttpURLConnection) new URL(base + "/api/away/night-purpose").openConnection();
            c.setRequestMethod("POST"); c.setConnectTimeout(4000); c.setReadTimeout(6000); c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json"); c.setRequestProperty("x-away-key", token);
            try (OutputStream os = c.getOutputStream()) { os.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
            if (c.getResponseCode() != 200) throw new Exception("http");
            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[1024]; int n; java.io.InputStream in = c.getInputStream();
            while ((n = in.read(buf)) > 0 && bo.size() < 8000) bo.write(buf, 0, n);
            JSONObject j = new JSONObject(bo.toString("UTF-8"));
            String purpose = j.optString("purpose", "").trim(), name = j.optString("name", "").trim();
            return new String[]{name, purpose.isEmpty() ? fallback : purpose};
        } catch (Throwable t) {
            return new String[]{"", fallback};
        } finally { if (c != null) c.disconnect(); }
    }

    private static void postNightNoti(Context app) {
        try {
            NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel("aureon_night") == null)
                nm.createNotificationChannel(new NotificationChannel("aureon_night", "Night calls", NotificationManager.IMPORTANCE_HIGH));
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            Intent take = new Intent(app, AureonNightReceiver.class).setAction(AureonNightReceiver.ACTION_TAKE);
            Intent hang = new Intent(app, AureonNightReceiver.class).setAction(AureonNightReceiver.ACTION_HANGUP);
            String text = L(app, sWho + ": " + sPurpose, sWho + ": " + sPurpose);
            NotificationCompat.Builder b = new NotificationCompat.Builder(app, "aureon_night").setSmallIcon(android.R.drawable.sym_call_incoming)
                    .setContentTitle(L(app, "Night call is waiting for you", "Raat ka call tumhara intezaar kar raha hai")).setContentText(text)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(text)).setPriority(NotificationCompat.PRIORITY_HIGH).setOngoing(true)
                    .addAction(android.R.drawable.sym_action_call, L(app, "Talk", "Baat karo"), PendingIntent.getBroadcast(app, 71, take, flags))
                    .addAction(android.R.drawable.ic_menu_close_clear_cancel, L(app, "End", "Kaat do"), PendingIntent.getBroadcast(app, 72, hang, flags));
            nm.notify(NIGHT_NOTI, b.build());
        } catch (Throwable ignored) { }
    }

    private static void cancelNightNoti(Context app) {
        try { NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE); if (nm != null) nm.cancel(NIGHT_NOTI); } catch (Throwable ignored) { }
    }

    // ================= wrap-up =================

    private static void finishSession(Context app, String forcedStatus) {
        cancelPending();
        boolean hadCaller = false;
        for (int i = 0; i < sTranscript.length(); i++) { if ("caller".equals(sTranscript.optJSONObject(i).optString("who"))) { hadCaller = true; break; } }
        String status = forcedStatus != null ? forcedStatus
                : (!weAnswered ? "missed" : (finishingTag != null && !hadCaller ? finishingTag : "answered"));
        if (sNight && nightHandedOff) status = "handoff";
        long now = System.currentTimeMillis();
        final String diag = diagNow(app);
        try {
            JSONObject e = new JSONObject();
            e.put("diag", diag);
            e.put("number", sNumber); e.put("name", sName); e.put("at", sStart);
            e.put("atText", new SimpleDateFormat("d MMM, h:mm a", Locale.getDefault()).format(new Date(sStart)));
            e.put("durationSec", (now - sStart) / 1000); e.put("status", status);
            e.put("night", sNight); e.put("purpose", sPurpose);
            e.put("transcript", sTranscript); e.put("reported", false);
            appendLog(app, e);
            notifyOwner(app, e, hadCaller);
        } catch (Exception ignored) { }
        finishingTag = null;
        resetSession(app);
    }

    private static void notifyOwner(Context app, JSONObject e, boolean hadCaller) {
        try {
            NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(CHANNEL) == null)
                nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Away mode calls", NotificationManager.IMPORTANCE_DEFAULT));
            String who = !e.optString("name").isEmpty() ? e.optString("name") : (!e.optString("number").isEmpty() ? e.optString("number") : "Unknown number");
            String first = "";
            JSONArray t = e.optJSONArray("transcript");
            for (int i = 0; t != null && i < t.length(); i++) { JSONObject x = t.getJSONObject(i); if ("caller".equals(x.optString("who"))) { first = x.optString("text"); break; } }
            String st = e.optString("status");
            if (e.optBoolean("night", false) && !e.optString("purpose").isEmpty()) first = L(app, "Night call. Purpose: ", "Raat ka call. Kaam: ") + e.optString("purpose");
            String text = hadCaller ? first : ("missed".equals(st) ? L(app, "Call was missed (Ava could not pick up)", "Call miss ho gayi (Ava utha nahi payi)")
                    : ("noanswerperm".equals(st) ? L(app, "Ava could not answer (permission missing)", "Ava call utha nahi payi (permission)")
                    : L(app, "The caller's voice was not captured", "Caller ki awaaz capture nahi hui")));
            Intent open = app.getPackageManager().getLaunchIntentForPackage(app.getPackageName());
            PendingIntent pi = open == null ? null : PendingIntent.getActivity(app, 7, open, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
            NotificationCompat.Builder b = new NotificationCompat.Builder(app, CHANNEL).setSmallIcon(android.R.drawable.sym_call_incoming)
                    .setContentTitle(L(app, "Away mode: call from " + who, "Away mode: " + who + " ne call kiya")).setContentText(text)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(text)).setAutoCancel(true);
            if (pi != null) b.setContentIntent(pi);
            nm.notify((int) (System.currentTimeMillis() % 100000) + 500, b.build());
        } catch (Throwable ignored) { }
    }
}
