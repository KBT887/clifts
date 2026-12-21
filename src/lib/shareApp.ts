import { SITE_ORIGIN } from '../config/links'

export const APP_SHARE_DATA = {
  title: "C' Lifts",
  text: 'Offline workout coach. No account, no ads.',
  url: `${SITE_ORIGIN}/`,
} as const

export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'unavailable'

function isAbortError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && 'name' in err && (err as { name?: unknown }).name === 'AbortError')
}

/** Shares the canonical C' Lifts link via Web Share API, falling back to clipboard copy on desktop/unsupported browsers. */
export async function shareApp(): Promise<ShareOutcome> {
  if (typeof navigator === 'undefined') return 'unavailable'
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ ...APP_SHARE_DATA })
      return 'shared'
    } catch (err) {
      if (isAbortError(err)) return 'cancelled'
    }
  }
  if (typeof navigator.clipboard?.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(APP_SHARE_DATA.url)
      return 'copied'
    } catch {
      return 'unavailable'
    }
  }
  return 'unavailable'
}
