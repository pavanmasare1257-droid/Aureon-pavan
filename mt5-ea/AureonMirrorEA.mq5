//+------------------------------------------------------------------+
//| AureonMirrorEA.mq5                                                |
//|                                                                    |
//| Mirrors Aureon Trading Lab's PAPER trades into THIS MT5 account's |
//| own positions, so you can watch them live inside MT5 too.         |
//|                                                                    |
//| DEMO account: works exactly as before, no change needed.          |
//| REAL account: this EA will NOT place a single real order unless   |
//| you type the exact phrase from ConfirmLiveTrading into its input  |
//| — read RISK_AND_LEGAL_NOTES before you ever do that. Even then,   |
//| lot size is hard-capped at MaxLiveLot regardless of FixedLot.     |
//|                                                                    |
//| SETUP (zaroori, isके bina WebRequest fail hoga):                  |
//| 1. MT5 me: Tools -> Options -> Expert Advisors ->                 |
//|    "Allow WebRequest for listed URL" ON karo, aur apna            |
//|    ServerBase (jaise https://aureone.onrender.com) list me daalo. |
//| 2. Is EA ko attach karo kisi bhi ek chart par (symbol matter      |
//|    nahi karta — ye apne hisaab se har event ka symbol khud        |
//|    nikaalta hai). Teeno market (forex/crypto/nse) ke liye alag-   |
//|    alag chart par, alag "Market" input ke saath, 3 baar attach    |
//|    karo agar teeno chahiye.                                       |
//| 3. Secret wahi daalo jo Trading Lab dashboard par "secret"        |
//|    section me dikhta hai.                                        |
//| 4. Broker ke symbol naming alag ho sakti hai (jaise BTCUSDT vs    |
//|    BTCUSDm) — SymbolSuffix input se adjust karo.                  |
//+------------------------------------------------------------------+
#property copyright "Aureon"
#property version   "1.00"
#property strict

#include <Trade\Trade.mqh>
CTrade trade;

input string ServerBase      = "https://aureone.onrender.com/api/sentinel/trade-lab-api"; // Aureon backend base URL
input string Secret          = "";              // Trading Lab dashboard se copy karo
input string Market          = "forex";         // "forex" | "crypto" | "nse" — is chart ke liye kaunsa market mirror karna hai
input string SymbolSuffix    = "";               // broker ke symbol suffix, e.g. "m" Exness ke kuch accounts me
input bool   UseRiskBasedSizing = true;          // true: lot risk% aur SL distance se calculate hoga. false: FixedLot use hoga
input double RiskPercent     = 1.0;              // har trade me account balance ka kitna % risk karna hai (UseRiskBasedSizing=true par)
input double StopLossPips    = 20;               // SL ki doori pips me (broker ke paas asli stop lagta hai — paper engine ke % SL se alag, independent)
input double RiskRewardRatio = 2.0;              // TP = StopLossPips * ye ratio (e.g. 2.0 = 1:2 risk:reward)
input double FixedLot        = 0.01;             // UseRiskBasedSizing=false par ye fixed lot use hota hai har trade me
input int    PollSeconds     = 10;               // kitni der me naya check kare
input long   MagicNumber     = 773311;           // isi EA ki positions pehchanne ke liye
input bool   EnableTrading   = true;             // false karke pehle sirf "Experts" tab me log dekh sakte ho, bina order diye

// ---- REAL-MONEY SAFETY LOCK -------------------------------------------------
// Ye EA demo aur real account me koi fark nahi karta sirf apne aap — agar terminal
// me real account login ho aur EnableTrading=true ho, to ye SEEDHA asli paise se
// order place kar degi. Isliye: real account par is EA ko tabhi trade karne do jab
// neeche wala phrase EXACTLY match kare. Demo account par ye check lagu NAHI hota.
input string ConfirmLiveTrading = "";            // real account par trade karwane ke liye isme EXACTLY likho: I ACCEPT REAL MONEY RISK
input double MaxLiveLot         = 0.01;          // real account par ispar lot hamesha cap ho jaayega, FixedLot kuch bhi ho
#define LIVE_CONFIRM_PHRASE "I ACCEPT REAL MONEY RISK"

string gLastTsVar;
bool   gIsRealAccount = false;
bool   gLiveAllowed   = false;

// A "pip" is 10 points on 5-digit/3-digit brokers, 1 point on 4-digit/2-digit brokers.
double PipSize(string sym) {
  int digits = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
  double point = SymbolInfoDouble(sym, SYMBOL_POINT);
  return (digits == 3 || digits == 5) ? point * 10 : point;
}

// Classic risk-based position sizing: lot size solved so that StopLossPips worth of
// adverse move costs exactly RiskPercent of account balance — not a fixed/guessed lot.
double CalcLotByRisk(string sym, double riskPct, double slPips) {
  double balance = AccountInfoDouble(ACCOUNT_BALANCE);
  double riskAmount = balance * riskPct / 100.0;
  double pip = PipSize(sym);
  double tickValue = SymbolInfoDouble(sym, SYMBOL_TRADE_TICK_VALUE);
  double tickSize = SymbolInfoDouble(sym, SYMBOL_TRADE_TICK_SIZE);
  double valuePerPipPerLot = (tickSize > 0) ? (tickValue * (pip / tickSize)) : 0;
  double minLot = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN);
  double maxLot = SymbolInfoDouble(sym, SYMBOL_VOLUME_MAX);
  double step = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP);
  if (valuePerPipPerLot <= 0 || slPips <= 0) return minLot; // fallback — safest option, not a guess
  double lot = riskAmount / (slPips * valuePerPipPerLot);
  lot = MathFloor(lot / step) * step;
  return MathMax(minLot, MathMin(maxLot, lot));
}

int OnInit() {
  gLastTsVar = "AureonMirror_" + Market + "_LastTs";
  if (!GlobalVariableCheck(gLastTsVar)) {
    // pehli baar: purani history mirror mat karo, sirf ab se aage ka
    GlobalVariableSet(gLastTsVar, (double)(TimeGMT() * 1000));
  }
  trade.SetExpertMagicNumber(MagicNumber);
  trade.SetDeviationInPoints(20);

  gIsRealAccount = (AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_REAL);
  gLiveAllowed = (ConfirmLiveTrading == LIVE_CONFIRM_PHRASE);
  if (gIsRealAccount && !gLiveAllowed) {
    Print("⚠ AureonMirrorEA: YE REAL ACCOUNT HAI (", AccountInfoString(ACCOUNT_COMPANY), " #", AccountInfoInteger(ACCOUNT_LOGIN), "). ",
          "ConfirmLiveTrading input me exactly likho: ", LIVE_CONFIRM_PHRASE, " — tabhi ye EA koi order place karegi. Abhi sirf LOG karegi, koi trade nahi.");
  } else if (gIsRealAccount && gLiveAllowed) {
    Print("🔴 AureonMirrorEA: REAL ACCOUNT par LIVE TRADING confirm hui hai. Lot hamesha max ", MaxLiveLot, " tak capped rahega.");
  }

  EventSetTimer(MathMax(3, PollSeconds));
  Print("AureonMirrorEA: shuru ho gayi, market=", Market, ", account=", (gIsRealAccount ? "REAL" : "DEMO"),
        ", trading ", ((EnableTrading && (!gIsRealAccount || gLiveAllowed)) ? "ON" : "OFF (sirf log hoga)"));
  return INIT_SUCCEEDED;
}

void OnDeinit(const int reason) { EventKillTimer(); }

void OnTimer() { PollAndMirror(); }

void PollAndMirror() {
  if (Secret == "") { Print("AureonMirrorEA: Secret khaali hai, dashboard se copy karo."); return; }
  double lastTs = GlobalVariableGet(gLastTsVar);
  string url = ServerBase + "/mt5-feed/" + Market + "?key=" + Secret + "&afterTs=" + DoubleToString(lastTs, 0);

  char post[]; char result[]; string resultHeaders;
  ResetLastError();
  int code = WebRequest("GET", url, "", 5000, post, result, resultHeaders);
  if (code == -1) {
    int err = GetLastError();
    if (err == 4060) Print("AureonMirrorEA: URL allow-list me nahi hai. Tools->Options->Expert Advisors me '", ServerBase, "' add karo.");
    else Print("AureonMirrorEA: WebRequest fail, error ", err);
    return;
  }
  if (code != 200) { Print("AureonMirrorEA: server ne ", code, " diya"); return; }

  string body = CharArrayToString(result);
  if (StringLen(body) == 0) return; // koi naya event nahi

  string lines[];
  int n = StringSplit(body, '\n', lines);
  double maxTs = lastTs;
  for (int i = 0; i < n; i++) {
    if (StringLen(lines[i]) == 0) continue;
    string f[];
    int nf = StringSplit(lines[i], '|', f);
    if (nf < 7) continue;
    // f[0]=id f[1]=ts f[2]=action f[3]=symbol f[4]=side f[5]=qty f[6]=price
    double ts = StringToDouble(f[1]);
    string action = f[2], paperSymbol = f[3], side = f[4];
    string brokerSymbol = paperSymbol + SymbolSuffix;
    if (ts > maxTs) maxTs = ts;

    if (!SymbolSelect(brokerSymbol, true)) {
      Print("AureonMirrorEA: symbol '", brokerSymbol, "' broker me nahi mila, skip. (SymbolSuffix check karo)");
      continue;
    }
    if (!EnableTrading) { Print("AureonMirrorEA: [log-only] ", action, " ", brokerSymbol, " ", side); continue; }
    if (gIsRealAccount && !gLiveAllowed) { Print("AureonMirrorEA: [REAL account, live NOT confirmed — log-only] ", action, " ", brokerSymbol, " ", side); continue; }

    if (action == "open") {
      double lot = UseRiskBasedSizing ? CalcLotByRisk(brokerSymbol, RiskPercent, StopLossPips) : FixedLot;
      if (gIsRealAccount) lot = MathMin(lot, MaxLiveLot);
      double pip = PipSize(brokerSymbol);
      double tpPips = StopLossPips * RiskRewardRatio;
      double price = side == "buy" ? SymbolInfoDouble(brokerSymbol, SYMBOL_ASK) : SymbolInfoDouble(brokerSymbol, SYMBOL_BID);
      double sl = side == "buy" ? price - StopLossPips * pip : price + StopLossPips * pip;
      double tp = side == "buy" ? price + tpPips * pip : price - tpPips * pip;
      bool ok;
      if (side == "buy") ok = trade.Buy(lot, brokerSymbol, 0, sl, tp, "AuM:" + StringSubstr(f[0], 0, 10));
      else ok = trade.Sell(lot, brokerSymbol, 0, sl, tp, "AuM:" + StringSubstr(f[0], 0, 10));
      if (!ok) Print("AureonMirrorEA: order fail ", brokerSymbol, " ", side, " — ", trade.ResultRetcodeDescription());
      else Print("AureonMirrorEA: ", side, " ", brokerSymbol, " lot=", lot, " SL=", sl, " TP=", tp, " (", StopLossPips, " pips @ 1:", RiskRewardRatio, ")");
    } else if (action == "close") {
      for (int p = PositionsTotal() - 1; p >= 0; p--) {
        ulong ticket = PositionGetTicket(p);
        if (ticket == 0) continue;
        if (PositionGetString(POSITION_SYMBOL) == brokerSymbol && PositionGetInteger(POSITION_MAGIC) == MagicNumber) {
          trade.PositionClose(ticket);
        }
      }
    }
  }
  GlobalVariableSet(gLastTsVar, maxTs);
}
