# Feedback relay (`POST /api/feedback`)

A Cloudflare Pages Function (`api/feedback.ts`). It takes the app's anonymous feedback and forwards it to a private Discord-compatible webhook. Tests: `npx vitest run test/functions` (kept outside `functions/`, which Pages turns into routes). Types: `npx tsc --noEmit -p functions/tsconfig.json`.

## Configuration

`wrangler.toml` at the repo root holds `SITE_ORIGIN` and the `FEEDBACK_KV` binding for production and preview (dashboard editing of these is off while that file exists). The two secrets are set per environment with `npx wrangler pages secret put <NAME> --project-name clifts` (add `--env preview` for previews). Names only here. Never commit a value.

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

Request: `POST`, `Content-Type: application/json`, `Origin` equal to `SITE_ORIGIN`, body at most 4 KB:
`{ "category": "bug" | "feature" | "lift-request", "message": string (10..1500 chars), "appVersion"?: string (<= 40 chars, letters, digits, . + - _), "website"?: string }`.

| Status | When |
| :--- | :--- |
| 204 | Forwarded (or identical confirmed delivery within 30 s deduplicated in isolate). Also returned, without forwarding, when the hidden `website` field is filled (honeypot). |
| 400 | Not exact `application/json`, body over 4 KB, or a field out of range. |
| 403 | `Origin` or request URL origin does not match `SITE_ORIGIN`. |
| 405 | Any method but POST (`Allow: POST`). |
| 429 | 4th accepted message from the same IP within 10 minutes, per-key concurrent/1.1 s burst, or upstream Discord rate limit / cooldown. `Retry-After` in seconds (`Cache-Control: no-store`). |
| 502 | The webhook refused (non-429), redirected, timed out (> 4 s), or could not be reached. |
| 503 | A variable/binding above is missing, KV read/write failed (including free-tier 1,000 writes/day exhaustion), or isolate burst table is saturated (`Retry-After: 60`). |

## Scaling & staging isolation guardrails

- **Isolate preview/staging KV before load testing:** Verify `wrangler.toml` preview/staging `FEEDBACK_KV` points to a separate namespace from production and uses a non-delivering staging sink before running k6 (`D:\Claude\clifts-scaling\load-tests\`).
- **KV free-tier trigger (800 writes/day):** Cloudflare KV Free allows 1,000 writes/day (1 write/s per key even on Paid). The isolate burst + 30 s confirmed-success dedup guards prevent accidental double-writes, and KV errors fail closed with `503` rather than hitting Discord. If daily writes cross 800/day or Discord 429s cross 1% in 5 minutes on two checks in a row, upgrade to Workers Paid + atomic D1/Durable Object limiter (and a Queue buffer if Discord bursts persist).

The forwarded message sits inside a code block with `@` neutralised and `allowed_mentions: { parse: [] }`, so it cannot ping anyone or render a link. No IP, hash or header is forwarded or logged.

Only files that export `onRequest*` become routes, so `api/feedback.test.ts` is not deployed as one. Check this on the first deploy.

---

# Online Mode — Milestone 6a (`/api/m6/*`)

Optional accounts with `@usernames`, Private/Public account privacy (Private default), Founding Members (`#1`–`#10,000`), multi-device workout & routine sync, directed follows, Crew Feed activity stream, and server-calculated consistency rankings (streaks, workouts completed, plan adherence — lift weights off by default).

- **Schema:** `migrations/0001_m6_init.sql` (SQLite/D1 and PostgreSQL portable).
- **Repository boundary:** `functions/lib/repo.ts` (`CrewRepository`) + `functions/lib/d1Repo.ts` (`D1CrewRepository`).
- **Auth:** `functions/lib/auth.ts` (Web Crypto RS256 JWKS verification; rejects `none`/`HS256`, verifies `iss`, `sub`, `exp`, `nbf`, `aud`, `azp`, refreshes on `kid` rotation).
- **Routes (all responses send `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex`):**
  - `GET / POST / PATCH / DELETE /api/m6/account` (incl. `?checkUsername=` live availability, CAS `expectedPrivacyVersion`, 30-day rename cooldown, 90-day handle quarantine, `audience_epoch` revocation on Public → Private)
  - `GET / POST /api/m6/sync` (discriminated workout + routine batch sync, HMAC-signed keyset cursors with `410 CURSOR_EXPIRED`, idempotency receipts)
  - `GET /api/m6/search?q=` (authenticated covering-index `@username` search: Public prefix `>= 3` chars, Private exact full handle stub only, 30/min rate limit)
  - `GET /api/m6/profiles/:username` (single atomic batch ACL profile projection: Public full, Private approved full, Private unauthorized strict stub, blocked/deleted concealed `404`, optional `?preview=other`)
  - `GET / POST /api/m6/follows` (`following | followers | incoming | outgoing | blocked` + idempotent `follow | approve | decline | unfollow | removeFollower | block | unblock | report`)
  - `GET /api/m6/rankings` (precomputed `user_consistency` for self + actively followed accounts, top 20 + self, `Mutual` tag; never reads `private_json`)
  - `GET /api/m6/feed` (M6a text-only allowlisted recent workout stream for self + actively followed accounts; day-only dates, zero photos/comments until M6b)
- **Required staging/prod bindings (do not provision until M6a passes local review):**
  - `CLIFTS_DB` (D1 database binding with `migrations/0001_m6_init.sql` applied)
  - `CLERK_ISSUER` (variable: Clerk Frontend API issuer URL)
  - `CURSOR_SECRET`, `HANDLE_SECRET`, `CLERK_SECRET_KEY` (secrets via `wrangler pages secret put`)
- **Local tests:** `npx vitest run test/functions` (real Node 24 `node:sqlite` with `PRAGMA foreign_keys = ON` + real Web Crypto RS256 JWKS) and `npx playwright test e2e/m6a-online.e2e.ts`.
