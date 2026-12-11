# Feedback relay (`POST /api/feedback`)

A Cloudflare Pages Function (`api/feedback.ts`). It takes the app's anonymous feedback and forwards it to a private Discord-compatible webhook. Tests: `npx vitest run test/functions` (kept outside `functions/`, which Pages turns into routes). Types: `npx tsc --noEmit -p functions/tsconfig.json`.

## Set in Cloudflare Pages (Settings > Variables and Secrets, Production)

Names only. Never commit a value.

| Name | Kind | What it is |
| :--- | :--- | :--- |
| `FEEDBACK_WEBHOOK_URL` | Secret | The Discord (or compatible) webhook URL. |
| `IP_SALT` | Secret | A long random string. Mixed with the date and the visitor IP before hashing, so the rate-limit key never holds a raw IP. |
| `SITE_ORIGIN` | Variable | The exact site origin, no trailing slash. Must equal `SITE_ORIGIN` in `src/config/links.ts`. Preview deployments on `*.pages.dev` are refused by design. |
| `FEEDBACK_KV` | KV namespace binding | Settings > Bindings > KV namespace. Holds only rate-limit counters (expire after 10 minutes). |

If any of the four is missing, the relay answers `503` and the app says feedback is not reaching the developer.

## Add by hand: WAF burst rule (Cloudflare dashboard, free plan)

Security > WAF > Rate limiting rules: when the URI path equals `/api/feedback`, count by IP, 2 requests per 10 seconds, action Block. The KV counter covers the slower limit (3 per 10 minutes).

## Contract

Request: `POST`, `Content-Type: application/json`, `Origin` equal to `SITE_ORIGIN`, body at most 4 KB:
`{ "category": "bug" | "feature" | "lift-request", "message": string (10..1500 chars), "appVersion"?: string (<= 40 chars, letters, digits, . + - _), "website"?: string }`.

| Status | When |
| :--- | :--- |
| 204 | Forwarded. Also returned, without forwarding, when the hidden `website` field is filled (honeypot). |
| 400 | Not JSON, body over 4 KB, or a field out of range. |
| 403 | `Origin` is not `SITE_ORIGIN`. |
| 405 | Any method but POST (`Allow: POST`). |
| 429 | 4th accepted message from the same IP within 10 minutes. `Retry-After` in seconds. |
| 502 | The webhook refused or could not be reached. |
| 503 | A variable or binding above is missing. |

The forwarded message sits inside a code block with `@` neutralised and `allowed_mentions: { parse: [] }`, so it cannot ping anyone or render a link. No IP, hash or header is forwarded or logged.

Only files that export `onRequest*` become routes, so `api/feedback.test.ts` is not deployed as one. Check this on the first deploy.
