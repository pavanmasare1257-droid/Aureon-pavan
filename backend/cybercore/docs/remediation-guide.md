_Shared reference doc — also used by the Sentinel kit. Applies equally to CyberCore's `vulnScan.js` / `scanner.js` findings._

# Remediation Guide

Concrete fixes for each finding type this kit (and CyberCore) can flag.

## Missing HTTP security headers
| Header | Fix |
|---|---|
| Strict-Transport-Security | `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload` — only after confirming the whole domain works over HTTPS. |
| Content-Security-Policy | Start with `Content-Security-Policy: default-src 'self'` and loosen per-directive as needed (script-src, style-src, img-src). Use `Content-Security-Policy-Report-Only` first to test without breaking things. |
| X-Content-Type-Options | `X-Content-Type-Options: nosniff` — safe to add everywhere, no downside. |
| X-Frame-Options | `X-Frame-Options: DENY` (or `SAMEORIGIN` if you legitimately frame your own pages). |
| Referrer-Policy | `Referrer-Policy: strict-origin-when-cross-origin` is a safe default. |
| Permissions-Policy | Explicitly disable unused browser features, e.g. `Permissions-Policy: geolocation=(), microphone=(), camera=()`. |

In Express: use the `helmet` middleware (`npm install helmet`; `app.use(helmet())`) to get
sane defaults for most of these in one line, then tune from there.

## Insecure cookies
- Add `Secure` to every cookie set over HTTPS (never set it on a cookie meant to work over
  plain HTTP, or the cookie won't be sent at all).
- Add `HttpOnly` to any cookie not read by client-side JavaScript (session/auth cookies
  almost always qualify).
- Set `SameSite=Lax` by default; use `SameSite=Strict` for highly sensitive cookies, or
  `SameSite=None; Secure` only if the cookie genuinely needs to be sent cross-site.
- In Express: `res.cookie("session", value, { secure: true, httpOnly: true, sameSite: "lax" })`.

## CORS misconfiguration
- Never combine `Access-Control-Allow-Origin: *` with `Access-Control-Allow-Credentials: true`
  — browsers reject this combination, but some backends still set it incorrectly, which can
  mask other bugs.
- Don't reflect the request's `Origin` header back unconditionally. Maintain an explicit
  allow-list of origins and only echo one back if it matches.
- If credentials (cookies/auth headers) aren't needed cross-origin, drop
  `Access-Control-Allow-Credentials` entirely and keep CORS permissive only for truly public,
  read-only endpoints.

## Risky HTTP methods exposed (TRACE/PUT/DELETE/CONNECT)
- Disable `TRACE` at the web server/reverse-proxy level — it has no legitimate use for most
  web apps and has historically enabled cross-site tracing attacks.
- If `PUT`/`DELETE` are intentional (REST APIs), make sure they require authentication and
  authorization checks identical to their `POST`/`GET` counterparts — the method itself isn't
  the problem, missing access control on it is.

## Weak TLS protocol / cipher
- Disable TLS 1.0/1.1 and SSLv2/v3 entirely at the web server or load balancer — TLS 1.2+
  only (prefer requiring 1.3 where client compatibility allows).
- Remove weak ciphers (RC4, DES, export-grade, NULL ciphers) from the server's cipher list.
- Use Mozilla's SSL Configuration Generator (ssl-config.mozilla.org) for a ready-made,
  current-best-practice config for your exact web server.

## TLS certificate expiring / expired
- Automate renewal (Let's Encrypt + certbot, or your hosting provider's managed TLS) so this
  stops being a manual task.
- Set a calendar/monitoring alert at 30 and 7 days before expiry as a backstop.

## Reflected-input (XSS surface) finding, confirmed exploitable
- Apply context-aware output encoding: HTML-entity-encode for HTML body context,
  attribute-encode for attribute context, JS-string-encode for inline script context — don't
  use one generic encoder for all contexts.
- Add a strict Content-Security-Policy (see header table above) as defense-in-depth even
  after fixing the encoding.
- Prefer a templating engine that auto-escapes by default (most modern ones do) over manual
  string concatenation into HTML.

## SQL error-signature finding, confirmed exploitable
- Switch to parameterized queries / prepared statements everywhere — never concatenate user
  input into a SQL string, including for things like column/table names (use an allow-list
  for those instead, since they can't be parameterized the same way).
- If using an ORM, make sure raw-query escape hatches aren't being used with string
  concatenation anywhere in the codebase (a quick grep for the raw-query function name is
  worth doing project-wide, not just on the flagged endpoint).
- Turn off verbose DB error output in production (`display_errors=Off` in PHP,
  `NODE_ENV=production` for most Node frameworks, custom error handlers that log server-side
  but return a generic message to the client).

## Outdated server/software version
- Patch to the latest stable release in that major version line, or migrate off an
  end-of-life version entirely (EOL software gets no security patches at all).
- If upgrading isn't immediately possible, check whether the specific CVEs that apply to your
  version have a documented mitigation (config change, WAF rule) as a stopgap — not a
  replacement for upgrading.

## Debug/stack-trace information disclosure
- Set production error handling to show a generic message to the client and log full details
  server-side only.
- Remove framework debug modes (`DEBUG=False` in Django, `app.debug = False` in Flask,
  `NODE_ENV=production`, etc.) before deploying.

## Missing rate-limit headers / no visible rate limiting
- Add rate limiting at the reverse-proxy/API-gateway level if you have one, or via middleware
  (`express-rate-limit` for Node).
- Return `RateLimit-*` or `X-RateLimit-*` headers so clients (and future scans) can see the
  policy is actually active — this also helps your own debugging.
