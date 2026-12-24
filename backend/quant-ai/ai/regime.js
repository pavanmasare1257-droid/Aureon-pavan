'use strict';
// Model 5: Strategy Intelligence — market regime detection (trending vs ranging vs volatile),
// used to pick which strategies to weight higher (trend-following in trends, mean-reversion
// in ranges, reduced size in high-volatility regimes).
const { closes, sma, stdDevReturns } = require('../indicators/technical');

function detectRegime(candles) {
  const c = closes(candles);
  if (c.length < 20) return { regime: 'unknown', reason: 'not enough data' };
  const fast = sma(c, 10), slow = sma(c, 30 <= c.length ? 30 : Math.floor(c.length / 2));
  const lastFast = fast[fast.length - 1], lastSlow = slow[slow.length - 1];
  const vol = stdDevReturns(c.slice(-20));
  if (vol > 0.035) return { regime: 'volatile', volatility: +vol.toFixed(5) };
  if (lastFast != null && lastSlow != null) {
    const diffPct = (lastFast - lastSlow) / lastSlow;
    if (Math.abs(diffPct) > 0.01) return { regime: diffPct > 0 ? 'trending_up' : 'trending_down', volatility: +vol.toFixed(5) };
  }
  return { regime: 'ranging', volatility: +vol.toFixed(5) };
}
// which strategy families get more weight in this regime
const STRATEGY_WEIGHTS = {
  trending_up: { trend_following: 1.3, momentum: 1.2, breakout: 1.2, mean_reversion: 0.6 },
  trending_down: { trend_following: 1.3, momentum: 1.2, breakout: 1.1, mean_reversion: 0.6 },
  ranging: { mean_reversion: 1.3, rsi: 1.2, bollinger: 1.2, trend_following: 0.6 },
  volatile: { volatility_trading: 1.4, momentum: 0.7, mean_reversion: 0.8 },
  unknown: {},
};
module.exports = { detectRegime, STRATEGY_WEIGHTS };
