import { expect, test, type Page } from '@playwright/test'

const build = (page: Page) => page.getByRole('dialog', { name: 'Build my plan' })

/** Names of every CSS animation that starts, recorded from the first frame. */
async function recordAnimations(page: Page) {
  await page.addInitScript(() => {
    const names: string[] = ((window as unknown as { __anims: string[] }).__anims = [])
    document.addEventListener('animationstart', (e) => names.push(e.animationName), true)
  })
  return () => page.evaluate(() => (window as unknown as { __anims: string[] }).__anims)
}

test('first open: logo flies in and vanishes, step 1 shows with no tap, closing leaves the sample day for good', async ({ page }) => {
  const anims = await recordAnimations(page)
  await page.goto('/')
  await expect(build(page)).toBeVisible()
  await expect(build(page).locator('.logo-mark svg')).toBeVisible()
  // No tap needed: step 1 appears by itself and the first tap is an answer, not a "continue".
  await expect(build(page).getByText('Step 1 of 4')).toBeVisible()
  // Step 1 counts as visible while still at opacity 0, so wait for the intro to actually start.
  await expect.poll(anims).toContain('logo-settle')
  // Nothing stays in the header (Dynamic Island): the mark is gone once the intro ends.
  await expect(build(page).locator('.logo-mark')).toHaveCount(0)
  const days = build(page).getByRole('button', { name: /days a week/ }).first()
  await days.click()
  await expect(days).toHaveAttribute('aria-pressed', 'true')

  await build(page).getByRole('button', { name: 'Close' }).click()
  await expect(build(page)).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Upper A' })).toBeVisible()

  await page.reload()
  await expect(page.getByRole('heading', { name: 'Upper A' })).toBeVisible()
  await page.waitForTimeout(1500) // a late auto-open would land inside this window
  await expect(build(page)).toHaveCount(0)
  // The button on Today still opens it, without the intro.
  await page.getByRole('button', { name: 'Build my plan' }).click()
  await expect(build(page).getByText('Step 1 of 4')).toBeVisible()
  expect(await anims()).not.toContain('logo-settle')
  await expect(build(page).locator('.logo-mark')).toHaveCount(0)
})

test('first open with reduced motion: a short fade, no transform animation', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  const page = await context.newPage()
  const anims = await recordAnimations(page)
  await page.goto('/')
  await expect(build(page).getByText('Step 1 of 4')).toBeVisible()
  await expect.poll(anims).toContain('intro-fade')
  expect(await anims()).not.toContain('logo-settle')
  await context.close()
})

test('a tap during the intro ends it at once and still lands on the answer', async ({ page }) => {
  await page.goto('/')
  await expect(build(page)).toBeVisible()
  const days = build(page).getByRole('button', { name: /days a week/ }).first()
  await days.click() // as early as a user can; the intro is ~0.8 s long
  await expect(days).toHaveAttribute('aria-pressed', 'true')
  await expect(build(page).locator('.intro-content')).not.toHaveAttribute('data-intro', /.+/)
})
