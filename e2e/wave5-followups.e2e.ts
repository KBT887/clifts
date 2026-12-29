import { expect, test, type Locator, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name })

async function acceptClickwrapIfOpen(page: Page) {
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  if (await gate.isVisible().catch(() => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(gate).toBeHidden()
  }
}

async function startUpperA(page: Page) {
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  return live
}

async function finishWorkout(live: Locator) {
  const done = live.getByRole('heading', { name: 'All sets logged' })
  for (let i = 0; i < 40 && !(await done.isVisible()); i++) {
    await live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ }).click({ timeout: 3000, force: true }).catch(() => {})
  }
  await expect(done).toBeVisible()
  const finish = live.getByRole('button', { name: 'Finish workout' })
  await expect(finish).toBeEnabled()
  await finish.click()
  await expect(live).toBeHidden()
}

test('Log SessionSheet shows Best weight record chips on heavier second session and none on the first', async ({ page }) => {
  test.slow()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)

  // First session: baseline weights.
  let live = await startUpperA(page)
  await finishWorkout(live)

  // Second session: log set 1 heavier than session 1, then finish.
  live = await startUpperA(page)
  await live.getByRole('button', { name: 'Increase weight' }).click()
  await live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ }).click()
  await finishWorkout(live)

  // Open Log -> newest (second) session shows "Best weight" record chip.
  await tab(page, 'Log').click()
  const sessionButtons = page.getByRole('button', { name: /Upper A/ })
  await expect(sessionButtons).toHaveCount(2)

  await sessionButtons.first().click()
  const secondSheet = page.getByRole('dialog', { name: 'Upper A' })
  await expect(secondSheet).toBeVisible()
  const tag = secondSheet.getByRole('img', { name: 'Record: best weight' }).first()
  await expect(tag).toBeVisible()
  await expect(tag).toHaveText('Best weight')
  await secondSheet.getByRole('button', { name: 'Close' }).click()
  await expect(secondSheet).toBeHidden()

  // Older (first) session has no prior history -> zero record marks.
  await sessionButtons.nth(1).click()
  const firstSheet = page.getByRole('dialog', { name: 'Upper A' })
  await expect(firstSheet).toBeVisible()
  await expect(firstSheet.getByRole('img', { name: /^Record:/ })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('deleting a routine in Week plan shows UndoToast and Undo restores it on its scheduled day', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)
  await page.getByRole('button', { name: 'Swap' }).click()
  const planner = page.getByRole('dialog', { name: 'Week plan' })
  await expect(planner).toBeVisible()

  await planner.getByRole('button', { name: 'New routine' }).click()
  const editor = page.getByRole('dialog', { name: 'New routine' })
  await expect(editor).toBeVisible()
  await editor.getByLabel('Routine name').fill('Push Monday')
  await editor.getByRole('group', { name: 'Training days' }).getByRole('button', { name: 'Mon' }).click()
  await editor.getByRole('button', { name: 'Add a lift' }).click()
  const lib = page.getByRole('dialog', { name: 'Lifts' })
  await expect(lib).toBeVisible()
  await lib.getByPlaceholder('Search lifts').fill('Barbell bench press')
  await lib.getByRole('button', { name: /^Barbell bench press/ }).click()
  await expect(lib).toBeHidden()

  await editor.getByRole('button', { name: 'Save routine' }).click()
  await acceptClickwrapIfOpen(page)
  await expect(editor).toBeHidden()

  const schedule = planner.getByRole('list', { name: 'Monday to Sunday schedule' })
  await expect(schedule.getByRole('button', { name: /Monday/ })).toContainText('Push Monday')

  // Open the routine from the Routines list and delete it.
  const routinesList = planner.getByRole('region', { name: 'Routines' })
  await routinesList.getByRole('button', { name: /Push Monday/ }).click()
  const editDialog = page.getByRole('dialog', { name: 'Edit routine' })
  await expect(editDialog).toBeVisible()
  await editDialog.getByRole('button', { name: 'Delete routine' }).click()
  await editDialog.getByRole('button', { name: 'Delete routine' }).click()
  await expect(editDialog).toBeHidden()

  const toast = planner.getByRole('status')
  await expect(toast).toBeVisible()
  await expect(toast).toContainText('Routine deleted.')
  await expect(planner.getByText('No routines yet.')).toBeVisible()

  // Click Undo -> routine and Monday schedule assignment return immediately.
  await toast.getByRole('button', { name: 'Undo' }).click()
  await expect(toast).toBeHidden()
  await expect(schedule.getByRole('button', { name: /Monday/ })).toContainText('Push Monday')
  await expect(routinesList.getByRole('button', { name: /Push Monday/ })).toBeVisible()
  expect(errors).toEqual([])
})

test('Hevy CSV import preserves exercise_notes in Lift details and 2-lift superset_id in Save as routine', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Import Strong or Hevy CSV' }).click()
  await acceptClickwrapIfOpen(page)

  const sheet = page.getByRole('dialog', { name: 'Import from Strong or Hevy' })
  await expect(sheet).toBeVisible()

  const csv = [
    'title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_lbs,reps',
    '"Upper Superset","10 May 2026, 18:00","10 May 2026, 18:45","","Bench Press (Barbell)",0,"Eyes under bar, pause 1s",0,"normal",185,8',
    '"Upper Superset","10 May 2026, 18:00","10 May 2026, 18:45","","Bench Press (Barbell)",0,"Eyes under bar, pause 1s",1,"normal",185,8',
    '"Upper Superset","10 May 2026, 18:00","10 May 2026, 18:45","","Bent Over Row (Barbell)",0,"Pull to lower ribs",0,"normal",155,8',
    '"Upper Superset","10 May 2026, 18:00","10 May 2026, 18:45","","Bent Over Row (Barbell)",0,"Pull to lower ribs",1,"normal",155,8',
    '"Upper Superset","10 May 2026, 18:00","10 May 2026, 18:45","","Lateral Raise (Dumbbell)",,"",0,"normal",20,12',
  ].join('\n')

  await sheet.getByTestId('csv-file').setInputFiles({
    name: 'hevy-wave5.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv, 'utf8'),
  })

  await expect(sheet.getByText('Hevy', { exact: true })).toBeVisible()
  await sheet.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(sheet.getByText('Imported 1 workout and 5 sets.')).toBeVisible()
  await sheet.getByRole('button', { name: 'Done' }).click()
  await expect(sheet).toBeHidden()
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Close' }).click()

  // 1. Verify imported exercise_notes appears in Lift details.
  await page.goto('/#/lifts')
  const lib = page.getByRole('dialog', { name: 'Lifts' })
  await expect(lib).toBeVisible()
  await lib.getByPlaceholder('Search lifts').fill('Barbell bench press')
  await lib.getByRole('button', { name: /^Barbell bench press/ }).click()
  const detail = page.getByRole('dialog', { name: 'Barbell bench press' })
  await expect(detail).toBeVisible()
  await expect(detail.getByTestId('lift-note-text')).toHaveText('Eyes under bar, pause 1s')
  await detail.getByRole('button', { name: 'Close' }).click()
  await lib.getByRole('button', { name: 'Close', exact: true }).click()

  // 2. Verify "Save as routine" carries A1/A2 superset badges cleanly.
  await tab(page, 'Log').click()
  await page.getByRole('button', { name: /Upper Superset/ }).click()
  const sessionSheet = page.getByRole('dialog', { name: 'Upper Superset' })
  await expect(sessionSheet).toBeVisible()
  await sessionSheet.getByRole('button', { name: 'Save as routine' }).click()

  const draftEditor = page.getByRole('dialog', { name: 'New routine' })
  await expect(draftEditor).toBeVisible()
  const badges = draftEditor.getByTestId('slot-superset-badge')
  await expect(badges).toHaveCount(2)
  await expect(badges.nth(0)).toHaveText('A1')
  await expect(badges.nth(1)).toHaveText('A2')
  expect(errors).toEqual([])
})
