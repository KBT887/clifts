import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'
import { fileURLToPath } from 'node:url'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'
const fixture = (name: string) => fileURLToPath(new URL(`../src/lib/import/fixtures/${name}`, import.meta.url))

async function acceptGate(page: Page) {
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await expect(gate).toBeVisible()
  await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
  await gate.getByRole('button', { name: 'Accept and continue' }).click()
  await expect(gate).toBeHidden()
}

/** Routine slot keys that have a seeded progression target, read straight from IndexedDB. */
function seededSlotKeys(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const open = indexedDB.open('CLiftsDB')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const tx = open.result.transaction(['routines', 'progressionState'])
          const routines = tx.objectStore('routines').getAll()
          const states = tx.objectStore('progressionState').getAllKeys()
          tx.oncomplete = () => {
            const have = new Set(states.result as string[])
            const keys = (routines.result as { slots: { exerciseId: string; repMin: number; repMax: number }[] }[]).flatMap((r) =>
              r.slots.map((s) => `${s.exerciseId}::${s.repMin}-${s.repMax}`),
            )
            resolve(keys.filter((k) => have.has(k)))
          }
        }
      }),
  )
}

test('Strong CSV import from Settings: gate, unit, mapping, import, targets for the saved plan', async ({ page }) => {
  await openApp(page)

  // Save a plan first so imported targets land on its slots.
  await page.getByRole('button', { name: 'Build my plan' }).click()
  const build = page.getByRole('dialog', { name: 'Build my plan' })
  await build.getByRole('button', { name: /3 days/ }).click()
  await build.getByRole('button', { name: 'Next' }).click()
  await build.getByRole('button', { name: /^Experienced/ }).click()
  await build.getByRole('button', { name: 'Next' }).click()
  await build.getByRole('button', { name: 'Build fresh for me' }).click()
  await build.getByRole('button', { name: 'Next' }).click()
  await build.getByRole('button', { name: /^Build muscle & physique/ }).click()
  await build.getByRole('button', { name: 'Next' }).click()
  await build.getByRole('button', { name: /^Hotel \/ Travel/ }).click()
  await build.getByRole('button', { name: 'Next · Personalize' }).click()
  await build.getByRole('button', { name: 'Male', exact: true }).click()
  await build.getByRole('button', { name: 'Next' }).click()
  await build.getByRole('button', { name: 'Next' }).click()
  await build.getByPlaceholder('First name').fill('Sam')
  await build.getByRole('button', { name: 'Continue' }).click()
  await build.getByRole('button', { name: 'See my plan' }).click()
  await build.getByRole('button', { name: 'Save this plan' }).click()
  await acceptGate(page)
  await expect(build).toBeHidden()
  expect(await seededSlotKeys(page)).toEqual([])

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Import Strong or Hevy CSV' }).click()
  const sheet = page.getByRole('dialog', { name: 'Import from Strong or Hevy' })
  await expect(sheet).toBeVisible()
  await sheet.getByTestId('csv-file').setInputFiles(fixture('strong-unitless.csv'))

  // Preview: Strong's plain Weight column asks for the unit.
  await expect(sheet.getByText('Strong', { exact: true })).toBeVisible()
  const units = sheet.getByRole('group', { name: 'Weights in this file are in' })
  await units.getByRole('button', { name: 'lb' }).click()
  await expect(units.getByRole('button', { name: 'lb' })).toHaveAttribute('aria-pressed', 'true')
  await sheet.getByRole('button', { name: 'Match 3 lifts' }).click()

  // Mapping: one to an existing lift, one new lift, one skipped.
  await sheet.getByRole('button', { name: 'Choose for Landmine Press' }).click()
  await sheet.getByRole('searchbox', { name: 'Find a lift for Landmine Press' }).fill('overhead press')
  await sheet.getByRole('button', { name: 'Barbell overhead press' }).click()
  await expect(sheet.getByText('→ Barbell overhead press')).toBeVisible()
  await sheet.getByRole('button', { name: 'Choose for Zercher Squat (Barbell)' }).click()
  await sheet.getByLabel('Or add it as a new lift. Main muscle:').selectOption('quads')
  await sheet.getByRole('button', { name: 'Choose for Kettlebell Swing' }).click()
  await sheet.getByRole('button', { name: 'Skip these sets' }).click()

  await sheet.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(sheet.getByText(/^Imported \d+ workouts and [\d,]+ sets\.$/)).toBeVisible()
  await expect(sheet.getByText('Added 1 new lift.')).toBeVisible()
  await sheet.getByRole('button', { name: 'Done' }).click()
  await expect(sheet).toBeHidden()

  // Next-session targets now exist for the plan's lifts.
  expect((await seededSlotKeys(page)).length).toBeGreaterThan(0)

  // A second import of the same file adds nothing.
  await page.getByRole('button', { name: 'Import Strong or Hevy CSV' }).click()
  await sheet.getByTestId('csv-file').setInputFiles(fixture('strong-unitless.csv'))
  await sheet.getByRole('button', { name: /^Match \d+ lifts?$|^Import$/ }).click()
  const kettlebell = sheet.getByRole('button', { name: 'Choose for Kettlebell Swing' })
  if (await kettlebell.isVisible()) {
    await kettlebell.click()
    await sheet.getByRole('button', { name: 'Skip these sets' }).click()
    await sheet.getByRole('button', { name: 'Choose for Landmine Press' }).click()
    await sheet.getByRole('button', { name: 'Skip these sets' }).click()
    await sheet.getByRole('button', { name: 'Import', exact: true }).click()
  }
  await expect(sheet.getByText('Imported 0 workouts and 0 sets.')).toBeVisible()
})

test('the onboarding Skip sheet opens the CSV import behind the clickwrap', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: 'Build my plan' }).click()
  await page.getByRole('button', { name: 'Skip: import a Strong or Hevy CSV, or build my own' }).click()
  await page.getByRole('button', { name: 'Import a Strong or Hevy CSV', exact: true }).click()
  await acceptGate(page)
  const sheet = page.getByRole('dialog', { name: 'Import from Strong or Hevy' })
  await expect(sheet).toBeVisible()
  await sheet.getByTestId('csv-file').setInputFiles(fixture('hevy-kg.csv'))
  await expect(sheet.getByText('Hevy', { exact: true })).toBeVisible()
  await expect(sheet.getByRole('group', { name: 'Weights in this file are in' })).toBeHidden()
})

test('step 1 of the plan builder offers the import and keeps the builder behind it', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: 'Build my plan' }).click()
  const build = page.getByRole('dialog', { name: 'Build my plan' })
  await expect(build.getByText('Your plan / 1 of 4')).toBeVisible()
  await build.getByRole('button', { name: 'Coming from Strong or Hevy? Import your log' }).click()
  await acceptGate(page)
  const sheet = page.getByRole('dialog', { name: 'Import from Strong or Hevy' })
  await expect(sheet).toBeVisible()
  await sheet.getByTestId('csv-file').setInputFiles(fixture('hevy-kg.csv'))
  await expect(sheet.getByText('Hevy', { exact: true })).toBeVisible()
  await expect(build).toBeAttached()
})
