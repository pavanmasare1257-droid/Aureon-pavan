package com.aureon.ai;

import android.content.Context;
import android.content.Intent;
import android.util.DisplayMetrics;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Game macro: tap / swipe / wait steps in a loop, on ONE chosen app. Coordinates are percentages (0-100).
 * Stops when: the game leaves the screen, stop() is called, loops finish, or 30 minutes pass.
 */
public final class AureonGameMacro {
    private static final long MAX_MS = 30 * 60 * 1000L;
    private static volatile Thread worker;

    private AureonGameMacro() { }

    public static synchronized boolean start(Context ctx, final String pkg, final JSONArray steps, final int loops) {
        if (worker != null && worker.isAlive()) return false;
        if (AureonAppAgent.isDeniedPackage(pkg) || steps == null || steps.length() == 0) return false;
        final Context app = ctx.getApplicationContext();
        final Intent launch = app.getPackageManager().getLaunchIntentForPackage(pkg);
        if (launch == null) return false;
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        worker = new Thread(new Runnable() {
            @Override public void run() { play(app, launch, pkg, steps, Math.max(1, Math.min(loops, 1000))); }
        }, "aureon-game-macro");
        worker.start();
        return true;
    }

    public static synchronized void stop() {
        if (worker != null) worker.interrupt();
    }

    private static void play(Context ctx, Intent launch, String pkg, JSONArray steps, int loops) {
        try {
            ctx.startActivity(launch);
            Thread.sleep(5000);
            long end = System.currentTimeMillis() + MAX_MS;
            for (int l = 0; l < loops; l++) {
                for (int i = 0; i < steps.length(); i++) {
                    if (Thread.currentThread().isInterrupted() || System.currentTimeMillis() > end) return;
                    if (!pkg.equals(AureonAccessibilityService.activePackage())) return;
                    JSONObject s = steps.getJSONObject(i);
                    DisplayMetrics m = ctx.getResources().getDisplayMetrics();
                    String type = s.optString("type");
                    if ("tap".equals(type)) {
                        AureonAccessibilityService.tap(px(s, "x", m.widthPixels), px(s, "y", m.heightPixels));
                    } else if ("swipe".equals(type)) {
                        AureonAccessibilityService.swipe(px(s, "x", m.widthPixels), px(s, "y", m.heightPixels),
                                px(s, "x2", m.widthPixels), px(s, "y2", m.heightPixels), s.optInt("ms", 300));
                    }
                    Thread.sleep(Math.max(150, Math.min(s.optInt("wait", 500), 60000)));
                }
            }
        } catch (InterruptedException ignored) {
            // stop() dabaya gaya
        } catch (Exception e) {
            android.util.Log.w("AureonGameMacro", "macro stopped", e);
        }
    }

    private static float px(JSONObject s, String k, int size) {
        return (float) (Math.max(0, Math.min(s.optDouble(k, 50), 100)) / 100.0 * (size - 1));
    }
}
