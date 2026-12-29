'use strict';
/**
 * 10 strategies from the plan doc. Each exports signal(candles) -> {name, family, signal, strength, why}.
 * signal: 'buy' | 'sell' | 'hold'. strength: 0..1 (how strong the setup is, not a guarantee).
 * family matches regime.js STRATEGY_WEIGHTS keys so the decision engine can weight them by regime.
 */
const { closes, sma, ema, rsi, macd, bollinger, atr } = require('../indicators/technical');

function lastN(arr, n) { return arr.slice(-n); }
function last(arr) { return arr[arr.length - 1]; }

function maCrossover(candles) {
  const c = closes(candles); const fast = ema(c, 10), slow = ema(c, 30);
  const f = last(fast), s = last(slow), pf = fast[fast.length - 2], ps = slow[slow.length - 2];
  let signal = 'hold', strength = 0;
  if (f != null && s != null && pf != null && ps != null) {
    if (pf <= ps && f > s) { signal = 'buy'; strength = Math.min(1, Math.abs(f - s) / s * 50); }
    else if (pf >= ps && f < s) { signal = 'sell'; strength = Math.min(1, Math.abs(f - s) / s * 50); }
  }
  return { name: 'MA Crossover', family: 'trend_following', signal, strength: +strength.toFixed(2), why: `EMA10 vs EMA30 cross` };
}

function rsiStrategy(candles) {
  const r = last(rsi(closes(candles)));
  if (r == null) return { name: 'RSI', family: 'rsi', signal: 'hold', strength: 0, why: 'not enough data' };
  if (r < 30) return { name: 'RSI', family: 'rsi', signal: 'buy', strength: +((30 - r) / 30).toFixed(2), why: `RSI=${r.toFixed(1)} oversold` };
  if (r > 70) return { name: 'RSI', family: 'rsi', signal: 'sell', strength: +((r - 70) / 30).toFixed(2), why: `RSI=${r.toFixed(1)} overbought` };
  return { name: 'RSI', family: 'rsi', signal: 'hold', strength: 0, why: `RSI=${r.toFixed(1)}` };
}

function macdStrategy(candles) {
  const { line, signal: sig } = macd(closes(candles));
  const l = last(line), s = last(sig), pl = line[line.length - 2], ps = sig[sig.length - 2];
  let signal = 'hold', strength = 0;
  if (l != null && s != null && pl != null && ps != null) {
    if (pl <= ps && l > s) { signal = 'buy'; strength = Math.min(1, Math.abs(l - s)); }
    else if (pl >= ps && l < s) { signal = 'sell'; strength = Math.min(1, Math.abs(l - s)); }
  }
  return { name: 'MACD', family: 'momentum', signal, strength: +strength.toFixed(2), why: 'MACD/signal line cross' };
}

function breakout(candles, lookback = 20) {
  const c = closes(candles); const win = lastN(c, lookback + 1).slice(0, -1);
  if (win.length < lookback) return { name: 'Breakout', family: 'breakout', signal: 'hold', strength: 0, why: 'not enough data' };
  const hi = Math.max(...win), lo = Math.min(...win), price = last(c);
  if (price > hi) return { name: 'Breakout', family: 'breakout', signal: 'buy', strength: +Math.min(1, (price - hi) / hi * 20).toFixed(2), why: `${lookback}-bar high broken` };
  if (price < lo) return { name: 'Breakout', family: 'breakout', signal: 'sell', strength: +Math.min(1, (lo - price) / lo * 20).toFixed(2), why: `${lookback}-bar low broken` };
  return { name: 'Breakout', family: 'breakout', signal: 'hold', strength: 0, why: 'inside range' };
}

function meanReversion(candles) {
  const c = closes(candles); const { mid, upper, lower } = bollinger(c);
  const price = last(c), u = last(upper), l = last(lower), m = last(mid);
  if (u == null) return { name: 'Mean Reversion', family: 'mean_reversion', signal: 'hold', strength: 0, why: 'not enough data' };
  if (price < l) return { name: 'Mean Reversion', family: 'mean_reversion', signal: 'buy', strength: +Math.min(1, (l - price) / l * 20).toFixed(2), why: 'below lower Bollinger band' };
  if (price > u) return { name: 'Mean Reversion', family: 'mean_reversion', signal: 'sell', strength: +Math.min(1, (price - u) / u * 20).toFixed(2), why: 'above upper Bollinger band' };
  return { name: 'Mean Reversion', family: 'mean_reversion', signal: 'hold', strength: 0, why: 'within bands' };
}

function momentum(candles, lookback = 10) {
  const c = closes(candles);
  if (c.length <= lookback) return { name: 'Momentum', family: 'momentum', signal: 'hold', strength: 0, why: 'not enough data' };
  const roc = (last(c) - c[c.length - 1 - lookback]) / c[c.length - 1 - lookback];
  if (roc > 0.02) return { name: 'Momentum', family: 'momentum', signal: 'buy', strength: +Math.min(1, roc * 10).toFixed(2), why: `${(roc * 100).toFixed(1)}% ${lookback}-bar momentum` };
  if (roc < -0.02) return { name: 'Momentum', family: 'momentum', signal: 'sell', strength: +Math.min(1, -roc * 10).toFixed(2), why: `${(roc * 100).toFixed(1)}% ${lookback}-bar momentum` };
  return { name: 'Momentum', family: 'momentum', signal: 'hold', strength: 0, why: 'flat momentum' };
}

function trendFollowing(candles) {
  const c = closes(candles); const s200 = sma(c, Math.min(50, Math.max(5, Math.floor(c.length / 2))));
  const price = last(c), base = last(s200);
  if (base == null) return { name: 'Trend Following', family: 'trend_following', signal: 'hold', strength: 0, why: 'not enough data' };
  const diff = (price - base) / base;
  if (diff > 0.01) return { name: 'Trend Following', family: 'trend_following', signal: 'buy', strength: +Math.min(1, diff * 10).toFixed(2), why: 'price above long MA' };
  if (diff < -0.01) return { name: 'Trend Following', family: 'trend_following', signal: 'sell', strength: +Math.min(1, -diff * 10).toFixed(2), why: 'price below long MA' };
  return { name: 'Trend Following', family: 'trend_following', signal: 'hold', strength: 0, why: 'near long MA' };
}

/** Arbitrage/stat-arb RESEARCH signal: price-divergence vs a reference series (e.g. another
 * exchange/pair's candles). Needs two candle series; returns 'hold' if only one is given —
 * this is intentionally a research/monitoring signal, not an auto-executed cross-venue trade. */
function statArb(candlesA, candlesB) {
  if (!candlesB) return { name: 'Stat Arbitrage', family: 'mean_reversion', signal: 'hold', strength: 0, why: 'reference series nahi diya — sirf research signal hai' };
  const a = closes(candlesA), b = closes(candlesB);
  const n = Math.min(a.length, b.length); if (n < 20) return { name: 'Stat Arbitrage', family: 'mean_reversion', signal: 'hold', strength: 0, why: 'not enough data' };
  const ratio = a.slice(-n).map((v, i) => v / b.slice(-n)[i]);
  const mean = ratio.reduce((x, y) => x + y, 0) / ratio.length;
  const sd = Math.sqrt(ratio.reduce((x, y) => x + (y - mean) ** 2, 0) / ratio.length) || 1e-9;
  const z = (last(ratio) - mean) / sd;
  if (z > 2) return { name: 'Stat Arbitrage', family: 'mean_reversion', signal: 'sell', strength: +Math.min(1, z / 4).toFixed(2), why: `ratio z=${z.toFixed(2)}, A rich vs B` };
  if (z < -2) return { name: 'Stat Arbitrage', family: 'mean_reversion', signal: 'buy', strength: +Math.min(1, -z / 4).toFixed(2), why: `ratio z=${z.toFixed(2)}, A cheap vs B` };
  return { name: 'Stat Arbitrage', family: 'mean_reversion', signal: 'hold', strength: 0, why: `ratio z=${z.toFixed(2)}` };
}

function volatilityTrading(candles) {
  const vol = atr(candles); const v = last(vol); const price = last(closes(candles));
  if (v == null) return { name: 'Volatility Trading', family: 'volatility_trading', signal: 'hold', strength: 0, why: 'not enough data' };
  const pct = v / price;
  if (pct > 0.03) return { name: 'Volatility Trading', family: 'volatility_trading', signal: 'sell', strength: +Math.min(1, pct * 10).toFixed(2), why: `high ATR ${(pct * 100).toFixed(1)}% — size down / avoid new longs` };
  return { name: 'Volatility Trading', family: 'volatility_trading', signal: 'hold', strength: 0, why: `ATR ${(pct * 100).toFixed(2)}% normal` };
}

const ALL = [maCrossover, rsiStrategy, macdStrategy, breakout, meanReversion, momentum, trendFollowing, volatilityTrading];

function runAll(candles) { return ALL.map(fn => fn(candles)); }

module.exports = { maCrossover, rsiStrategy, macdStrategy, breakout, meanReversion, momentum, trendFollowing, statArb, volatilityTrading, runAll, ALL };
