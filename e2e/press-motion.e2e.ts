import { expect, test, type Locator, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name })

/** Names of every CSS animation that starts, recorded from the first frame (see first-open.e2e.ts). Ends and cancels are recorded as `end:name` and `cancel:name`. */
async function recordAnimations(page: Page) {
  await page.addInitScript(() => {
    const names: string[] = ((window as unknown as { __anims: string[] }).__anims = [])
    document.addEventListener('animationstart', (e) => names.push(e.animationName), true)
    document.addEventListener('animationend', (e) => names.push(`end:${e.animationName}`), true)
    document.addEventListener('animationcancel', (e) => names.push(`cancel:${e.animationName}`), true)
  })
  return () => page.evaluate(() => (window as unknown as { __anims: string[] }).__anims)
}

async function startWorkout(page: Page) {
  await page.getByRole('button', { name: 'Start workout' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  if (await gate.isVisible().catch(() => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(gate).toBeHidden()
  }
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  return live
}

const logButton = (live: Locator) => live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ })

/** Finishes a short workout, then opens its set editor in the Log tab so the Stepper shows. */
async function openLogEditor(page: Page) {
  const live = await startWorkout(page)
  for (let i = 0; i < 6; i++) await logButton(live).click()
  await live.getByRole('button', { name: /Finish early/ }).click()
  await expect(live).toBeHidden()
  await tab(page, 'Log').click()
  await page.getByRole('button', { name: /Upper A/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Upper A' })
  await sheet.getByRole('button', { name: /^Edit (set \d+|warm-up)$/ }).first().click()
  return sheet
}

test('set logged: only the new badge pops; a completed row on load does not', async ({ page }) => {
  const anims = await recordAnimations(page)
  await openApp(page)
  const live = await startWorkout(page)
  expect(await anims()).not.toContain('set-pop')
  await logButton(live).click()
  await expect.poll(anims).toContain('set-pop')
  // The pop plays to its end: clearing the flag early would cancel it part-way.
  await expect.poll(anims).toContain('end:set-pop')
  expect(await anims()).not.toContain('cancel:set-pop')

  // Reload mid-workout: the logged set is a completed row on load and stays still.
  await page.reload()
  await expect(page.getByRole('dialog', { name: 'Upper A' }).getByLabel(/, done$/).first()).toBeVisible()
  await page.waitForTimeout(600)
  expect(await anims()).not.toContain('set-pop')
})

test('segmented control: the ink thumb slides to the pressed option', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  const group = page.getByRole('group', { name: 'Theme' })
  const thumb = group.locator('.seg-thumb')
  const transform = () => thumb.evaluate((el) => getComputedStyle(el).transform)
  const buttons = group.getByRole('button')
  const start = await buttons.evaluateAll((els) => els.findIndex((e) => e.getAttribute('aria-pressed') === 'true'))
  const target = start === 2 ? 0 : 2
  const before = await transform()
  await buttons.nth(target).click()
  await expect(buttons.nth(target)).toHaveAttribute('aria-pressed', 'true')
  await expect(buttons.nth(start)).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(transform).not.toBe(before)
  // It ends exactly behind the pressed option.
  await expect
    .poll(async () => Math.abs(((await thumb.boundingBox())?.x ?? 0) - ((await buttons.nth(target).boundingBox())?.x ?? 99)))
    .toBeLessThan(1)
})

test('Settings keeps large labels in bounds and gives stationary press feedback with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', contrast: 'more' })
  await openApp(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  const sheet = page.getByRole('dialog', { name: 'Settings' })
  const toggle = sheet.getByRole('switch', { name: 'Show the coach' })
  expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await expect(toggle.locator('span').last()).toHaveCSS('transition-duration', '0s')
  await expect(sheet).toHaveCSS('backdrop-filter', 'none')
  await toggle.hover()
  await page.mouse.down()
  await expect(toggle).toHaveCSS('transform', 'none')
  await expect.poll(() => toggle.evaluate(el => Number(getComputedStyle(el).opacity))).toBeLessThan(1)
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await page.mouse.move(2, 2)
  await page.mouse.up()
  await page.setViewportSize({ width: 320, height: 640 })
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  await expect.poll(() => sheet.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  await expect(toggle).toHaveCSS('width', '48px')
  expect(await sheet.locator('.seg-label').evaluateAll(els => els.every(el => el.scrollWidth <= el.clientWidth))).toBe(true)
})

test('tab bar: a tap settles the icon, loading does not', async ({ page }) => {
  const anims = await recordAnimations(page)
  await openApp(page)
  await page.waitForTimeout(400)
  expect(await anims()).not.toContain('tab-settle')
  await tab(page, 'Body').click()
  await expect(tab(page, 'Body')).toHaveAttribute('aria-current', 'page')
  await expect.poll(anims).toContain('tab-settle')
})

test('stepper: the number ticks up and down, and not on first render', async ({ page }) => {
  const anims = await recordAnimations(page)
  await openApp(page)
  const sheet = await openLogEditor(page)
  expect(await anims()).not.toContain('tick-up')
  expect(await anims()).not.toContain('tick-down')
  await sheet.getByRole('button', { name: 'Increase reps' }).click()
  await expect.poll(anims).toContain('tick-up')
  await sheet.getByRole('button', { name: 'Decrease reps' }).click()
  await expect.poll(anims).toContain('tick-down')
})

test('reduced motion: no transform keyframes start, fades remain', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  const page = await context.newPage()
  const anims = await recordAnimations(page)
  await openApp(page)
  await tab(page, 'Body').click()
  await expect(tab(page, 'Body')).toHaveAttribute('aria-current', 'page')
  await tab(page, 'Workout').click()
  const live = await startWorkout(page)
  await logButton(live).click()
  await expect.poll(anims).toContain('set-pop-fade')
  for (let i = 0; i < 5; i++) await logButton(live).click()
  await live.getByRole('button', { name: /Finish early/ }).click()
  await expect(live).toBeHidden()
  await tab(page, 'Log').click()
  await page.getByRole('button', { name: /Upper A/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Upper A' })
  await sheet.getByRole('button', { name: /^Edit (set \d+|warm-up)$/ }).first().click()
  await sheet.getByRole('button', { name: 'Increase reps' }).click()
  await expect.poll(anims).toContain('tick-fade')
  const started = await anims()
  for (const name of ['set-pop', 'tab-settle', 'tick-up', 'tick-down']) expect(started).not.toContain(name)
  await context.close()
})
