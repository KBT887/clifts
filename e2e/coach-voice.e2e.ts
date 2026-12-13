import { expect, test } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

test('LiftDetailsSheet renders Editorial Briefing with 44 px bust, speaker, style pill, voice-rail, and 01/02/03 beats', async ({ page }) => {
  await openApp(page)

  await page.getByRole('button', { name: /Barbell bench press, Chest/i }).click()
  const details = page.getByRole('dialog', { name: 'Barbell bench press' })
  const card = details.getByTestId('lift-voice-card')
  await expect(card).toBeVisible()

  const avatar = card.getByTestId('cues-coach')
  await expect(avatar).toBeVisible()
  await expect(avatar).toHaveAttribute('data-coach-asset', /^[mf]-form$/)
  const box = await avatar.boundingBox()
  expect(box).not.toBeNull()
  expect(Math.round(box!.width)).toBe(44)
  expect(Math.round(box!.height)).toBe(44)

  await expect(card.getByText(/^(Theo|Tess)$/)).toBeVisible()
  await expect(card.getByText('Form cues')).toBeVisible()
  await expect(card.getByTestId('coach-style-pill')).toHaveText('Explain why')
  await expect(card.getByTestId('lift-voice-lead')).toContainText('Barbell bench press')

  await expect(card.getByText('01', { exact: true })).toBeVisible()
  await expect(card.getByText('Setup', { exact: true })).toBeVisible()
  await expect(card.getByText('02', { exact: true })).toBeVisible()
  await expect(card.getByText('Move', { exact: true })).toBeVisible()
  await expect(card.getByText('03', { exact: true })).toBeVisible()
  await expect(card.getByText('Watch for', { exact: true })).toBeVisible()
})

test('Coaching style in CoachSheet updates live preview, persists across reload, and updates LiftDetailsSheet', async ({ page }) => {
  await openApp(page)

  await page.getByTestId('today-coach').click()
  const coachSheet = page.getByRole('dialog', { name: 'Coach' })
  await expect(coachSheet).toBeVisible()

  // Pin to Theo so preview assertions are deterministic on any calendar day.
  await coachSheet.getByRole('group', { name: 'Coach figure' }).getByRole('button', { name: 'Theo', exact: true }).click()

  const styleGroup = coachSheet.getByRole('group', { name: 'Coaching style' })
  const preview = coachSheet.getByTestId('coach-style-preview')

  await expect(coachSheet.getByTestId('coach-disclosure')).toHaveText('Theo and Tess are invented coaches with scripted tips.')
  await expect(preview).toHaveText('Heavier than last time. Small jumps keep the bar moving up.')

  await styleGroup.getByRole('button', { name: 'Encouraging', exact: true }).click()
  await expect(preview).toHaveText('Heavier than last time. Earned.')

  await styleGroup.getByRole('button', { name: 'Straight', exact: true }).click()
  await expect(preview).toHaveText('Heavier than last time.')

  await coachSheet.getByRole('button', { name: 'Close' }).click()

  // Reload and confirm persistence in both CoachSheet and LiftDetailsSheet.
  await page.reload()
  await expect(page.getByTestId('today-coach')).toBeVisible()

  await page.getByRole('button', { name: /Barbell bench press, Chest/i }).click()
  const details = page.getByRole('dialog', { name: 'Barbell bench press' })
  await expect(details.getByTestId('coach-style-pill')).toHaveText('Straight')
  await expect(details.getByTestId('lift-voice-lead')).toHaveText('Barbell bench press: lock the setup, control every rep.')
  await details.getByRole('button', { name: 'Close' }).click()

  await page.getByTestId('today-coach').click()
  const reopened = page.getByRole('dialog', { name: 'Coach' })
  await expect(reopened.getByRole('group', { name: 'Coaching style' }).getByRole('button', { name: 'Straight', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(reopened.getByTestId('coach-style-preview')).toHaveText('Heavier than last time.')
})

test('Toggling Show the coach OFF removes portraits and voice-rail chrome while preserving plain factual cues', async ({ page }) => {
  await openApp(page)

  await page.getByTestId('today-coach').click()
  const coachSheet = page.getByRole('dialog', { name: 'Coach' })
  await coachSheet.getByRole('switch', { name: 'Show the coach' }).click()
  await coachSheet.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('button', { name: /Barbell bench press, Chest/i }).click()
  const details = page.getByRole('dialog', { name: 'Barbell bench press' })
  await expect(details.getByTestId('lift-voice-card')).toHaveCount(0)
  await expect(details.locator('[data-coach-asset]')).toHaveCount(0)

  const plain = details.getByTestId('lift-plain-cues')
  await expect(plain).toBeVisible()
  await expect(plain.getByRole('heading', { name: 'Setup' })).toBeVisible()
  await expect(plain.getByRole('heading', { name: 'Execution' })).toBeVisible()
  await expect(plain.getByRole('heading', { name: 'Common mistake' })).toBeVisible()
})

test('RestTimerDock displays 28 px inline coach portrait and attributed line ONLY during rest (zero on active Set 1)', async ({ page }) => {
  await openApp(page)

  await page.getByRole('button', { name: 'Start workout' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
  await gate.getByRole('button', { name: 'Accept and continue' }).click()

  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()

  // Active Set 1: zero coach elements on screen.
  await expect(live.locator('[data-coach-asset]')).toHaveCount(0)

  // Log Set 1 -> RestTimerDock opens with 28 px circular avatar and attributed line.
  await live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ }).click()
  const rest = live.getByRole('region', { name: 'Rest timer' })
  await expect(rest).toBeVisible()

  const avatar = rest.getByTestId('rest-coach-avatar')
  await expect(avatar).toBeVisible()
  await expect(avatar).toHaveAttribute('data-coach-asset', /^[mf]-(ready|pr)$/)
  const box = await avatar.boundingBox()
  expect(box).not.toBeNull()
  expect(Math.round(box!.width)).toBe(28)
  expect(Math.round(box!.height)).toBe(28)

  await expect(rest.getByTestId('rest-encouragement')).toHaveText(/^(Theo|Tess) · .+/)
  // Still not a prompt: coach line has no controls; timer keeps its 3 controls (-15s, +15s, Skip) plus optional stage toggle.
  await expect(rest.getByTestId('rest-encouragement').getByRole('button')).toHaveCount(0)
  await expect(rest.getByRole('button', { name: '15 seconds less rest' })).toBeVisible()
  await expect(rest.getByRole('button', { name: '15 seconds more rest' })).toBeVisible()
  await expect(rest.getByRole('button', { name: 'Skip' })).toBeVisible()

  // Skipping rest removes the inline coach portrait immediately.
  await rest.getByRole('button', { name: 'Skip' }).click()
  await expect(rest).toBeHidden()
  await expect(live.locator('[data-coach-asset]')).toHaveCount(0)
})
