import { expect, test, type Page } from '@playwright/test'

const build = (page: Page) => page.getByRole('dialog', { name: 'Build my plan' })

const MARK_KEYFRAMES = ['mark-ring-draw', 'mark-ring-nudge', 'mark-plate-in', 'mark-l-drop', 'mark-lift']

/** Names of every CSS animation that starts, recorded from the first frame. */
async function recordAnimations(page: Page) {
  await page.addInitScript(() => {
    const names: string[] = ((window as unknown as { __anims: string[] }).__anims = [])
    document.addEventListener('animationstart', (e) => names.push(e.animationName), true)
  })
  return () => page.evaluate(() => (window as unknown as { __anims: string[] }).__anims)
}

test('first open: the plate loads on at screen centre and lifts away, step 1 shows with no tap, closing leaves the sample day for good', async ({ page }) => {
  const anims = await recordAnimations(page)
  await page.goto('/')
  await expect(build(page)).toBeVisible()
  await expect(build(page).locator('.mark-layer svg')).toBeVisible()
  // No tap needed: step 1 appears by itself and the first tap is an answer, not a "continue".
  await expect(build(page).getByText('Step 1 of 4')).toBeVisible()
  // Step 1 counts as visible while still at opacity 0, so wait for the intro to actually start.
  for (const name of MARK_KEYFRAMES) await expect.poll(anims).toContain(name)
  await expect.poll(anims).toContain('intro-fade')
  // Nothing parks by the Dynamic Island: the mark layer is gone once the intro ends.
  await expect(build(page).locator('.mark-layer')).toHaveCount(0)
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
  for (const name of MARK_KEYFRAMES) expect(await anims()).not.toContain(name)
  await expect(build(page).locator('.mark-layer')).toHaveCount(0)
})

test('first open with reduced motion: a short fade, no transform animation', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  const page = await context.newPage()
  const anims = await recordAnimations(page)
  await page.goto('/')
  await expect(build(page).getByText('Step 1 of 4')).toBeVisible()
  await expect.poll(anims).toContain('intro-fade')
  for (const name of MARK_KEYFRAMES) expect(await anims()).not.toContain(name)
  await expect(build(page).locator('.mark-layer')).toHaveCount(0)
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

const STEP_KEYFRAMES = ['step-head-next', 'step-head-back', 'step-rise', 'bar-fill']

test('step change: heading slides, answers rise, progress fills, and a tap during the entrance registers', async ({ page }) => {
  const anims = await recordAnimations(page)
  await page.goto('/')
  await expect(build(page).locator('.mark-layer')).toHaveCount(0) // intro over
  await expect.poll(anims).toContain('step-head-next')
  await expect.poll(anims).toContain('step-rise')
  expect(await anims()).not.toContain('bar-fill') // first step: nothing newly reached
  await build(page).getByRole('button', { name: /days a week/ }).first().click()
  await build(page).getByRole('button', { name: 'Next' }).click()
  await expect(build(page).getByText('Step 2 of 4')).toBeVisible()
  await expect.poll(anims).toContain('bar-fill')
  // Straight away, while the entrance still plays: the tap lands.
  const first = build(page).getByRole('group').getByRole('button').first()
  await first.click()
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  expect(await anims()).not.toContain('step-head-back')
  await build(page).getByRole('button', { name: 'Back', exact: true }).click()
  await expect(build(page).getByText('Step 1 of 4')).toBeVisible()
  await expect.poll(anims).toContain('step-head-back')
})

test('step change with reduced motion: opacity fades only, no movement', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  const page = await context.newPage()
  const anims = await recordAnimations(page)
  await page.goto('/')
  await build(page).getByRole('button', { name: /days a week/ }).first().click()
  await build(page).getByRole('button', { name: 'Next' }).click()
  await expect(build(page).getByText('Step 2 of 4')).toBeVisible()
  await expect.poll(anims).toContain('step-fade')
  for (const name of STEP_KEYFRAMES) expect(await anims()).not.toContain(name)
  await context.close()
})
