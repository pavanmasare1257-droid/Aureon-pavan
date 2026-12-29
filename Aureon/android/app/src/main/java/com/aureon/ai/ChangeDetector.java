package com.aureon.ai;

/** On-device motion / lighting detector over a small brightness grid. No network. */
final class ChangeDetector {
    private int[] prev, scanned;
    private boolean pending;
    private long pendingSince;
    volatile boolean moving;

    /** Returns null (no scan needed), or the reason for a new scan. */
    synchronized String feed(int[] g, long now, long lastScan) {
        moving = prev != null && diff(g, prev) > 0.06f;
        prev = g;
        String why = null;
        if (scanned == null) why = "start";
        else if (diff(g, scanned) > 0.12f || Math.abs(mean(g) - mean(scanned)) > 25) why = "change";
        if (why != null && !pending) { pending = true; pendingSince = now; }
        if (now - lastScan < 6000) return null;
        // wait for a steady (sharp) frame, but never more than 8s
        if (pending && (!moving || now - pendingSince > 8000)) return done(g, "change");
        if (now - lastScan > 30000) return done(g, "heartbeat");
        return null;
    }
    private String done(int[] g, String why) { scanned = g; pending = false; return why; }
    synchronized void reset() { prev = null; scanned = null; pending = false; }

    static int mean(int[] g) { long s = 0; for (int v : g) s += v; return (int) (s / g.length); }
    /** Fraction of cells that changed, ignoring a uniform brightness shift. */
    static float diff(int[] a, int[] b) {
        int shift = mean(a) - mean(b), n = 0;
        for (int i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i] - shift) > 22) n++;
        return n / (float) a.length;
    }
}
