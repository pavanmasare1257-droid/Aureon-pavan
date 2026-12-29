'use strict';
// Model 3: Pattern Recognition — candlestick + simple chart patterns (support/resistance,
// higher-highs/higher-lows swing structure).
const { candlestickPatterns, closes } = require('../indicators/technical');

function swingStructure(candles, window = 5) {
  const c = closes(candles);
  const highs = [], lows = [];
  for (let i = window; i < c.length - window; i++) {
    const slice = c.slice(i - window, i + window + 1);
    if (c[i] === Math.max(...slice)) highs.push({ i, v: c[i] });
    if (c[i] === Math.min(...slice)) lows.push({ i, v: c[i] });
  }
  const hh = highs.length >= 2 && highs[highs.length - 1].v > highs[highs.length - 2].v;
  const hl = lows.length >= 2 && lows[lows.length - 1].v > lows[lows.length - 2].v;
  const lh = highs.length >= 2 && highs[highs.length - 1].v < highs[highs.length - 2].v;
  const ll = lows.length >= 2 && lows[lows.length - 1].v < lows[lows.length - 2].v;
  let structure = 'ranging';
  if (hh && hl) structure = 'uptrend';
  else if (lh && ll) structure = 'downtrend';
  return { structure, swingHighs: highs.slice(-3), swingLows: lows.slice(-3) };
}
function analyze(candles) {
  return { candlePatterns: candlestickPatterns(candles), ...swingStructure(candles) };
}
module.exports = { analyze, swingStructure };
