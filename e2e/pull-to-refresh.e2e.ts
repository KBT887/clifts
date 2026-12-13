import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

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
