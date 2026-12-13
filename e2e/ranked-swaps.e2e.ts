import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

async function startWorkout(page: Page) {
  await page.getByRole('button', { name: 'Start workout' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  if (await gate.isVisible().catch(() => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
  }
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live.getByRole('heading', { name: 'Barbell bench press' })).toBeVisible()
  return live
}

test('swap sheet ranks by likeness and lets a lift be hidden', async ({ page }) => {
  await openApp(page)
  const live = await startWorkout(page)
  const sheet = page.getByRole('dialog', { name: 'Replace lift' })
  const fly = sheet.getByRole('button', { name: 'Hide Cable chest fly from swaps' })

  await live.getByRole('button', { name: 'Replace' }).click()
  await expect(sheet).toBeVisible()
  // The closest lift is first and carries the tag: the incline barbell press is nearest a flat barbell press.
  const first = sheet.locator('ul > li').first()
  await expect(first).toContainText('Closest match')
  await expect(first).toContainText('Barbell incline bench press')
  await expect(sheet.getByText('Closest match')).toHaveCount(1)

  // Hide a lift: it leaves the list and moves under the closed disclosure.
  await fly.click()
  await expect(fly).toHaveCount(0)
  const disclosure = sheet.getByRole('button', { name: /^Hidden from swaps \(1\)/ })
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false')
  await expect(sheet.getByRole('button', { name: 'Show Cable chest fly again in swaps' })).toHaveCount(0)
  // Focus stayed inside the list, not the top of the page.
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest('li') !== null)).toBe(true)

  // Close and reopen: still hidden.
  await sheet.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(sheet).toBeHidden()
  await live.getByRole('button', { name: 'Replace' }).click()
  await expect(sheet.getByRole('button', { name: /^Hidden from swaps \(1\)/ })).toBeVisible()
  await expect(fly).toHaveCount(0)

  // Show again brings it back.
  await sheet.getByRole('button', { name: /^Hidden from swaps \(1\)/ }).click()
  await expect(sheet.getByRole('button', { name: /^Hidden from swaps \(1\)/ })).toHaveAttribute('aria-expanded', 'true')
  await sheet.getByRole('button', { name: 'Show Cable chest fly again in swaps' }).click()
  await expect(fly).toBeVisible()
  await expect(sheet.getByRole('button', { name: /^Hidden from swaps/ })).toHaveCount(0)

  // A normal swap is still three taps: Replace (done), pick a lift, Just today.
  await sheet.getByRole('button', { name: /^Dumbbell bench press/ }).click()
  await page.getByRole('dialog', { name: /Swap to Dumbbell bench press/ }).getByRole('button', { name: 'Just today' }).click()
  await expect(live.getByRole('heading', { name: 'Dumbbell bench press' })).toBeVisible()
})
