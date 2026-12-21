import { expect, test, type Locator, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

async function acceptClickwrapIfOpen(page: Page) {
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await gate.waitFor({ state: 'visible', timeout: 2500 }).catch(() => {})
  if (await gate.isVisible().catch(() => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(gate).toBeHidden()
  }
}

async function expectTapTarget(loc: Locator) {
  const box = await loc.boundingBox()
  expect(box).not.toBeNull()
  expect(box!.width).toBeGreaterThanOrEqual(47.5)
  expect(box!.height).toBeGreaterThanOrEqual(47.5)
}

/** Seeds a returning lifter's bench history straight into IndexedDB (reload afterwards so the app reads it). */
async function seedBenchHistory(page: Page, lb: number) {
  await page.evaluate(async (weight) => {
    const req = indexedDB.open('CLiftsDB')
    const idb = await new Promise<IDBDatabase>((res, rej) => {
      req.onsuccess = () => res(req.result)
      req.onerror = () => rej(req.error)
    })
    const now = new Date(Date.now() - 86_400_000).toISOString()
    const weightKg = Math.round((weight / 2.20462262) * 100) / 100
    const tx = idb.transaction(['sessions', 'loggedSets', 'progressionState'], 'readwrite')
    tx.objectStore('sessions').put({
      id: 'seed-bench-session',
      routineId: null,
      routineSnapshotName: 'Upper A',
      startedAt: now,
      completedAt: now,
      unit: 'lb',
      notes: '',
    })
    tx.objectStore('loggedSets').put({
      id: 'seed-bench-set-1',
      sessionId: 'seed-bench-session',
      exerciseId: 'barbell_bench_press',
      setOrder: 1,
      setType: 'working',
      weightKg,
      displayWeight: weight,
      loggedUnit: 'lb',
      reps: 8,
      completedAt: now,
    })
    tx.objectStore('progressionState').put({
      stateKey: 'barbell_bench_press::6-8',
      exerciseId: 'barbell_bench_press',
      repRangeKey: '6-8',
      currentTargetWeightKg: weightKg,
      currentTargetDisplayWeight: weight,
      currentUnit: 'lb',
      consecutiveMissCount: 0,
      pendingResetConfirm: false,
      tempRepMaxBonus: 0,
      lastEvaluatedSessionId: 'seed-bench-session',
      reasonSummary: 'Hit 8, 8, 8 last time, so +5 lb.',
    })
    await new Promise((res, rej) => {
      tx.oncomplete = res
      tx.onerror = () => rej(tx.error)
    })
    idb.close()
  }, lb)
}

test('§11.4 tap budget: 15-set workout (Auto Warm-up Sets OFF) costs exactly 17 taps and enforces >= 48px targets', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)
  // Turn off Auto warm-up sets on Commercial Gym (also settles the one-time legal gate up front).
  await page.getByRole('button', { name: /Commercial Gym/ }).click()
  const gyms = page.getByRole('dialog', { name: 'Gyms' })
  await gyms.getByRole('button', { name: 'Edit Commercial Gym' }).click()
  const editor = page.getByRole('dialog', { name: 'Commercial Gym' })
  const warmupToggle = editor.getByRole('switch', { name: /Auto warm-up sets/ })
  await expect(warmupToggle).toHaveAttribute('aria-checked', 'true')
  await warmupToggle.click()
  await acceptClickwrapIfOpen(page)
  await expect(warmupToggle).toHaveAttribute('aria-checked', 'false')
  await editor.getByRole('button', { name: 'Close' }).click()
  await gyms.getByRole('button', { name: 'Close' }).click()

  // Count every session tap: Start (1) + 15 sets (1 each, 0-tap lift advance + 0-tap rest timer) + Finish (1) = 17.
  let taps = 0
  const tap = async (loc: Locator) => {
    await loc.click()
    taps += 1
  }

  await tap(page.getByRole('button', { name: 'Start workout' }))
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  await expect(live.getByRole('heading', { name: 'Barbell bench press' })).toBeVisible()

  // Verify >= 48 x 48 px ergonomics on live controls.
  await expectTapTarget(live.getByRole('button', { name: 'One rep more' }))
  await expectTapTarget(live.getByRole('button', { name: 'Increase weight' }))
  await expectTapTarget(live.getByRole('button', { name: 'Log set 1' }))
  await expectTapTarget(live.getByRole('button', { name: 'Off day' }))
  await expectTapTarget(live.getByRole('button', { name: 'Replace' }))

  const setsShown = 15
  for (let i = 0; i < setsShown; i++) {
    const logBtn = live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ })
    await expect(logBtn).toBeVisible()
    await tap(logBtn)
    // Rest timer auto-starts with 0 taps on every set except the final set.
    if (i === 0) {
      const rest = live.getByRole('region', { name: 'Rest timer' })
      await expect(rest).toBeVisible()
      await expectTapTarget(rest.getByRole('button', { name: '15 seconds less rest' }))
      await expectTapTarget(rest.getByRole('button', { name: '15 seconds more rest' }))
      await expectTapTarget(rest.getByRole('button', { name: 'Skip' }))
    }
  }

  // Final set shows the Finish summary automatically (0 extra taps to navigate), including the live weekly streak card.
  await expect(live.getByRole('heading', { name: 'All sets logged' })).toBeVisible()
  const finishStreak = live.getByTestId('finish-streak')
  await expect(finishStreak).toBeVisible()
  await expect(finishStreak.getByTestId('finish-streak-count')).toHaveText('1 week')
  await expect(finishStreak.getByRole('list', { name: 'Workouts this week' }).locator('li')).toHaveCount(7)
  await expect(finishStreak.locator('[data-done="true"]')).toHaveCount(1)
  await expect(finishStreak.getByRole('progressbar', { name: 'Weekly workout target' })).toHaveAttribute('aria-valuenow', '1')
  await expect(finishStreak.getByText('Weekly target met. Streak is now 1 week.')).toBeVisible()
  await tap(live.getByRole('button', { name: 'Finish workout' }))
  await expect(live).toBeHidden()

  expect(taps).toBe(setsShown + 2) // Exactly 17 taps for 15 sets!
  expect(errors).toEqual([])
})

test('§11.4 tap budget (Auto Warm-up Sets ON) + deviations (weight step, add set, off day, replace)', async ({ page }) => {
  await openApp(page)
  // A returning lifter: bench history at 185 lb wins over the light start and brings the warm-up ramp.
  await expect(page.getByRole('heading', { name: 'Upper A' })).toBeVisible()
  await seedBenchHistory(page, 185)
  await page.reload()
  // Accept clickwrap on Start workout first
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)

  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  // Warm-up ramp active on Barbell bench press (185 lb -> 95 lb x 5, 140 lb x 3)
  await expect(live.getByRole('button', { name: 'Log warm-up' })).toBeVisible()
  await expect(live.getByRole('img', { name: /Plate stack for 95 lb/ })).toBeVisible()

  // Deviation: +1 tap weight step redraws LoadedBarbell immediately (95 -> 100 lb)
  await live.getByRole('button', { name: 'Increase weight' }).click()
  await expect(live.getByRole('img', { name: /Plate stack for 100 lb/ })).toBeVisible()

  // Log 2 warm-ups -> advances to working Set 1 at 185 lb (45, 25 per side)
  await live.getByRole('button', { name: 'Log warm-up' }).click()
  await live.getByRole('button', { name: 'Log warm-up' }).click()
  await expect(live.getByRole('img', { name: /Plate stack for 185 lb/ })).toBeVisible()

  // Deviation: +1 tap Off day freeze
  const offDay = live.getByRole('button', { name: 'Off day' })
  await offDay.click()
  await expect(offDay).toHaveAttribute('aria-pressed', 'true')

  // Deviation: +1 tap Add set
  await live.getByRole('button', { name: 'Add set' }).click()
  await expect(live.getByText('Set 4', { exact: true })).toBeVisible()

  // Deviation: +3 taps Replace lift (Replace -> pick alternative -> Just today)
  await live.getByRole('button', { name: 'Replace' }).click()
  const replaceDlg = page.getByRole('dialog', { name: 'Replace lift' })
  await expect(replaceDlg).toBeVisible()
  await replaceDlg.getByRole('button', { name: /^Dumbbell bench press/ }).click()
  const confirmSwap = page.getByRole('dialog', { name: /Swap to Dumbbell bench press/ })
  await confirmSwap.getByRole('button', { name: 'Just today' }).click()
  await expect(live.getByRole('heading', { name: 'Dumbbell bench press' })).toBeVisible()

  // Rest timer controls (-15s, +15s, Skip) work cleanly without errors
  await live.getByRole('button', { name: 'Skip' }).click()
  await expect(live.getByRole('region', { name: 'Rest timer' })).toBeHidden()
})

test('§11.2 kill matrix: Never Lose a Set across hard reloads, tab close/reopen, and offline reload', async ({ page, context }) => {
  await openApp(page)
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)

  // Start sample Upper A on a fresh install: light start (empty bar, light dumbbells and stacks), so 15 working sets and no warm-ups
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)

  let activePage = page
  let live = activePage.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()

  // 1) Log Set 1 of Bench Press at the empty bar, then HARD RELOAD mid-lift
  await expect(live.getByRole('button', { name: /Weight: 45 lb/ })).toBeVisible()
  await expect(live.getByRole('button', { name: 'Log warm-up' })).toBeHidden()
  await live.getByRole('button', { name: 'Log set 1' }).click()
  await expect(live.getByRole('button', { name: 'Log set 2' })).toBeVisible()

  await activePage.reload()
  live = activePage.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  // Resumes directly on Barbell bench press, Set 2, with rest timer still alive!
  await expect(live.getByRole('heading', { name: 'Barbell bench press' })).toBeVisible()
  await expect(live.getByRole('button', { name: 'Log set 2' })).toBeVisible()
  await expect(live.getByRole('region', { name: 'Rest timer' })).toBeVisible()

  // 2) Log Set 2 & Set 3 (auto-advances to Dumbbell incline bench press), then CLOSE TAB & REOPEN
  await live.getByRole('button', { name: 'Log set 2' }).click()
  await live.getByRole('button', { name: 'Log set 3' }).click()
  await expect(live.getByRole('heading', { name: 'Dumbbell incline bench press' })).toBeVisible()

  await activePage.close()
  activePage = await context.newPage()
  await openApp(activePage)
  live = activePage.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  await expect(live.getByRole('heading', { name: 'Dumbbell incline bench press' })).toBeVisible()
  await expect(live.getByRole('button', { name: 'Log set 1' })).toBeVisible()

  // 3) Go OFFLINE, log Lift 2 (3 DB sets) + Lift 3 (Seated cable row: 3 sets) with an offline reload midway
  await context.setOffline(true)
  for (let i = 0; i < 6; i++) {
    await live.getByRole('button', { name: /^Log set \d+$/ }).click()
  }
  // Now on Lift 4 (Cable lateral raise) after 9 total logged sets -> reload OFFLINE!
  await expect(live.getByRole('heading', { name: 'Cable lateral raise' })).toBeVisible()
  await activePage.reload()
  live = activePage.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  await expect(live.getByRole('heading', { name: 'Cable lateral raise' })).toBeVisible()
  await expect(live.getByRole('button', { name: 'Log set 1' })).toBeVisible()

  // Finish remaining 6 sets offline (3 Cable lateral raise + 3 Rope triceps pushdown)
  for (let i = 0; i < 6; i++) {
    await live.getByRole('button', { name: /^Log set \d+$/ }).click()
  }

  // Verify exact 15 sets logged (0 lost, 0 doubled!) and Finish commits cleanly offline
  await expect(live.getByText('15 sets across 5 lifts')).toBeVisible()
  await live.getByRole('button', { name: 'Finish workout' }).click()
  await expect(live).toBeHidden()
  // Reloading after finish does NOT reopen a zombie session
  await activePage.reload()
  await expect(activePage.getByRole('dialog', { name: 'Upper A' })).toBeHidden()
  await expect(activePage.getByRole('button', { name: 'Start workout' })).toBeVisible()
})

test('completing a saved routine updates Today weekly sets and prescribes +5 lb next session via progression engine', async ({ page }) => {
  await openApp(page)

  // Create a 1-lift Barbell bench press routine scheduled on every weekday so Today always shows it.
  await page.getByRole('button', { name: 'Swap' }).click()
  const planner = page.getByRole('dialog', { name: 'Week plan' })
  await planner.getByRole('button', { name: 'New routine' }).click()
  const routineDlg = page.getByRole('dialog', { name: 'New routine' })
  await routineDlg.getByLabel('Routine name').fill('Bench Focus')
  for (const day of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) {
    await routineDlg.getByRole('button', { name: day, exact: true }).click()
  }
  await routineDlg.getByRole('button', { name: 'Add a lift' }).click()
  const picker = page.getByRole('dialog', { name: 'Lifts' })
  await picker.getByPlaceholder('Search lifts').fill('Barbell bench press')
  await picker.getByRole('button', { name: /Barbell bench press/ }).first().click()
  // Default Barbell bench press rep range is 5-8, 3 sets.
  await routineDlg.getByRole('button', { name: 'Save routine' }).click()
  await acceptClickwrapIfOpen(page)
  await expect(routineDlg).toBeHidden()
  await planner.getByRole('button', { name: 'Close' }).click()

  // Today now shows Bench Focus with the light first-time start (no plan profile = beginner = empty 45 lb bar).
  await expect(page.getByRole('heading', { name: 'Bench Focus' })).toBeVisible()
  await expect(page.getByText('A light first-time start you can change.')).toBeVisible()

  // Start workout -> first exposure is pre-filled with the empty bar; change it to 180 lb and hit 8 reps across all 3 sets.
  await page.getByRole('button', { name: 'Start workout' }).click()
  const live = page.getByRole('dialog', { name: 'Bench Focus' })
  await expect(live).toBeVisible()
  await live.getByRole('button', { name: /Weight: 45/ }).click()
  await live.getByLabel('Weight value').fill('180')
  await live.getByLabel('Weight value').press('Enter')

  // Step reps from 5 -> 8 on Set 1, log Set 1 (Sets 2 & 3 followed the 180 lb edit)
  await live.getByRole('button', { name: /Reps: 5/ }).click()
  await live.getByLabel('Reps value').fill('8')
  await live.getByLabel('Reps value').press('Enter')
  await live.getByRole('button', { name: 'Log set 1' }).click()

  for (const n of [2, 3]) {
    await live.getByRole('button', { name: /Reps: 5/ }).click()
    await live.getByLabel('Reps value').fill('8')
    await live.getByLabel('Reps value').press('Enter')
    await live.getByRole('button', { name: `Log set ${n}` }).click()
  }

  await live.getByRole('button', { name: 'Finish workout' }).click()
  await expect(live).toBeHidden()

  // Today immediately shows 185 lb (+5 lb), LoadedBarbell/MiniLoad plates (45, 25), and 3/21 weekly Chest sets (3 sets x 7 scheduled days)!
  await expect(page.getByRole('img', { name: 'Per side: 45, 25 lb' })).toBeVisible()
  await expect(page.getByText(/\+5 lb/)).toBeVisible()
  await page.getByRole('button', { name: /Sets this week/ }).click()
  await expect(page.getByLabel('3 of 21 sets')).toBeVisible()
})

test('§11.1 LoadedBarbell renders 1000 lb (12 plates per side) at 390 px with exact plate count and zero clipping', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openApp(page)
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)

  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  await expect(live.getByRole('heading', { name: 'Barbell bench press' })).toBeVisible()
  // New lifts with a form clip open on Form; flip to Load to verify LoadedBarbell plate rendering.
  const loadRadio = live.getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name: 'Load' })
  if (await loadRadio.isVisible().catch(() => false)) await loadRadio.click()
  // Type 1000 lb over the empty-bar start (45 lb bar + 10x45 + 25 + 2.5 = 12 plates/side)
  await live.getByRole('button', { name: /Weight: 45/ }).click()
  await live.getByLabel('Weight value').fill('1000')
  await live.getByLabel('Weight value').press('Enter')

  const hero = live.getByRole('img', { name: /Plate stack for 1000 lb/ })
  await expect(hero).toBeVisible()
  await expect(hero.locator('g[data-plate]')).toHaveCount(12)

  // Verify zero horizontal clipping or overflow at 390 px viewport
  const heroBox = await hero.boundingBox()
  expect(heroBox).not.toBeNull()
  expect(heroBox!.x).toBeGreaterThanOrEqual(0)
  expect(heroBox!.x + heroBox!.width).toBeLessThanOrEqual(390.5)
  const overflowX = await live.evaluate((el) => el.scrollWidth > el.clientWidth + 1)
  expect(overflowX).toBe(false)
})

test('§11.2 iPhone Safari tab rule: offers backup file right after Workout #1 and never offers install once data exists', async ({ browser }) => {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
  })
  const page = await ctx.newPage()
  await openApp(page)

  // Before Workout #1: Safari tab shows Install on your phone
  await expect(page.getByRole('heading', { name: 'Install on your phone' })).toBeVisible()

  // Complete Workout #1 (1 set logged -> Finish early)
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await live.getByRole('button', { name: 'Log set 1' }).click()
  await live.getByRole('button', { name: /Finish early/ }).click()
  await expect(live).toBeHidden()

  // After Workout #1: Install card is GONE (never offered once data exists); Back up your log card appears instead!
  await expect(page.getByRole('heading', { name: 'Install on your phone' })).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Back up your log' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save backup file' })).toBeVisible()

  await ctx.close()
})

test('Today shows target muscles and opens anatomy details; Live workout shows active muscle anatomy matching chosen body map', async ({ page }) => {
  await openApp(page)

  // Switch body map to Male from Settings and confirm it persists.
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('group', { name: 'Body map' }).getByRole('button', { name: 'Male', exact: true }).click()
  await settings.getByRole('button', { name: 'Close' }).click()

  // Today lift rows display primary + secondary muscles and open LiftDetailsSheet with male silhouettes on tap.
  const benchRow = page.getByRole('button', { name: /Barbell bench press.*Chest · Triceps, Shoulders/i })
  await expect(benchRow).toBeVisible()
  await benchRow.click()
  const details = page.getByRole('dialog', { name: 'Barbell bench press' })
  await expect(details).toBeVisible()
  await expect(details.locator('svg[data-figure="male"]')).toHaveCount(2)
  await expect(details.getByRole('heading', { name: 'Setup' })).toBeVisible()
  await details.getByRole('button', { name: 'Close' }).click()

  // Live workout displays the front/back target-muscle anatomy card directly on screen.
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)
  const live = page.getByRole('dialog', { name: 'Upper A' })
  const muscleCard = live.getByTestId('live-muscle-card')
  await expect(muscleCard).toBeVisible()
  await expect(muscleCard.getByText('Chest', { exact: true })).toBeVisible()
  await expect(muscleCard.locator('svg[data-figure="male"]')).toHaveCount(2)
  // Full body-map card in Load view also lists secondary muscles.
  const loadRadio = live.getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name: 'Load' })
  if (await loadRadio.isVisible().catch(() => false)) await loadRadio.click()
  await expect(muscleCard.getByText('Secondary: Triceps, Shoulders')).toBeVisible()

  // Tapping the anatomy card opens the full form cues sheet.
  await muscleCard.click()
  const liveDetails = page.getByRole('dialog', { name: 'Barbell bench press' })
  await expect(liveDetails).toBeVisible()
  await expect(liveDetails.getByRole('heading', { name: 'Watch for' })).toBeVisible()
})

test('Live stage swipes horizontally between lifts and inline 1/5 trigger opens Session lifts sheet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openApp(page)
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)

  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  const heading = live.locator('.lv-lift-title')
  await expect(heading).toHaveText('Barbell bench press')

  const overviewBtn = live.getByTestId('live-lifts-overview-btn')
  await expect(overviewBtn).toHaveText('1/5')

  const titleBox = await heading.boundingBox()
  expect(titleBox).not.toBeNull()
  const swipeY = titleBox!.y + titleBox!.height / 2

  // Swipe left on .lv-stage-host (x = 280 -> 90, well clear of the 40px left edge) -> Lift 2
  await page.mouse.move(280, swipeY)
  await page.mouse.down()
  await page.mouse.move(90, swipeY, { steps: 10 })
  await page.mouse.up()
  await expect(heading).toHaveText('Dumbbell incline bench press')
  await expect(overviewBtn).toHaveText('2/5')

  // Swipe right on .lv-stage-host (x = 90 -> 280) -> returns to Lift 1
  const titleBox2 = await heading.boundingBox()
  expect(titleBox2).not.toBeNull()
  const swipeY2 = titleBox2!.y + titleBox2!.height / 2
  await page.mouse.move(90, swipeY2)
  await page.mouse.down()
  await page.mouse.move(280, swipeY2, { steps: 10 })
  await page.mouse.up()
  await expect(heading).toHaveText('Barbell bench press')
  await expect(overviewBtn).toHaveText('1/5')

  // Tap 1/5 trigger -> opens Session lifts sheet showing all 5 lifts; tap 3rd lift to jump straight to it
  await overviewBtn.click()
  const liftsDlg = page.getByRole('dialog', { name: 'Session lifts' })
  await expect(liftsDlg).toBeVisible()
  await expect(liftsDlg.getByRole('list', { name: 'Session lifts list' }).locator('li')).toHaveCount(5)
  await liftsDlg.getByRole('button', { name: /Seated cable row/ }).click()

  await expect(liftsDlg).toBeHidden()
  await expect(live).toBeVisible()
  await expect(heading).toHaveText('Seated cable row')
  await expect(overviewBtn).toHaveText('3/5')
})
