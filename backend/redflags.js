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
