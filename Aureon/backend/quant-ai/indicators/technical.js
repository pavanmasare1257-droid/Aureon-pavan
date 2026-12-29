'use strict';
// Real technical-analysis indicators over candle arrays [{t,o,h,l,c,v}], oldest-first.
const closes = c => c.map(x => x.c);

function sma(vals, period) {
  const out = Array(vals.length).fill(null);
  let sum = 0;
  for (let i = 0; i < vals.length; i++) {
    sum += vals[i]; if (i >= period) sum -= vals[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}
function ema(vals, period) {
  const out = Array(vals.length).fill(null); const k = 2 / (period + 1);
  let prev = null;
  for (let i = 0; i < vals.length; i++) {
    if (vals[i] == null) continue;
    prev = prev == null ? vals[i] : vals[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}
function rsi(vals, period = 14) {
  const out = Array(vals.length).fill(null);
  let gain = 0, loss = 0;
  for (let i = 1; i < vals.length; i++) {
    const d = vals[i] - vals[i - 1];
    const g = Math.max(d, 0), l = Math.max(-d, 0);
    if (i <= period) { gain += g; loss += l; if (i === period) out[i] = rsiFromAvg(gain / period, loss / period); continue; }
    gain = (gain * (period - 1) + g) / period; loss = (loss * (period - 1) + l) / period;
    out[i] = rsiFromAvg(gain, loss);
  }
  return out;
}
function rsiFromAvg(avgGain, avgLoss) { if (avgLoss === 0) return 100; const rs = avgGain / avgLoss; return 100 - 100 / (1 + rs); }

function macd(vals, fast = 12, slow = 26, signalP = 9) {
  const emaFast = ema(vals, fast), emaSlow = ema(vals, slow);
  const line = vals.map((_, i) => (emaFast[i] != null && emaSlow[i] != null) ? emaFast[i] - emaSlow[i] : null);
  const signal = ema(line.map(v => v == null ? 0 : v), signalP).map((v, i) => line[i] == null ? null : v);
  const hist = line.map((v, i) => (v != null && signal[i] != null) ? v - signal[i] : null);
  return { line, signal, hist };
}
function bollinger(vals, period = 20, mult = 2) {
  const mid = sma(vals, period);
  const upper = Array(vals.length).fill(null), lower = Array(vals.length).fill(null);
  for (let i = period - 1; i < vals.length; i++) {
    const win = vals.slice(i - period + 1, i + 1);
    const mean = mid[i];
    const variance = win.reduce((a, v) => a + (v - mean) ** 2, 0) / period;
    const sd = Math.sqrt(variance);
    upper[i] = mean + mult * sd; lower[i] = mean - mult * sd;
  }
  return { mid, upper, lower };
}
function atr(candles, period = 14) {
  const tr = candles.map((c, i) => i === 0 ? c.h - c.l : Math.max(c.h - c.l, Math.abs(c.h - candles[i - 1].c), Math.abs(c.l - candles[i - 1].c)));
  return ema(tr, period);
}
function stdDevReturns(vals) {
  const rets = []; for (let i = 1; i < vals.length; i++) rets.push((vals[i] - vals[i - 1]) / vals[i - 1]);
  if (!rets.length) return 0;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  return Math.sqrt(rets.reduce((a, r) => a + (r - mean) ** 2, 0) / rets.length);
}

/** Simple, well-known candlestick patterns on the last candle(s). */
function candlestickPatterns(candles) {
  if (candles.length < 2) return [];
  const [prev, cur] = candles.slice(-2);
  const body = c => Math.abs(c.c - c.o);
  const range = c => Math.max(c.h - c.l, 1e-9);
  const patterns = [];
  if (body(cur) / range(cur) < 0.1) patterns.push('doji');
  if (cur.c > cur.o && prev.c < prev.o && cur.c > prev.o && cur.o < prev.c) patterns.push('bullish_engulfing');
  if (cur.c < cur.o && prev.c > prev.o && cur.o > prev.c && cur.c < prev.o) patterns.push('bearish_engulfing');
  const lowerWick = cur.o < cur.c ? cur.o - cur.l : cur.c - cur.l;
  const upperWick = cur.h - Math.max(cur.o, cur.c);
  if (lowerWick > body(cur) * 2 && upperWick < body(cur)) patterns.push('hammer');
  if (upperWick > body(cur) * 2 && lowerWick < body(cur)) patterns.push('shooting_star');
  return patterns;
}

module.exports = { closes, sma, ema, rsi, macd, bollinger, atr, stdDevReturns, candlestickPatterns };
