package com.aureon.ai;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.Map;

/** Time par notification wale reminders. Phone me save rehte hain; restart/update ke baad dobara lagte hain. */
public class AureonReminder extends BroadcastReceiver {
    private static final String PREFS = "aureon_reminders";
    private static final long DAY = 24 * 60 * 60 * 1000L;

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    private static PendingIntent intent(Context c, int id) {
        Intent i = new Intent(c, AureonReminder.class).setAction("com.aureon.ai.REMIND").putExtra("id", id);
        return PendingIntent.getBroadcast(c, id, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void arm(Context c, int id, long at) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent(c, id)); // thoda late ho sakta hai
        } else {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent(c, id));
        }
    }

    public static int add(Context c, long at, String text, boolean daily) throws Exception {
        int id = (int) (System.currentTimeMillis() % 1000000000L);
        prefs(c).edit().putString(String.valueOf(id),
                new JSONObject().put("at", at).put("text", text).put("daily", daily).toString()).apply();
        arm(c, id, at);
        return id;
    }

    public static void cancel(Context c, int id) {
        ((AlarmManager) c.getSystemService(Context.ALARM_SERVICE)).cancel(intent(c, id));
        prefs(c).edit().remove(String.valueOf(id)).apply();
    }

    public static ArrayList<JSONObject> list(Context c) {
        ArrayList<JSONObject> out = new ArrayList<>();
        for (Map.Entry<String, ?> e : prefs(c).getAll().entrySet()) {
            try { out.add(new JSONObject(String.valueOf(e.getValue())).put("id", Integer.parseInt(e.getKey()))); } catch (Exception ignored) { }
        }
        return out;
    }

    @Override
    public void onReceive(Context c, Intent i) {
        if (!"com.aureon.ai.REMIND".equals(i.getAction())) { restore(c); return; }
        int id = i.getIntExtra("id", -1);
        String raw = prefs(c).getString(String.valueOf(id), null);
        if (raw == null) return;
        try {
            JSONObject r = new JSONObject(raw);
            notifyNow(c, id, r.getString("text"));
            if (r.optBoolean("daily")) {
                long next = r.getLong("at");
                while (next <= System.currentTimeMillis()) next += DAY;
                prefs(c).edit().putString(String.valueOf(id), r.put("at", next).toString()).apply();
                arm(c, id, next);
            } else {
                prefs(c).edit().remove(String.valueOf(id)).apply();
            }
        } catch (Exception e) {
            android.util.Log.w("AureonReminder", "reminder failed", e);
        }
    }

    private static void restore(Context c) {
        for (JSONObject r : list(c)) {
            long at = r.optLong("at");
            // phone band tha aur time nikal gaya: thodi der me bata do
            arm(c, r.optInt("id"), Math.max(at, System.currentTimeMillis() + 10000));
        }
    }

    private static void notifyNow(Context c, int id, String text) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel("aureon_reminders", "Reminders", NotificationManager.IMPORTANCE_HIGH));
            b = new Notification.Builder(c, "aureon_reminders");
        } else {
            b = new Notification.Builder(c).setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
        }
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        nm.notify(id, b.setSmallIcon(android.R.drawable.ic_popup_reminder).setContentTitle("Aureon yaad dila raha hai")
                .setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text)).setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_IMMUTABLE)).build());
    }
}
