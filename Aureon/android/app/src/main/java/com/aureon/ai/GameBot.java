package com.aureon.ai;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.graphics.*;
import android.os.*;
import android.view.*;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.Button;

/** Sea Explorer bot. Runs only after START is tapped, only while that game is in front. Never taps ads. */
final class GameBot {
    private final AccessibilityService s;
    private final Handler h = new Handler(Looper.getMainLooper());
    private final WindowManager wm;
    private final Button button;
    private boolean running;
    private String game;
    private float x = 0.5f;
    private int run; // ignores callbacks from an earlier START
    private static GameBot shown;

    static void show(AccessibilityService s) {
        if (shown != null) shown.close();
        shown = new GameBot(s);
    }

    private GameBot(AccessibilityService s) {
        this.s = s;
        wm = (WindowManager) s.getSystemService(AccessibilityService.WINDOW_SERVICE);
        button = new Button(s);
        button.setText("BOT START");
        WindowManager.LayoutParams p = new WindowManager.LayoutParams(-2, -2,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, PixelFormat.TRANSLUCENT);
        p.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        wm.addView(button, p);
        button.setOnClickListener(v -> {
            if (running) { close(); return; }
            game = front();
            if (game.isEmpty() || game.equals(s.getPackageName())) { button.setText("Game kholo, phir START"); return; }
            running = true;
            button.setText("BOT STOP");
            tick(++run);
        });
        button.setOnLongClickListener(v -> { close(); return true; });
    }

    private void close() {
        running = false;
        h.removeCallbacksAndMessages(null);
        try { wm.removeView(button); } catch (Exception ignored) { }
        shown = null;
    }

    private String front() {
        AccessibilityNodeInfo n = s.getRootInActiveWindow();
        return n == null || n.getPackageName() == null ? "" : n.getPackageName().toString();
    }

    private void tick(int id) {
        if (!running || id != run) return;
        if (!game.equals(front())) { close(); return; } // left the game (or an ad app opened): stop
        s.takeScreenshot(Display.DEFAULT_DISPLAY, s.getMainExecutor(), new AccessibilityService.TakeScreenshotCallback() {
            @Override public void onSuccess(AccessibilityService.ScreenshotResult r) {
                Bitmap hw = Bitmap.wrapHardwareBuffer(r.getHardwareBuffer(), r.getColorSpace());
                if (hw != null && running && id == run) {
                    Bitmap full = hw.copy(Bitmap.Config.ARGB_8888, false);
                    Bitmap small = Bitmap.createScaledBitmap(full, 90, 200, false);
                    play(small, full.getWidth(), full.getHeight());
                }
                r.getHardwareBuffer().close();
                h.postDelayed(() -> tick(id), 380); // Android limits screenshot frequency
            }
            @Override public void onFailure(int code) { h.postDelayed(() -> tick(id), 1000); }
        });
    }

    private void play(Bitmap b, int w, int ht) {
        int panel = 0, hud = 0;
        float[] c = new float[3];
        float[] danger = new float[9], loot = new float[9];
        for (int y = 0; y < 200; y++) for (int i = 0; i < 90; i++) {
            Color.colorToHSV(b.getPixel(i, y), c);
            boolean wood = c[0] >= 12 && c[0] <= 32 && c[1] > 0.7f && c[2] > 0.3f;
            if (wood && y > 132 && y < 168) panel++;
            if (wood && y > 12 && y < 36) hud++;
            if (y < 50 || y > 160) continue;
            int lane = i / 10;
            if (c[0] > 250 && c[0] < 295 && c[1] > 0.3f && c[2] > 0.25f && c[2] < 0.85f) danger[lane] += y > 100 ? 3 : 1;
            if (c[0] > 38 && c[0] < 54 && c[1] > 0.7f && c[2] > 0.8f) loot[lane] += 1;
        }
        if (panel > 500) { swipe(w * 0.5f, ht * 0.56f, w * 0.5f, ht * 0.56f); x = 0.5f; return; } // menu: tap to drop
        if (hud < 40) return; // loading, result or ad screen: do nothing
        int best = 4;
        float bestScore = -1e9f;
        for (int l = 1; l < 8; l++) {
            float near = danger[l] * 2 + danger[l - 1] + danger[l + 1];
            float score = Math.min(loot[l], 30) - near * 4 - Math.abs((l + 0.5f) / 9f - x) * 10;
            if (score > bestScore) { bestScore = score; best = l; }
        }
        float target = (best + 0.5f) / 9f;
        swipe(w * x, ht * 0.72f, w * target, ht * 0.72f);
        x = target;
    }

    private void swipe(float x1, float y1, float x2, float y2) {
        Path p = new Path();
        p.moveTo(x1, y1);
        p.lineTo(x2 + 1, y2);
        s.dispatchGesture(new GestureDescription.Builder().addStroke(new GestureDescription.StrokeDescription(p, 0, 150)).build(), null, null);
    }
}
