const test = require('node:test');
const assert = require('node:assert');
const { stats, walkForward } = require('../trade-stats');

test('trade stats', () => {
  const s = stats([{ pnl: 10, closedAt: 1 }, { pnl: -5, closedAt: 2 }], 100);
  assert.deepStrictEqual([s.winRate, s.netPnl, s.profitFactor, s.enoughData], [50, 5, 2, false]);
  assert.strictEqual(s.maxDrawdownPct, 4.55);
});
test('walk-forward', () => {
  assert.strictEqual(walkForward([], 2, 4).ok, false);
  const c = Array.from({ length: 400 }, (_, i) => ({ t: i, close: 100 + 8 * Math.sin(i / 9) }));
  const r = walkForward(c, 2, 4);
  assert.ok(r.ok && r.strategy && typeof r.passed === 'boolean');
});
test('mind: calibration and contradiction', () => {
  const noop = () => {};
  const mind = require('../ava-mind')({
    router: { get: noop, post: noop, delete: noop }, auth: noop, callGemini: async () => '', redact: (x) => x,
    kv: { get: async (k, d) => d, set: async () => {} },
    helpers: { newId: () => Math.random().toString(36).slice(2), norm: (x) => x, parseJSON: JSON.parse, limited: () => false },
  });
  const p = mind._t.predict('server aaj up rahega', 0.9);
  assert.strictEqual(mind._t.resolve(p.id, true).brier, 0.01);
  assert.throws(() => mind._t.resolve(p.id, true));
  mind._t.addMemory('observation', 'owner ko chai pasand hai');
  mind._t.addMemory('observation', 'owner ko chai pasand nahi hai');
  assert.strictEqual(mind._t.contradictions().length, 1);
  process.nextTick(() => {});
});
