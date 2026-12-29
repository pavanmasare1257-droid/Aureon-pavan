# Aureon WebQA — Authorized Website QA Automation

Standalone Node/Express module for automated bug-testing of a website you own or have
explicit permission to test. Uses Playwright (a real headless browser), not API-scraping —
this gives you actual rendered pages, real console errors, and real screenshots.

## What it does
- **Crawl** (`/crawl`): same-origin only, bounded page count/depth. For every page: HTTP
  status, console/JS errors, load time, a screenshot, and every form found on it.
- **Form testing** (`/form-test`): fills a specific form with harmless placeholder data and
  submits it, reports what happened. **Never** auto-submits a form that looks destructive
  (delete/cancel/unsubscribe) or sensitive (password/payment/OTP fields) — those are
  reported, not acted on, unless you explicitly pass `allowDestructive: true`.
- **Performance** (`/perf`): real browser Navigation Timing API numbers (TTFB, DOM
  content loaded, load event, total transferred bytes) — not just wall-clock time.
- **Report** (`/crawl/report`): the crawl, as a readable Markdown file.

## What it deliberately does NOT do
- Never crawls off-site (every link followed is checked against the start URL's origin).
- Never submits destructive or sensitive-looking forms automatically.
- No load-testing/stress-testing (this is functional QA, not a DoS tool — don't repurpose
  it as one).
- No exploit attempts of any kind — this is functional testing, not security testing (pair
  it with CyberCore for that).

## Install
```bash
cd backend/webqa
npm install
npx playwright install chromium   # downloads the actual browser binary, one-time
```
Then in `server.js`:
```js
const { router: webqaRouter } = require('./webqa/routes');
app.use('/api/webqa', verifyAuth, webqaRouter);
```

## Requirements note
Playwright needs its browser binary downloaded (`npx playwright install chromium`) and
enough memory to run a real headless Chromium — on Render's free tier this may be tight;
a small/standard instance is safer for anything beyond a handful of pages. Check
`/api/webqa/health` — it reports whether Playwright is actually installed and working.

## API
Every POST needs `{ ..., "authorized": true }` — same acknowledgement pattern as CyberCore.
- `POST /api/webqa/crawl` `{ url, maxPages?, maxDepth?, authorized }`
- `POST /api/webqa/crawl/report` — same body, returns a Markdown file
- `POST /api/webqa/form-test` `{ pageUrl, formIndex, allowDestructive?, authorized }`
- `POST /api/webqa/perf` `{ url, authorized }`
- `GET /api/webqa/health`

Dashboard: `webqa/dashboard.html` — same standalone-file pattern as CyberCore's.
