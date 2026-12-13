import { expect, test } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

/** One imported-style workout (bench with a warm-up, squat, and a lift that no longer exists), written straight into IndexedDB. */
async function seedWorkout(page: import('@playwright/test').Page) {
  await page.evaluate(async () => {
    const startedAt = new Date(2026, 10, 3, 9).toISOString()
    const set = (id: string, exerciseId: string, setOrder: number, setType: string, repRangeKey: string) => ({
      id, sessionId: 'sar_1', exerciseId, repRangeKey, setOrder, setType, weightKg: 60, displayWeight: 135, loggedUnit: 'lb', reps: 8, isOffDayFrozen: false, completedAt: startedAt,
    })
    const open = indexedDB.open('CLiftsDB')
    const idb = await new Promise<IDBDatabase>((res, rej) => {
      open.onsuccess = () => res(open.result)
      open.onerror = () => rej(open.error)
    })
    const tx = idb.transaction(['sessions', 'loggedSets'], 'readwrite')
    tx.objectStore('sessions').put({ id: 'sar_1', startedAt, completedAt: startedAt, routineId: null, routineSnapshotName: 'Strong Push', isOffDayFrozen: false, notes: '', source: 'strong_csv' })
    ;[
      set('sar_a', 'barbell_bench_press', 1, 'warmup', '6-10'),
      set('sar_b', 'barbell_bench_press', 2, 'working', '6-10'),
      set('sar_c', 'barbell_bench_press', 3, 'working', '6-10'),
      set('sar_d', 'barbell_back_squat', 4, 'working', '5-8'),
      set('sar_e', 'deleted_custom_lift', 5, 'working', '8-12'),
    ].forEach((s) => tx.objectStore('loggedSets').put(s))
    await new Promise((res, rej) => {
      tx.oncomplete = res
      tx.onerror = () => rej(tx.error)
    })
    idb.close()
  })
}

test('a finished workout can be saved as a routine through the editor', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))

  await openApp(page)
  await seedWorkout(page)
  await page.reload()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Log' }).click()
  await page.getByRole('button', { name: /Strong Push/ }).click()

  const sheet = page.getByRole('dialog', { name: 'Strong Push' })
  await expect(sheet.getByText('1 lift was left out.')).toBeVisible()
  await sheet.getByRole('button', { name: 'Save as routine' }).click()

  const editor = page.getByRole('dialog', { name: 'New routine' })
  await expect(editor).toBeVisible()
  // The sheet fades in: visible passes at opacity 0, so wait for it to settle.
  await expect.poll(() => editor.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
  await expect(editor.getByLabel('Routine name')).toHaveValue('Strong Push')
  await expect(editor.getByRole('listitem', { name: /bench press/i })).toBeVisible()
  await expect(editor.getByRole('listitem', { name: /back squat/i })).toBeVisible()
  await expect(editor.getByRole('listitem')).toHaveCount(2)

  await editor.getByRole('button', { name: 'Save routine' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  if (await gate.isVisible().catch(() => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
  }
  await expect(editor).toBeHidden()

  await page.getByRole('button', { name: 'Close' }).first().click()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Workout' }).click()
  await page.getByRole('button', { name: 'Swap' }).click()
  const planner = page.getByRole('dialog', { name: 'Week plan' })
  await expect(planner.getByRole('button', { name: /Strong Push/ })).toContainText('2 lifts')
  expect(errors).toEqual([])
})
