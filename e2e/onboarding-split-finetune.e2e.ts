import { expect, test, type Locator, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

async function assertNoOverflow(page: Page, container?: Locator) {
  const docOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
  expect(docOverflow).toBe(false)
  if (container) {
    const boxOverflow = await container.evaluate((el) => el.scrollWidth > el.clientWidth + 1)
    expect(boxOverflow).toBe(false)
  }
}

async function acceptClickwrapIfOpen(page: Page) {
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  if (await gate.isVisible().catch(() => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(gate).toBeHidden()
  }
}

test('Experienced lifter keeps 5-day Body Part Split on custom weekdays and receives fine-tuned plan', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)
  await page.getByRole('button', { name: 'Build my plan' }).click()
  const dialog = page.getByRole('dialog', { name: 'Build my plan' })
  await expect(dialog).toBeVisible()

  // Step 1 -> 5 days
  await dialog.getByRole('button', { name: /5 days/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()

  // Step 2 -> Experienced (2+ years) unlocks currentSplit step
  await dialog.getByRole('button', { name: /^Experienced/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()

  // Step 3 (Your plan / 3 of 5) -> How do you train right now?
  await expect(dialog.getByText('Your plan / 3 of 5')).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'How do you train right now?' })).toBeVisible()
  await dialog.locator('[data-split-option="body_part"]').click()
  await expect(dialog.locator('[data-testid="day-focus-0"]')).toHaveValue('chest')
  await assertNoOverflow(page, dialog)
  await dialog.getByRole('button', { name: 'Next' }).click()

  // Goal + Gym
  await expect(dialog.getByText('Your plan / 4 of 5')).toBeVisible()
  await dialog.getByRole('button', { name: /^Build muscle & physique/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await expect(dialog.getByText('Your plan / 5 of 5')).toBeVisible()
  await dialog.getByRole('button', { name: /^Commercial Gym/ }).click()
  await dialog.getByRole('button', { name: 'Next · Personalize' }).click()

  // Skip the optional Personalize steps, give a name -> Coach Welcome -> Plan Preview
  await dialog.getByRole('button', { name: 'Skip', exact: true }).click()
  await dialog.getByRole('button', { name: 'Skip', exact: true }).click()
  // The name step has no Skip: a first name is required.
  await dialog.getByPlaceholder('First name').fill('Sam')
  await dialog.getByRole('button', { name: 'Continue' }).click()
  await dialog.getByRole('button', { name: 'See my plan' }).click()

  await expect(dialog.getByTestId('plan-why-briefing')).toContainText('Your routine, tuned')
  const bullets = dialog.getByTestId('plan-finetune-list')
  await expect(bullets).toBeVisible()
  const summaryText = await dialog.getByTestId('plan-why-briefing').innerText()
  expect(summaryText).not.toMatch(/[\u2014\u2013]/)
  await assertNoOverflow(page, dialog)

  await dialog.getByRole('button', { name: 'Save this plan' }).click()
  await acceptClickwrapIfOpen(page)
  await expect(dialog).toBeHidden()

  // Verify saved weekdays inside Week plan dialog
  await page.getByRole('button', { name: 'Open week plan' }).click()
  const planner = page.getByRole('dialog', { name: 'Week plan' })
  await expect(planner).toBeVisible()
  await expect(planner).toContainText('Chest')
  await expect(planner).toContainText('Shoulders')
  await expect(planner).toContainText('Arms')
  expect(errors).toEqual([])
})

test('Lifting consistently lifter sets custom back-to-back overlapping days, sees live spacing warning, and can toggle exact order on preview', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)
  await page.getByRole('button', { name: 'Build my plan' }).click()
  const dialog = page.getByRole('dialog', { name: 'Build my plan' })

  await dialog.getByRole('button', { name: /4 days/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: /^Lifting consistently/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()

  // Toggle Fri (4) off and Sat (5) on -> [Mon, Tue, Thu, Sat] = [0, 1, 3, 5]
  await dialog.getByTestId('split-day-4').click()
  await dialog.getByTestId('split-day-5').click()
  await expect(dialog.getByTestId('split-day-5')).toHaveAttribute('aria-pressed', 'true')

  // Pick custom split and assign Mon=Chest, Tue=Shoulders (overlap!), Thu=Back, Sat=Legs
  await dialog.locator('[data-split-option="custom"]').click()
  await dialog.getByTestId('day-focus-0').selectOption('chest')
  await dialog.getByTestId('day-focus-1').selectOption('shoulders')
  await dialog.getByTestId('day-focus-3').selectOption('back')
  await dialog.getByTestId('day-focus-5').selectOption('legs')

  await expect(dialog.getByTestId('split-overlap-notice')).toBeVisible()
  await assertNoOverflow(page, dialog)
  await dialog.getByRole('button', { name: 'Next' }).click()

  await dialog.getByRole('button', { name: /^Get stronger/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: /^Commercial Gym/ }).click()
  await dialog.getByRole('button', { name: 'Next · Personalize' }).click()

  await dialog.getByRole('button', { name: 'Skip', exact: true }).click()
  await dialog.getByRole('button', { name: 'Skip', exact: true }).click()
  // The name step has no Skip: a first name is required.
  await dialog.getByPlaceholder('First name').fill('Sam')
  await dialog.getByRole('button', { name: 'Continue' }).click()
  await dialog.getByRole('button', { name: 'See my plan' }).click()

  // Plan preview shows spaced order and offers 1-tap autonomy toggle "Keep my exact day order"
  const keepOrderChip = dialog.getByRole('button', { name: 'Keep my exact day order' })
  await expect(keepOrderChip).toBeVisible()
  await expect(keepOrderChip).toHaveAttribute('aria-pressed', 'false')

  // Toggle exact user order live -> Mon becomes Chest again
  await keepOrderChip.click()
  await expect(keepOrderChip).toHaveAttribute('aria-pressed', 'true')
  await expect(dialog.locator('section h4').filter({ hasText: /^Chest$/ })).toBeVisible()

  // Toggle back to spaced order -> save
  await keepOrderChip.click()
  await expect(keepOrderChip).toHaveAttribute('aria-pressed', 'false')
  await dialog.getByRole('button', { name: 'Save this plan' }).click()
  await acceptClickwrapIfOpen(page)
  await expect(dialog).toBeHidden()
  expect(errors).toEqual([])
})

test('Beginners skip the currentSplit step with zero extra taps', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openApp(page)
  await page.getByRole('button', { name: 'Build my plan' }).click()
  const dialog = page.getByRole('dialog', { name: 'Build my plan' })

  await dialog.getByRole('button', { name: /4 days/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: /^Starting out, or returning/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()

  await expect(dialog.getByText('Your plan / 3 of 4')).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'What is your main goal?' })).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'How do you train right now?' })).toHaveCount(0)
})
