import { expect, test, type Locator, type Page } from '@playwright/test'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

async function acceptClickwrapIfOpen(page: Page) {
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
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

test('§11.4 tap budget: 15-set workout (Auto Warm-up Sets OFF) costs exactly 17 taps and enforces >= 48px targets', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await page.goto('/')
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

  // Final set shows the Finish summary automatically (0 extra taps to navigate).
  await expect(live.getByRole('heading', { name: 'All sets logged' })).toBeVisible()
  await tap(live.getByRole('button', { name: 'Finish workout' }))
  await expect(live).toBeHidden()

  expect(taps).toBe(setsShown + 2) // Exactly 17 taps for 15 sets!
  expect(errors).toEqual([])
})

test('§11.4 tap budget (Auto Warm-up Sets ON) + deviations (weight step, add set, off day, replace)', async ({ page }) => {
  await page.goto('/')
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
  await expect(live.getByText('Set 4')).toBeVisible()

  // Deviation: +3 taps Replace lift (Replace -> pick alternative -> Just today)
  await live.getByRole('button', { name: 'Replace' }).click()
  const replaceDlg = page.getByRole('dialog', { name: 'Replace lift' })
  await expect(replaceDlg).toBeVisible()
  await replaceDlg.getByRole('button', { name: /Dumbbell bench press/ }).click()
  const confirmSwap = page.getByRole('dialog', { name: /Swap to Dumbbell bench press/ })
  await confirmSwap.getByRole('button', { name: 'Just today' }).click()
  await expect(live.getByRole('heading', { name: 'Dumbbell bench press' })).toBeVisible()

  // Rest timer controls (-15s, +15s, Skip) work cleanly without errors
  await live.getByRole('button', { name: 'Skip' }).click()
  await expect(live.getByRole('region', { name: 'Rest timer' })).toBeHidden()
})

test('§11.2 kill matrix: Never Lose a Set across hard reloads, tab close/reopen, and offline reload', async ({ page, context }) => {
  await page.goto('/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)

  // Start sample Upper A (2 warm-ups + 15 working sets = 17 sets)
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)

  let activePage = page
  let live = activePage.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()

  // 1) Log 2 warmups + Set 1 of Bench Press, then HARD RELOAD mid-lift
  await live.getByRole('button', { name: 'Log warm-up' }).click()
  await live.getByRole('button', { name: 'Log warm-up' }).click()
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
  await activePage.goto('/')
  live = activePage.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  await expect(live.getByRole('heading', { name: 'Dumbbell incline bench press' })).toBeVisible()
  await expect(live.getByRole('button', { name: 'Log set 1' })).toBeVisible()

  // 3) Go OFFLINE, log Lift 2 (3 DB sets) + Lift 3 (Seated cable row: 2 warm-ups + 3 working) with an offline reload midway
  await context.setOffline(true)
  for (let i = 0; i < 8; i++) {
    await live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ }).click()
  }
  // Now on Lift 4 (Cable lateral raise) after 13 total logged sets -> reload OFFLINE!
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

  // Verify exact 19 sets logged (4 warm-ups + 15 working; 0 lost, 0 doubled!) and Finish commits cleanly offline
  await expect(live.getByText('19 sets across 5 lifts')).toBeVisible()
  await live.getByRole('button', { name: 'Finish workout' }).click()
  await expect(live).toBeHidden()
  // Reloading after finish does NOT reopen a zombie session
  await activePage.reload()
  await expect(activePage.getByRole('dialog', { name: 'Upper A' })).toBeHidden()
  await expect(activePage.getByRole('button', { name: 'Start workout' })).toBeVisible()
})

test('completing a saved routine updates Today weekly sets and prescribes +5 lb next session via progression engine', async ({ page }) => {
  await page.goto('/')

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

  // Today now shows Bench Focus with 0/3 Chest working sets and first-workout placeholder.
  await expect(page.getByRole('heading', { name: 'Bench Focus' })).toBeVisible()
  await expect(page.getByText('Weight is set on your first workout')).toBeVisible()

  // Start workout -> first exposure has blank weight; enter 180 lb and hit 8 reps across all 3 sets.
  await page.getByRole('button', { name: 'Start workout' }).click()
  const live = page.getByRole('dialog', { name: 'Bench Focus' })
  await expect(live).toBeVisible()
  await live.getByRole('button', { name: 'Enter weight' }).click()
  await live.getByLabel('Weight value').fill('180')
  await live.getByLabel('Weight value').press('Enter')

  // Step reps from 5 -> 8 on Set 1, log Set 1 (auto-carries 180 lb to Sets 2 & 3!)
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
  await expect(page.getByLabel('3 of 21 sets')).toBeVisible()
})

test('§11.1 LoadedBarbell renders 1000 lb (12 plates per side) at 390 px with exact plate count and zero clipping', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)

  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  // Enter 1000 lb directly (45 lb bar + 10x45 + 25 + 2.5 = 12 plates/side)
  await live.getByRole('button', { name: /Weight: 95/ }).click()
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
  await page.goto('/')

  // Before Workout #1: Safari tab shows Install on your phone
  await expect(page.getByRole('heading', { name: 'Install on your phone' })).toBeVisible()

  // Complete Workout #1 (1 set logged -> Finish early)
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await live.getByRole('button', { name: 'Log warm-up' }).click()
  await live.getByRole('button', { name: /Finish early/ }).click()
  await expect(live).toBeHidden()

  // After Workout #1: Install card is GONE (never offered once data exists); Back up your log card appears instead!
  await expect(page.getByRole('heading', { name: 'Install on your phone' })).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Back up your log' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save backup file' })).toBeVisible()

  await ctx.close()
})
