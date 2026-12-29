package com.aureon.ai;

import android.accessibilityservice.AccessibilityService;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Pattern;

/**
 * Ava bubble on chat apps. The chat is read and sent to the server ONLY when the owner taps the bubble.
 * The typed draft is checked on the phone itself. Ava never presses Send.
 */
public final class AureonChatAssist {
    private static final List<String> APPS = Arrays.asList("com.whatsapp", "com.whatsapp.w4b", "org.telegram.messenger",
            "com.instagram.android", "com.google.android.apps.messaging", "com.facebook.orca");
    private static final Pattern RISK = Pattern.compile(
            "(?i)((otp|cvv|pin|password).*(\\d{3,}|hai|is|:))|(\\b\\d(?:[ -]?\\d){11,18}\\b)");
    private static final Handler UI = new Handler(Looper.getMainLooper());
    private static AccessibilityService svc;
    private static TextView bubble;
    private static LinearLayout panel;
    private static boolean warned;

    private AureonChatAssist() { }

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("aureon_chat_assist", Context.MODE_PRIVATE); }

    public static void enable(Context c, String url, String key) {
        prefs(c).edit().putString("url", url).putString("key", key).apply();
    }

    public static void disable(Context c) {
        prefs(c).edit().clear().apply();
        UI.post(new Runnable() { @Override public void run() { hide(); } });
    }

    public static void onEvent(AccessibilityService s, AccessibilityEvent e) {
        if (e == null || prefs(s).getString("key", null) == null) return;
        svc = s;
        if (!APPS.contains(AureonAccessibilityService.activePackage())) { hide(); return; }
        showBubble();
        if (e.getEventType() != AccessibilityEvent.TYPE_VIEW_TEXT_CHANGED || e.isPassword()) return;
        boolean risky = RISK.matcher(String.valueOf(e.getText())).find();
        if (risky && !warned) show("\u26A0 Ruko! OTP / password / card number bhej rahe ho?", null);
        warned = risky;
        if (bubble != null) bubble.setBackground(round(risky ? "#d32f2f" : "#4a3aff"));
    }

    private static GradientDrawable round(String color) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(Color.parseColor(color));
        g.setCornerRadius(48);
        return g;
    }

    private static WindowManager wm() { return (WindowManager) svc.getSystemService(Context.WINDOW_SERVICE); }

    private static WindowManager.LayoutParams params(int width, int gravity, int y) {
        WindowManager.LayoutParams p = new WindowManager.LayoutParams(width, WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, PixelFormat.TRANSLUCENT);
        p.gravity = gravity;
        p.y = y;
        return p;
    }

    private static TextView text(String t, String color) {
        TextView v = new TextView(svc);
        v.setText(t);
        v.setTextColor(Color.WHITE);
        v.setTextSize(14);
        v.setPadding(32, 24, 32, 24);
        v.setBackground(round(color));
        return v;
    }

    private static void showBubble() {
        if (bubble != null || Build.VERSION.SDK_INT < 22) return;
        bubble = text("Ava", "#4a3aff");
        bubble.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { ask(); } });
        wm().addView(bubble, params(WindowManager.LayoutParams.WRAP_CONTENT, Gravity.END | Gravity.TOP, 260));
    }

    private static void closePanel() {
        if (panel != null) { wm().removeView(panel); panel = null; }
    }

    private static void hide() {
        if (svc == null) return;
        closePanel();
        if (bubble != null) { wm().removeView(bubble); bubble = null; }
    }

    private static void show(String warning, JSONArray suggestions) {
        closePanel();
        panel = new LinearLayout(svc);
        panel.setOrientation(LinearLayout.VERTICAL);
        if (warning != null && warning.length() > 0) panel.addView(text(warning, "#d32f2f"));
        for (int i = 0; suggestions != null && i < suggestions.length(); i++) {
            final String s = suggestions.optString(i);
            TextView v = text(s, "#1c2050");
            v.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View x) { fill(s); closePanel(); } });
            panel.addView(v);
        }
        TextView close = text("Band karo", "#444444");
        close.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View x) { closePanel(); } });
        panel.addView(close);
        wm().addView(panel, params(WindowManager.LayoutParams.MATCH_PARENT, Gravity.TOP, 380));
    }

    private static void collect(AccessibilityNodeInfo n, JSONArray lines, StringBuilder draft, int width, int depth) {
        if (n == null || depth > 30 || n.isPassword() || !n.isVisibleToUser()) return;
        CharSequence t = n.getText();
        boolean hint = Build.VERSION.SDK_INT >= 26 && n.isShowingHintText();
        if (t != null && t.length() > 0 && !hint) {
            if (n.isEditable()) draft.append(t);
            else if (String.valueOf(n.getClassName()).contains("TextView")) {
                Rect r = new Rect();
                n.getBoundsInScreen(r);
                try { lines.put(new JSONObject().put("me", r.centerX() > width / 2).put("text", t.toString())); } catch (Exception ignored) { }
            }
        }
        for (int i = 0; i < n.getChildCount(); i++) collect(n.getChild(i), lines, draft, width, depth + 1);
    }

    private static void ask() {
        AccessibilityNodeInfo root = svc.getRootInActiveWindow();
        if (root == null) return;
        JSONArray lines = new JSONArray();
        StringBuilder draft = new StringBuilder();
        collect(root, lines, draft, svc.getResources().getDisplayMetrics().widthPixels, 0);
        final SharedPreferences p = prefs(svc);
        final String body;
        try { body = new JSONObject().put("lines", lines).put("draft", draft.toString()).toString(); } catch (Exception e) { return; }
        show("Ava soch rahi hai…", null);
        new Thread(new Runnable() { @Override public void run() { post(p, body); } }).start();
    }

    private static void post(SharedPreferences p, String body) {
        String warning = "Server se jawab nahi mila. Chat Assist dobara ON karo.";
        JSONArray list = null;
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(p.getString("url", "") + "/api/chatassist/suggest").openConnection();
            c.setRequestMethod("POST");
            c.setConnectTimeout(15000);
            c.setReadTimeout(40000);
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("x-assist-key", p.getString("key", ""));
            c.getOutputStream().write(body.getBytes("UTF-8"));
            InputStream in = c.getResponseCode() < 400 ? c.getInputStream() : c.getErrorStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            JSONObject r = new JSONObject(out.toString("UTF-8"));
            list = r.optJSONArray("suggestions");
            warning = r.optString("warning", r.optString("error", ""));
        } catch (Exception e) {
            android.util.Log.w("AureonChatAssist", "suggest failed", e);
        }
        final String w = warning;
        final JSONArray s = list;
        UI.post(new Runnable() { @Override public void run() { if (bubble != null) show(w, s); } });
    }

    private static void fill(String s) {
        AccessibilityNodeInfo root = svc.getRootInActiveWindow();
        AccessibilityNodeInfo box = root == null ? null : root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        if (box == null || !box.isEditable() || box.isPassword()) { show("Pehle message box par tap karo.", null); return; }
        Bundle b = new Bundle();
        b.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, s);
        box.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, b);
    }
}
