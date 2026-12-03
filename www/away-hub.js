/* Aureon — Away mode (v41). Say it in chat: "nahane ja raha hu, 20 minute, call aaye to utha lena" and, for that time, Ava answers calls
   on this phone, talks to the caller, remembers it and reports to you when you are back. "main aa gaya" turns it off.
   The calls themselves are handled natively (AureonAwayMode.java); this file only switches it on/off and shows the report.
   Needs app.js globals: state, authHeaders(), addMessage(), saveChatSnapshot(). Works only inside the Android app. */
(function () {
  function plugin() { var C = window.Capacitor; return C && C.Plugins && C.Plugins.AureonActions; }
  function base() { return String((typeof state !== 'undefined' && state.backendUrl) || 'https://aureone.onrender.com').replace(/\/$/, ''); }
  function isEn() { try { return localStorage.getItem('aureon_ui_en') !== '0'; } catch (e) { return true; } }   // Settings > English interface
  function E(en, hi) { return isEn() ? en : hi; }
  function say(text) {
    if (typeof addMessage === 'function') addMessage('ai', text);
    if (typeof state !== 'undefined' && state.currentMessages) { state.currentMessages.push({ role: 'assistant', content: text }); if (typeof saveChatSnapshot === 'function') saveChatSnapshot(); }
  }
  function busy(on) { var t = document.getElementById('typing-indicator'); if (t) t.classList[on ? 'remove' : 'add']('hidden'); }
  async function post(path, body) {
    var res = await fetch(base() + '/api/away' + path, { method: 'POST', headers: await authHeaders(), body: JSON.stringify(body || {}) });
    var j = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(j.error || ('Server error (' + res.status + ')'));
    return j;
  }

  var REASON_WORD = /(nahane|nahaane|naha|nahana|bath|so\s?(raha|rahi|rhi|rha|ne)|sone|soya|meeting|drive|gaadi|gadi|bike|khana|khaana|namaz|puja|pooja|padhai|exam|busy|kaam|shower|nap|sleeping|lunch|dinner|eating|prayer|study)/i;
  var EXPLICIT_ON = /(away mode|auto\s*call|call\s*pick|calls?\s*(utha|uthao|pick)|call\s*utha\s*lena|(answer|pick\s*up|take)\s+(my\s+)?calls?|auto\s*answer)/i;
  var TIME_RE = /(\d+(?:\.\d+)?)\s*(min|mins|minute|minutes|ghanta|ghante|ghnta|hour|hours|hr|hrs)\b/i;
  var OFF_RE = /(away\s*(mode)?\s*(off|band|stop)|auto\s*call\s*(off|band|stop)|main\s*aa\s*gaya|mai\s*aa\s*gaya|aa\s*gaya\s*hu|aa\s*gayi\s*hu|call\s*pick\s*(off|band)|away\s*band|i'?m\s*back|i\s*am\s*back|turn\s*off\s*away|stop\s*away)/i;
  var REPORT_RE = /(kisne\s*call|kiska\s*call|kiski\s*call|peeche\s*(kya|call)|away\s*report|calls?\s*ka\s*hisaab|kya\s*hua\s*mere\s*peeche|who\s*called|any\s*calls?|missed\s*calls?|call\s*report)/i;

  function parseMinutes(t) {
    if (/(aadha|adha|half)\s*(ghanta|ghante|hour)/i.test(t)) return 30;
    var m = TIME_RE.exec(t); if (!m) return 30;
    var n = parseFloat(m[1]), unit = m[2].toLowerCase();
    var mins = /^(ghanta|ghante|ghnta|hour|hours|hr|hrs)$/.test(unit) ? n * 60 : n;
    return Math.max(1, Math.min(720, Math.round(mins)));
  }
  function defReason() { return E('cannot take calls right now', 'abhi call nahi le sakte'); }
  function busyReason() { return E('is busy right now', 'abhi busy hain'); }
  function reasonOf(t) {
    if (/nahan|naha|bath|shower/i.test(t)) return E('is taking a bath', 'nahane gaye hain');
    if (/so\s?(raha|rahi|rhi|rha|ne)|sone|soya|sleep|nap/i.test(t)) return E('is sleeping', 'so rahe hain');
    if (/meeting/i.test(t)) return E('is in a meeting', 'meeting me hain');
    if (/drive|driving|gaadi|gadi|bike/i.test(t)) return E('is driving', 'gaadi chala rahe hain');
    if (/khana|khaana|lunch|dinner|eating|meal/i.test(t)) return E('is having a meal', 'khana kha rahe hain');
    if (/namaz|puja|pooja|prayer/i.test(t)) return E('is at prayer', 'puja me hain');
    if (/padhai|exam|study/i.test(t)) return E('is studying', 'padhai me hain');
    return defReason();
  }
  function ownerName() {
    var n = (typeof state !== 'undefined' && state.user && (state.user.displayName || '')) || '';
    n = String(n).trim().split(/\s+/)[0];
    return n ? n + ' sir' : 'sir';
  }

  var PKEY = 'aureon_away_prefs_v1';
  function loadPrefs() { try { var p = JSON.parse(localStorage.getItem(PKEY) || '{}'); return { minutes: Number(p.minutes) || 30, reason: String(p.reason || ''), notes: String(p.notes || ''), free: !!p.free }; } catch (e) { return { minutes: 30, reason: '', notes: '', free: false }; } }
  function savePrefs(p) { try { localStorage.setItem(PKEY, JSON.stringify(p)); } catch (e) { /* storage full: ignore */ } }

  /** one place that switches away mode on (used by chat and by the dashboard) */
  async function startAway(o) {
    var P = plugin();
    if (!P || !P.awayStart) throw new Error(E('Away mode works only in the Aureon APK (on the phone), not in a browser.', 'Away mode sirf Aureon APK (phone) me chalta hai, browser me nahi.'));
    var reason = String(o.reason || '').trim() || busyReason();
    var r = await post('/start', { minutes: o.minutes, reason: reason, ownerName: ownerName(), notes: o.notes || '', free: !!o.free, lang: isEn() ? 'en' : 'hi' });
    await P.awayStart({ backendUrl: base(), token: r.token, until: r.until, reason: reason, ownerName: ownerName(), lang: isEn() ? 'en' : 'hi' });
    return r;
  }
  async function stopAway() {
    var P = plugin();
    if (P && P.awayStop) await P.awayStop();
    try { await post('/stop', {}); } catch (e) { /* server may be asleep: the key expires on its own */ }
  }

  async function turnOn(text) {
    var P = plugin();
    if (!P || !P.awayStart) { say(E('Away mode works only in the Aureon APK (on the phone), not in a browser.', 'Away mode sirf Aureon APK (phone) me chalta hai, browser me nahi.')); return; }
    var prefs = loadPrefs(), minutes = parseMinutes(text), reason = reasonOf(text);
    if (reason === defReason() && prefs.reason) reason = prefs.reason;
    await startAway({ minutes: minutes, reason: reason, notes: prefs.notes, free: prefs.free });
    say(E('Okay, away mode is on for ' + minutes + ' minutes. If a call comes in I will pick it up, tell the caller that I am an AI assistant and that the call is being recorded, listen and reply' + (prefs.free ? ' (on my own as well)' : (prefs.notes ? ' (using your notes)' : '')) + ', remember everything and report back to you.\n\nTo turn it off, write "I am back". For notes and settings open Settings and then "Away mode".',
      'Theek hai, ' + minutes + ' minute ke liye away mode on. Is dauraan call aayegi to main utha lungi, caller ko bataungi ki main AI assistant hu aur baat record ho rahi hai, phir uski baat sunke jawab dungi' + (prefs.free ? ' (apni taraf se bhi)' : (prefs.notes ? ' (aapke notes ke hisaab se)' : '')) + ' aur sab yaad rakhke aapko batungi.\n\nBand karne ke liye "main aa gaya" likho. Notes aur settings ke liye Settings me "Away mode" kholo.'));
  }

  async function report(auto) {
    var P = plugin(); if (!P || !P.awayStatus) { if (!auto) say(E('This only works in the Aureon APK.', 'Ye sirf Aureon APK me dikhta hai.')); return false; }
    var st = await P.awayStatus(); var calls = (st && st.calls) || [];
    var fresh = calls.filter(function (c) { return !c.reported; });
    if (!fresh.length) { if (!auto) say(st && st.active ? E('No calls yet. Away mode is on.', 'Abhi tak koi call nahi aayi. Away mode chalu hai.') : E('No calls came in during this time.', 'Is dauraan koi call nahi aayi.')); return false; }
    var j = await post('/summary', { calls: fresh, reason: st.reason || '', lang: isEn() ? 'en' : 'hi' });
    say(E(fresh.length + (fresh.length === 1 ? ' call' : ' calls') + ' came in while you were away:\n\n', 'Aapke peeche ' + fresh.length + ' call aayi:\n\n') + (j.text || E('Could not build the summary.', 'Summary nahi ban payi.')));
    await P.awayMarkReported();
    return true;
  }

  /** returns true when the message was an away-mode request and was handled here */
  async function chatIntent(text) {
    text = String(text || '').trim();
    if (!text || text.length > 400 || typeof state === 'undefined' || !state.user) return false;
    var isOff = OFF_RE.test(text);
    var isOn = !isOff && (EXPLICIT_ON.test(text) || (REASON_WORD.test(text) && TIME_RE.test(text) && /(ja\s?r|jaa\s?r|ja\s?raha|ja\s?rha|jaa\s?rha|hu\b|hoon|hun\b|rahunga|lagega|going|gonna|i'?m|i\s*am|will\s*be)/i.test(text)));
    var isRep = !isOff && !isOn && REPORT_RE.test(text);
    if (!isOff && !isOn && !isRep) return false;
    if (isOff) {   // "main aa gaya" is also normal chat: only treat it as OFF when away mode is on or calls are waiting
      var P0 = plugin(); if (!P0 || !P0.awayStatus) return false;
      var st0 = await P0.awayStatus();
      if (!(st0 && st0.active) && !((st0 && st0.calls) || []).some(function (c) { return !c.reported; })) return false;
    }
    busy(true);
    try {
      if (isOn) { await turnOn(text); }
      else if (isOff) {
        await stopAway();
        busy(false);
        var shown = await report(true);
        say(shown ? E('Away mode is off.', 'Away mode band kar diya.') : E('Away mode is off. No calls came in during this time.', 'Away mode band kar diya. Is dauraan koi call nahi aayi.'));
      } else { busy(false); await report(false); }
    } catch (e) {
      if (typeof addMessage === 'function') addMessage('error', 'Away mode: ' + String((e && e.message) || e));
    }
    busy(false);
    return true;
  }

  /* ---------------- dashboard (Settings -> Away mode) ---------------- */
  var ov = null, tick = 0;
  function el(tag, css, text) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (text != null) e.textContent = text; return e; }
  var CARD = 'border:1px solid rgba(255,255,255,.14);border-radius:14px;padding:12px;margin:10px 12px;background:rgba(255,255,255,.04)';
  var FIELD = 'width:100%;box-sizing:border-box;background:#0d0d1c;color:#eee;border:1px solid rgba(255,255,255,.2);border-radius:10px;padding:10px;font-size:15px;font-family:inherit';
  function button(label, fn, primary) {
    var b = el('button', 'border:1px solid rgba(255,255,255,.25);background:' + (primary ? 'linear-gradient(135deg,#6d5efc,#22b8e6)' : 'transparent') + ';color:#fff;border-radius:10px;padding:9px 14px;font-size:14px;min-height:38px;font-family:inherit', label);
    b.type = 'button'; b.addEventListener('click', function () { fn(b); }); return b;
  }
  function chips(list, onPick) {
    var w = el('div', 'margin-top:6px');
    list.forEach(function (t) { var c = el('span', 'display:inline-block;margin:4px 6px 0 0;padding:5px 10px;border:1px solid rgba(255,255,255,.22);border-radius:99px;font-size:12px;cursor:pointer', t); c.addEventListener('click', function () { onPick(t); }); w.appendChild(c); });
    return w;
  }
  function when(ms) { try { return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } }

  function openDashboard() {
    if (typeof state === 'undefined' || !state.user) { say(E('Please sign in first.', 'Pehle sign in karo.')); return; }
    if (ov) ov.remove();
    ov = el('div', 'position:fixed;inset:0;z-index:99990;background:var(--bg,#0b0b14);color:var(--text,#eee);display:flex;flex-direction:column;padding-top:var(--safe-top,0px);font-family:inherit');
    document.body.appendChild(ov); render();
  }
  function closeDashboard() { clearInterval(tick); if (ov) ov.remove(); ov = null; }

  async function render() {
    if (!ov) return; clearInterval(tick);
    var P = plugin(), st = { active: false, calls: [], until: 0 };
    try { if (P && P.awayStatus) st = await P.awayStatus(); } catch (e) { /* show as off */ }
    if (!ov) return;
    var prefs = loadPrefs(); ov.textContent = '';

    var bar = el('div', 'display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid rgba(255,255,255,.1)');
    bar.appendChild(button(E('Close', 'Close'), closeDashboard)); bar.appendChild(el('b', 'flex:1;font-size:16px', E('Away mode: auto call pickup', 'Away mode: auto call pickup'))); ov.appendChild(bar);
    var body = el('div', 'flex:1;overflow:auto;padding-bottom:60px'); ov.appendChild(body);

    if (!P || !P.awayStart) { body.appendChild(el('div', CARD, E('This feature works only in the Aureon APK (on the phone).', 'Ye feature sirf Aureon APK (phone) me chalta hai.'))); return; }

    // status
    var c1 = el('div', CARD), line = el('div', 'font-size:16px;font-weight:600');
    var sub = el('div', 'font-size:13px;opacity:.75;margin-top:4px;line-height:1.5');
    function paintStatus() {
      var left = Math.max(0, Math.round((st.until - Date.now()) / 60000));
      if (st.active && st.until > Date.now()) { line.textContent = E('On (' + left + ' min left, until ' + when(st.until) + ')', 'Chalu hai (' + left + ' min baaki, ' + when(st.until) + ' tak)'); line.style.color = '#7ee2a8'; sub.textContent = E('When a call comes in Ava will pick up, talk to the caller and report to you later.', 'Call aane par Ava utha legi, caller se baat karegi aur aapko baad me batayegi.'); }
      else { line.textContent = E('Off', 'Band hai'); line.style.color = ''; sub.textContent = E('Fill in the settings below and press "Start".', 'Neeche settings bharo aur "Shuru karo" dabao.'); }
    }
    paintStatus(); tick = setInterval(paintStatus, 20000);
    c1.appendChild(line); c1.appendChild(sub); body.appendChild(c1);

    // settings
    var c2 = el('div', CARD);
    c2.appendChild(el('div', 'font-size:13px;opacity:.8;margin-bottom:4px', E('How long (minutes)', 'Kitni der (minute)')));
    var mins = el('input', FIELD); mins.type = 'number'; mins.min = '1'; mins.max = '720'; mins.value = String(prefs.minutes); c2.appendChild(mins);
    c2.appendChild(chips(['15', '30', '60', '120'], function (t) { mins.value = t; }));
    c2.appendChild(el('div', 'font-size:13px;opacity:.8;margin:12px 0 4px', E('What should Ava tell the caller (what you are doing now)', 'Ava caller ko kya bataye (aap abhi kya kar rahe ho)')));
    var reason = el('input', FIELD); reason.value = prefs.reason; reason.placeholder = E('for example: is taking a bath', 'jaise: nahane gaye hain'); c2.appendChild(reason);
    c2.appendChild(chips(isEn() ? ['is taking a bath', 'is in a meeting', 'is driving', 'is sleeping', 'is busy right now'] : ['nahane gaye hain', 'meeting me hain', 'gaadi chala rahe hain', 'so rahe hain', 'abhi busy hain'], function (t) { reason.value = t; }));
    c2.appendChild(el('div', 'font-size:13px;opacity:.8;margin:12px 0 4px', E('Notes: Ava answers from these', 'Notes: Ava inhi se jawab degi')));
    var notes = el('textarea', FIELD + ';min-height:130px;resize:vertical'); notes.value = prefs.notes;
    notes.placeholder = E('For example:\nSir will be free after 7 pm.\nDelivery people can leave the parcel at the gate.\nFor office work please send an email.\nFor anything about money or OTP, sir will call back himself.', 'Jaise:\nSir 7 baje tak free honge.\nDelivery wale parcel gate pe rakh dein.\nOffice ka kaam ho to email bhej dein.\nPaise ya OTP ki baat ho to sir khud call karenge.');
    c2.appendChild(notes);
    c2.appendChild(el('div', 'font-size:12px;opacity:.65;margin-top:6px;line-height:1.5', E('Ava tells callers only what is written in the notes. For anything about you that is not in the notes she will not guess, she will say she will pass it on. She never agrees to OTP, bank or money requests.', 'Notes me jo likha hai Ava wahi caller ko batayegi. Aapke baare me jo notes me nahi hai uska andaza nahi lagayegi, bolegi ki sir ko bata dungi. OTP, bank ya paise ki baat kabhi nahi manegi.')));
    var freeRow = el('label', 'display:flex;gap:10px;align-items:flex-start;margin-top:12px;font-size:14px;line-height:1.45;cursor:pointer');
    var free = el('input', 'margin-top:3px;width:20px;height:20px;flex:none'); free.type = 'checkbox'; free.checked = !!prefs.free;
    freeRow.appendChild(free); freeRow.appendChild(el('span', null, E('Let Ava also answer on her own (questions outside the notes, like general questions or small talk). If this is off she answers only from the notes.', 'Ava apni taraf se bhi jawab de (notes ke bahar ke sawal par bhi, jaise general sawal ya baat-cheet). Band rakhoge to sirf notes se jawab degi.')));
    c2.appendChild(freeRow);
    var msg = el('div', 'font-size:13px;min-height:18px;margin-top:8px');
    function readForm() { var m = Math.max(1, Math.min(720, parseInt(mins.value, 10) || 30)); return { minutes: m, reason: reason.value.trim(), notes: notes.value.trim().slice(0, 3000), free: !!free.checked }; }
    var row = el('div', 'display:flex;gap:8px;flex-wrap:wrap;margin-top:10px');
    row.appendChild(button(E('Save settings', 'Settings save karo'), function () { savePrefs(readForm()); msg.style.color = '#7ee2a8'; msg.textContent = E('Saved.', 'Save ho gaya.'); }));
    if (st.active && st.until > Date.now()) {
      row.appendChild(button(E('Turn off', 'Band karo'), async function (b) { b.disabled = true; try { await stopAway(); } catch (e) { /* ignore */ } render(); }, true));
    } else {
      row.appendChild(button(E('Start', 'Shuru karo'), async function (b) {
        var f = readForm(); savePrefs(f); b.disabled = true; msg.style.color = ''; msg.textContent = E('Starting...', 'Shuru ho raha hai...');
        try { await startAway(f); render(); } catch (e) { b.disabled = false; msg.style.color = '#ff8a8a'; msg.textContent = 'Error: ' + String((e && e.message) || e); }
      }, true));
    }
    c2.appendChild(row); c2.appendChild(msg); body.appendChild(c2);

    // calls
    var c3 = el('div', CARD), calls = (st.calls || []).slice().reverse();
    var head = el('div', 'display:flex;align-items:center;gap:8px;margin-bottom:8px');
    head.appendChild(el('b', 'flex:1', E('Calls received (' + calls.length + ')', 'Aayi hui calls (' + calls.length + ')')));
    var sumBox = el('div', 'font-size:14px;line-height:1.55;white-space:pre-wrap;margin-bottom:8px;display:none');
    if (calls.length) head.appendChild(button(E('Make summary', 'Summary banao'), async function (b) {
      b.disabled = true; sumBox.style.display = 'block'; sumBox.textContent = E('Working...', 'Ho raha hai...');
      try { var j = await post('/summary', { calls: calls.slice().reverse().slice(-20), reason: st.reason || '', lang: isEn() ? 'en' : 'hi' }); sumBox.textContent = j.text || E('Could not build the summary.', 'Summary nahi ban payi.'); if (P.awayMarkReported) await P.awayMarkReported(); }
      catch (e) { sumBox.textContent = 'Error: ' + String((e && e.message) || e); }
      b.disabled = false;
    }));
    c3.appendChild(head); c3.appendChild(sumBox);
    if (!calls.length) c3.appendChild(el('div', 'opacity:.7;font-size:13px', E('No calls yet.', 'Abhi tak koi call nahi aayi.')));
    calls.forEach(function (c) {
      var item = el('div', 'border-top:1px solid rgba(255,255,255,.1);padding:8px 0');
      var who = c.name || c.number || 'Unknown number';
      var firstCaller = ''; (c.transcript || []).some(function (x) { if (x.who === 'caller') { firstCaller = x.text; return true; } return false; });
      var stText = (isEn() ? { answered: 'Ava talked to the caller', missed: 'Missed', noaudio: 'Caller voice was not captured', silent: 'Caller stayed silent', noanswerperm: 'Ava could not answer (permission)' } : { answered: 'Ava ne baat ki', missed: 'Miss ho gayi', noaudio: 'Awaaz capture nahi hui', silent: 'Caller chup raha', noanswerperm: 'Ava utha nahi payi (permission)' })[c.status] || c.status;
      item.appendChild(el('div', 'font-weight:600;font-size:14px', who + '  ·  ' + (c.atText || '')));
      item.appendChild(el('div', 'font-size:12px;opacity:.7;margin:2px 0', stText + (c.durationSec ? ' · ' + c.durationSec + ' sec' : '')));
      if (firstCaller) item.appendChild(el('div', 'font-size:13px;opacity:.9', '"' + firstCaller + '"'));
      var full = el('div', 'display:none;font-size:13px;line-height:1.5;margin-top:6px;padding:8px;border-radius:8px;background:rgba(255,255,255,.05);white-space:pre-wrap');
      full.textContent = (c.transcript || []).filter(function (x) { return x.who !== 'sys'; }).map(function (x) { return (x.who === 'ava' ? 'Ava: ' : 'Caller: ') + x.text; }).join('\n') || E('(nothing was recorded)', '(kuch record nahi hua)');
      if (c.diag) full.textContent += '\n\nDebug: ' + c.diag;
      var tg = el('div', 'font-size:12px;color:#8ab4ff;margin-top:4px;cursor:pointer', E('See the full conversation', 'Poori baat dekho'));
      tg.addEventListener('click', function () { var show = full.style.display === 'none'; full.style.display = show ? 'block' : 'none'; tg.textContent = show ? E('Hide', 'Chhupao') : E('See the full conversation', 'Poori baat dekho'); });
      item.appendChild(tg); item.appendChild(full); c3.appendChild(item);
    });
    body.appendChild(c3);

    // Caller voice check: shows why Ava may stay silent when the phone rings (voice engine, volume, Do Not Disturb, number, contact)
    if (P.callTest && P.callDiag) {
      var c4 = el('div', CARD), yn = function (v) { return v ? E('yes', 'haan') : E('no', 'nahi'); };
      c4.appendChild(el('div', 'font-weight:600;margin-bottom:4px', E('Caller voice check', 'Caller voice check')));
      c4.appendChild(el('div', 'font-size:13px;opacity:.75;line-height:1.5;margin-bottom:8px', E('Ava says who is calling when your phone rings. If she stays silent, press the test button and read the result.', 'Phone ring hone par Ava bolti hai kaun call kar raha hai. Wo chup rahe to test button dabao aur result padho.')));
      c4.appendChild(el('div', 'font-size:13px;line-height:1.5;margin-bottom:8px', E('While the phone rings you can say "pickup" to answer, or "decline" / "kat" to cut the call.', 'Phone ring hote waqt "pickup" bolo to call uthegi, "decline" ya "kat" bolo to call kat jayegi.')));
      if (P.callScreeningStatus && P.callScreeningRequest) {
        var sc = el('div', 'border:1px solid rgba(255,255,255,.14);border-radius:10px;padding:10px;margin-bottom:10px;font-size:13px;line-height:1.5');
        var scText = el('div'), scBtnBox = el('div', 'margin-top:8px'); sc.appendChild(scText); sc.appendChild(scBtnBox); c4.appendChild(sc);
        var paintSc = async function () {
          scBtnBox.textContent = '';
          try {
            var st2 = await P.callScreeningStatus();
            if (!st2.supported) { scText.textContent = E('Instant caller name needs Android 10 or newer.', 'Instant caller name ke liye Android 10 ya naya chahiye.'); return; }
            if (st2.held) { scText.textContent = E('Instant caller name is ON: Android tells Aureon who is calling the moment the phone rings.', 'Instant caller name ON hai: phone ring hote hi Android Aureon ko batata hai kaun call kar raha hai.'); scText.style.color = '#7ee2a8'; return; }
            scText.textContent = E('Recommended: turn on instant caller name. Without it some phones (Realme, Oppo) tell Aureon about the call late or not at all, so Ava is late or silent. This makes Aureon the phone\'s "caller ID & spam" app; Aureon never blocks or changes a call. You can change it back in phone Settings > Apps > Default apps.',
              'Recommended: instant caller name on karo. Iske bina kuch phones (Realme, Oppo) Aureon ko call ki khabar der se ya bilkul nahi dete, isliye Ava late ya chup rehti hai. Isse Aureon phone ka "caller ID & spam" app ban jata hai; Aureon koi call block ya change nahi karta. Wapas badalna ho to phone Settings > Apps > Default apps me jao.');
            scBtnBox.appendChild(button(E('Turn on instant caller name', 'Instant caller name on karo'), async function (b) {
              b.disabled = true;
              try { await P.callScreeningRequest(); } catch (e) { scText.textContent = 'Error: ' + String((e && e.message) || e); }
              paintSc();
            }, true));
          } catch (e) { scText.textContent = ''; }
        };
        paintSc();
      }
      var out = el('div', 'font-size:13px;line-height:1.6;white-space:pre-wrap;margin-top:8px');
      function describe(d, title) {
        var lines = [title];
        var rm = [E('silent', 'silent'), E('vibrate', 'vibrate'), E('normal', 'normal')][d.ringerMode] || '?';
        if (d.test) lines.push(E('Voice started: ', 'Voice shuru hui: ') + yn(d.spoke));
        else { lines.push(E('Number received: ', 'Number mila: ') + yn(d.numberSeen) + '  |  ' + E('Contact found: ', 'Contact mila: ') + yn(d.nameFound) + '  |  ' + E('Voice started: ', 'Voice shuru hui: ') + yn(d.spoke)); }
        lines.push(E('Media volume: ', 'Media volume: ') + d.mediaVol + '/' + d.mediaMax + '  |  ' + E('Ringer: ', 'Ringer: ') + rm + '  |  ' + E('Do Not Disturb: ', 'Do Not Disturb: ') + (d.dnd ? E('on', 'on') : E('off', 'off')) + '  |  ' + E('Voice engine ready: ', 'Voice engine ready: ') + yn(d.ttsReady));
        if (d.note) lines.push(E('Note: ', 'Note: ') + d.note);
        if (!d.test && d.lat) {
          lines.push(E('Name started speaking ', 'Naam bolna shuru hua ') + d.lat + E(' ms after Android announced the call', ' ms me (Android ke call batane ke baad)'));
          if (d.lat > 1200) lines.push(E('That is slow: the phone voice engine was asleep. Set battery to "Unrestricted" for Aureon and for "Speech Services by Google".', 'Ye slow hai: phone ka voice engine soya hua tha. Aureon aur "Speech Services by Google" ki battery "Unrestricted" karo.'));
        }
        if (!d.test && d.at) {
          lines.push(E('Pickup/decline listening: started ', 'Pickup/decline sunna: shuru ') + yn(d.lStarted) + '  |  ' + E('heard: ', 'suna: ') + '"' + (d.lHeard || '') + '"  |  ' + E('action: ', 'action: ') + (d.lAct || '-') + '  |  ' + E('error: ', 'error: ') + (d.lErr || 0) + '  |  ' + E('mic service: ', 'mic service: ') + yn(d.micSvc));
          if (!d.lStarted) lines.push(E('Listening did not start. Allow the Microphone permission, and open Aureon once after every phone restart (Android only allows the microphone in the background after that).', 'Sunna shuru nahi hua. Microphone permission allow karo, aur phone restart ke baad Aureon ek baar khol lo (tabhi Android background me mic deta hai).'));
          else if (d.lErr === 8) lines.push(E('Another app was holding the microphone (error 8).', 'Koi aur app mic pakde thi (error 8).'));
          else if (!d.lHeard && d.lStarted) lines.push(E('It listened but heard nothing. Press "Test pickup / decline listening" and speak close to the phone.', 'Usne suna par kuch nahi suna. "Test pickup / decline listening" dabao aur phone ke paas bolo.'));
          if (d.lAct && /FAILED/.test(d.lAct)) lines.push(E('The command was heard but the phone refused to do it. Allow the Phone permission (Settings > Apps > Aureon > Permissions) and turn on Aureon in Accessibility.', 'Command suni par phone ne kiya nahi. Phone permission allow karo (Settings > Apps > Aureon > Permissions) aur Accessibility me Aureon on karo.'));
        }
        if (d.test) lines.push(d.spoke ? E('The voice started. If you heard nothing: raise the media volume and turn off Do Not Disturb.', 'Voice shuru hui. Sunayi na de to media volume badhao aur Do Not Disturb band karo.')
          : E('The phone voice engine did not start. In phone Settings search "Text-to-speech", choose Google as the engine and install the voice data for your language.', 'Phone ka voice engine shuru nahi hua. Phone Settings me "Text-to-speech" search karo, Google engine chuno aur apni language ka voice data install karo.'));
        else if (d.at) {
          if (!d.numberSeen) lines.push(E('The phone did not give Aureon the caller number. Allow the Phone and Call logs permissions, and set battery to "Unrestricted" for Aureon.', 'Phone ne Aureon ko caller ka number nahi diya. Phone aur Call logs permission allow karo, aur Aureon ki battery "Unrestricted" karo.'));
          else if (!d.nameFound) lines.push(E('The number came but no matching contact was found. Check the Contacts permission and that this number is saved in Contacts.', 'Number aaya par contact nahi mila. Contacts permission check karo aur ye number Contacts me saved ho.'));
          else if (!d.spoke) lines.push(E('Number and contact were found but the voice did not start. Press the test button above to check the voice engine.', 'Number aur contact mile par voice shuru nahi hui. Upar test button dabake voice engine check karo.'));
        }
        return lines.join('\n');
      }
      var row4 = el('div', 'display:flex;gap:8px;flex-wrap:wrap');
      row4.appendChild(button(E('Test caller voice', 'Test caller voice'), async function (b) {
        b.disabled = true; out.textContent = E('Speaking a test line...', 'Test line bol rahi hu...');
        try { out.textContent = describe(await P.callTest(), E('Test result', 'Test result')); } catch (e) { out.textContent = 'Error: ' + String((e && e.message) || e); }
        b.disabled = false;
      }, true));
      var ERR = { 1: 'network timeout', 2: 'network error', 3: 'audio error', 4: 'server error', 5: 'client error', 6: 'no speech heard', 7: 'speech not understood', 8: 'recognizer busy (another app uses the microphone)', 9: 'microphone permission missing', 10: 'too many requests', 11: 'server disconnected', 12: 'language not supported', 13: 'language not available offline', '-1': 'microphone permission missing', '-2': 'no speech recognizer on this phone', '-3': 'could not start' };
      row4.appendChild(button(E('Test pickup / decline listening', 'Test pickup / decline listening'), async function (b) {
        b.disabled = true; out.textContent = E('Say "pickup" or "kat" now (9 seconds)...', 'Ab "pickup" ya "kat" bolo (9 second)...');
        try {
          var r = await P.callListenTest(), ls = [E('Listening test', 'Listening test')];
          ls.push(E('Heard: ', 'Suna: ') + '"' + (r.heard || '') + '"');
          ls.push(E('Would answer: ', 'Call uthati: ') + yn(r.wouldAnswer) + '  |  ' + E('Would decline: ', 'Call katti: ') + yn(r.wouldDecline) + '  |  ' + E('Mic service: ', 'Mic service: ') + yn(r.micSvc));
          if (r.error) ls.push(E('Error: ', 'Error: ') + r.error + ' (' + (ERR[String(r.error)] || '?') + ')');
          if (r.error === 8) ls.push(E('Another app is holding the microphone. Close other voice apps and try again.', 'Koi aur app mic pakde hai. Dusre voice apps band karke dobara try karo.'));
          else if (r.error === 12 || r.error === 13) ls.push(E('The phone has no offline speech pack for this language. Phone Settings > search "Offline speech recognition" and download English (India) and Hindi.', 'Phone me is language ka offline speech pack nahi hai. Phone Settings > "Offline speech recognition" search karo aur English (India) aur Hindi download karo.'));
          else if (r.error === -1 || r.error === 9) ls.push(E('Allow the Microphone permission for Aureon.', 'Aureon ko Microphone permission do.'));
          else if (!r.heard) ls.push(E('Nothing was recognised. Speak clearly close to the phone and check the offline speech packs.', 'Kuch samajh nahi aaya. Phone ke paas saaf bolo aur offline speech packs check karo.'));
          else if (!r.wouldAnswer && !r.wouldDecline) ls.push(E('It heard you but the words are not a pickup/decline command. Try "pickup" or "kat".', 'Suna par ye pickup/decline command nahi hai. "pickup" ya "kat" bolo.'));
          else ls.push(E('Listening works. If a real call still does not react, open Aureon once after the phone restarted (mic service must be yes).', 'Listening theek hai. Asli call par phir bhi na chale to phone restart ke baad Aureon ek baar kholo (mic service yes hona chahiye).'));
          out.textContent = ls.join('\n');
        } catch (e) { out.textContent = 'Error: ' + String((e && e.message) || e); }
        b.disabled = false;
      }));
      row4.appendChild(button(E('Show last real call', 'Last asli call dikhao'), async function () {
        try { var d = await P.callDiag(); out.textContent = d.at && !d.test ? describe(d, E('Last real call: ', 'Last asli call: ') + new Date(d.at).toLocaleString()) : E('No real call has been recorded yet. Call this phone once and press this again.', 'Abhi koi asli call record nahi hui. Is phone par ek call karo aur ye dobara dabao.'); } catch (e) { out.textContent = 'Error: ' + String((e && e.message) || e); }
      }));
      c4.appendChild(row4); c4.appendChild(out); body.appendChild(c4);
    }

    // Repeat caller = loud ring (v54): the same number calls 3 times within 10 minutes -> the ring goes loud even on silent / vibrate / Do Not Disturb
    if (P.repeatCallerStatus && P.repeatCallerSet) {
      var c5 = el('div', CARD), t5 = el('div', 'font-size:13px;line-height:1.6;margin:8px 0'), b5 = el('div', 'display:flex;gap:8px;flex-wrap:wrap');
      c5.appendChild(el('div', 'font-weight:600;margin-bottom:4px', E('Repeat caller = loud ring', 'Baar-baar call = tez ring')));
      c5.appendChild(el('div', 'font-size:13px;opacity:.75;line-height:1.5', E(
        'If the same number calls 3 times within 10 minutes, Aureon rings loudly even when the phone is on silent, vibrate or Do Not Disturb. Without any special permission it plays your ringtone on the alarm sound at full volume; with Do Not Disturb access it lifts silent mode and uses the phone\'s own ringtone. Everything goes back as soon as you answer or the call ends.',
        'Ek hi number 10 min me 3 baar call kare to phone silent, vibrate ya Do Not Disturb me bhi tez ring bajti hai. Koi khaas permission na ho to tumhari ringtone alarm awaaz par full volume me bajti hai; Do Not Disturb access doge to silent mode hatake phone ki apni ringtone bajti hai. Call uthate hi ya khatam hote hi sab pehle jaisa ho jaata hai.')));
      c5.appendChild(t5); c5.appendChild(b5); body.appendChild(c5);
      var paint5 = async function () {
        b5.textContent = '';
        try {
          var st5 = await P.repeatCallerStatus();
          t5.textContent = E('Status: ', 'Status: ') + (st5.enabled ? E('ON', 'ON') : E('OFF', 'OFF')) + '  |  ' + E('Do Not Disturb access: ', 'Do Not Disturb access: ') + (st5.policyAccess ? E('yes', 'haan') : E('no (alarm sound will be used)', 'nahi (alarm awaaz use hogi)'));
          b5.appendChild(button(st5.enabled ? E('Turn off', 'Band karo') : E('Turn on', 'Chalu karo'), async function (b) {
            b.disabled = true; try { await P.repeatCallerSet({ enabled: !st5.enabled }); } catch (e) { t5.textContent = 'Error: ' + String((e && e.message) || e); }
            paint5();
          }, true));
          b5.appendChild(button(E('Test loud ring (6 sec)', 'Tez ring test (6 sec)'), async function (b) {
            b.disabled = true; try { await P.repeatCallerTest(); } catch (e) { t5.textContent = 'Error: ' + String((e && e.message) || e); }
            setTimeout(function () { b.disabled = false; }, 6500);
          }));
          if (!st5.policyAccess && P.openDndAccess) b5.appendChild(button(E('Give Do Not Disturb access', 'Do Not Disturb access do'), async function () {
            try { await P.openDndAccess(); } catch (e) { t5.textContent = 'Error: ' + String((e && e.message) || e); }
          }));
        } catch (e) { t5.textContent = ''; }
      };
      paint5();
    }
  }

  function wire() { var b = document.getElementById('away-open-row'); if (b && !b._w) { b._w = 1; b.addEventListener('click', openDashboard); } }
  document.addEventListener('DOMContentLoaded', wire);
  if (document.readyState !== 'loading') wire();

  // when the app comes back to the front, hand over the calls that came in meanwhile
  var checking = false, lastCheck = 0;
  async function autoReport() {
    if (checking || Date.now() - lastCheck < 5000) return;
    if (typeof state === 'undefined' || !state.user || !plugin()) return;
    checking = true; lastCheck = Date.now();
    try { await report(true); } catch (e) { /* try again next time */ }
    checking = false;
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') setTimeout(autoReport, 1200); });
  setTimeout(autoReport, 6000);

  window.AureonAway = { chatIntent: chatIntent, report: report, open: openDashboard };
})();
