// Owner-only YouTube / Instagram posting. /draft stores the video; nothing is posted until /publish (the Approve tap).
// Env: YT_CLIENT_ID, YT_CLIENT_SECRET, YT_REFRESH_TOKEN, IG_USER_ID, IG_ACCESS_TOKEN
const crypto = require('crypto');
const drafts = new Map();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(url, opts) {
  const r = await fetch(url, opts);
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error) throw new Error(`${r.status} ${d.error?.message || d.error_description || d.error || 'request fail'}`);
  return { d, r };
}
async function youtube(v) {
  const e = process.env;
  if (!e.YT_REFRESH_TOKEN) throw new Error('Render me YT_CLIENT_ID, YT_CLIENT_SECRET, YT_REFRESH_TOKEN set karo');
  const { d: tok } = await call('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ client_id: e.YT_CLIENT_ID, client_secret: e.YT_CLIENT_SECRET, refresh_token: e.YT_REFRESH_TOKEN, grant_type: 'refresh_token' }) });
  const { r } = await call('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST', headers: { Authorization: `Bearer ${tok.access_token}`, 'Content-Type': 'application/json', 'X-Upload-Content-Type': v.type },
    body: JSON.stringify({ snippet: { title: v.title || 'Aureon video', description: v.caption }, status: { privacyStatus: v.privacy, selfDeclaredMadeForKids: false, containsSyntheticMedia: true } }) });
  const { d } = await call(r.headers.get('location'), { method: 'PUT', headers: { 'Content-Type': v.type }, body: v.data });
  return `https://youtu.be/${d.id} (${d.status?.privacyStatus})`;
}
async function instagram(v, mediaType) {
  const { IG_USER_ID: id, IG_ACCESS_TOKEN: token } = process.env;
  if (!id || !token) throw new Error('Render me IG_USER_ID aur IG_ACCESS_TOKEN set karo');
  if (!v.type.includes('mp4')) throw new Error('Instagram ko MP4 chahiye, is phone ne webm banaya');
  const G = 'https://graph.facebook.com/v25.0';
  const q = new URLSearchParams({ media_type: mediaType, upload_type: 'resumable', caption: v.caption, access_token: token });
  const { d: box } = await call(`${G}/${id}/media?${q}`, { method: 'POST' });
  await call(box.uri, { method: 'POST', headers: { Authorization: `OAuth ${token}`, offset: '0', file_size: String(v.data.length) }, body: v.data });
  for (let i = 0; ; i++) {
    const { d } = await call(`${G}/${box.id}?fields=status_code&access_token=${token}`);
    if (d.status_code === 'FINISHED') break;
    if (d.status_code === 'ERROR' || i > 40) throw new Error('Instagram processing fail');
    await wait(5000);
  }
  const { d } = await call(`${G}/${id}/media_publish?${new URLSearchParams({ creation_id: box.id, access_token: token })}`, { method: 'POST' });
  return `Instagram pe post hua (id ${d.id})`;
}
module.exports = ({ express, verifyAuth, isOwnerUid }) => {
  const router = express.Router();
  router.use(verifyAuth, async (req, res, next) => (await isOwnerUid(req.verifiedUid)) ? next() : res.status(403).json({ error: 'Sirf owner' }));
  router.post('/draft', express.raw({ type: 'video/*', limit: '100mb' }), (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Video nahi mila' });
    const id = crypto.randomUUID();
    drafts.clear(); // one draft at a time keeps Render memory small
    drafts.set(id, { data: req.body, type: req.headers['content-type'].split(';')[0] });
    setTimeout(() => drafts.delete(id), 30 * 60000).unref();
    res.json({ id });
  });
  router.post('/publish', express.json(), async (req, res) => {
    const b = req.body || {}, draft = drafts.get(b.id);
    if (!draft || b.approved !== true) return res.status(400).json({ error: 'Draft expire ho gaya ya Approve nahi hua' });
    drafts.delete(b.id); // never post the same draft twice
    const v = { ...draft, title: String(b.title || '').slice(0, 100), caption: String(b.caption || '').slice(0, 2000), privacy: ['private', 'unlisted', 'public'].includes(b.privacy) ? b.privacy : 'private' };
    try {
      const result = b.target === 'youtube' ? await youtube(v) : await instagram(v, b.target === 'story' ? 'STORIES' : 'REELS');
      res.json({ result });
    } catch (e) { res.status(502).json({ error: String(e.message).slice(0, 250) }); }
  });
  return router;
};
