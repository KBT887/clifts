// Lazy-loaded authentication bridge for Milestone 6a.
// - Production / staging with VITE_CLERK_PUBLISHABLE_KEY: dynamically loads Clerk JS from the publishable key's
//   Frontend API host ONLY when the user taps Sign in or already opted into an account (0 bytes in cold entry JS or precache).
// - Localhost / Playwright tests before live Clerk keys are connected: supports a clean local/test auth adapter
//   (never enabled on public non-localhost hosts).

import type { AuthProviderMode, AuthSession } from './types'

const LOCAL_SESSION_KEY = 'clifts.m6a.localAuth'

interface ClerkSessionLike {
  getToken(options?: { skipCache?: boolean }): Promise<string | null>
}

interface ClerkUserLike {
  id: string
  firstName?: string | null
  username?: string | null
}

interface ClerkGlobalLike {
  loaded?: boolean
  load(options?: Record<string, unknown>): Promise<void>
  user?: ClerkUserLike | null
  session?: ClerkSessionLike | null
  openSignIn?(options?: Record<string, unknown>): void
  signOut(): Promise<void>
}

/** Optional test/E2E auth bridge injected in Playwright or local dev harnesses. */
export interface TestAuthBridge {
  getSession: () => Promise<AuthSession | null>
  getToken: (forceRefresh?: boolean) => Promise<string | null>
  signIn: (displayName: string) => Promise<AuthSession>
  signOut: () => Promise<void>
}

declare global {
  interface Window {
    Clerk?: ClerkGlobalLike
    __CLIFTS_TEST_AUTH__?: TestAuthBridge
  }
}

interface StoredLocalSession {
  subject: string
  displayName: string
  token: string
}

function getClerkPublishableKey(): string {
  const key = (import.meta.env?.VITE_CLERK_PUBLISHABLE_KEY as string | undefined)?.trim() ?? ''
  return /^pk_(test|live)_[A-Za-z0-9+/=_-]+$/.test(key) ? key : ''
}

function decodeClerkFrontendApi(publishableKey: string): string | null {
  try {
    const encoded = publishableKey.replace(/^pk_(test|live)_/, '')
    const decoded = atob(encoded).replace(/\$$/, '').trim()
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(decoded)) return null
    return decoded
  } catch {
    return null
  }
}

function isLocalHost(): boolean {
  if (typeof location === 'undefined') return false
  return location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.hostname === '[::1]'
}

export function getAuthProviderMode(): AuthProviderMode {
  if (typeof window !== 'undefined' && window.__CLIFTS_TEST_AUTH__) return 'local'
  const pk = getClerkPublishableKey()
  if (pk && decodeClerkFrontendApi(pk)) return 'clerk'
  if (isLocalHost()) return 'local'
  return 'unconfigured'
}

let clerkLoadPromise: Promise<ClerkGlobalLike> | null = null

async function ensureClerkLoaded(): Promise<ClerkGlobalLike> {
  const pk = getClerkPublishableKey()
  const fapi = pk ? decodeClerkFrontendApi(pk) : null
  if (!pk || !fapi) throw new Error('Account sign-in is not configured on this deployment yet.')

  if (typeof window === 'undefined') throw new Error('Sign-in requires a browser.')
  if (window.Clerk?.loaded) return window.Clerk

  if (!clerkLoadPromise) {
    clerkLoadPromise = new Promise<ClerkGlobalLike>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>('script[data-clifts-clerk="true"]')
      const finish = () => {
        const clerk = window.Clerk
        if (!clerk) return reject(new Error('Sign-in script failed to initialize.'))
        Promise.resolve(clerk.load())
          .then(() => resolve(clerk))
          .catch((err) => reject(err instanceof Error ? err : new Error('Sign-in initialization failed.')))
      }
      if (existing) {
        if (window.Clerk) return finish()
        existing.addEventListener('load', finish, { once: true })
        existing.addEventListener('error', () => reject(new Error('Could not load sign-in. Check your connection.')), { once: true })
        return
      }
      const script = document.createElement('script')
      script.async = true
      script.crossOrigin = 'anonymous'
      script.dataset.cliftsClerk = 'true'
      script.dataset.clerkPublishableKey = pk
      script.src = `https://${fapi}/npm/@clerk/clerk-js@5/dist/clerk.browser.js`
      script.addEventListener('load', finish, { once: true })
      script.addEventListener('error', () => {
        clerkLoadPromise = null
        reject(new Error('Could not load sign-in. Check your connection.'))
      }, { once: true })
      document.head.appendChild(script)
    })
  }
  return clerkLoadPromise
}

function readLocalStored(): StoredLocalSession | null {
  try {
    const raw = globalThis.localStorage?.getItem(LOCAL_SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredLocalSession>
    if (typeof parsed.subject === 'string' && typeof parsed.token === 'string' && parsed.subject && parsed.token) {
      return {
        subject: parsed.subject,
        displayName: typeof parsed.displayName === 'string' ? parsed.displayName : 'Lifter',
        token: parsed.token,
      }
    }
    return null
  } catch {
    return null
  }
}

export async function getAuthSession(): Promise<AuthSession | null> {
  if (typeof window !== 'undefined' && window.__CLIFTS_TEST_AUTH__) {
    return window.__CLIFTS_TEST_AUTH__.getSession()
  }
  const mode = getAuthProviderMode()
  if (mode === 'local') {
    const stored = readLocalStored()
    return stored ? { mode: 'local', subject: stored.subject, suggestedName: stored.displayName } : null
  }
  if (mode === 'clerk') {
    const clerk = await ensureClerkLoaded()
    if (!clerk.user) return null
    return {
      mode: 'clerk',
      subject: clerk.user.id,
      suggestedName: clerk.user.firstName ?? clerk.user.username ?? undefined,
    }
  }
  return null
}

export async function getAuthToken(forceRefresh = false): Promise<string | null> {
  if (typeof window !== 'undefined' && window.__CLIFTS_TEST_AUTH__) {
    return window.__CLIFTS_TEST_AUTH__.getToken(forceRefresh)
  }
  const mode = getAuthProviderMode()
  if (mode === 'local') {
    return readLocalStored()?.token ?? null
  }
  if (mode === 'clerk') {
    const clerk = await ensureClerkLoaded()
    if (!clerk.session) return null
    return clerk.session.getToken(forceRefresh ? { skipCache: true } : undefined)
  }
  return null
}

export async function signInWithProvider(displayName: string): Promise<AuthSession> {
  if (typeof window !== 'undefined' && window.__CLIFTS_TEST_AUTH__) {
    return window.__CLIFTS_TEST_AUTH__.signIn(displayName)
  }
  const mode = getAuthProviderMode()
  if (mode === 'clerk') {
    const clerk = await ensureClerkLoaded()
    if (!clerk.user) {
      if (typeof clerk.openSignIn === 'function') {
        clerk.openSignIn({ afterSignInUrl: location.href, afterSignUpUrl: location.href })
      }
      throw new Error('Complete sign-in in the account window, then return here.')
    }
    return {
      mode: 'clerk',
      subject: clerk.user.id,
      suggestedName: clerk.user.firstName ?? clerk.user.username ?? displayName,
    }
  }
  if (mode === 'local') {
    const clean = displayName.trim().slice(0, 30) || 'Lifter'
    const existing = readLocalStored()
    const next: StoredLocalSession = existing ?? {
      subject: `local_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      displayName: clean,
      token: `local.${crypto.randomUUID()}`,
    }
    next.displayName = clean
    globalThis.localStorage?.setItem(LOCAL_SESSION_KEY, JSON.stringify(next))
    return { mode: 'local', subject: next.subject, suggestedName: next.displayName }
  }
  throw new Error('Online accounts are not enabled on this deployment yet.')
}

export async function signOutFromProvider(): Promise<void> {
  if (typeof window !== 'undefined' && window.__CLIFTS_TEST_AUTH__) {
    await window.__CLIFTS_TEST_AUTH__.signOut()
    return
  }
  const mode = getAuthProviderMode()
  if (mode === 'local') {
    globalThis.localStorage?.removeItem(LOCAL_SESSION_KEY)
    return
  }
  if (mode === 'clerk' && typeof window !== 'undefined' && window.Clerk?.loaded) {
    await window.Clerk.signOut()
  }
}
