// AI Director: story -> scenes -> your photos/videos or Veo clips -> edited video, rendered on the phone.
(function () {
  const el = (tag, props, parent) => { const n = Object.assign(document.createElement(tag), props); if (parent) parent.appendChild(n); return n; };
  const base = () => state.backendUrl.replace(/\/$/, '');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const ac = new AudioContext();
  const MIME = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
  let scenes = [], music = null, box, list, note, out, busy = false;

  async function api(path, body) {
    const r = await fetch(base() + path, { method: body ? 'POST' : 'GET', headers: await authHeaders(), body: body && JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `Server ${r.status}`);
    return d;
  }
  function setMedia(s, blob, label) {
    const video = blob.type.startsWith('video');
    const m = el(video ? 'video' : 'img', { src: URL.createObjectURL(blob) });
    if (video) Object.assign(m, { playsInline: true, preload: 'auto' });
    s.media = m; s.blob = blob; s.subs = null; label.textContent = 'Media ready';
  }
  async function veo(s, label) {
    label.textContent = 'AI clip ban raha hai (1-3 min)…';
    try {
      const { jobId } = await api('/api/generate-video', { prompt: s.visual, aspectRatio: '9:16' });
      for (let i = 0; i < 90; i++) {
        await wait(6000);
        const st = await api(`/api/generate-video/${jobId}`);
        if (st.status === 'error') throw new Error(st.error);
        if (st.status === 'done') {
          const f = await fetch(`${base()}/api/generate-video/${jobId}/file`, { headers: await authHeaders() });
          if (!f.ok) throw new Error('download fail');
          return setMedia(s, await f.blob(), label);
        }
      }
      throw new Error('timeout');
    } catch (e) { label.textContent = 'AI clip fail: ' + e.message; }
  }
  const b64 = (blob) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(blob); });
  function tools(s, c, label) {
    const num = (ph, key) => el('input', { type: 'number', min: 0, step: 0.5, placeholder: ph, style: 'width:30%', oninput: (e) => { s[key] = Number(e.target.value); } }, c);
    num('Trim start', 'start'); num('Trim end', 'end'); num('Photo sec', 'seconds');
    const pick = (opts, set) => { const q = el('select', { onchange: (e) => set(e.target.value) }, c); opts.forEach(([t, v]) => el('option', { textContent: t, value: v }, q)); };
    pick([['Speed 1x', 1], ['0.5x', 0.5], ['1.5x', 1.5], ['2x', 2]], (v) => { s.speed = Number(v); });
    pick([['No filter', 'none'], ['B&W', 'grayscale(1)'], ['Warm', 'sepia(.35) saturate(1.3)'], ['Bright', 'brightness(1.2) contrast(1.1)'], ['Cool', 'hue-rotate(15deg) saturate(.9)']], (v) => { s.filter = v; });
    pick([['Clip awaaz on', 1], ['Clip awaaz off', 0]], (v) => { s.mute = v === '0'; });
    const act = (text, fn) => el('button', { textContent: text, onclick: async () => { try { await fn(); } catch (e) { label.textContent = e.message; } } }, c);
    act('Voiceover', async () => {
      label.textContent = 'Voice ban rahi hai…';
      const { audio } = await api('/api/director/voice', { text: s.caption });
      s.voice = await ac.decodeAudioData(Uint8Array.from(atob(audio), (x) => x.charCodeAt(0)).buffer);
      label.textContent = 'Voiceover ready';
    });
    act('Auto subtitles', async () => {
      if (!s.blob || !s.blob.type.startsWith('video') || s.blob.size > 14e6) throw new Error('14 MB se chhota video chuno');
      label.textContent = 'Subtitles ban rahe hain…';
      s.subs = (await api('/api/director/subtitles', { data: await b64(s.blob), mime: s.blob.type })).subs;
      label.textContent = s.subs.length + ' subtitle lines';
    });
    const move = (step) => {
      const i = scenes.indexOf(s), j = i + step;
      if (j < 0 || j >= scenes.length) return;
      [scenes[i], scenes[j]] = [scenes[j], scenes[i]];
      list.insertBefore(step < 0 ? c : c.nextSibling, step < 0 ? c.previousSibling : c);
    };
    act('↑', () => move(-1)); act('↓', () => move(1));
    act('Hatao', () => { scenes.splice(scenes.indexOf(s), 1); c.remove(); });
  }
  function addScene(s) {
    scenes.push(s);
    const c = el('div', { style: 'border:1px solid #334;border-radius:10px;padding:10px;margin:8px 0' }, list);
    el('input', { value: s.caption || '', placeholder: 'Caption', style: 'width:100%', oninput: (e) => { s.caption = e.target.value; } }, c);
    const label = el('p', { textContent: s.visual || 'Apni photo ya video chuno' }, c);
    el('input', { type: 'file', accept: 'image/*,video/*', onchange: (e) => e.target.files[0] && setMedia(s, e.target.files[0], label) }, c);
    if (s.visual) el('button', { textContent: 'AI clip banao', onclick: () => veo(s, label) }, c);
    tools(s, c, label);
  }
  function draw(g, s, t, len) {
    const m = s.media, w = m ? m.videoWidth || m.naturalWidth : 0, h = m ? m.videoHeight || m.naturalHeight : 0;
    g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, 720, 1280);
    g.globalAlpha = Math.min(1, t / 0.5, (len - t) / 0.5 + 0.05); // fade in and out
    if (w) { const k = Math.max(720 / w, 1280 / h) * (1 + 0.08 * t / len); g.filter = s.filter || 'none'; g.drawImage(m, 360 - w * k / 2, 640 - h * k / 2, w * k, h * k); g.filter = 'none'; }
    g.font = 'bold 40px sans-serif'; g.textAlign = 'center'; g.lineWidth = 7; g.strokeStyle = '#000'; g.fillStyle = '#fff';
    const lines = [''];
    for (const word of String(s.subs && s.subs.length ? (s.subs.find((x) => m.currentTime >= x.start && m.currentTime <= x.end) || {}).text || '' : s.caption || '').split(' ')) {
      const next = (lines[lines.length - 1] + ' ' + word).trim();
      if (g.measureText(next).width > 660 && lines[lines.length - 1]) lines.push(word); else lines[lines.length - 1] = next;
    }
    lines.forEach((l, i) => { g.strokeText(l, 360, 1080 + i * 50); g.fillText(l, 360, 1080 + i * 50); });
  }
  async function render() {
    if (busy || !scenes.length) return;
    busy = true; note.textContent = 'Render ho raha hai, screen on rakho…';
    let player, musicNode;
    try {
      const canvas = el('canvas', { width: 720, height: 1280 });
      const g = canvas.getContext('2d'), stream = canvas.captureStream(30);
      await ac.resume();
      const dest = ac.createMediaStreamDestination();
      stream.addTrack(dest.stream.getAudioTracks()[0]);
      if (music) {
        player = el('audio', { src: URL.createObjectURL(music), loop: true });
        musicNode = ac.createGain(); musicNode.gain.value = 0.25;
        ac.createMediaElementSource(player).connect(musicNode).connect(dest);
        await player.play();
      }
      const rec = new MediaRecorder(stream, { mimeType: MIME }), parts = [];
      rec.ondataavailable = (e) => parts.push(e.data);
      const stopped = new Promise((r) => { rec.onstop = r; });
      rec.start();
      for (const s of scenes) {
        const m = s.media, video = m && m.play, speed = s.speed || 1;
        let len = Number(s.seconds) || 4, voice;
        if (video) {
          const from = s.start || 0, to = s.end > from ? Math.min(s.end, m.duration || s.end) : m.duration;
          if (Number.isFinite(to)) len = (to - from) / speed;
          if (!m.node) { m.node = ac.createMediaElementSource(m); m.gain = ac.createGain(); m.node.connect(m.gain).connect(dest); }
          m.gain.gain.value = s.mute ? 0 : 1;
          m.currentTime = from; m.playbackRate = speed;
          await m.play();
        }
        if (s.voice) {
          voice = ac.createBufferSource(); voice.buffer = s.voice; voice.connect(dest); voice.start();
          len = Math.max(len, s.voice.duration + 0.3);
        }
        const t0 = performance.now(), stopAt = video ? (s.start || 0) + (s.end > (s.start || 0) ? s.end - (s.start || 0) : Infinity) : 0;
        len = Math.max(1, Math.min(60, len));
        for (let t = 0; t < len; t = (performance.now() - t0) / 1000) {
          if (video && m.currentTime >= stopAt) m.pause();
          draw(g, s, t, len); await new Promise(requestAnimationFrame);
        }
        if (video) m.pause();
        if (voice) voice.stop();
      }
      rec.stop(); await stopped;
      await save(new Blob(parts, { type: MIME.split(';')[0] }));
    } catch (e) { note.textContent = 'Render fail: ' + e.message; }
    if (player) player.pause();
    if (musicNode) musicNode.disconnect();
    busy = false;
  }
  let panel;
  function postPanel(blob) {
    if (panel) panel.remove();
    panel = el('div', {}, box);
    const title = el('input', { placeholder: 'Title', style: 'width:100%' }, panel);
    const caption = el('textarea', { rows: 3, placeholder: 'Caption / description', style: 'width:100%' }, panel);
    const pick = (opts) => { const q = el('select', {}, panel); opts.forEach(([t, v]) => el('option', { textContent: t, value: v }, q)); return q; };
    const target = pick([['YouTube', 'youtube'], ['Instagram Reel', 'reel'], ['Instagram Story', 'story']]);
    const privacy = pick([['YouTube: private', 'private'], ['Unlisted', 'unlisted'], ['Public', 'public']]);
    const status = el('p', {}, panel);
    const btn = el('button', { textContent: 'Approve karke post karo', onclick: async () => {
      if (!confirm(`${target.value} pe post karun?`)) return;
      btn.disabled = true; status.textContent = 'Upload ho raha hai…';
      try {
        const h = await authHeaders();
        const up = await fetch(base() + '/api/social/draft', { method: 'POST', headers: { ...h, 'Content-Type': blob.type }, body: blob });
        const d = await up.json();
        if (!up.ok) throw new Error(d.error);
        status.textContent = (await api('/api/social/publish', { id: d.id, approved: true, target: target.value, title: title.value, caption: caption.value, privacy: privacy.value })).result;
      } catch (e) { status.textContent = 'Post fail: ' + e.message; }
      btn.disabled = false;
    } }, panel);
  }
  async function save(blob) {
    out.src = URL.createObjectURL(blob); postPanel(blob); out.style.display = 'block'; note.textContent = 'Video ready.';
    const P = window.Capacitor && window.Capacitor.Plugins;
    if (!(window.Capacitor && window.Capacitor.isNativePlatform() && P.Filesystem)) {
      el('a', { href: out.src, download: 'aureon.' + blob.type.split('/')[1], textContent: 'Download' }, note); return;
    }
    const data = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(blob); });
    const file = await P.Filesystem.writeFile({ path: `aureon-${Date.now()}.${blob.type.split('/')[1]}`, data, directory: 'CACHE' });
    if (P.Share) el('button', { textContent: 'Share / Save', onclick: () => P.Share.share({ url: file.uri }).catch(() => {}) }, note);
  }
  function open() {
    if (box) { box.style.display = 'block'; return; }
    box = el('div', { style: 'position:fixed;inset:0;z-index:9999;overflow:auto;background:#0b1026;color:#e5e7ff;padding:40px 16px' }, document.body);
    el('button', { textContent: 'Close', onclick: () => { box.style.display = 'none'; } }, box);
    el('h2', { textContent: 'AI Director' }, box);
    const story = el('textarea', { rows: 3, placeholder: 'Apni story likho…', style: 'width:100%' }, box);
    el('button', { textContent: 'Scenes banao', onclick: async () => {
      note.textContent = 'Director soch raha hai…';
      try { const d = await api('/api/director', { story: story.value }); scenes = []; list.textContent = ''; d.scenes.forEach(addScene); note.textContent = 'Har scene me media jodo.'; }
      catch (e) { note.textContent = e.message; }
    } }, box);
    el('button', { textContent: 'Khali scene jodo', onclick: () => addScene({ seconds: 4 }) }, box);
    list = el('div', {}, box);
    el('p', { textContent: 'Background music (optional)' }, box);
    el('input', { type: 'file', accept: 'audio/*', onchange: (e) => { music = e.target.files[0]; } }, box);
    el('button', { textContent: 'Video banao', onclick: render }, box);
    note = el('p', {}, box);
    out = el('video', { controls: true, playsInline: true, style: 'width:100%;display:none' }, box);
  }
  function init() {
    const img = document.getElementById('btn-generate-image');
    if (!img) return;
    const b = el('button', { className: img.className, textContent: '🎬', title: 'AI Director', onclick: open });
    img.parentNode.insertBefore(b, img.nextSibling);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
