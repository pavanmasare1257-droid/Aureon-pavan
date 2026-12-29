// backend/video-gen.js — AI video (Gemini Omni, Interactions API) + AI Director.
//   POST /api/generate-video            {prompt, aspectRatio?, image?: {data(base64), mimeType}}  -> {jobId}
//   POST /api/generate-video/director   {story, scenes? (2-4), aspectRatio?, image?}              -> {jobId}
//   GET  /api/generate-video/:id        -> {status, progress, plan?, error?}
//   GET  /api/generate-video/:id/file   -> video/mp4
// Env (optional): OMNI_MODELS = comma list. Video ke liye billing wali Gemini key chahiye.
// Sirf Google ka hosted model: uske safety filters yahan se band nahi kiye ja sakte.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { geminiKeys } = require('./keys');

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
const models = () => String(process.env.OMNI_MODELS || 'gemini-omni-1.2-flash,gemini-omni-1.1-flash').split(',').map((s) => s.trim()).filter(Boolean);
const short = (s) => String(s || '').replace(/\s+/g, ' ').slice(0, 200);

function parseImage(img) {
  if (!img) return null;
  const mime = String(img.mimeType || '');
  const data = String(img.data || '').replace(/^data:[^,]+,/, '');
  if (!/^image\/(jpeg|png|webp)$/.test(mime) || !data || data.length > 7_000_000) throw new Error('image JPG/PNG/WEBP aur 5MB se chhoti honi chahiye');
  return { type: 'image', data, mime_type: mime };
}

// ek scene: saare models aur keys try karo, mp4 Buffer lautao
let turn = 0; // load sab keys par bante
async function makeClip(prompt, aspectRatio, image) {
  const all = geminiKeys();
  const at = all.length ? turn++ % all.length : 0;
  const keys = [...all.slice(at), ...all.slice(0, at)];
  if (!keys.length) throw new Error('GEMINI_API_KEY set nahi hai');
  const input = image ? [{ type: 'text', text: prompt }, image] : prompt;
  let lastErr = null;
  for (const model of models()) {
    for (const key of keys) {
      const r = await fetch(`${BASE}/interactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ model, input, response_format: { type: 'video', aspect_ratio: aspectRatio } }),
        signal: AbortSignal.timeout(8 * 60 * 1000),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        lastErr = new Error(`${model}: ${r.status} ${short(d.error && d.error.message)}`);
        if (r.status === 400) throw lastErr; // request hi galat/blocked, dusri key se nahi badlega
        continue; // 404/429/403: agli key, sab fail hon to agla model
      }
      const video = (d.steps || []).filter((s) => s.type === 'model_output')
        .flatMap((s) => s.content || []).find((c) => c.type === 'video');
      if (video && video.data) return Buffer.from(video.data, 'base64');
      if (video && video.uri) {
        const v = await fetch(video.uri, { headers: { 'x-goog-api-key': key } });
        if (v.ok) return Buffer.from(await v.arrayBuffer());
      }
      throw new Error('Video nahi mila (safety filter ho sakta hai). Prompt badal kar dekho.');
    }
  }
  throw lastErr || new Error('Video start nahi hua');
}

// ---- AI Director: kahani -> scenes ----
async function planScenes(story, count, llm) {
  const raw = await llm.text(
    `Tum film director ho. Kahani: ${JSON.stringify(story)}\n${count} scenes banao. Sirf JSON do, English me:\n` +
    '{"characters":"fixed look of every character: age, face, hair, clothes","style":"one visual style","scenes":[{"action":"","emotion":"facial expression and body language","camera":"","dialogue":"short line or empty","sound":""}]}',
    { maxTokens: 1500 });
  const m = String(raw || '').match(/\{[\s\S]*\}/);
  const p = m && JSON.parse(m[0]);
  if (!p || !Array.isArray(p.scenes) || !p.scenes.length) throw new Error('Scene plan nahi ban paya, dobara try karo');
  return { characters: String(p.characters || ''), style: String(p.style || ''), scenes: p.scenes.slice(0, count) };
}
const scenePrompt = (plan, s) => [
  `Style: ${plan.style}`, `Characters (keep identical in every shot): ${plan.characters}`,
  `Action: ${s.action}`, `Emotion: ${s.emotion}`, `Camera: ${s.camera}`,
  s.dialogue ? `Spoken dialogue with lip sync: "${s.dialogue}"` : 'No dialogue.', `Sound: ${s.sound}`,
].join('\n');

function joinClips(files, out) {
  const ffmpeg = require('@ffmpeg-installer/ffmpeg').path;
  const list = out + '.txt';
  fs.writeFileSync(list, files.map((f) => `file '${f}'`).join('\n'));
  return new Promise((ok, fail) => execFile(ffmpeg, ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', out],
    { timeout: 5 * 60 * 1000 }, (e) => { fs.rmSync(list, { force: true }); e ? fail(new Error('Scenes jud nahi paye')) : ok(); }));
}

module.exports = function createVideoRouter({ express, verifyAuth, llm = require('./llm-text'), clip = makeClip, join = joinClips }) {
  const router = express.Router();
  const jobs = new Map();

  async function run(job, work) {
    const file = path.join(os.tmpdir(), `aureon-video-${job.id}.mp4`);
    try {
      await work(file);
      job.file = file; job.status = 'done';
      try { if (global.__brain) global.__brain.recordFor(job.uid, 6, 'AI video bana', { kind: 'video' }); } catch (e) { /* optional */ }
    } catch (e) { job.status = 'error'; job.error = short(e.message); }
    setTimeout(() => { fs.rmSync(file, { force: true }); jobs.delete(job.id); }, 30 * 60 * 1000).unref();
  }
  function newJob(req, res) {
    if ([...jobs.values()].filter((j) => j.uid === req.verifiedUid && j.status === 'running').length >= 2) {
      res.status(429).json({ error: 'Pehle wale 2 video abhi ban rahe hain, thoda ruko.' }); return null;
    }
    const job = { id: crypto.randomBytes(8).toString('hex'), uid: req.verifiedUid, status: 'running', progress: '' };
    jobs.set(job.id, job);
    return job;
  }
  const body = express.json({ limit: '8mb' });
  const ratio = (b) => (b.aspectRatio === '9:16' ? '9:16' : '16:9');

  const start = (needs, make) => async (req, res) => {
    const b = req.body || {};
    const text = String(b[needs] || '').trim().slice(0, 4000);
    if (!text) return res.status(400).json({ error: needs + ' is required' });
    let image;
    try { image = parseImage(b.image); } catch (e) { return res.status(400).json({ error: e.message }); }
    const job = newJob(req, res);
    if (!job) return;
    res.json({ jobId: job.id });
    run(job, (file) => make(job, file, text, ratio(b), image, b));
  };

  router.post('/', verifyAuth, body, start('prompt', async (job, file, prompt, ar, image) => {
    fs.writeFileSync(file, await clip(prompt, ar, image));
  }));

  router.post('/director', verifyAuth, body, start('story', async (job, file, story, ar, image, b) => {
    const count = Math.max(2, Math.min(Number(b.scenes) || 3, 4)); // har scene paise ka hai, isliye cap
    job.progress = 'Kahani ke scenes plan ho rahe hain';
    const plan = await planScenes(story, count, llm);
    job.plan = plan;
    const parts = [];
    try {
      for (let i = 0; i < plan.scenes.length; i++) {
        job.progress = `Scene ${i + 1}/${plan.scenes.length}`;
        const part = `${file}.${i}.mp4`;
        fs.writeFileSync(part, await clip(scenePrompt(plan, plan.scenes[i]), ar, image));
        parts.push(part);
      }
      job.progress = 'Scenes jud rahe hain';
      await join(parts, file);
    } finally { parts.forEach((p) => fs.rmSync(p, { force: true })); }
  }));

  const mine = (req) => { const j = jobs.get(req.params.id); return j && j.uid === req.verifiedUid ? j : null; };
  router.get('/:id', verifyAuth, (req, res) => {
    const j = mine(req);
    if (!j) return res.status(404).json({ error: 'job nahi mila' });
    res.json({ status: j.status, progress: j.progress, plan: j.plan || null, error: j.error || null });
  });
  router.get('/:id/file', verifyAuth, (req, res) => {
    const j = mine(req);
    if (!j || j.status !== 'done' || !j.file) return res.status(404).json({ error: 'video ready nahi hai' });
    res.setHeader('Content-Type', 'video/mp4');
    fs.createReadStream(j.file).pipe(res);
  });
  return router;
};
