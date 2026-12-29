// Trade Lab ke liye honest scorecard + out-of-sample check. Pure functions.
const at = require('./auto-trader');
const r2 = (n) => Math.round(n * 100) / 100;

function stats(trades, startEquity) {
  const list = [...(trades || [])].sort((a, b) => a.closedAt - b.closedAt);
  let win = 0, loss = 0, wins = 0, eq = Number(startEquity) || 0, peak = eq, dd = 0;
  for (const t of list) {
    if (t.pnl > 0) { wins++; win += t.pnl; } else loss -= t.pnl;
    eq += t.pnl; peak = Math.max(peak, eq);
    if (peak > 0) dd = Math.max(dd, ((peak - eq) / peak) * 100);
  }
  const n = list.length;
  return {
    trades: n, winRate: n ? Math.round((wins / n) * 100) : 0, netPnl: r2(win - loss),
    expectancy: n ? r2((win - loss) / n) : 0, profitFactor: loss > 0 ? r2(win / loss) : null,
    maxDrawdownPct: r2(dd), enoughData: n >= 30,
  };
}

// Strategy purane 70% data par chuno, naye 30% par parkho (jo usne pehle nahi dekha).
function walkForward(candles, slPct, tpPct) {
  if (!candles || candles.length < 200) return { ok: false, reason: 'kam se kam 200 candles chahiye' };
  const cut = Math.floor(candles.length * 0.7);
  const best = at.rank(candles.slice(0, cut), slPct, tpPct)[0];
  // 55 candles warmup: backtest index 55 se trade shuru karta hai
  const test = at.backtest(candles.slice(cut - 55), [best.name], 1, slPct, tpPct);
  const passed = test.trades >= 5 && test.returnPct > 0;
  return {
    ok: true, strategy: best.name, train: best, test, passed,
    verdict: passed ? 'Naye data par bhi positive raha. Ye future profit ki guarantee nahi.'
      : 'Naye data par fail ya bahut kam trades. Is strategy par bharosa mat karo.',
  };
}
module.exports = { stats, walkForward };
