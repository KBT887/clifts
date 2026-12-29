import { expect, test, type Page } from '@playwright/test'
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

/** Seeds two workouts (a 3-set session and a 1-set session) straight into IndexedDB. */
async function seedWorkouts(page: Page) {
  await page.evaluate(async () => {
    const day1 = new Date(2026, 10, 10, 9).toISOString()
    const day2 = new Date(2026, 10, 12, 9).toISOString()
    const makeSet = (id: string, sessionId: string, exerciseId: string, setOrder: number, displayWeight: number, reps: number, at: string) => ({
      id,
      sessionId,
      exerciseId,
      repRangeKey: '6-10',
      setOrder,
      setType: 'working',
      weightKg: Math.round((displayWeight / 2.20462262185) * 100) / 100,
      displayWeight,
      loggedUnit: 'lb',
      reps,
      isOffDayFrozen: false,
      completedAt: at,
    })
    const open = indexedDB.open('CLiftsDB')
    const idb = await new Promise<IDBDatabase>((res, rej) => {
      open.onsuccess = () => res(open.result)
      open.onerror = () => rej(open.error)
    })
    const tx = idb.transaction(['sessions', 'loggedSets'], 'readwrite')
    tx.objectStore('sessions').put({
      id: 'undo_multi',
      startedAt: day2,
      completedAt: day2,
      routineId: null,
      routineSnapshotName: 'Upper Push',
      isOffDayFrozen: false,
      notes: '',
      source: 'live',
    })
    tx.objectStore('sessions').put({
      id: 'undo_single',
      startedAt: day1,
      completedAt: day1,
      routineId: null,
      routineSnapshotName: 'Quick Core',
      isOffDayFrozen: false,
      notes: '',
      source: 'live',
    })
    ;[
      makeSet('u_s1', 'undo_multi', 'barbell_bench_press', 1, 185, 8, day2),
      makeSet('u_s2', 'undo_multi', 'barbell_bench_press', 2, 185, 7, day2),
      makeSet('u_s3', 'undo_multi', 'cable_seated_row', 3, 155, 9, day2),
      makeSet('u_only', 'undo_single', 'plank', 1, 0, 60, day1),
    ].forEach((s) => tx.objectStore('loggedSets').put(s))
    await new Promise((res, rej) => {
      tx.oncomplete = res
      tx.onerror = () => rej(tx.error)
    })
    idb.close()
  })
}

test('undo restores a deleted set, a last-set emptied workout, a whole workout, and a custom lift with its note', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)
  await seedWorkouts(page)
  await page.reload()

  // 1. Delete a non-last set inside SessionSheet -> Undo restores it immediately.
  await tab(page, 'Log').click()
  await expect(page.getByRole('button', { name: /Upper Push/ })).toContainText('3 sets')
  await page.getByRole('button', { name: /Upper Push/ }).click()

  const sheet = page.getByRole('dialog', { name: 'Upper Push' })
  await expect(sheet).toBeVisible()
  const editButtons = sheet.getByRole('button', { name: /^Edit set \d+$/ })
  await expect(editButtons).toHaveCount(3)

  await editButtons.first().click()
  await sheet.getByRole('button', { name: 'Delete', exact: true }).click()
  const setAlert = sheet.getByRole('alertdialog', { name: 'Delete set' })
  await expect(setAlert).toContainText('Delete this set?')
  await expect(setAlert).not.toContainText('cannot be undone')
  await setAlert.getByRole('button', { name: 'Delete set' }).click()
  await expect(editButtons).toHaveCount(2)

  const sheetToast = sheet.getByRole('status')
  await expect(sheetToast).toBeVisible()
  await expect(sheetToast).toHaveAttribute('aria-live', 'polite')
  await expect(sheetToast).toContainText('Set deleted.')
  const undoBtn = sheetToast.getByRole('button', { name: 'Undo' })
  const dismissBtn = sheetToast.getByRole('button', { name: 'Dismiss' })
  const undoBox = (await undoBtn.boundingBox())!
  const dismissBox = (await dismissBtn.boundingBox())!
  expect(undoBox.height).toBeGreaterThanOrEqual(48)
  expect(undoBox.width).toBeGreaterThanOrEqual(48)
  expect(dismissBox.height).toBeGreaterThanOrEqual(48)
  expect(dismissBox.width).toBeGreaterThanOrEqual(48)

  await undoBtn.click()
  await expect(sheetToast).toBeHidden()
  await expect(editButtons).toHaveCount(3)
  await expect(sheet.getByText('185 lb x 8')).toBeVisible()

  // 2. Delete the whole workout -> SessionSheet closes -> UndoToast appears on Log cleanly above TabBar -> Undo restores workout.
  await sheet.getByRole('button', { name: 'Delete workout' }).click()
  const workoutAlert = sheet.getByRole('alertdialog', { name: 'Delete workout' })
  await expect(workoutAlert).toContainText('Delete this workout and all 3 sets?')
  await expect(workoutAlert).not.toContainText('cannot be undone')
  await workoutAlert.getByRole('button', { name: 'Delete workout' }).click()

  await expect(sheet).toBeHidden()
  await expect(page.getByRole('button', { name: /Upper Push/ })).toBeHidden()

  const logToast = page.getByRole('status')
  await expect(logToast).toBeVisible()
  await expect(logToast).toContainText('Workout deleted.')
  // Toast must sit cleanly above the bottom TabBar without overlapping navigation.
  const navBox = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!
  await expect.poll(async () => {
    const toastBox = (await logToast.boundingBox())!
    return toastBox.y + toastBox.height
  }).toBeLessThanOrEqual(navBox.y)

  await logToast.getByRole('button', { name: 'Undo' }).click()
  await expect(logToast).toBeHidden()
  await expect(page.getByRole('button', { name: /Upper Push/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Upper Push/ })).toContainText('3 sets')

  // 3. Deleting the last set of a 1-set workout closes the sheet -> Undo on Log restores both the set and workout.
  await page.getByRole('button', { name: /Quick Core/ }).click()
  const singleSheet = page.getByRole('dialog', { name: 'Quick Core' })
  await expect(singleSheet).toBeVisible()
  await singleSheet.getByRole('button', { name: 'Edit set 1' }).click()
  await singleSheet.getByRole('button', { name: 'Delete', exact: true }).click()
  await singleSheet.getByRole('button', { name: 'Delete set' }).click()

  await expect(singleSheet).toBeHidden()
  await expect(page.getByRole('button', { name: /Quick Core/ })).toBeHidden()
  await expect(logToast).toBeVisible()
  await expect(logToast).toContainText('Set deleted.')
  await logToast.getByRole('button', { name: 'Undo' }).click()
  await expect(logToast).toBeHidden()
  await expect(page.getByRole('button', { name: /Quick Core/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Quick Core/ })).toContainText('1 set')

  // 4. Create a custom lift with a note, delete it -> Undo in LiftLibrary restores lift and note -> Dismiss button works.
  await page.goto('/#/lifts')
  const lib = page.getByRole('dialog', { name: 'Lifts' })
  await expect(lib).toBeVisible()
  await lib.getByRole('button', { name: 'New lift' }).click()

  const form = page.getByRole('dialog', { name: 'New lift' })
  await expect(form).toBeVisible()
  await form.getByLabel('Name').fill('Viking press')
  await form.getByRole('button', { name: 'Save lift' }).click()
  await acceptClickwrapIfOpen(page)
  await expect(form).toBeHidden()

  await lib.getByPlaceholder('Search lifts').fill('Viking press')
  const liftRow = lib.getByRole('button', { name: /^Viking press/ })
  await expect(liftRow).toBeVisible()
  await liftRow.click()

  const detail = page.getByRole('dialog', { name: 'Viking press' })
  await expect(detail).toBeVisible()
  await detail.getByRole('textbox', { name: 'Your note' }).fill('Neutral handles, pin 3.')
  // A settings refresh while typing must preserve a single note editor and its draft.
  const steady = detail.getByRole('button', { name: 'Hold steady' })
  await steady.click()
  await expect(steady).toHaveAttribute('aria-pressed', 'true')
  await expect(detail.getByRole('textbox', { name: 'Your note' })).toHaveValue('Neutral handles, pin 3.')
  await detail.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(detail.getByTestId('lift-note-text')).toHaveText('Neutral handles, pin 3.')

  await detail.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(detail.getByText('Delete “Viking press”?')).toBeVisible()
  await expect(detail).not.toContainText('cannot be undone')
  await detail.getByRole('button', { name: 'Delete lift' }).click()

  await expect(detail).toBeHidden()
  await expect(liftRow).toBeHidden()

  const libToast = lib.getByRole('status')
  await expect(libToast).toBeVisible()
  await expect(libToast).toContainText('Lift deleted.')
  await libToast.getByRole('button', { name: 'Undo' }).click()
  await expect(libToast).toBeHidden()
  await expect(liftRow).toBeVisible()

  // Confirm the lift's note was restored too, then delete again and verify Dismiss closes the toast.
  await liftRow.click()
  await expect(detail.getByTestId('lift-note-text')).toHaveText('Neutral handles, pin 3.')
  await detail.getByRole('button', { name: 'Delete', exact: true }).click()
  await detail.getByRole('button', { name: 'Delete lift' }).click()
  await expect(libToast).toBeVisible()
  await libToast.getByRole('button', { name: 'Dismiss' }).click()
  await expect(libToast).toBeHidden()
  await expect(liftRow).toBeHidden()

  expect(errors).toEqual([])
})

test('undo toast pauses auto-dismiss while focused or hovered and dismisses after 8 seconds', async ({ page }) => {
  await openApp(page)
  await seedWorkouts(page)
  await page.clock.install()
  await page.reload()

  await tab(page, 'Log').click()
  await page.getByRole('button', { name: /Upper Push/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Upper Push' })
  await sheet.getByRole('button', { name: 'Delete workout' }).click()
  await sheet.getByRole('alertdialog', { name: 'Delete workout' }).getByRole('button', { name: 'Delete workout' }).click()
  await expect(sheet).toBeHidden()

  const toast = page.getByRole('status')
  await expect(toast).toBeVisible()

  // Focusing the Undo button pauses the 8-second countdown.
  await toast.getByRole('button', { name: 'Undo' }).focus()
  await page.clock.runFor(10_000)
  await expect(toast).toBeVisible()

  // Blurring resumes the countdown; hovering pauses it again.
  await toast.getByRole('button', { name: 'Undo' }).blur()
  await page.clock.runFor(4_000)
  await expect(toast).toBeVisible()

  await toast.hover()
  await page.clock.runFor(10_000)
  await expect(toast).toBeVisible()

  // Leaving hover lets the remaining ~4 seconds finish and dismisses the toast.
  await page.mouse.move(10, 10)
  await page.clock.runFor(5_000)
  await expect(toast).toBeHidden()
})

test('undo toast uses fade-only motion under prefers-reduced-motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openApp(page)
  await seedWorkouts(page)
  await page.reload()

  await tab(page, 'Log').click()
  await page.getByRole('button', { name: /Upper Push/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Upper Push' })
  await sheet.getByRole('button', { name: 'Delete workout' }).click()
  await sheet.getByRole('alertdialog', { name: 'Delete workout' }).getByRole('button', { name: 'Delete workout' }).click()
  await expect(sheet).toBeHidden()

  const toast = page.getByRole('status')
  await expect(toast).toBeVisible()
  const style = await toast.evaluate((el) => {
    const cs = getComputedStyle(el)
    return { transitionProperty: cs.transitionProperty, transform: cs.transform }
  })
  expect(style.transitionProperty).toBe('opacity')
  expect(style.transform).toBe('none')
})
