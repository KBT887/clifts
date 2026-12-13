import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name })

test('Progress asks for a body weight, then shows the lift next to it with the next mark', async ({ page }) => {
  await openApp(page)

  // One short workout so Progress has a lift with working sets (the default plan's first lift is a dumbbell press, so "each hand" shows).
  await tab(page, 'Workout').click()
  await page.getByRole('button', { name: 'Start workout' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  if (await gate.isVisible().catch(() => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(gate).toBeHidden()
  }
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  for (let i = 0; i < 6; i++) await live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ }).click()
  await live.getByRole('button', { name: /Finish early/ }).click()
  await expect(live).toBeHidden()

  // No body weight yet: one plain line, no ratio.
  await tab(page, 'Progress').click()
  const ratio = page.getByTestId('strength-ratio')
  await expect(ratio).toHaveText('Log your body weight on the Body tab to see this lift next to it.')

  // Log a body weight on the Body tab (the clickwrap is already accepted).
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByRole('tab', { name: 'Measurements' }).click()
  await page.getByRole('button', { name: 'Log body weight' }).click()
  const sheet = page.getByRole('dialog', { name: 'Body weight' })
  await sheet.getByLabel('Body weight (lb)').fill('176.4')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(sheet).toBeHidden()

  await tab(page, 'Progress').click()
  await expect(ratio.getByText(/^\d+(\.\d+)?x body weight$/)).toBeVisible()
  await expect(ratio.getByText(/^Next mark: \d+(\.\d+)?x, which is \d+ lb( each hand)?\.$/)).toBeVisible()
  await expect(ratio.getByText('176.4 lb body weight', { exact: false })).toBeVisible()
})
