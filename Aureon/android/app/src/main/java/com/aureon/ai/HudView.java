package com.aureon.ai;

import android.content.Context;
import android.graphics.*;
import android.util.AttributeSet;
import android.view.View;
import java.util.*;

/** Observation HUD: corner brackets, labels, scan line, camera status. */
public class HudView extends View {
    static final class Box {
        final String label; final float t, l, b, r; // 0..1 of the upright frame
        Box(String label, float t, float l, float b, float r) { this.label = label; this.t = t; this.l = l; this.b = b; this.r = r; }
    }
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final float d = getResources().getDisplayMetrics().density;
    private List<Box> boxes = new ArrayList<>();
    private int iw = 3, ih = 4;
    private long boxesAt;
    private List<Box> live = new ArrayList<>();
    private List<List<PointF>> paths = new ArrayList<>();
    private float fps;
    void setLive(List<Box> b, List<List<PointF>> t, int w, int h, boolean m, float f) {
        if (!active) return;
        live = b; paths = t; iw = w; ih = h; mirror = m; fps = f; invalidate();
    }
    private boolean mirror, scanning, moving, active = true;

    public HudView(Context c, AttributeSet a) { super(c, a); }
    void setBoxes(List<Box> b, int w, int h, boolean m) { boxes = b; iw = w; ih = h; mirror = m; boxesAt = System.currentTimeMillis(); invalidate(); }
    void setState(boolean on, boolean scan, boolean move) { active = on; scanning = scan; moving = move; invalidate(); }

    @Override protected void onDraw(Canvas c) {
        float w = getWidth(), h = getHeight();
        p.setStyle(Paint.Style.FILL);
        p.setTextSize(12 * d);
        p.setColor(active ? 0xFF22D3EE : 0xFF94A3B8);
        String s = !active ? "Camera paused" : scanning ? "Camera on, analysing" : moving ? "Camera on, motion" : "Camera on, watching";
        c.drawText(s, (w - p.measureText(s)) / 2, 34 * d, p);
        if (!active) { live.clear(); paths.clear(); boxes.clear(); return; }
        c.drawText(Math.round(fps) + " fps", 16 * d, h * 0.2f, p);
        if (scanning) {
            float y = (System.currentTimeMillis() % 2000) / 2000f * h;
            p.setColor(0x6622D3EE);
            c.drawRect(0, y, w, y + 2 * d, p);
            postInvalidateOnAnimation();
        }
        long age = System.currentTimeMillis() - boxesAt;
        boolean fresh = age <= 12000 && !moving; // hide stale boxes instead of pointing at the wrong spot
        // same crop as PreviewView's default FILL_CENTER
        float k = Math.max(w / iw, h / ih), dw = iw * k, dh = ih * k, ox = (w - dw) / 2, oy = (h - dh) / 2;
        p.setColor(0xAAA855F7);
        p.setStrokeWidth(2 * d);
        for (List<PointF> t : paths) for (int i = 1; i < t.size(); i++) {
            PointF a = t.get(i - 1), z = t.get(i);
            c.drawLine(ox + (mirror ? 1 - a.x : a.x) * dw, oy + a.y * dh, ox + (mirror ? 1 - z.x : z.x) * dw, oy + z.y * dh, p);
        }
        Box lock = null; // largest live target gets the lock ring
        for (Box b : live) if (lock == null || (b.r - b.l) * (b.b - b.t) > (lock.r - lock.l) * (lock.b - lock.t)) lock = b;
        List<Box> all = new ArrayList<>(live);
        if (fresh) all.addAll(boxes);
        for (Box b : all) {
            float l = ox + (mirror ? 1 - b.r : b.l) * dw, r = ox + (mirror ? 1 - b.l : b.r) * dw;
            float t = oy + b.t * dh, bt = oy + b.b * dh, n = Math.min(18 * d, (r - l) / 3);
            int col = b.label.startsWith("Approaching") ? 0xFFFBBF24 : live.contains(b) ? 0xFFA855F7 : 0xFF22D3EE;
            p.setColor(col);
            p.setStyle(Paint.Style.STROKE);
            if (b == lock) {
                float pulse = 6 * d * (float) Math.abs(Math.sin(System.currentTimeMillis() / 250.0));
                c.drawCircle((l + r) / 2, (t + bt) / 2, 14 * d + pulse, p);
            }
            p.setStrokeWidth(2 * d);
            float[] x = {l, r}, yy = {t, bt};
            for (int i = 0; i < 2; i++) for (int j = 0; j < 2; j++) {
                c.drawLine(x[i], yy[j], x[i] + (i == 0 ? n : -n), yy[j], p);
                c.drawLine(x[i], yy[j], x[i], yy[j] + (j == 0 ? n : -n), p);
            }
            p.setStyle(Paint.Style.FILL);
            p.setColor(0xCC0B1026);
            c.drawRect(l, t - 18 * d, l + p.measureText(b.label) + 10 * d, t, p);
            p.setColor(0xFFC4B5FD);
            c.drawText(b.label, l + 5 * d, t - 5 * d, p);
        }
    }
}
