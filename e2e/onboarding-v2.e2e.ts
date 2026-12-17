import { expect, test, type Locator, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name })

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

async function bodyWeightCount(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('CLiftsDB')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const tx = open.result.transaction(['bodyLog'])
          const req = tx.objectStore('bodyLog').getAll()
          tx.oncomplete = () => {
            const rows = (req.result as { kind: string }[]).filter((r) => r.kind === 'weight')
            resolve(rows.length)
          }
        }
      }),
  )
}

test('7-step flow with Showcase B muscle map, mixed lb + cm stats, Plan Preview cleanup, StrengthRatio, and Body Height editing', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)
  await page.getByRole('button', { name: 'Build my plan' }).click()
  const dialog = page.getByRole('dialog', { name: 'Build my plan' })
  await expect(dialog).toBeVisible()

  // Part 1 · 1 of 4: Days with split & rhythm descriptions.
  await expect(dialog.getByText('Your plan / 1 of 4')).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'How many days a week can you lift?' })).toBeVisible()
  await expect(dialog.getByText('Upper / Lower · balanced strength and recovery')).toBeVisible()
  await assertNoOverflow(page, dialog)
  await dialog.getByRole('button', { name: /4 days/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()

  // Part 1 · 2 of 4: Experience tenure tiers.
  await expect(dialog.getByText('Your plan / 2 of 4')).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'How long have you been lifting consistently?' })).toBeVisible()
  await dialog.getByRole('button', { name: /^Starting out, or returning/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()

  // Part 1 · 3 of 4: Main Goal (Build muscle / Get stronger / Lose weight) + inline optional focus strip.
  await expect(dialog.getByText('Your plan / 3 of 4')).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'What is your main goal?' })).toBeVisible()
  // Get stronger hides the muscle-focus strip; Lose weight shows focus strip + honest lifting-only note.
  await dialog.getByRole('button', { name: /^Get stronger/ }).click()
  await expect(dialog.getByTestId('onboarding-muscle-focus')).toHaveCount(0)
  await dialog.getByRole('button', { name: /^Lose weight & keep muscle/ }).click()
  await expect(dialog.getByTestId('onboarding-muscle-focus')).toBeVisible()
  await expect(dialog.getByTestId('onboarding-lean-note')).toBeVisible()
  // Switch to Build muscle & physique (Balanced default) for the 4-day Upper / Lower run.
  await dialog.getByRole('button', { name: /^Build muscle & physique/ }).click()
  await expect(dialog.getByTestId('onboarding-lean-note')).toHaveCount(0)
  await expect(dialog.getByTestId('onboarding-muscle-focus').getByRole('button', { name: 'Balanced' })).toHaveAttribute('aria-pressed', 'true')
  await assertNoOverflow(page, dialog)
  await dialog.getByRole('button', { name: 'Next' }).click()

  // Part 1 · 4 of 4: Gym -> Next · Personalize.
  await expect(dialog.getByText('Your plan / 4 of 4')).toBeVisible()
  await expect(dialog.getByText('Fine-tune your exact equipment anytime under the gym name on Today.')).toBeVisible()
  await dialog.getByRole('button', { name: /^Commercial Gym/ }).click()
  await dialog.getByRole('button', { name: 'Next · Personalize' }).click()

  // Part 2 · 1 of 3: Showcase B 3-column Muscle Map (Male | Prefer not to say | Female).
  await expect(dialog.getByText('Personalize / 1 of 3')).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'Which body should the muscle map show?' })).toBeVisible()
  const figureButtons = dialog.getByRole('group', { name: 'Which body should the muscle map show?' }).getByRole('button')
  await expect(figureButtons).toHaveCount(3)
  await expect(figureButtons.nth(0)).toHaveAttribute('data-figure-option', 'male')
  await expect(figureButtons.nth(1)).toHaveAttribute('data-figure-option', 'mixed')
  await expect(figureButtons.nth(1)).toContainText('Prefer not to say')
  await expect(figureButtons.nth(1)).toContainText('Shows both')
  await expect(figureButtons.nth(2)).toHaveAttribute('data-figure-option', 'female')
  await assertNoOverflow(page, dialog)
  await figureButtons.nth(1).click()
  await dialog.getByRole('button', { name: 'Next' }).click()

  // Part 2 · 2 of 3: Mixed independent units (lb + cm).
  await expect(dialog.getByText('Personalize / 2 of 3')).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'Your weight and height' })).toBeVisible()
  const weightUnitGroup = dialog.getByRole('group', { name: 'Body weight unit' })
  const heightUnitGroup = dialog.getByRole('group', { name: 'Height unit' })
  await expect(weightUnitGroup.getByRole('button', { name: 'lb', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await heightUnitGroup.getByRole('button', { name: 'cm', exact: true }).click()
  await expect(heightUnitGroup.getByRole('button', { name: 'cm', exact: true })).toHaveAttribute('aria-pressed', 'true')
  // Weight unit stays lb independently!
  await expect(weightUnitGroup.getByRole('button', { name: 'lb', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await dialog.getByLabel('Body weight (lb)').fill('182')
  await dialog.getByLabel('Height (cm)').fill('180')
  await assertNoOverflow(page, dialog)
  await dialog.getByRole('button', { name: 'Next' }).click()

  // Part 2 · 3 of 3: Name & Choose your coach -> Direction 2 Editorial Briefing Spotlight welcome.
  await expect(dialog.getByText('Personalize / 3 of 3')).toBeVisible()
  await dialog.getByPlaceholder('First name').fill('Kelvin')
  await dialog.getByRole('group', { name: 'Choose your coach' }).getByRole('button', { name: 'Tess', exact: true }).click()
  await dialog.getByRole('button', { name: 'Continue' }).click()

  // Full-screen Coach Welcome greets Kelvin by name with Tess, personalized recap chips, and live coach switcher.
  const welcome = dialog.getByTestId('coach-welcome-screen')
  await expect(welcome).toBeVisible()
  await expect(welcome.getByTestId('coach-welcome-heading')).toContainText("Hi Kelvin,")
  await expect(welcome.getByTestId('coach-welcome-heading')).toContainText("welcome to C' Lifts.")
  await expect(welcome.getByTestId('coach-welcome-line')).toContainText("I'm Tess.")
  await expect(welcome.getByTestId('coach-welcome-line')).toContainText("I'll be your coach throughout your journey.")
  await expect(welcome.getByRole('list', { name: 'Your personalized setup' })).toContainText('4 days / week')
  await expect(welcome.getByRole('list', { name: 'Your personalized setup' })).toContainText('Build muscle')
  await expect(welcome.getByRole('list', { name: 'Your personalized setup' })).toContainText('Commercial Gym')
  await assertNoOverflow(page, dialog)
  // Live 1-tap switch on Coach Welcome updates to Theo and back to Tess.
  await welcome.getByRole('group', { name: 'Coach on deck' }).getByRole('button', { name: 'Theo', exact: true }).click()
  await expect(welcome.getByTestId('coach-welcome-line')).toContainText("I'm Theo.")
  await welcome.getByRole('group', { name: 'Coach on deck' }).getByRole('button', { name: 'Tess', exact: true }).click()
  await expect(welcome.getByTestId('coach-welcome-line')).toContainText("I'm Tess.")
  await dialog.getByRole('button', { name: 'See my plan' }).click()

  // Plan Preview drops duplicate "New or coming back" chip while keeping the 3 schedule chips.
  await expect(dialog.getByText("Kelvin, here's your plan.")).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'New or coming back' })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Short sessions (40 min or less)' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Back-to-back or shifting days' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Busy stretch' })).toBeVisible()

  // Before legal clickwrap acceptance, zero bodyLog rows have been written.
  expect(await bodyWeightCount(page)).toBe(0)

  // Save behind clickwrap.
  await dialog.getByRole('button', { name: 'Save this plan' }).click()
  await acceptClickwrapIfOpen(page)
  await expect(dialog).toBeHidden()
  expect(await bodyWeightCount(page)).toBe(1)
  await expect(page.getByTestId('today-coach')).toHaveAttribute('data-coach-asset', /^f-(kit[1-6]|rest)$/)

  // Body > Measurements reflects 182 lb and 180 cm, and lets the user edit & clear Height.
  await tab(page, 'Body').click()
  await page.getByRole('tab', { name: 'Measurements' }).click()
  await expect(page.getByTestId('body-weight-latest')).toHaveText('182 lb')
  await expect(page.getByTestId('body-height-value')).toHaveText('180 cm')

  // Edit Height to ft/in inside Body > Measurements.
  await page.getByTestId('body-height-row').click()
  const heightSheet = page.getByRole('dialog', { name: 'Height' })
  await expect(heightSheet).toBeVisible()
  await heightSheet.getByRole('group', { name: 'Height unit' }).getByRole('button', { name: 'ft / in' }).click()
  await expect(heightSheet.getByLabel('Feet (ft)')).toHaveValue('5')
  await expect(heightSheet.getByLabel('Inches (in)')).toHaveValue('11')
  await heightSheet.getByLabel('Feet (ft)').fill('6')
  await heightSheet.getByLabel('Inches (in)').fill('0')
  await heightSheet.getByRole('button', { name: 'Save' }).click()
  await expect(heightSheet).toBeHidden()
  await expect(page.getByTestId('body-height-value')).toHaveText('6 ft 0 in')

  // Log a quick workout so Progress StrengthRatio immediately uses the onboarding body weight (182 lb).
  await tab(page, 'Workout').click()
  await page.getByRole('button', { name: 'Start workout' }).click()
  const live = page.getByRole('dialog').first()
  await expect(live).toBeVisible()
  for (let i = 0; i < 6; i++) await live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ }).click()
  await live.getByRole('button', { name: /Finish early/ }).click()
  await expect(live).toBeHidden()

  await tab(page, 'Progress').click()
  const ratio = page.getByTestId('strength-ratio')
  await expect(ratio.getByText(/^\d+(\.\d+)?x body weight$/)).toBeVisible()
  await expect(ratio.getByText('182 lb body weight', { exact: false })).toBeVisible()

  // Returning-user Rebuild plan prefills weight & height and does NOT duplicate the bodyLog row when untouched.
  await tab(page, 'Workout').click()
  await page.getByRole('button', { name: 'Open week plan' }).click()
  const planner = page.getByRole('dialog', { name: 'Week plan' })
  await planner.getByRole('button', { name: 'Build a plan with the matcher' }).click()
  await expect(dialog.getByText('Your plan / 1 of 4')).toBeVisible()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: 'Next · Personalize' }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await expect(dialog.getByLabel('Body weight (lb)')).toHaveValue('182')
  await expect(dialog.getByLabel('Height feet')).toHaveValue('6')
  await expect(dialog.getByLabel('Height inches')).toHaveValue('0')
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: 'Continue' }).click()
  await expect(dialog.getByTestId('coach-welcome-screen')).toBeVisible()
  await dialog.getByRole('button', { name: 'See my plan' }).click()
  await dialog.getByRole('button', { name: 'Save this plan' }).click()
  await expect(dialog).toBeHidden()
  expect(await bodyWeightCount(page)).toBe(1)
  await expect(page.getByTestId('today-coach')).toHaveAttribute('data-coach-asset', /^f-(kit[1-6]|rest)$/)

  expect(errors).toEqual([])
})

test('Mixed kg + ft/in independent units save cleanly, the optional Personalize steps skip, and the name step cannot', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)
  await page.getByRole('button', { name: 'Build my plan' }).click()
  const dialog = page.getByRole('dialog', { name: 'Build my plan' })

  // Part 1
  await dialog.getByRole('button', { name: /3 days/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: /^Lifting consistently/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await expect(dialog.getByRole('heading', { name: 'How do you train right now?' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Build fresh for me' }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: /^Lose weight & keep muscle/ }).click()
  await dialog.getByTestId('onboarding-muscle-focus').getByRole('button', { name: 'Lower & glutes' }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: /^Commercial Gym/ }).click()
  await dialog.getByRole('button', { name: 'Next · Personalize' }).click()

  // Skip Step 5 (figure) -> lands on Step 6 (stats).
  await expect(dialog.getByText('Personalize / 1 of 3')).toBeVisible()
  await dialog.getByRole('button', { name: 'Skip', exact: true }).click()
  await expect(dialog.getByText('Personalize / 2 of 3')).toBeVisible()

  // Toggle weight to kg while keeping height at ft / in.
  await dialog.getByRole('group', { name: 'Body weight unit' }).getByRole('button', { name: 'kg', exact: true }).click()
  await expect(dialog.getByRole('group', { name: 'Height unit' }).getByRole('button', { name: 'ft / in', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await dialog.getByLabel('Body weight (kg)').fill('82.5')
  await dialog.getByLabel('Height feet').fill('5')
  await dialog.getByLabel('Height inches').fill('11')
  await dialog.getByRole('button', { name: 'Next' }).click()

  // Step 7 (name) is required: no Skip, and Continue stays off while the name is blank or only spaces.
  await expect(dialog.getByText('Personalize / 3 of 3')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Skip', exact: true })).toHaveCount(0)
  const nameContinue = dialog.getByRole('button', { name: 'Continue' })
  await expect(nameContinue).toBeDisabled()
  const nameField = dialog.getByPlaceholder('First name')
  await nameField.fill('   ')
  await expect(nameContinue).toBeDisabled()
  await nameField.press('Enter')
  await expect(dialog.getByText('Personalize / 3 of 3')).toBeVisible()
  await nameField.fill('Sam')
  await nameContinue.click()
  await dialog.getByRole('button', { name: 'See my plan' }).click()
  await expect(dialog.getByText('3-Day Full Body')).toBeVisible()

  await dialog.getByRole('button', { name: 'Save this plan' }).click()
  await acceptClickwrapIfOpen(page)
  await expect(dialog).toBeHidden()

  // Verify kg + ft/in persisted independently in Body > Measurements.
  await tab(page, 'Body').click()
  await page.getByRole('tab', { name: 'Measurements' }).click()
  await expect(page.getByTestId('body-weight-latest')).toHaveText('82.5 kg')
  await expect(page.getByTestId('body-height-value')).toHaveText('5 ft 11 in')

  expect(errors).toEqual([])
})
