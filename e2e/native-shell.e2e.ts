import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

async function drag(page: Page, { startX, startY, endX, endY, steps = 14 }: { startX: number; startY: number; endX: number; endY: number; steps?: number }) {
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    await page.mouse.move(startX + (endX - startX) * t, startY + (endY - startY) * t)
    await page.waitForTimeout(14)
  }
  await page.mouse.up()
}

test('sheet grab handle: short vertical drag springs back, full downward drag dismisses, and left-edge swipe still works', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openApp(page)

  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings).toBeVisible()

  const handle = settings.getByTestId('sheet-grab-handle')
  const box = await handle.boundingBox()
  expect(box).not.toBeNull()
  const cx = box!.x + box!.width / 2
  const cy = box!.y + box!.height / 2

  // Short slow drag below threshold springs back cleanly and stays open.
  await drag(page, { startX: cx, startY: cy, endX: cx, endY: cy + 48, steps: 18 })
  await page.waitForTimeout(260)
  await expect(settings).toBeVisible()

  // Full downward drag past threshold dismisses Settings cleanly.
  await drag(page, { startX: cx, startY: cy, endX: cx, endY: cy + 220, steps: 14 })
  await expect(settings).toBeHidden()

  // Reopen Settings and confirm left-edge swipe-back still dismisses without conflict.
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(settings).toBeVisible()
  await drag(page, { startX: 10, startY: 500, endX: 190, endY: 504, steps: 12 })
  await expect(settings).toBeHidden()
})

test('a paused flick stays open and a closing sheet can be caught and pulled back', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  const sheet = page.getByRole('dialog', { name: 'Settings' })
  const handle = sheet.getByTestId('sheet-grab-handle')
  await handle.hover()
  await page.mouse.down()
  await page.mouse.move(195, 120, { steps: 2 })
  await page.waitForTimeout(180)
  await page.mouse.up()
  await page.waitForTimeout(320)
  await expect(sheet).toBeVisible()

  // Re-grab within one frame, independent of the test runner's round-trip time.
  await handle.evaluate((el) => {
    const y = el.getBoundingClientRect().top + 8
    const send = (type: string, dy: number) => el.dispatchEvent(new MouseEvent(type, {
      bubbles: true, clientX: 195, clientY: y + dy, buttons: type === 'mouseup' ? 0 : 1,
    }))
    send('mousedown', 0)
    send('mousemove', 200)
    send('mouseup', 200)
    send('mousedown', 200)
    send('mousemove', 10)
    send('mouseup', 10)
  })
  await page.waitForTimeout(320)
  await expect(sheet).toBeVisible()
  await expect.poll(async () => (await sheet.boundingBox())?.y).toBe(24)
})

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

async function acceptClickwrapIfOpen(page: Page) {
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  if (await gate.waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(gate).toBeHidden()
  }
}

test('live workout: right-swipe logs only the active set and ignores short drags, vertical scroll, and upcoming rows', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openApp(page)

  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)

  const activeSwipe = page.getByTestId('active-set-swipe-row')
  await expect(activeSwipe).toBeVisible()
  await activeSwipe.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const box = await activeSwipe.boundingBox()
  expect(box).not.toBeNull()

  // Vertical scroll drag on the active set card does NOT log a set.
  await drag(page, { startX: box!.x + 120, startY: box!.y + 80, endX: box!.x + 124, endY: box!.y + 20, steps: 10 })
  await expect(page.getByRole('button', { name: 'Log set 1' })).toBeVisible()

  // Short slow horizontal drag (< threshold) springs back without logging.
  await drag(page, { startX: box!.x + 80, startY: box!.y + 60, endX: box!.x + 116, endY: box!.y + 61, steps: 18 })
  await page.waitForTimeout(240)
  await expect(page.getByRole('button', { name: 'Log set 1' })).toBeVisible()

  // Full right-swipe logs Set 1 and starts the rest timer dock.
  await drag(page, { startX: box!.x + 70, startY: box!.y + 60, endX: box!.x + 210, endY: box!.y + 62, steps: 14 })
  await expect(page.getByTestId('rest-countdown')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Log set 2' })).toBeVisible()

  // Upcoming sets do NOT swipe-to-log out of order.
  const upcomingRow = page.getByTestId('upcoming-set-swipe-row').first()
  await expect(upcomingRow).toBeVisible()
  await upcomingRow.evaluate((el) => el.scrollIntoView({ block: 'start' }))
  const upBox = await upcomingRow.boundingBox()
  expect(upBox).not.toBeNull()
  await drag(page, { startX: upBox!.x + 60, startY: upBox!.y + upBox!.height / 2, endX: upBox!.x + 210, endY: upBox!.y + upBox!.height / 2, steps: 14 })
  await expect(page.getByLabel('Set 3, done')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Log set 2' })).toBeVisible()
})

test('native Capacitor shell suppresses PWA InstallGuide on Today, Settings, and Onboarding', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    // Capacitor detects iOS from the WebKit bridge when the native bundle loads.
    ;(window as unknown as { webkit: unknown }).webkit = {
      messageHandlers: { bridge: { postMessage: () => {} } },
    }
    ;(window as unknown as { Capacitor?: { isNativePlatform: () => boolean; getPlatform: () => string } }).Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => 'ios',
    }
  })

  // First open in native shell: tap to settle welcome intro, then Get started jumps straight to Step 1 (skips InstallStep).
  await page.goto('/')
  const welcome = page.locator('.welcome-screen')
  await expect(welcome).toBeVisible({ timeout: 6000 })
  await page.mouse.click(195, 220)
  await expect(welcome).not.toHaveAttribute('data-intro', /.+/)
  const getStarted = page.getByRole('button', { name: 'Get started' })
  await getStarted.click()
  await expect(page.getByText('Your plan / 1 of 4')).toBeVisible()
  await expect(page.getByText('Continue in browser')).toHaveCount(0)

  // Close Onboarding -> Today has zero PWA "Install on your phone" card.
  await page.getByRole('button', { name: 'Close' }).first().click()
  await expect(page.getByRole('heading', { name: 'Install on your phone' })).toHaveCount(0)

  // Settings hides the "Install on your phone" section completely in native builds.
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings).toBeVisible()
  await expect(settings.getByRole('heading', { name: 'Install on your phone' })).toHaveCount(0)
})
