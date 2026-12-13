import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

async function setName(page: Page, name: string) {
  await openApp(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings.getByText('Only used for encouragement. It stays on this phone.')).toBeVisible()
  const field = settings.getByLabel('Your first name')
  await field.fill(name)
  await field.press('Enter') // saves on Enter or blur
  await settings.getByRole('button', { name: 'Close' }).click()
  await expect(settings).toBeHidden()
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

async function logAllSets(live: ReturnType<Page['getByRole']>) {
  test.slow() // 15 logged sets: once ran past the 30 s default under a full parallel run
  const done = live.getByRole('heading', { name: 'All sets logged' })
  for (let i = 0; i < 40 && !(await done.isVisible()); i++) {
    // force: never wait for a held (disabled) button, which turns into "Finish workout" after the last set.
    await live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ }).click({ timeout: 3000, force: true }).catch(() => {})
  }
  await expect(done).toBeVisible()
}

test('with a name saved, the rest dock shows one quiet line and no extra controls', async ({ page }) => {
  await setName(page, 'Sam')
  const live = await startWorkout(page)
  await live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ }).click()
  const rest = live.getByRole('region', { name: 'Rest timer' })
  await expect(rest).toBeVisible()
  const line = rest.getByTestId('rest-encouragement')
  await expect(line).toHaveText(/\w{3}/)
  // The encouragement line is not a prompt: no reply/dismiss button, and the timer row keeps its three controls.
  await expect(line.getByRole('button')).toHaveCount(0)
  await expect(rest.getByRole('button', { name: /^(15 seconds less rest|15 seconds more rest|Skip)$/ })).toHaveCount(3)
})

test('finish screen shows an encouragement line; no name yet means an optional name field, and saving it names the line', async ({ page }) => {
  await openApp(page)
  const live = await startWorkout(page)
  await logAllSets(live)
  await expect(live.getByTestId('finish-encouragement')).toHaveText(/First workout done\. That is the hard part\./)

  const field = live.getByLabel('What should we call you? (optional)')
  await expect(field).toBeVisible()
  // Finish is never blocked by the field.
  await expect(live.getByRole('button', { name: 'Finish workout' })).toBeEnabled()
  await field.fill('Sam')
  await live.getByRole('button', { name: 'Save' }).click()
  await expect(field).toBeHidden()
  await expect(live.getByTestId('finish-encouragement')).toContainText('Sam')

  await live.getByRole('button', { name: 'Finish workout' }).click()
  await expect(live).toBeHidden()
})

test('with a name already saved, the finish screen does not ask again', async ({ page }) => {
  await setName(page, 'Sam')
  const live = await startWorkout(page)
  await logAllSets(live)
  await expect(live.getByTestId('finish-encouragement')).toContainText('Sam')
  await expect(live.getByLabel('What should we call you? (optional)')).toHaveCount(0)
})
