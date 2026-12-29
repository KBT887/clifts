import { expect, test, type Locator, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

async function acceptClickwrapIfOpen(page: Page) {
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  if (await gate.isVisible().catch(() => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(gate).toBeHidden()
  }
}

async function expectTapTarget(loc: Locator) {
  const box = await loc.boundingBox()
  expect(box).not.toBeNull()
  expect(box!.height).toBeGreaterThanOrEqual(47.5)
}

const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name })

test('timed lifts: create custom Wall sit, build routine with Forearm plank, run hold timer in LiveSession, and chart seconds in Progress', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)

  // 1) Open Week plan -> New routine -> Add a lift -> create custom timed lift "Wall sit"
  await page.getByRole('button', { name: 'Swap' }).click()
  const planner = page.getByRole('dialog', { name: 'Week plan' })
  await expect(planner).toBeVisible()
  await planner.getByRole('button', { name: 'New routine' }).click()

  const newRoutine = page.getByRole('dialog', { name: 'New routine' })
  await expect(newRoutine).toBeVisible()
  await newRoutine.getByLabel('Routine name').fill('Core & Holds')
  for (const day of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) {
    await newRoutine.getByRole('button', { name: day, exact: true }).click()
  }

  await newRoutine.getByRole('button', { name: 'Add a lift' }).click()
  const picker = page.getByRole('dialog', { name: 'Lifts' })
  await expect(picker).toBeVisible()

  await picker.getByRole('button', { name: 'New lift' }).click()
  const liftForm = page.getByRole('dialog', { name: 'New lift' })
  await expect(liftForm).toBeVisible()
  await liftForm.getByLabel('Name').fill('Wall sit')
  await liftForm.getByLabel('Primary muscle').selectOption('quads')
  await liftForm.getByLabel('Equipment kind').selectOption('bodyweight')
  await liftForm.getByRole('group', { name: 'Track by' }).getByRole('button', { name: 'Seconds' }).click()
  await liftForm.getByLabel(/Bodyweight, can add weight/).check()
  await liftForm.getByRole('button', { name: 'Save lift' }).click()
  await acceptClickwrapIfOpen(page)
  await expect(liftForm).toBeHidden()

  // Pick Forearm plank first
  await picker.getByPlaceholder('Search lifts').fill('Forearm plank')
  await picker.getByRole('button', { name: /^Forearm plank/ }).first().click()
  await expect(picker).toBeHidden()

  // Pick the newly created custom Wall sit second
  await newRoutine.getByRole('button', { name: 'Add a lift' }).click()
  await expect(picker).toBeVisible()
  await picker.getByPlaceholder('Search lifts').fill('Wall sit')
  await picker.getByRole('button', { name: /^Wall sit/ }).first().click()
  await expect(picker).toBeHidden()

  // Verify SlotCard renders seconds presets & Min sec / Max sec steppers
  const plankSlot = newRoutine.getByRole('listitem', { name: 'Forearm plank' })
  await expect(plankSlot.getByRole('group', { name: 'Hold time quick picks' })).toBeVisible()
  await expect(plankSlot.getByRole('button', { name: '30–60s' })).toHaveAttribute('aria-pressed', 'true')
  await expect(plankSlot.getByRole('button', { name: '60–90s' })).toBeVisible()
  await expect(plankSlot.getByRole('button', { name: 'Increase min sec' })).toBeVisible()
  await expect(plankSlot.getByRole('button', { name: 'Increase max sec' })).toBeVisible()

  const wallSitSlot = newRoutine.getByRole('listitem', { name: 'Wall sit' })
  await expect(wallSitSlot.getByRole('button', { name: '30–60s' })).toHaveAttribute('aria-pressed', 'true')

  await newRoutine.getByRole('button', { name: 'Save routine' }).click()
  await acceptClickwrapIfOpen(page)
  await expect(newRoutine).toBeHidden()
  await planner.getByRole('button', { name: 'Close' }).click()
  await expect(planner).toBeHidden()

  // 2) Start workout and verify Seconds stepper + inline Hold timer
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)
  const live = page.getByRole('dialog', { name: 'Core & Holds' })
  await expect(live).toBeVisible()
  await expect(live.getByRole('heading', { name: 'Forearm plank' })).toBeVisible()
  await expect(live.getByTestId('live-set-subtitle')).toContainText('30–60s')
  await expect(live.getByText('Seconds', { exact: true })).toBeVisible()

  const plusFive = live.getByRole('button', { name: '5 seconds more' })
  await expectTapTarget(plusFive)
  await plusFive.click()
  await expect(live.getByRole('button', { name: 'Seconds: 35. Tap to type' })).toHaveText('35s')

  // Start hold timer, let it run > 1s, stop it, verify elapsed seconds written into Seconds value
  const holdBtn = live.getByTestId('hold-timer-button')
  await expectTapTarget(holdBtn)
  await expect(holdBtn).toHaveText(/Start hold/)
  await holdBtn.click()
  await expect(holdBtn).toHaveText(/Stop · 0:0[0-9]/)
  await page.waitForTimeout(1300)
  await expect(holdBtn).toHaveText(/Stop · 0:0[1-9]/)
  await holdBtn.click()
  await expect(holdBtn).toHaveText(/Start hold/)

  const secBtn = live.getByRole('button', { name: /^Seconds: \d+\. Tap to type$/ })
  await expect(secBtn).toHaveText(/^[1-9]s$/)

  // Bump to a realistic hold and log Set 1
  for (let i = 0; i < 8; i++) await plusFive.click()
  await live.getByRole('button', { name: 'Log set 1' }).click()

  // Verify completed row displays formatted seconds
  await expect(live.getByRole('button', { name: /Set 1/ })).toContainText(/BW × \d+s/)

  // Finish early and verify Progress charts longest hold in seconds without StrengthRatio
  await live.getByRole('button', { name: /Finish early/ }).click()
  await expect(live).toBeHidden()

  await tab(page, 'Progress').click()
  await expect(page.getByText('Longest hold, best set each session')).toBeVisible()
  await expect(page.getByRole('img', { name: /Forearm plank: 1 session, latest (?:\d+s|\d+:\d{2})/ })).toBeVisible()
  await expect(page.getByText('Longest hold', { exact: true })).toBeVisible()
  await expect(page.getByTestId('strength-ratio')).toHaveCount(0)

  expect(errors).toEqual([])
})
