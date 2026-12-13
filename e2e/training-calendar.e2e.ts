import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name })

/** Two workouts today, one on the 10th of last month, written straight into IndexedDB. Local dates, like the phone. */
async function seedSessions(page: Page) {
  await page.evaluate(async () => {
    const now = new Date()
    const at = (y: number, m: number, d: number, h: number) => new Date(y, m, d, h).toISOString()
    const rows = [
      { id: 'cal_a', startedAt: at(now.getFullYear(), now.getMonth(), now.getDate(), 8), name: 'Upper A' },
      { id: 'cal_b', startedAt: at(now.getFullYear(), now.getMonth(), now.getDate(), 18), name: 'Lower B' },
      { id: 'cal_c', startedAt: at(now.getFullYear(), now.getMonth() - 1, 10, 9), name: 'Pull C' },
    ].map((r) => ({
      id: r.id,
      startedAt: r.startedAt,
      completedAt: r.startedAt,
      routineId: null,
      routineSnapshotName: r.name,
      isOffDayFrozen: false,
      notes: '',
      source: 'live',
    }))
    const open = indexedDB.open('CLiftsDB')
    const idb = await new Promise<IDBDatabase>((res, rej) => {
      open.onsuccess = () => res(open.result)
      open.onerror = () => rej(open.error)
    })
    const tx = idb.transaction('sessions', 'readwrite')
    rows.forEach((r) => tx.objectStore('sessions').put(r))
    await new Promise((res, rej) => {
      tx.oncomplete = res
      tx.onerror = () => rej(tx.error)
    })
    idb.close()
  })
}

test('Log calendar marks trained days, filters the list on tap and restores it with Show all', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)
  await seedSessions(page)
  await page.reload()
  await tab(page, 'Log').click()

  const today = new Date()
  const month = new Intl.DateTimeFormat('en-US', { month: 'long' }).format(today)
  await expect(page.getByRole('heading', { name: `${month} ${today.getFullYear()}` })).toBeVisible()
  await expect(page.getByText('2 workouts this month')).toBeVisible()
  await expect(page.getByRole('columnheader')).toHaveCount(7)
  await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled()

  const dayButton = page.getByRole('button', { name: `${today.getDate()} ${month}, 2 workouts` })
  await expect(dayButton).toHaveAttribute('aria-pressed', 'false')
  await expect(dayButton).toHaveAttribute('aria-current', 'date')
  await expect(page.getByRole('button', { name: /Upper A/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Pull C/ })).toBeVisible()

  await dayButton.click()
  await expect(dayButton).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: /Pull C/ })).toBeHidden()
  await expect(page.getByRole('button', { name: /Upper A/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Lower B/ })).toBeVisible()

  await page.getByRole('button', { name: 'Show all' }).click()
  await expect(dayButton).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('button', { name: /Pull C/ })).toBeVisible()

  // Tapping the selected day again clears it.
  await dayButton.click()
  await dayButton.click()
  await expect(page.getByRole('button', { name: 'Show all' })).toBeHidden()

  // Last month: the 10th is marked, and the oldest month is the earliest you can go.
  await page.getByRole('button', { name: 'Previous month' }).click()
  await expect(page.getByRole('button', { name: /^10 \w+, 1 workout$/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Previous month' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Next month' })).toBeEnabled()

  // The new month fades in: opacity only, ends at 1.
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect.poll(() => page.locator('tbody').evaluate((el) => getComputedStyle(el).opacity)).toBe('1')

  expect(errors).toEqual([])
})
