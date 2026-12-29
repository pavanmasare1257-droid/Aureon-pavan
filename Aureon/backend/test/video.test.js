const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const express = require('express');

test('director: plans, makes each scene, joins', async () => {
  const prompts = [];
  const app = express();
  app.use(require('../video-gen')({
    express, verifyAuth: (req, res, next) => { req.verifiedUid = 'u1'; next(); },
    llm: { text: async () => '{"characters":"a girl","style":"anime","scenes":[{"action":"a"},{"action":"b"},{"action":"c"}]}' },
    clip: async (p) => { prompts.push(p); return Buffer.from('x'); },
    join: async (parts, out) => fs.writeFileSync(out, 'joined'),
  }));
  const server = app.listen(0);
  const url = `http://127.0.0.1:${server.address().port}`;
  const post = (p, b) => fetch(url + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  assert.strictEqual((await post('/director', {})).status, 400);
  assert.strictEqual((await post('/', { prompt: 'x', image: { mimeType: 'text/html', data: 'a' } })).status, 400);
  const { jobId } = await (await post('/director', { story: 'test', scenes: 3 })).json();
  await new Promise((r) => setTimeout(r, 100));
  const s = await (await fetch(`${url}/${jobId}`)).json();
  assert.strictEqual(s.status, 'done');
  assert.strictEqual(prompts.length, 3);
  assert.strictEqual(await (await fetch(`${url}/${jobId}/file`)).text(), 'joined');
  server.close();
});
