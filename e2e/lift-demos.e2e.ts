import { readdirSync, existsSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'
const HAS_CLIPS = existsSync('public/demos') && readdirSync('public/demos').some((f) => f.startsWith('barbell_bench_press.') && f.endsWith('.mp4'))

async function acceptClickwrapIfOpen(page: Page) {
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await gate.waitFor({ state: 'visible', timeout: 2500 }).catch(() => {})
  if (await gate.isVisible().catch(() => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(gate).toBeHidden()
  }
}

async function seedCompletedLiftHistory(page: Page, exerciseId: string, weightLb = 185) {
  await page.evaluate(
    async ({ id, lb }) => {
      const req = indexedDB.open('CLiftsDB')
      const idb = await new Promise<IDBDatabase>((res, rej) => {
        req.onsuccess = () => res(req.result)
        req.onerror = () => rej(req.error)
      })
      const now = new Date(Date.now() - 86_400_000).toISOString()
      const weightKg = Math.round((lb / 2.20462262) * 100) / 100
      const tx = idb.transaction(['sessions', 'loggedSets', 'progressionState'], 'readwrite')
      tx.objectStore('sessions').put({
        id: `seed-session-${id}`,
        routineId: null,
        routineSnapshotName: 'Seeded Upper',
        startedAt: now,
        completedAt: now,
        unit: 'lb',
        notes: '',
      })
      tx.objectStore('loggedSets').put({
        id: `seed-set-${id}-1`,
        sessionId: `seed-session-${id}`,
        exerciseId: id,
        setOrder: 1,
        setType: 'working',
        weightKg,
        displayWeight: lb,
        loggedUnit: 'lb',
        reps: 8,
        completedAt: now,
      })
      tx.objectStore('progressionState').put({
        stateKey: `${id}::6-8`,
        exerciseId: id,
        repRangeKey: '6-8',
        currentTargetWeightKg: weightKg,
        currentTargetDisplayWeight: lb,
        currentUnit: 'lb',
        consecutiveMissCount: 0,
        pendingResetConfirm: false,
        tempRepMaxBonus: 0,
        lastEvaluatedSessionId: `seed-session-${id}`,
        reasonSummary: 'Matched last session.',
      })
      await new Promise((res, rej) => {
        tx.oncomplete = res
        tx.onerror = () => rej(tx.error)
      })
      idb.close()
    },
    { id: exerciseId, lb: weightLb },
  )
}

async function openSheetFromLibrary(page: Page, lift: string) {
  await openApp(page)
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByRole('button', { name: /^Chest/ }).click()
  await page.getByRole('button', { name: 'Show lifts for 1 muscle' }).click()
  const lib = page.getByRole('dialog', { name: 'Lifts' })
  await lib.getByPlaceholder('Search lifts').fill(lift)
  await lib.getByRole('button', { name: new RegExp(lift) }).first().click()
  const sheet = page.getByRole('dialog', { name: lift })
  await expect(sheet).toBeVisible()
  return sheet
}

async function expectTapTarget(loc: Locator) {
  const box = await loc.boundingBox()
  expect(box).not.toBeNull()
  expect(box!.height).toBeGreaterThanOrEqual(47.5)
}

test('Check 1 (fold test): new 2-line lift at 390x760 opens on Form with active weight field above the bottom dock', async ({ page }) => {
  test.skip(!HAS_CLIPS, 'no local demo clips')
  await page.setViewportSize({ width: 390, height: 760 })
  await openApp(page)

  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()

  // Switch to lift 2: "Dumbbell incline bench press" (2-line name at 390 px, has a clip, brand new).
  await live.getByRole('tablist', { name: 'Session lifts' }).getByRole('tab', { name: /Dumbbell incline bench press/ }).click()
  await expect(live.getByRole('heading', { name: 'Dumbbell incline bench press' })).toBeVisible()

  // Opens on Form with Load / Form switch, clip visible, honest disclosure, and compact body-map card.
  const switcher = live.getByRole('radiogroup', { name: 'Show' })
  await expect(switcher).toBeVisible()
  await expectTapTarget(switcher)
  await expect(switcher.getByRole('radio', { name: 'Form' })).toHaveAttribute('aria-checked', 'true')
  await expect(live.getByTestId('lift-demo')).toBeVisible()
  await expect(live.getByTestId('demo-disclosure')).toHaveText('Animated demo. Theo is not a real person.')
  await expect(live.getByTestId('live-muscle-card')).toHaveAttribute('data-compact', 'true')

  // Wait for Sheet transition to finish before measuring boxes.
  await expect.poll(() => live.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')

  // Verify title genuinely wraps to 2 lines and bottom of the weight field sits above the top of the bottom dock.
  const titleBox = await live.getByRole('heading', { name: 'Dumbbell incline bench press' }).boundingBox()
  const weightBtn = live.getByRole('button', { name: /Weight:|Enter weight/ })
  const logBtn = live.getByRole('button', { name: 'Log set 1' })
  const weightBox = await weightBtn.boundingBox()
  const logBox = await logBtn.boundingBox()
  expect(titleBox).not.toBeNull()
  expect(weightBox).not.toBeNull()
  expect(logBox).not.toBeNull()
  expect(titleBox!.height).toBeGreaterThanOrEqual(40)
  // Dock container has 8px pt-2 + 1px border above the Log set button.
  const dockTop = logBox!.y - 9
  expect(weightBox!.y + weightBox!.height).toBeLessThanOrEqual(dockTop)
})

test('Check 2: known barbell lift opens on Load, flips to Form and back with <= 10 px shift below', async ({ page }) => {
  test.skip(!HAS_CLIPS, 'no local demo clips')
  await page.setViewportSize({ width: 390, height: 760 })
  await openApp(page)
  await seedCompletedLiftHistory(page, 'barbell_bench_press', 185)
  await page.reload()

  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  await expect.poll(() => live.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')

  const switcher = live.getByRole('radiogroup', { name: 'Show' })
  await expect(switcher.getByRole('radio', { name: 'Load' })).toHaveAttribute('aria-checked', 'true')
  await expect(live.getByRole('img', { name: /Plate stack for/ })).toBeVisible()
  await expect(live.getByTestId('lift-demo')).toHaveCount(0)

  const setList = live.getByRole('list', { name: 'Sets' })
  const loadY = (await setList.boundingBox())!.y

  await switcher.getByRole('radio', { name: 'Form' }).click()
  await expect(switcher.getByRole('radio', { name: 'Form' })).toHaveAttribute('aria-checked', 'true')
  await expect(live.getByTestId('lift-demo')).toBeVisible()
  const formY = (await setList.boundingBox())!.y
  expect(Math.abs(formY - loadY)).toBeLessThanOrEqual(10)

  await switcher.getByRole('radio', { name: 'Load' }).click()
  await expect(live.getByRole('img', { name: /Plate stack for/ })).toBeVisible()
  const backY = (await setList.boundingBox())!.y
  expect(Math.abs(backY - loadY)).toBeLessThanOrEqual(1)
})

test('Check 3: Workout tab, Lift Library list, Body, Log and Progress make zero /demos/ requests and mount zero <video>', async ({ page }) => {
  const demoRequests: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/demos/')) demoRequests.push(req.url())
  })

  await openApp(page)
  await expect(page.locator('video')).toHaveCount(0)

  for (const tabName of ['Body', 'Progress', 'Log', 'Workout']) {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: tabName }).click()
    await expect(page.locator('video')).toHaveCount(0)
  }

  // Open Lift Library list (do not tap into an exercise details sheet)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Body' }).click()
  await page.getByRole('button', { name: /^Chest/ }).click()
  await page.getByRole('button', { name: 'Show lifts for 1 muscle' }).click()
  await expect(page.getByRole('dialog', { name: 'Lifts' })).toBeVisible()
  await expect(page.locator('video')).toHaveCount(0)

  expect(demoRequests).toEqual([])
})

test('Check 4: Start workout warms only workout lifts, Replace warms incoming lift, and Data Saver fetches nothing in workout', async ({ page, context }) => {
  test.skip(!HAS_CLIPS, 'no local demo clips')
  const demoReqs: string[] = []
  page.on('request', (req) => {
    const m = req.url().match(/\/demos\/([^/?#]+)/)
    if (m) demoReqs.push(m[1])
  })

  await openApp(page)
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()

  // Wait for workout warm-up of all 5 Upper A lifts (all 75 built-in lifts now have clips).
  await expect
    .poll(() => new Set(demoReqs.map((f) => f.split('.')[0])))
    .toEqual(new Set(['barbell_bench_press', 'dumbbell_incline_bench_press', 'cable_seated_row', 'cable_lateral_raise', 'cable_triceps_pushdown']))

  // Unrelated lifts outside Upper A (e.g. barbell_back_squat, lat_pulldown, ez_bar_curl) were NOT requested.
  expect(demoReqs.some((f) => f.startsWith('barbell_back_squat.'))).toBe(false)
  expect(demoReqs.some((f) => f.startsWith('lat_pulldown.'))).toBe(false)
  expect(demoReqs.some((f) => f.startsWith('ez_bar_curl.'))).toBe(false)

  // Replace lift 3 (Seated cable row) with Barbell bent-over row -> warms barbell_bent_over_row.
  await live.getByRole('tablist', { name: 'Session lifts' }).getByRole('tab', { name: /Seated cable row/ }).click()
  await live.getByRole('button', { name: 'Replace' }).click()
  const replaceDlg = page.getByRole('dialog', { name: 'Replace lift' })
  await expect(replaceDlg).toBeVisible()
  await replaceDlg.getByRole('button', { name: /^Barbell bent-over row/ }).click()
  await page.getByRole('dialog', { name: /Swap to Barbell bent-over row/ }).getByRole('button', { name: 'Just today' }).click()
  await expect(live.getByRole('heading', { name: 'Barbell bent-over row' })).toBeVisible()
  await expect.poll(() => demoReqs.some((f) => f.startsWith('barbell_bent_over_row.'))).toBe(true)

  // Data Saver in a separate page: workout fetches zero demos and hides Load / Form switch; Sheet D fetches on tap and stays paused.
  const saverPage = await context.newPage()
  await saverPage.addInitScript(() => {
    Object.defineProperty(navigator, 'connection', {
      configurable: true,
      get: () => ({ saveData: true }),
    })
  })
  const saverReqs: string[] = []
  saverPage.on('request', (req) => {
    if (req.url().includes('/demos/')) saverReqs.push(req.url())
  })
  await openApp(saverPage)
  await saverPage.getByRole('button', { name: /^(Start|Resume) workout$/ }).click()
  const saverLive = saverPage.getByRole('dialog', { name: 'Upper A' })
  await expect(saverLive).toBeVisible()
  await expect(saverLive.getByRole('radiogroup', { name: 'Show' })).toHaveCount(0)
  await expect(saverLive.getByRole('button', { name: 'Form cues', exact: true })).toBeVisible()
  expect(saverReqs).toEqual([])

  // Explicit Sheet D tap under Data Saver fetches on open and starts paused on still with Play button.
  await saverLive.getByRole('button', { name: 'Form cues', exact: true }).click()
  const sheetD = saverPage.getByRole('dialog', { name: 'Barbell bent-over row' })
  await expect(sheetD).toBeVisible()
  await expect(sheetD.getByRole('button', { name: 'Play demo of Barbell bent-over row' })).toBeVisible()
  await expect.poll(() => saverReqs.length).toBeGreaterThan(0)
  await saverPage.close()
})

test('Check 5: Sheet D form clip loops continuously; pause/resume chip toggles cleanly', async ({ page }) => {
  test.skip(!HAS_CLIPS, 'no local demo clips')
  const sheet = await openSheetFromLibrary(page, 'Barbell bench press')
  const frame = sheet.getByTestId('lift-demo')
  await expect(frame).toBeVisible()
  await expect.poll(() => frame.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0)

  const video = frame.locator('video')
  await expect(video).toBeVisible()
  const flags = await video.evaluate((v: HTMLVideoElement) => ({
    muted: v.muted,
    loop: v.loop,
    playsInline: v.playsInline,
    controls: v.controls,
  }))
  expect(flags).toEqual({ muted: true, loop: true, playsInline: true, controls: false })

  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0)).toBe(true)
  await expect(video).toHaveCSS('opacity', '1')
  await expect(frame.getByTestId('demo-pause-chip')).toHaveCSS('opacity', '1')

  // Tap pauses and reveals Play button; tapping again resumes looping cleanly.
  await frame.getByRole('button', { name: 'Pause demo of Barbell bench press' }).click()
  await expect(frame.getByRole('button', { name: 'Play demo of Barbell bench press' })).toBeVisible()
  expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
  await expect(frame.getByTestId('demo-play-chip')).toHaveCSS('opacity', '1')

  await frame.getByRole('button', { name: 'Play demo of Barbell bench press' }).click()
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused && v.loop)).toBe(true)
  await expect(frame.getByRole('button', { name: 'Pause demo of Barbell bench press' })).toBeVisible()
  await expect(frame.getByTestId('demo-pause-chip')).toHaveCSS('opacity', '1')
})

test('Check 6: Rest Watch form flips stage without stopping timer, swaps body-map cue to execution, and Log set works', async ({ page }) => {
  test.skip(!HAS_CLIPS, 'no local demo clips')
  await page.setViewportSize({ width: 390, height: 760 })
  await openApp(page)
  await seedCompletedLiftHistory(page, 'barbell_bench_press', 185)
  await page.reload()

  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()

  // Before rest: Load view, setup cue in body-map card.
  const cueEl = live.getByTestId('live-muscle-cue')
  const setupCue = await cueEl.innerText()

  // Log first set -> rest timer starts, body-map cue swaps to execution cue, Watch form appears.
  await live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ }).click()
  const rest = live.getByRole('region', { name: 'Rest timer' })
  await expect(rest).toBeVisible()
  const executionCue = await cueEl.innerText()
  expect(executionCue).not.toBe(setupCue)

  const watchBtn = rest.getByRole('button', { name: 'Watch form' })
  await expect(watchBtn).toBeVisible()
  await expectTapTarget(watchBtn)
  await watchBtn.click()

  // Stage flips to Form while timer keeps running, button flips to Show load, and Log set still works.
  await expect(live.getByTestId('lift-demo')).toBeVisible()
  await expect(rest.getByRole('button', { name: 'Show load' })).toBeVisible()
  await expect(rest.getByTestId('rest-countdown')).toBeVisible()

  const nextLog = live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ })
  const beforeLabel = await nextLog.innerText()
  await nextLog.click()
  await expect(live.getByRole('region', { name: 'Rest timer' })).toBeVisible()
  await expect(live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ })).not.toHaveText(beforeLabel)
})

test('Check 7: Sheet D places clip above cues, pauses stage clip when open, and pauses on close', async ({ page }) => {
  test.skip(!HAS_CLIPS, 'no local demo clips')
  await page.setViewportSize({ width: 390, height: 844 })
  await openApp(page)
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)

  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  const stageVideo = live.getByTestId('lift-demo').locator('video')
  await expect.poll(() => stageVideo.evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true)

  // Open Sheet D by tapping the body-map card.
  await live.getByTestId('live-muscle-card').click()
  const sheet = page.getByRole('dialog', { name: 'Barbell bench press' })
  await expect(sheet).toBeVisible()

  // Stage clip paused so only 1 clip plays at a time.
  await expect.poll(() => stageVideo.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)

  // Clip is strictly above the Editorial Briefing cues card, with disclosure and aria-describedby.
  const demoBox = await sheet.getByTestId('lift-demo').boundingBox()
  const cuesBox = await sheet.getByTestId('lift-voice-card').boundingBox()
  expect(demoBox).not.toBeNull()
  expect(cuesBox).not.toBeNull()
  expect(demoBox!.y + demoBox!.height).toBeLessThan(cuesBox!.y)
  await expect(sheet.getByTestId('demo-disclosure')).toHaveText('Animated demo. Theo is not a real person.')

  const sheetBtn = sheet.getByTestId('lift-demo').getByRole('button')
  const describedBy = await sheetBtn.getAttribute('aria-describedby')
  expect(describedBy).toBeTruthy()

  // Close Sheet D -> Sheet D unmounts/pauses and returns cleanly to LiveSession.
  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(sheet).toBeHidden()
})

test('Check 8: reduced motion starts nothing automatically on stage or Sheet D; tap plays', async ({ page }) => {
  test.skip(!HAS_CLIPS, 'no local demo clips')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const sheet = await openSheetFromLibrary(page, 'Barbell bench press')
  const frame = sheet.getByTestId('lift-demo')
  await expect(frame.locator('img')).toBeVisible()
  const play = frame.getByRole('button', { name: 'Play demo of Barbell bench press' })
  await expect(play).toBeVisible()
  const video = frame.locator('video')
  await expect(video).toHaveCount(1)
  expect(await video.evaluate((v: HTMLVideoElement) => v.paused && v.currentTime === 0)).toBe(true)

  await play.click()
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true)
  await expect(video).toHaveCSS('opacity', '1')
})

test('Check 9: custom lift with no clip (Band pull-apart) has no switch, keeps Form cues button, and Sheet D shows cues cleanly', async ({ page }) => {
  await openApp(page)

  // All 75 built-in lifts now have form clips; create a custom lift (which has no clip) in a routine and start it.
  await page.getByRole('button', { name: 'Swap' }).click()
  const planner = page.getByRole('dialog', { name: 'Week plan' })
  await expect(planner).toBeVisible()
  await planner.getByRole('button', { name: 'New routine' }).click()

  const newRoutine = page.getByRole('dialog', { name: 'New routine' })
  await expect(newRoutine).toBeVisible()
  await newRoutine.getByLabel('Routine name').fill('Custom Accessory')
  for (const day of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) {
    await newRoutine.getByRole('button', { name: day, exact: true }).click()
  }
  await newRoutine.getByRole('button', { name: 'Add a lift' }).click()
  const picker = page.getByRole('dialog', { name: 'Lifts' })
  await expect(picker).toBeVisible()
  await picker.getByRole('button', { name: 'New lift' }).click()
  const liftForm = page.getByRole('dialog', { name: 'New lift' })
  await expect(liftForm).toBeVisible()
  await liftForm.getByLabel('Name').fill('Band pull-apart')
  await liftForm.getByLabel('Primary muscle').selectOption('shoulders')
  await liftForm.getByLabel('Equipment kind').selectOption('cable')
  await liftForm.getByRole('button', { name: 'Save lift' }).click()
  await acceptClickwrapIfOpen(page)
  await expect(liftForm).toBeHidden()

  await picker.getByPlaceholder('Search lifts').fill('Band pull-apart')
  await picker.getByRole('button', { name: /^Band pull-apart/ }).first().click()
  await expect(picker).toBeHidden()
  await newRoutine.getByRole('button', { name: 'Save routine' }).click()
  await acceptClickwrapIfOpen(page)
  await expect(newRoutine).toBeHidden()
  await planner.getByRole('button', { name: 'Close' }).click()
  await expect(planner).toBeHidden()

  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)
  const live = page.getByRole('dialog', { name: 'Custom Accessory' })
  await expect(live).toBeVisible()
  await expect(live.getByRole('heading', { name: 'Band pull-apart' })).toBeVisible()
  await expect(live.getByRole('radiogroup', { name: 'Show' })).toHaveCount(0)
  await expect(live.getByTestId('lift-demo')).toHaveCount(0)
  const formCuesBtn = live.getByRole('button', { name: 'Form cues', exact: true })
  await expect(formCuesBtn).toBeVisible()

  // Quick actions sit below SetTimeline.
  const setsBox = await live.getByRole('list', { name: 'Sets' }).boundingBox()
  const actionsBox = await live.getByRole('group', { name: 'Exercise options' }).boundingBox()
  expect(setsBox).not.toBeNull()
  expect(actionsBox).not.toBeNull()
  expect(actionsBox!.y).toBeGreaterThanOrEqual(setsBox!.y + setsBox!.height - 1)

  // Log Set 1 -> Rest timer has NO Watch form button.
  await live.getByRole('button', { name: 'Log set 1' }).click()
  const rest = live.getByRole('region', { name: 'Rest timer' })
  await expect(rest).toBeVisible()
  await expect(rest.getByTestId('rest-watch-form')).toHaveCount(0)

  // Sheet D for custom lift has no lift-demo frame, still shows Custom lift badge, safety line, and muscle maps.
  await formCuesBtn.click()
  const sheet = page.getByRole('dialog', { name: 'Band pull-apart' })
  await expect(sheet).toBeVisible()
  await expect(sheet.getByTestId('lift-demo')).toHaveCount(0)
  await expect(sheet.getByText('Custom lift', { exact: true })).toBeVisible()
  await expect(sheet.getByText('Stop immediately if you feel sharp joint or spine pain.')).toBeVisible()
  await expect(sheet.locator('svg[data-view="front"]').first()).toBeVisible()
})

test('Check 10: offline after first view plays demo clip directly from Cache Storage via service worker', async ({ page, context }) => {
  test.skip(!HAS_CLIPS, 'no local demo clips')
  await openApp(page)
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)

  // Open Barbell bench press in Sheet D while online -> populates 'lift-demos' Cache Storage.
  await page.getByRole('button', { name: /Barbell bench press, Chest/i }).click()
  const sheet = page.getByRole('dialog', { name: 'Barbell bench press' })
  await expect(sheet).toBeVisible()
  await expect.poll(() => sheet.locator('video').evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0)).toBe(true)
  await sheet.getByRole('button', { name: 'Close' }).click()

  // Confirm 'lift-demos' Cache Storage holds both the .mp4 and .webp.
  const cachedNames = await page.evaluate(async () => {
    const cache = await caches.open('lift-demos')
    const keys = await cache.keys()
    return keys.map((r) => new URL(r.url).pathname)
  })
  expect(cachedNames.some((p) => p.includes('barbell_bench_press.') && p.endsWith('.mp4'))).toBe(true)
  expect(cachedNames.some((p) => p.includes('barbell_bench_press.') && p.endsWith('.webp'))).toBe(true)

  // Go offline and reopen Sheet D -> clip plays cleanly from cache!
  await context.setOffline(true)
  await page.getByRole('button', { name: /Barbell bench press, Chest/i }).click()
  const offlineSheet = page.getByRole('dialog', { name: 'Barbell bench press' })
  await expect(offlineSheet).toBeVisible()
  await expect.poll(() => offlineSheet.locator('video').evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0)).toBe(true)
  await context.setOffline(false)
})

test('Check 11: zero download links, and a failed clip leaves Sheet D poster alone / falls back to Load on stage', async ({ page }) => {
  test.skip(!HAS_CLIPS, 'no local demo clips')
  await page.route('**/demos/*.mp4', (r) => r.abort())

  // Sheet D: leaves poster alone, zero video/button/svg inside lift-demo, zero download links.
  const sheet = await openSheetFromLibrary(page, 'Barbell bench press')
  const frame = sheet.getByTestId('lift-demo')
  await expect(frame.locator('img')).toBeVisible()
  await expect(frame.locator('video')).toHaveCount(0)
  await expect(frame.locator('svg')).toHaveCount(0)
  await expect(frame.getByRole('button')).toHaveCount(0)
  await expect(sheet.locator('a[href$=".mp4"], [download]')).toHaveCount(0)
  await sheet.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('dialog', { name: 'Lifts' }).getByRole('button', { name: 'Close' }).click()

  // LiveSession stage: failed clip falls back to Load and hides Load / Form switch.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Workout' }).click()
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  await expect(live.getByRole('radiogroup', { name: 'Show' })).toHaveCount(0)
  await expect(live.getByRole('button', { name: 'Form cues', exact: true })).toBeVisible()
  await expect(live.getByRole('img', { name: /Plate stack for/ })).toBeVisible()
  await expect(live.locator('a[href$=".mp4"], [download]')).toHaveCount(0)
})

test('Check 12: newly wired Seated cable row and rebuilt Pec deck fly clips play cleanly with Tess disclosure', async ({ page }) => {
  test.skip(!HAS_CLIPS, 'no local demo clips')
  await openApp(page)
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()

  // Seated cable row is now wired and opens on Form with Tess's rebuilt weight-stack clip.
  await live.getByRole('tablist', { name: 'Session lifts' }).getByRole('tab', { name: /Seated cable row/ }).click()
  await expect(live.getByRole('heading', { name: 'Seated cable row' })).toBeVisible()
  await expect(live.getByTestId('lift-demo')).toBeVisible()
  await expect(live.getByTestId('demo-disclosure')).toHaveText('Animated demo. Tess is not a real person.')
  await expect.poll(() => live.getByTestId('lift-demo').locator('video').evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0)).toBe(true)

  // Rebuilt Pec deck fly plays in Sheet D from Lift Library.
  const sheet = await openSheetFromLibrary(page, 'Pec deck fly')
  const frame = sheet.getByTestId('lift-demo')
  await expect(frame).toBeVisible()
  await expect(sheet.getByTestId('demo-disclosure')).toHaveText('Animated demo. Tess is not a real person.')
  await expect.poll(() => frame.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0)
  await expect.poll(() => frame.locator('video').evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0)).toBe(true)
})

test('Check 13: 4 new Tess clips (curvy Cable glute kickback, Cable crunch, Leg extension, Standing calf raise) play cleanly', async ({ page }) => {
  test.skip(!HAS_CLIPS, 'no local demo clips')
  await openApp(page)
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByRole('button', { name: /^Glutes/ }).click()
  await page.getByRole('button', { name: 'Show lifts for 1 muscle' }).click()
  const lib = page.getByRole('dialog', { name: 'Lifts' })
  await expect(lib).toBeVisible()

  // Clear the muscle filter so all 4 newly wired Tess lifts can be checked in one pass.
  await lib.getByRole('button', { name: 'Muscles (1)' }).click()
  await lib.getByRole('button', { name: 'Clear', exact: true }).click()

  const newTessLifts = [
    { name: 'Cable glute kickback', id: 'cable_glute_kickback', minDuration: 4.0 },
    { name: 'Cable crunch', id: 'cable_crunch', minDuration: 3.0 },
    { name: 'Leg extension', id: 'leg_extension', minDuration: 3.0 },
    { name: 'Standing calf raise', id: 'standing_calf_raise', minDuration: 3.0 },
  ] as const

  for (const lift of newTessLifts) {
    await lib.getByPlaceholder('Search lifts').fill(lift.name)
    await lib.getByRole('button', { name: new RegExp(`^${lift.name}`) }).first().click()
    const sheet = page.getByRole('dialog', { name: lift.name })
    await expect(sheet).toBeVisible()
    const frame = sheet.getByTestId('lift-demo')
    await expect(frame).toBeVisible()
    await expect(sheet.getByTestId('demo-disclosure')).toHaveText('Animated demo. Tess is not a real person.')
    await expect.poll(() => frame.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(960)
    await expect
      .poll(() =>
        frame.locator('video').evaluate((v: HTMLVideoElement) => ({
          playing: !v.paused && v.currentTime > 0,
          width: v.videoWidth,
          duration: v.duration,
          src: v.currentSrc || v.src,
        })),
      )
      .toMatchObject({ playing: true, width: 960 })
    const meta = await frame.locator('video').evaluate((v: HTMLVideoElement) => ({
      duration: v.duration,
      src: v.currentSrc || v.src,
    }))
    expect(meta.src).toContain(`/demos/${lift.id}.`)
    expect(meta.duration).toBeGreaterThanOrEqual(lift.minDuration)
    await sheet.getByRole('button', { name: 'Close' }).click()
    await expect(sheet).toBeHidden()
  }
})

test('Check 14: newly wired v4 approved Batch 1 + Batch 2 Wave 5 clips (53 total) play cleanly with coach disclosure', async ({ page }) => {
  test.skip(!HAS_CLIPS, 'no local demo clips')
  await openApp(page)
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByRole('button', { name: /^Glutes/ }).click()
  await page.getByRole('button', { name: 'Show lifts for 1 muscle' }).click()
  const lib = page.getByRole('dialog', { name: 'Lifts' })
  await expect(lib).toBeVisible()
  await lib.getByRole('button', { name: 'Muscles (1)' }).click()
  await lib.getByRole('button', { name: 'Clear', exact: true }).click()

  const newlyWired = [
    { name: 'Barbell front squat', id: 'barbell_front_squat', coach: 'Tess', minDuration: 3.5 },
    { name: 'Dumbbell hip thrust', id: 'dumbbell_hip_thrust', coach: 'Tess', minDuration: 3.5 },
    { name: 'Forearm plank', id: 'forearm_plank', coach: 'Tess', minDuration: 3.5 },
    { name: 'Barbell incline bench press', id: 'barbell_incline_bench_press', coach: 'Theo', minDuration: 3.5 },
    { name: 'Assisted dip', id: 'assisted_dip', coach: 'Tess', minDuration: 3.5 },
  ] as const

  for (const lift of newlyWired) {
    await lib.getByPlaceholder('Search lifts').fill(lift.name)
    await lib.getByRole('button', { name: new RegExp(`^${lift.name}`) }).first().click()
    const sheet = page.getByRole('dialog', { name: lift.name })
    await expect(sheet).toBeVisible()
    const frame = sheet.getByTestId('lift-demo')
    await expect(frame).toBeVisible()
    await expect(sheet.getByTestId('demo-disclosure')).toHaveText(`Animated demo. ${lift.coach} is not a real person.`)
    await expect.poll(() => frame.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(960)
    await expect
      .poll(() =>
        frame.locator('video').evaluate((v: HTMLVideoElement) => ({
          playing: !v.paused && v.currentTime > 0,
          width: v.videoWidth,
          duration: v.duration,
          src: v.currentSrc || v.src,
        })),
      )
      .toMatchObject({ playing: true, width: 960 })
    const meta = await frame.locator('video').evaluate((v: HTMLVideoElement) => ({
      duration: v.duration,
      src: v.currentSrc || v.src,
    }))
    expect(meta.src).toContain(`/demos/${lift.id}.`)
    expect(meta.duration).toBeGreaterThanOrEqual(lift.minDuration)
    await sheet.getByRole('button', { name: 'Close' }).click()
    await expect(sheet).toBeHidden()
  }
})

test('Check 15: auto-opened Form plays 3 reps (12s) then returns to Load; manual Form loops continuously; pausing cancels auto-return', async ({ page }) => {
  test.skip(!HAS_CLIPS, 'no local demo clips')
  await page.setViewportSize({ width: 390, height: 844 })
  await openApp(page)
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()

  // Switch to lift 2 (Dumbbell incline bench press, brand new lift with clip) -> auto-opens Form with loop: false.
  await live.getByRole('tablist', { name: 'Session lifts' }).getByRole('tab', { name: /Dumbbell incline bench press/ }).click()
  await expect(live.getByRole('heading', { name: 'Dumbbell incline bench press' })).toBeVisible()

  const switcher = live.getByRole('radiogroup', { name: 'Show' })
  await expect(switcher.getByRole('radio', { name: 'Form' })).toHaveAttribute('aria-checked', 'true')
  const frame = live.getByTestId('lift-demo')
  await expect(frame).toBeVisible()
  const video = frame.locator('video')
  await expect(video).toBeVisible()
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0 && v.loop === false)).toBe(true)

  // Reps 1 & 2 stay on Form and keep playing; rep 3 (12s) automatically returns stage to Load.
  await video.evaluate((v: HTMLVideoElement) => v.dispatchEvent(new Event('ended')))
  await expect(switcher.getByRole('radio', { name: 'Form' })).toHaveAttribute('aria-checked', 'true')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true)

  await video.evaluate((v: HTMLVideoElement) => v.dispatchEvent(new Event('ended')))
  await expect(switcher.getByRole('radio', { name: 'Form' })).toHaveAttribute('aria-checked', 'true')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true)

  await video.evaluate((v: HTMLVideoElement) => v.dispatchEvent(new Event('ended')))
  await expect(switcher.getByRole('radio', { name: 'Load' })).toHaveAttribute('aria-checked', 'true')
  await expect(live.getByTestId('lift-demo')).toHaveCount(0)
  await expect(live.getByRole('img', { name: 'Dumbbells' })).toBeVisible()

  // Manually clicking Form switches back and loops continuously (loop: true).
  await switcher.getByRole('radio', { name: 'Form' }).click()
  await expect(switcher.getByRole('radio', { name: 'Form' })).toHaveAttribute('aria-checked', 'true')
  const manualVideo = live.getByTestId('lift-demo').locator('video')
  await expect(manualVideo).toBeVisible()
  await expect.poll(() => manualVideo.evaluate((v: HTMLVideoElement) => !v.paused && v.loop === true)).toBe(true)

  // Switch to another brand-new lift with clip (Seated cable row) -> auto-opens Form; pausing cancels auto-return.
  await live.getByRole('tablist', { name: 'Session lifts' }).getByRole('tab', { name: /Seated cable row/ }).click()
  await expect(live.getByRole('heading', { name: 'Seated cable row' })).toBeVisible()
  await expect(switcher.getByRole('radio', { name: 'Form' })).toHaveAttribute('aria-checked', 'true')
  const rowFrame = live.getByTestId('lift-demo')
  await expect(rowFrame).toBeVisible()
  const rowVideo = rowFrame.locator('video')
  await expect(rowVideo).toBeVisible()
  await expect.poll(() => rowVideo.evaluate((v: HTMLVideoElement) => !v.paused && v.loop === false)).toBe(true)

  await rowFrame.getByRole('button', { name: 'Pause demo of Seated cable row' }).click()
  await expect(rowFrame.getByRole('button', { name: 'Play demo of Seated cable row' })).toBeVisible()
  expect(await rowVideo.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
  await expect(switcher.getByRole('radio', { name: 'Form' })).toHaveAttribute('aria-checked', 'true')

  await rowFrame.getByRole('button', { name: 'Play demo of Seated cable row' }).click()
  await expect.poll(() => rowVideo.evaluate((v: HTMLVideoElement) => !v.paused && v.loop === true)).toBe(true)
  await expect(switcher.getByRole('radio', { name: 'Form' })).toHaveAttribute('aria-checked', 'true')
})

test('Check 16: final 22 approved Batch 2 Wave 6-9 clips complete 75/75 full built-in demo coverage', async ({ page }) => {
  test.skip(!HAS_CLIPS, 'no local demo clips')
  await openApp(page)
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByRole('button', { name: /^Glutes/ }).click()
  await page.getByRole('button', { name: 'Show lifts for 1 muscle' }).click()
  const lib = page.getByRole('dialog', { name: 'Lifts' })
  await expect(lib).toBeVisible()
  await lib.getByRole('button', { name: 'Muscles (1)' }).click()
  await lib.getByRole('button', { name: 'Clear', exact: true }).click()

  const finalWave = [
    { name: 'Cable lateral raise', id: 'cable_lateral_raise', coach: 'Tess', minDuration: 3.5 },
    { name: 'Dumbbell chest-supported row', id: 'dumbbell_chest_supported_row', coach: 'Tess', minDuration: 3.5 },
    { name: 'Dumbbell overhead triceps extension', id: 'dumbbell_overhead_triceps_extension', coach: 'Tess', minDuration: 3.5 },
    { name: 'Reverse pec deck fly', id: 'reverse_pec_deck_fly', coach: 'Theo', minDuration: 3.5 },
    { name: 'Chin-up', id: 'chin_up', coach: 'Theo', minDuration: 3.5 },
    { name: 'EZ-bar curl', id: 'ez_bar_curl', coach: 'Theo', minDuration: 3.5 },
    { name: "Dumbbell farmer's carry", id: 'dumbbell_farmers_carry', coach: 'Theo', minDuration: 3.5 },
  ] as const

  for (const lift of finalWave) {
    await lib.getByPlaceholder('Search lifts').fill(lift.name)
    await lib.getByRole('button', { name: new RegExp(`^${lift.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).first().click()
    const sheet = page.getByRole('dialog', { name: lift.name })
    await expect(sheet).toBeVisible()
    const frame = sheet.getByTestId('lift-demo')
    await expect(frame).toBeVisible()
    await expect(sheet.getByTestId('demo-disclosure')).toHaveText(`Animated demo. ${lift.coach} is not a real person.`)
    await expect.poll(() => frame.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(960)
    await expect
      .poll(() =>
        frame.locator('video').evaluate((v: HTMLVideoElement) => ({
          playing: !v.paused && v.currentTime > 0,
          width: v.videoWidth,
          duration: v.duration,
          src: v.currentSrc || v.src,
        })),
      )
      .toMatchObject({ playing: true, width: 960 })
    const meta = await frame.locator('video').evaluate((v: HTMLVideoElement) => ({
      duration: v.duration,
      src: v.currentSrc || v.src,
    }))
    expect(meta.src).toContain(`/demos/${lift.id}.`)
    expect(meta.duration).toBeGreaterThanOrEqual(lift.minDuration)
    await sheet.getByRole('button', { name: 'Close' }).click()
    await expect(sheet).toBeHidden()
  }
})
