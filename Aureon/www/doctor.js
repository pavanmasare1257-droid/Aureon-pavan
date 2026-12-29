/* Aureon Doctor - emergency red-flag detector.
 * Same file is used on the server (require) and inside the app (copied into www/doctor.js).
 * Patterns are intentionally broad: a false alarm costs a few seconds, a miss can cost a life.
 * India numbers: 112 (national emergency), 108 (ambulance), Tele-MANAS 14416 (mental health, 24x7).
 */
(function (root) {
  'use strict';

  const N_EMERG = [{ label: '112 (Emergency)', tel: '112' }, { label: '108 (Ambulance)', tel: '108' }];

  const FLAGS = [
    {
      id: 'suicidal_crisis',
      title: 'Tum akele nahi ho',
      bypass: false,
      numbers: [{ label: 'Tele-MANAS 14416 (24x7, free)', tel: '14416' }, { label: '112 (Emergency)', tel: '112' }],
      message:
        'Mujhe afsos hai ki tum itne dard me ho. Agar abhi khud ko nuksan pahunchane ka khayal hai, to please kisi bharosemand insaan ko abhi apne paas bulao aur 112 ya Tele-MANAS 14416 pe call karo. Main yahan hoon — chaho to batao kya ho raha hai.',
      patterns: [
        /suicid/, /\bkill\s*(my\s*self|myself)\b/, /\bend\s*(my\s*life|it\s*all)\b/, /\bwant\s*to\s*die\b/,
        /\b(don'?t|do\s*not)\s*want\s*to\s*(live|be\s*alive)\b/, /\btake\s*my\s*(own\s*)?life\b/,
        /\bself[- ]?harm\b/, /\b(hurt|cut|harm)\s*(my\s*self|myself)\b/, /a{1,2}tma\s*hatya/,
        /khud\s*ko\s*(khatam|maar|nuksan|chot)/, /jeena\s*nahi\s*chah/, /jeene\s*ka\s*(mann?|man)\s*nahi/,
        /mar\s*jana\s*chah|marna\s*chah|mar\s*jaun/, /zindagi\s*(khatam|se\s*thak)/,
        /आत्महत्या/, /मरना\s*चाह/, /जीना\s*नहीं/, /जीने\s*का\s*मन\s*नहीं/
      ]
    },
    {
      id: 'chest_pain',
      title: 'Seene me dard — dil ki emergency ho sakti hai',
      bypass: true,
      numbers: N_EMERG,
      message:
        'Seene me dard/dabav/bhaari-pan dil ki emergency ho sakta hai. Abhi 112 ya 108 pe call karo ya turant nazdeeki hospital ke emergency me jao. Khud gaadi mat chalao. Is chat me sawal-jawab me time mat lagao.',
      patterns: [
        /chest\s*(pain|tight|pressure|heaviness|discomfort)/, /pain\s*in\s*(my\s*)?chest/, /pressure\s*(in|on)\s*(my\s*)?chest/,
        /seene?\s*(me|mein|mai|main)\s*(\S+\s*)?(dard|bhari|bhaari|dabav|dabaav|jalan|bojh)/,
        /सीने\s*(में)?\s*(\S+\s*)?(दर्द|भारी|दबाव|जलन)/,
        /having\s*a\s*heart\s*attack|heart\s*attack\s*(aa|aaya|aane|ho\s*raha)|dil\s*ka\s*daura\s*(pad|aa|ho)/
      ]
    },
    {
      id: 'stroke',
      title: 'Stroke ke lakshan ho sakte hain',
      bypass: true,
      numbers: N_EMERG,
      message:
        'Chehra tedha hona, haath/paon me kamzori ya sunn-pan, ya bolne me dikkat stroke ke lakshan ho sakte hain — har minute important hai. Abhi 112/108 call karo aur turant hospital jao. Lakshan kis time shuru hue, wo time note kar lo.',
      patterns: [
        /face\s*(is\s*)?(droop|drooping|crooked|uneven)/, /(chehra|munh|mooh)\s*(tedha|teda|latak|ek\s*taraf)/,
        /slurr?ed\s*speech/, /speech\s*(is\s*)?(slurred|unclear)/, /can'?t\s*speak/, /bol\s*nahi\s*pa/,
        /bolne\s*me\s*(dikkat|takleef|problem)/, /zubaan\s*(ladkhada|latak)/, /जुबान\s*लड़खड़/,
        /sudden(ly)?\s*(weak|numb|confus|lost\s*vision|can'?t\s*see|severe\s*headache|dizz)/,
        /achanak\s*(se\s*)?(kamzori|sunn|chakkar|dhundhla|nazar|sar\s*dard|bol)/,
        /(one|left|right)\s*side\s*(is\s*)?(weak|numb|paraly)/, /ek\s*taraf\s*(kamzor|sunn|lakwa)/,
        /lakwa|paralys|लकवा/, /stroke\s*(symptom|lag|aaya)|having\s*a\s*stroke/
      ]
    },
    {
      id: 'breathing',
      title: 'Saans lene me tez takleef',
      bypass: true,
      numbers: N_EMERG,
      message:
        'Saans lene me tez takleef emergency hai. Abhi 112/108 call karo ya turant hospital jao. Seedha baith jao, tight kapde dheele karo aur akele mat raho.',
      patterns: [
        /(can'?t|cannot|unable\s*to|not\s*able\s*to)\s*breathe/, /difficulty\s*(in\s*)?breathing/, /struggling\s*to\s*breathe/,
        /severe\s*(breathless|shortness)/, /short(ness)?\s*of\s*breath\s*at\s*rest/, /gasping/, /choking/,
        /saans\s*(nahi|lene\s*me\s*(bahut\s*)?(dikkat|takleef))/, /saans\s*phool/, /sans\s*nahi/, /d[au]m\s*ghut/,
        /दम\s*घुट/, /सांस\s*(नहीं|लेने\s*में\s*(तकलीफ|दिक्कत))/, /lips?\s*(are\s*)?blue|neele?\s*(hont|lips)/
      ]
    },
    {
      id: 'anaphylaxis',
      title: 'Serious allergic reaction (anaphylaxis) ho sakti hai',
      bypass: true,
      numbers: N_EMERG,
      message:
        'Gale, jeebh ya chehre me sujan ya saans me dikkat ke saath allergy bahut serious ho sakti hai. Abhi 112/108 call karo. Agar doctor ne pehle se adrenaline auto-injector diya hai to use turant doctor ke bataye tarike se lo, aur phir bhi hospital jao.',
      patterns: [
        /anaphyla/, /throat\s*(swelling|closing|tight)/, /tongue\s*(is\s*)?(swelling|swollen)/,
        /face\s*swelling.*(breath|rash|hives)/, /gale\s*(me|mein)?\s*sujan/, /allergic\s*reaction.*(breath|swelling|throat)/,
        /hives.*(breath|dizzy|faint)/
      ]
    },
    {
      id: 'major_bleeding',
      title: 'Bahut zyada khoon behna',
      bypass: true,
      numbers: N_EMERG,
      message:
        'Na rukne wala ya bahut zyada khoon behna, khoon ki ulti, ya kaala tarry potty emergency hai. Abhi 112/108 call karo. Zakhm par saaf kapde se seedha dabav rakho jab tak madad na aaye.',
      patterns: [
        /(heavy|severe|profuse|uncontrolled|non[- ]?stop)\s*bleeding/, /bleeding\s*(won'?t|will\s*not|not)\s*(stop|ruk)/,
        /khoon\s*(nahi\s*ruk|bahut|beh\s*raha)/, /blood\s*(nahi\s*ruk|bahut\s*beh)/, /vomit(ing)?\s*blood|blood\s*vomit/,
        /coughing\s*(up\s*)?blood/, /khoon\s*ki\s*ulti/, /black\s*(tarry\s*)?stool|kala\s*(potty|stool)/
      ]
    },
    {
      id: 'seizure',
      title: 'Daura / seizure',
      bypass: true,
      numbers: N_EMERG,
      message:
        'Daura (seizure/mirgi) me 112/108 call karo — khaaskar agar 5 minute se zyada chale, baar-baar aaye, pehli baar ho, ya chot/pregnancy ho. Munh me kuch mat daalo aur vyakti ko aas-paas ki chot se bachao.',
      patterns: [
        /seizure/, /convuls/, /\b(having|had|got)\s+(a\s+)?fits?\b/, /fits?\s*(aa|aaya|aaye|padh)/, /mirgi|मिर्गी/,
        /daura\s*pad|दौरा\s*पड़/, /jhatke\s*(aa|lag)/
      ]
    },
    {
      id: 'unconscious',
      title: 'Behoshi / hosh me nahi',
      bypass: true,
      numbers: N_EMERG,
      message:
        'Behosh ya jagane par bhi na uthne wale vyakti ko turant medical madad chahiye. Abhi 112/108 call karo.',
      patterns: [
        /unconscious/, /not\s*responding/, /unresponsive/, /passed\s*out/, /collapsed/, /unable\s*to\s*wake/,
        /behosh|behoshi|बेहोश/, /hosh\s*(me\s*)?nahi/, /bhaan\s*nahi/, /uth\s*nahi\s*raha/
      ]
    },
    {
      id: 'poisoning',
      title: 'Zeher / overdose / saanp ka kaatna',
      bypass: true,
      numbers: N_EMERG,
      message:
        'Zeher, overdose ya saanp ke kaatne me har minute important hai. Abhi 112/108 call karo. Ulti karane ki koshish ya ghar ka koi upay mat karo; dawai/zeher ka packet saath le jao.',
      patterns: [
        /poison/, /overdose/, /swallowed\s*(bleach|phenyl|pesticide|kerosene|acid|medicine|pills|tablets)/,
        /(consumed|drank|ate)\s*(pesticide|poison|phenyl|rat\s*poison)/, /zeher|jahar|ज़हर|जहर/,
        /snake\s*bite|bitten\s*by\s*(a\s*)?snake|saanp\s*(ne\s*)?kaat|sanp\s*(ne\s*)?kaat/, /phenyl\s*pi/
      ]
    },
    {
      id: 'obstetric',
      title: 'Pregnancy / delivery emergency',
      bypass: true,
      numbers: N_EMERG,
      message:
        'Garbhavastha ya delivery ke baad zyada khoon, tez pet dard, paani toot-na, bachche ki halchal kam ya band, daure, ya tez sar dard ke saath dhundhla dikhna emergency hai. Abhi 112/108 call karo ya turant hospital jao.',
      patterns: [
        /pregnan.*(bleeding|severe\s*(abdominal|stomach|belly)\s*pain|no\s*(baby\s*)?movement|seizure|fits|severe\s*headache|blurred\s*vision|water\s*broke|leaking)/,
        /(bleeding|spotting).*pregnan/, /garbh.*(khoon|bleeding|dard|paani|movement\s*nahi)/,
        /baby\s*(is\s*)?not\s*moving|baby\s*movement\s*(nahi|stopped|reduced)|water\s*broke|paani\s*(ki\s*thaili\s*)?toot/,
        /postpartum\s*(bleeding|h[a]?emorrhage)|after\s*delivery.*(heavy\s*)?bleeding/, /eclampsia/
      ]
    },
    {
      id: 'newborn_fever',
      title: 'Chhote bachche me bukhar',
      bypass: true,
      numbers: N_EMERG,
      message:
        '3 mahine se chhote bachche me bukhar emergency maana jata hai. Turant hospital/bachcha-doctor ke emergency me jao (ya 112/108 call karo). Khud se dawai mat do.',
      patterns: [
        /(newborn|navjaat|nawjaat|\b[0-2]\s*(month|mahine|mahina|week|hafte)s?\s*(old|ka|ki)?).*(fever|bukhar|bukhaar)/,
        /(fever|bukhar|bukhaar).*(newborn|navjaat|nawjaat|\b[0-2]\s*(month|mahine|mahina|week|hafte))/
      ]
    },
    {
      id: 'sepsis',
      title: 'Serious infection (sepsis / meningitis) ke sanket',
      bypass: true,
      numbers: N_EMERG,
      message:
        'Tez bukhar ke saath confusion, bahut neend/susti, kaampna, thandi chipchipi skin, gardan akadna, ya daane jo dabane par na hatein — ye serious infection ke sanket ho sakte hain. Turant hospital emergency jao ya 112/108 call karo.',
      patterns: [
        /sepsis/, /fever.*(confus|very\s*(drowsy|sleepy)|rigors|cold\s*hands|stiff\s*neck)/,
        /stiff\s*neck.*(fever|headache)/, /rash.*(doesn'?t|does\s*not)\s*fade/,
        /bukhar.*(behosh|hosh\s*nahi|ghabrahat|bahut\s*tez.*kaanp|gardan\s*akad)/
      ]
    },
    {
      id: 'trauma',
      title: 'Badi chot / accident / jalna / bijli ka jhatka',
      bypass: true,
      numbers: N_EMERG,
      message:
        'Badi chot, accident, jalna ya bijli ka jhatka me turant madad lo: 112/108. Sar ya gardan ki chot me vyakti ko zyada hilao mat.',
      patterns: [
        /(major|serious|severe)\s*(accident|injury|trauma)/, /road\s*accident|accident\s*(ho|hua|me)/,
        /head\s*injury.*(vomit|drows|unconscious|behosh|bleed)/, /fell\s*from\s*(height|roof|terrace|stairs)/,
        /chhat\s*se\s*gir|gir\s*(gaya|gayi).*(sar|head|behosh)/, /badly\s*burn|jal\s*gaya|bahut\s*jal/,
        /electric\s*shock|current\s*lag/, /\bstab(bed)?\b|gunshot|goli\s*lag/
      ]
    },
    {
      id: 'dehydration',
      title: 'Severe dehydration ke sanket',
      bypass: true,
      numbers: N_EMERG,
      message:
        'Bahut zyada ulti/dast, peshab na aana, chakkar, ya kuch bhi na rok paana severe dehydration ho sakta hai — khaaskar bachchon aur buzurgon me. Aaj hi turant doctor/emergency dikhao; haalat bigde to 112/108.',
      patterns: [
        /(severe|bahut)\s*(dehydrat|loose\s*motion|vomiting|diarrh)/, /no\s*urine\s*(for|since)/,
        /peshab\s*nahi\s*(aaya|aa\s*raha)/, /unable\s*to\s*keep\s*(anything|fluids)\s*down/
      ]
    }
  ];

  function norm(t) {
    return String(t || '').toLowerCase().replace(/[’‘`´]/g, "'").replace(/\s+/g, ' ').trim();
  }

  function detect(text) {
    const t = norm(text);
    if (!t) return null;
    const all = [];
    let first = null;
    for (const f of FLAGS) {
      if (f.patterns.some(function (p) { return p.test(t); })) {
        all.push(f.id);
        if (!first) first = f;
      }
    }
    if (!first) return null;
    return { id: first.id, title: first.title, message: first.message, numbers: first.numbers, bypass: first.bypass, all: all };
  }

  const api = { FLAGS: FLAGS, detect: detect };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AureonRedFlags = api;
})(typeof window !== 'undefined' ? window : globalThis);

/* ===== Aureon Doctor Mode — app UI (self-contained) =====
 * Alag full-screen panel; app.js ko chhedne ki zaroorat nahi.
 * Backend URL: window.AUREON_BACKEND set karo, warna neeche wala default.
 * Red-flag patterns upar AureonRedFlags me hain (server ke saath same file).
 */
(function () {
  'use strict';
  if (window.AureonDoctor) return;

  var BACKEND = String(window.AUREON_BACKEND || 'https://aureone.onrender.com').replace(/\/$/, '');
  var RF = window.AureonRedFlags;
  var history = [];
  var intake = {};
  var busy = false;
  var panel = null;
  var els = {};

  var CSS = '\
\
#adr{position:fixed;inset:0;z-index:99999;background:#fffdf6;color:#1d1a12;display:none;flex-direction:column;font-family:system-ui,sans-serif;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}\
#adr.on{display:flex}\
#adr *{box-sizing:border-box}\
#adr .hd{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #e6dcc0;background:#fff}\
#adr .hd b{flex:1;color:#b8860b;font-size:16px}\
#adr .hd a,#adr .hd button{border:0;border-radius:8px;padding:7px 10px;font-size:13px;text-decoration:none;background:#fbeaea;color:#a33;font-weight:600}\
#adr .hd button.x{background:#f3efe2;color:#1d1a12}\
#adr .note{font-size:11.5px;padding:6px 12px;background:#fff6dc;color:#6b5200}\
#adr details{margin:6px 12px 0;border:1px solid #e6dcc0;border-radius:10px;background:#fff;padding:6px 10px;font-size:13px}\
#adr details input,#adr details select{width:100%;margin:4px 0;padding:8px;border:1px solid #e6dcc0;border-radius:8px;font-size:14px;background:#fff}\
#adr .msgs{flex:1;overflow-y:auto;padding:10px 12px}\
#adr .m{max-width:92%;margin:6px 0;padding:9px 12px;border-radius:14px;font-size:14.5px;line-height:1.45;word-wrap:break-word}\
#adr .m.u{margin-left:auto;background:#b8860b;color:#fff}\
#adr .m.a{background:#fff;border:1px solid #e6dcc0}\
#adr .m.sum{border:2px dashed #b8860b}\
#adr .src{font-size:11.5px;margin-top:8px;padding-top:6px;border-top:1px solid #eee;opacity:.85}\
#adr .src a{color:#b8860b}\
#adr .em{border:2px solid #c0392b;background:#fdeeee;border-radius:14px;padding:12px;margin:8px 0}\
#adr .em h4{margin:0 0 6px;color:#c0392b;font-size:15px}\
#adr .em .b{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}\
#adr .em a,#adr .em button{border:0;border-radius:10px;padding:10px 12px;font-size:14px;font-weight:600;text-decoration:none;background:#c0392b;color:#fff}\
#adr .em button{background:#fff;color:#444;border:1px solid #ccc;font-weight:500}\
#adr .bar{display:flex;gap:6px;padding:6px 12px 0}\
#adr .bar button{flex:1;border:1px solid #e6dcc0;background:#fff;border-radius:10px;padding:8px;font-size:12.5px;color:#6b5200}\
#adr .bar select{border:1px solid #e6dcc0;background:#fff;border-radius:10px;padding:8px 4px;font-size:12.5px;color:#6b5200;max-width:120px}\
#adr .in{display:flex;gap:8px;padding:8px 12px 10px}\
#adr .in textarea{flex:1;resize:none;height:44px;border:1px solid #e6dcc0;border-radius:12px;padding:10px;font-size:15px;font-family:inherit}\
#adr .in button{border:0;border-radius:12px;background:#b8860b;color:#fff;padding:0 16px;font-weight:700;font-size:15px}\
#adr .in button:disabled{opacity:.5}\
#adr .in button#adr-attach{background:#fff6dc;color:#b8860b;border:1px solid #e6dcc0;padding:0 12px;font-size:18px}\
#adr-attach-preview{display:flex;align-items:center;gap:8px;margin:0 12px;padding:6px 10px;background:#fff6dc;border:1px solid #e6dcc0;border-radius:10px;font-size:12.5px;color:#6b5200}\
#adr-attach-preview button{border:0;background:none;color:#a33;font-weight:700;font-size:14px;margin-left:auto}';

  var HTML = '\
<div class="hd"><b>🩺 Aureon Doctor</b><a href="tel:112">🚨 112</a><button class="x" id="adr-x">✕</button></div>\
<div class="note">Ye AI jankari deta hai, doctor ka vikalp nahi. Diagnosis, dawai ki dose, IV fluid ya procedure ka faisla sirf doctor karega. Emergency me seedha 112 / 108.</div>\
<details id="adr-intake"><summary>Patient details (optional — sirf is session me, save nahi hote)</summary>\
<input id="adr-age" type="number" min="0" max="120" placeholder="Umar (saal)">\
<select id="adr-sex"><option value="">Sex (optional)</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></select>\
<label id="adr-preg-l" style="display:none;font-size:13px"><input id="adr-preg" type="checkbox" style="width:auto"> Pregnant</label>\
<input id="adr-all" placeholder="Allergies (agar koi)">\
<input id="adr-med" placeholder="Abhi chal rahi dawaiyan">\
</details>\
<div class="msgs" id="adr-msgs"></div>\
<div class="bar">\
<select id="adr-spec" title="Kis tarah ke doctor ke nazariye se samjhaye">\
<option value="general">🩺 General</option><option value="cardiologist">❤️ Cardiologist</option>\
<option value="neurologist">🧠 Neurologist</option><option value="dermatologist">🧴 Dermatologist</option>\
<option value="ophthalmologist">👁️ Ophthalmologist</option></select>\
<button id="adr-sum">📝 Doctor ke liye summary</button><button id="adr-new">🔄 Naya chat</button></div>\
<div id="adr-attach-preview" style="display:none"></div>\
<div class="in"><input id="adr-file" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" style="display:none">\
<button id="adr-attach" title="X-ray/skin photo/blood report attach karo">📎</button>\
<textarea id="adr-t" placeholder="Symptoms ya sawal likho… (ya sirf report/image attach karke bhejo)"></textarea><button id="adr-send">Bhejo</button></div>';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }
  function fmt(t) {
    return esc(t).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/^\s*[-*]\s+/gm, '• ').replace(/\n/g, '<br>');
  }
  function scroll() { els.msgs.scrollTop = els.msgs.scrollHeight; }

  function addMsg(role, text, extra) {
    var d = document.createElement('div');
    d.className = 'm ' + (role === 'user' ? 'u' : 'a') + (extra && extra.summary ? ' sum' : '');
    d.innerHTML = fmt(text);
    if (extra && extra.sources && extra.sources.length) {
      var s = document.createElement('div');
      s.className = 'src';
      s.innerHTML = '<b>Sources</b><br>' + extra.sources.map(function (x) {
        var t = '[' + x.n + '] ' + esc(x.title) + ' — ' + esc(x.issuer || '') + (x.pubDate ? ', ' + esc(x.pubDate) : '') +
          (x.version ? ', v' + esc(x.version) : '') + (x.page ? ', p.' + esc(x.page) : '') + (x.country ? ' (' + esc(x.country) + ')' : '');
        return /^https?:\/\//.test(x.url || '') ? '<a href="' + esc(x.url) + '" target="_blank" rel="noopener">' + t + '</a>' : t;
      }).join('<br>');
      d.appendChild(s);
    }
    if (extra && extra.summary) {
      var c = document.createElement('button');
      c.textContent = 'Copy';
      c.style.cssText = 'margin-top:8px;border:1px solid #b8860b;background:#fff;color:#b8860b;border-radius:8px;padding:5px 12px';
      c.onclick = function () {
        try { navigator.clipboard.writeText(text); c.textContent = 'Copied ✓'; } catch (e) { c.textContent = 'Copy nahi hua'; }
      };
      d.appendChild(c);
    }
    els.msgs.appendChild(d);
    scroll();
    return d;
  }

  function addEmergency(em, originalText) {
    var d = document.createElement('div');
    d.className = 'em';
    d.innerHTML = '<h4>🚨 ' + esc(em.title) + '</h4><div>' + fmt(em.message) + '</div>';
    var b = document.createElement('div');
    b.className = 'b';
    (em.numbers || []).forEach(function (n) {
      var a = document.createElement('a');
      a.href = 'tel:' + n.tel;
      a.textContent = '📞 ' + n.label;
      b.appendChild(a);
    });
    if (em.bypass && originalText) {
      var k = document.createElement('button');
      k.textContent = 'Main sirf jankari le raha hoon';
      k.onclick = function () { k.disabled = true; send(originalText, true, true); };
      b.appendChild(k);
    }
    d.appendChild(b);
    els.msgs.appendChild(d);
    scroll();
  }

  function readIntake() {
    var age = parseInt(els.age.value, 10);
    intake = {
      age: isNaN(age) ? undefined : age,
      sex: els.sex.value || undefined,
      pregnant: els.sex.value === 'female' && els.preg.checked ? true : undefined,
      allergies: els.all.value.trim() || undefined,
      medicines: els.med.value.trim() || undefined
    };
  }

  function setBusy(v) {
    busy = v;
    els.send.disabled = v;
    els.sum.disabled = v;
  }

  async function call(payload) {
    var ctrl = new AbortController();
    var t1 = setTimeout(function () { ctrl.abort(); }, 90000);
    try {
      var r = await fetch(BACKEND + '/api/doctor/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: ctrl.signal
      });
      var j = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(j.error || 'Server error');
      return j;
    } finally { clearTimeout(t1); }
  }

  var pendingAttachment = null; // { mimeType, dataBase64, name }

  function clearAttachment() {
    pendingAttachment = null;
    if (els.attachPreview) { els.attachPreview.style.display = 'none'; els.attachPreview.innerHTML = ''; }
    if (els.file) els.file.value = '';
  }

  function showAttachmentPreview(name) {
    if (!els.attachPreview) return;
    els.attachPreview.style.display = 'flex';
    els.attachPreview.innerHTML = '📎 ' + name;
    var x = document.createElement('button');
    x.textContent = '✕';
    x.onclick = clearAttachment;
    els.attachPreview.appendChild(x);
  }

  function onFilePicked(e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) { addMsg('a', 'Ye file bahut badi hai (6MB se kam rakho).'); clearAttachment(); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var result = String(reader.result || '');
      var base64 = result.split(',')[1] || '';
      pendingAttachment = { mimeType: file.type, dataBase64: base64, name: file.name };
      showAttachmentPreview(file.name);
    };
    reader.onerror = function () { addMsg('a', 'File read nahi ho payi.'); clearAttachment(); };
    reader.readAsDataURL(file);
  }

  async function send(text, educational, skipUserBubble) {
    text = String(text || '').trim();
    var attachment = pendingAttachment;
    if (!text && !attachment) return;
    if (busy) return;
    if (!skipUserBubble) addMsg('user', text || ('📎 ' + (attachment && attachment.name || 'attachment')));

    // Instant on-device red-flag check: no network wait in an emergency.
    var f = text && RF && RF.detect(text);
    if (f && !(f.bypass && educational)) {
      addEmergency({ title: f.title, message: f.message, numbers: f.numbers, bypass: f.bypass }, text);
      return;
    }

    readIntake();
    setBusy(true);
    var wait = addMsg('a', '…');
    var slow = setTimeout(function () { wait.innerHTML = 'Server jaag raha hai, 30–60 sec lag sakte hain…'; }, 8000);
    try {
      var payload = { message: text, history: history.slice(-8), intake: intake, educational: !!educational, specialist: els.spec ? els.spec.value : 'general' };
      if (attachment) payload.attachment = { mimeType: attachment.mimeType, dataBase64: attachment.dataBase64 };
      var j = await call(payload);
      wait.remove();
      if (j.emergency) { addEmergency(j.emergency, text); return; }
      addMsg('a', j.reply, { sources: j.sources });
      history.push({ role: 'user', text: text || ('[attached: ' + (attachment && attachment.name || 'file') + ']') }, { role: 'assistant', text: j.reply });
      clearAttachment();
    } catch (e) {
      wait.remove();
      addMsg('a', (e && e.name === 'AbortError' ? 'Server se jawab nahi aaya.' : (e.message || 'Network error')) + '\nEmergency ho to seedha 112 / 108 call karo.');
    } finally {
      clearTimeout(slow);
      setBusy(false);
    }
  }

  async function summary() {
    if (busy) return;
    if (!history.length) { addMsg('a', 'Summary ke liye pehle apne symptoms ya sawal batao.'); return; }
    readIntake();
    setBusy(true);
    var wait = addMsg('a', 'Summary bana raha hoon…');
    try {
      var j = await call({ mode: 'summary', history: history.slice(-8), intake: intake });
      wait.remove();
      addMsg('a', j.reply, { summary: true, sources: j.sources });
    } catch (e) {
      wait.remove();
      addMsg('a', e.message || 'Network error');
    } finally { setBusy(false); }
  }

  function reset() {
    history = [];
    els.msgs.innerHTML = '';
    clearAttachment();
    addMsg('a', 'Namaste! Main Aureon Doctor hoon. Apne symptoms ya medical sawal batao, ya blood report/X-ray/skin photo attach (📎) karo. Main jankari aur possibilities bata sakta hoon — diagnosis, dose ya treatment ka faisla doctor hi karega.');
  }

  function build() {
    var st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);

    // Floating FAB removed — this panel is now only opened via the chat's model picker
    // ("Medical" entry, see www/medical-hub.js calling AureonDoctor.open()).

    panel = document.createElement('div');
    panel.id = 'adr';
    panel.innerHTML = HTML;
    document.body.appendChild(panel);

    els = {
      msgs: panel.querySelector('#adr-msgs'), t: panel.querySelector('#adr-t'), send: panel.querySelector('#adr-send'),
      sum: panel.querySelector('#adr-sum'), age: panel.querySelector('#adr-age'), sex: panel.querySelector('#adr-sex'),
      preg: panel.querySelector('#adr-preg'), pregL: panel.querySelector('#adr-preg-l'), all: panel.querySelector('#adr-all'),
      med: panel.querySelector('#adr-med'), spec: panel.querySelector('#adr-spec'), file: panel.querySelector('#adr-file'),
      attach: panel.querySelector('#adr-attach'), attachPreview: panel.querySelector('#adr-attach-preview')
    };
    panel.querySelector('#adr-x').onclick = close;
    panel.querySelector('#adr-new').onclick = reset;
    els.sum.onclick = summary;
    els.send.onclick = function () { var v = els.t.value; els.t.value = ''; send(v); };
    els.sex.onchange = function () { els.pregL.style.display = els.sex.value === 'female' ? 'block' : 'none'; };
    els.attach.onclick = function () { els.file.click(); };
    els.file.onchange = onFilePicked;
    reset();
  }

  function open() { if (!panel) build(); panel.classList.add('on'); }
  function close() { if (panel) panel.classList.remove('on'); }

  window.AureonDoctor = { open: open, close: close };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
