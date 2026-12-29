// backend/auto-trader.js — indicators, strategies, market data aur backtest (paper trading ke liye).
const sma = (a, n) => (a.length < n ? null : a.slice(-n).reduce((s, x) => s + x, 0) / n);
function emaSeries(a, n) { const k = 2 / (n + 1); let e = a[0]; return a.map((x) => (e = x * k + e * (1 - k))); }
function rsi(a, n = 14) {
  if (a.length <= n) return null;
  let g = 0, l = 0;
  for (let i = a.length - n; i < a.length; i++) { const d = a[i] - a[i - 1]; if (d > 0) g += d; else l -= d; }
  return g + l === 0 ? 50 : (100 * g) / (g + l);
}
// har strategy: candles -> 'buy' | 'sell' | null
const STRATEGIES = {
  maCross: (c) => { const p = c.slice(0, -1); const f = sma(c, 9), s = sma(c, 21), pf = sma(p, 9), ps = sma(p, 21); if (ps == null) return null; return pf <= ps && f > s ? 'buy' : pf >= ps && f < s ? 'sell' : null; },
  rsi: (c) => { const r = rsi(c); return r == null ? null : r < 30 ? 'buy' : r > 70 ? 'sell' : null; },
  macd: (c) => { if (c.length < 35) return null; const f = emaSeries(c, 12), s = emaSeries(c, 26); const m = f.map((x, i) => x - s[i]); const sig = emaSeries(m, 9); const i = m.length - 1; return m[i - 1] <= sig[i - 1] && m[i] > sig[i] ? 'buy' : m[i - 1] >= sig[i - 1] && m[i] < sig[i] ? 'sell' : null; },
  breakout: (c) => { if (c.length < 21) return null; const w = c.slice(-21, -1), x = c[c.length - 1]; return x > Math.max(...w) ? 'buy' : x < Math.min(...w) ? 'sell' : null; },
  meanReversion: (c) => { const m = sma(c, 20); if (m == null) return null; const sd = Math.sqrt(c.slice(-20).reduce((s, x) => s + (x - m) ** 2, 0) / 20); const x = c[c.length - 1]; return x < m - 2 * sd ? 'buy' : x > m + 2 * sd ? 'sell' : null; },
  momentum: (c) => { if (c.length < 11) return null; const r = c[c.length - 1] / c[c.length - 11] - 1; return r > 0.02 ? 'buy' : r < -0.02 ? 'sell' : null; },
  trend: (c) => { if (c.length < 55) return null; const f = sma(c, 20), s = sma(c, 50), x = c[c.length - 1]; return x > f && f > s ? 'buy' : x < f && f < s ? 'sell' : null; },
};
// sab chuni hui strategies ka vote
function decide(closes, names, minVotes) {
  const buy = [], sell = [];
  for (const n of names) { const v = STRATEGIES[n] && STRATEGIES[n](closes); if (v === 'buy') buy.push(n); if (v === 'sell') sell.push(n); }
  if (buy.length === sell.length) return null;
  const win = buy.length > sell.length ? buy : sell;
  if (win.length < minVotes) return null;
  return { side: win === buy ? 'buy' : 'sell', by: win, confidence: win.length / (buy.length + sell.length) };
}
const INTERVAL_MS = { '5m': 3e5, '15m': 9e5, '1h': 36e5, '1d': 864e5 };
function yahooSymbol(market, s) {
  if (s.startsWith('^') || s.includes('.') || s.includes('=')) return s;
  if (market === 'forex') return s + '=X';
  return s === 'NIFTY' ? '^NSEI' : s === 'BANKNIFTY' ? '^NSEBANK' : s + '.NS';
}
// sirf band ho chuki candles return karta hai: [{t, close}]
async function candles(market, symbol, tf) {
  const step = INTERVAL_MS[tf] || INTERVAL_MS['15m'];
  let rows;
  if (market === 'crypto') {
    const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${tf}&limit=500`);
    if (!r.ok) throw new Error('Binance HTTP ' + r.status);
    rows = (await r.json()).map((k) => ({ t: k[0], close: Number(k[4]) }));
  } else {
    const range = tf === '1d' ? '2y' : tf === '1h' ? '3mo' : '1mo';
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(market, symbol))}?interval=${tf}&range=${range}`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) throw new Error('Yahoo HTTP ' + r.status);
    const d = await r.json();
    const x = d.chart && d.chart.result && d.chart.result[0];
    if (!x || !x.timestamp) throw new Error('data nahi mila');
    rows = x.timestamp.map((t, i) => ({ t: t * 1000, close: x.indicators.quote[0].close[i] }));
  }
  return rows.filter((k) => Number.isFinite(k.close) && k.close > 0 && k.t + step <= Date.now());
}
// market band ho to purana data aata hai
const isStale = (list, tf) => !list.length || Date.now() - list[list.length - 1].t > 3 * (INTERVAL_MS[tf] || 9e5);
// andaazan fee + slippage, har side par (%)
const FEE_PCT = 0.1;
// long/short backtest, SL/TP close price par, fees shamil
function backtest(list, names, minVotes, slPct, tpPct) {
  const closes = list.map((k) => k.close);
  let pos = null, eq = 100, peak = 100, dd = 0, wins = 0, trades = 0;
  for (let i = 55; i < closes.length; i++) {
    const price = closes[i];
    const d = decide(closes.slice(Math.max(0, i - 200), i + 1), names, minVotes);
    if (pos) {
      const move = ((price - pos.entry) / pos.entry) * 100 * (pos.side === 'buy' ? 1 : -1);
      if ((slPct > 0 && move <= -slPct) || (tpPct > 0 && move >= tpPct) || (d && d.side !== pos.side)) {
        const net = move - 2 * FEE_PCT;
        eq *= 1 + net / 100; trades++; if (net > 0) wins++; pos = null;
        peak = Math.max(peak, eq); dd = Math.max(dd, ((peak - eq) / peak) * 100);
      }
    } else if (d) pos = { side: d.side, entry: price };
  }
  const r2 = (n) => Math.round(n * 100) / 100;
  return { candles: closes.length, trades, winRate: trades ? Math.round((wins / trades) * 100) : 0, returnPct: r2(eq - 100), maxDrawdownPct: r2(dd) };
}
// har strategy akele chala kar return ke hisaab se rank
const rank = (list, slPct, tpPct) => Object.keys(STRATEGIES)
  .map((name) => Object.assign({ name }, backtest(list, [name], 1, slPct, tpPct)))
  .sort((a, b) => b.returnPct - a.returnPct);
module.exports = { FEE_PCT, rank, STRATEGIES, decide, candles, isStale, backtest };
