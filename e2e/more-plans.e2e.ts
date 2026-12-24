import { expect, test } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

test('browsing ready-made plans filters by days, previews days, applies via clickwrap, and updates Planner and Today', async ({ page }) => {
  await openApp(page)

  // Open Week Plan from Today (empty state before a plan is saved).
  await page.getByRole('button', { name: 'Swap' }).click()
  const planner = page.getByRole('dialog', { name: 'Week plan' })
  await expect(planner).toBeVisible()

  // Open the lazy catalog sheet.
  await planner.getByRole('button', { name: 'Browse ready-made plans' }).click()
  const catalog = page.getByRole('dialog', { name: 'Ready-made plans' })
  await expect(catalog).toBeVisible()
  await expect(catalog.getByRole('list', { name: 'Ready-made plans' }).getByRole('listitem')).toHaveCount(8)

  // Filter by "4 days".
  const fourDaysBtn = catalog.getByRole('button', { name: '4 days', exact: true })
  await fourDaysBtn.click()
  await expect(fourDaysBtn).toHaveAttribute('aria-pressed', 'true')
  await expect(catalog.getByRole('list', { name: 'Ready-made plans' }).getByRole('listitem')).toHaveCount(2)
  await expect(catalog.getByRole('button', { name: /Upper \/ Lower, 4 days/ })).toBeVisible()

  // Open "Push / Pull, 4 days" preview.
  await catalog.getByRole('button', { name: /Push \/ Pull, 4 days/ }).click()
  await expect(catalog.getByRole('heading', { name: 'Push / Pull, 4 days' })).toBeVisible()
  for (const day of ['Push A', 'Pull A', 'Push B', 'Pull B']) {
    await expect(catalog.getByRole('heading', { name: day })).toBeVisible()
  }
  await expect(catalog.getByText('Barbell back squat')).toBeVisible()
  await expect(catalog.getByText('Barbell deadlift')).toBeVisible()
  await expect(catalog).not.toContainText('\\u')

  // First-time save goes through the clickwrap.
  await catalog.getByRole('button', { name: 'Use this plan' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await expect(gate).toBeVisible()
  await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
  await gate.getByRole('button', { name: 'Accept and continue' }).click()
  await expect(gate).toBeHidden()
  await expect(catalog).toBeHidden()

  // Planner live-updates immediately to the new 4-day Push / Pull schedule.
  await expect(planner).toBeVisible()
  await expect(planner.getByRole('button', { name: /^Monday.*Push A$/ })).toBeVisible()
  await expect(planner.getByRole('button', { name: /^Tuesday.*Pull A$/ })).toBeVisible()
  await expect(planner.getByRole('button', { name: /^Thursday.*Push B$/ })).toBeVisible()
  await expect(planner.getByRole('button', { name: /^Friday.*Pull B$/ })).toBeVisible()
  await expect(planner.getByRole('button', { name: 'Browse ready-made plans' })).toBeVisible()

  // Close Week Plan and verify Today updated off the sample day to the new plan.
  await planner.getByRole('button', { name: 'Close' }).click()
  await expect(planner).toBeHidden()
  await expect(page.getByRole('button', { name: 'Open week plan' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Build my plan' })).toBeHidden()
  await expect(page.getByText('Sample day. Build your own plan in under a minute.')).toBeHidden()

  const heading = (await page.locator('#session-title').textContent())?.trim() ?? ''
  if (heading === 'Rest day') {
    const nextCard = page.locator('.v32-next')
    await expect(nextCard).toContainText(/Next up \/ /)
    await expect(nextCard.locator('.v32-next-title')).toHaveText(/^(Push|Pull) [AB]$/)
  } else {
    expect(['Push A', 'Pull A', 'Push B', 'Pull B']).toContain(heading)
  }
})

test('adapts previewed lifts to a dumbbell-only gym and warns before replacing an existing schedule', async ({ page }) => {
  await openApp(page)

  // Switch active gym to Hotel / Travel (dumbbells and adjustable bench only).
  await page.getByRole('button', { name: /Commercial Gym/ }).click()
  const gyms = page.getByRole('dialog', { name: 'Gyms' })
  await gyms.getByRole('button', { name: /^Hotel \/ Travel/ }).click()
  await expect(gyms).toBeHidden()

  // First apply Dumbbells Only, 3 days so the user already has a schedule.
  await page.getByRole('button', { name: 'Swap' }).click()
  const planner = page.getByRole('dialog', { name: 'Week plan' })
  await planner.getByRole('button', { name: 'Browse ready-made plans' }).click()
  const catalog = page.getByRole('dialog', { name: 'Ready-made plans' })
  await catalog.getByRole('button', { name: /Dumbbells Only, 3 days/ }).click()
  await expect(catalog.getByText(/adapted for Hotel \/ Travel/)).toHaveCount(0)
  await catalog.getByRole('button', { name: 'Use this plan' }).click()

  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
  await gate.getByRole('button', { name: 'Accept and continue' }).click()
  await expect(catalog).toBeHidden()
  await expect(planner.getByRole('button', { name: /^Monday.*Dumbbell A$/ })).toBeVisible()

  // Reopen catalog below routines list and preview Push / Pull, 4 days on Hotel / Travel.
  await planner.getByRole('button', { name: 'Browse ready-made plans' }).click()
  await expect(catalog).toBeVisible()
  await catalog.getByRole('button', { name: '4 days', exact: true }).click()
  await catalog.getByRole('button', { name: /Push \/ Pull, 4 days/ }).click()

  // Replacement notice and gym-adaptation details are both shown cleanly.
  await expect(catalog.getByText('Replaces your current weekly schedule. Past logged workouts stay.')).toBeVisible()
  const swapSummary = catalog.getByText(/\d+ lifts? adapted for Hotel \/ Travel/)
  await expect(swapSummary).toBeVisible()
  await swapSummary.click()
  await expect(catalog.getByText(/Barbell bench press, swapped for Dumbbell bench press/)).toBeVisible()
  await expect(catalog.getByText('Dumbbell bench press').first()).toBeVisible()

  // Applying asks for confirmation before replacing the existing schedule (without re-prompting clickwrap).
  await catalog.getByRole('button', { name: 'Use this plan' }).click()
  await expect(catalog.getByText('Replace your 3 routines? Past workouts stay.')).toBeVisible()
  await catalog.getByRole('button', { name: 'Replace and use plan' }).click()
  await expect(catalog).toBeHidden()
  await expect(planner.getByRole('button', { name: /^Monday.*Push A$/ })).toBeVisible()
})
