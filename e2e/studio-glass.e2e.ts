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

async function readMaterial(loc: Locator) {
  return loc.evaluate((el) => {
    const cs = getComputedStyle(el)
    return {
      backgroundColor: cs.backgroundColor,
      backgroundImage: cs.backgroundImage,
      color: cs.color,
      backdropFilter: cs.backdropFilter || cs.getPropertyValue('-webkit-backdrop-filter'),
    }
  })
}

test('Studio Glass material system: zero One Sweep, Liquid glass CTA, Emerald progress, frosted chrome & reduced-transparency fallback', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  // 1) Onboarding first-open: settle welcome intro, enter step 1, verify zero .bg-sweep + Competition Emerald progress bar.
  await page.goto('/')
  const build = page.getByRole('dialog', { name: 'Build my plan' })
  await expect(build).toBeVisible()
  await expect(build.locator('.welcome-screen')).not.toHaveAttribute('data-intro', /.+/, { timeout: 4000 })
  await build.getByRole('button', { name: 'Get started' }).click()
  const continueInBrowser = build.getByRole('button', { name: 'Continue in browser' })
  if (await continueInBrowser.isVisible({ timeout: 2000 }).catch(() => false)) {
    await continueInBrowser.click()
  }
  await expect(build.getByText('Your plan / 1 of 4')).toBeVisible()
  await expect(build.locator('.bg-sweep')).toHaveCount(0)
  await expect(build.locator('.bg-progress')).toHaveCount(1)
  await assertNoHorizontalOverflow(page, build)

  await build.getByRole('button', { name: 'Close' }).click()
  await expect(build).toBeHidden()

  // 2) Today (Dark): Liquid Chalk CTA, frosted TabBar dock, zero .bg-sweep, no horizontal overflow.
  await expect(page.locator('.bg-sweep')).toHaveCount(0)
  await page.getByRole('button', { name: /Sets this week/ }).click()
  await expect(page.locator('.bg-progress').first()).toBeVisible()
  await assertNoHorizontalOverflow(page)

  const startBtn = page.getByRole('button', { name: 'Start workout' })
  const darkCta = await readMaterial(startBtn)
  // Liquid glass CTA: frosted, blurred, the floor reads through.
  expect(darkCta.backgroundColor).toBe('rgba(255, 255, 255, 0.2)')
  expect(darkCta.backdropFilter).toContain('blur(8px)')
  expect(darkCta.color).toBe('rgb(246, 246, 243)')

  const nav = page.getByRole('navigation', { name: 'Main' })
  const darkNav = await readMaterial(nav)
  expect(darkNav.backdropFilter).toContain('blur(22px)')

  // Emulate prefers-reduced-transparency: reduce -> TabBar switches to solid opaque #222428 and backdrop-filter: none.
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
  })
  const darkNavSolid = await readMaterial(nav)
  expect(darkNavSolid.backdropFilter).toBe('none')
  expect(darkNavSolid.backgroundColor).toBe('rgb(34, 36, 40)')

  // Restore normal transparency.
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value: 'no-preference' }],
  })
  await expect.poll(async () => (await readMaterial(nav)).backdropFilter).toContain('blur(22px)')

  // 3) Today (Light): Obsidian Glass CTA, frosted chalk TabBar, reduced-transparency solid #f6f6f4 fallback.
  await setTheme(page, 'Light')
  await expect(page.locator('.bg-sweep')).toHaveCount(0)
  await assertNoHorizontalOverflow(page)

  const lightCta = await readMaterial(startBtn)
  expect(lightCta.backgroundColor).toBe('rgba(22, 23, 26, 0.8)')
  expect(lightCta.backdropFilter).toContain('blur(8px)')
  expect(lightCta.color).toBe('rgb(246, 246, 244)')

  const lightNav = await readMaterial(nav)
  expect(lightNav.backdropFilter).toContain('blur(22px)')

  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
  })
  const lightNavSolid = await readMaterial(nav)
  expect(lightNavSolid.backdropFilter).toBe('none')
  expect(lightNavSolid.backgroundColor).toBe('rgb(246, 246, 244)')

  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value: 'no-preference' }],
  })

  // Switch back to Dark for LiveSession & Progress checks.
  await setTheme(page, 'Dark')

  // 4) LiveSession + RestTimerDock: zero .bg-sweep, frosted RestTimerDock + solid fallback, Competition Emerald done badge & rest bar.
  await startBtn.click()
  await acceptClickwrapIfOpen(page)
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  await expect(live.locator('.bg-sweep')).toHaveCount(0)
  await assertNoHorizontalOverflow(page, live)

  const logBtn = live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ })
  // Log enough sets to complete a working set and bring up the RestTimerDock.
  await logBtn.click()
  const restDock = live.getByRole('region', { name: 'Rest timer' })
  await expect(restDock).toBeVisible()
  await expect(live.locator('.bg-sweep')).toHaveCount(0)
  await expect(restDock.locator('.bg-progress')).toHaveCount(1)

  const darkRest = await readMaterial(restDock)
  expect(darkRest.backdropFilter).toContain('blur(22px)')

  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
  })
  const darkRestSolid = await readMaterial(restDock)
  expect(darkRestSolid.backdropFilter).toBe('none')
  expect(darkRestSolid.backgroundColor).toBe('rgb(34, 36, 40)')

  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value: 'no-preference' }],
  })

  // Log a few working sets and finish early so Progress renders StreakCard + TrendChart.
  for (let i = 0; i < 4; i++) {
    await logBtn.click()
  }
  await live.getByRole('button', { name: /Finish early/ }).click()
  await expect(live).toBeHidden()

  // 5) Progress: zero .bg-sweep, Competition Emerald StreakCard + TrendChart, no overflow.
  await tab(page, 'Progress').click()
  await expect(page.getByRole('heading', { name: 'Progress' })).toBeVisible()
  await expect(page.getByTestId('progress-streak')).toBeVisible()
  await expect(page.locator('.bg-sweep')).toHaveCount(0)
  await expect(page.getByTestId('progress-streak').locator('.bg-progress').first()).toBeVisible()
  await assertNoHorizontalOverflow(page)

  // Verify no rainbow sweep hex colors appear in any TrendChart SVG stop.
  const rainbowStops = await page.evaluate(() =>
    Array.from(document.querySelectorAll('svg linearGradient stop')).filter((s) =>
      /#(ff6b63|fa7a3c|eaa53a|a9b84e|5bb576)/i.test(s.getAttribute('stop-color') ?? ''),
    ).length,
  )
  expect(rainbowStops).toBe(0)

  // Open Progress in Light too and verify zero overflow.
  await tab(page, 'Workout').click()
  await setTheme(page, 'Light')
  await tab(page, 'Progress').click()
  await expect(page.getByTestId('progress-streak')).toBeVisible()
  await assertNoHorizontalOverflow(page)

  await cdp.detach()
  expect(errors).toEqual([])
})

test('Studio Glass on returning-user open keeps zero console errors', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await openApp(page)
  await expect(page.locator('.bg-sweep')).toHaveCount(0)
  expect(errors).toEqual([])
})
