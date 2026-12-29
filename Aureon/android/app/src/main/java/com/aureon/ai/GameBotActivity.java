package com.aureon.ai;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;

/** "Aureon Game Bot" icon: asks for Approve, then shows the START button. */
public class GameBotActivity extends Activity {
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        AlertDialog.Builder d = new AlertDialog.Builder(this).setTitle("Aureon Game Bot").setOnDismissListener(x -> finish());
        if (Build.VERSION.SDK_INT < 30) d.setMessage("Android 11 ya naya chahiye.").setPositiveButton("OK", null);
        else if (AureonAccessibilityService.current() == null)
            d.setMessage("Pehle Aureon ki Accessibility service on karo (update ke baad off karke dobara on karo).")
             .setPositiveButton("Settings", (x, i) -> startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)));
        else d.setMessage("Koi bhi game: SEEKHO dabakar khelo, phir KHELO. Sirf single-player games me use karo; online game me account ban ho sakta hai.")
             .setPositiveButton("Koi bhi game", (x, i) -> GameTeacher.show(AureonAccessibilityService.current()))
             .setNeutralButton("Sea Explorer bot", (x, i) -> GameBot.show(AureonAccessibilityService.current()))
             .setNegativeButton("Cancel", null);
        d.show();
    }
}
