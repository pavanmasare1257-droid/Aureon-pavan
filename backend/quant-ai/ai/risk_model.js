'use strict';
// Model 4: Risk Intelligence — realized volatility, historical max drawdown, simple
// Value-at-Risk estimate. Feeds the real Risk Engine (engines/risk.js) for position sizing.
const { closes, stdDevReturns } = require('../indicators/technical');

function maxDrawdown(vals) {
  let peak = -Infinity, maxDd = 0;
  for (const v of vals) { peak = Math.max(peak, v); maxDd = Math.min(maxDd, (v - peak) / peak); }
  return maxDd; // negative number, e.g. -0.23
}
function assess(candles) {
  const c = closes(candles);
  const vol = stdDevReturns(c);
  const dd = maxDrawdown(c);
  // crude 1-day 95% VaR assuming normal returns: 1.65 * sigma
  const var95 = +(1.65 * vol).toFixed(5);
  const riskLevel = vol > 0.04 ? 'high' : vol > 0.015 ? 'medium' : 'low';
  return { volatility: +vol.toFixed(5), maxDrawdown: +dd.toFixed(4), var95, riskLevel };
}
module.exports = { assess, maxDrawdown };
