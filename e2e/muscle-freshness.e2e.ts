import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

async function openMuscles(page: Page) {
  await page.getByRole('button', { name: 'Body' }).or(page.getByRole('tab', { name: 'Body' })).first().click()
  await expect(page.getByRole('heading', { name: 'Freshness' })).toBeVisible()
}

test('with no sets logged the block says everything is fresh', async ({ page }) => {
  await openApp(page)
  await openMuscles(page)
  await expect(page.getByText('An estimate from the sets you logged in the last 3 days.')).toBeVisible()
  await expect(page.getByText('Everything is fresh. No sets logged in the last 3 days.')).toBeVisible()
  await expect(page.getByText('Just worked')).toHaveCount(0)
})

test('after a finished workout with a chest lift, Just worked lists Chest', async ({ page }) => {
  test.slow()
  await openApp(page)
  await page.getByRole('button', { name: 'Start workout' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  if (await gate.isVisible().catch(() => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(gate).toBeHidden()
  }
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live.getByRole('heading', { name: 'Barbell bench press' })).toBeVisible()
  const finish = live.getByRole('heading', { name: 'All sets logged' })
  for (let i = 0; i < 40 && !(await finish.isVisible()); i++) {
    await live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ }).click({ timeout: 3000, force: true }).catch(() => {})
  }
  await expect(finish).toBeVisible()
  await live.getByRole('button', { name: 'Finish workout' }).click()
  await expect(live).toBeHidden()

  await openMuscles(page)
  const justWorked = page.getByText('Just worked')
  await expect(justWorked).toBeVisible()
  await expect(page.locator('dt', { hasText: 'Just worked' }).locator('xpath=following-sibling::dd[1]')).toContainText('Chest')
  await expect(page.getByText('Everything is fresh.')).toHaveCount(0)
})
