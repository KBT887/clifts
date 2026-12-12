import { expect, test, type Locator, type Page } from '@playwright/test'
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

async function expectTapTarget(loc: Locator) {
  const box = await loc.boundingBox()
  expect(box).not.toBeNull()
  expect(box!.height).toBeGreaterThanOrEqual(47.5)
}

async function addLiftInEditor(page: Page, editor: Locator, liftName: string) {
  await editor.getByRole('button', { name: 'Add a lift' }).click()
  const picker = page.getByRole('dialog', { name: 'Lifts' })
  await expect(picker).toBeVisible()
  await picker.getByPlaceholder('Search lifts').fill(liftName)
  await picker.getByRole('button', { name: new RegExp(`^${liftName}`) }).first().click()
  await expect(picker).toBeHidden()
}

test('supersets: pair A1/A2 in RoutineEditor, alternate with rest after pair in LiveSession, and keep 0px height growth on 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)

  // 1) Create a 3-lift unpaired routine scheduled every day so Today opens it immediately.
  await page.getByRole('button', { name: 'Swap' }).click()
  const planner = page.getByRole('dialog', { name: 'Week plan' })
  await expect(planner).toBeVisible()
  await planner.getByRole('button', { name: 'New routine' }).click()

  const newDlg = page.getByRole('dialog', { name: 'New routine' })
  await expect(newDlg).toBeVisible()
  await newDlg.getByLabel('Routine name').fill('Superset Upper')
  for (const day of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) {
    await newDlg.getByRole('button', { name: day, exact: true }).click()
  }
  await addLiftInEditor(page, newDlg, 'Barbell bench press')
  await addLiftInEditor(page, newDlg, 'Seated cable row')
  await addLiftInEditor(page, newDlg, 'Dumbbell lateral raise')

  await newDlg.getByRole('button', { name: 'Save routine' }).click()
  await acceptClickwrapIfOpen(page)
  await expect(newDlg).toBeHidden()
  await planner.getByRole('button', { name: 'Close' }).click()
  await expect(planner).toBeHidden()

  // 2) Open LiveSession UNPAIRED first to record exact baseline active-set card height and weight input Y position on 390x844.
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)
  const liveUnpaired = page.getByRole('dialog', { name: 'Superset Upper' })
  await expect(liveUnpaired).toBeVisible()
  await expect(liveUnpaired.getByRole('heading', { name: 'Barbell bench press' })).toBeVisible()
  await expect.poll(() => liveUnpaired.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')

  const unpairedWeightBox = await liveUnpaired.getByRole('button', { name: /Weight: 45/ }).boundingBox()
  const unpairedSubtitleBox = await liveUnpaired.getByTestId('live-set-subtitle').boundingBox()
  const unpairedActiveSetBox = await liveUnpaired.getByRole('list', { name: 'Sets' }).locator('li').first().boundingBox()
  expect(unpairedWeightBox).not.toBeNull()
  expect(unpairedSubtitleBox).not.toBeNull()
  expect(unpairedActiveSetBox).not.toBeNull()

  // Close untouched session (0 logged sets cleans up empty draft).
  await liveUnpaired.getByRole('button', { name: 'Close' }).click()
  await expect(liveUnpaired).toBeHidden()

  // 3) Reopen Superset Upper in RoutineEditor, pair Lift 1 and Lift 2 (A1 / A2), verify strict 2-lift pair rule, and save.
  await page.getByRole('button', { name: 'Swap' }).click()
  await expect(planner).toBeVisible()
  await planner.getByRole('button', { name: /^Superset Upper/ }).click()

  const editDlg = page.getByRole('dialog', { name: 'Edit routine' })
  await expect(editDlg).toBeVisible()
  const benchItem = editDlg.getByRole('listitem', { name: 'Barbell bench press' })
  const rowItem = editDlg.getByRole('listitem', { name: 'Seated cable row' })
  const latItem = editDlg.getByRole('listitem', { name: 'Dumbbell lateral raise' })

  const pairBtn = benchItem.getByRole('button', { name: /Pair with next/i })
  await expect(pairBtn).toBeVisible()
  await expectTapTarget(pairBtn)
  await pairBtn.click()

  // A1 and A2 monochrome badges appear, Unpair is 48px-accessible, and Lift 2 cannot chain to Lift 3 (no 3-lift giant sets).
  await expect(benchItem.getByTestId('slot-superset-badge')).toHaveText('A1')
  await expect(rowItem.getByTestId('slot-superset-badge')).toHaveText('A2')
  await expect(latItem.getByTestId('slot-superset-badge')).toHaveCount(0)
  const unpairBtn = benchItem.getByRole('button', { name: /Unpair/i })
  await expect(unpairBtn).toBeVisible()
  await expectTapTarget(unpairBtn)
  await expect(rowItem.getByRole('button', { name: /Pair with next/i })).toHaveCount(0)

  await editDlg.getByRole('button', { name: 'Save routine' }).click()
  await expect(editDlg).toBeHidden()
  await planner.getByRole('button', { name: 'Close' }).click()
  await expect(planner).toBeHidden()

  // 4) Start paired workout in LiveSession and assert zero vertical height growth vs unpaired baseline!
  await page.getByRole('button', { name: 'Start workout' }).click()
  const live = page.getByRole('dialog', { name: 'Superset Upper' })
  await expect(live).toBeVisible()
  await expect(live.getByRole('heading', { name: 'Barbell bench press' })).toBeVisible()
  await expect(live.getByTestId('live-superset-badge')).toHaveText('A1 · Superset')
  await expect.poll(() => live.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')

  const pairedWeightBox = await live.getByRole('button', { name: /Weight: 45/ }).boundingBox()
  const pairedSubtitleBox = await live.getByTestId('live-set-subtitle').boundingBox()
  const pairedActiveSetBox = await live.getByRole('list', { name: 'Sets' }).locator('li').first().boundingBox()
  expect(pairedWeightBox).not.toBeNull()
  expect(pairedSubtitleBox).not.toBeNull()
  expect(pairedActiveSetBox).not.toBeNull()

  expect(pairedWeightBox!.y).toBeLessThanOrEqual(unpairedWeightBox!.y + 0.5)
  expect(pairedSubtitleBox!.height).toBeLessThanOrEqual(unpairedSubtitleBox!.height + 0.5)
  expect(pairedActiveSetBox!.height).toBeLessThanOrEqual(unpairedActiveSetBox!.height + 0.5)
  expect(await live.evaluate((el) => el.scrollWidth > el.clientWidth + 1)).toBe(false)

  // 5) Log A1 Set 1 -> auto-advances straight to A2 Set 1 with NO rest timer!
  await live.getByRole('button', { name: 'Log set 1' }).click()
  await expect(live.getByRole('heading', { name: 'Seated cable row' })).toBeVisible()
  await expect(live.getByTestId('live-superset-badge')).toHaveText('A2 · Superset')
  await expect(live.getByRole('button', { name: 'Log set 1' })).toBeVisible()
  await expect(live.getByRole('region', { name: 'Rest timer' })).toBeHidden()

  // 6) Log A2 Set 1 -> rest timer starts, advances back to A1 Set 2, and Up next names A1 partner!
  await live.getByRole('button', { name: 'Log set 1' }).click()
  await expect(live.getByRole('heading', { name: 'Barbell bench press' })).toBeVisible()
  await expect(live.getByTestId('live-superset-badge')).toHaveText('A1 · Superset')
  await expect(live.getByRole('button', { name: 'Log set 2' })).toBeVisible()
  const rest = live.getByRole('region', { name: 'Rest timer' })
  await expect(rest).toBeVisible()
  await expect(rest.getByTestId('rest-next')).toHaveText('Up next: A1 Barbell bench press, set 2')

  // 7) Complete Rounds 2 and 3 -> after A2 Set 3, advances to solo Lift 3 (Dumbbell lateral raise) with rest timer.
  await live.getByRole('button', { name: 'Log set 2' }).click()
  await expect(live.getByRole('heading', { name: 'Seated cable row' })).toBeVisible()
  await expect(live.getByRole('region', { name: 'Rest timer' })).toBeHidden()

  await live.getByRole('button', { name: 'Log set 2' }).click()
  await expect(live.getByRole('heading', { name: 'Barbell bench press' })).toBeVisible()
  await expect(live.getByRole('button', { name: 'Log set 3' })).toBeVisible()
  await expect(live.getByRole('region', { name: 'Rest timer' })).toBeVisible()

  await live.getByRole('button', { name: 'Log set 3' }).click()
  await expect(live.getByRole('heading', { name: 'Seated cable row' })).toBeVisible()
  await expect(live.getByRole('region', { name: 'Rest timer' })).toBeHidden()

  await live.getByRole('button', { name: 'Log set 3' }).click()
  await expect(live.getByRole('heading', { name: 'Dumbbell lateral raise' })).toBeVisible()
  await expect(live.getByTestId('live-superset-badge')).toHaveCount(0)
  await expect(live.getByRole('region', { name: 'Rest timer' })).toBeVisible()

  expect(errors).toEqual([])
})

test('RoutineEditor cleans orphaned superset tags on delete and reorder', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: 'Swap' }).click()
  const planner = page.getByRole('dialog', { name: 'Week plan' })
  await planner.getByRole('button', { name: 'New routine' }).click()

  const dlg = page.getByRole('dialog', { name: 'New routine' })
  await dlg.getByLabel('Routine name').fill('Cleanup Check')
  await addLiftInEditor(page, dlg, 'Barbell bench press')
  await addLiftInEditor(page, dlg, 'Seated cable row')
  await addLiftInEditor(page, dlg, 'Dumbbell lateral raise')

  const benchItem = dlg.getByRole('listitem', { name: 'Barbell bench press' })
  const rowItem = dlg.getByRole('listitem', { name: 'Seated cable row' })
  await benchItem.getByRole('button', { name: /Pair with next/i }).click()
  await expect(benchItem.getByTestId('slot-superset-badge')).toHaveText('A1')
  await expect(rowItem.getByTestId('slot-superset-badge')).toHaveText('A2')

  // Moving A2 down past Lift 3 splits the pair -> both badges clear automatically
  await rowItem.getByRole('button', { name: 'Move Seated cable row down' }).click()
  await expect(dlg.getByTestId('slot-superset-badge')).toHaveCount(0)

  // Pair Lift 1 and Lift 2 again, then remove Lift 1 -> remaining lift loses its badge
  await benchItem.getByRole('button', { name: /Pair with next/i }).click()
  await expect(dlg.getByTestId('slot-superset-badge')).toHaveCount(2)
  await benchItem.getByRole('button', { name: 'Remove Barbell bench press' }).click()
  await expect(dlg.getByTestId('slot-superset-badge')).toHaveCount(0)
})
