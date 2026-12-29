// backend/trade-lab.js — Trading Lab: Ava's PAPER-TRADING desk.
//
// What this is:
//  * TradingView Pine-script alerts come in as a webhook (buy/sell/close + symbol + price).
//  * Ava executes them against a per-market FAKE-MONEY ledger, under hard risk limits that
//    are never hers to change (max risk/trade, max open positions, daily-loss stop, loss-streak
//    cooldown — all owner-only, see /settings).
//  * Every so often (after a batch of closed trades) Ava reviews her own results and PROPOSES a
//    small, bounded tweak to her strategy note + a few numeric knobs. Nothing changes until you
//    Approve it (same pattern as every other "Ava does X" feature in this app) — and you can
//    always roll a strategy change back.
//
// What this is NOT:
//  * No real broker is connected. No real order is ever placed by this file, on any market.
//    If a real broker API is wired in later, the same propose -> Approve gate MUST sit in front
//    of the first live order — never skip that, for the same reason Gmail-send and Ava Lab never
//    act without an explicit Approve.
//  * Ava does not invent trades out of nothing here — she manages risk and position sizing on
//    top of TradingView's own signals, and learns from the outcomes. That's an honest, buildable
//    version of "AI trades for me"; a bot that both invents AND executes its own ideas with real
//    money is a much bigger and far riskier thing, and isn't what's built here.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const tradeStats = require('./trade-stats');
const { FEE_PCT } = require('./auto-trader');

const MARKETS = ['nse', 'crypto', 'forex'];
const HISTORY_MAX = 60;
const TRADE_LOG_MAX = 500;
const EQUITY_POINTS_MAX = 2000;
const LEARN_EVERY_N_TRADES = 10; // across all markets combined

const DEFAULT_RISK = {
  maxRiskPerTradePct: 1,        // % of that market's demo equity risked per trade
  maxOpenPositionsPerMarket: 3,
  maxTradesPerDay: 15,
  maxDailyLossPct: 5,           // trading pauses for the rest of the day past this
  cooldownAfterLossesMin: 30,   // pause this long after a losing streak
  lossStreakForCooldown: 3,
};
const DEFAULT_BALANCE = { nse: 100000, crypto: 10000, forex: 10000 }; // demo money, owner-editable

function nid() { return crypto.randomBytes(6).toString('hex'); }
function clamp(n, lo, hi) { n = Number(n); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo; }
function todayKey(ts) { return new Date(ts).toISOString().slice(0, 10); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// Same Ava, same persistent state (confidence/uncertainty/curiosity/closeness from
// backend/ava-mind.js, exposed globally by ava.js) — so her trading commentary isn't a
// disconnected persona. This never changes a trading decision, only the tone of her notes.
function avaMindSummary() {
  try { return (global.__avaMind && global.__avaMind.brainSummary && global.__avaMind.brainSummary()) || null; }
  catch (e) { return null; }
}
function avaMindFlavorBlock() {
  const s = avaMindSummary();
  if (!s) return '';
  return `\n\n(Tumhara abhi ka overall self-state, baaki Aureon se same: confidence ${s.confidence}, closeness ${s.closeness}. Isse sirf apni commentary ka tone thoda warm/measured rakhne do — trading decision hamesha data/backtest/council se lo, is number se kabhi nahi.)`;
}

module.exports = function createTradeLab({ auth, DATA_DIR, store, logEvent, callLLM }) {
  const express = require('express');
  const router = express.Router();
  const FILE = path.join(DATA_DIR, 'trade-lab.json');

  function freshMarket(startBalance) {
    const bal = startBalance;
    return {
      enabled: true, autoTrade: false, balance: bal, equity: bal,
      openPositions: [], closedTrades: [], equityCurve: [{ t: Date.now(), equity: bal }],
      dayKey: todayKey(Date.now()), dayStartEquity: bal, tradesToday: 0, lossStreak: 0, pausedUntil: 0,
      slPct: 2, tpPct: 4, // auto stop-loss / take-profit, owner-editable (0 = off)
    };
  }

  let state = {
    version: 0,
    secret: process.env.TRADE_WEBHOOK_SECRET || (nid() + nid()),
    risk: { ...DEFAULT_RISK },
    strategy: {
      text: 'Shuruaat: TradingView ke alerts ko seedha follow karo, position size risk cap ke hisaab se. Abhi koi filter nahi.',
      knobs: { minConfidence: 0, skipHighVol: false, sizeMultiplier: 1 },
    },
    markets: Object.fromEntries(MARKETS.map((m) => [m, freshMarket(DEFAULT_BALANCE[m])])),
    strategyHistory: [],  // approved changes: {id, at, oldText, newText, oldKnobs, newKnobs, why}
    proposals: [],        // pending knob/note tweak proposals from Ava, awaiting Approve/Reject
    pineProposals: [],    // pending full Pine Script strategy designs from Ava, awaiting Approve/Reject
    designedStrategies: Object.fromEntries(MARKETS.map((m) => [m, null])), // last-approved design per market
    totalClosedSinceLearn: 0,
    mirrorEvents: Object.fromEntries(MARKETS.map((m) => [m, []])), // feed for the MT5 mirror EA — see /mt5-feed
  };
  const MIRROR_EVENTS_MAX = 300;
  function pushMirrorEvent(market, action, symbol, side, qty, price) {
    const list = state.mirrorEvents[market] || (state.mirrorEvents[market] = []);
    list.push({ id: nid(), ts: Date.now(), action, symbol, side, qty, price });
    if (list.length > MIRROR_EVENTS_MAX) list.shift();
  }
  let saving = false, lastSave = 0, pendingSave = null;
  const ready = (async () => {
    try {
      await store.whenFirestore(20000);
      const r = await store.load('trade_lab', FILE);
      if (r && r.value) {
        state = Object.assign(state, r.value, {
          risk: Object.assign({ ...DEFAULT_RISK }, r.value.risk || {}),
          markets: Object.assign({}, state.markets, r.value.markets || {}),
        });
      }
    } catch (e) { console.error('[trade-lab] load failed:', e.message); }
    startPriceWatcher();
    startAnalyst();
  })();
  function save(force) {
    const t = Date.now();
    if (!force && (saving || t - lastSave < 15000)) {
      // throttle ho to save ko drop mat karo, thodi der baad karo
      if (!pendingSave) pendingSave = setTimeout(() => { pendingSave = null; save(); }, 16000);
      return;
    }
    lastSave = t; saving = true;
    Promise.resolve(store.save('trade_lab', state, FILE))
      .catch((e) => console.error('[trade-lab] save failed:', e.message))
      .then(() => { saving = false; });
  }

  // ---- risk + execution --------------------------------------------------
  function dayRoll(m) {
    const today = todayKey(Date.now());
    if (m.dayKey !== today) { m.dayKey = today; m.dayStartEquity = m.equity; m.tradesToday = 0; }
  }
  function riskGate(m, now) {
    dayRoll(m);
    if (m.pausedUntil > now) return `cooldown me hai (loss streak), ${Math.ceil((m.pausedUntil - now) / 60000)} min baaki`;
    if (m.openPositions.length >= state.risk.maxOpenPositionsPerMarket) return 'max open positions reach ho chuki';
    if (m.tradesToday >= state.risk.maxTradesPerDay) return 'aaj ke max trades ho chuke';
    const dayLossPct = m.dayStartEquity > 0 ? ((m.dayStartEquity - m.equity) / m.dayStartEquity) * 100 : 0;
    if (dayLossPct >= state.risk.maxDailyLossPct) return 'aaj ka max-loss limit lag chuka, kal try karo';
    return null;
  }
  function positionSizeAmt(m) {
    const mult = clamp(state.strategy.knobs.sizeMultiplier, 0.1, 2);
    return Math.max(0, m.equity * (state.risk.maxRiskPerTradePct / 100) * mult);
  }
  function closePosition(m, idx, exitPrice, now, reason, marketKey) {
    const p = m.openPositions[idx];
    const gross = (p.side === 'buy' ? (exitPrice - p.entry) : (p.entry - exitPrice)) * p.qty;
    const fees = (p.entry + exitPrice) * p.qty * (FEE_PCT / 100); // backtest jaisa hi fee, warna paper result jhootha-achha dikhta hai
    const pnl = gross - fees;
    m.equity += pnl; m.balance = m.equity;
    m.openPositions.splice(idx, 1);
    m.closedTrades.unshift({
      id: p.id, symbol: p.symbol, side: p.side, entry: p.entry, exit: exitPrice, qty: p.qty,
      pnl, openedAt: p.openedAt, closedAt: now, reason, strategyVersion: state.strategyHistory.length,
    });
    if (m.closedTrades.length > TRADE_LOG_MAX) m.closedTrades.length = TRADE_LOG_MAX;
    m.equityCurve.push({ t: now, equity: Math.round(m.equity * 100) / 100 });
    if (m.equityCurve.length > EQUITY_POINTS_MAX) m.equityCurve.shift();
    m.lossStreak = pnl < 0 ? (m.lossStreak || 0) + 1 : 0;
    if (m.lossStreak >= state.risk.lossStreakForCooldown) m.pausedUntil = now + state.risk.cooldownAfterLossesMin * 60000;
    if (marketKey) pushMirrorEvent(marketKey, 'close', p.symbol, p.side, p.qty, exitPrice);
    state.totalClosedSinceLearn = (state.totalClosedSinceLearn || 0) + 1;
    if (state.totalClosedSinceLearn >= LEARN_EVERY_N_TRADES) {
      state.totalClosedSinceLearn = 0;
      runLearningCycle().catch((e) => console.error('[trade-lab] learning cycle failed:', e.message));
    }
  }

  // ---- auto stop-loss / take-profit — price-feed poller --------------------
  // Crypto uses Binance's free public ticker (no key needed, symbols already match, e.g. BTCUSDT).
  // NSE/forex have no free no-key feed wired in here — their SL/TP stays inactive until a price
  // source is added (nse/forex positions still close fine via TradingView "close" signals/manual).
  async function fetchPrice(market, symbol) {
    if (market !== 'crypto') return null;
    try {
      const r = await fetch(`https://data-api.binance.vision/api/v3/ticker/price?symbol=${encodeURIComponent(symbol)}`);
      if (!r.ok) return null;
      const d = await r.json();
      const p = Number(d && d.price);
      return Number.isFinite(p) ? p : null;
    } catch (e) { return null; }
  }
  async function checkStopsAndTargets() {
    for (const market of MARKETS) {
      const m = state.markets[market];
      if (!m.enabled || !m.openPositions.length) continue;
      for (let i = m.openPositions.length - 1; i >= 0; i--) {
        const p = m.openPositions[i];
        const price = await fetchPrice(market, p.symbol);
        if (price == null) continue;
        const movePct = ((price - p.entry) / p.entry) * 100 * (p.side === 'buy' ? 1 : -1);
        if (m.slPct > 0 && movePct <= -m.slPct) { closePosition(m, i, price, Date.now(), 'auto stop-loss hit', market); save(true); continue; }
        if (m.tpPct > 0 && movePct >= m.tpPct) { closePosition(m, i, price, Date.now(), 'auto take-profit hit', market); save(true); }
      }
    }
  }
  // Ava ka analyst: har 30 min regime + strategy vote (koi LLM kharcha nahi, koi order nahi)
  const analysis = {};
  async function analyseAll() {
    for (const market of MARKETS) {
      const q = await runQuantAnalysis(market);
      if (q) analysis[market] = { symbol: BACKTEST_SYMBOL[market], regime: q.regime.regime, action: q.decision.action, confidence: q.decision.confidence, at: Date.now() };
    }
  }
  function startAnalyst() {
    global.__tradeAnalysis = () => analysis;
    const tick = () => analyseAll().catch((e) => console.error('[trade-lab] analysis failed:', e.message));
    setTimeout(tick, 20000).unref();
    setInterval(tick, 30 * 60 * 1000).unref();
  }

  let priceWatcherTimer = null;
  function startPriceWatcher() {
    if (priceWatcherTimer) clearInterval(priceWatcherTimer);
    // 15s default (was 60s) — scalping-style SL/TP needs a tighter loop than swing trading does.
    // Binance's public ticker endpoint is lightweight/free, so this stays well within its limits
    // for a handful of open positions.
    priceWatcherTimer = setInterval(() => { checkStopsAndTargets().catch((e) => console.error('[trade-lab] SL/TP check failed:', e.message)); }, 15000);
  }

  // ---- Ava's learning loop (Gemini first, Groq fallback via callLLM) -----
  // llm-text: saari Gemini + Groq keys aur chalu models khud rotate karta hai
  async function askGemini(prompt) {
    try {
      const raw = String(await require('./llm-text').text(prompt, { maxTokens: 2000 }) || '');
      const m = raw.match(/\{[\s\S]*\}/);
      return m ? JSON.parse(m[0]) : null;
    } catch (e) {
      console.warn('[trade-lab] AI failed:', e.message);
      return callLLM ? callLLM(prompt) : null;
    }
  }
  // ---- Ava's "council" — not consciousness, just a well-known technique (multi-perspective
  // debate) that makes a single model's decision more robust and, importantly, TRANSPARENT:
  // instead of one black-box answer, three differently-briefed personas weigh in first, and
  // their actual opinions are stored with the proposal so the owner can read the reasoning,
  // not just the conclusion.
  async function askGeminiText(prompt) {
    try { return String(await require('./llm-text').text(prompt, { maxTokens: 500 }) || '').trim().slice(0, 500) || null; }
    catch (e) { console.warn('[trade-lab] council persona call failed:', e.message); return null; }
  }
  const COUNCIL_PERSONAS = [
    { name: 'Risk Guardian', brief: 'Tum hamesha sabse pehle ye dekhti ho ki is idea me kya galat ho sakta hai — drawdown, whipsaw, overconfidence. Cautious aur seedhi baat karti ho.' },
    { name: 'Strategy Optimist', brief: 'Tum data me opportunity dhoondti ho — kaise behtar kiya ja sakta hai, kaunsa pattern use karne layak hai. Constructive raho, par bina proof ke overpromise mat karo.' },
    { name: 'Market Skeptic', brief: 'Tum hamesha poochti ho "kya ye sach me pattern hai ya sirf chance/noise hai, sample size kitna chhota hai". Overfitting se bachaane wali awaaz ho.' },
  ];
  async function runCouncil(contextBlock) {
    const out = [];
    for (const p of COUNCIL_PERSONAS) {
      const prompt = `Tum "${p.name}" ho, Ava ki trading-decision council ka ek member. ${p.brief}\n\nContext:\n${contextBlock}\n\nApni raay sirf Hinglish me, 2-3 sentence me do. Sirf apni raay likho, kuch aur nahi (no JSON, no heading, no quotes).`;
      const opinion = await askGeminiText(prompt);
      if (opinion) out.push({ persona: p.name, opinion });
    }
    return out;
  }
  function councilBlock(council) {
    if (!council.length) return '';
    return `\n\nTeen internal advisors ki raay already le chuki ho (Risk Guardian, Strategy Optimist, Market Skeptic):\n${council.map((c) => `- ${c.persona}: ${c.opinion}`).join('\n')}\nAb inki baaton ko dekh kar, khud final decision lo — kisi ek ki andhi taqleed mat karo, apna judgement use karo.`;
  }

  async function runLearningCycle() {
    const allClosed = MARKETS.flatMap((mk) => state.markets[mk].closedTrades.slice(0, 20).map((t) => Object.assign({ market: mk }, t)));
    if (allClosed.length < 5) return; // not enough data to learn anything yet
    allClosed.sort((a, b) => b.closedAt - a.closedAt);
    const sample = allClosed.slice(0, 20);
    const wins = sample.filter((t) => t.pnl > 0).length;
    const winRate = Math.round((wins / sample.length) * 100);
    const avgPnl = sample.reduce((s, t) => s + t.pnl, 0) / sample.length;
    const summary = sample.map((t) => `${t.market} ${t.symbol} ${t.side} entry ${t.entry} exit ${t.exit} pnl ${t.pnl.toFixed(2)} (${t.reason || ''})`).join('\n');
    const contextBlock = `Tum Ava ho, ek paper-trading assistant jo sirf FAKE/demo money ke saath seekh rahi ho — koi real paisa involve nahi hai.
Pichli ${sample.length} trades:
${summary}
Win rate: ${winRate}%, average PnL per trade: ${avgPnl.toFixed(2)}.
Abhi ki strategy note: "${state.strategy.text}"
Abhi ke knobs: ${JSON.stringify(state.strategy.knobs)}`;
    const council = await runCouncil(contextBlock);
    const prompt = contextBlock + councilBlock(council) + `

In results se seekh kar EK chhota, concrete tweak suggest karo (jaise: kis tarah ke signals skip karne chahiye, position size kam/zyada karna chahiye, waqt/volatility ka koi filter). Tum risk limits (max loss, max open positions, max trades/din, cooldown) KABHI nahi badal sakti — wo hamesha sirf owner control me hain, tum sirf apni strategy note aur in teen knobs tak limited ho: minConfidence (0 se 1), skipHighVol (true/false), sizeMultiplier (0.1 se 2).
Sirf JSON return karo, kuch aur text nahi: {"summary": "Hinglish me 1-2 sentence: kya pattern dikha", "why": "1-2 sentence: ye tweak kyun karna chahiye", "newText": "updated strategy note, Hinglish, 400 characters se kam", "knobs": {"minConfidence": 0-1, "skipHighVol": true|false, "sizeMultiplier": 0.1-2}}`;
    const out = await askGemini(prompt);
    if (!out || typeof out.newText !== 'string' || !out.newText.trim()) return;
    const knobs = {
      minConfidence: clamp(out.knobs && out.knobs.minConfidence, 0, 1),
      skipHighVol: !!(out.knobs && out.knobs.skipHighVol),
      sizeMultiplier: clamp(out.knobs && out.knobs.sizeMultiplier, 0.1, 2),
    };
    state.proposals.push({
      id: nid(), createdAt: new Date().toISOString(), status: 'pending',
      summary: String(out.summary || '').slice(0, 300), why: String(out.why || '').slice(0, 300),
      oldText: state.strategy.text, newText: String(out.newText).slice(0, 500),
      oldKnobs: Object.assign({}, state.strategy.knobs), newKnobs: knobs,
      basedOnTrades: sample.length, winRateAtProposal: winRate, council,
    });
    if (state.proposals.length > 20) state.proposals = state.proposals.slice(-20);
    save(true);
  }

  // Grounding notes so Ava designs from real quant practice, not pure guesswork.
  // (paraphrased from public research on algo-trading strategy families — not any one source's wording)
  const RESEARCH_NOTES = `Algo-trading strategies broadly 3 families me aate hain:
1) TREND-FOLLOWING (e.g. EMA/MACD crossover): trending market me acha chalta hai, par sideways/range-bound market me baar-baar galat (whipsaw) signals deta hai.
2) MEAN-REVERSION (e.g. RSI, Bollinger Bands): range-bound market me acha chalta hai ("price apne average par wapas aata hai"), par ek strong breakout/trend me baar-baar galat side par phass jaata hai.
3) REGIME-ADAPTIVE HYBRID: pehle dekho market trend me hai ya range me (jaise ADX ya moving-average slope se), phir us hisaab se trend-following ya mean-reversion switch karo. Research ye dikhata hai ki ye hybrid approach dono pure strategies se zyada robust hota hai, kyunki har single-regime strategy kisi na kisi market condition me fail hoti hai.
Risk management hamesha strategy se alag rakha jaata hai (position sizing, stop-loss, max loss) — ye is system me already risk-lab/owner ke control me hai, Ava ko sirf ENTRY/EXIT LOGIC design karni hai.`;

  // Default symbol per market used just for pulling a representative price history to backtest
  // against (real data — Binance for crypto, Yahoo Finance for nse/forex, both free/no-key).
  const BACKTEST_SYMBOL = { nse: 'NIFTY', crypto: 'BTCUSDT', forex: 'EURUSD' };

  // ---- quant AI layer (backend/quant-ai/) — regime detection, pattern recognition, a crude
  // prediction model, a risk model, and 9 more strategies, merged as a LIBRARY into this one
  // Trading Lab (same ledger, same dashboard) rather than as a second, separate trading system.
  function yahooSymbolFor(market, s) {
    if (s.startsWith('^') || s.includes('.') || s.includes('=')) return s;
    if (market === 'forex') return s + '=X';
    return s === 'NIFTY' ? '^NSEI' : s === 'BANKNIFTY' ? '^NSEBANK' : s + '.NS';
  }
  async function fetchOHLCV(market, symbol, tf) {
    if (market === 'crypto') {
      const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${tf}&limit=300`);
      if (!r.ok) throw new Error('Binance HTTP ' + r.status);
      return (await r.json()).map((k) => ({ t: k[0], o: Number(k[1]), h: Number(k[2]), l: Number(k[3]), c: Number(k[4]), v: Number(k[5]) }));
    }
    const range = tf === '1d' ? '2y' : tf === '1h' ? '3mo' : '1mo';
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbolFor(market, symbol))}?interval=${tf}&range=${range}`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) throw new Error('Yahoo HTTP ' + r.status);
    const d = await r.json();
    const x = d.chart && d.chart.result && d.chart.result[0];
    if (!x || !x.timestamp) throw new Error('data nahi mila');
    const q = x.indicators.quote[0];
    return x.timestamp.map((t, i) => ({ t: t * 1000, o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], v: q.volume[i] }))
      .filter((k) => Number.isFinite(k.c) && k.c > 0);
  }
  async function runQuantAnalysis(market) {
    try {
      const strategies = require('./quant-ai/strategies');
      const decisionEngine = require('./quant-ai/ai/decision');
      const regimeMod = require('./quant-ai/ai/regime');
      const candles = await fetchOHLCV(market, BACKTEST_SYMBOL[market], '1h');
      if (!candles || candles.length < 60) return null;
      const signals = strategies.runAll(candles).map((s) => ({ name: s.name, family: s.family, signal: s.signal, strength: s.strength }));
      const decision = decisionEngine.decide(candles, signals, []); // no news text source wired — sentiment stays neutral
      const regime = regimeMod.detectRegime(candles);
      return { signals, decision, regime };
    } catch (e) { console.warn('[trade-lab] quant analysis failed:', e.message); return null; }
  }
  async function runRealBacktest(market) {
    try {
      const autoTrader = require('./auto-trader');
      const symbol = BACKTEST_SYMBOL[market];
      const list = await autoTrader.candles(market, symbol, '1h');
      if (!list || list.length < 60) return null;
      const ranked = autoTrader.rank(list, 2, 4); // same default 2%/4% SL/TP as our own risk settings
      return { symbol, candleCount: list.length, ranked };
    } catch (e) { console.warn('[trade-lab] real backtest failed:', e.message); return null; }
  }

  async function runStrategyDesign(market) {
    const m = state.markets[market];
    const perf = m.closedTrades.length
      ? `Is market me ab tak ${m.closedTrades.length} trades close hui, win rate ${Math.round((m.closedTrades.filter((t) => t.pnl > 0).length / m.closedTrades.length) * 100)}%.`
      : `Is market me abhi tak koi trade history nahi hai (naya shuru ho raha hai).`;
    const prior = state.designedStrategies[market] ? `Pichli design thi: "${state.designedStrategies[market].approach}" — ${state.designedStrategies[market].rationale}` : 'Pehli baar design ho rahi hai.';
    const backtest = await runRealBacktest(market);
    const backtestBlock = backtest
      ? `\n\nREAL historical backtest (${backtest.symbol}, ${backtest.candleCount} 1h candles, Binance/Yahoo se, fees ke saath): har strategy akele chala kar:\n${backtest.ranked.map((r) => `- ${r.name}: ${r.trades} trades, win rate ${r.winRate}%, return ${r.returnPct}%, max drawdown ${r.maxDrawdownPct}%`).join('\n')}\nYe GUESS nahi, asli price history par chala hua result hai — apni design isi evidence se ground karo, sirf general research se nahi.`
      : '\n\n(Real backtest is baar fetch nahi ho paya — general research se hi design karo.)';
    const quant = await runQuantAnalysis(market);
    const quantBlock = quant
      ? `\n\nQuant AI layer (9 strategies ka vote + regime detection + prediction model, abhi ke data par): regime abhi "${quant.regime.regime}" hai. Strategies ka vote: ${quant.signals.filter((s) => s.signal !== 'hold').map((s) => `${s.name}=${s.signal}(${s.strength})`).join(', ') || 'sab hold'}. Combined decision: ${quant.decision.action} (confidence ${quant.decision.confidence}). ${quant.decision.note}`
      : '';
    const designContext = `Market: ${market} (${market === 'nse' ? 'Indian stocks, NSE' : market === 'crypto' ? 'Crypto, usually higher volatility' : 'Forex'}).\n${perf}\n${prior}\nResearch background: ${RESEARCH_NOTES}${backtestBlock}${quantBlock}`;
    const council = await runCouncil(designContext);
    const prompt = `Tum Ava ho, ek trading-strategy designer jo sirf PAPER/demo trading ke liye Pine Script v5 (TradingView) strategy banati ho — koi real paisa involve nahi.

Research background (general quant practice, tumhe isi se ground hona hai, pure guess nahi karna):
${RESEARCH_NOTES}

Market: ${market} (${market === 'nse' ? 'Indian stocks, NSE' : market === 'crypto' ? 'Crypto, usually higher volatility' : 'Forex'}).
${perf}
${prior}${backtestBlock}${quantBlock}${councilBlock(council)}${avaMindFlavorBlock()}

Market/timeframe ke hisaab se sabse sahi family (trend-following / mean-reversion / regime-adaptive hybrid) choose karo aur ek COMPLETE, VALID Pine Script v5 "strategy()" likho jo:
- entry/exit logic khud implement kare (indicators: EMA/SMA/RSI/MACD/Bollinger/ADX jo bhi chuno)
- "strategy.entry" aur "strategy.close" calls use kare
- EK alertcondition() ya alert() call ho jisse webhook alert_message me yeh JSON jaaye: {{"symbol": syminfo.ticker, "side": "buy" ya "sell" ya "close", "price": close}}
- Comments me Hinglish me har indicator/condition ka reason likha ho

Sirf JSON return karo, kuch aur text nahi:
{"approach": "chhota naam, jaise 'EMA20/50 + RSI regime-adaptive'", "rationale": "Hinglish me 2-3 sentence: kyun ye approach is market ke liye", "pineScript": "poora valid Pine Script v5 code, \\n se line breaks", "riskNotes": "Hinglish me 1 sentence: is strategy ka kya weakness ho sakta hai"}`;
    const out = await askGemini(prompt);
    if (!out || typeof out.pineScript !== 'string' || !out.pineScript.trim()) return null;
    const prop = {
      id: nid(), createdAt: new Date().toISOString(), status: 'pending', market,
      approach: String(out.approach || 'Untitled').slice(0, 120),
      rationale: String(out.rationale || '').slice(0, 500),
      riskNotes: String(out.riskNotes || '').slice(0, 300),
      pineScript: String(out.pineScript).slice(0, 12000),
      council, backtest: backtest ? { symbol: backtest.symbol, candleCount: backtest.candleCount, ranked: backtest.ranked } : null,
      quant: quant ? { regime: quant.regime, signals: quant.signals, decision: quant.decision } : null,
    };
    state.pineProposals.unshift(prop);
    if (state.pineProposals.length > 30) state.pineProposals.length = 30;
    save(true);
    return prop;
  }

  // Standard bot-performance stats (win rate / profit factor / max drawdown / avg win-loss) —
  // the same handful of numbers most algo-trading dashboards report, computed from our own ledger.
  function computeAnalytics(m) {
    const t = m.closedTrades;
    if (!t.length) return { winRate: 0, profitFactor: null, maxDrawdownPct: 0, avgWin: 0, avgLoss: 0, trades: 0 };
    const wins = t.filter((x) => x.pnl > 0), losses = t.filter((x) => x.pnl < 0);
    const grossWin = wins.reduce((s, x) => s + x.pnl, 0), grossLoss = Math.abs(losses.reduce((s, x) => s + x.pnl, 0));
    let peak = m.equityCurve[0] ? m.equityCurve[0].equity : m.equity, maxDD = 0;
    for (const pt of m.equityCurve) { if (pt.equity > peak) peak = pt.equity; const dd = peak > 0 ? ((peak - pt.equity) / peak) * 100 : 0; if (dd > maxDD) maxDD = dd; }
    return {
      winRate: Math.round((wins.length / t.length) * 100),
      profitFactor: grossLoss > 0 ? Math.round((grossWin / grossLoss) * 100) / 100 : (grossWin > 0 ? null : 0), // null = no losses yet to divide by
      maxDrawdownPct: Math.round(maxDD * 100) / 100,
      avgWin: wins.length ? Math.round((grossWin / wins.length) * 100) / 100 : 0,
      avgLoss: losses.length ? Math.round((grossLoss / losses.length) * 100) / 100 : 0,
      trades: t.length,
    };
  }

  function publicMarket(m) {
    return {
      enabled: m.enabled, autoTrade: m.autoTrade, balance: Math.round(m.balance * 100) / 100,
      equity: Math.round(m.equity * 100) / 100, openPositions: m.openPositions,
      closedTrades: m.closedTrades.slice(0, 30), equityCurve: m.equityCurve.slice(-200),
      tradesToday: m.tradesToday, lossStreak: m.lossStreak, pausedUntil: m.pausedUntil,
      slPct: m.slPct, tpPct: m.tpPct, analytics: computeAnalytics(m),
    };
  }

  // ---- webhook: TradingView alert body -> { symbol, side: 'buy'|'sell'|'close', price, note } ----
  // Alert message in TradingView (Settings -> Notifications -> Webhook URL):
  //   https://aureone.onrender.com/api/sentinel/trade-lab-api/webhook/crypto?key=YOUR_SECRET
  //   body: {"symbol":"{{ticker}}","side":"buy","price":{{close}},"note":"{{strategy.order.alert_message}}"}
  router.post('/webhook/:market', express.json({ limit: '8kb' }), (req, res) => {
    const market = String(req.params.market || '').toLowerCase();
    if (!MARKETS.includes(market)) return res.status(404).json({ ok: false, error: 'unknown market (nse/crypto/forex)' });
    const given = String(req.query.key || req.headers['x-trade-secret'] || '');
    if (!given || given !== state.secret) return res.status(401).json({ ok: false, error: 'bad secret' });
    const b = req.body || {};
    const symbol = String(b.symbol || b.ticker || '').slice(0, 20).toUpperCase();
    const side = String(b.side || b.action || '').toLowerCase();
    const price = Number(b.price != null ? b.price : b.close);
    if (!symbol || !['buy', 'sell', 'close'].includes(side) || !Number.isFinite(price) || price <= 0) {
      return res.status(400).json({ ok: false, error: 'symbol, side (buy/sell/close) aur price chahiye' });
    }
    const m = state.markets[market];
    const now = Date.now();
    if (!m.enabled) return res.json({ ok: true, skipped: 'ye market abhi band hai' });
    if (!m.autoTrade) {
      logEvent && logEvent('trade-signal', market, `${side} ${symbol} @ ${price} (auto-trade OFF, sirf log hua)`);
      return res.json({ ok: true, skipped: 'auto-trade off hai, signal sirf log hua' });
    }
    if (side === 'close') {
      const idx = m.openPositions.findIndex((p) => p.symbol === symbol);
      if (idx === -1) return res.json({ ok: true, skipped: 'is symbol me koi open position nahi mili' });
      closePosition(m, idx, price, now, 'TradingView signal: close', market);
      save();
      return res.json({ ok: true, closed: true });
    }
    const gate = riskGate(m, now);
    if (gate) { logEvent && logEvent('trade-blocked', market, `${side} ${symbol}: ${gate}`); return res.json({ ok: true, skipped: gate }); }
    if (m.openPositions.find((p) => p.symbol === symbol)) return res.json({ ok: true, skipped: 'is symbol me already position khuli hai' });
    const sizeAmt = positionSizeAmt(m);
    if (sizeAmt < 1) return res.json({ ok: true, skipped: 'position size ~0 (risk cap/equity check karo)' });
    const qty = sizeAmt / price;
    m.openPositions.push({ id: nid(), symbol, side, entry: price, qty, openedAt: now, note: String(b.note || '').slice(0, 200) });
    m.tradesToday++;
    pushMirrorEvent(market, 'open', symbol, side, qty, price);
    logEvent && logEvent('trade-opened', market, `${side} ${symbol} @ ${price}, qty ${qty.toFixed(4)}`);
    save();
    res.json({ ok: true, opened: true, qty });
  });

  // ---- MT5 mirror feed: polled by the AureonMirrorEA.mq5 Expert Advisor --
  // Plain-text, pipe-delimited (one event per line) so the MQL5 side needs no JSON parser:
  //   id|ts|action|symbol|side|qty|price
  router.get('/mt5-feed/:market', (req, res) => {
    const market = String(req.params.market || '').toLowerCase();
    if (!MARKETS.includes(market)) return res.status(404).type('text/plain').send('unknown market');
    const given = String(req.query.key || req.headers['x-trade-secret'] || '');
    if (!given || given !== state.secret) return res.status(401).type('text/plain').send('bad secret');
    const afterTs = Number(req.query.afterTs || 0) || 0;
    const events = (state.mirrorEvents[market] || []).filter((e) => e.ts > afterTs);
    res.type('text/plain').send(events.map((e) => [e.id, e.ts, e.action, e.symbol, e.side, e.qty, e.price].join('|')).join('\n'));
  });

  // ---- owner API (behind Sentinel's apiGate) ------------------------------
  router.get('/state', async (req, res) => {
    await ready;
    res.json({
      ok: true, secret: state.secret, risk: state.risk, strategy: state.strategy,
      markets: Object.fromEntries(MARKETS.map((mk) => [mk, publicMarket(state.markets[mk])])),
      proposals: state.proposals.filter((p) => p.status === 'pending'),
      strategyHistory: state.strategyHistory.slice(0, 10),
      pineProposals: state.pineProposals.filter((p) => p.status === 'pending'),
      designedStrategies: state.designedStrategies,
      avaMind: avaMindSummary(),
    });
  });

  router.post('/risk-preset', (req, res) => {
    auth.action(req, 'trade-lab risk preset: ' + (req.body && req.body.preset));
    const preset = String(req.body && req.body.preset || '');
    if (preset === 'scalping') {
      // tighter SL/TP, many more trades allowed per day, shorter cooldown — matched to
      // scalping's much higher trade frequency and much smaller per-trade target
      state.risk.maxRiskPerTradePct = Math.min(state.risk.maxRiskPerTradePct, 0.5);
      state.risk.maxOpenPositionsPerMarket = 3;
      state.risk.maxTradesPerDay = 60;
      state.risk.cooldownAfterLossesMin = 10;
      state.risk.lossStreakForCooldown = 4;
      if (req.body.market && MARKETS.includes(req.body.market)) {
        state.markets[req.body.market].slPct = 0.3;
        state.markets[req.body.market].tpPct = 0.6;
      }
    } else if (preset === 'swing') {
      Object.assign(state.risk, DEFAULT_RISK);
      if (req.body.market && MARKETS.includes(req.body.market)) {
        state.markets[req.body.market].slPct = 2;
        state.markets[req.body.market].tpPct = 4;
      }
    } else return res.status(400).json({ ok: false, error: 'unknown preset' });
    save(true);
    res.json({ ok: true, risk: state.risk });
  });

  router.post('/settings', (req, res) => {
    auth.action(req, 'trade-lab settings');
    const b = req.body || {};
    if (b.risk) {
      state.risk.maxRiskPerTradePct = clamp(b.risk.maxRiskPerTradePct, 0.1, 10);
      state.risk.maxOpenPositionsPerMarket = clamp(Math.round(b.risk.maxOpenPositionsPerMarket), 1, 10);
      state.risk.maxTradesPerDay = clamp(Math.round(b.risk.maxTradesPerDay), 1, 100);
      state.risk.maxDailyLossPct = clamp(b.risk.maxDailyLossPct, 0.5, 50);
      state.risk.cooldownAfterLossesMin = clamp(Math.round(b.risk.cooldownAfterLossesMin), 1, 1440);
      state.risk.lossStreakForCooldown = clamp(Math.round(b.risk.lossStreakForCooldown), 1, 10);
    }
    if (b.market && MARKETS.includes(b.market)) {
      if (b.resetBalance != null) {
        const bal = clamp(b.resetBalance, 100, 100000000);
        state.markets[b.market] = freshMarket(bal);
      }
      if (b.setEquity != null) {
        // Owner manually setting the number — trade history, open positions, everything
        // else stays exactly as it was. Not the same as resetBalance, which wipes the slate.
        const m2 = state.markets[b.market];
        m2.equity = clamp(b.setEquity, 0, 100000000);
        m2.balance = m2.equity;
        m2.equityCurve.push({ t: Date.now(), equity: Math.round(m2.equity * 100) / 100 });
        if (m2.equityCurve.length > EQUITY_POINTS_MAX) m2.equityCurve.shift();
      }
      const m = state.markets[b.market];
      if (typeof b.enabled === 'boolean') m.enabled = b.enabled;
      if (typeof b.autoTrade === 'boolean') m.autoTrade = b.autoTrade;
      if (b.slPct != null) m.slPct = clamp(b.slPct, 0, 50);
      if (b.tpPct != null) m.tpPct = clamp(b.tpPct, 0, 100);
    }
    save(true);
    res.json({ ok: true, risk: state.risk });
  });

  router.post('/secret/rotate', (req, res) => {
    if (!auth.stepUp(req, res)) return;
    auth.action(req, 'trade-lab rotate webhook secret');
    state.secret = nid() + nid();
    save(true);
    res.json({ ok: true, secret: state.secret });
  });

  router.post('/positions/:market/:id/close', (req, res) => {
    auth.action(req, 'trade-lab manual close');
    const m = state.markets[String(req.params.market)];
    if (!m) return res.status(404).json({ ok: false, error: 'market nahi mila' });
    const idx = m.openPositions.findIndex((p) => p.id === req.params.id);
    if (idx === -1) return res.status(404).json({ ok: false, error: 'position nahi mili' });
    const price = Number(req.body && req.body.price);
    if (!Number.isFinite(price) || price <= 0) return res.status(400).json({ ok: false, error: 'exit price chahiye' });
    closePosition(m, idx, price, Date.now(), 'manual close', String(req.params.market));
    save();
    res.json({ ok: true });
  });

  router.post('/proposals/:id/approve', (req, res) => {
    if (!auth.stepUp(req, res)) return;
    auth.action(req, 'trade-lab approve strategy');
    const p = state.proposals.find((x) => x.id === req.params.id && x.status === 'pending');
    if (!p) return res.status(404).json({ ok: false, error: 'proposal nahi mili (shayad already decide ho chuki)' });
    state.strategyHistory.unshift({ id: p.id, at: new Date().toISOString(), oldText: p.oldText, newText: p.newText, oldKnobs: p.oldKnobs, newKnobs: p.newKnobs, why: p.why });
    if (state.strategyHistory.length > HISTORY_MAX) state.strategyHistory.length = HISTORY_MAX;
    state.strategy.text = p.newText;
    state.strategy.knobs = p.newKnobs;
    p.status = 'approved';
    save(true);
    res.json({ ok: true });
  });

  router.post('/proposals/:id/reject', (req, res) => {
    auth.action(req, 'trade-lab reject strategy');
    const p = state.proposals.find((x) => x.id === req.params.id && x.status === 'pending');
    if (!p) return res.status(404).json({ ok: false, error: 'proposal nahi mili' });
    p.status = 'rejected';
    save(true);
    res.json({ ok: true });
  });

  router.post('/strategy/rollback/:historyId', (req, res) => {
    if (!auth.stepUp(req, res)) return;
    auth.action(req, 'trade-lab rollback strategy');
    const h = state.strategyHistory.find((x) => x.id === req.params.historyId);
    if (!h) return res.status(404).json({ ok: false, error: 'history entry nahi mili' });
    state.strategy.text = h.oldText;
    state.strategy.knobs = h.oldKnobs;
    save(true);
    res.json({ ok: true });
  });

  const summary = () => Object.fromEntries(MARKETS.map((mk) => {
    const m = state.markets[mk];
    const all = m.closedTrades;
    const start = m.equity - all.reduce((s, t) => s + t.pnl, 0);
    return [mk, { paperMoney: true, equity: Math.round(m.equity * 100) / 100, openPositions: m.openPositions.length, autoTrade: m.autoTrade, ...tradeStats.stats(all, start) }];
  }));
  global.__tradeLabSummary = summary; // MCP connector ke liye, read-only

  router.get('/stats', (req, res) => {
    if (!auth.stepUp(req, res)) return;
    res.json({ ok: true, markets: summary() });
  });

  router.get('/validate/:market', async (req, res) => {
    if (!auth.stepUp(req, res)) return;
    const market = String(req.params.market);
    if (!MARKETS.includes(market)) return res.status(404).json({ ok: false, error: 'unknown market' });
    try {
      const list = await require('./auto-trader').candles(market, BACKTEST_SYMBOL[market], '1h');
      const m = state.markets[market];
      res.json(tradeStats.walkForward(list, m.slPct, m.tpPct));
    } catch (e) { res.status(502).json({ ok: false, error: 'market data fetch nahi ho paya' }); }
  });

  router.get('/backtest/:market', async (req, res) => {
    if (!auth.stepUp(req, res)) return;
    const market = String(req.params.market);
    if (!MARKETS.includes(market)) return res.status(404).json({ ok: false, error: 'unknown market' });
    const bt = await runRealBacktest(market);
    if (!bt) return res.status(502).json({ ok: false, error: 'backtest data fetch nahi ho paya' });
    res.json({ ok: true, ...bt });
  });

  router.post('/design/:market', async (req, res) => {
    if (!auth.stepUp(req, res)) return;
    const market = String(req.params.market);
    if (!MARKETS.includes(market)) return res.status(404).json({ ok: false, error: 'unknown market' });
    auth.action(req, 'trade-lab design strategy: ' + market);
    await ready;
    try {
      const prop = await runStrategyDesign(market);
      if (!prop) return res.status(502).json({ ok: false, error: 'Ava se valid strategy nahi mil payi, dobara try karo' });
      res.json({ ok: true, proposal: prop });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.post('/pine/:id/approve', (req, res) => {
    if (!auth.stepUp(req, res)) return;
    auth.action(req, 'trade-lab approve pine strategy');
    const p = state.pineProposals.find((x) => x.id === req.params.id && x.status === 'pending');
    if (!p) return res.status(404).json({ ok: false, error: 'proposal nahi mili' });
    p.status = 'approved';
    state.designedStrategies[p.market] = { approach: p.approach, rationale: p.riskNotes, pineScript: p.pineScript, approvedAt: new Date().toISOString() };
    save(true);
    res.json({ ok: true });
  });

  router.post('/pine/:id/reject', (req, res) => {
    auth.action(req, 'trade-lab reject pine strategy');
    const p = state.pineProposals.find((x) => x.id === req.params.id && x.status === 'pending');
    if (!p) return res.status(404).json({ ok: false, error: 'proposal nahi mili' });
    p.status = 'rejected';
    save(true);
    res.json({ ok: true });
  });

  router.get('/export/:market.csv', (req, res) => {
    const market = String(req.params.market);
    const m = state.markets[market];
    if (!m) return res.status(404).send('unknown market');
    const rows = ['id,symbol,side,entry,exit,qty,pnl,openedAt,closedAt,reason'];
    for (const t of m.closedTrades) {
      rows.push([t.id, t.symbol, t.side, t.entry, t.exit, t.qty, t.pnl.toFixed(2), new Date(t.openedAt).toISOString(), new Date(t.closedAt).toISOString(), `"${(t.reason || '').replace(/"/g, '""')}"`].join(','));
    }
    res.type('text/csv').attachment(`aureon-${market}-trades.csv`).send(rows.join('\n'));
  });

  router.post('/learn-now', async (req, res) => {
    if (!auth.stepUp(req, res)) return;
    auth.action(req, 'trade-lab force learn');
    await ready;
    await runLearningCycle();
    res.json({ ok: true, proposals: state.proposals.filter((p) => p.status === 'pending') });
  });

  // ---- dashboard page ------------------------------------------------------
  const PAGE = String.raw`<!DOCTYPE html><html lang="hi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Trading Lab · Aureon</title>
<style>
:root{--bg:#070914;--bg2:#0c1024;--card:rgba(18,22,52,.62);--bd:rgba(120,110,255,.30);--tx:#eef0ff;--mu:#9aa0c8;--ac:#8b7bff;--ok:#3ee0a0;--danger:#ff6b8b;--warn:#ffc15e}
*{box-sizing:border-box}html{background:#070914}
body{font:14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:var(--tx);margin:0;max-width:980px;padding:max(14px,env(safe-area-inset-top)) 14px 50px;background:radial-gradient(900px 520px at 6% -6%,rgba(139,92,246,.38),transparent 60%),radial-gradient(800px 520px at 104% 30%,rgba(34,211,238,.20),transparent 60%),#070914;background-attachment:fixed}
h1{background:linear-gradient(90deg,#c9b8ff,#7fe3ff);-webkit-background-clip:text;background-clip:text;color:transparent;font-size:22px;margin:10px 0 2px}
h2{color:#d9d4ff;font-size:16px;margin:22px 0 8px}
.sub{color:var(--mu);margin:0 0 14px}
.card{background:var(--card);border:1px solid var(--bd);border-radius:16px;padding:14px;margin-bottom:12px;backdrop-filter:blur(14px)}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.tabs{display:flex;gap:6px;margin-bottom:12px;flex-wrap:wrap}
.tab{padding:7px 14px;border-radius:99px;border:1px solid var(--bd);color:var(--mu);cursor:pointer;background:transparent;font-weight:600}
.tab.act{background:linear-gradient(135deg,#7c5cff,#3aa8ff);color:#fff;border-color:transparent}
.mgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin:8px 0}
.mstat{background:rgba(20,24,64,.6);border:1px solid var(--bd);border-radius:10px;padding:10px 12px}
.mstat b{display:block;font-size:17px}
.mstat small{color:var(--mu)}
table{width:100%;border-collapse:collapse;font-size:12.5px}
th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--bd)}
th{color:var(--mu);font-weight:600}
.pos{color:var(--ok)}.neg{color:var(--danger)}
button{background-image:linear-gradient(135deg,#7c5cff,#3aa8ff);color:#fff;border:0;border-radius:8px;padding:8px 13px;font-weight:600;cursor:pointer}
button.g{background-image:none;background:var(--bg2);border:1px solid var(--bd);color:var(--tx)}
button.d{background-image:none;background:var(--danger)}
button:disabled{opacity:.5}
input[type=text],input[type=number],textarea{background:rgba(10,12,34,.8);border:1px solid var(--bd);color:var(--tx);border-radius:10px;padding:7px 10px;font:inherit}
label{color:var(--mu);font-size:12px;display:block;margin:8px 0 3px}
.toggle{display:flex;align-items:center;gap:8px}
.pill{font-size:11px;padding:2px 9px;border-radius:99px;border:1px solid var(--bd);color:var(--mu)}
.pill.on{color:var(--ok);border-color:var(--ok)}
.pill.off{color:var(--mu)}
.propcard{border-left:3px solid var(--ac);padding:10px 12px;margin:8px 0;background:rgba(139,123,255,.07);border-radius:0 10px 10px 0}
code{background:rgba(10,12,34,.8);padding:1px 5px;border-radius:5px;font-size:11.5px;word-break:break-all}
.copybar{display:flex;gap:6px;align-items:center}
#msg{min-height:18px;font-size:12.5px}
</style></head><body>
<a href="/api/sentinel/dashboard" style="color:var(--ac);text-decoration:none;font-size:14px">← Sentinel Dashboard</a>
<a href="/api/sentinel/dashboard" onclick="if(history.length>1){history.back();return false}" aria-label="Back" style="position:fixed;left:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:2147483000;padding:10px 16px;border-radius:99px;background:#1c2050;color:#fff;border:1px solid #6a5cff;font:600 14px system-ui,sans-serif;text-decoration:none">&#8592; Back</a>
<h1>📈 Trading Lab</h1>
<p class="sub">Paper-trading hi hai — koi real broker connect nahi, koi asli paisa nahi. Ava sirf TradingView ke signals risk-managed tareeke se execute karti hai aur apne results se seekhti hai.</p>

<div class="card">
  <h2 style="margin-top:0">⚙️ Risk limits (sirf aap badal sakte hain, Ava nahi)</h2>
  <div class="mgrid" id="riskGrid"></div>
  <div class="row" style="margin-top:8px"><button id="saveRisk">Risk limits save karo</button><button class="g" data-preset="scalping">⚡ Scalping preset</button><button class="g" data-preset="swing">🐢 Swing preset (default)</button><span id="riskMsg"></span></div>
</div>

<div class="tabs" id="tabs"></div>
<div id="marketPane"></div>

<div class="card">
  <h2 style="margin-top:0">🔗 TradingView webhook</h2>
  <p class="sub" style="margin:0 0 8px">Pine script alert ka Webhook URL (apna secret neeche se copy karo):</p>
  <div class="copybar"><code id="wh-crypto"></code></div>
  <p class="sub" style="margin:10px 0 4px">Alert message (JSON):</p>
  <code>{"symbol":"{{ticker}}","side":"buy","price":{{close}},"note":"{{strategy.order.alert_message}}"}</code>
  <div class="row" style="margin-top:10px"><span class="pill">secret: <span id="secretShown">••••</span></span><button class="g" id="showSecret">Dikhao</button><button class="g" id="rotateSecret">🔄 Naya secret banao</button></div>
</div>

<div class="card">
  <h2 style="margin-top:0">🧠 Ava ki strategy <span id="avaMindBadge" class="pill" style="font-weight:400"></span></h2>
  <p id="stratText" style="white-space:pre-wrap"></p>
  <div class="row" id="knobsRow"></div>
  <div class="row" style="margin-top:10px"><button class="g" id="learnNow">Ava se abhi review karwao</button></div>
  <div id="proposals"></div>
  <details style="margin-top:10px"><summary style="cursor:pointer;color:var(--ac)">Strategy history</summary><div id="stratHistory"></div></details>
</div>

<div class="card">
  <h2 style="margin-top:0">🔬 Ava ke design proposals (<span id="pp-market"></span>)</h2>
  <p class="sub" style="margin:0 0 8px">Ava ne research ke base par khud Pine Script strategy banayi hai — review karke Approve/Reject karo.</p>
  <div id="pineProposals"></div>
</div>
<div id="msg"></div>

<script src="https://s3.tradingview.com/tv.js"></script>
<script>
const API='/api/sentinel/trade-lab-api';
async function af(u,o){const r=await fetch(API+u,Object.assign({headers:{'Content-Type':'application/json','x-owner-code':localStorage.getItem('sentinel_owner_code')||''}},o));if(r.status===401){location.href='/api/sentinel/dashboard';throw new Error('login chahiye')}return r}
let STATE=null, activeMarket='crypto';
const DEFAULT_TV_SYMBOL={nse:'NSE:NIFTY',crypto:'BINANCE:BTCUSDT',forex:'FX_IDC:EURUSD'};
function drawChart(symbol){
  var el=document.getElementById('tvchart'); if(!el) return;
  el.innerHTML='';
  if(typeof TradingView==='undefined'){ el.innerHTML='<p class="sub" style="padding:10px">Chart load nahi ho paya — VPN/ad-block app (AdGuard/NextDNS jaisa) band karke try karo. <a href="https://www.tradingview.com/chart/?symbol='+encodeURIComponent(symbol)+'" target="_blank" style="color:var(--ac)">Ya seedha TradingView par kholo →</a></p>'; return; }
  new TradingView.widget({ autosize:true, symbol:symbol, interval:'15', timezone:'Asia/Kolkata', theme:'dark', style:'1', locale:'in', toolbar_bg:'#0c1024', enable_publishing:false, hide_top_toolbar:false, save_image:false, container_id:'tvchart' });
}
function money(n,m){return (m==='nse'?'₹':'$')+Number(n||0).toLocaleString('en-IN',{maximumFractionDigits:2})}
function pct(n){return (n>=0?'+':'')+n.toFixed(2)+'%'}

function riskGrid(){
  const r=STATE.risk;
  const f=[['maxRiskPerTradePct','Max risk/trade %','%'],['maxOpenPositionsPerMarket','Max open positions',''],['maxTradesPerDay','Max trades/din',''],['maxDailyLossPct','Max daily loss %','%'],['cooldownAfterLossesMin','Cooldown (min)',''],['lossStreakForCooldown','Loss streak trigger','']];
  document.getElementById('riskGrid').innerHTML=f.map(([k,label])=>'<div class="mstat"><small>'+label+'</small><input type="number" step="0.1" id="risk_'+k+'" value="'+r[k]+'" style="width:100%;margin-top:4px"></div>').join('');
}
document.querySelectorAll('button[data-preset]').forEach(b=>b.onclick=async function(){const r=await af('/risk-preset',{method:'POST',body:JSON.stringify({preset:b.getAttribute('data-preset'),market:activeMarket})});const j=await r.json();document.getElementById('riskMsg').textContent=j.ok?' ✅ '+b.getAttribute('data-preset')+' preset lagaya ('+activeMarket+' ke SL/TP bhi)':' ❌ '+j.error;load();});
document.getElementById('saveRisk').onclick=async function(){
  const risk={}; ['maxRiskPerTradePct','maxOpenPositionsPerMarket','maxTradesPerDay','maxDailyLossPct','cooldownAfterLossesMin','lossStreakForCooldown'].forEach(k=>risk[k]=document.getElementById('risk_'+k).value);
  const r=await af('/settings',{method:'POST',body:JSON.stringify({risk})}); const j=await r.json();
  document.getElementById('riskMsg').textContent=j.ok?' ✅ saved':' ❌ '+(j.error||'fail');
  load();
};

function tabs(){
  document.getElementById('tabs').innerHTML=['nse','crypto','forex'].map(m=>'<button class="tab'+(m===activeMarket?' act':'')+'" data-m="'+m+'">'+(m==='nse'?'NSE':m==='crypto'?'Crypto':'Forex')+'</button>').join('');
  document.getElementById('tabs').onclick=e=>{const b=e.target.closest('button[data-m]');if(!b)return;activeMarket=b.getAttribute('data-m');tabs();renderMarket();renderStrategy();};
}

function renderMarket(){
  const m=STATE.markets[activeMarket];
  const dayPnl=m.equity-(m.equityCurve[0]?m.equityCurve[0].equity:m.equity);
  let html='<div class="card">';
  html+='<div class="row" style="justify-content:space-between"><h2 style="margin:0">'+(activeMarket==='nse'?'🇮🇳 NSE':activeMarket==='crypto'?'₿ Crypto':'💱 Forex')+' (demo)</h2>';
  html+='<div class="row"><span class="pill '+(m.enabled?'on':'off')+'">'+(m.enabled?'ON':'OFF')+'</span><span class="pill '+(m.autoTrade?'on':'off')+'">auto-trade '+(m.autoTrade?'ON':'OFF')+'</span></div></div>';
  html+='<div class="mgrid">';
  html+='<div class="mstat"><small>Equity</small><b>'+money(m.equity,activeMarket)+'</b> <button class="g" data-a="edit-equity" style="padding:2px 8px;font-size:11px;margin-left:4px">✏️</button></div>';
  html+='<div class="mstat"><small>Open positions</small><b>'+m.openPositions.length+'</b></div>';
  html+='<div class="mstat"><small>Trades aaj</small><b>'+m.tradesToday+'</b></div>';
  html+='<div class="mstat"><small>Loss streak</small><b>'+m.lossStreak+'</b></div>';
  html+='</div>';
  var an=m.analytics||{};
  html+='<div class="mgrid">';
  html+='<div class="mstat"><small>Win rate</small><b>'+an.winRate+'%</b></div>';
  html+='<div class="mstat"><small>Profit factor</small><b>'+(an.profitFactor==null?'∞':an.profitFactor)+'</b></div>';
  html+='<div class="mstat"><small>Max drawdown</small><b>'+an.maxDrawdownPct+'%</b></div>';
  html+='<div class="mstat"><small>Avg win / loss</small><b style="font-size:13px">'+money(an.avgWin,activeMarket)+' / '+money(an.avgLoss,activeMarket)+'</b></div>';
  html+='</div>';
  html+='<div class="row" style="margin:6px 0"><label style="margin:0">Auto Stop-Loss %</label><input type="number" step="0.1" id="sl_'+activeMarket+'" value="'+m.slPct+'" style="width:70px"><label style="margin:0 0 0 10px">Auto Take-Profit %</label><input type="number" step="0.1" id="tp_'+activeMarket+'" value="'+m.tpPct+'" style="width:70px"><button class="g" data-a="savesltp">Save</button>'+(activeMarket!=='crypto'?'<span class="pill" style="margin-left:8px">price-feed sirf crypto ke liye hai abhi</span>':'')+'</div>';
  html+='<div class="row" style="margin:10px 0"><button class="g" data-a="toggle-enabled">'+(m.enabled?'Market band karo':'Market on karo')+'</button><button class="g" data-a="toggle-auto">Auto-trade '+(m.autoTrade?'band karo':'on karo')+'</button><button class="d" data-a="reset">Demo balance reset</button><button class="g" data-a="backtest-only">📊 Sirf backtest dekho (free, instant)</button><button data-a="design">🔬 Ava se nayi strategy design karwao</button><button class="g" data-a="export">⬇ CSV export</button></div>';
  html+='<div id="btOnly"></div>';
  var dsg=STATE.designedStrategies&&STATE.designedStrategies[activeMarket];
  if(dsg){html+='<details style="margin-bottom:10px"><summary style="cursor:pointer;color:var(--ac)">✅ Active designed strategy: '+dsg.approach+'</summary><p class="sub" style="margin:6px 0">'+dsg.rationale+'</p><div class="copybar"><textarea readonly style="width:100%;height:140px;font-size:11px" id="pineActive">'+dsg.pineScript+'</textarea></div><button class="g" data-copy="pineActive">📋 Copy Pine Script</button></details>';}
  html+='<h2 style="font-size:14px">Open positions</h2>';
  html+=m.openPositions.length?('<table><tr><th>Symbol</th><th>Side</th><th>Entry</th><th>Qty</th><th></th></tr>'+m.openPositions.map(p=>'<tr><td>'+p.symbol+'</td><td>'+p.side+'</td><td>'+p.entry+'</td><td>'+p.qty.toFixed(4)+'</td><td><input type="number" step="0.01" placeholder="exit price" style="width:90px" id="exit_'+p.id+'"><button class="g" data-a="close" data-id="'+p.id+'">Close</button></td></tr>').join('')+'</table>'):'<p class="sub">Koi open position nahi.</p>';
  var sym=(m.openPositions[0]&&m.openPositions[0].symbol)||DEFAULT_TV_SYMBOL[activeMarket];
  html+='<h2 style="font-size:14px">📊 Live Chart</h2>';
  html+='<div class="row" style="margin-bottom:6px"><input type="text" id="chartSymbol" value="'+sym+'" placeholder="jaise BINANCE:BTCUSDT, NSE:RELIANCE, FX_IDC:EURUSD" style="width:230px"><button class="g" data-a="loadchart">Chart load karo</button></div>';
  html+='<div id="tvchart" style="height:420px;border-radius:12px;overflow:hidden;border:1px solid var(--bd)"></div>';
  html+='<h2 style="font-size:14px">Recent closed trades</h2>';
  html+=m.closedTrades.length?('<table><tr><th>Symbol</th><th>Side</th><th>Entry→Exit</th><th>PnL</th><th>Kab</th></tr>'+m.closedTrades.slice(0,15).map(t=>'<tr><td>'+t.symbol+'</td><td>'+t.side+'</td><td>'+t.entry+' → '+t.exit+'</td><td class="'+(t.pnl>=0?'pos':'neg')+'">'+money(t.pnl,activeMarket)+'</td><td>'+new Date(t.closedAt).toLocaleString('en-IN')+'</td></tr>').join('')+'</table>'):'<p class="sub">Abhi koi trade close nahi hui.</p>';
  html+='</div>';
  document.getElementById('marketPane').innerHTML=html;
  drawChart(sym);
  document.getElementById('wh-crypto').textContent=location.origin+API+'/webhook/'+activeMarket+'?key='+(STATE.secret?'•'.repeat(10):'');
  document.getElementById('marketPane').onclick=async function(e){
    const b=e.target.closest('button[data-a]'); if(!b) return;
    const a=b.getAttribute('data-a');
    if(a==='toggle-enabled'){await af('/settings',{method:'POST',body:JSON.stringify({market:activeMarket,enabled:!m.enabled})});}
    if(a==='toggle-auto'){await af('/settings',{method:'POST',body:JSON.stringify({market:activeMarket,autoTrade:!m.autoTrade})});}
    if(a==='reset'){if(!confirm('Demo balance reset karein? Saare open/closed trades is market ke mit jaayenge.'))return;const bal=prompt('Nayi demo balance:',m.balance);if(bal==null)return;await af('/settings',{method:'POST',body:JSON.stringify({market:activeMarket,resetBalance:Number(bal)})});}
    if(a==='edit-equity'){const val=prompt('Equity kitni set karni hai? (trade history, open positions sab waisi hi rahegi, sirf ye number badlega)',m.equity);if(val==null||isNaN(Number(val)))return;await af('/settings',{method:'POST',body:JSON.stringify({market:activeMarket,setEquity:Number(val)})});}
    if(a==='close'){const id=b.getAttribute('data-id');const price=document.getElementById('exit_'+id).value;if(!price)return alert('exit price daalo');await af('/positions/'+activeMarket+'/'+id+'/close',{method:'POST',body:JSON.stringify({price:Number(price)})});}
    if(a==='design'){b.disabled=true;document.getElementById('msg').textContent='Ava research kar rahi hai aur Pine Script design kar rahi hai… (30-60 sec)';const r=await af('/design/'+activeMarket,{method:'POST'});const j=await r.json();document.getElementById('msg').textContent=j.ok?'':('❌ '+j.error);b.disabled=false;}
    if(a==='backtest-only'){b.disabled=true;b.textContent='Real data fetch ho raha hai…';const r=await af('/backtest/'+activeMarket);const j=await r.json();b.disabled=false;b.textContent='📊 Sirf backtest dekho (free, instant)';if(!j.ok){document.getElementById('btOnly').innerHTML='<p class="sub">❌ '+j.error+'</p>';return;}document.getElementById('btOnly').innerHTML='<details open style="margin:8px 0"><summary style="cursor:pointer;color:var(--ac)">📊 Backtest ('+j.symbol+', '+j.candleCount+' candles)</summary><table><tr><th>Strategy</th><th>Trades</th><th>Win rate</th><th>Return</th><th>Max DD</th></tr>'+j.ranked.map(r2=>'<tr><td>'+r2.name+'</td><td>'+r2.trades+'</td><td>'+r2.winRate+'%</td><td class="'+(r2.returnPct>=0?'pos':'neg')+'">'+r2.returnPct+'%</td><td>'+r2.maxDrawdownPct+'%</td></tr>').join('')+'</table></details>';return;}
    if(a==='loadchart'){drawChart(document.getElementById('chartSymbol').value.trim()||DEFAULT_TV_SYMBOL[activeMarket]);return;}
    if(a==='savesltp'){const slPct=document.getElementById('sl_'+activeMarket).value;const tpPct=document.getElementById('tp_'+activeMarket).value;await af('/settings',{method:'POST',body:JSON.stringify({market:activeMarket,slPct:Number(slPct),tpPct:Number(tpPct)})});}
    if(a==='export'){const r=await af('/export/'+activeMarket+'.csv');const blob=await r.blob();const u=URL.createObjectURL(blob);const link=document.createElement('a');link.href=u;link.download='aureon-'+activeMarket+'-trades.csv';link.click();URL.revokeObjectURL(u);return;}
    load();
  };
  document.getElementById('marketPane').addEventListener('click',function(e){var cb=e.target.closest('button[data-copy]');if(!cb)return;var ta=document.getElementById(cb.getAttribute('data-copy'));ta.select();document.execCommand('copy');cb.textContent='✅ Copied';setTimeout(function(){cb.textContent='📋 Copy Pine Script'},1500)});
}

function renderStrategy(){
  document.getElementById('pp-market').textContent=activeMarket;
  var am=STATE.avaMind;
  document.getElementById('avaMindBadge').textContent=am?('poore Aureon se same: confidence '+am.confidence+', closeness '+am.closeness):'';
  document.getElementById('stratText').textContent=STATE.strategy.text;
  const k=STATE.strategy.knobs;
  document.getElementById('knobsRow').innerHTML=['<span class="pill">minConfidence: '+k.minConfidence+'</span>','<span class="pill">skipHighVol: '+k.skipHighVol+'</span>','<span class="pill">sizeMultiplier: '+k.sizeMultiplier+'</span>'].join('');
  function councilHtml(c){return (c&&c.length)?('<details style="margin:6px 0"><summary style="cursor:pointer;color:var(--ac);font-size:12px">🗣 Council ki raay dekho ('+c.length+')</summary>'+c.map(x=>'<p class="sub" style="margin:4px 0"><b style="color:var(--tx)">'+x.persona+':</b> '+x.opinion+'</p>').join('')+'</details>'):'';}
  document.getElementById('proposals').innerHTML=(STATE.proposals||[]).map(p=>'<div class="propcard"><b>Proposal</b> ('+p.basedOnTrades+' trades, win rate '+p.winRateAtProposal+'%)<p style="margin:6px 0">'+p.summary+'</p><p class="sub" style="margin:0 0 6px">'+p.why+'</p><p style="margin:6px 0"><i>"'+p.newText+'"</i></p>'+councilHtml(p.council)+'<div class="row"><button data-pid="'+p.id+'" data-pa="approve">✅ Approve</button><button class="g" data-pid="'+p.id+'" data-pa="reject">✖ Reject</button></div></div>').join('')||'<p class="sub">Koi pending proposal nahi.</p>';
  document.getElementById('stratHistory').innerHTML=(STATE.strategyHistory||[]).map(h=>'<div class="propcard"><small class="sub">'+new Date(h.at).toLocaleString('en-IN')+'</small><p style="margin:6px 0">'+h.newText+'</p><button class="g" data-hid="'+h.id+'" data-ha="rollback">⏪ Rollback isi par</button></div>').join('')||'<p class="sub">Abhi koi history nahi.</p>';
  var pp=(STATE.pineProposals||[]).filter(p=>p.market===activeMarket);
  function backtestHtml(bt){if(!bt)return '<p class="sub">Real backtest fetch nahi ho paya is design ke waqt.</p>';return '<details style="margin:6px 0" open><summary style="cursor:pointer;color:var(--ac);font-size:12px">📊 Real backtest ('+bt.symbol+', '+bt.candleCount+' candles)</summary><table><tr><th>Strategy</th><th>Trades</th><th>Win rate</th><th>Return</th><th>Max DD</th></tr>'+bt.ranked.map(r=>'<tr><td>'+r.name+'</td><td>'+r.trades+'</td><td>'+r.winRate+'%</td><td class="'+(r.returnPct>=0?'pos':'neg')+'">'+r.returnPct+'%</td><td>'+r.maxDrawdownPct+'%</td></tr>').join('')+'</table></details>';}
  function quantHtml(q){if(!q)return '';var sigs=q.signals.filter(s=>s.signal!=='hold').map(s=>'<span class="pill">'+s.name+': '+s.signal+' ('+s.strength+')</span>').join(' ')||'<span class="pill">sab strategies hold par hain</span>';return '<details style="margin:6px 0"><summary style="cursor:pointer;color:var(--ac);font-size:12px">🧠 Quant AI layer — regime: '+q.regime.regime+', combined: '+q.decision.action+' (confidence '+q.decision.confidence+')</summary><div class="row" style="margin:6px 0">'+sigs+'</div><p class="sub" style="margin:4px 0">'+q.decision.note+'</p></details>';}
  document.getElementById('pineProposals').innerHTML=pp.length?pp.map(p=>'<div class="propcard"><b>🔬 '+p.approach+'</b> <span class="pill">'+p.market+'</span><p style="margin:6px 0">'+p.rationale+'</p><p class="sub" style="margin:0 0 6px">⚠ '+p.riskNotes+'</p>'+backtestHtml(p.backtest)+quantHtml(p.quant)+councilHtml(p.council)+'<textarea readonly style="width:100%;height:160px;font-size:11px" id="pine_'+p.id+'">'+p.pineScript+'</textarea><div class="row" style="margin-top:6px"><button class="g" data-copy="pine_'+p.id+'">📋 Copy Pine Script</button><button data-pineid="'+p.id+'" data-pinea="approve">✅ Approve (active design banao)</button><button class="g" data-pineid="'+p.id+'" data-pinea="reject">✖ Reject</button></div><p class="sub" style="margin-top:6px">Approve ke baad: TradingView Pine Editor me paste karo → Strategy Tester me backtest karo → Properties me apna broker emulator set karo → tabhi satisfy ho to Alert bana kar webhook URL daalo.</p></div>').join(''):'<p class="sub">'+activeMarket+' ke liye koi pending design nahi. Upar "🔬 Ava se nayi strategy design karwao" dabao.</p>';
}
document.getElementById('learnNow').onclick=async function(){this.disabled=true;document.getElementById('msg').textContent='Ava apni trades review kar rahi hai…';await af('/learn-now',{method:'POST'});await load();this.disabled=false;document.getElementById('msg').textContent='';};
document.body.addEventListener('click',async function(e){
  const pb=e.target.closest('button[data-pid]'); if(pb){await af('/proposals/'+pb.getAttribute('data-pid')+'/'+pb.getAttribute('data-pa'),{method:'POST'});load();}
  const hb=e.target.closest('button[data-hid]'); if(hb){await af('/strategy/rollback/'+hb.getAttribute('data-hid'),{method:'POST'});load();}
  const pib=e.target.closest('button[data-pineid]'); if(pib){await af('/pine/'+pib.getAttribute('data-pineid')+'/'+pib.getAttribute('data-pinea'),{method:'POST'});load();}
  const cb=e.target.closest('button[data-copy]'); if(cb){const ta=document.getElementById(cb.getAttribute('data-copy'));if(ta){ta.select();document.execCommand('copy');cb.textContent='✅ Copied';setTimeout(()=>{cb.textContent='📋 Copy Pine Script'},1500);}}
});
document.getElementById('showSecret').onclick=async function(){document.getElementById('secretShown').textContent=STATE.secret;['nse','crypto','forex'].forEach(m=>{});document.getElementById('wh-crypto').textContent=location.origin+API+'/webhook/'+activeMarket+'?key='+STATE.secret;};
document.getElementById('rotateSecret').onclick=async function(){if(!confirm('Naya secret banayein? Purana TradingView webhook kaam karna band kar dega jab tak naya secret update na karo.'))return;const r=await af('/secret/rotate',{method:'POST'});const j=await r.json();STATE.secret=j.secret;document.getElementById('secretShown').textContent='••••';load();};

async function load(){
  try{
    const r=await af('/state'); STATE=await r.json();
    if(!document.getElementById('risk_maxRiskPerTradePct')) riskGrid();
    tabs(); renderMarket(); renderStrategy();
  }catch(e){ console.error(e); }
}
load();
</script><script src="/api/ava/widget.js" defer></script></body></html>`;

  return { router, page: PAGE, ready };
};
