import { expect, type Page } from '@playwright/test'

/** Opens the app the way a returning user sees it. A fresh profile auto-opens the plan builder once; close it to reach Today. */
export async function openApp(page: Page) {
  await page.goto('/')
  const build = page.getByRole('dialog', { name: 'Build my plan' })
  // Absent on a reopen (the builder never auto-opens twice), so a short wait is the normal case there.
  const opened = await build.waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false)
  if (!opened) return
  await build.getByRole('button', { name: 'Close' }).click()
  await expect(build).toBeHidden()
}
