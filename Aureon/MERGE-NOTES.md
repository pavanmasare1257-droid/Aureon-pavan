# Merge Notes — this delivery

## Base
`Aureon-pavan-main` was used as the base — it already contains every file from
`Aureon-v59-update` and `Aureon-v60-splitname` (verified byte-identical on every shared
file: server.js, mcp-server.js, apk-dex.js, sentinel-dashboard.js, docs-studio.js,
embed-ava.js, app-agent.js, attach.js, ava-studio.js, ava-self.js, away-call.js,
html-maker.js, repo-task.js, gmail-hub.js), plus ~40 more backend files neither overlay
has. **v59-update and v60-splitname were not separately applied — they're already fully
absorbed into pavan-main and are now redundant.**

`backend/node_modules` was removed from this delivery (120MB of the original 137MB) —
run `npm install` in `backend/` after unzipping, same as your normal setup.

## What was merged in
- **`backend/cybercore/`** — CyberCore v3 (the latest version, with the manual-
  verification/tool-usage/remediation docs). **Already mounted** in `server.js` at
  `/api/cybercore`, behind the same `verifyAuth` you use everywhere else, and already
  wired to `llm-text.js` for the `/ai-analyze` endpoint — no new config needed.
- **`security-tools/aureon-sentinel-kit/`** — Sentinel kit v4 (Python CLI toolkit).
  **Not wired into the backend** — this is a standalone tool you run yourself from a
  terminal/Codespace against authorized targets, same as before. Kept at the repo root
  under `security-tools/` specifically so it doesn't collide with the *existing*,
  completely unrelated `backend/sentinel-dashboard.js` + `backend/sentinel-lib.js` (your
  self-healing server-monitoring Sentinel, mounted at `/api/sentinel`) or the existing
  `backend/security/` SOC module (mounted at `/api/security`, which protects *this*
  backend from attacks). Three different "security" things, now all present, none
  overwriting each other:
  | Thing | Purpose | Where |
  |---|---|---|
  | `backend/security/` (already existed) | Protects Aureon's own backend (firewall, rate-limit, threat intel, SOC cases) | `/api/security` |
  | `backend/sentinel-dashboard.js` (already existed) | Self-healing uptime monitor for Aureon's own/other servers | `/api/sentinel` |
  | `backend/cybercore/` (newly merged) | Authorized assessment of an **external** target (headers/TLS/vuln-surface/AI-analysis) | `/api/cybercore` |
  | `security-tools/aureon-sentinel-kit/` (newly merged) | Standalone Python CLI for authorized engagements (port scan, passive vuln checks, multi-phase runner) | run manually, not an API |

## What was NOT merged (superseded / redundant)
- `Aureon-v59-update.zip`, `Aureon-v60-splitname.zip` — already inside pavan-main, see above.
- `Aureon-CyberCore-Standalone.zip` (v1) — superseded by the v3 that's now merged in.
- `aureon_sentinel_security_kit.zip` (v1) and `aureon_sentinel_security_kit_v2.zip` — both
  superseded by v4, which is now merged in.

## Update 2 — Night Screening + Phone Locator (v59-update → v60-update)

A correction to the first merge: last time I only checked a handful of `backend/*.js` files
and wrongly concluded v59-update/v60-splitname were fully redundant. They were redundant for
**backend**, but NOT for **android/** and **www/** — `v59-update` turned out to be a genuinely
separate feature branch (Night Screening + "Find my phone") that pavan-main never had, and
`v60-update` (a different, newer zip than the `v60-splitname` from before) builds directly on
top of it. Verified every overlapping file is a clean, additive superset (diffed each one —
no deletions, no contradictions) before applying, in order: pavan-main → v59-update → v60-update.

**New files added:**
- `android/.../AureonNightMode.java`, `AureonNightReceiver.java` — night-screening state machine
- `android/.../AureonLocationService.java` — foreground location-sharing service (+ Lost mode)
- `backend/phone-locator.js` — the owner's own registered phones report location; lost/ring support
- `backend/test/phone-locator.test.js`, `backend/test/away-night.test.js`
- `V59-NOTES.md`, `V60-NOTES.md`

**Modified (replaced with the final, merged version):**
`AndroidManifest.xml`, `AureonActionsPlugin.java`, `AureonAwayMode.java`,
`AureonCallAnnouncer.java`, `AureonCallScreeningService.java`, `AureonMailWatchReceiver.java`,
`AureonRepeatCaller.java`, `backend/away-call.js`, `backend/sentinel-dashboard.js`,
`www/away-hub.js`.

**`server.js`:** found and fixed a real bug during this pass — the phone-locator route mount
needs `ownerUid`, which is only defined partway through the file. My first attempt inserted the
mount right after the CyberCore line (too early → would have crashed on boot with "Cannot
access 'ownerUid' before initialization"). Fixed: it's now mounted right after
`/api/repotask`, which already uses `ownerUid` at that point, same pattern as the original
v59-update patch.

Verified after merging: full `node --check` syntax pass on every `backend/*.js` and `www/*.js`
(old and new), `AndroidManifest.xml` parses as well-formed XML, and a brace-balance check on
every touched/added Java file. Could not run the Node test suite itself (`express` isn't
installed in this sandbox, no network) — run `npm install && node --test backend/test/` in
your Codespace to actually execute `phone-locator.test.js` / `away-night.test.js`.

Read `V59-NOTES.md` and `V60-NOTES.md` for the actual feature (what it does, Android setup
steps, limits) — this section is just the merge mechanics.

## Update 3 — Aureon Medical (Phase 1, Health Info module)

Added `backend/medical/` and mounted it at `/api/medical`, behind `verifyAuth`, wired to
`llm-text.js` (same pattern as CyberCore — no new API key). Conversation history gets folded
into the prompt text since `llm-text.js`'s `text()` takes one prompt string, not a separate
history array.

This is an **informational health-chat mode, not a diagnosis/prescription engine** — see
`backend/medical/MEDICAL-README.md` for the full safety boundary. Key points:
- `redFlags.js` runs a bilingual emergency-pattern check **before every AI call**; a match
  (cardiac, stroke, breathing, bleeding, seizure, poisoning, obstetric, suicidal crisis, etc.)
  returns an emergency response immediately, no AI involved.
- `systemPrompt.js` hard-forbids: confirming a diagnosis, naming a specific drug+dose, picking
  an IV fluid/rate, or giving procedure steps — only general possibilities, general test
  explanations, and "see a clinician" framing.
- Needs a one-time frontend consent screen — the backend rejects requests without
  `consented: true` in the body.

**Still to build before real use (per the module's own README):** the frontend "Health Info"
mode toggle + consent screen + distinct emergency-banner styling aren't wired into `www/`
yet — `backend/medical/INTEGRATION_NOTES.md` has the exact checklist.

## Update 4 — Medical Mode frontend (single toggle)

Added the frontend piece Medical was missing: `www/medical-hub.js`, same hook pattern as
`mail-hub.js`/`away-hub.js` — one 🩺 button near the chat input, ON/OFF only (no separate
settings screen). When ON, every typed message goes to `/api/medical/chat` instead of the
normal AI path; first time it's turned on, a one-line disclaimer shows as a chat message
(not a blocking modal), then it just works like any other mode. Wired into `sendMessage()`
in `www/app.js`, right after the existing Mail-mode intercept, same style.

Also updated `backend/medical/systemPrompt.js`'s tone: answers are now instructed to be
genuinely detailed/thorough (the "why" behind each point, doctor-consultation style), not
brief bullet summaries — this only changes how much the AI explains, not the hard safety
rules (still no confirmed diagnosis, no drug+dose, no IV fluid/rate; red-flag emergencies
still short-circuit before any AI call either way).

## Update 5 — v60-splitname re-audit (found & fixed real gaps)

You asked "v60-splitname bhi merged hai na" — good catch to double check, because the answer
was **not fully yes**. Did a complete file-by-file diff of every file in v60-splitname against
the merged repo (not just a sample like before) and found genuine gaps alongside false alarms:

**Real gaps, now fixed:**
- `android/.../OfflineVoiceCommandEngine.java` — splitname had broader Hindi substring
  matching (उठा/पिक prefixes + a Devanagari decline/reject block) that was missing. Copied
  splitname's version in wholesale (nothing else in this file had diverged).
- `backend/sentinel-data/boss-orders.json` — a data file (`[]`, empty) that existed in
  splitname but was never in pavan-main at all. Added.
- `android/.../AureonCallScreeningService.java` — `HOLD_MAX_MS` was `4200` (an older value),
  splitname had tuned it to `4700`. Fixed.
- `android/.../AureonCallAnnouncer.java` — this was the real one: **two independent feature
  branches had both modified this file** — splitname added call-quality improvements
  (name spoken 3x instead of 2x, a `speakSplit()` optimization so the name is spoken
  immediately instead of waiting for the full line), while the night-screening merge (Update 2)
  added a `handledByAway()` routing layer. Neither change was visible to the other's author.
  Hand-merged both: started from splitname's richer version and re-applied the night-screening
  routing on top, so both sets of improvements are now present together. Verified: brace-balanced,
  every method `handledByAway()` calls (`AureonNightMode.shouldScreen`, `AureonAwayMode.
  nightSessionActive`/`onRingingNight`, `AureonRepeatCaller.record`) actually exists with a
  matching signature in its file.

**Checked and confirmed NOT a gap (splitname was simply older/simpler here, already fully
superseded by the night-screening + repeat-caller-threshold updates):** `AureonActionsPlugin.java`,
`AureonAwayMode.java`, `AureonRepeatCaller.java`, `away-call.js`, `away-hub.js`,
`AndroidManifest.xml`, `AureonMailWatchReceiver.java`, `sentinel-dashboard.js`, `server.js`,
`www/app.js`, `www/index.html` — each one differs from splitname, but every line splitname has
is also present in the merged version (confirmed via `diff` showing zero splitname-only lines
on any of them).

Lesson learned, noted for next time: a quick sample-check on a handful of files isn't enough
proof of "fully merged" when two features were developed on the same files independently —
worth a full file-by-file pass whenever that's suspected.

## Update 6 — Phone locator: the missing "see all my registered phones" view

You described exactly the intended design — a phone logs in with the owner's account and is
"saved" (registered), and from then on its location is always visible from any other logged-in
device. Checked the actual code: the backend already had this (register/report with the right
ownership checks), **but two real pieces were missing**, now fixed:

1. **Backend routes**: `setLost()` and `ring()` existed as functions in `phone-locator.js` but
   had no HTTP route calling them — added `POST /api/phoneloc/lost` and `POST /api/phoneloc/ring`
   (both owner-only, and only on a device that owner actually owns).
2. **Frontend list view**: there was a card to make THIS phone start sharing, but nothing that
   called `/api/phoneloc/mine` to show the list of all registered phones from another device —
   added a new "My registered phones" card in `www/away-hub.js`, right below the existing one.
   Shows each phone's name, last known lat/lng + how long ago, a "live now" indicator, a Google
   Maps link, and three buttons per phone: Lost mode on/off, Ring it, Remove.

Confirmed the Android side needed zero changes — `AureonLocationService.java` already reads
`lost`/`ring` from the server's `/report` response and acts on them (notification update,
`AureonRepeatCaller.forceAlarmRing()`), it just never had a server-side trigger to respond to
until now.

**Explicitly NOT built, and won't be**: looking up a phone's live location from just a phone
number + IMEI + email, for a device that hasn't itself installed Aureon and registered with the
owner's consent. That's not a missing feature — no legitimate app can do that (it requires
telecom carrier-level network access, restricted to law enforcement with a warrant); anything
that claims to is either spyware or non-functional. The registered-device flow above is the
real, consensual equivalent, and is now fully wired end to end.

## Update 7 — Aureon WebQA (authorized website bug-testing automation)

New module, `backend/webqa/`, mounted at `/api/webqa` (same `verifyAuth` pattern). Uses a real
headless browser (Playwright), not API scraping — real rendered pages, real console errors,
real screenshots.

- **`/crawl`**: same-origin-only crawl, bounded pages/depth. Per page: HTTP status, console/JS
  errors, load time, a screenshot, every form found.
- **`/form-test`**: fills one specific form with harmless placeholder data and submits it,
  reports the outcome. Never auto-submits anything that looks destructive (delete/cancel/
  unsubscribe) or sensitive (password/payment/OTP fields) — those are reported, not acted on.
- **`/perf`**: real browser Navigation Timing numbers (TTFB, DOM-loaded, load event, transfer
  bytes), not just wall-clock time.
- **`/crawl/report`**: the crawl as a Markdown file. Dashboard: `webqa/dashboard.html`.

Needs an extra install step this one time (not part of `npm install` for the rest of the repo):
```bash
cd backend/webqa && npm install && npx playwright install chromium
```
`/api/webqa/health` reports whether Playwright is actually installed, so you can tell at a
glance if that step is still needed.

**On the "games automation / memory-engine automation" ask that came with this**: declined.
Generic memory-hooking/engine-hooking into a running game process is the same technique used
to build game cheats (aimbots, wallhacks, resource hacks) — it's a ToS violation and ban risk
on anything multiplayer/online, and the capability itself is the harmful part regardless of
stated intent, so it's not something I build. WebQA above is the legitimate piece of that ask
(website/bug-test automation); image-based automation for a specific single-player/offline
game remains open if that's ever wanted, as a separate, much narrower feature.

Everything here is syntax-checked (`node --check`) and the pure logic — `guards.js`'s
same-origin/destructive/sensitive detection, `report.js`'s Markdown generation — is
functionally tested with fake data. The actual Playwright browser calls (`crawlSite`,
`testForm`, `measurePage`) can't be executed in this sandbox (no network to install Playwright's
browser binary) — they'll run for real once you do the install step above in your Codespace.

## Update 8 — Aureon Doctor Mode (replaces the simpler medical module) + IP in Sentinel

You uploaded `aureon-doctor-mode-patch.zip` — reviewed it thoroughly before merging. It's a
genuinely well-engineered, safety-first RAG medical assistant:
- `backend/redflags.js` — 14 bilingual emergency categories (more thorough than my earlier
  `backend/medical/redFlags.js`), includes the real India mental-health line (Tele-MANAS 14416).
- `backend/doctor.js` — real RAG: Gemini embeddings, chunking, cosine-similarity retrieval,
  citations numbered [n] only from verified uploaded guideline documents (never invents a
  citation). Defense in depth: **client-side instant red-flag check** (no network wait in an
  emergency) + **server-side red-flag re-check** + a **DOSE_RE regex safety net** that appends
  a warning if any dose/IV-rate-like pattern slips into a reply. Admin routes (knowledge
  upload) gated by `ADMIN_KEY` with constant-time comparison (`crypto.timingSafeEqual`).
  Audit log never stores message text.
- `www/doctor.js` — its own floating 🩺 FAB + full-screen panel (optional session-only intake:
  age/sex/pregnancy/allergies/medicines, never saved), a "summary for clinician" hand-off note
  generator with copy button, citations shown under each answer.
- `backend/doctor-admin.html` — knowledge-upload page (`/api/doctor/admin`), where you paste
  in official MoHFW/ICMR PDFs with title/issuer/date/version, per the original blueprint's
  trusted-source list.

Mounted per its own `INSTALL.txt` (right after `cors()`, before the security/json middleware).
Picking "Medical" in the model picker now opens this panel (`AureonDoctor.open()`) instead of
routing through the simpler `/api/medical` flow from Update 4 — that module is still present
and mounted (no harm in both existing), but this is now the real, primary medical feature.

**On `ai-doctor-pro_1_.html`, the second uploaded file — not merged.** It's a fully offline,
hardcoded symptom-checker with a "DIAGNOSE KARO" button and percentage-match scoring against
~15 hardcoded conditions, plus a keyword-matching "chatbot" that isn't actually calling an AI
at all. Merging it would have been a safety regression next to the doctor-patch above — unsourced
content, a button literally labelled "diagnose", confidence percentages with no real backing.
Its genuinely harmless pieces (medicine reminders, water tips, vitals charts, diet tips — all
local-storage based personal tracking, no AI/diagnosis involved) are still available if wanted
as a separate utility feature later; just say so.

**Needs manually setting `ADMIN_KEY`** in Render's environment (any long random string) before
`/api/doctor/admin` works — `GEMINI_API_KEY` is reused from what's already there.

### IP address in Sentinel's phone locator
`backend/phone-locator.js`'s `/report` endpoint now also records the reporting phone's IP
address (`applyReport` takes a 4th `ip` argument now) alongside its GPS fix, and the "My
registered phones" list in `www/away-hub.js` (Update 6) shows it under each phone's location.
This is just the IP address the server saw the request come from — informational (can hint at
network/ISP), not a second independent location source; GPS stays the actual location signal.

## Update 10 — MCP server: new `phone_locations` tool (+ what's NOT buildable the same way)

Added a 6th MCP tool, `phone_locations`: Claude (or any MCP client connected to your Aureon
connector) can now list your own registered Sentinel phones — last GPS location, battery %,
how long ago each checked in. **Zero new Android work needed** — `AureonLocationService.java`
was already sending battery level in its `/api/phoneloc/report` calls (Update 6/8's phone
locator), this tool just reads that existing data. Read-only, same as every other tool here.

**On the other three you asked for — checked, and they need real new infrastructure, not
just a tool added to this file:**
- **Calendar**: there's no Google Calendar integration in this repo at all yet. `gmail-hub.js`'s
  OAuth only requests Gmail scope. Adding Calendar needs its own OAuth consent flow + a new
  `calendar-hub.js` module — same size of build as Gmail's integration was. Buildable as a
  separate task if wanted.
- **WhatsApp**: there is no server-side API for a personal WhatsApp account at all — reading
  WhatsApp only works the way Aureon already does it (the Android accessibility service, with
  the screen open, when you ask in chat/voice). For an MCP tool to read WhatsApp from the cloud
  with no live phone connection, the phone would need to run a background
  `NotificationListenerService` capturing message previews and sync them to Firestore
  continuously — meaningfully more invasive (constant background message capture) and, if this
  app is ever distributed via Play Store rather than sideloaded, that permission category is
  heavily restricted and risks the listing. Flagging before building, not building blind.
- **SMS**: similar gap — Android already has on-device "read recent SMS" (used live in chat/
  voice), but nothing syncs it to the backend for an MCP tool to read later. Buildable with a
  new periodic sync (phone → Firestore, same pattern as the phone locator), summarized like
  `gmail_important` does (sender + one-line reason, not raw message dumps) rather than a raw
  message feed — smaller and less invasive than the WhatsApp case, happy to build this one next
  if wanted.

## Update 11 — CyberCore: real auth bug fixed (dashboard would have always 401'd)

Found while answering "CyberCore kaha dekhu": `backend/cybercore` was mounted behind
`verifyAuth` (Firebase ID token), but `dashboard.html`'s own `fetch()` calls never sent one —
it was built as a standalone page, not part of the logged-in Capacitor app. So even once the
`/dashboard` route existed, every scan button on it would have 401'd. Fixed properly:
- Removed `verifyAuth` from the `/api/cybercore` mount.
- Added a `requireAdminKey` middleware inside `cybercore/routes.js` — same `ADMIN_KEY` env var
  + `crypto.timingSafeEqual` pattern as `doctor.js`'s admin routes (you already have this env
  var set from Update 8). `/dashboard` and `/health` stay open (just the page shell + a status
  ping); every actual scan/report/history endpoint requires the key.
- `dashboard.html` now prompts for the key once (`prompt()`), caches it in `localStorage`, and
  sends it as `x-admin-key` on all three of its fetch calls. A 401 clears the cached key so a
  typo doesn't get stuck.
- Also added the missing `GET /api/cybercore/dashboard` route itself (it was a loose file with
  no route serving it at all before this — the earlier "run a second python http.server on
  port 8081" workaround isn't needed anymore). Once deployed: open
  `https://<your-render-url>/api/cybercore/dashboard` directly.

## Update 12 — Doctor Mode: removed the floating 🩺 FAB

You asked to remove the separate floating button and keep just the model-picker "Medical"
entry. Removed the FAB creation (and its now-unused CSS rule) from `www/doctor.js` — the
full-screen panel itself is untouched and still opens the same way, just only via
`AureonDoctor.open()` from `medical-hub.js`'s model-picker hook, not an always-visible button.

Also clarified, since you were looking at the wrong dashboards in your screenshots:
`backend/sentinel-dashboard.js` (self-healing monitor) and `backend/security/` (SOC —
protects Aureon's own backend, shows the *current viewer's* browser IP) are both pre-existing
and unrelated to CyberCore. CyberCore's own dashboard is at `/api/cybercore/dashboard`. The
phone-locator IP (Update 8) only shows inside the app itself, in the "My registered phones"
card (open via typing "call report" in chat) — not in either of those two web dashboards.

## Update 13 — CyberCore link added to the Sentinel dashboard

Added `<a class="sec-link" href="/api/cybercore/dashboard">🛡️ CyberCore →</a>` next to the
existing "Security Dashboard" / "Ava Desktop" links at the top of `sentinel-dashboard.js` —
same pattern, just a third link. Opening Sentinel now gets you to CyberCore in one click
instead of needing to know/type the URL.

**Also found while checking this** (transparency, not a bug — nothing needs fixing):
`sentinel-dashboard.js` already had its own built-in phone-tracking UI (`/api/sentinel/phones`,
`/phones/lost`, `/phones/ring`, `phoneTrail()`/`phoneButtons()` rendering) — it was already part
of the v60-update file I copied wholesale back in Update 2, I just hadn't noticed it. So Update
6's "missing piece" (a UI to see registered phones + lost/ring) wasn't actually missing — it
already existed as a web-dashboard view here; I built a second, independent one (the in-app
"My registered phones" card in `away-hub.js`, reachable by typing "call report" in chat). Both
now work side by side, pointed at the same underlying `phone-locator.js` data, with no conflict
— one's a browser dashboard, one's inside the app — but it was genuinely redundant effort on my
part, worth being upfront about.

## Next step
Unzip this over your working copy (or push as a new commit), then in `backend/`:
```bash
npm install
```
Redeploy to Render as usual. Test `/api/cybercore/health` once deployed to confirm it mounted.
