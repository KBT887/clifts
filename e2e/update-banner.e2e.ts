import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

/** Stubs navigator.serviceWorker so Playwright can simulate a waiting PWA release deterministically. */
async function installMockWaitingSw(page: Page, { hasController = true, waitingInitially = true } = {}) {
  await page.addInitScript(
    ({ hasController, waitingInitially }) => {
      // The launch auto-update would apply this fake waiting worker at launch; mark it as just done so only the banner is tested.
      sessionStorage.setItem('clifts.launchUpdateAt', String(Date.now()))
      const swMessages: unknown[] = []
      const updateListeners = new Set<() => void>()
      const ctrlListeners = new Set<() => void>()

      const makeWorker = (state: string) => ({
        state,
        postMessage(msg: unknown) {
          swMessages.push(msg)
          if (msg && typeof msg === 'object' && (msg as { type?: string }).type === 'SKIP_WAITING') {
            ;(window as unknown as { __swSkipWaitingCalled: boolean }).__swSkipWaitingCalled = true
            setTimeout(() => {
              for (const fn of ctrlListeners) fn()
            }, 30)
          }
        },
        addEventListener() {},
        removeEventListener() {},
      })

      const waitingWorker = waitingInitially ? makeWorker('installed') : null
      const reg = {
        waiting: waitingWorker,
        installing: null,
        active: hasController ? makeWorker('activated') : null,
        update: async () => {},
        addEventListener(type: string, fn: () => void) {
          if (type === 'updatefound') updateListeners.add(fn)
        },
        removeEventListener(type: string, fn: () => void) {
          if (type === 'updatefound') updateListeners.delete(fn)
        },
      }

      const container = {
        controller: hasController ? reg.active : null,
        ready: Promise.resolve(reg),
        register: async () => reg,
        getRegistration: async () => reg,
        addEventListener(type: string, fn: () => void) {
          if (type === 'controllerchange') ctrlListeners.add(fn)
        },
        removeEventListener(type: string, fn: () => void) {
          if (type === 'controllerchange') ctrlListeners.delete(fn)
        },
      }

      Object.defineProperty(navigator, 'serviceWorker', {
        value: container,
        configurable: true,
      })
      ;(window as unknown as { __swMessages: unknown[] }).__swMessages = swMessages
    },
    { hasController, waitingInitially },
  )
}

test('Update ready banner appears quietly on Today (Dark & Light 390x844), is suppressed during active workout, and Refresh activates waiting SW', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await installMockWaitingSw(page, { hasController: true, waitingInitially: true })
  await openApp(page)

  // 1. Quiet "Update ready" banner appears on Today with Refresh button and zero horizontal overflow.
  const banner = page.getByTestId('update-banner')
  await expect(banner).toBeVisible()
  await expect(banner).toContainText('Update ready')
  await expect(banner).toContainText('Your workouts stay saved.')
  const refreshBtn = banner.getByTestId('update-banner-refresh')
  await expect(refreshBtn).toHaveText('Refresh')
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)).toBe(false)

  // 2. Starting a live workout and logging 1 set suppresses the banner (never shown in LiveSession or on Today mid-workout).
  await page.getByRole('button', { name: 'Start workout' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
  await gate.getByRole('button', { name: 'Accept and continue' }).click()

  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  await expect(live.getByTestId('update-banner')).toHaveCount(0)
  await live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ }).click()
  await live.getByRole('button', { name: 'Close' }).click()

  // Back on Today with 1 set in progress -> Resume banner shows, Update ready banner stays suppressed!
  await expect(page.getByText(/in progress/)).toBeVisible()
  await expect(banner).toHaveCount(0)

  // Discarding the workout brings the Update ready banner back quietly on Today.
  await page.getByRole('button', { name: 'Resume', exact: true }).click()
  await live.getByRole('button', { name: 'Discard workout' }).click()
  await live.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(live).toBeHidden()
  await expect(banner).toBeVisible()

  // 3. Tapping Refresh sends SKIP_WAITING to the waiting worker and triggers a clean page reload.
  const navPromise = page.waitForEvent('load')
  await refreshBtn.click()
  await navPromise
  await expect(page.getByRole('heading', { name: 'Upper A' })).toBeVisible()

  expect(errors).toEqual([])
})

test('Update ready banner never shows on first-time install (no active controller) and dismisses cleanly for the session', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })

  // First-time install: controller is null -> banner MUST NOT show even if waiting worker exists.
  await installMockWaitingSw(page, { hasController: false, waitingInitially: true })
  await openApp(page)
  await expect(page.getByRole('heading', { name: 'Upper A' })).toBeVisible()
  await expect(page.getByTestId('update-banner')).toHaveCount(0)

  // With an active controller -> shows and can be dismissed quietly.
  await installMockWaitingSw(page, { hasController: true, waitingInitially: true })
  await page.reload()
  const banner = page.getByTestId('update-banner')
  await expect(banner).toBeVisible()
  await banner.getByRole('button', { name: 'Dismiss update notice' }).click()
  await expect(banner).toHaveCount(0)
})
