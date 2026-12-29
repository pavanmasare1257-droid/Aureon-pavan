const test = require('node:test');
const assert = require('node:assert');
process.env.AUREON_DATA_DIR = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'om-'));
delete process.env.FIREBASE_SERVICE_ACCOUNT;
const m = require('../owner-memory');

test('owner memory survives restart, skips secrets, can forget', async () => {
  assert.ok(await m.learn('yaad rakhna mujhe dark theme pasand hai'));
  assert.ok(!(await m.learn('yaad rakhna mera password abc hai')));
  assert.ok(!(await m.learn('aaj mausam kaisa hai?')));
  m._reset();
  assert.match(await m.forChat('hello'), /dark theme/);
  assert.ok(await m.learn('bhool jao dark theme'));
  assert.strictEqual(await m.block(), '');
});
