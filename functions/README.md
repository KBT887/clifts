# Feedback relay (`POST /api/feedback`)

A Cloudflare Pages Function (`api/feedback.ts`). It takes the app's anonymous feedback and forwards it to a private Discord-compatible webhook. Tests: `npx vitest run test/functions` (kept outside `functions/`, which Pages turns into routes). Types: `npx tsc --noEmit -p functions/tsconfig.json`.

## Configuration

`wrangler.toml` at the repo root holds `SITE_ORIGIN` and the `FEEDBACK_KV` binding for production and preview (dashboard editing of these is off while that file exists).

Production and preview use **separate KV namespaces** under the same `FEEDBACK_KV` binding name:

| Environment | Section in `wrangler.toml` | KV namespace ID |
| :--- | :--- | :--- |
| Production (`main`) | `[[kv_namespaces]]` | `2f776c9686d6459d85246eda3ed74b0e` |
| Preview / staging | `[[env.preview.kv_namespaces]]` | `0598e2a543d14d549608c5f1bc4271bc` |

Staging traffic and load tests therefore never share counters or the daily free write quota with production. `scripts/native-contracts.test.mjs` fails if the two IDs ever match again. The two secrets are set per environment with `npx wrangler pages secret put <NAME> --project-name clifts` (add `--env preview` for previews). Names only here. Never commit a value.

| Name | Kind | What it is |
| :--- | :--- | :--- |
| `FEEDBACK_WEBHOOK_URL` | Secret | A Discord webhook URL for a **forum** channel (each message becomes its own post, titled by `threadTitle`). A plain text channel rejects `thread_name`. |
| `IP_SALT` | Secret | A long random string. Mixed with the date and the visitor IP before hashing, so the rate-limit key never holds a raw IP. |
| `SITE_ORIGIN` | Variable | The exact site origin, no trailing slash. Must equal `SITE_ORIGIN` in `src/config/links.ts`. Preview deployments are refused except the staging alias `https://staging.clifts.pages.dev`. |
| `FEEDBACK_KV` | KV namespace binding | Settings > Bindings > KV namespace. Holds only rate-limit counters (expire after 10 minutes). |

If any of the four is missing, the relay answers `503` and the app says feedback is not reaching the developer.

## WAF burst rule: not available yet

A rate-limiting rule (2 requests per 10 seconds per IP on `/api/feedback`) needs the domain's DNS on Cloudflare. `ghostaistudio.dev` is on Vercel DNS, so only the KV counter applies (3 per 10 minutes). Add the rule under Security > WAF > Rate limiting rules if the domain ever moves to Cloudflare.

## Contract

Request: `POST`, `Content-Type: application/json`, `Origin` equal to `SITE_ORIGIN` or a Capacitor native origin (`capacitor://localhost`, `http://localhost`, `https://localhost`), body at most 4 KB:
`{ "category": "bug" | "feature" | "lift-request", "message": string (10..1500 chars), "appVersion"?: string (<= 40 chars, letters, digits, . + - _), "website"?: string }`.

Web clients post to the relative `/api/feedback`. Native apps are served from `capacitor://localhost` or `http(s)://localhost` (no origin to resolve a relative URL against), so they post to `https://clifts.ghostaistudio.dev/api/feedback` and use CORS: `OPTIONS` preflight answers `204` with `Access-Control-Allow-Origin` (allowlisted origins only), `Access-Control-Allow-Methods: POST`, `Access-Control-Allow-Headers: content-type`, `Access-Control-Max-Age`, and every response carries `Vary: Origin`.

| Status | When |
| :--- | :--- |
| 204 | Forwarded (or identical confirmed delivery within 30 s deduplicated in isolate). Also returned, without forwarding, when the hidden `website` field is filled (honeypot), and for an `OPTIONS` preflight. |
| 400 | Not exact `application/json`, body over 4 KB, or a field out of range. |
| 403 | `Origin` is neither `SITE_ORIGIN` nor a native allowlisted origin, request URL origin does not match `SITE_ORIGIN`, `Sec-Fetch-Site` is present and not `same-origin` on a web-origin request, or `CF-Connecting-IP` is missing or empty (checked before any KV call). |
| 405 | Any method but POST or OPTIONS (`Allow: POST`). |
| 429 | 4th accepted message from the same IP within 10 minutes, per-key concurrent/1.1 s burst, isolate aggregate cap (20 per 10 minutes across all IPs, or 250 KV-reaching submissions per UTC day), or upstream Discord rate limit / cooldown. `Retry-After` in seconds (`Cache-Control: no-store`). |
| 502 | The webhook refused (non-429), redirected, timed out (> 4 s), or could not be reached. |
| 503 | A variable/binding above is missing, KV read/write failed (including free-tier 1,000 writes/day exhaustion), or isolate burst table is saturated (`Retry-After: 60`). |

## Scaling & staging isolation guardrails

- **Isolate preview/staging KV before load testing:** Verify `wrangler.toml` preview/staging `FEEDBACK_KV` points to a separate namespace from production and uses a non-delivering staging sink before running k6 (`D:\Claude\clifts-scaling\load-tests\`).
- **KV free write ceiling guard:** per-IP limits alone are not enough, because about 333 spoofed or rotating IPs at 3 writes each would spend the whole 1,000 writes/day free quota. Each isolate therefore also enforces an aggregate sliding window of 20 submissions per 10 minutes across all IPs and a ceiling of 250 KV-reaching submissions per UTC day. Both answer `429` with `Retry-After` **before** any `kv.get` or `kv.put`. A sender refused by its own per-IP limit gives its aggregate slot back, so one noisy IP cannot lock out everyone else. These counters are per isolate (Cloudflare may run several), so they cap damage rather than give an exact global count.
- **KV free-tier trigger (800 writes/day):** Cloudflare KV Free allows 1,000 writes/day (1 write/s per key even on Paid). The isolate burst + 30 s confirmed-success dedup guards prevent accidental double-writes, and KV errors fail closed with `503` rather than hitting Discord. If daily writes cross 800/day or Discord 429s cross 1% in 5 minutes on two checks in a row, upgrade to Workers Paid + atomic D1/Durable Object limiter (and a Queue buffer if Discord bursts persist).

The forwarded message sits inside a code block with `@` neutralised and `allowed_mentions: { parse: [] }`, so it cannot ping anyone or render a link. No IP, hash or header is forwarded or logged.

Only files that export `onRequest*` become routes, so `api/feedback.test.ts` is not deployed as one. Check this on the first deploy.

## Security headers

Responses built in `functions/` bypass `public/_headers`, so every function attaches the site's security headers themselves from `functions/_shared/headers.ts` (CSP, HSTS, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, COOP/CORP). That helper is not a route: it exports no `onRequest*`. Keep it in sync with `public/_headers` when either changes; `test/functions/*.test.ts` asserts the headers are present on `/api/feedback`, `/api/count` and `/demos/*` replies.

---

# Anonymous user counter (`POST /api/count`)

A Cloudflare Pages Function (`api/count.ts`) backed by Cloudflare D1 (`METRICS_DB`) that counts anonymous aggregate installs and active users for the app (`clifts.ghostaistudio.dev`) and the landing page (`get.clifts.ghostaistudio.dev`).

## Configuration

Production and preview use **separate D1 databases** under the same `METRICS_DB` binding name:

| Environment | Section in `wrangler.toml` | Database name | Database ID |
| :--- | :--- | :--- | :--- |
| Production (`main`) | `[[d1_databases]]` | `clifts-metrics` | `2d548495-3a2c-4e77-9536-dea8b923eb85` |
| Preview / staging | `[[env.preview.d1_databases]]` | `clifts-metrics-preview` | `483eba18-797c-4206-b317-bfff3cbe5df5` |

| Name | Kind | What it is |
| :--- | :--- | :--- |
| `METRICS_DB` | D1 database binding | Schema from `migrations/0001_usage_counters.sql`. Holds only integer counters (`usage_counters`): zero user/device IDs, zero IPs, zero cookies, zero workout data. |
| `SITE_ORIGIN` | Variable | App origin allowed to post `surface: "app"` (`pwa`/`browser`). |
| `LANDING_ORIGIN` | Variable | Landing origin allowed to post `surface: "landing"` (`browser`). Prod: `https://get.clifts.ghostaistudio.dev`; preview: `https://staging.clifts-landing.pages.dev`. |

## Contract

Request: `POST`, `Content-Type: application/json`, body at most 512 bytes, exact keys:
`{ "surface": "app" | "landing", "platform": "pwa" | "browser" | "ios" | "android", "newInstall": boolean, "day": boolean, "week": boolean, "month": boolean }` (at least one boolean must be `true`; `landing` only allows `browser`).

- `app` + `pwa | browser` requires `Origin === SITE_ORIGIN`.
- `app` + `ios | android` requires a Capacitor native origin (`capacitor://localhost`, `http://localhost`, `https://localhost`).
- `landing` + `browser` requires `Origin === LANDING_ORIGIN`.

| Status | When |
| :--- | :--- |
| 204 | Upserted into D1 (or `OPTIONS` preflight allowed). |
| 400 | Not exact `application/json`, body over 512 B, invalid/unknown keys, invalid surface/platform combo, or all flags `false`. |
| 403 | Request URL origin does not match `SITE_ORIGIN`, missing/unlisted `Origin`, origin mismatch for surface/platform, or missing `CF-Connecting-IP`. |
| 405 | Any method other than `POST` or `OPTIONS` (`Allow: POST, OPTIONS`). |
| 429 | Per-IP ephemeral RAM-only limit (30 requests / 10 min) or per-isolate daily row-write ceiling (25,000 writes / UTC day). |
| 503 | Missing `METRICS_DB`/`SITE_ORIGIN`, saturated IP map, or D1 write failure. |

## Scaling guardrails

- Cloudflare D1 Free allows 100,000 rows written/day. A returning daily active user sends **1 request (~2 row writes)** per UTC day (`day` + `hour`, plus `week`/`month` on boundary days, and `total` + `new_day` on first open), so the free tier comfortably covers tens of thousands of daily users before needing Workers Paid.
- Read live totals and free-tier headroom anytime with `npm run stats` (`--preview` for staging).
