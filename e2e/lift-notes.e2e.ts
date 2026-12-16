import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const LIFT = 'Barbell bench press'
const NOTE = 'Narrow grip, <b>not</b> bold. Seat height 4.'
const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

async function openSheet(page: Page) {
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByRole('button', { name: /^Chest/ }).click()
  await page.getByRole('button', { name: 'Show lifts for 1 muscle' }).click()
  const lib = page.getByRole('dialog', { name: 'Lifts' })
  await lib.getByPlaceholder('Search lifts').fill(LIFT)
  await lib.getByRole('button', { name: new RegExp(`^${LIFT}`) }).first().click()
  const sheet = page.getByRole('dialog', { name: LIFT })
  await expect(sheet).toBeVisible()
  return sheet
}

test('a note on a lift is saved, survives a reload, shows on the live card without changing its height, and clears', async ({ page }) => {
  await openApp(page)
  const sheet = await openSheet(page)

  // It sits after the cues and before "Make it work for you".
  const order = await sheet.locator('h3, label').allTextContents()
  expect(order.indexOf('Your note')).toBeGreaterThan(order.indexOf('Common mistake'))
  expect(order.indexOf('Your note')).toBeLessThan(order.indexOf('Make it work for you'))

  const box = sheet.getByRole("textbox", { name: "Your note" })
  const save = sheet.getByRole('button', { name: 'Save', exact: true })
  await expect(save).toBeDisabled()
  await box.fill(NOTE)
  await expect(sheet.getByText(/ \/ 280/)).toHaveCount(0) // the count shows only near the limit
  await box.fill('x'.repeat(250))
  await expect(sheet.getByText('250 / 280')).toBeVisible()
  await box.fill(`  ${NOTE}  `)
  expect((await save.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await save.click()
  const text = sheet.getByTestId('lift-note-text')
  await expect(text).toHaveText(NOTE) // trimmed, and shown as text, not markup
  await expect(text.locator('b')).toHaveCount(0)
  await expect(sheet.getByRole('button', { name: 'Edit your note' })).toBeVisible()

  await page.reload()
  await openApp(page)
  const again = await openSheet(page)
  await expect(again.getByTestId('lift-note-text')).toHaveText(NOTE)
  await again.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('dialog', { name: 'Lifts' }).getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Workout', exact: true }).click()

  // Start the workout (bench is the first lift of Upper A).
  await page.getByRole('button', { name: 'Start workout' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  if (await gate.isVisible().catch(() => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(gate).toBeHidden() // accepting goes straight into the workout
  }
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live.getByRole('heading', { name: LIFT })).toBeVisible()
  const card = live.getByTestId('live-muscle-card')
  await expect(card).toContainText(`Note: ${NOTE}`)
  await expect(card).toHaveAttribute('aria-label', new RegExp(`Your note: ${NOTE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
  await expect(card.locator('b')).toHaveCount(0)
  const withNote = (await card.boundingBox())!.height

  // Edit the note from the card's sheet, then clear it: the cue line is back and the card is the same height.
  await card.click()
  const details = page.getByRole('dialog', { name: LIFT })
  await details.getByRole('button', { name: 'Edit your note' }).click()
  await details.getByRole("textbox", { name: "Your note" }).fill('   ')
  await details.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(details.getByRole("textbox", { name: "Your note" })).toBeVisible()
  await expect(details.getByRole("textbox", { name: "Your note" })).toHaveValue('')
  await details.getByRole('button', { name: 'Close' }).click()
  await expect(card).not.toContainText('Note:')
  await expect(card).toContainText(/Tap for form cues|bar|grip|feet|shoulder|bench/i)
  const withoutNote = (await card.boundingBox())!.height
  console.log(`card height with note ${withNote}, without ${withoutNote}`)
  expect(Math.abs(withNote - withoutNote)).toBeLessThan(0.5)
})
