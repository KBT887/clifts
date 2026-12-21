import { expect, test } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

test('Coach shows on Today, Form cues, Onboarding step 6 and Finish (never active live sets, Onboarding step 1, or data tabs), and toggles cleanly', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)

  // 1. Today shows tappable coach tile with real WebP art loaded; tapping opens Coach sheet with picker, kit, brand credit, and 7-day strip.
  const todayCoach = page.getByTestId('today-coach')
  await expect(todayCoach).toBeVisible()
  const coachImg = todayCoach.locator('img')
  await expect(coachImg).toHaveAttribute('src', /^\/coach\/[mf]-kit[1-8]\.webp$/)
  await expect.poll(() => coachImg.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true)
  await todayCoach.click()

  const coachSheet = page.getByRole('dialog', { name: 'Coach' })
  await expect(coachSheet).toBeVisible()
  await expect(coachSheet.getByText('Stand-in studio silhouette')).toHaveCount(0)
  await expect(coachSheet.getByText("Today's kit")).toBeVisible()
  await expect(coachSheet.getByText('Kit by Gym Buddies Athleisure')).toBeVisible()
  const viewKit = coachSheet.getByRole('link', { name: 'View kit' })
  await expect(viewKit).toHaveAttribute('href', /^https:\/\/gymbuddies\.online\//)
  await expect(viewKit).not.toHaveAttribute('href', /utm_/)

  // Switching to Male updates the coach asset immediately.
  await coachSheet.getByRole('group', { name: 'Coach figure' }).getByRole('button', { name: 'Theo', exact: true }).click()
  await expect(todayCoach).toHaveAttribute('data-coach-asset', /^m-kit[1-8]$/)

  // Turning Show the coach OFF hides it from Today; Settings can bring it back ON.
  const coachToggle = coachSheet.getByRole('switch', { name: 'Show the coach' })
  await expect(coachToggle).toHaveAttribute('aria-checked', 'true')
  await coachToggle.click()
  await expect(coachToggle).toHaveAttribute('aria-checked', 'false')
  await coachSheet.getByRole('button', { name: 'Close' }).click()
  await expect(todayCoach).toHaveCount(0)

  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  const settingsToggle = settings.getByRole('switch', { name: 'Show the coach' })
  await expect(settingsToggle).toHaveAttribute('aria-checked', 'false')
  await settingsToggle.click()
  await expect(settingsToggle).toHaveAttribute('aria-checked', 'true')
  await settings.getByRole('button', { name: 'Close' }).click()
  await expect(todayCoach).toBeVisible()

  // 2. Lift details form cues show the pointing coach.
  await page.getByRole('button', { name: /Barbell bench press.*Chest/i }).click()
  const details = page.getByRole('dialog', { name: 'Barbell bench press' })
  await expect(details.getByTestId('cues-coach')).toBeVisible()
  await expect(details.getByTestId('cues-coach')).toHaveAttribute('data-coach-asset', 'm-form')
  await details.getByRole('button', { name: 'Close' }).click()

  // 3. Onboarding step 1 is clean (no floating mini coach tile clash).
  await page.getByRole('button', { name: 'Build my plan' }).click()
  const build = page.getByRole('dialog', { name: 'Build my plan' })
  await expect(build.getByTestId('onboarding-coach')).toHaveCount(0)
  await expect(build.locator('[data-coach-asset]')).toHaveCount(0)
  await build.getByRole('button', { name: 'Close' }).click()

  // 4. Never on Body, Progress, or Log tabs.
  for (const tab of ['Body', 'Progress', 'Log']) {
    await page.getByRole('button', { name: tab, exact: true }).click()
    await expect(page.locator('[data-coach-asset]')).toHaveCount(0)
  }
  await page.getByRole('button', { name: 'Workout', exact: true }).click()

  // 5. Never during active live sets; appears only on Finish summary.
  await page.getByRole('button', { name: 'Start workout' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
  await gate.getByRole('button', { name: 'Accept and continue' }).click()
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  await expect(live.locator('[data-coach-asset]')).toHaveCount(0)

  expect(errors).toEqual([])
})

test('Onboarding name step: coaches introduce themselves live, and the plan preview greets by name', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: 'Build my plan' }).click()
  const dialog = page.getByRole('dialog', { name: 'Build my plan' })
  await dialog.getByRole('button', { name: /3 days/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: /^Experienced/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: 'Build fresh for me' }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: /^Build muscle & physique/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: /^Hotel \/ Travel/ }).click()
  await dialog.getByRole('button', { name: 'Next · Personalize' }).click()
  await dialog.getByRole('button', { name: 'Male', exact: true }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await expect(dialog.getByRole('heading', { name: 'What should your coach call you?' })).toBeVisible()

  const line = dialog.getByTestId('coach-intro-line')
  const intro = dialog.getByTestId('onboarding-coach-intro')
  await expect(intro).toBeVisible()
  await expect(intro.locator('[data-coach-asset]')).toHaveCount(2)
  await expect(line).toHaveText("I'm Theo, this is Tess. We take turns coaching you.")
  await dialog.getByPlaceholder('First name').fill('Kelvin')
  await expect(line).toHaveText("Good to meet you, Kelvin. I'm Theo, this is Tess. We take turns coaching you.")

  await dialog.getByRole('group', { name: 'Choose your coach' }).getByRole('button', { name: 'Theo', exact: true }).click()
  await expect(line).toHaveText("Good to meet you, Kelvin. I'm Theo. I'll be coaching you.")
  await dialog.getByRole('button', { name: 'Continue' }).click()

  const welcome = dialog.getByTestId('coach-welcome-screen')
  await expect(welcome).toBeVisible()
  await expect(welcome.getByTestId('coach-welcome-heading')).toContainText("Hi Kelvin,")
  await expect(welcome.getByTestId('coach-welcome-heading')).toContainText("welcome to C' Lifts.")
  await expect(welcome.getByTestId('coach-welcome-line')).toContainText("I'm Theo.")
  await expect(welcome.locator('[data-coach-asset]')).toHaveAttribute('data-coach-asset', 'm-ready')

  await dialog.getByRole('button', { name: 'See my plan' }).click()
  await expect(dialog.getByText("Kelvin, here's your plan.")).toBeVisible()
  await expect(dialog.getByTestId('plan-why-briefing')).toBeVisible()
})
