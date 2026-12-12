# v60 — Phone kho jaye / chori ho jaye: dusre phone se track + bajao

(v59 ke baad lagao.)

## Kaise use karna hai (phone kho gaya)
1. Kisi bhi dusre phone ya computer ke browser me Sentinel kholo (Aureon app > Settings > Sentinel Dashboard, ya seedha `https://aureone.onrender.com/api/sentinel/dashboard`), owner login karo.
2. "📍 Mere phones" card: kho gaye phone ki location, GPS ya mobile-tower / Wi-Fi, accuracy, battery, kitni purani, rasta, "Maps me kholo".
3. **🚨 Phone kho gaya: Lost mode ON** — phone har 15 sec location bhejta hai, 48 ghante tak, bina Sentinel khule bhi. Lost mode me us phone se "Band karo" (notification ya app) kaam nahi karta; sirf Sentinel se "Lost mode band karo".
4. **🔔 Phone ko bajao** — us phone par silent / vibrate / DND me bhi full volume alarm 45 sec (agle report par, Lost mode ON ho to ~15 sec me).

## Pehle se karke rakho (phone abhi tumhare paas hai)
- Settings > Away mode > "Phone ki location" > "Is phone ko jodo aur chalu karo".
- Location ko "Allow all the time" karo (card me button "Settings kholo"). Isse reboot ke baad sharing apne aap chalu hoti hai.
- Battery: Aureon ko Unrestricted + Auto-start ON.

## Limits (sach)
- Phone band ho / internet na ho / sharing band ho chuki ho to Sentinel me sirf **aakhri location (kitni purani likhi hoti hai)** dikhegi.
- Thief SIM nikal de ya factory reset kar de to ye kuch nahi kar sakta. Uske liye Google "Find Hub" (phone lock/erase) alag se ON rakho. Ye uska badal nahi, saath ka madadgaar hai.
- Android ek phone ko "hamesha chalu, band na ho sake" nahi banne deta: notification swipe ya force-stop hone par chalu hone ke liye app kholna padta hai.
- Sirf wahi phone jise tumne khud us par ON kiya; kisi aur ka phone track nahi hota.

## Files
backend: phone-locator.js (lost/ring), sentinel-dashboard.js (buttons + /phones/lost, /phones/ring), test/phone-locator.test.js
android: AureonLocationService.java, AureonRepeatCaller.java (forceAlarmRing), AureonMailWatchReceiver.java (reboot resume), AureonActionsPlugin.java, AndroidManifest.xml (ACCESS_BACKGROUND_LOCATION)
www: away-hub.js

## Raat ke screening ka time
Settings > Away mode > "Raat ka screening": "Se" aur "Tak" time khud chuno, "Time save karo" dabao (v59 se hi hai).
