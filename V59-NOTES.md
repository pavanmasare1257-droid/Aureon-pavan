# v59 — Night screening, repeat-call threshold, phone location in Sentinel

(v58 ke baad lagao.)

## 1. Raat ka screening (Settings > Away mode > "Raat ka screening")
- Raat ke window (default 23:00-07:00) me call aaye to Ava pehle uthati hai: "kaun bol rahe hain, kya kaam hai?" (1 baar dobara puchhti hai agar jawab bahut chhota ho).
- Phir caller ko "ek minute rukiye" bolti hai, aur loudspeaker se bolti hai: "<naam> ka call hai. Kaam: <kaam>." Uske baad **tez ring** (silent / DND me bhi, alarm awaaz se).
- Notification me **Baat karo** (jo call pehle se connected hai wahi tum lo: Ava chup, speaker band) ya **Kaat do**. 45 sec me koi jawab na mila to Ava caller ko message dene ka bol ke call band karti hai.
- Is call ki **phone ki apni ring silent** rehti hai (CallResponse.setSilenceCall) jab tak Ava baat karti hai. Agar Ava utha na paaye / 9 sec me na utha paaye / caller ki awaaz na aaye, to bhi tumhe tez ring milti hai: raat ki call kabhi gum nahi hoti.
- Screen **nahi** hota: jo number baar-baar call kare (neeche wala count), aur (option ON ho to) saved contacts.
- "Kaam" ke shabd server (`/api/away/night-purpose`) banata hai (link/phone number hata ke); server na chale to caller ke apne shabd.
- Zaroori: Away mode ki permissions (call uthana, mic) aur "caller ID & spam app" role. Ava ki awaaz loudspeaker se hi aayegi (Android me aur raasta nahi), raat ko tez lag sakti hai.
- Files: AureonNightMode.java, AureonNightReceiver.java, AureonAwayMode.java, AureonCallAnnouncer.java, AureonCallScreeningService.java, backend/away-call.js (+ test/away-night.test.js).

## 2. Baar-baar call = tez ring (default ab 5 baar / 10 min)
Away mode screen > "Baar-baar call = tez ring": 3 / 4 / 5 / 6 chun sakte ho. Silent me bhi tez ring (Do Not Disturb access ho to phone ki apni ringtone, warna alarm awaaz).

## 3. Phone ki location Sentinel me (Settings > Away mode > "Phone ki location")
- "Is phone ko jodo aur chalu karo" -> location permission -> sharing chalu (phone me notification dikhta rehta hai).
- GPS se, na mile to mobile tower / Wi-Fi network location se. Sentinel (browser) kholte hi "📍 Mere phones" card me location, source (GPS / Cell tower / Wi-Fi), accuracy, battery, kitni purani, "Maps me kholo" aur rasta (trail). Sentinel khula ho to phone ~15 sec me bhejta hai, warna ~60 sec.
- **Sirf tumhara khud ka phone**, jise tum us phone par khud ON karo, aur sirf tumhara Sentinel (owner) dekhta hai. Kisi aur ka phone track nahi hota.
- Files: backend/phone-locator.js, AureonLocationService.java, sentinel-dashboard.js, away-hub.js (+ test/phone-locator.test.js).

## Test (APK rebuild zaroori)
1. Away mode screen > Raat ka screening: window abhi ka time pe set karo (jaise abhi se 1 ghanta), ON karo, dusre phone se call karo. Ava uthaye, puchhe, "ek minute rukiye", naam+kaam bole, tez ring, notification me "Baat karo".
2. Phone silent karke wahi test. Ring phir bhi tez aani chahiye.
3. Ek hi number se 5 baar call (10 min me): 5th call screen nahi hogi, seedha tez ring.
4. Location: "Is phone ko jodo" -> Sentinel (browser) me "📍 Mere phones" me dikhe.
Test nahi hua: asli phone par. Java sirf syntax-parse / stub-compile hua.
