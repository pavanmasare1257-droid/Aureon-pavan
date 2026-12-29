package com.aureon.ai;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Point;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.view.Display;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

/**
 * Kisi bhi single-player game ke liye "seekho aur khelo" (Android 11+).
 * SEEKHO: aapka har tap/swipe us waqt ki screen ke saath save hota hai.
 * KHELO: jab waisi screen dikhe tab wahi tap/swipe. Pehchaan na ho to kuch nahi karta.
 */
final class GameTeacher {
    private static final int W = 24, H = 48, MATCH = 18, MAX_STEPS = 300;
    private static final long MAX_PLAY_MS = 30 * 60 * 1000L;
    private static GameTeacher shown;

    private interface Shot { void done(byte[] sig); }

    private final AccessibilityService s;
    private final Handler h = new Handler(Looper.getMainLooper());
    private final WindowManager wm;
    private final Point screen = new Point();
    private LinearLayout bar;
    private View pad;
    private JSONArray steps = new JSONArray();
    private String game = "";
    private boolean playing, busy;
    private int run;
    private long playUntil;
    private float downX, downY;
    private long downAt;

    private static String dismissed = ""; // owner ne X dabaya: game chhodne tak auto band

    private static android.content.SharedPreferences prefs(android.content.Context c) {
        return c.getSharedPreferences("aureon_game_bot", android.content.Context.MODE_PRIVATE);
    }

    static void setAuto(android.content.Context c, boolean on) { prefs(c).edit().putBoolean("auto", on).apply(); }

    /** Auto ON ho aur sikhaya hua game khule to khud khelna shuru. */
    static void onEvent(AccessibilityService service, android.view.accessibility.AccessibilityEvent e) {
        if (android.os.Build.VERSION.SDK_INT < 30 || e == null || !prefs(service).getBoolean("auto", false)) return;
        if (e.getEventType() != android.view.accessibility.AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED || e.getPackageName() == null) return;
        String p = e.getPackageName().toString();
        if (p.equals(service.getPackageName()) || p.equals("com.android.systemui")) return;
        if (!p.equals(dismissed)) dismissed = "";
        if (AureonAppAgent.isDeniedPackage(p) || p.equals(dismissed) || (shown != null && p.equals(shown.game))) return;
        if (!new File(service.getFilesDir(), "game_" + p.replaceAll("[^a-zA-Z0-9._]", "") + ".json").exists()) return;
        show(service);
        final GameTeacher t = shown;
        t.game = p;
        t.h.postDelayed(new Runnable() { @Override public void run() { t.startPlay(); } }, 3000);
    }

    static void show(AccessibilityService service) {
        if (shown != null) shown.close();
        shown = new GameTeacher(service);
    }

    @SuppressWarnings("deprecation")
    private GameTeacher(AccessibilityService service) {
        s = service;
        wm = (WindowManager) s.getSystemService(AccessibilityService.WINDOW_SERVICE);
        wm.getDefaultDisplay().getRealSize(screen);
        addBar();
    }

    private void addBar() {
        bar = new LinearLayout(s);
        add("SEEKHO", new Runnable() { @Override public void run() { startLearn(); } });
        add("KHELO", new Runnable() { @Override public void run() { startPlay(); } });
        add("ROKO", new Runnable() { @Override public void run() { stop(true); } });
        add("X", new Runnable() { @Override public void run() { close(); } });
        WindowManager.LayoutParams p = params(-2, -2, 0);
        p.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        wm.addView(bar, p);
    }

    private void add(String label, final Runnable action) {
        Button b = new Button(s);
        b.setText(label);
        b.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { action.run(); } });
        bar.addView(b);
    }

    private static WindowManager.LayoutParams params(int w, int h, int extra) {
        return new WindowManager.LayoutParams(w, h, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                        | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS | extra, PixelFormat.TRANSLUCENT);
    }

    private void say(String m) { Toast.makeText(s, m, Toast.LENGTH_SHORT).show(); }

    private String front() {
        AccessibilityNodeInfo n = s.getRootInActiveWindow();
        return n == null || n.getPackageName() == null ? "" : n.getPackageName().toString();
    }

    private boolean pickGame() {
        String p = front();
        if (!p.equals(s.getPackageName()) && !p.isEmpty()) game = p;
        if (game.isEmpty() || AureonAppAgent.isDeniedPackage(game)) { say("Pehle game kholo (bank/payment apps par nahi chalta)"); return false; }
        return true;
    }

    private File file() { return new File(s.getFilesDir(), "game_" + game.replaceAll("[^a-zA-Z0-9._]", "") + ".json"); }

    // ---------------- seekhna ----------------
    private void startLearn() {
        stop(false);
        if (!pickGame()) return;
        steps = new JSONArray();
        pad = new View(s);
        pad.setOnTouchListener(new View.OnTouchListener() {
            @Override public boolean onTouch(View v, MotionEvent e) {
                if (e.getActionMasked() == MotionEvent.ACTION_DOWN) {
                    downX = e.getRawX(); downY = e.getRawY(); downAt = e.getEventTime();
                } else if (e.getActionMasked() == MotionEvent.ACTION_UP && !busy) {
                    learn(downX, downY, e.getRawX(), e.getRawY(), (int) Math.max(50, Math.min(e.getEventTime() - downAt, 2000)));
                }
                return true;
            }
        });
        wm.addView(pad, params(-1, -1, 0));
        wm.removeView(bar);
        addBar(); // buttons pad ke upar rahein
        say("Ab khelo. Har tap ke baad aadha second ruko. Ho jaye to ROKO.");
    }

    private void touchable(boolean on) {
        if (pad == null) return;
        wm.updateViewLayout(pad, params(-1, -1, on ? 0 : WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE));
    }

    private void learn(final float x1, final float y1, final float x2, final float y2, final int ms) {
        busy = true;
        final int id = run;
        shoot(new Shot() {
            @Override public void done(byte[] sig) {
                if (id != run || pad == null) return;
                if (sig != null && steps.length() < MAX_STEPS) {
                    try {
                        steps.put(new JSONObject().put("sig", Base64.encodeToString(sig, Base64.NO_WRAP))
                                .put("x1", x1 / screen.x).put("y1", y1 / screen.y)
                                .put("x2", x2 / screen.x).put("y2", y2 / screen.y).put("ms", ms));
                    } catch (Exception ignored) { }
                }
                touchable(false); // wahi gesture game tak pahunchao
                h.postDelayed(new Runnable() { @Override public void run() {
                    gesture(x1, y1, x2, y2, ms);
                    h.postDelayed(new Runnable() { @Override public void run() { touchable(true); busy = false; } }, ms + 150);
                } }, 60);
            }
        });
    }

    // ---------------- khelna ----------------
    private void startPlay() {
        stop(true);
        if (!pickGame()) return;
        try {
            steps = new JSONArray(new String(Files.readAllBytes(file().toPath()), StandardCharsets.UTF_8));
        } catch (Exception e) {
            say("Is game ko abhi nahi sikhaya. Pehle SEEKHO.");
            return;
        }
        playing = true;
        playUntil = System.currentTimeMillis() + MAX_PLAY_MS;
        tick(run);
    }

    private void tick(final int id) {
        if (!playing || id != run) return;
        String p = front();
        if (System.currentTimeMillis() > playUntil || (!p.isEmpty() && !p.equals(game) && !p.equals(s.getPackageName()))) {
            stop(false); // game se bahar (ya ad ne doosri app kholi)
            say("Bot ruk gaya");
            return;
        }
        shoot(new Shot() {
            @Override public void done(byte[] sig) {
                if (!playing || id != run) return;
                long wait = 450;
                JSONObject best = sig == null ? null : match(sig);
                if (best != null && game.equals(front())) {
                    int ms = best.optInt("ms", 80);
                    gesture((float) best.optDouble("x1") * screen.x, (float) best.optDouble("y1") * screen.y,
                            (float) best.optDouble("x2") * screen.x, (float) best.optDouble("y2") * screen.y, ms);
                    wait += ms;
                }
                h.postDelayed(new Runnable() { @Override public void run() { tick(id); } }, wait);
            }
        });
    }

    private JSONObject match(byte[] now) {
        JSONObject best = null;
        int bestDiff = MATCH * now.length;
        for (int i = 0; i < steps.length(); i++) {
            JSONObject step = steps.optJSONObject(i);
            if (step == null) continue;
            byte[] old = Base64.decode(step.optString("sig"), Base64.NO_WRAP);
            if (old.length != now.length) continue;
            int diff = 0;
            for (int j = 0; j < now.length; j++) diff += Math.abs((now[j] & 255) - (old[j] & 255));
            if (diff < bestDiff) { bestDiff = diff; best = step; }
        }
        return best;
    }

    // ---------------- common ----------------
    private void shoot(final Shot cb) {
        s.takeScreenshot(Display.DEFAULT_DISPLAY, s.getMainExecutor(), new AccessibilityService.TakeScreenshotCallback() {
            @Override public void onSuccess(AccessibilityService.ScreenshotResult r) {
                byte[] sig = null;
                Bitmap hw = Bitmap.wrapHardwareBuffer(r.getHardwareBuffer(), r.getColorSpace());
                if (hw != null) {
                    Bitmap full = hw.copy(Bitmap.Config.ARGB_8888, false);
                    int top = full.getHeight() / 8; // hamare buttons aur status bar chhodo
                    Bitmap body = Bitmap.createBitmap(full, 0, top, full.getWidth(), full.getHeight() - top);
                    Bitmap small = Bitmap.createScaledBitmap(body, W, H, true);
                    sig = new byte[W * H];
                    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) {
                        int c = small.getPixel(x, y);
                        sig[y * W + x] = (byte) ((Color.red(c) * 3 + Color.green(c) * 6 + Color.blue(c)) / 10);
                    }
                }
                r.getHardwareBuffer().close();
                cb.done(sig);
            }
            @Override public void onFailure(int code) { cb.done(null); }
        });
    }

    private void gesture(float x1, float y1, float x2, float y2, int ms) {
        Path p = new Path();
        p.moveTo(Math.max(0, x1), Math.max(0, y1));
        p.lineTo(Math.max(0, x2), Math.max(0, y2));
        s.dispatchGesture(new GestureDescription.Builder()
                .addStroke(new GestureDescription.StrokeDescription(p, 0, Math.max(50, ms))).build(), null, null);
    }

    private void stop(boolean tell) {
        run++;
        h.removeCallbacksAndMessages(null);
        playing = false;
        busy = false;
        if (pad != null) {
            wm.removeView(pad);
            pad = null;
            try {
                Files.write(file().toPath(), steps.toString().getBytes(StandardCharsets.UTF_8));
                if (tell) say(steps.length() + " kadam seekh liye");
            } catch (Exception e) {
                say("Save nahi hua");
            }
        }
    }

    private void close() {
        dismissed = game;
        stop(true);
        wm.removeView(bar);
        shown = null;
    }
}
