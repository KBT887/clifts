import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

/** A bench target of 185 lb and one finished workout `daysAgo` days back, written straight into the app's database. */
async function seedBench(page: Page, daysAgo: number) {
  await page.evaluate(async (daysAgo) => {
    const req = indexedDB.open('CLiftsDB')
    const idb = await new Promise<IDBDatabase>((res, rej) => {
      req.onsuccess = () => res(req.result)
      req.onerror = () => rej(req.error)
    })
    const when = new Date(Date.now() - daysAgo * 86_400_000).toISOString()
    const kg = Math.round((185 / 2.20462262) * 100) / 100
    const tx = idb.transaction(['progressionState', 'sessions', 'loggedSets'], 'readwrite')
    tx.objectStore('progressionState').put({
      stateKey: 'barbell_bench_press::6-8', exerciseId: 'barbell_bench_press', repRangeKey: '6-8',
      currentTargetWeightKg: kg, currentTargetDisplayWeight: 185, currentUnit: 'lb',
      consecutiveMissCount: 0, pendingResetConfirm: false, tempRepMaxBonus: 0, lastEvaluatedSessionId: 'sess_seed',
      reasonSummary: 'Got 7, 7, 6 at 185 lb. Same weight, beat one set by a rep.',
    })
    tx.objectStore('sessions').put({
      id: 'sess_seed', startedAt: when, completedAt: when, routineId: null, routineSnapshotName: 'Upper A',
      isOffDayFrozen: false, notes: '', source: 'live',
    })
    tx.objectStore('loggedSets').put({
      id: 'set_seed', sessionId: 'sess_seed', exerciseId: 'barbell_bench_press', repRangeKey: '6-8', setOrder: 1, setType: 'working',
      weightKg: kg, displayWeight: 185, loggedUnit: 'lb', reps: 7, isOffDayFrozen: false, completedAt: when,
    })
    await new Promise((res, rej) => {
      tx.oncomplete = res
      tx.onerror = () => rej(tx.error)
    })
    idb.close()
  }, daysAgo)
}

async function startWorkout(page: Page) {
  await page.getByRole('button', { name: 'Start workout' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  if (await gate.waitFor({ state: 'visible', timeout: 2000 }).then(() => true).catch(() => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(gate).toBeHidden()
  }
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live.getByRole('heading', { name: 'Barbell bench press' })).toBeVisible()
  return live
}

test('20 days away from a lift starts it 10% lighter and says why', async ({ page }) => {
  await openApp(page)
  await seedBench(page, 20)
  await page.reload()
  const live = await startWorkout(page)
  await expect(live.getByText('20 days since you last did this lift. Starting 10% lighter today; change it if it feels easy.')).toBeVisible()
  // 185 x 0.9 = 166.5, rounded to what the bar can load.
  await expect(live.getByText('165 lb × 6–8').first()).toBeVisible()
  await expect(live.getByText('185 lb × 6–8')).toHaveCount(0)
})

test('3 days away keeps the normal weight', async ({ page }) => {
  await openApp(page)
  await seedBench(page, 3)
  await page.reload()
  const live = await startWorkout(page)
  await expect(live.getByText('Got 7, 7, 6 at 185 lb. Same weight, beat one set by a rep.')).toBeVisible()
  await expect(live.getByText('185 lb × 6–8').first()).toBeVisible()
  await expect(live.getByText(/Starting 10% lighter/)).toHaveCount(0)
})
