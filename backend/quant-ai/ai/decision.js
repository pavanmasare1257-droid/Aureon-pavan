'use strict';
// Decision Engine — combines all 5 model outputs + strategy signals into ONE final
// recommendation. Nowhere does this claim a guaranteed outcome; confidence is explicit,
// and "AI prediction is not a guaranteed signal" per the project's own stated principle.
const prediction = require('./prediction');
const sentimentMod = require('./sentiment');
const pattern = require('./pattern');
const riskModel = require('./risk_model');
const regimeMod = require('./regime');

/** strategySignals: [{name, signal: 'buy'|'sell'|'hold', strength: 0..1}] from strategies/*.js */
function decide(candles, strategySignals = [], newsTexts = []) {
  const pred = prediction.predict(candles);
  const pat = pattern.analyze(candles);
  const risk = riskModel.assess(candles);
  const regime = regimeMod.detectRegime(candles);
  const sentiment = newsTexts.length ? sentimentMod.scoreBatch(newsTexts) : { label: 'neutral', avgScore: 0 };

  const weights = regimeMod.STRATEGY_WEIGHTS[regime.regime] || {};
  let buyScore = 0, sellScore = 0, totalWeight = 0;
  for (const s of strategySignals) {
    const w = weights[s.family] ?? 1;
    totalWeight += w;
    if (s.signal === 'buy') buyScore += s.strength * w;
    if (s.signal === 'sell') sellScore += s.strength * w;
  }
  if (pred.trend === 'up') buyScore += pred.confidence;
  if (pred.trend === 'down') sellScore += pred.confidence;
  if (sentiment.label === 'positive') buyScore += sentiment.magnitude || 0.2;
  if (sentiment.label === 'negative') sellScore += sentiment.magnitude || 0.2;

  const net = buyScore - sellScore;
  const denom = Math.max(1, totalWeight + 1);
  const confidence = Math.min(1, Math.abs(net) / denom);
  const action = Math.abs(net) < 0.15 ? 'hold' : net > 0 ? 'buy' : 'sell';

  return {
    action, confidence: +confidence.toFixed(3),
    note: 'AI prediction guaranteed signal nahi hai — ek input hai, final decision risk engine se gate hota hai.',
    inputs: { prediction: pred, pattern: pat, risk, regime, sentiment },
  };
}
module.exports = { decide };
