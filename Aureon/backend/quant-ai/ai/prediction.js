'use strict';
// Model 1: Market Prediction — trend direction via linear-regression slope on closes,
// volatility via stddev of returns. Returns probability-like confidence in [0,1].
const { closes, stdDevReturns } = require('../indicators/technical');

function linregSlope(vals) {
  const n = vals.length; if (n < 2) return 0;
  const xs = [...Array(n).keys()];
  const xMean = (n - 1) / 2, yMean = vals.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) { num += (xs[i] - xMean) * (vals[i] - yMean); den += (xs[i] - xMean) ** 2; }
  return den === 0 ? 0 : num / den;
}

function predict(candles, lookback = 30) {
  const c = closes(candles).slice(-lookback);
  if (c.length < 5) return { trend: 'flat', confidence: 0, volatility: 0, slopePct: 0 };
  const slope = linregSlope(c);
  const slopePct = slope / (c.reduce((a, b) => a + b, 0) / c.length);
  const vol = stdDevReturns(c);
  const trend = slopePct > 0.0005 ? 'up' : slopePct < -0.0005 ? 'down' : 'flat';
  // confidence: stronger & steadier slope relative to volatility => higher confidence
  const confidence = Math.max(0, Math.min(1, Math.abs(slopePct) / (vol + 1e-6) / 3));
  return { trend, confidence: +confidence.toFixed(3), volatility: +vol.toFixed(5), slopePct: +slopePct.toFixed(5) };
}
module.exports = { predict, linregSlope };
