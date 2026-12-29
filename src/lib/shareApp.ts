import { LANDING_URL } from '../config/links'

// The landing page, not the app: most people don't know a website can install as an app, and it shows them how.
export const APP_SHARE_DATA = {
  title: "C' Lifts",
  text: 'Offline workout coach. No account, no ads. Installs from your browser like an app.',
  url: LANDING_URL,
} as const

export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'unavailable'

function isShareDismissed(err: unknown): boolean {
  if (!err || typeof err !== 'object' || !('name' in err)) return false
  const name = (err as { name?: unknown }).name
  return name === 'AbortError' || name === 'InvalidStateError'
}

function copyViaTextarea(text: string): boolean {
  if (typeof document === 'undefined' || !document.body || typeof document.execCommand !== 'function') return false
  const el = document.createElement('textarea')
  el.value = text
  el.setAttribute('readonly', '')
  el.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px;pointer-events:none'
  document.body.appendChild(el)
  el.select()
  el.setSelectionRange?.(0, text.length)
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  el.remove()
  return ok
}

let shareInFlight = false

function nativeSharePayload(): ShareData {
  const full: ShareData = { ...APP_SHARE_DATA }
  if (typeof navigator.canShare === 'function') {
    try {
      if (!navigator.canShare(full)) return { url: APP_SHARE_DATA.url }
    } catch {
      // Proceed with the full share payload when canShare throws.
    }
  }
  return full
}

/**
 * Shares the C' Lifts landing page link via the OS Share Sheet on phones/tablets (Web Share API),
 * invoked synchronously on the tap turn so iOS Safari/PWA user-activation holds, falling back to
 * clipboard copy on desktop or restricted browsers.
 */
export async function shareApp(): Promise<ShareOutcome> {
  if (typeof navigator === 'undefined') return 'unavailable'
  if (typeof navigator.share === 'function') {
    if (shareInFlight) return 'cancelled'
    shareInFlight = true
    try {
      await navigator.share(nativeSharePayload())
      return 'shared'
    } catch (err) {
      if (isShareDismissed(err)) return 'cancelled'
    } finally {
      shareInFlight = false
    }
  }
  if (typeof navigator.clipboard?.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(APP_SHARE_DATA.url)
      return 'copied'
    } catch {
      // Fall through to legacy copy path below.
    }
  }
  if (copyViaTextarea(APP_SHARE_DATA.url)) return 'copied'
  return 'unavailable'
}
