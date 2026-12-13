import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

interface SeededSettings {
  nudgeLog?: { id: string; topic: string; shownAt: string; action: string }[]
  nudgePref?: string
}

/** Writes a short workout history and settings straight into the app's own database, the way a returning user would have. */
async function seedReturningUser(page: Page, { daysAgo = 6, settings = {} }: { daysAgo?: number; settings?: SeededSettings } = {}) {
  await page.evaluate(
    async ({ daysAgo, settings }) => {
      const open = (): Promise<IDBDatabase> =>
        new Promise((resolve, reject) => {
          const req = indexedDB.open('CLiftsDB')
          req.onsuccess = () => resolve(req.result)
          req.onerror = () => reject(req.error)
        })
      const db = await open()
      const session = (id: string, when: Date) => ({
        id,
        startedAt: when.toISOString(),
        completedAt: when.toISOString(),
        routineId: null,
        routineSnapshotName: 'Upper A',
        isOffDayFrozen: false,
        notes: '',
        source: 'live',
      })
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(['settings', 'sessions'], 'readwrite')
        tx.objectStore('settings').put({ key: 'completedWorkoutsCount', value: 8 })
        for (const [key, value] of Object.entries(settings)) tx.objectStore('settings').put({ key, value })
        // Two sessions a week apart: a settled rhythm that has just slipped, and no streak milestone in reach.
        tx.objectStore('sessions').put(session('sess_seed_a', new Date(Date.now() - (daysAgo + 7) * 86_400_000)))
        tx.objectStore('sessions').put(session('sess_seed_b', new Date(Date.now() - daysAgo * 86_400_000)))
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      })
      db.close()
    },
    { daysAgo, settings },
  )
}

async function readSetting<T>(page: Page, key: string): Promise<T | undefined> {
  return page.evaluate(async (key) => {
    const open = (): Promise<IDBDatabase> =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('CLiftsDB')
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
    const db = await open()
    const row = await new Promise<{ key: string; value: unknown } | undefined>((resolve, reject) => {
      const req = db.transaction('settings').objectStore('settings').get(key)
      req.onsuccess = () => resolve(req.result as { key: string; value: unknown } | undefined)
      req.onerror = () => reject(req.error)
    })
    db.close()
    return row?.value
  }, key) as Promise<T | undefined>
}

test('a returning user gets one calm note, and "Not today" closes it for the day', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-14T10:00:00') })
  await openApp(page)
  await seedReturningUser(page, { daysAgo: 6 })
  await page.reload()

  const card = page.getByTestId('nudge-card')
  await expect(card).toBeVisible()
  await expect(card.getByText('Welcome back')).toBeVisible()
  await expect(card.getByText(/6 days since the last one/)).toBeVisible()

  // The note is written down, so it is never repeated on the same day.
  const log = await readSetting<{ id: string; topic: string; action: string }[]>(page, 'nudgeLog')
  expect(log).toHaveLength(1)
  expect(log?.[0]).toMatchObject({ topic: 'comeback', action: 'shown' })

  await card.getByRole('button', { name: 'Not today' }).click()
  await expect(card).toHaveCount(0)
  expect((await readSetting<{ action: string }[]>(page, 'nudgeLog'))?.[0].action).toBe('dismissed')

  await page.reload()
  await expect(page.getByRole('button', { name: 'Build my plan' })).toBeVisible()
  await expect(page.getByTestId('nudge-card')).toHaveCount(0)
})

test('setting Notes to Off keeps the app silent', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-14T10:00:00') })
  await openApp(page)
  await seedReturningUser(page, { daysAgo: 6 })
  await page.reload()
  await expect(page.getByTestId('nudge-card')).toBeVisible()

  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings.getByText('How it reads your rhythm')).toBeVisible()
  await expect(settings.getByText(/At most 2 notes a week/)).toBeVisible()
  await settings.getByRole('group', { name: 'How often' }).getByRole('button', { name: 'Off' }).click()
  await expect.poll(() => readSetting(page, 'nudgePref')).toBe('off')
  await settings.getByRole('button', { name: 'Close' }).click()

  // Dismissed already, so a fresh day is the real test: clear the log, keep the pref.
  await page.evaluate(async () => {
    const open = (): Promise<IDBDatabase> =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('CLiftsDB')
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
    const db = await open()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('settings', 'readwrite')
      tx.objectStore('settings').put({ key: 'nudgeLog', value: [] })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  })
  await page.reload()
  await expect(page.getByRole('button', { name: 'Build my plan' })).toBeVisible()
  await expect(page.getByTestId('nudge-card')).toHaveCount(0)
})
