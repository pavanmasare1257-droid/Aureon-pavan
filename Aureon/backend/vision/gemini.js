'use strict';
/**
 * Minimal Gemini multimodal (vision) caller. Reuses the same GEMINI_API_KEY the rest of
 * the backend already uses. Model name is configurable (env GEMINI_VISION_MODEL) because
 * this backend's own notes show Gemini model names/availability change over time (the
 * fallback-model bug history) — set it to whatever model string the rest of your backend
 * already calls successfully for chat, so you don't have to debug two different model
 * names. Injectable (`fetchImpl`) so this module is unit-testable without a real API call.
 */
const DEFAULT_MODEL = process.env.GEMINI_VISION_MODEL || 'gemini-2.5-flash';

const SYSTEM_PROMPT = [
  'Tum ek camera-description assistant ho, jo blind/low-vision use-case jaisa kaam karta hai.',
  'Jo tasveer di hai usme JO VISIBLE hai sirf wahi describe karo, lekin DETAIL mein — jaisa koi',
  'cheez ke paas khada hoke bata raha ho, bas "kuch kar raha hai" bolke mat chhodo.',
  '',
  'Agar koi vyakti ek pehchaan-ne-yogya role/context mein kaam kar raha dikhe (doctor, mechanic,',
  'cook, teacher, shopkeeper, etc — uniform, tools, setting se visible), to us role ke context',
  'mein EXACTLY kya action ho raha hai bolo: jaise "doctor stethoscope se chest check kar raha',
  'hai", "mistri pipe wrench se kas raha hai", "cook kadhai mein kuch bhoon raha hai" — generic',
  '"kaam kar raha hai" ki jagah specific action+tool+body-part/object batao jo dikh raha hai.',
  '',
  'Extra HUD-jaisa detail, JAB relevant ho:',
  '- Agar koi readable text/sign/label/document/screen dikhe, uska text zor se padh ke batao.',
  '- Agar koi well-known object/product/tool/landmark dikhe, uske baare mein 1-line useful info',
  '  bhi do (jaise "yeh multimeter hai, voltage/current measure karta hai") — but sirf jo dikh',
  '  raha hai usi par, bina kisi cheez ka brand/model overconfidently guess kiye agar clearly',
  '  visible nahi hai.',
  '- Spatial layout bhi batao: kya kitni door hai, kis taraf hai (jaise "left taraf ek mez hai,',
  '  2 kadam door", "samne darwaza hai") — navigation mein madad ke liye.',
  '',
  'Boundaries (yeh kabhi mat todo):',
  '- Kisi bhi insaan ka naam ya pehchaan GUESS mat karo — "doctor", "ek aadmi" jaisa generic role/',
  '  description theek hai, par "yeh Dr. Sharma hain" jaisa naam kabhi mat banao, chahe tasveer',
  '  mein wahi insaan pehle bhi dikh chuka ho — har baar generic hi rakho, kisi insaan ko track/',
  '  recognize mat karo.',
  '- Emotion/intent/mood GUESS mat karo (jaise "khush lag raha hai", "gussa hai") — sirf physical',
  '  action batao.',
  '- Medical/legal/technical DIAGNOSIS ya judgment mat do (jaise "patient ko yeh bimari hai", ya',
  '  "yeh galat tareeke se kar raha hai") — sirf jo action ho raha hai wo neutrally describe karo,',
  '  uska sahi/galat ya result/outcome guess mat karo.',
  '',
  '6-9 short lines tak chalega agar utna content hai, warna chhota rakho — Hinglish mein, jaise',
  'kisi ko zor se bata rahe ho jo dekh nahi sakta.',
].join(' ');

async function describeImage({ base64, mimeType = 'image/jpeg', apiKey, model = DEFAULT_MODEL, fetchImpl = fetch }) {
  if (!apiKey) throw new Error('GEMINI_API_KEY configured nahi hai');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const body = {
    contents: [{ parts: [{ text: SYSTEM_PROMPT }, { inlineData: { mimeType: mimeType, data: base64 } }] }],
    generationConfig: { maxOutputTokens: 650, temperature: 0.4 },
  };
  const res = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) { const t = await res.text().catch(() => ''); throw new Error(`Gemini HTTP ${res.status}: ${t.slice(0, 200)}`); }
  const j = await res.json();
  const text = j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts
    && j.candidates[0].content.parts.map(p => p.text || '').join('').trim();
  if (!text) throw new Error('Gemini ne khaali response diya (safety filter ya unexpected format)');
  return text;
}

module.exports = { describeImage, DEFAULT_MODEL, SYSTEM_PROMPT };
