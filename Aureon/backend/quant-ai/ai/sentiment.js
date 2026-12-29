'use strict';
// Model 2: Sentiment Intelligence — lexicon-based scoring on headline/news text.
// No external news-feed call here (needs a paid API key); pass in text from wherever
// the owner's news source is (RSS, a paid API, manual paste) — this just scores it.
const POS = ['beat', 'beats', 'surge', 'rally', 'growth', 'upgrade', 'bullish', 'profit', 'record high', 'strong', 'outperform', 'gain'];
const NEG = ['miss', 'misses', 'plunge', 'crash', 'downgrade', 'bearish', 'loss', 'recession', 'default', 'weak', 'underperform', 'sell-off', 'fraud'];

function score(text) {
  const t = (text || '').toLowerCase();
  let s = 0;
  POS.forEach(w => { if (t.includes(w)) s++; });
  NEG.forEach(w => { if (t.includes(w)) s--; });
  const label = s > 0 ? 'positive' : s < 0 ? 'negative' : 'neutral';
  return { label, score: s, magnitude: Math.min(1, Math.abs(s) / 3) };
}
function scoreBatch(items) {
  const scored = items.map(score);
  const avg = scored.reduce((a, x) => a + x.score, 0) / (scored.length || 1);
  return { items: scored, avgScore: +avg.toFixed(2), label: avg > 0.2 ? 'positive' : avg < -0.2 ? 'negative' : 'neutral' };
}
module.exports = { score, scoreBatch };
