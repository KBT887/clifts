import { expect, test, type Page } from '@playwright/test'

const build = (page: Page) => page.getByRole('dialog', { name: 'Build my plan' })

const WELCOME_KEYFRAMES = [
  'mark-ring-draw',
  'mark-ring-nudge',
  'mark-plate-in',
  'mark-l-drop',
  'welcome-mark-settle',
  'welcome-copy-in',
  'welcome-dock-in',
]

/** Names of every CSS animation that starts, recorded from the first frame. */
async function recordAnimations(page: Page) {
  await page.addInitScript(() => {
    const names: string[] = ((window as unknown as { __anims: string[] }).__anims = [])
    document.addEventListener('animationstart', (e) => names.push(e.animationName), true)
  })
  return () => page.evaluate(() => (window as unknown as { __anims: string[] }).__anims)
}

test('first open: logo loads ~1.4 s into a welcome CTA screen, Build my plan enters step 1, reload stays on Today', async ({ page }) => {
  const anims = await recordAnimations(page)
  await page.goto('/')
  await expect(build(page)).toBeVisible()
  await expect(build(page).locator('.welcome-mark svg')).toBeVisible()
  // Welcome screen holds the logo, app name, tagline, and primary CTA once the 1.4 s load finishes.
  for (const name of WELCOME_KEYFRAMES) await expect.poll(anims, { timeout: 4000 }).toContain(name)
  await expect(build(page).locator('.welcome-screen')).not.toHaveAttribute('data-intro', /.+/)
  await expect(build(page).getByRole('heading', { name: "C' Lifts" })).toBeVisible()
  await expect(build(page).getByText('Offline strength log. No account, no tracking.')).toBeVisible()
  await expect(build(page).getByRole('button', { name: 'Import from Strong or Hevy' })).toBeVisible()
  await expect(build(page).getByRole('button', { name: 'Try the sample day' })).toBeVisible()

  // Tapping the welcome CTA moves cleanly into step 1 of the plan builder.
  await build(page).getByRole('button', { name: 'Build my plan' }).click()
  await expect(build(page).getByText('Step 1 of 4')).toBeVisible()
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

  // Reopening from Today skips the welcome screen and logo animation, landing straight on step 1.
  await page.getByRole('button', { name: 'Build my plan' }).click()
  await expect(build(page).getByText('Step 1 of 4')).toBeVisible()
  await expect(build(page).locator('.welcome-screen')).toHaveCount(0)
  for (const name of WELCOME_KEYFRAMES) expect(await anims()).not.toContain(name)
})

test('first open with reduced motion: short fade into the welcome CTA, no transform animation', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  const page = await context.newPage()
  const anims = await recordAnimations(page)
  await page.goto('/')
  await expect(build(page).getByRole('button', { name: 'Build my plan' })).toBeVisible()
  await expect.poll(anims).toContain('intro-fade')
  for (const name of WELCOME_KEYFRAMES) expect(await anims()).not.toContain(name)
  await build(page).getByRole('button', { name: 'Build my plan' }).click()
  await expect(build(page).getByText('Step 1 of 4')).toBeVisible()
  await context.close()
})

test('a tap during the logo load settles the welcome screen at once without firing an invisible button', async ({ page }) => {
  await page.goto('/')
  await expect(build(page)).toBeVisible()
  // Tap the middle of the dialog during the early logo load.
  await build(page).click({ position: { x: 195, y: 420 } })
  await expect(build(page).locator('.welcome-screen')).not.toHaveAttribute('data-intro', /.+/)
  await expect(build(page).getByRole('button', { name: 'Build my plan' })).toBeVisible()
  // Trying the sample day closes onboarding and leaves Today.
  await build(page).getByRole('button', { name: 'Try the sample day' }).click()
  await expect(build(page)).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Upper A' })).toBeVisible()
})

const STEP_KEYFRAMES = ['step-head-next', 'step-head-back', 'step-rise', 'bar-fill']

test('step change: heading slides, answers rise, progress fills, and a tap during the entrance registers', async ({ page }) => {
  const anims = await recordAnimations(page)
  await page.goto('/')
  await expect(build(page).locator('.welcome-screen')).not.toHaveAttribute('data-intro', /.+/, { timeout: 4000 })
  await build(page).getByRole('button', { name: 'Build my plan' }).click()
  await expect(build(page).getByText('Step 1 of 4')).toBeVisible()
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
  await expect(build(page).locator('.welcome-screen')).not.toHaveAttribute('data-intro', /.+/)
  await build(page).getByRole('button', { name: 'Build my plan' }).click()
  await build(page).getByRole('button', { name: /days a week/ }).first().click()
  await build(page).getByRole('button', { name: 'Next' }).click()
  await expect(build(page).getByText('Step 2 of 4')).toBeVisible()
  await expect.poll(anims).toContain('step-fade')
  for (const name of STEP_KEYFRAMES) expect(await anims()).not.toContain(name)
  await context.close()
})
