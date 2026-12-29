'use strict';
/**
 * On-demand "describe what's in front of the camera" — triggered by the owner's own
 * voice command or app button, NEVER continuous/background. One photo in, one spoken
 * description out. No image is stored anywhere (not on disk, not in Firestore) — it is
 * held in memory only for the duration of the request, then discarded.
 *
 * server.js mein:
 *   const vision = require('./vision');
 *   app.use('/api/vision', vision.createRouter({ express, requireAuth }));
 */
const { describeImage } = require('./gemini');
const MAX_B64_CHARS = 4_000_000;   // ~3MB raw image after base64 overhead — plenty for a resized photo

function createRateLimiter({ windowMs = 60_000, max = 10 } = {}) {
  const hits = new Map();
  return (uid) => {
    const now = Date.now();
    const arr = (hits.get(uid) || []).filter(t => now - t < windowMs);
    arr.push(now); hits.set(uid, arr);
    return arr.length > max;
  };
}

function createRouter({ express, requireAuth, apiKey = process.env.GEMINI_API_KEY, fetchImpl, model, rateLimit } = {}) {
  const r = express.Router();
  const limited = rateLimit || createRateLimiter({ windowMs: 60_000, max: 10 }); // 10 describes/min/user — plenty for on-demand use, guards against a stuck loop
  r.use(express.json({ limit: '6mb' }), requireAuth);

  r.post('/describe', async (req, res) => {
    const { imageBase64, mimeType } = req.body || {};
    if (typeof imageBase64 !== 'string' || !imageBase64) return res.status(400).json({ error: 'imageBase64 (string) zaroori hai' });
    if (imageBase64.length > MAX_B64_CHARS) return res.status(413).json({ error: 'image bahut badi hai — phone-side par resize/compress karke bhejo' });
    if (mimeType && !['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) return res.status(400).json({ error: 'sirf jpeg/png/webp' });
    if (limited(req.uid)) return res.status(429).json({ error: 'thoda ruk ke phir try karo (rate limit)' });
    try {
      const text = await describeImage({ base64: imageBase64, mimeType: mimeType || 'image/jpeg', apiKey, fetchImpl, model });
      res.json({ ok: true, description: text });
    } catch (e) {
      res.status(502).json({ ok: false, error: e.message || 'description fail hui' });
    }
  });

  return r;
}
module.exports = { createRouter, createRateLimiter };
