// backend/phone-locator.js — "Mera phone kahan hai": the OWNER's OWN phones report where they are; Aureon Sentinel shows them.
//
//   POST /register (login, owner)   {name}              -> {id, key}   key is shown ONCE, goes into the phone
//   POST /report   (x-device-key)   {lat,lng,acc,src,bat} -> {ok, live, nextSec}   the phone sends its position (GPS, else cell/Wi-Fi network location)
//   GET  /mine     (login, owner)                       -> {devices[]}
//   POST /remove   (login, owner)   {id}                -> {ok}
//   Sentinel (owner session): GET /api/sentinel/phones  -> list()   and it calls touchLive() so the phone reports more often while you look.
//
// Lost / stolen phone (v60): from Sentinel (opened on ANY other phone or computer, owner login) you can switch "Lost mode" on for a registered phone
// (it then reports every 15 s for up to 48 h even when nobody is looking) and make it ring loudly (alarm sound, even on silent) to find it.
//
// Boundary (on purpose): ONLY phones that the owner registered himself, on that phone, with that phone's location permission, and only
// while its "location sharing" switch is ON (a visible notification stays on the phone). There is no way to track anyone else's phone.
const crypto = require('crypto');
const path = require('path');

const LOST_MS = 48 * 3600 * 1000, RING_MS = 90 * 1000, MAX_DEVICES = 5, TRAIL_MAX = 60, LIVE_MS = 5 * 60 * 1000, MIN_GAP_MS = 4000, SAVE_GAP_MS = 20000;
const SRC = { gps: 'gps', network: 'network', fused: 'fused', passive: 'passive' };
const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n);
const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

let devices = new Map();   // id -> {id, uid, name, hash, createdAt, last, trail[], liveUntil, lastReportAt}
let persistOn = false, store = null, FILE = '', lastSave = 0, saving = false;

function hydrate(file) {
  persistOn = true; FILE = file; store = require('./persist');
  return (async () => {
    await store.whenFirestore(20000);
    const r = await store.load('phone_locs', FILE);
    if (Array.isArray(r.value)) for (const d of r.value) if (d && d.id && d.hash) devices.set(d.id, d);
  })().catch((e) => console.error('[phone-locator] hydrate failed:', e.message));
}
function save(force) {
  if (!persistOn || saving) return;
  const t = Date.now(); if (!force && t - lastSave < SAVE_GAP_MS) return;
  lastSave = t; saving = true;
  Promise.resolve(store.save('phone_locs', [...devices.values()], FILE)).catch(() => {}).then(() => { saving = false; });
}

const metersBetween = (a, b) => {
  const R = 6371000, rad = (x) => x * Math.PI / 180, dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

/** What Sentinel / the app may see: never the key hash. */
function pub(d, now) {
  const t = now || Date.now();
  return { id: d.id, name: d.name, createdAt: d.createdAt, last: d.last || null, ageSec: d.last ? Math.max(0, Math.round((t - d.last.at) / 1000)) : null, live: (d.liveUntil || 0) > t, lost: (d.lostUntil || 0) > t, ringing: (d.ringUntil || 0) > t, trail: (d.trail || []).slice(-30) };
}
function list(uid) { return [...devices.values()].filter((d) => !uid || d.uid === uid).map((d) => pub(d)); }
/** Sentinel is open: ask the phones to report more often for the next few minutes. */
function touchLive() { const t = Date.now() + LIVE_MS; for (const d of devices.values()) d.liveUntil = Math.max(d.liveUntil || 0, t); }
/** Lost mode on/off for one registered phone (owner session in Sentinel). Returns false if there is no such phone. */
function setLost(id, on, now) {
  const d = devices.get(String(id || '')); if (!d) return false;
  const t = now || Date.now();
  d.lostUntil = on ? t + LOST_MS : 0; d.liveUntil = on ? t + LOST_MS : t; save(true); return true;
}
/** Ask one registered phone to ring loudly: delivered once, in the answer to its next report. */
function ring(id, now) {
  const d = devices.get(String(id || '')); if (!d) return false;
  d.ringUntil = (now || Date.now()) + RING_MS; return true;
}

/** Best-effort client IP from the request — informational only (ISP/approx city level via
 *  whatever lookup you add client-side if any; this itself just records the address seen by
 *  the server, which on Render is the real client IP since trust proxy is set to 1 hop). */
function ipFromReq(req) {
  if (!req) return null;
  const xf = String(req.headers && req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xf || (req.ip || (req.connection && req.connection.remoteAddress) || null) || null;
}

function applyReport(d, b, now, ip) {
  const lat = Number(b.lat), lng = Number(b.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return 'bad position';
  const acc = Math.max(0, Math.min(100000, Math.round(Number(b.acc) || 0)));
  const bat = Number.isFinite(Number(b.bat)) ? Math.max(0, Math.min(100, Math.round(Number(b.bat)))) : -1;
  let at = now; const fixAt = Number(b.fixAt);
  if (Number.isFinite(fixAt) && fixAt <= now + 60000 && fixAt >= now - 24 * 3600 * 1000) at = fixAt;   // the time the phone got the fix (device clock, sanity-checked)
  d.last = { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, acc, src: SRC[String(b.src)] || 'unknown', bat, at, receivedAt: now, ip: ip || null };
  const tl = d.trail || (d.trail = []), p = tl[tl.length - 1];
  // use the server's own clock (`now`) for the staleness gap, not `at`/`p.at` (the phone's
  // device clock, which can drift) — keeps trail spacing correct even if a phone's clock is off
  if (!p || metersBetween(p, d.last) > 20 || now - (p.receivedAt || p.at) > 5 * 60000) { tl.push({ lat: d.last.lat, lng: d.last.lng, at, receivedAt: now }); if (tl.length > TRAIL_MAX) tl.shift(); }
  return '';
}

function createRouter({ express, verifyAuth, isOwnerUid, persistFile, now }) {
  const clock = now || Date.now;
  if (persistFile) hydrate(persistFile);
  const router = express.Router();
  const json = express.json({ limit: '4kb' });
  const E_ = (res, status, msg) => res.status(status).json({ ok: false, error: msg });
  const owner = async (req, res) => { if (!(await isOwnerUid(req.verifiedUid))) { E_(res, 403, 'Ye sirf owner ke liye hai.'); return false; } return true; };

  router.post('/register', verifyAuth, json, async (req, res) => {
    try {
      if (!(await owner(req, res))) return;
      const mine = [...devices.values()].filter((d) => d.uid === req.verifiedUid);
      if (mine.length >= MAX_DEVICES) return E_(res, 429, 'Max ' + MAX_DEVICES + ' phones. Pehle koi hatao.');
      const name = clean(req.body && req.body.name, 40) || 'My phone';
      const id = crypto.randomBytes(5).toString('hex'), secret = crypto.randomBytes(24).toString('hex');
      devices.set(id, { id, uid: req.verifiedUid, name, hash: sha(secret), createdAt: clock(), last: null, trail: [], liveUntil: 0, lastReportAt: 0 });
      save(true);
      res.json({ ok: true, id, key: 'pdk_' + id + '.' + secret });
    } catch (e) { E_(res, 500, clean(e && e.message, 120)); }
  });

  router.post('/report', json, (req, res) => {
    try {
      const m = /^pdk_([a-f0-9]{10})\.([a-f0-9]{48})$/.exec(String(req.headers['x-device-key'] || ''));
      const d = m && devices.get(m[1]);
      const a = d && Buffer.from(sha(m[2])), b = d && Buffer.from(d.hash);
      if (!d || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return E_(res, 401, 'bad key');
      const t = clock();
      const fast = d.liveUntil > t || (d.lostUntil || 0) > t;
      if (t - (d.lastReportAt || 0) < MIN_GAP_MS) return res.json({ ok: true, live: fast, nextSec: fast ? 15 : 60, skipped: true });
      const bad = applyReport(d, req.body || {}, t, ipFromReq(req));
      if (bad) return E_(res, 400, bad);
      d.lastReportAt = t; save(false);
      const doRing = (d.ringUntil || 0) > t; if (doRing) d.ringUntil = 0;   // one-shot: the phone rings once per tap
      res.json({ ok: true, live: fast, nextSec: fast ? 15 : 60, lost: (d.lostUntil || 0) > t, ring: doRing });
    } catch (e) { E_(res, 500, clean(e && e.message, 120)); }
  });

  router.get('/mine', verifyAuth, async (req, res) => {
    try { if (!(await owner(req, res))) return; res.json({ ok: true, devices: list(req.verifiedUid) }); } catch (e) { E_(res, 500, clean(e && e.message, 120)); }
  });

  // Lost mode: reports every 15s for 48h, cannot be stopped from the lost phone itself — only from another
  // logged-in session. This is how "phone kho gaya" recovery works once a phone is already registered.
  router.post('/lost', verifyAuth, json, async (req, res) => {
    try {
      if (!(await owner(req, res))) return;
      const d = devices.get(clean(req.body && req.body.id, 20));
      if (!d || d.uid !== req.verifiedUid) return E_(res, 404, 'Phone nahi mila.');
      const on = req.body && req.body.on !== false;
      setLost(d.id, on, clock());
      res.json({ ok: true, lost: on });
    } catch (e) { E_(res, 500, clean(e && e.message, 120)); }
  });

  // Ring loudly (even on silent) — delivered once, on the phone's next location report.
  router.post('/ring', verifyAuth, json, async (req, res) => {
    try {
      if (!(await owner(req, res))) return;
      const d = devices.get(clean(req.body && req.body.id, 20));
      if (!d || d.uid !== req.verifiedUid) return E_(res, 404, 'Phone nahi mila.');
      ring(d.id, clock());
      res.json({ ok: true });
    } catch (e) { E_(res, 500, clean(e && e.message, 120)); }
  });

  router.post('/remove', verifyAuth, json, async (req, res) => {
    try {
      if (!(await owner(req, res))) return;
      const d = devices.get(clean(req.body && req.body.id, 20));
      if (!d || d.uid !== req.verifiedUid) return E_(res, 404, 'Phone nahi mila.');
      devices.delete(d.id); save(true); res.json({ ok: true });
    } catch (e) { E_(res, 500, clean(e && e.message, 120)); }
  });
  return router;
}

module.exports = { createRouter, list, touchLive, setLost, ring, hydrate, _t: { applyReport, metersBetween, reset: () => { devices = new Map(); } } };
