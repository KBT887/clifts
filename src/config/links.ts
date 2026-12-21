// Founder inputs (spec §9, Founder Inputs 4). Set by Kelvin 11 Dec 2026. The repo is private until launch: make it public before deploying, or these links 404.
// Any link whose URL is not a real https:// address is hidden, so the app never ships a dead or fake link.

/** Public GitHub repository, for "Star C' Lifts on GitHub". */
export const GITHUB_URL = 'https://github.com/KBT887/clifts'
/** GitHub Discussions or Discord invite, for "Join the community". */
export const COMMUNITY_URL = 'https://github.com/KBT887/clifts/discussions'
/** Where the app is served. The feedback relay's SITE_ORIGIN variable in Cloudflare must equal this exactly. */
export const SITE_ORIGIN = 'https://clifts.ghostaistudio.dev'
/** The landing page, with the iPhone and Android install guides. Share buttons send people here, not to the app. Must match LANDING_ORIGIN in wrangler.toml. */
export const LANDING_URL = 'https://get.clifts.ghostaistudio.dev/'
/** The relay itself. Web builds post to the relative `/api/feedback`; native builds have no origin, so they need this. */
export const FEEDBACK_URL = `${SITE_ORIGIN}/api/feedback`
/** Anonymous aggregate usage counter endpoint for native builds (web builds post to the relative `/api/count`). */
export const COUNT_URL = `${SITE_ORIGIN}/api/count`

/** True when a link is filled in and safe to show. */
export const hasLink = (url: string): boolean => url.startsWith('https://')
