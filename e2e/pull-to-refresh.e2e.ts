import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'
import { createTouchPad } from './touch-helpers.js'

async function dragDownOnMain(page: Page, distanceY: number, release = true) {
  const startX = 195
  const startY = 140
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  const steps = 14
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(startX, startY + (distanceY * i) / steps)
  }
  if (release) {
    await page.mouse.up()
  }
}

test('Pull-to-refresh rubber-bands on Today, cancels below threshold, reloads past threshold, and stays disabled in sheets', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)
  const pill = page.getByTestId('pull-to-refresh')
  await expect(pill).toHaveAttribute('data-ptr-phase', 'idle')

  // 1. Pulling down BELOW threshold shows "Pull to refresh" and springs back cleanly without reloading.
  await page.evaluate(() => {
    ;(window as unknown as { __ptrMarker?: string }).__ptrMarker = 'same-page'
  })
  await dragDownOnMain(page, 65, false)
  await expect(pill).toHaveAttribute('data-ptr-phase', 'pulling')
  await expect(pill).toContainText('Pull to refresh')
  await page.mouse.up()
  await expect(pill).toHaveAttribute('data-ptr-phase', 'idle')
  expect(await page.evaluate(() => (window as unknown as { __ptrMarker?: string }).__ptrMarker)).toBe('same-page')

  // 2. When a dialog/sheet (e.g. Settings) is open, pull-to-refresh MUST NOT engage.
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings).toBeVisible()
  await dragDownOnMain(page, 180, true)
  await expect(pill).toHaveAttribute('data-ptr-phase', 'idle')
  await settings.getByRole('button', { name: 'Close' }).click()
  await expect(settings).toBeHidden()

  // 3. Pulling down PAST threshold arms "Release to refresh", then releasing animates "Refreshing..." and reloads the app.
  await dragDownOnMain(page, 190, false)
  await expect(pill).toHaveAttribute('data-ptr-phase', 'armed')
  await expect(pill).toContainText('Release to refresh')

  const docOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
  expect(docOverflow).toBe(false)

  const reloadPromise = page.waitForEvent('load')
  await page.mouse.up()
  await expect(pill).toHaveAttribute('data-ptr-phase', 'refreshing')
  await expect(pill).toContainText(/Refreshing|Updating/)

  await reloadPromise
  await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible()
  // Fresh document confirms a real reload occurred (the old window marker is gone).
  expect(await page.evaluate(() => (window as unknown as { __ptrMarker?: string }).__ptrMarker)).toBeUndefined()

  expect(errors).toEqual([])
})

test.describe('Pull-to-refresh with real touch events (iPhone-style, CDP Input.dispatchTouchEvent)', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })

  const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name })

  /** Records, per touchmove on <main>, whether the page cancelled it (registered after the app's own handler). */
  async function recordTouchMoves(page: Page) {
    await page.evaluate(() => {
      const w = window as unknown as { __moves: boolean[] }
      w.__moves = []
      document.querySelector('main')!.addEventListener('touchmove', (e) => w.__moves.push(e.defaultPrevented), { passive: false })
    })
  }
  const readMoves = (page: Page) => page.evaluate(() => (window as unknown as { __moves: boolean[] }).__moves)

  test('short pull springs back, long pull arms and reloads, touchmoves are cancelled so native bounce cannot steal the gesture', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    await openApp(page)
    const pill = page.getByTestId('pull-to-refresh')
    const touch = await createTouchPad(page)
    await expect(pill).toHaveAttribute('data-ptr-phase', 'idle')
    await page.evaluate(() => {
      ;(window as unknown as { __ptrMarker?: string }).__ptrMarker = 'same-page'
    })

    // Short pull: pulling, then springs back to idle without a reload.
    await recordTouchMoves(page)
    await touch.drag(195, 140, 195, 205)
    await expect(pill).toHaveAttribute('data-ptr-phase', 'pulling')
    await expect(pill).toContainText('Pull to refresh')
    const moves = await readMoves(page)
    expect(moves.length).toBeGreaterThan(5)
    // Everything after the dead zone must be cancelled; only the first few sub-deadzone moves may pass.
    expect(moves.slice(-10).every(Boolean)).toBe(true)
    await touch.end()
    await expect(pill).toHaveAttribute('data-ptr-phase', 'idle')
    expect(await page.evaluate(() => (window as unknown as { __ptrMarker?: string }).__ptrMarker)).toBe('same-page')

    // Long pull: arms, then reloads on release.
    await touch.drag(195, 140, 195, 340, 30)
    await expect(pill).toHaveAttribute('data-ptr-phase', 'armed')
    await expect(pill).toContainText('Release to refresh')
    const reload = page.waitForEvent('load')
    await touch.end()
    await expect(pill).toHaveAttribute('data-ptr-phase', 'refreshing')
    await reload
    await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as { __ptrMarker?: string }).__ptrMarker)).toBeUndefined()
    expect(errors).toEqual([])
  })

  test('does not engage when main is scrolled down, when Settings is open, or on a horizontal swipe', async ({ page }) => {
    await openApp(page)
    const pill = page.getByTestId('pull-to-refresh')
    const touch = await createTouchPad(page)
    await page.evaluate(() => {
      ;(window as unknown as { __ptrMarker?: string }).__ptrMarker = 'same-page'
    })

    // Horizontal swipe, right to left (a left-to-right one triggers Chrome's own history-back overscroll gesture).
    await touch.drag(300, 300, 120, 330, 20)
    await expect(pill).toHaveAttribute('data-ptr-phase', 'idle')
    await touch.end()

    // Scrolled down: make main scrollable if the page is short, then scroll it.
    const scrollable = await page.evaluate(() => {
      const main = document.querySelector('main')!
      main.scrollTop = 200
      return main.scrollTop
    })
    expect(scrollable, 'Today must be scrollable for this check').toBeGreaterThan(0)
    await touch.drag(195, 200, 195, 420, 24)
    await expect(pill).toHaveAttribute('data-ptr-phase', 'idle')
    await touch.end()
    await page.evaluate(() => {
      document.querySelector('main')!.scrollTop = 0
    })

    // Settings sheet open.
    await page.getByRole('button', { name: 'Settings' }).click()
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await expect(settings).toBeVisible()
    await touch.drag(195, 140, 195, 360, 24)
    await expect(pill).toHaveAttribute('data-ptr-phase', 'idle')
    await touch.end()
    await expect(pill).toHaveAttribute('data-ptr-phase', 'idle')
    expect(await page.evaluate(() => (window as unknown as { __ptrMarker?: string }).__ptrMarker)).toBe('same-page')
  })

  test('works on Today and on Progress', async ({ page }) => {
    await openApp(page)
    const pill = page.getByTestId('pull-to-refresh')
    const touch = await createTouchPad(page)

    for (const name of ['Workout', 'Progress']) {
      await tab(page, name).click()
      await page.evaluate(() => {
        document.querySelector('main')!.scrollTop = 0
      })
      await touch.drag(195, 140, 195, 205)
      await expect(pill, `${name}: pulling`).toHaveAttribute('data-ptr-phase', 'pulling')
      await touch.end()
      await expect(pill).toHaveAttribute('data-ptr-phase', 'idle')

      await touch.drag(195, 140, 195, 340, 30)
      await expect(pill, `${name}: armed`).toHaveAttribute('data-ptr-phase', 'armed')
      const reload = page.waitForEvent('load')
      await touch.end()
      await reload
      await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible()
    }
  })
})
