import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const BENCH = 'Barbell bench press'
const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

async function acceptClickwrapIfOpen(page: Page) {
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  if (await gate.isVisible().catch(() => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(gate).toBeHidden()
  }
}

async function openBenchDetailsFromLibrary(page: Page) {
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByRole('button', { name: /^Chest/ }).click()
  await page.getByRole('button', { name: 'Show lifts for 1 muscle' }).click()
  const lib = page.getByRole('dialog', { name: 'Lifts' })
  await lib.getByPlaceholder('Search lifts').fill(BENCH)
  await lib.getByRole('button', { name: new RegExp(`^${BENCH}`) }).first().click()
  const sheet = page.getByRole('dialog', { name: BENCH })
  await expect(sheet).toBeVisible()
  return sheet
}

test('per-lift progression rule persists, increases weight on repMin under Every session, and keeps weight fixed under Hold steady', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)
  const sheet = await openBenchDetailsFromLibrary(page)

  // Progression rule sits right above Your note, defaulting to Reps first.
  const headings = await sheet.locator('h3, label').allTextContents()
  expect(headings.indexOf('Progression rule')).toBe(headings.indexOf('Your note') - 1)

  const group = sheet.getByRole('group', { name: 'Progression rule' })
  await expect(group.getByRole('button', { name: 'Reps first' })).toHaveAttribute('aria-pressed', 'true')
  await expect(sheet.getByTestId('progression-rule-description')).toHaveText(
    'Hit the top of your rep range on every working set, then add weight.',
  )

  // Switch Barbell bench press to Every session (gated behind legal on first save).
  await group.getByRole('button', { name: 'Every session' }).click()
  await acceptClickwrapIfOpen(page)
  await expect(group.getByRole('button', { name: 'Every session' })).toHaveAttribute('aria-pressed', 'true')
  await expect(sheet.getByTestId('progression-rule-description')).toHaveText(
    'Hit at least the bottom of your rep range on every working set to add weight next session.',
  )

  // Reload and confirm Every session persists.
  await page.reload()
  await openApp(page)
  const reloaded = await openBenchDetailsFromLibrary(page)
  await expect(reloaded.getByRole('group', { name: 'Progression rule' }).getByRole('button', { name: 'Every session' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await reloaded.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('dialog', { name: 'Lifts' }).getByRole('button', { name: 'Close' }).click()

  // Go to Workout (Today) and start Upper A: Barbell bench press is 3 x 6-8 at 45 lb, prefilled at repMin (6).
  await page.getByRole('button', { name: 'Workout', exact: true }).click()
  await page.getByRole('button', { name: 'Start workout' }).click()
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live.getByRole('heading', { name: BENCH })).toBeVisible()

  // Log all 3 working sets at 6 reps (repMin, NOT repMax 8).
  for (let i = 1; i <= 3; i++) {
    await live.getByRole('button', { name: `Log set ${i}` }).click()
  }
  await live.getByRole('button', { name: 'Finish early (3 logged)' }).click()
  await expect(live).toBeHidden()

  // Today now shows the increased weight (45 lb -> 50 lb) and the Every-session rule rationale.
  const benchRow = page.getByRole('button', { name: /Barbell Bench Press/i })
  await expect(benchRow).toContainText(/50\s*lb/)
  await expect(benchRow).toContainText('Every-session rule: hit 3×6 @ 45 lb → +5 lb.')

  // Next session shows 50 lb and the Every-session rule rationale.
  await page.getByRole('button', { name: 'Start workout' }).click()
  await expect(live.getByRole('heading', { name: BENCH })).toBeVisible()
  await expect(live.getByText('Every-session rule: hit 3×6 @ 45 lb → +5 lb.')).toBeVisible()

  // Open Lift Details via the body-map card (bench has a form clip, so Load/Form replaces the Form cues button).
  await live.getByTestId('live-muscle-card').click()
  const details = page.getByRole('dialog', { name: BENCH })
  const ruleGroup = details.getByRole('group', { name: 'Progression rule' })
  await ruleGroup.getByRole('button', { name: 'Hold steady' }).click()
  await expect(ruleGroup.getByRole('button', { name: 'Hold steady' })).toHaveAttribute('aria-pressed', 'true')
  await expect(details.getByTestId('progression-rule-description')).toHaveText(
    'Keep the weight where it is. Progression and stall resets stay off for this lift.',
  )
  await details.getByRole('button', { name: 'Close' }).click()

  // Hit repMax (8 reps) across all 3 working sets at 50 lb under Hold steady -> weight must stay at 50 lb.
  for (let i = 1; i <= 3; i++) {
    await live.getByRole('button', { name: 'One rep more' }).click()
    await live.getByRole('button', { name: 'One rep more' }).click()
    await live.getByRole('button', { name: `Log set ${i}` }).click()
  }
  await live.getByRole('button', { name: 'Finish early (3 logged)' }).click()
  await expect(live).toBeHidden()

  // Today still shows 50 lb with Hold steady rationale, and next session confirms weight stays fixed.
  await expect(benchRow).toContainText(/50\s*lb/)
  await expect(benchRow).toContainText('Hold steady: weight stays at 50 lb until you change it.')
  await page.getByRole('button', { name: 'Start workout' }).click()
  await expect(live.getByText('Hold steady: weight stays at 50 lb until you change it.')).toBeVisible()
  await live.getByRole('button', { name: 'Discard workout' }).click()
  await live.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(live).toBeHidden()

  expect(errors).toEqual([])
})
