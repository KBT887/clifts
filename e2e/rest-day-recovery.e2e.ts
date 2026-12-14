import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

/** Seed routines + recent completed sessions directly in CLiftsDB (matches local timezone weekday cleanly). */
async function seedPlanAndSessions(
  page: Page,
  opts: { scheduleToday: 'rest' | 'lower' | 'upper'; benchHoursAgo: number },
) {
  await page.evaluate(async ({ scheduleToday, benchHoursAgo }) => {
    const req = indexedDB.open('CLiftsDB')
    const idb = await new Promise<IDBDatabase>((res, rej) => {
      req.onsuccess = () => res(req.result)
      req.onerror = () => rej(req.error)
    })
    const now = new Date()
    const todayIdx = (now.getDay() + 6) % 7 // 0=Mon..6=Sun
    const otherDay = (todayIdx + 2) % 7
    const upperDays = scheduleToday === 'upper' ? [todayIdx] : [otherDay]
    const lowerDays = scheduleToday === 'lower' ? [todayIdx] : [(todayIdx + 1) % 7]

    const benchAt = new Date(now.getTime() - benchHoursAgo * 3_600_000).toISOString()
    const tx = idb.transaction(['routines', 'sessions', 'loggedSets', 'settings', 'bodyLog'], 'readwrite')
    tx.objectStore('bodyLog').put({
      id: 'bw_1',
      kind: 'weight',
      date: now.toISOString().slice(0, 10),
      value: 82,
      typedValue: 181,
      typedUnit: 'lb',
      createdAt: benchAt,
    })
    tx.objectStore('routines').clear()
    tx.objectStore('routines').put({
      id: 'r_upper',
      name: 'Upper A',
      isTemplate: false,
      scheduleDays: upperDays,
      slots: [
        { exerciseId: 'barbell_bench_press', order: 0, targetSets: 4, repMin: 6, repMax: 8, restSeconds: 150 },
        { exerciseId: 'cable_seated_row', order: 1, targetSets: 3, repMin: 8, repMax: 12, restSeconds: 120 },
      ],
    })
    tx.objectStore('routines').put({
      id: 'r_lower',
      name: 'Lower A',
      isTemplate: false,
      scheduleDays: lowerDays,
      slots: [
        { exerciseId: 'barbell_back_squat', order: 0, targetSets: 4, repMin: 6, repMax: 8, restSeconds: 180 },
        { exerciseId: 'barbell_romanian_deadlift', order: 1, targetSets: 3, repMin: 8, repMax: 10, restSeconds: 150 },
      ],
    })
    tx.objectStore('sessions').put({
      id: 'sess_bench_recent',
      startedAt: benchAt,
      completedAt: benchAt,
      routineId: 'r_upper',
      routineSnapshotName: 'Upper A',
      isOffDayFrozen: false,
      notes: '',
      source: 'live',
    })
    for (let i = 0; i < 4; i++) {
      tx.objectStore('loggedSets').put({
        id: `set_bench_${i}`,
        sessionId: 'sess_bench_recent',
        exerciseId: 'barbell_bench_press',
        repRangeKey: '6-8',
        setOrder: i + 1,
        setType: 'working',
        weightKg: 84,
        displayWeight: 185,
        loggedUnit: 'lb',
        reps: 8,
        isOffDayFrozen: false,
        completedAt: benchAt,
      })
    }
    tx.objectStore('settings').put({ key: 'completedWorkoutsCount', value: 1 })
    await new Promise<void>((res, rej) => {
      tx.oncomplete = () => res()
      tx.onerror = () => rej(tx.error)
    })
  }, opts)
}

test.describe('Rest-day anatomical recovery view & training-day muscle spacing', () => {
  test('Rest day shows front/back anatomical figure, weekly workouts, and sleep/protein/next-up recovery briefing', async ({
    page,
  }) => {
    await openApp(page)
    await seedPlanAndSessions(page, { scheduleToday: 'rest', benchHoursAgo: 4 })
    await page.reload()

    await expect(page.locator('#session-title')).toHaveText('Rest day')
    const bodyCard = page.getByTestId('rest-day-body-map')
    await expect(bodyCard).toBeVisible()
    await expect(bodyCard).toContainText('Muscles this week')
    await expect(bodyCard).toContainText('Chest')

    const workoutsCard = page.getByTestId('rest-day-week-workouts')
    await expect(workoutsCard).toBeVisible()
    await expect(workoutsCard).toContainText('Upper A')
    await expect(workoutsCard).toContainText('4 sets')

    const briefing = page.getByTestId('rest-day-briefing')
    await expect(briefing).toBeVisible()
    await expect(briefing).toContainText(/Sleep/i)
    await expect(briefing).toContainText(/Food and protein/i)
    await expect(briefing).toContainText(/130 to 180 g/i)
    await expect(briefing).toContainText(/Rest day habits/i)
    await expect(briefing).toContainText(/Next workout/i)
    await expect(briefing).toContainText(/chest/i)
    await expect(briefing).toContainText(/Lower A/i)
    expect(await briefing.innerText()).not.toMatch(/[—–]/)

    const sources = page.getByTestId('rest-day-research-sources')
    await sources.locator('summary').click()
    await expect(sources).toContainText(/Morton et al\. \(2018\)/)
    await expect(sources).toContainText(/Knowles et al\. \(2018\)/)
  })

  test('Training day explains why recently worked chest is skipped for recovery on Lower A', async ({ page }) => {
    await openApp(page)
    await seedPlanAndSessions(page, { scheduleToday: 'lower', benchHoursAgo: 26 })
    await page.reload()

    await expect(page.locator('#session-title')).toHaveText('Lower A')
    const note = page.getByTestId('training-recovery-note')
    await expect(note).toBeVisible()
    await expect(note).toHaveAttribute('data-recovery-kind', 'protected')
    await expect(note).toContainText(/Barbell bench press/)
    await expect(note).toContainText(/chest/i)
    await expect(note).toContainText(/quads/i)
    await expect(note).toContainText(/rebuild|recover/i)
    expect(await note.innerText()).not.toMatch(/[—–]/)
  })

  test('Training day flags recovery overlap on Upper A and opens Build Fresh in 1 tap', async ({ page }) => {
    await openApp(page)
    await seedPlanAndSessions(page, { scheduleToday: 'upper', benchHoursAgo: 12 })
    await page.reload()

    await expect(page.locator('#session-title')).toHaveText('Upper A')
    const note = page.getByTestId('training-recovery-note')
    await expect(note).toBeVisible()
    await expect(note).toHaveAttribute('data-recovery-kind', 'overlap')
    await expect(note).toContainText(/chest/i)
    expect(await note.innerText()).not.toMatch(/[—–]/)

    await page.getByTestId('recovery-build-fresh-btn').click()
    const buildDialog = page.getByRole('dialog', { name: "Today's workout" })
    await expect(buildDialog).toBeVisible()
    await expect(buildDialog.getByRole('button', { name: 'Build fresh' })).toHaveAttribute('aria-pressed', 'true')
    await expect(buildDialog.getByRole('button', { name: 'Fresh muscles' })).toHaveAttribute('aria-pressed', 'true')
  })
})
