// Founder inputs (spec §9, Founder Inputs 4). PLACEHOLDERS: leave a URL as '' until Kelvin gives the real one.
// Any link whose URL is not a real https:// address is hidden, so the app never ships a dead or fake link.

/** Public GitHub repository, for "Star C' Lifts on GitHub". */
export const GITHUB_URL = ''
/** GitHub Discussions or Discord invite, for "Join the community". */
export const COMMUNITY_URL = ''
/** Where the app is served. The feedback relay's SITE_ORIGIN variable in Cloudflare must equal this exactly. */
export const SITE_ORIGIN = 'https://clifts.ghostaistudio.dev'

/** True when a link is filled in and safe to show. */
export const hasLink = (url: string): boolean => url.startsWith('https://')
