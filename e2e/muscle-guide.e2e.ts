import { expect, test } from '@playwright/test'
import { openApp } from './open-app.js'

test('3D guide picks muscles, filters exercises and saves a lift for offline use', async ({ page, context }) => {
  await openApp(page)
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  // The first install must leave other requests (including workout videos) alone.
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(false)
  const openGuide = async () => {
    await page.getByRole('button', { name: 'Body', exact: true }).click()
    await page.getByRole('tab', { name: '3D guide' }).click()
    await expect(page.getByRole('button', { name: 'Zoom in' })).toBeVisible()
  }
  await openGuide()
  await page.screenshot({path: test.info().outputPath('guide.png')})
  const canvas = page.locator('canvas[aria-label^="Muscle model"]')
  const box = (await canvas.boundingBox())!
  await canvas.click({ position: { x: box.width / 2 + 6, y: box.height * .42 } })
  await expect(page.getByRole('heading', {name: /^Abs /})).toBeVisible()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await canvas.click({ position: { x: box.width / 2 + 12, y: box.height * .50 } })
  await expect(page.getByRole('heading', {name: /^Glutes /})).toBeVisible()
  await page.getByRole('button', {name: 'Zoom in'}).click()
  await page.getByRole('button', {name: 'Zoom out'}).click()
  await page.getByLabel('Muscle', {exact: true}).selectOption({ label: 'Chest' })
  await page.getByLabel('Equipment', {exact: true}).selectOption('body only')
  await page.locator('summary').filter({hasText: /^Pushups\s*body/}).click()
  await expect(page.getByRole('button', { name: 'View Push-up', exact: true })).toBeVisible()
  await page.locator('summary').filter({hasText: 'Clock Push-Up'}).click()
  await page.getByRole('button', {name: 'Add to my lifts'}).click()
  await expect(page.getByLabel('Name', {exact: true})).toHaveValue('Clock Push-Up')
  await page.getByRole('button', {name: 'Save lift'}).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await gate.getByRole('checkbox').check()
  await gate.getByRole('button', { name: 'Accept and continue' }).click()
  await expect(page.getByRole('button', {name: 'View Clock Push-Up'})).toBeVisible()
  await context.setOffline(true)
  await page.reload()
  await openGuide()
  await page.getByLabel('Equipment', {exact: true}).selectOption('body only')
  await page.locator('summary').filter({hasText: 'Clock Push-Up'}).click()
  await expect(page.getByRole('button', {name: 'View Clock Push-Up'})).toBeVisible()
})
