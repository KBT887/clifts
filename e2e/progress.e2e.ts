import { expect, test, type Page } from '@playwright/test'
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

const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name })

test('Progress shows the e1RM trend, a PR and the streak after a workout; Log lists it and edits and deletes sets', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)
  await tab(page, 'Progress').click()
  await expect(page.getByText('Finish a workout and your progress shows up here.')).toBeVisible()
  await tab(page, 'Log').click()
  await expect(page.getByText('Finished workouts are listed here.')).toBeVisible()

  // A short workout: warm-ups first, then at least one working set.
  await tab(page, 'Workout').click()
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  for (let i = 0; i < 6; i++) await live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ }).click()
  await live.getByRole('button', { name: /Finish early/ }).click()
  await expect(live).toBeHidden()

  // Progress: chart, a record and the weekly streak card (7 circular day nodes + pill progress bar).
  await tab(page, 'Progress').click()
  await expect(page.getByRole('img', { name: /: \d+ sessions?, latest/ })).toBeVisible()
  await expect(page.getByText('Best e1RM')).toBeVisible()
  const streakCard = page.getByTestId('progress-streak')
  await expect(streakCard).toBeVisible()
  await expect(streakCard.getByRole('heading', { name: 'Workout streak' })).toBeVisible()
  await expect(streakCard.getByTestId('progress-streak-count')).toHaveText('1 week')
  await expect(streakCard.getByRole('list', { name: 'Workouts this week' }).locator('li')).toHaveCount(7)
  await expect(streakCard.locator('[data-done="true"]')).toHaveCount(1)
  await expect(streakCard.getByRole('progressbar', { name: 'Weekly workout target' })).toHaveAttribute('aria-valuenow', '1')
  await expect(streakCard.getByText(/This week: 1 of \d+/)).toBeVisible()

  // Log: the session is listed; edit a set, then delete a set, then the whole workout.
  await tab(page, 'Log').click()
  await page.getByRole('button', { name: /Upper A/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Upper A' })
  const editButtons = sheet.getByRole('button', { name: /^Edit (set \d+|warm-up)$/ })
  const before = await editButtons.count()
  expect(before).toBeGreaterThanOrEqual(6)

  const first = sheet.locator('li').first()
  const text = await first.innerText()
  // The first edit button belongs to the first <li>.
  await editButtons.first().click()
  await sheet.getByRole('button', { name: 'Increase reps' }).click()
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(first).not.toHaveText(text)

  await editButtons.first().click()
  await sheet.getByRole('button', { name: 'Delete', exact: true }).click()
  await sheet.getByRole('button', { name: 'Delete set' }).click()
  await expect(editButtons).toHaveCount(before - 1)

  await sheet.getByRole('button', { name: 'Delete workout' }).click()
  await sheet.getByRole('alertdialog', { name: 'Delete workout' }).getByRole('button', { name: 'Delete workout' }).click()
  await expect(sheet).toBeHidden()
  await expect(page.getByText('Finished workouts are listed here.')).toBeVisible()

  expect(errors).toEqual([])
})
