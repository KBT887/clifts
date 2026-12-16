import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

async function edgeSwipe(page: Page, { startX = 12, endX = 190, startY = 440, endY = 444, steps = 12 } = {}) {
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    await page.mouse.move(startX + (endX - startX) * t, startY + (endY - startY) * t)
    await page.waitForTimeout(12)
  }
  await page.mouse.up()
}

test('left-edge swipe dismisses a sheet, short drag springs back, and non-edge or vertical drags never dismiss', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openApp(page)

  // Open Settings bottom sheet
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings).toBeVisible()

  // Non-edge horizontal drag (starts at x=160) does NOT dismiss
  await edgeSwipe(page, { startX: 160, endX: 330, startY: 500, endY: 500 })
  await expect(settings).toBeVisible()

  // Vertical scroll near left edge does NOT dismiss
  await edgeSwipe(page, { startX: 12, endX: 22, startY: 600, endY: 360 })
  await expect(settings).toBeVisible()

  // Short slow left-edge drag below threshold springs back cleanly and stays open
  await edgeSwipe(page, { startX: 10, endX: 52, startY: 500, endY: 502, steps: 16 })
  await page.waitForTimeout(260)
  await expect(settings).toBeVisible()

  // Full left-edge swipe past threshold dismisses Settings cleanly back to Today
  await edgeSwipe(page, { startX: 10, endX: 185, startY: 500, endY: 504 })
  await expect(settings).toBeHidden()
})

test('nested sheet stack: left-edge swipe pops only the topmost sheet one layer at a time', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openApp(page)

  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByRole('button', { name: /^Glutes/ }).click()
  await page.getByRole('button', { name: 'Show lifts for 1 muscle' }).click()
  const lib = page.getByRole('dialog', { name: 'Lifts' })
  await expect(lib).toBeVisible()

  await lib.getByPlaceholder('Search lifts').fill('Cable glute kickback')
  await lib.getByRole('button', { name: /^Cable glute kickback/ }).first().click()
  const details = page.getByRole('dialog', { name: 'Cable glute kickback' })
  await expect(details).toBeVisible()

  // First left-edge swipe closes ONLY LiftDetailsSheet -> returns to LiftLibrary
  await edgeSwipe(page, { startX: 10, endX: 190, startY: 460, endY: 462 })
  await expect(details).toBeHidden()
  await expect(lib).toBeVisible()

  // Second left-edge swipe closes LiftLibrary -> returns to Body tab
  await edgeSwipe(page, { startX: 10, endX: 190, startY: 460, endY: 462 })
  await expect(lib).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Body' })).toBeVisible()
})

test('a blocked swipe leaves the gym draft and discard prompt on screen', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: /Commercial Gym/ }).click()
  await page.getByRole('button', { name: 'Edit Home Gym' }).click()
  const editor = page.getByRole('dialog', { name: 'Home Gym' })
  await editor.getByLabel('Gym name').fill('Draft')
  await edgeSwipe(page)
  const keep = editor.getByRole('button', { name: 'Keep editing' })
  await expect(keep).toBeInViewport()
  await keep.click()
  await expect(editor.getByLabel('Gym name')).toHaveValue('Draft')
})

test('multi-step Onboarding: left-edge swipe steps back one step at a time, then closes from Step 1', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openApp(page)

  await page.getByRole('button', { name: 'Build my plan' }).click()
  const dlg = page.getByRole('dialog', { name: 'Build my plan' })
  await expect(dlg.getByText('Your plan / 1 of 4')).toBeVisible()

  // Advance Step 1 -> Step 2 -> Step 3
  await dlg.getByRole('button', { name: /4 days/ }).click()
  await dlg.getByRole('button', { name: 'Next' }).click()
  await expect(dlg.getByText('Your plan / 2 of 4')).toBeVisible()

  await dlg.getByRole('button', { name: /^Starting out, or returning/ }).click()
  await dlg.getByRole('button', { name: 'Next' }).click()
  await expect(dlg.getByText('Your plan / 3 of 4')).toBeVisible()

  // Left-edge swipe steps back Step 3 -> Step 2 without closing sheet
  await edgeSwipe(page, { startX: 10, endX: 180, startY: 460, endY: 462 })
  await expect(dlg).toBeVisible()
  await expect(dlg.getByText('Your plan / 2 of 4')).toBeVisible()

  // Left-edge swipe steps back Step 2 -> Step 1
  await edgeSwipe(page, { startX: 10, endX: 180, startY: 460, endY: 462 })
  await expect(dlg).toBeVisible()
  await expect(dlg.getByText('Your plan / 1 of 4')).toBeVisible()

  // Left-edge swipe on Step 1 (reopened from Today) closes Onboarding cleanly
  await edgeSwipe(page, { startX: 10, endX: 195, startY: 460, endY: 462 })
  await expect(dlg).toBeHidden()
})

test('reduced motion: left-edge swipe still goes back cleanly without horizontal glide', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  const page = await ctx.newPage()
  await openApp(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings).toBeVisible()
  await edgeSwipe(page, { startX: 10, endX: 180, startY: 500, endY: 500 })
  await expect(settings).toBeHidden()
  await ctx.close()
})
