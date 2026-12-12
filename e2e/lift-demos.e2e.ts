import { existsSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const HAS_CLIPS = existsSync('public/demos/dumbbell_goblet_squat.mp4')

async function openSheet(page: Page, lift: string) {
  await openApp(page)
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByRole('button', { name: /^Quads/ }).click()
  await page.getByRole('button', { name: 'Show lifts for 1 muscle' }).click()
  const lib = page.getByRole('dialog', { name: 'Lifts' })
  await lib.getByPlaceholder('Search lifts').fill(lift)
  await lib.getByRole('button', { name: new RegExp(lift) }).first().click()
  const sheet = page.getByRole('dialog', { name: lift })
  await expect(sheet).toBeVisible()
  return sheet
}

test('a lift with a clip plays it, and a tap pauses it', async ({ page }) => {
  test.skip(!HAS_CLIPS, 'no local demo clips')
  const sheet = await openSheet(page, 'Dumbbell goblet squat')
  const frame = sheet.getByTestId('lift-demo')
  await expect(frame).toBeVisible()
  await expect.poll(() => frame.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0)

  const video = frame.locator('video')
  const flags = await video.evaluate((v: HTMLVideoElement) => ({ muted: v.muted, loop: v.loop, playsInline: v.playsInline, controls: v.controls }))
  expect(flags).toEqual({ muted: true, loop: true, playsInline: true, controls: false })
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0))
    .toBe(true)
  // The clip fades in over its poster once it can play.
  await expect(video).toHaveCSS('opacity', '1')

  await frame.getByRole('button', { name: 'Pause demo' }).click()
  await expect(frame.getByRole('button', { name: 'Play demo' })).toBeVisible()
  expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
})

test('a lift without a clip shows no player, but the muscle map and cues', async ({ page }) => {
  const sheet = await openSheet(page, 'Barbell back squat')
  await expect(sheet.getByTestId('lift-demo')).toHaveCount(0)
  await expect(sheet.locator('svg[data-view="front"]').first()).toBeVisible()
  await expect(sheet.getByRole('heading', { name: 'Setup' })).toBeVisible()
  await expect(sheet.getByRole('heading', { name: 'Make it work for you' })).toBeVisible()
  await expect(sheet.getByRole('heading', { name: 'Refine your reps' })).toBeVisible()
  await expect(sheet.getByRole('heading', { name: 'Easier or more comfortable' })).toBeVisible()
  await expect(sheet.getByText(/no single required stance or depth/i)).toBeVisible()
})

test('reduced motion shows the poster and waits for a tap', async ({ page }) => {
  test.skip(!HAS_CLIPS, 'no local demo clips')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const sheet = await openSheet(page, 'Dumbbell goblet squat')
  const frame = sheet.getByTestId('lift-demo')
  await expect(frame.locator('img')).toBeVisible()
  const play = frame.getByRole('button', { name: 'Play demo' })
  await expect(play).toBeVisible()
  const video = frame.locator('video')
  expect(await video.evaluate((v: HTMLVideoElement) => v.paused && v.currentTime === 0)).toBe(true)

  await play.click()
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true)
  await expect(video).toHaveCSS('opacity', '1')
})

test('a failed clip leaves the poster and nothing to press', async ({ page }) => {
  test.skip(!HAS_CLIPS, 'no local demo clips')
  await page.route('**/demos/*.mp4', (r) => r.abort())
  const sheet = await openSheet(page, 'Dumbbell goblet squat')
  const frame = sheet.getByTestId('lift-demo')
  await expect(frame.locator('img')).toBeVisible()
  await expect(frame.locator('video')).toHaveCount(0)
  await expect(frame.locator('svg')).toHaveCount(0)
  await expect(frame.getByRole('button')).toHaveCount(0)
})

test('nothing in the sheet links to the video file', async ({ page }) => {
  const sheet = await openSheet(page, HAS_CLIPS ? 'Dumbbell goblet squat' : 'Barbell back squat')
  await expect(sheet.locator('a[href$=".mp4"], [download]')).toHaveCount(0)
})
