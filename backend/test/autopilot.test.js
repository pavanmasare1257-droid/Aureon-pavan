const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const factory = require('../apk-maker');

function zip(name, text) { // ek file wali chhoti zip (stored)
  const n = Buffer.from(name), d = Buffer.from(text);
  const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(n.length, 26);
  const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt32LE(d.length, 20); c.writeUInt16LE(n.length, 28);
  const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(1, 10); e.writeUInt32LE(30 + n.length + d.length, 16);
  return Buffer.concat([l, n, d, c, n, e]);
}

test('autopilot: failing test is fixed and rebuilt', async () => {
  process.env.APK_GH_REPO = 'o/r'; process.env.GITHUB_TOKEN = 't';
  const html = '<html><meta name="viewport">' + '<p>x</p>'.repeat(120) + '</html>';
  const tests = JSON.stringify([{ name: 'a', steps: [['see', 'x']] }, { name: 'b', steps: [['see', 'x']] }]);
  const answer = `===META===\nname: T\ncolor: #000000\n===FILE index.html===\n${html}\n===FILE tests.json===\n${tests}\n===END===`;
  const builds = [], files = {};
  const json = (o) => ({ ok: true, status: 200, headers: { get: () => 'json' }, json: async () => o });
  const fetchImpl = async (url, init = {}) => {
    if (url === 'zip') return { ok: true, arrayBuffer: async () => zip('test-report.json', JSON.stringify({ tests: [{ name: 'a', status: 'FAIL', errors: ['boom'] }] })) };
    const p = url.split('/repos/o/r')[1];
    if (p.startsWith('/contents/')) {
      const f = p.slice(10).split('?')[0];
      if (init.method === 'PUT') { files[f] = JSON.parse(init.body).content; return json({}); }
      return files[f] ? json({ content: files[f], sha: 's' }) : { ok: false, status: 404, text: async () => '' };
    }
    if (p.endsWith('/dispatches')) { builds.push(JSON.parse(init.body).inputs.jobId); return { ok: true, status: 204 }; }
    if (p.includes('/workflows/')) return json({ workflow_runs: [{ id: builds.length, display_title: 'APK ' + builds[builds.length - 1] }] });
    if (p.endsWith('/artifacts')) return json({ artifacts: [{ name: 'report-x', archive_download_url: 'zip' }] });
    if (p.startsWith('/actions/runs/')) return json({ status: 'completed', conclusion: p.endsWith('/1') ? 'failure' : 'success' });
    return json({ default_branch: 'main', object: { sha: 's' } });
  };
  const pass = (req, res, next) => next();
  const app = express();
  app.use(express.json());
  app.use(factory({ auth: { stepUp: () => true, apiGate: pass, action: () => {}, dashboard: pass }, store: null, callGemini: async () => answer, fetchImpl, notify: async () => true }));
  const server = app.listen(0);
  const url = `http://127.0.0.1:${server.address().port}`;
  const job = await (await fetch(url + '/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: 'ek chhota todo app' }) })).json();
  let last;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 50));
    last = (await (await fetch(url + '/jobs')).json()).find((j) => j.id === job.id);
    if (last.status === 'done' || last.status === 'failed') break;
  }
  assert.strictEqual(last.status, 'done', last.error);
  assert.strictEqual(builds.length, 2);
  server.close();
});
