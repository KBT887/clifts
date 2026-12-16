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

async function expectTapTarget(loc: Locator, checkWidth = false) {
  const box = await loc.boundingBox()
  expect(box).not.toBeNull()
  expect(box!.height).toBeGreaterThanOrEqual(47.5)
  if (checkWidth) expect(box!.width).toBeGreaterThanOrEqual(47.5)
}

async function pickLift(page: Page, liftName: string) {
  const picker = page.getByRole('dialog', { name: 'Lifts', exact: true })
  await expect(picker).toBeVisible()
  await picker.getByPlaceholder('Search lifts').fill(liftName)
  await picker.getByRole('button', { name: new RegExp(`^${liftName}`) }).first().click()
  await expect(picker).toBeHidden()
}

test('Quick workout: start empty, add 2 lifts, reorder, add/remove 3rd, confirm-guard logged lift, finish, and verify in Log', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)

  // Open Today's workout and start an empty Quick workout in 2 taps.
  await page.getByRole('button', { name: 'Short on time or build today' }).click()
  const buildSheet = page.getByRole('dialog', { name: "Today's workout" })
  await expect(buildSheet).toBeVisible()

  const startEmptyBtn = buildSheet.getByRole('button', { name: 'Start empty workout' })
  await expect(startEmptyBtn).toBeVisible()
  await expectTapTarget(startEmptyBtn)
  await startEmptyBtn.click()
  await acceptClickwrapIfOpen(page)

  // Calm Direction E empty state with primary "Add a lift" CTA.
  const live = page.getByRole('dialog', { name: 'Quick workout' })
  await expect(live).toBeVisible()
  await expect(live.getByText('No lifts yet. Add a lift to start logging.')).toBeVisible()
  const emptyAddBtn = live.getByRole('button', { name: 'Add a lift' })
  await expect(emptyAddBtn).toBeVisible()
  await expectTapTarget(emptyAddBtn)

  // Add Lift 1: Barbell bench press.
  await emptyAddBtn.click()
  await pickLift(page, 'Barbell bench press')
  await expect(live.getByRole('heading', { name: 'Barbell bench press' })).toBeVisible()

  const optionsBtn = live.getByRole('button', { name: 'Workout options' })
  await expect(optionsBtn).toBeVisible()
  await expectTapTarget(optionsBtn, true)

  // Open Workout options -> Edit lifts and add Lift 2: Lat pulldown.
  await optionsBtn.click()
  const editItem = live.getByRole('menuitem', { name: 'Edit lifts' })
  await expect(editItem).toBeVisible()
  await expect.poll(async () => (await editItem.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(47.5)
  await expectTapTarget(editItem)
  await editItem.click()
  const manage = page.getByRole('dialog', { name: 'Edit lifts' })
  await expect(manage).toBeVisible()
  await manage.getByRole('button', { name: 'Add a lift' }).click()
  await pickLift(page, 'Lat pulldown')

  const liftRows = manage.getByRole('list', { name: 'Workout lifts' }).locator('li')
  await expect(liftRows).toHaveCount(2)
  await expect(liftRows.nth(0)).toHaveAccessibleName('Barbell bench press')
  await expect(liftRows.nth(1)).toHaveAccessibleName('Lat pulldown')

  // Verify 48x48 reorder & remove targets and reorder Lat pulldown to first.
  const moveLatUp = manage.getByRole('button', { name: 'Move Lat pulldown up' })
  const moveBenchDown = manage.getByRole('button', { name: 'Move Barbell bench press down' })
  const removeLat = manage.getByRole('button', { name: 'Remove Lat pulldown' })
  await expectTapTarget(moveLatUp, true)
  await expectTapTarget(moveBenchDown, true)
  await expectTapTarget(removeLat, true)

  await moveLatUp.click()
  await expect(liftRows.nth(0)).toHaveAccessibleName('Lat pulldown')
  await expect(liftRows.nth(1)).toHaveAccessibleName('Barbell bench press')

  // Add a 3rd lift (Dumbbell lateral raise) and remove it immediately (0 logged sets = no confirm).
  await manage.getByRole('button', { name: 'Add a lift' }).click()
  await pickLift(page, 'Dumbbell lateral raise')
  await expect(liftRows).toHaveCount(3)
  await expect(liftRows.nth(2)).toHaveAccessibleName('Dumbbell lateral raise')

  await manage.getByRole('button', { name: 'Remove Dumbbell lateral raise' }).click()
  await expect(liftRows).toHaveCount(2)
  await expect(liftRows.nth(0)).toHaveAccessibleName('Lat pulldown')
  await expect(liftRows.nth(1)).toHaveAccessibleName('Barbell bench press')

  // Close Edit lifts and verify tab order + log Set 1 on Lat pulldown.
  await manage.getByRole('button', { name: 'Close' }).click()
  await expect(manage).toBeHidden()

  const tabs = live.getByRole('tablist', { name: 'Session lifts' }).getByRole('tab')
  await expect(tabs).toHaveCount(2)
  await expect(tabs.nth(0)).toContainText('Lat pulldown')
  await expect(tabs.nth(1)).toContainText('Barbell bench press')

  await tabs.nth(0).click()
  await expect(live.getByRole('heading', { name: 'Lat pulldown' })).toBeVisible()
  await live.getByRole('button', { name: 'Log set 1' }).click()
  await expect(live.getByRole('button', { name: 'Log set 2' })).toBeVisible()

  // Removing a lift that already has logged sets asks a 1-line inline confirmation.
  await optionsBtn.click()
  await live.getByRole('menuitem', { name: 'Edit lifts' }).click()
  await expect(manage).toBeVisible()
  await manage.getByRole('button', { name: 'Remove Lat pulldown' }).click()
  const confirmRegion = manage.getByRole('region', { name: 'Confirm remove Lat pulldown' })
  await expect(confirmRegion).toBeVisible()
  await expect(confirmRegion.getByText('Remove 1 logged set?')).toBeVisible()
  await confirmRegion.getByRole('button', { name: 'Keep' }).click()
  await expect(confirmRegion).toBeHidden()
  await expect(liftRows).toHaveCount(2)
  await manage.getByRole('button', { name: 'Close' }).click()
  await expect(manage).toBeHidden()

  // Finish workout early and verify it appears in Log as "Quick workout".
  await live.getByRole('button', { name: 'Finish early (1 logged)' }).click()
  await expect(live).toBeHidden()

  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Log' }).click()
  await expect(page.getByRole('heading', { name: 'Log' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Quick workout/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Quick workout/ })).toContainText('1 set')

  expect(errors).toEqual([])
})

test('normal LiveSession at 390x844 keeps segment strip & Workout options menu compact with 0px vertical height growth and no horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)
  await page.getByRole('button', { name: 'Start workout' }).click()
  await acceptClickwrapIfOpen(page)

  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  await expect(live.getByRole('heading', { name: 'Barbell bench press' })).toBeVisible()
  await expect.poll(() => live.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')

  const segTabs = live.locator('.lv-seg')
  const tab0 = segTabs.first()
  const tabLast = segTabs.last()
  const optionsBtn = live.getByRole('button', { name: 'Workout options' })
  const heading = live.getByRole('heading', { name: 'Barbell bench press' })

  const tab0Box = await tab0.boundingBox()
  const tabLastBox = await tabLast.boundingBox()
  const optionsBox = await optionsBtn.boundingBox()
  const headingBox = await heading.boundingBox()
  expect(tab0Box).not.toBeNull()
  expect(tabLastBox).not.toBeNull()
  expect(optionsBox).not.toBeNull()
  expect(headingBox).not.toBeNull()

  // All .lv-seg progress segments sit on one single compact row directly above the lift heading (0px vertical height growth).
  expect(Math.abs(tabLastBox!.y - tab0Box!.y)).toBeLessThanOrEqual(1)
  expect(tab0Box!.height).toBeLessThanOrEqual(24)
  expect(headingBox!.y - (tab0Box!.y + tab0Box!.height)).toBeLessThanOrEqual(20)

  // Workout options button sits cleanly inside the header at 48x48 and opens Edit lifts without horizontal overflow.
  expect(optionsBox!.height).toBeGreaterThanOrEqual(47.5)
  expect(optionsBox!.width).toBeGreaterThanOrEqual(47.5)
  expect(optionsBox!.x + optionsBox!.width).toBeLessThanOrEqual(390.5)

  await optionsBtn.click()
  const editItem = live.getByRole('menuitem', { name: 'Edit lifts' })
  await expect(editItem).toBeVisible()
  await expect.poll(async () => (await editItem.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(47.5)
  await expectTapTarget(editItem)
  const menuOverflowX = await live.evaluate((el) => el.scrollWidth > el.clientWidth + 1)
  expect(menuOverflowX).toBe(false)
  await page.keyboard.press('Escape')
  await expect(editItem).toBeHidden()

  const overflowX = await live.evaluate((el) => el.scrollWidth > el.clientWidth + 1)
  expect(overflowX).toBe(false)

  await live.getByRole('button', { name: 'Close' }).click()
  await expect(live).toBeHidden()
  expect(errors).toEqual([])
})
