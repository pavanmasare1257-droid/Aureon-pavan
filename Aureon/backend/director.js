// POST /api/director {story} -> {scenes:[{visual, caption, seconds}]}
const llm = require('./llm-text');
const { geminiKeys } = require('./keys');

async function gemini(models, body) {
  let last = 'GEMINI_API_KEY set nahi hai';
  for (const model of models) for (const key of geminiKeys()) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) });
      const d = await r.json();
      const part = r.ok && d.candidates?.[0]?.content?.parts?.[0];
      if (part) return part;
      last = `${model} ${r.status} ${String(d.error?.message || '').slice(0, 120)}`;
      if (r.status === 404) break;
    } catch (e) { last = e.message; }
  }
  throw new Error(last);
}
function toWav(b) { // raw 24kHz 16-bit mono PCM -> WAV
  if (b.slice(0, 4).toString() === 'RIFF') return b;
  const h = Buffer.alloc(44);
  h.write('RIFF'); h.writeUInt32LE(36 + b.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(24000, 24); h.writeUInt32LE(48000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(b.length, 40);
  return Buffer.concat([h, b]);
}
module.exports = ({ express, verifyAuth }) => {
  const router = express.Router();
  router.post('/', verifyAuth, express.json({ limit: '100kb' }), async (req, res) => {
    const story = String((req.body || {}).story || '').slice(0, 2000).trim();
    if (!story) return res.status(400).json({ error: 'Story likho' });
    try {
      const out = await llm.text(`You are a film director. Split this idea into 3 to 6 scenes. Reply with only JSON: {"scenes":[{"visual":"detailed English video prompt with camera move and lighting; repeat the character description in every scene","caption":"short line in the user's language","seconds":4}]}\n\nIdea: ${story}`, { maxTokens: 2000 });
      const raw = String(out && out.text !== undefined ? out.text : out);
      const data = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
      if (!Array.isArray(data.scenes) || !data.scenes.length) throw new Error('Scenes nahi bane, dobara try karo');
      res.json({ scenes: data.scenes.slice(0, 6) });
    } catch (e) { res.status(502).json({ error: String(e.message || e).slice(0, 200) }); }
  });
  router.post('/voice', verifyAuth, express.json({ limit: '100kb' }), async (req, res) => {
    try {
      const text = String(req.body?.text || '').slice(0, 600).trim();
      if (!text) return res.status(400).json({ error: 'Caption likho' });
      const part = await gemini((process.env.TTS_MODELS || 'gemini-3.8-flash-lite-tts,gemini-3.8-flash-tts').split(','), {
        contents: [{ role: 'user', parts: [{ text }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } } } });
      res.json({ audio: toWav(Buffer.from(part.inlineData.data, 'base64')).toString('base64') });
    } catch (e) { res.status(502).json({ error: String(e.message).slice(0, 200) }); }
  });
  router.post('/subtitles', verifyAuth, express.json({ limit: '20mb' }), async (req, res) => {
    try {
      const { data, mime } = req.body || {};
      if (!data || !/^(video|audio)\//.test(mime || '')) return res.status(400).json({ error: 'Video clip chahiye' });
      const part = await gemini(['gemini-flash-latest'], { contents: [{ parts: [{ inlineData: { mimeType: mime, data } },
        { text: 'Transcribe the speech in its own language. Reply with only JSON: [{"start":seconds,"end":seconds,"text":"max 8 words"}]. Reply [] if there is no speech.' }] }] });
      const t = String(part.text || '');
      res.json({ subs: JSON.parse(t.slice(t.indexOf('['), t.lastIndexOf(']') + 1)) });
    } catch (e) { res.status(502).json({ error: String(e.message).slice(0, 200) }); }
  });
  return router;
};
