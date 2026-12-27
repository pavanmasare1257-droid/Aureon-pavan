package com.aureon.ai;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/**
 * "Mera phone kahan hai": shares THIS phone's position with the owner's own Aureon Sentinel dashboard, only while the owner has switched
 * location sharing ON (a notification stays visible the whole time, with a "Band karo" button). Position = GPS when there is a fix,
 * otherwise the network location (cell towers / Wi-Fi). Reports every ~60 s, every ~15 s while Sentinel is open (the server says so in its reply).
 * Nothing else is read from the phone, and the position goes only to the owner's own Aureon server (device key, see backend/phone-locator.js).
 */
public class AureonLocationService extends Service {
    public static final String ACTION_STOP = "com.aureon.ai.LOC_STOP";
    static final String PREFS = "aureon_loc";
    private static final String CHANNEL = "aureon_loc";
    private static final int NOTI_ID = 7451;

    static volatile boolean running = false;
    static volatile long lastAt = 0;
    static volatile String lastErr = "";

    private LocationManager lm;
    private LocationListener listener;
    private Location best;
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile boolean stopped = false;
    private int intervalSec = 30;

    @Override public IBinder onBind(Intent intent) { return null; }

    static boolean isEnabled(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("enabled", false); }
    /** Lost mode (switched on from Sentinel): while it is on, sharing cannot be stopped from this phone (notification button / app button). */
    static boolean isLost(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("lost", false); }
    static void setLost(Context c, boolean v) { c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("lost", v).apply(); }

    /** After a reboot: start sharing again if it was ON. Android may refuse without "Allow all the time" location: then it starts when the app is opened. */
    static void resumeAfterBoot(Context c) {
        try {
            if (!isEnabled(c) || !hasKey(c)) return;
            if (c.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) != android.content.pm.PackageManager.PERMISSION_GRANTED
                    && c.checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION) != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
            Intent i = new Intent(c, AureonLocationService.class);
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
        } catch (Throwable ignored) { }
    }

    static boolean hasKey(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("key", "").length() > 0; }

    static void save(Context c, String backend, String key, boolean enabled) {
        SharedPreferences.Editor e = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("enabled", enabled);
        if (backend != null) e.putString("backend", backend.replaceAll("/+$", ""));
        if (key != null) e.putString("key", key);
        e.apply();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            if (isLost(this)) return START_STICKY;   // Lost mode: the owner switches it off from Sentinel, not from this phone
            save(this, null, null, false);
            shutdown();
            return START_NOT_STICKY;
        }
        if (!isEnabled(this) || !hasKey(this)) { shutdown(); return START_NOT_STICKY; }
        try {
            Notification n = buildNotification();
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTI_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            else startForeground(NOTI_ID, n);
        } catch (Throwable t) {
            lastErr = "foreground: " + t.getClass().getSimpleName();
            save(this, null, null, false);
            shutdown();
            return START_NOT_STICKY;
        }
        running = true;
        stopped = false;
        startUpdates();
        main.removeCallbacks(tick);
        main.postDelayed(tick, 3000);
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        stopped = true;
        main.removeCallbacksAndMessages(null);
        stopUpdates();
        running = false;
        super.onDestroy();
    }

    private void shutdown() {
        stopped = true;
        main.removeCallbacksAndMessages(null);
        stopUpdates();
        running = false;
        try { stopForeground(true); } catch (Throwable ignored) { }
        stopSelf();
    }

    private Notification buildNotification() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm != null) nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Phone location (Sentinel)", NotificationManager.IMPORTANCE_LOW));
        Notification.Builder b = (Build.VERSION.SDK_INT >= 26) ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        Intent stop = new Intent(this, AureonLocationService.class).setAction(ACTION_STOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent stopPi = (Build.VERSION.SDK_INT >= 26) ? PendingIntent.getForegroundService(this, 7452, stop, flags) : PendingIntent.getService(this, 7452, stop, flags);
        b.setSmallIcon(android.R.drawable.ic_menu_mylocation);
        b.setContentTitle("Aureon: phone ki location Sentinel ko ja rahi hai");
        b.setContentText("Sirf tumhare apne Sentinel dashboard ko. Band karne ke liye 'Band karo' dabao.");
        b.setOngoing(true);
        if (!isLost(this)) b.addAction(android.R.drawable.ic_menu_close_clear_cancel, "Band karo", stopPi);
        return b.build();
    }

    // ---------------- position ----------------

    /**
     * Keep the more trustworthy fix, not just the newest one.
     * - A GPS fix is never silently replaced by a worse network fix while it is still fresh
     *   (<2 min old) — only once it goes stale do we fall back to whatever is newest.
     * - Among fixes of comparable freshness, only accept a new one if it is actually
     *   AS GOOD OR BETTER on accuracy (no more "1.5x worse is still fine" drift).
     */
    private void keepIfBetter(Location l) {
        if (l == null) return;
        if (best == null) { best = l; return; }
        boolean bestIsStale = l.getTime() - best.getTime() > 120000L;
        boolean bestWasGps = LocationManager.GPS_PROVIDER.equals(best.getProvider());
        boolean newIsGps = LocationManager.GPS_PROVIDER.equals(l.getProvider());
        boolean betterOrEqualAccuracy = l.getAccuracy() <= best.getAccuracy();
        if (bestIsStale) { best = l; return; }                       // old fix: anything newer wins
        if (newIsGps && !bestWasGps) { best = l; return; }            // GPS fix always beats a fresh non-GPS fix
        if (!newIsGps && bestWasGps) return;                          // don't downgrade a fresh GPS fix with network
        if (betterOrEqualAccuracy) best = l;                          // same tier: keep the more accurate one
    }

    private boolean hasLocationPermission() {
        return checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    private void startUpdates() {
        if (!hasLocationPermission()) {
            // Don't run a foreground "location ja rahi hai" notification while we can't
            // actually get a fix — that was silently misleading the owner before.
            // IMPORTANT: this does NOT turn "enabled" off — a one-off/transient permission
            // check miss (e.g. right after a cold start) must never permanently disable
            // sharing behind the owner's back. Next start (reopen app / reboot) tries again
            // on its own; if the owner genuinely revoked permission, this keeps stopping
            // cleanly every time until they re-grant it, no extra toggle needed from them.
            lastErr = "Location permission band hai — app me jaake dobara allow karo.";
            main.post(new Runnable() { @Override public void run() { shutdown(); } });
            return;
        }
        try {
            lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
            if (lm == null) return;
            if (listener == null) {
                listener = new LocationListener() {
                    @Override public void onLocationChanged(Location location) { keepIfBetter(location); }
                    @Override public void onStatusChanged(String provider, int status, Bundle extras) { }
                    @Override public void onProviderEnabled(String provider) { }
                    @Override public void onProviderDisabled(String provider) { }
                };
            }
            try { keepIfBetter(lm.getLastKnownLocation(LocationManager.GPS_PROVIDER)); } catch (Throwable ignored) { }
            try { keepIfBetter(lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER)); } catch (Throwable ignored) { }
            try { lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 10000L, 0f, listener, Looper.getMainLooper()); } catch (Throwable ignored) { }
            try { lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 10000L, 0f, listener, Looper.getMainLooper()); } catch (Throwable ignored) { }
        } catch (Throwable t) {
            lastErr = "location: " + t.getClass().getSimpleName();
        }
    }

    private void stopUpdates() {
        try { if (lm != null && listener != null) lm.removeUpdates(listener); } catch (Throwable ignored) { }
    }

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (stopped) return;
            final Location l = best;
            if (l == null) lastErr = "abhi koi location fix nahi mila (GPS/network on hai?)";
            else new Thread(new Runnable() { @Override public void run() { report(l); } }, "aureon-loc-report").start();
            main.postDelayed(this, Math.max(10, Math.min(300, intervalSec)) * 1000L);
        }
    };

    private int batteryPercent() {
        try {
            Intent i = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            if (i == null) return -1;
            int level = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), scale = i.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
            return (level < 0 || scale <= 0) ? -1 : (int) (level * 100f / scale);
        } catch (Throwable t) { return -1; }
    }

    private void report(Location l) {
        HttpURLConnection c = null;
        try {
            SharedPreferences sp = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String base = sp.getString("backend", ""), key = sp.getString("key", "");
            if (base.length() == 0 || key.length() == 0) return;
            String prov = l.getProvider() == null ? "" : l.getProvider();
            JSONObject body = new JSONObject();
            body.put("lat", l.getLatitude());
            body.put("lng", l.getLongitude());
            body.put("acc", l.hasAccuracy() ? (double) l.getAccuracy() : 0);
            body.put("src", LocationManager.GPS_PROVIDER.equals(prov) ? "gps" : (LocationManager.NETWORK_PROVIDER.equals(prov) ? "network" : ("fused".equals(prov) ? "fused" : "passive")));
            body.put("bat", batteryPercent());
            body.put("fixAt", l.getTime());
            c = (HttpURLConnection) new URL(base + "/api/phoneloc/report").openConnection();
            c.setRequestMethod("POST");
            c.setConnectTimeout(10000);
            c.setReadTimeout(15000);
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("x-device-key", key);
            OutputStream os = c.getOutputStream();
            os.write(body.toString().getBytes("UTF-8"));
            os.close();
            int code = c.getResponseCode();
            InputStream is = code >= 400 ? c.getErrorStream() : c.getInputStream();
            StringBuilder sb = new StringBuilder();
            if (is != null) { java.io.BufferedReader br = new java.io.BufferedReader(new java.io.InputStreamReader(is, "UTF-8")); String line; while ((line = br.readLine()) != null) sb.append(line); br.close(); }
            if (code == 401) { lastErr = "Server ne key nahi mani: phone dobara jodo."; save(this, null, null, false); main.post(new Runnable() { @Override public void run() { shutdown(); } }); return; }
            if (code == 200) {
                lastAt = System.currentTimeMillis();
                lastErr = "";
                JSONObject j = new JSONObject(sb.toString());
                intervalSec = j.optInt("nextSec", 60);
                boolean lostNow = j.optBoolean("lost", false);
                if (lostNow != isLost(this)) { setLost(this, lostNow); main.post(new Runnable() { @Override public void run() { try { ((NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE)).notify(NOTI_ID, buildNotification()); } catch (Throwable ignored) { } } }); }
                if (j.optBoolean("ring", false)) {
                    final Context appCtx = getApplicationContext();
                    main.post(new Runnable() { @Override public void run() { AureonRepeatCaller.forceAlarmRing(appCtx); } });
                }
            } else lastErr = "server " + code;
        } catch (Throwable t) {
            lastErr = "network: " + t.getClass().getSimpleName();
        } finally {
            if (c != null) c.disconnect();
        }
    }
}
