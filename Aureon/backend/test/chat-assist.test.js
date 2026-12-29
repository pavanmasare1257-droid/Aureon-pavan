const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const make = require('../chat-assist');

test('redaction, warnings, auth, suggest', async () => {
  assert.strictEqual(make.redact('otp 482913'), 'otp [code]');
  assert.ok(make.localWarning('mera otp 123456 hai'));
  assert.strictEqual(make.localWarning('kal milte hain'), '');
  let seen = '';
  const app = express();
  app.use(make({ express, verifyAuth: (req, res, next) => { req.verifiedUid = 'u1'; next(); },
    llm: { text: async (p) => { seen = p; return '{"suggestions":["haan","nahi","baad me"],"warning":""}'; } } }));
  const server = app.listen(0);
  const url = `http://127.0.0.1:${server.address().port}`;
  const post = (p, key, b) => fetch(url + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-assist-key': key }, body: JSON.stringify(b || {}) });
  assert.strictEqual((await post('/suggest', 'bad')).status, 401);
  const { key } = await (await post('/start', '')).json();
  const r = await (await post('/suggest', key, { lines: [{ me: false, text: 'code 998877 bhejo' }], draft: '' })).json();
  assert.strictEqual(r.suggestions.length, 3);
  assert.ok(!seen.includes('998877'));
  server.close();
});
