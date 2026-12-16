import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name })

async function acceptClickwrapIfOpen(page: Page) {
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await gate.waitFor({ state: 'visible', timeout: 2500 }).catch(() => {})
  if (await gate.isVisible().catch(() => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(gate).toBeHidden()
  }
}

async function seedBenchState(page: Page, lb: number) {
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
      id: 'seed-effort-session',
      routineId: null,
      routineSnapshotName: 'Upper A',
      startedAt: now,
      completedAt: now,
      isOffDayFrozen: false,
      notes: '',
      source: 'live',
    })
    tx.objectStore('loggedSets').put({
      id: 'seed-effort-set-1',
      sessionId: 'seed-effort-session',
      exerciseId: 'barbell_bench_press',
      repRangeKey: '6-8',
      setOrder: 1,
      setType: 'working',
      weightKg,
      displayWeight: weight,
      loggedUnit: 'lb',
      reps: 7,
      isOffDayFrozen: false,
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
      lastEvaluatedSessionId: 'seed-effort-session',
      reasonSummary: `Staying at ${weight} lb.`,
    })
    await new Promise((res, rej) => {
      tx.oncomplete = res
      tx.onerror = () => rej(tx.error)
    })
    idb.close()
  }, lb)
}

test('RestTimerDock shows optional Reps left on working Set 1, toggles, persists across reload, and has zero overflow at 390x844', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await page.setViewportSize({ width: 390, height: 844 })
  await openApp(page)

  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()

  // Active Set 1: no effort selector above the fold before logging.
  await expect(live.getByTestId('rest-effort-row')).toHaveCount(0)

  // Log working Set 1 -> RestTimerDock opens with optional "Reps left" (0, 1, 2, 3+) and ZERO RPE/RIR text.
  await live.getByRole('button', { name: 'Log set 1' }).click()
  const rest = live.getByRole('region', { name: 'Rest timer' })
  await expect(rest).toBeVisible()
  await expect(rest.getByTestId('rest-effort-row')).toBeVisible()
  await expect(rest).toContainText('Reps left')
  await expect(rest).not.toContainText(/\b(?:RPE|RIR)\b/i)

  const group = rest.getByRole('group', { name: 'Reps left on last set' })
  const btn0 = group.getByRole('button', { name: '0', exact: true })
  const btn1 = group.getByRole('button', { name: '1', exact: true })
  const btn2 = group.getByRole('button', { name: '2', exact: true })
  const btn3 = group.getByRole('button', { name: '3+', exact: true })
  await expect(btn0).toHaveAttribute('aria-pressed', 'false')
  await expect(btn1).toHaveAttribute('aria-pressed', 'false')
  await expect(btn2).toHaveAttribute('aria-pressed', 'false')
  await expect(btn3).toHaveAttribute('aria-pressed', 'false')

  // Zero horizontal overflow at 390x844.
  const overflow = await live.evaluate((el) => el.scrollWidth > el.clientWidth + 1)
  expect(overflow).toBe(false)

  // Rate 0 -> toggle off -> rate 0 again.
  await btn0.click()
  await expect(btn0).toHaveAttribute('aria-pressed', 'true')
  await expect(live.getByTestId('set-effort-chip').first()).toHaveText('0 left')

  await btn0.click()
  await expect(btn0).toHaveAttribute('aria-pressed', 'false')
  await expect(live.getByTestId('set-effort-chip')).toHaveCount(0)

  await btn0.click()
  await expect(btn0).toHaveAttribute('aria-pressed', 'true')
  await expect(live.getByTestId('set-effort-chip').first()).toHaveText('0 left')

  // Reload and resume workout -> 0 left persists on completed Set 1 and in RestTimerDock.
  await page.reload()
  const resumed = page.getByRole('dialog', { name: 'Upper A' })
  await resumed.waitFor({ state: 'visible', timeout: 2500 }).catch(() => {})
  if (!(await resumed.isVisible())) {
    await page.getByRole('button', { name: /Resume workout/ }).click()
  }
  await expect(resumed).toBeVisible()
  await expect(resumed.getByTestId('set-effort-chip').first()).toHaveText('0 left')
  await expect(
    resumed.getByRole('group', { name: 'Reps left on last set' }).getByRole('button', { name: '0', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(resumed).not.toContainText(/\b(?:RPE|RIR)\b/i)

  expect(errors).toEqual([])
})

test('logging a warm-up set does NOT show Reps left in RestTimerDock', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openApp(page)
  await seedBenchState(page, 185)
  await page.reload()

  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()

  // Bench at 185 lb has warm-ups generated by Commercial Gym.
  await live.getByRole('button', { name: 'Log warm-up' }).click()
  const rest = live.getByRole('region', { name: 'Rest timer' })
  await expect(rest).toBeVisible()
  await expect(rest.getByTestId('rest-effort-row')).toHaveCount(0)
  await expect(rest).not.toContainText('Reps left')
})

test('0 left at rep ceiling holds weight with plain reason (vs 2 left progressing), and Log SessionSheet displays & edits effort', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openApp(page)
  // Turn off Auto warm-up sets so we log just the 3 working sets cleanly.
  await page.getByRole('button', { name: /Commercial Gym/ }).click()
  const gyms = page.getByRole('dialog', { name: 'Gyms' })
  await gyms.getByRole('button', { name: 'Edit Commercial Gym' }).click()
  const editor = page.getByRole('dialog', { name: 'Commercial Gym' })
  await editor.getByRole('switch', { name: /Auto warm-up sets/ }).click()
  await acceptClickwrapIfOpen(page)
  await editor.getByRole('button', { name: 'Close' }).click()
  await gyms.getByRole('button', { name: 'Close' }).click()

  await seedBenchState(page, 180)
  await page.reload()

  // Session 1: complete all 3 working bench sets at rep ceiling (8, 8, 8) and rate Set 3 as "0" reps left -> holds at 180 lb.
  await page.getByRole('button', { name: 'Start workout' }).click()
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()

  for (let s = 1; s <= 3; s++) {
    // Rep range is 6-8; prefill starts at 6 -> tap +1 rep twice to reach 8.
    await live.getByRole('button', { name: 'One rep more' }).click()
    await live.getByRole('button', { name: 'One rep more' }).click()
    await live.getByRole('button', { name: `Log set ${s}` }).click()
    const rest = live.getByRole('region', { name: 'Rest timer' })
    await expect(rest).toBeVisible()
    if (s === 3) {
      await rest.getByRole('group', { name: 'Reps left on last set' }).getByRole('button', { name: '0', exact: true }).click()
      await expect(
        rest.getByRole('group', { name: 'Reps left on last set' }).getByRole('button', { name: '0', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true')
    }
  }

  // Finish early after bench's 3 sets.
  await live.getByRole('button', { name: /Finish early/ }).click()
  await expect(live).toBeHidden()

  // Start next session -> Bench holds at 180 lb with clear "0 reps left" reason.
  await page.getByRole('button', { name: 'Start workout' }).click()
  const nextLive = page.getByRole('dialog', { name: 'Upper A' })
  await expect(nextLive).toBeVisible()
  await expect(nextLive.getByRole('button', { name: /Weight: 180 lb/ })).toBeVisible()
  await expect(nextLive).toContainText('You hit the reps with 0 reps left — staying at 180 lb until it feels steadier.')

  // Now complete all 3 bench sets at 8 reps with "2" reps left on Set 3 -> advances to 185 lb.
  for (let s = 1; s <= 3; s++) {
    await nextLive.getByRole('button', { name: 'One rep more' }).click()
    await nextLive.getByRole('button', { name: 'One rep more' }).click()
    await nextLive.getByRole('button', { name: `Log set ${s}` }).click()
    const rest = nextLive.getByRole('region', { name: 'Rest timer' })
    await expect(rest).toBeVisible()
    if (s === 3) {
      await rest.getByRole('group', { name: 'Reps left on last set' }).getByRole('button', { name: '2', exact: true }).click()
    }
  }
  await nextLive.getByRole('button', { name: /Finish early/ }).click()
  await expect(nextLive).toBeHidden()

  // Next workout now targets 185 lb!
  await page.getByRole('button', { name: 'Start workout' }).click()
  const thirdLive = page.getByRole('dialog', { name: 'Upper A' })
  await expect(thirdLive).toBeVisible()
  await expect(thirdLive.getByRole('button', { name: /Weight: 185 lb/ })).toBeVisible()
  // Close untouched session cleanly.
  await thirdLive.getByRole('button', { name: 'Close' }).click()
  await expect(thirdLive).toBeHidden()

  // Open Log tab -> open Session 1 (with 0 left on Set 3) -> verify "0 left" pill and edit to "2 left".
  await tab(page, 'Log').click()
  const sessionButtons = page.getByRole('button', { name: /Upper A/ })
  // Second Upper A in newest-first list is Session 1 (the one with 0 left).
  await sessionButtons.nth(1).click()
  const sheet = page.getByRole('dialog', { name: 'Upper A' })
  await expect(sheet).toBeVisible()
  await expect(sheet.getByTestId('log-effort-chip')).toHaveText('0 left')
  await expect(sheet).not.toContainText(/\b(?:RPE|RIR)\b/i)

  const sheetOverflow = await sheet.evaluate((el) => el.scrollWidth > el.clientWidth + 1)
  expect(sheetOverflow).toBe(false)

  await sheet.getByRole('button', { name: 'Edit set 3' }).click()
  const editorCard = sheet.getByTestId('set-editor-card')
  await expect(editorCard).toBeVisible()
  await expect(editorCard).toContainText('Editing Set 3')
  await expect(editorCard).toContainText('5 lb steps')
  const editGroup = sheet.getByRole('group', { name: 'Reps left' })
  await expect(editGroup.getByRole('button', { name: '0', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await editGroup.getByRole('button', { name: '2', exact: true }).click()
  await expect(editGroup.getByRole('button', { name: '2', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await sheet.getByRole('button', { name: 'Save', exact: true }).click()

  await expect(sheet.getByTestId('log-effort-chip')).toHaveText('2 left')
})
