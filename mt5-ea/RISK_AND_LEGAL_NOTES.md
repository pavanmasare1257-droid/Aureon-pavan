# AureonMirrorEA — Real-Money (Live) Trading Ke Baare Me

## Ye kya hai, kya nahi hai
Ye EA sirf ek **mirror** hai — Aureon Trading Lab jo paper-trade signal bhejta hai,
ye EA usi ko MT5 me ek matching order ki tarah execute kar deta hai. Isme khud
koi "intelligence" nahi hai — strategy, risk-limit, learning — sab backend
(Trading Lab) me hota hai. EA sirf follow karta hai.

## Demo se real me jaane se pehle, khud se poochho
- Kitne dino/trades ka paper data hai? (jitna zyada, utna behtar signal)
- Win rate, profit factor, max drawdown — ye numbers Trading Lab dashboard
  par dikhte hain. Chhota sample size (jaise 20-30 trades) kuch bhi prove
  nahi karta — market ka ek chhota sa lucky/unlucky phase bhi ho sakta hai.
- Kya aap us paisa khone ke liye taiyar ho jo is account me daaloge? Algo
  trading guarantee nahi deta — paper results live me repeat honge, ye
  koi nahi keh sakta.

## Safety jo code me built-in hai
- Real account par ye EA **by default kuch nahi karegi** — sirf log karegi.
- Trade karne ke liye `ConfirmLiveTrading` input me EXACT phrase likhna
  padega: `I ACCEPT REAL MONEY RISK`. Ye jaan-boojh kar ek extra kadam hai.
- Real account par lot hamesha `MaxLiveLot` (default 0.01) tak capped
  rehta hai, chahe `FixedLot` kuch bhi set ho.
- `EnableTrading=false` karke kabhi bhi turant rok sakte ho.

## Zaroori practical baatein
- **Bahut chhoti size se shuru karo.** 0.01 lot se zyada kabhi mat rakho
  jab tak hafto tak live results khud na dekh lo.
- **Spread/slippage/swap** paper trading me model nahi hote exactly jaisa
  real broker karta hai — live return paper se thoda-bahut alag hoga.
- **Broker ke terms check karo** — kuch brokers EA/algo trading par apne
  restrictions rakhte hain (jaise news-time trading band, ya minimum
  holding period). Apne broker ka agreement padh lena.
- Main (Claude) financial advisor nahi hoon — ye sirf technical/safety
  jaankari hai, trading decision aapka apna hai.

## Agar kabhi loss zyada lage
`EnableTrading=false` karo EA me, ya EA ko chart se hata do — ye turant
naye orders rokega (jo already open hain unhe MT5 me khud manually band
kar sakte ho, jaisa normal trading me karte).
