import { expect, test, type Locator, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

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

async function finishWorkout(live: Locator) {
  test.slow() // 15 logged sets, as in encourage.e2e.ts
  const done = live.getByRole('heading', { name: 'All sets logged' })
  // force: the main button turns into "Finish workout" after the last set and is held disabled for 0.8 s.
  for (let i = 0; i < 40 && !(await done.isVisible()); i++) {
    await live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ }).click({ timeout: 3000, force: true }).catch(() => {})
  }
  await expect(done).toBeVisible()
  const finish = live.getByRole('button', { name: 'Finish workout' })
  await expect(finish).toBeEnabled()
  await finish.click()
  await expect(live).toBeHidden()
}

/** The tag fades in over 160 ms; toBeVisible passes at opacity 0, so poll the computed opacity. */
const opacityOf = (tag: Locator) => tag.evaluate((el) => Number(getComputedStyle(el).opacity))

test('a set heavier than the old best shows "Best weight"; a set that only matches it shows nothing', async ({ page }) => {
  await openApp(page)
  let live = await startWorkout(page)
  await live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ }).click()
  // The logged row is the one button holding "weight × reps"; while the set is still being edited there is no such button.
  const loggedRow = (l: Locator) => l.getByRole('list', { name: 'Sets' }).getByRole('listitem').first().getByRole('button').filter({ hasText: '×' })
  const oldBest = (await loggedRow(live).innerText()).match(/\d+(\.\d+)? \w+ × \d+$/)![0]
  await finishWorkout(live)

  live = await startWorkout(page)
  const sets = live.getByRole('list', { name: 'Sets' })
  const log = () => live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ })

  // First working set as planned: it equals the old best, so no mark.
  await log().click()
  const first = sets.getByRole('listitem').first()
  await expect(loggedRow(live)).toContainText(oldBest) // same weight and reps as the old set 1
  await expect(first.getByRole('img', { name: /^Record:/ })).toHaveCount(0)

  // Second set, one weight step heavier than anything logged before.
  await live.getByRole('button', { name: 'Increase weight' }).click()
  await log().click()
  const tag = sets.getByRole('img', { name: 'Record: best weight' })
  await expect(tag).toHaveCount(1)
  await expect(tag).toHaveText('Best weight')
  await expect.poll(() => opacityOf(tag)).toBe(1)
})
