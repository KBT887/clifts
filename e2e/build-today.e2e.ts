import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

async function acceptClickwrapIfOpen(page: Page) {
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  if (await gate.isVisible().catch(() => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(gate).toBeHidden()
  }
}

/** Seeds a 5-lift routine scheduled on `scheduleDays` (0 = Monday .. 6 = Sunday) straight into IndexedDB. */
async function seedRoutine(page: Page, scheduleDays: number[]) {
  await page.evaluate(async (days) => {
    const req = indexedDB.open('CLiftsDB')
    const idb = await new Promise<IDBDatabase>((res, rej) => {
      req.onsuccess = () => res(req.result)
      req.onerror = () => rej(req.error)
    })
    const tx = idb.transaction('routines', 'readwrite')
    tx.objectStore('routines').put({
      id: 'routine_e2e_upper',
      name: 'Upper Push Pull',
      isTemplate: false,
      scheduleDays: days,
      slots: [
        { exerciseId: 'barbell_bench_press', order: 0, targetSets: 3, repMin: 5, repMax: 8, restSeconds: 180 },
        { exerciseId: 'pull_up', order: 1, targetSets: 3, repMin: 5, repMax: 8, restSeconds: 150 },
        { exerciseId: 'dumbbell_incline_bench_press', order: 2, targetSets: 3, repMin: 8, repMax: 12, restSeconds: 120 },
        { exerciseId: 'dumbbell_lateral_raise', order: 3, targetSets: 3, repMin: 10, repMax: 15, restSeconds: 75 },
        { exerciseId: 'cable_triceps_pushdown', order: 4, targetSets: 3, repMin: 10, repMax: 15, restSeconds: 90 },
      ],
    })
    await new Promise((res, rej) => {
      tx.oncomplete = res
      tx.onerror = () => rej(tx.error)
    })
    idb.close()
  }, scheduleDays)
}

async function readSavedSlotCount(page: Page, id: string): Promise<number> {
  return page.evaluate(async (routineId) => {
    const req = indexedDB.open('CLiftsDB')
    const idb = await new Promise<IDBDatabase>((res, rej) => {
      req.onsuccess = () => res(req.result)
      req.onerror = () => rej(req.error)
    })
    const tx = idb.transaction('routines', 'readonly')
    const row = await new Promise<{ slots: unknown[] } | undefined>((res, rej) => {
      const g = tx.objectStore('routines').get(routineId)
      g.onsuccess = () => res(g.result as { slots: unknown[] } | undefined)
      g.onerror = () => rej(g.error)
    })
    idb.close()
    return row?.slots.length ?? 0
  }, id)
}

test('opens from Today, trims today plan to 20 min, switches to Build fresh (30 min, Upper), and launches LiveSession', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)

  const trigger = page.getByRole('button', { name: 'Short on time or build today' })
  await expect(trigger).toBeVisible()
  const box = await trigger.boundingBox()
  expect(box).not.toBeNull()
  expect(box!.height).toBeGreaterThanOrEqual(47.5)

  await trigger.click()
  const sheet = page.getByRole('dialog', { name: "Today's workout" })
  await expect(sheet).toBeVisible()

  // Opens on Trim today's plan with the Segmented toggle visible.
  const modeGroup = sheet.getByRole('group', { name: 'Workout mode' })
  await expect(modeGroup.getByRole('button', { name: "Trim today's plan" })).toHaveAttribute('aria-pressed', 'true')

  const trimmedList = sheet.getByRole('list', { name: 'Trimmed lifts' })
  const beforeCount = await trimmedList.locator('li').count()
  expect(beforeCount).toBe(5)

  // Trim to 20 min and verify the preview shrinks cleanly to the primary compounds.
  await sheet.getByRole('group', { name: 'Time available' }).getByRole('button', { name: '20 min' }).click()
  await expect(trimmedList.locator('li')).toHaveCount(3)
  await expect(sheet.getByText('~20 min')).toBeVisible()
  await expect(trimmedList.getByText('Barbell bench press')).toBeVisible()
  await expect(sheet.getByText(/2 lifts left out for time/)).toBeVisible()

  // Switch to Build fresh (30 min, Upper) and verify quiet freshness hint + built lifts.
  await modeGroup.getByRole('button', { name: 'Build fresh' }).click()
  await expect(sheet.getByText('Fresh: all muscles')).toBeVisible()
  await sheet.getByRole('group', { name: 'Time available' }).getByRole('button', { name: '30 min' }).click()
  await sheet.getByRole('group', { name: 'Focus' }).getByRole('button', { name: 'Upper', exact: true }).click()

  await expect(sheet.getByText('4 lifts · about 30 min · upper body')).toBeVisible()
  const builtList = sheet.getByRole('list', { name: 'Built lifts' })
  await expect(builtList.locator('li')).toHaveCount(4)
  const builtNames = await builtList.locator('li p.t-strong.truncate').allTextContents()
  expect(builtNames).toEqual([
    'Barbell bench press',
    'Pull-up',
    'Barbell overhead press',
    'Barbell bent-over row',
  ])

  // Start the built workout and confirm LiveSession opens with the exact built lifts.
  await sheet.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)

  const live = page.getByRole('dialog', { name: 'Upper body' })
  await expect(live).toBeVisible()
  await expect(live.getByRole('heading', { name: 'Barbell bench press' })).toBeVisible()
  const tabs = live.getByRole('tablist', { name: 'Session lifts' }).getByRole('tab')
  await expect(tabs).toHaveCount(4)
  await expect(tabs.nth(0)).toContainText('Barbell bench press')
  await expect(tabs.nth(1)).toContainText('Pull-up')
  await expect(tabs.nth(2)).toContainText('Barbell overhead press')
  await expect(tabs.nth(3)).toContainText('Barbell bent-over row')

  // Closing with 0 sets logged discards cleanly without leaving an active draft.
  await live.getByRole('button', { name: 'Close' }).click()
  await expect(live).toBeHidden()
  await expect(page.getByRole('button', { name: 'Start workout' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Resume workout' })).toHaveCount(0)

  expect(errors).toEqual([])
})

test('rest day opens straight to Build fresh, and starting a trimmed routine never mutates the saved plan', async ({ page }) => {
  await openApp(page)

  // Today weekday index (0 = Mon .. 6 = Sun), and another weekday so today is a rest day.
  const todayIdx = (new Date().getDay() + 6) % 7
  const otherDay = (todayIdx + 1) % 7

  await seedRoutine(page, [otherDay])
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Rest day', exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Short on time or build today' }).click()
  const sheet = page.getByRole('dialog', { name: "Today's workout" })
  await expect(sheet).toBeVisible()
  // Rest day has no planned routine, so it opens directly to Build fresh with no mode toggle.
  await expect(sheet.getByRole('group', { name: 'Workout mode' })).toHaveCount(0)
  await expect(sheet.getByRole('group', { name: 'Focus' })).toBeVisible()
  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(sheet).toBeHidden()

  // Now schedule the 5-lift routine on today, trim to 20 min, start it, and verify saved routine stays intact.
  await seedRoutine(page, [todayIdx])
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Upper Push Pull', exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Short on time or build today' }).click()
  await expect(sheet).toBeVisible()
  await sheet.getByRole('group', { name: 'Time available' }).getByRole('button', { name: '20 min' }).click()
  await expect(sheet.getByRole('list', { name: 'Trimmed lifts' }).locator('li')).toHaveCount(3)
  await sheet.getByRole('button', { name: 'Start trimmed workout' }).click()
  await acceptClickwrapIfOpen(page)

  const live = page.getByRole('dialog', { name: 'Upper Push Pull (20 min)' })
  await expect(live).toBeVisible()
  await expect(live.getByRole('tablist', { name: 'Session lifts' }).getByRole('tab')).toHaveCount(3)

  // Mid-session Replace must NOT offer "Update routine too" for an ad-hoc trimmed session.
  await live.getByRole('button', { name: 'Replace' }).click()
  const replaceDlg = page.getByRole('dialog', { name: 'Replace lift' })
  await replaceDlg.getByRole('button', { name: /^Dumbbell bench press/ }).click()
  const swapDlg = page.getByRole('dialog', { name: /Swap to Dumbbell bench press/ })
  await expect(swapDlg.getByRole('button', { name: 'Just today' })).toBeVisible()
  await expect(swapDlg.getByRole('button', { name: 'Update routine too' })).toHaveCount(0)
  await swapDlg.getByRole('button', { name: 'Close' }).click()

  await live.getByRole('button', { name: 'Close' }).click()
  await expect(live).toBeHidden()

  // Saved routine in Dexie still has all 5 original slots.
  expect(await readSavedSlotCount(page, 'routine_e2e_upper')).toBe(5)
})
