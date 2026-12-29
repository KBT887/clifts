import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/schema'
import {
  flushLockPersistence,
  getPinCooldownMs,
  resetLockMemoryState,
  setAppLockAdapter,
  setPinLock,
  verifyPin,
} from '../lib/appLock'
import { AppLockGate } from './AppLockGate'
import appLockGateSrc from './AppLockGate.tsx?raw'

function makeMemoryStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  }
}

describe('AppLockGate cooldown UI and layout guards', () => {
  beforeEach(async () => {
    vi.stubGlobal('localStorage', makeMemoryStorage())
    resetLockMemoryState()
    setAppLockAdapter(null)
    await flushLockPersistence()
    await db.settings.clear()
  })

  afterEach(async () => {
    await flushLockPersistence()
    setAppLockAdapter(null)
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('drives the cooldown countdown live from getPinCooldownMs, disables input/submit while cooling down, and clears when done', async () => {
    let now = Date.parse('2026-12-21T12:00:00Z')
    vi.spyOn(Date, 'now').mockImplementation(() => now)

    const cfg = await setPinLock('2580', 'app')
    await flushLockPersistence()

    // Before any wrong tries: full-screen lock scrolls with safe-area insets and PIN input is enabled.
    const initialHtml = renderToStaticMarkup(createElement(AppLockGate, { mode: 'app', onUnlocked: () => {} }))
    expect(initialHtml).toContain('overflow-y-auto')
    expect(initialHtml).toContain('env(safe-area-inset-top)')
    expect(initialHtml).toContain('env(safe-area-inset-bottom)')
    expect(initialHtml).toContain('data-testid="lock-pin-input"')
    expect(initialHtml).not.toMatch(/<input[^>]*disabled=""[^>]*data-testid="lock-pin-input"|<input[^>]*data-testid="lock-pin-input"[^>]*disabled=""/)
    expect(initialHtml).not.toContain('data-testid="lock-error"')

    // 5 consecutive wrong PINs trigger a 30s cooldown.
    for (let i = 0; i < 5; i++) {
      await verifyPin('0000', cfg, now)
    }
    expect(getPinCooldownMs(now)).toBe(30_000)

    const coolingHtml = renderToStaticMarkup(createElement(AppLockGate, { mode: 'app', onUnlocked: () => {} }))
    expect(coolingHtml).toContain('data-testid="lock-error"')
    expect(coolingHtml).toContain('Too many tries. Wait 30s and try again.')
    expect(coolingHtml).toMatch(/<input[^>]*disabled=""[^>]*data-testid="lock-pin-input"|<input[^>]*data-testid="lock-pin-input"[^>]*disabled=""/)
    expect(coolingHtml).toMatch(/<button[^>]*disabled=""[^>]*data-testid="lock-pin-submit"|<button[^>]*data-testid="lock-pin-submit"[^>]*disabled=""/)

    // 10s later, the displayed countdown ticks down rather than staying stuck at 30s.
    now += 10_000
    const midHtml = renderToStaticMarkup(createElement(AppLockGate, { mode: 'app', onUnlocked: () => {} }))
    expect(midHtml).toContain('Too many tries. Wait 20s and try again.')
    expect(midHtml).toMatch(/<input[^>]*disabled=""[^>]*data-testid="lock-pin-input"|<input[^>]*data-testid="lock-pin-input"[^>]*disabled=""/)

    // Once the 30s cooldown finishes, the countdown clears and the PIN input re-enables.
    now += 21_000
    expect(getPinCooldownMs(now)).toBe(0)
    const clearedHtml = renderToStaticMarkup(createElement(AppLockGate, { mode: 'app', onUnlocked: () => {} }))
    expect(clearedHtml).not.toContain('data-testid="lock-error"')
    expect(clearedHtml).not.toContain('Wait ')
    expect(clearedHtml).not.toMatch(/<input[^>]*disabled=""[^>]*data-testid="lock-pin-input"|<input[^>]*data-testid="lock-pin-input"[^>]*disabled=""/)
  })

  it('uses an accessible theme token (no undefined --caution-ink/#d97706), new-password autocomplete on PIN setup/change, and trimmed uppercase DELETE', () => {
    expect(appLockGateSrc).not.toContain('--caution-ink')
    expect(appLockGateSrc).not.toContain('#d97706')
    expect(appLockGateSrc.match(/autoComplete="new-password"/g)?.length).toBeGreaterThanOrEqual(4)
    expect(appLockGateSrc).toContain("confirmText.trim().toUpperCase() === 'DELETE'")
  })
})
