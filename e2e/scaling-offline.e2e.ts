import { expect, test } from '@playwright/test'
import { openApp } from './open-app.js'

test('slimmer precache loads every lazy tab, Settings, and Week plan cleanly in airplane mode', async ({ page, context }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))

  await openApp(page)
  await expect(page.getByRole('heading', { name: 'Upper A' })).toBeVisible()
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)

  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Upper A' })).toBeVisible()

  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Body' })).toBeVisible()

  await page.getByRole('button', { name: 'Progress', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Progress' })).toBeVisible()

  await page.getByRole('button', { name: 'Log', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Log' })).toBeVisible()

  await page.getByRole('button', { name: 'Workout', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Upper A' })).toBeVisible()

  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Close' }).click()

  await page.getByRole('button', { name: 'Swap' }).click()
  await expect(page.getByRole('dialog', { name: 'Week plan' })).toBeVisible()

  await context.setOffline(false)
  expect(errors).toEqual([])
})
