# Next-level patch

## Apply
Zip ko project root par extract karo (files replace), phir `git push` (Render deploy) aur APK dobara banao.

## Trading Lab (paper money hi hai)
- Paper trades me ab fee kat-ti hai (backtest jaisi), isliye naye P&L thode kam dikhenge.
- Throttle me aaya save ab drop nahi hota.
- GET .../trade-lab-api/stats : win rate, expectancy, profit factor, drawdown
- GET .../trade-lab-api/validate/{nse|crypto|forex} : walk-forward (unseen data) test

## Ava Mind (/api/ava)
- POST /mind/predict {claim, probability} ; POST /mind/resolve {id, outcome}
- GET /mind/calibration ; GET /mind/contradictions
Ye chat commands se abhi wired nahi, sirf API. Consciousness ka dawa nahi.

## MCP
Naye read-only, owner-only tools: trade_lab_stats, ava_mind_state.

## Game macro (Android, compile/device test NAHI hua)
const A = window.Capacitor.Plugins.AureonActions;
A.gameStart({ pkg: 'com.example.game', loops: 20, steps: [
  { type: 'tap', x: 50, y: 85, wait: 800 },
  { type: 'swipe', x: 30, y: 60, x2: 70, y2: 60, ms: 250, wait: 500 } ] });
A.gameStop();
x/y screen ke percent hain. Game screen se hatte hi macro ruk jaata hai.
Online games me automation se account ban ho sakta hai; offline/single-player par use karo.
