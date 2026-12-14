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

## Next step
Unzip this over your working copy (or push as a new commit), then in `backend/`:
```bash
npm install
```
Redeploy to Render as usual. Test `/api/cybercore/health` once deployed to confirm it mounted.
