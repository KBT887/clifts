import { expect, test, type Locator, type Page } from '@playwright/test'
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

async function setTheme(page: Page, label: 'Dark' | 'Light') {
  await page.getByRole('button', { name: 'Settings' }).click()
  const dlg = page.getByRole('dialog', { name: 'Settings' })
  await expect(dlg).toBeVisible()
  await dlg.getByRole('group', { name: 'Theme' }).getByRole('button', { name: label, exact: true }).click()
  await dlg.getByRole('button', { name: 'Close' }).click()
  await expect(dlg).toBeHidden()
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe(label.toLowerCase())
}

async function assertNoHorizontalOverflow(page: Page, container?: Locator) {
  const docOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
  expect(docOverflow).toBe(false)
  if (container) {
    const boxOverflow = await container.evaluate((el) => el.scrollWidth > el.clientWidth + 1)
    expect(boxOverflow).toBe(false)
  }
}

/** Seeds a routine scheduled for today + saved ProgressionState targets for bench (200 lb) and incline DB (50 lb). */
async function seedPlannedRoutineAndTargets(page: Page) {
  await page.evaluate(async () => {
    const req = indexedDB.open('CLiftsDB')
    const idb = await new Promise<IDBDatabase>((res, rej) => {
      req.onsuccess = () => res(req.result)
      req.onerror = () => rej(req.error)
    })
    const todayIdx = (new Date().getDay() + 6) % 7
    const tx = idb.transaction(['routines', 'progressionState'], 'readwrite')
    tx.objectStore('routines').put({
      id: 'rt_block_test',
      name: 'Upper A',
      isTemplate: false,
      scheduleDays: [todayIdx],
      slots: [
        { exerciseId: 'barbell_bench_press', order: 0, targetSets: 4, repMin: 6, repMax: 8, restSeconds: 120 },
        { exerciseId: 'dumbbell_incline_bench_press', order: 1, targetSets: 3, repMin: 8, repMax: 12, restSeconds: 90 },
      ],
    })
    tx.objectStore('progressionState').put({
      stateKey: 'barbell_bench_press::6-8',
      exerciseId: 'barbell_bench_press',
      repRangeKey: '6-8',
      currentTargetWeightKg: 90.72,
      currentTargetDisplayWeight: 200,
      currentUnit: 'lb',
      consecutiveMissCount: 0,
      pendingResetConfirm: false,
      tempRepMaxBonus: 0,
      lastEvaluatedSessionId: null,
      reasonSummary: 'Hit 8, 8, 8, 8 last time, so +5 lb.',
    })
    tx.objectStore('progressionState').put({
      stateKey: 'dumbbell_incline_bench_press::8-12',
      exerciseId: 'dumbbell_incline_bench_press',
      repRangeKey: '8-12',
      currentTargetWeightKg: 22.68,
      currentTargetDisplayWeight: 50,
      currentUnit: 'lb',
      consecutiveMissCount: 0,
      pendingResetConfirm: false,
      tempRepMaxBonus: 0,
      lastEvaluatedSessionId: null,
      reasonSummary: 'Got 10, 10, 10 at 50 lb ea.',
    })
    await new Promise((res, rej) => {
      tx.oncomplete = res
      tx.onerror = () => rej(tx.error)
    })
    idb.close()
  })
}

test('Training blocks: 4-week block, Take easy week now, Live & Log badges, progression freeze, skip & end block (Dark & Light 390x844)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)
  await seedPlannedRoutineAndTargets(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Upper A' })).toBeVisible()

  // Default Off state: zero training-block clutter, full 4x6-8 @ 200 lb & 3x8-12 @ 50 lb.
  await expect(page.getByTestId('today-block-chip')).toHaveCount(0)
  await expect(page.getByTestId('today-easy-week-banner')).toHaveCount(0)
  const facts = page.locator('.v32-meta').first()
  const factsBoxOff = await facts.boundingBox()
  expect(factsBoxOff).not.toBeNull()
  const benchRow = page.getByRole('button', { name: /Barbell bench press/ })
  const dbRow = page.getByRole('button', { name: /Dumbbell incline bench press/ })
  await expect(benchRow).toContainText('4 × 6–8')
  await expect(benchRow).toContainText('200')
  await expect(benchRow.getByTestId('lift-easy-label')).toHaveCount(0)
  await expect(dbRow).toContainText('3 × 8–12')
  await expect(dbRow).toContainText('50')
  await expect(dbRow.getByTestId('lift-easy-label')).toHaveCount(0)

  // 1) Open Week plan and start a 4-week block -> Today shows Week 1 of 4 chip with zero extra height.
  await page.getByRole('button', { name: 'Swap' }).click()
  const planner = page.getByRole('dialog', { name: 'Week plan' })
  await expect(planner).toBeVisible()
  const card = planner.getByTestId('training-block-card')
  await expect(card).toContainText('Training block')
  await card.getByRole('button', { name: /4 weeks/ }).click()
  await expect(card).toContainText('Block 1 · Week 1 of 4')
  await expect(card.getByTestId('training-block-status')).toHaveText('Build')
  await assertNoHorizontalOverflow(page, planner)
  await planner.getByRole('button', { name: 'Close' }).click()
  await expect(planner).toBeHidden()

  const blockChip = page.getByTestId('today-block-chip')
  await expect(blockChip).toHaveText('Week 1 of 4')
  await expect(page.getByTestId('today-easy-week-banner')).toHaveCount(0)
  const factsBoxBuild = await facts.boundingBox()
  expect(Math.abs(factsBoxBuild!.height - factsBoxOff!.height)).toBeLessThanOrEqual(1)
  await assertNoHorizontalOverflow(page)

  // 2) Tap Week 1 of 4 chip -> click Take easy week now -> Today shows Week 1 of 4 · Easy week + banner + lightened weights & trimmed sets.
  await blockChip.click()
  await expect(planner).toBeVisible()
  await card.getByRole('button', { name: 'Take easy week now' }).click()
  await expect(card.getByTestId('training-block-status')).toHaveText('Easy week')
  await assertNoHorizontalOverflow(page, planner)
  await planner.getByRole('button', { name: 'Close' }).click()
  await expect(planner).toBeHidden()

  await expect(blockChip).toHaveText('Week 1 of 4 · Easy week')
  await expect(page.getByTestId('today-easy-week-banner')).toContainText('Easy week. Lighter weights (~85%) and one fewer set.')
  await expect(benchRow).toContainText('3 × 6–8')
  await expect(benchRow).toContainText('170')
  await expect(benchRow.getByTestId('lift-easy-label')).toHaveText('~85% easy')
  await expect(dbRow).toContainText('2 × 8–12')
  await expect(dbRow).toContainText('40')
  await expect(dbRow.getByTestId('lift-easy-label')).toHaveText('~85% easy')
  await assertNoHorizontalOverflow(page)

  // Check Light theme overflow on Today & Planner too.
  await setTheme(page, 'Light')
  await assertNoHorizontalOverflow(page)
  await blockChip.click()
  await expect(planner).toBeVisible()
  await assertNoHorizontalOverflow(page, planner)
  await planner.getByRole('button', { name: 'Close' }).click()
  await setTheme(page, 'Dark')

  // 3) Start & finish the easy-week workout -> Live header shows Easy week badge, session logs cleanly with Easy week badge in Log.
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  await expect(live.getByTestId('live-easy-week-badge')).toHaveText('Easy week')
  await assertNoHorizontalOverflow(page, live)

  // Log all 7 sets (2 warmups + 3 working bench + 2 working incline DB — trimmed from 4 & 3).
  for (let i = 0; i < 7; i++) {
    const logBtn = live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ })
    await expect(logBtn).toBeVisible()
    await logBtn.click()
  }
  const finishBtn = live.getByRole('button', { name: 'Finish workout' })
  await expect(finishBtn).toBeEnabled({ timeout: 3000 })
  await finishBtn.click()
  await expect(live).toBeHidden()

  // Dismiss post-workout sheet if present.
  const postDone = page.getByRole('button', { name: /Done|Not now|Close/ }).first()
  if (await postDone.isVisible({ timeout: 500 }).catch(() => false)) {
    const dlg = page.locator('dialog[open]')
    if ((await dlg.count()) > 0) {
      await dlg.first().getByRole('button', { name: 'Close' }).click().catch(() => {})
    }
  }

  // Verify Log row & SessionSheet show Easy week badge.
  await tab(page, 'Log').click()
  await expect(page.getByRole('heading', { name: 'Log' })).toBeVisible()
  await expect(page.getByTestId('log-easy-week-badge').first()).toHaveText('Easy week')
  await page.getByRole('button', { name: /Upper A/ }).first().click()
  const sessionSheet = page.getByRole('dialog', { name: 'Upper A' })
  await expect(sessionSheet).toBeVisible()
  await expect(sessionSheet.getByTestId('session-easy-week-badge')).toHaveText('Easy week')
  await sessionSheet.getByRole('button', { name: 'Close' }).click()
  await expect(sessionSheet).toBeHidden()

  // 4) Return to Today, skip easy week -> Today returns to full saved target weights & sets (progression preserved!).
  await tab(page, 'Workout').click()
  await blockChip.click()
  await expect(planner).toBeVisible()
  await card.getByRole('button', { name: 'Skip easy week' }).click()
  await expect(card.getByTestId('training-block-status')).toHaveText('Build')
  await planner.getByRole('button', { name: 'Close' }).click()

  await expect(blockChip).toHaveText('Week 1 of 4')
  await expect(page.getByTestId('today-easy-week-banner')).toHaveCount(0)
  await expect(benchRow).toContainText('4 × 6–8')
  await expect(benchRow).toContainText('200')
  await expect(benchRow.getByTestId('lift-easy-label')).toHaveCount(0)
  await expect(dbRow).toContainText('3 × 8–12')
  await expect(dbRow).toContainText('50')
  await expect(dbRow.getByTestId('lift-easy-label')).toHaveCount(0)

  // 5) End the block -> asks confirmation first, then removes chip cleanly.
  await blockChip.click()
  await expect(planner).toBeVisible()
  await card.getByRole('button', { name: 'End block' }).click()
  const endConfirm = card.getByTestId('training-block-end-confirm')
  await expect(endConfirm).toBeVisible()
  await endConfirm.getByRole('button', { name: 'End block' }).click()
  await expect(card.getByRole('button', { name: /4 weeks/ })).toBeVisible()
  await planner.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByTestId('today-block-chip')).toHaveCount(0)

  expect(errors).toEqual([])
})
