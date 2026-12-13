import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

/** Three finished workouts written straight into the app's database: two this week, one last week with a lighter bench. */
async function seedWorkouts(page: Page) {
  await page.evaluate(async () => {
    const req = indexedDB.open('CLiftsDB')
    const idb = await new Promise<IDBDatabase>((res, rej) => {
      req.onsuccess = () => res(req.result)
      req.onerror = () => rej(req.error)
    })
    const now = Date.now()
    const t = new Date()
    const monday = new Date(t.getFullYear(), t.getMonth(), t.getDate() - ((t.getDay() + 6) % 7)).getTime()
    const times = {
      a: new Date(now).toISOString(),
      b: new Date(Math.max(monday, now - 3_600_000)).toISOString(),
      c: new Date(monday - 2 * 86_400_000).toISOString(),
    }
    const tx = idb.transaction(['sessions', 'loggedSets'], 'readwrite')
    for (const [key, when] of Object.entries(times)) {
      tx.objectStore('sessions').put({ id: `sess_${key}`, startedAt: when, completedAt: when, routineId: null, routineSnapshotName: 'Upper A', isOffDayFrozen: false, notes: '', source: 'live' })
      const kg = key === 'c' ? 90 : 100
      const types = key === 'a' ? ['warmup', 'working', 'working', 'working'] : key === 'b' ? ['working', 'working', 'working'] : ['working', 'working']
      types.forEach((setType, i) =>
        tx.objectStore('loggedSets').put({
          id: `set_${key}${i}`, sessionId: `sess_${key}`, exerciseId: 'barbell_bench_press', repRangeKey: '6-8', setOrder: i + 1, setType,
          weightKg: kg, displayWeight: kg, loggedUnit: 'kg', reps: 5, isOffDayFrozen: false, completedAt: when,
        }),
      )
    }
    await new Promise((res, rej) => {
      tx.oncomplete = res
      tx.onerror = () => rej(tx.error)
    })
    idb.close()
  })
}

test('Progress ends with a weekly recap, a last-week switch and a yearly page', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  const year = new Date().getFullYear()

  await openApp(page)
  await seedWorkouts(page)
  await page.reload()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Progress' }).click()

  const recap = page.getByTestId('week-recap')
  await expect(page.getByRole('heading', { name: 'This week', exact: true })).toBeVisible()
  await expect(recap).toContainText('6 working sets, 4 more than last week.')
  await expect(recap).toContainText('Chest got the most work.')
  await expect(recap).toContainText('1 record: Barbell bench press.')

  // The sentences fade in on a switch: wait for full opacity rather than trusting visibility.
  await page.getByRole('button', { name: 'Last week', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Last week', exact: true })).toBeVisible()
  await expect(recap).toContainText('2 working sets.')
  await expect(recap).not.toContainText('more than')
  await expect.poll(() => recap.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
  await page.getByRole('button', { name: 'This week', exact: true }).click()
  await expect(recap).toContainText('6 working sets')

  await page.getByRole('button', { name: `Your ${year}` }).click()
  const sheet = page.getByRole('dialog', { name: `Your ${year}` })
  await expect(sheet).toBeVisible()
  await expect.poll(() => sheet.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
  await expect(sheet.getByText(/You did 3 workouts on \d days?, with 8 working sets\./)).toBeVisible()
  await expect(sheet.getByText(/You lifted [\d,]+ (kg|lb) in total\./)).toBeVisible()
  await expect(sheet.getByText(/Most worked lifts: Barbell bench press \(8 sets\)\./)).toBeVisible()
  await expect(sheet.getByRole('img', { name: new RegExp(`^Workouts per month in ${year}: January \\d`) })).toBeVisible()
  expect(await sheet.locator('svg rect').count()).toBeGreaterThan(0)

  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(sheet).toBeHidden()
  expect(errors).toEqual([])
})
