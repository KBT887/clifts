import { expect, test, type Locator, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

async function assertNoOverflow(page: Page, container?: Locator) {
  const docOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
  expect(docOverflow).toBe(false)
  if (container) {
    const boxOverflow = await container.evaluate((el) => el.scrollWidth > el.clientWidth + 1)
    expect(boxOverflow).toBe(false)
  }
}

async function assertCleanGymbuddiesLink(link: Locator) {
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', /^https:\/\/gymbuddies\.online\//)
  await expect(link).not.toHaveAttribute('href', /[?&]|utm_/i)
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', /noopener/)
  await expect(link).toHaveAttribute('rel', /noreferrer/)
}

async function completeOnboarding(page: Page, { name, coach }: { name: string; coach: 'Theo' | 'Tess' | 'Both' }) {
  const dialog = page.getByRole('dialog', { name: 'Build my plan' })
  await expect(dialog).toBeVisible()

  // Settle first-open logo intro if shown, then step through to builder.
  const welcomeScreen = dialog.locator('.welcome-screen')
  if (await welcomeScreen.isVisible().catch(() => false)) {
    const introState = await welcomeScreen.getAttribute('data-intro')
    if (introState) {
      await page.clock.fastForward(2500).catch(() => {})
      await welcomeScreen.click({ position: { x: 195, y: 200 } }).catch(() => {})
      await expect(welcomeScreen).not.toHaveAttribute('data-intro', /.+/)
    }
    await dialog.getByRole('button', { name: 'Get started' }).click()
    const cont = dialog.getByRole('button', { name: 'Continue in browser' })
    if (await cont.waitFor({ state: 'visible', timeout: 1500 }).then(() => true, () => false)) {
      await cont.click()
    }
  }

  // 4-day Upper/Lower schedules Mon, Tue, Thu, Fri (so Wed is a rest day!).
  await dialog.getByRole('button', { name: /4 days/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: /^Lifting consistently/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: 'Build fresh for me' }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: /^Build muscle & physique/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByRole('button', { name: /^Commercial Gym/ }).click()
  await dialog.getByRole('button', { name: 'Next · Personalize' }).click()
  await dialog.getByRole('button', { name: 'Skip', exact: true }).click()
  await dialog.getByRole('button', { name: 'Skip', exact: true }).click()

  await dialog.getByPlaceholder('First name').fill(name)
  await dialog.getByRole('group', { name: 'Choose your coach' }).getByRole('button', { name: coach, exact: true }).click()
  await dialog.getByRole('button', { name: 'Continue' }).click()

  // Verify CoachWelcome shows gymbuddies.online kit credit cleanly.
  const welcome = dialog.getByTestId('coach-welcome-screen')
  await expect(welcome).toBeVisible()
  const welcomeKitLink = welcome.getByTestId('welcome-kit-link')
  await assertCleanGymbuddiesLink(welcomeKitLink)
  await expect(welcomeKitLink).toContainText('gymbuddies.online')
  await expect(welcomeKitLink).toContainText('Gym Buddies Athleisure')
  await assertNoOverflow(page, dialog)

  await dialog.getByRole('button', { name: 'See my plan' }).click()
  await dialog.getByRole('button', { name: 'Save this plan' }).click()

  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  if (await gate.isVisible().catch(() => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(gate).toBeHidden()
  }
  await expect(dialog).toBeHidden()
}

test('Quit/relaunch greets for local time of day (morning -> afternoon -> evening), same-slot reload stays quiet, and Day 2/3 rotate outfits', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  // Day 1 morning: Monday 2026-12-14 09:00
  await page.clock.install({ time: new Date('2026-12-14T09:00:00') })
  await page.goto('/')
  await completeOnboarding(page, { name: 'Kelvin', coach: 'Theo' })

  // Right after onboarding in the same morning session -> Today cleanly, NO duplicate check-in.
  await expect(page.getByTestId('daily-coach-checkin')).toHaveCount(0)
  const day1Asset = await page.getByTestId('today-coach').getAttribute('data-coach-asset')
  expect(day1Asset).toMatch(/^m-kit[1-8]$/)
  await assertCleanGymbuddiesLink(page.getByTestId('today-kit-link'))
  await expect(page.getByTestId('today-kit-link')).toContainText('gymbuddies.online')

  // Same-session, same-slot reload (10:15 still morning) must NOT re-trigger the check-in.
  await page.clock.setFixedTime(new Date('2026-12-14T10:15:00'))
  await page.reload()
  await expect(page.getByTestId('today-coach')).toBeVisible()
  await expect(page.getByTestId('daily-coach-checkin')).toHaveCount(0)

  // Quitting the app and coming back in (fresh launch clears sessionStorage) -> starts from C' Lifts logo, blends away into Theo's Morning greeting!
  await page.evaluate(() => sessionStorage.clear())
  await page.reload()
  const checkinDialog = page.getByRole('dialog', { name: 'Daily check-in' })
  const logoSplash = checkinDialog.getByTestId('launch-logo-splash')
  await expect(logoSplash).toBeVisible()
  await expect(logoSplash).toContainText("C' Lifts")
  await expect(logoSplash).toContainText('Offline workout coach.')
  await expect(logoSplash).toContainText('No account, no ads.')
  await expect(logoSplash.getByTestId('kbtech-credit')).toContainText('Powered by')
  await expect(logoSplash.getByTestId('kbtech-credit')).toContainText('KBTech Global')
  await expect(logoSplash.locator('.welcome-rule-dot')).toBeVisible()
  const checkin = checkinDialog.getByTestId('daily-coach-checkin')
  await expect(logoSplash).toHaveCount(0, { timeout: 3500 })
  await expect(checkin).toHaveAttribute('data-launch', 'done')
  await expect(checkin).toBeVisible()
  await expect(checkin).toContainText('Morning check-in')
  await expect(checkin.getByTestId('daily-checkin-heading')).toContainText('Good morning, Kelvin.')
  await checkin.getByRole('button', { name: "See today's workout" }).click()
  await expect(checkin).toBeHidden()

  // Quitting a SECOND time and opening fresh plays the logo intro again, and tapping the splash blends right into the greeting.
  await page.evaluate(() => sessionStorage.clear())
  await page.reload()
  await expect(logoSplash).toBeVisible()
  await logoSplash.click()
  await expect(logoSplash).toHaveCount(0, { timeout: 2000 })
  await expect(checkin).toHaveAttribute('data-launch', 'done')
  await expect(checkin.getByTestId('daily-checkin-heading')).toContainText('Good morning, Kelvin.')
  await checkin.getByRole('button', { name: "See today's workout" }).click()
  await expect(checkin).toBeHidden()

  // Same day Afternoon (14:30, in-session reload without quitting) -> opens Afternoon greeting directly (no cold-boot logo splash).
  await page.clock.setFixedTime(new Date('2026-12-14T14:30:00'))
  await page.reload()
  await expect(checkin).toBeVisible()
  await expect(logoSplash).toHaveCount(0)
  await expect(checkin).toHaveAttribute('data-launch', 'done')
  await expect(checkin).toContainText('Afternoon check-in')
  await expect(checkin.getByTestId('daily-checkin-heading')).toContainText('Good afternoon, Kelvin.')
  await checkin.getByRole('button', { name: "See today's workout" }).click()
  await expect(checkin).toBeHidden()

  // Same day Evening (19:15) -> greets "Good evening, Kelvin."!
  await page.clock.setFixedTime(new Date('2026-12-14T19:15:00'))
  await page.reload()
  await expect(checkin).toBeVisible()
  await expect(checkin).toContainText('Evening check-in')
  await expect(checkin.getByTestId('daily-checkin-heading')).toContainText('Good evening, Kelvin.')
  await checkin.getByRole('button', { name: "See today's workout" }).click()
  await expect(checkin).toBeHidden()

  // Day 2 morning: Tuesday 2026-12-15 09:00 -> new rotating Day 2 outfit!
  await page.clock.setFixedTime(new Date('2026-12-15T09:00:00'))
  await page.reload()

  await expect(checkin).toBeVisible()
  const day2Img = checkin.locator('img[data-coach-asset]')
  await expect(day2Img).toBeVisible()
  const day2Asset = await day2Img.getAttribute('data-coach-asset')
  expect(day2Asset).toMatch(/^m-kit[1-8]$/)
  expect(day2Asset).not.toBe(day1Asset)
  await expect.poll(() => day2Img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true)

  // Warm time-of-day greeting for Kelvin, zero stranger re-introduction.
  const headingText = await checkin.getByTestId('daily-checkin-heading').innerText()
  const lineText = await checkin.getByTestId('daily-checkin-line').innerText()
  expect(headingText).toContain('Good morning, Kelvin.')
  expect(`${headingText} ${lineText}`).not.toMatch(/welcome to c['’]?\s*lifts|i['’]?m theo/i)
  await expect(checkin).toContainText('Theo')
  await expect(checkin.getByTestId('daily-checkin-disclosure')).toHaveText('Theo is an invented coach with scripted tips.')

  // Visible gymbuddies.online outfit link on the check-in briefing card.
  const checkinKitLink = checkin.getByTestId('daily-checkin-kit-link')
  await assertCleanGymbuddiesLink(checkinKitLink)
  await expect(checkinKitLink).toContainText("Today's outfit")
  await expect(checkinKitLink).toContainText('Gym Buddies Athleisure')
  await expect(checkinKitLink).toContainText('gymbuddies.online')
  await assertNoOverflow(page, checkinDialog)

  // Dismiss via "See today's workout" -> Today shows exact same Day 2 outfit.
  await checkin.getByRole('button', { name: "See today's workout" }).click()
  await expect(checkin).toBeHidden()
  await expect(page.getByTestId('today-coach')).toHaveAttribute('data-coach-asset', day2Asset!)

  // Reloading later in the SAME morning slot (11:00) must NOT re-show the check-in.
  await page.clock.setFixedTime(new Date('2026-12-15T11:00:00'))
  await page.reload()
  await expect(page.getByTestId('today-coach')).toBeVisible()
  await expect(page.getByTestId('daily-coach-checkin')).toHaveCount(0)

  // Day 3 morning: Wednesday 2026-12-16 09:00 (Rest day on 4-day Upper/Lower) -> new Day 3 outfit + recovery greeting!
  await page.clock.setFixedTime(new Date('2026-12-16T09:00:00'))
  await page.reload()

  await expect(checkin).toBeVisible()
  const day3Asset = await checkin.locator('img[data-coach-asset]').getAttribute('data-coach-asset')
  expect(day3Asset).toMatch(/^m-kit[1-8]$/)
  expect(day3Asset).not.toBe(day2Asset)
  await expect(checkin).toContainText('Rest day · Morning')
  await expect(checkin.getByTestId('daily-checkin-heading')).toContainText('Good morning, Kelvin.')
  await expect(checkin.getByRole('button', { name: 'Go to Today' })).toBeVisible()
  await assertCleanGymbuddiesLink(checkin.getByTestId('daily-checkin-kit-link'))
  await assertNoOverflow(page, checkinDialog)

  await checkin.getByRole('button', { name: 'Go to Today' }).click()
  await expect(checkin).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Rest day', exact: true })).toBeVisible()
  await assertCleanGymbuddiesLink(page.getByTestId('today-kit-link'))

  expect(errors).toEqual([])
})

test('Time-of-day greeting adapts automatically to the user location timezone for the exact same UTC instant', async ({ browser }) => {
  // Exact same UTC instant: 2026-12-14T13:30:00Z
  // - In America/Toronto (UTC-5): 08:30 AM -> "Good morning"
  // - In Asia/Tokyo (UTC+9):      22:30 PM -> "Late session"
  // - In Europe/London (UTC+0):   13:30 PM -> "Good afternoon"
  const utcInstant = Date.parse('2026-12-14T13:30:00Z')

  for (const [tz, expected] of [
    ['America/Toronto', 'Good morning, Kelvin.'],
    ['Europe/London', 'Good afternoon, Kelvin.'],
    ['Asia/Tokyo', 'Late session, Kelvin?'],
  ] as const) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      timezoneId: tz,
    })
    const page = await context.newPage()
    await page.clock.install({ time: utcInstant })
    await page.goto('/')
    await completeOnboarding(page, { name: 'Kelvin', coach: 'Theo' })
    // Simulate quitting and relaunching in that user's timezone.
    await page.evaluate(() => sessionStorage.clear())
    await page.reload()
    const checkin = page.getByTestId('daily-coach-checkin')
    await expect(checkin).toBeVisible()
    await expect(checkin.getByTestId('daily-checkin-heading')).toContainText(expected)
    await context.close()
  }
})

test('Returning-day check-in honors Tess choice, is suppressed by active workout, deep links, and showCoach: false, and hides kit links when coach is off', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  // Day 1: Monday 2026-12-14 with Tess chosen.
  await page.clock.install({ time: new Date('2026-12-14T09:00:00') })
  await page.goto('/')
  await completeOnboarding(page, { name: 'Maya', coach: 'Tess' })

  // Day 2: Tuesday -> Tess greets in her Day 2 outfit, and Start workout jumps straight to LiveSession.
  await page.clock.setFixedTime(new Date('2026-12-15T09:00:00'))
  await page.reload()

  const checkinDialog = page.getByRole('dialog', { name: 'Daily check-in' })
  const checkin = checkinDialog.getByTestId('daily-coach-checkin')
  await expect(checkin).toBeVisible()
  await expect(checkin.locator('img[data-coach-asset]')).toHaveAttribute('data-coach-asset', /^f-kit[1-6]$/)
  await expect(checkin).toContainText('Tess')

  await checkin.getByRole('button', { name: 'Start workout' }).click()
  await expect(checkin).toBeHidden()
  const live = page.getByRole('dialog').first()
  await expect(live).toBeVisible()
  // Active live sets stay 100% clean: zero coach figures and zero gymbuddies links!
  await expect(live.locator('[data-coach-asset]')).toHaveCount(0)
  await expect(live.locator('a[href*="gymbuddies.online"]')).toHaveCount(0)

  // Log 1 set so an active workout is in progress.
  await live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ }).click()

  // Day 3 with an active mid-workout session -> auto-resumes LiveSession WITHOUT daily check-in interrupting!
  await page.clock.setFixedTime(new Date('2026-12-16T09:00:00'))
  await page.reload()
  await expect(page.getByTestId('daily-coach-checkin')).toHaveCount(0)
  await expect(page.getByRole('dialog').first().getByRole('button', { name: /^Log (warm-up|set \d+)$/ })).toBeVisible()

  // Discard the active workout so we can test deep-link suppression & showCoach: false.
  const activeDialog = page.getByRole('dialog').first()
  await activeDialog.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByText(/in progress/)).toBeVisible()
  await page.getByRole('button', { name: 'Resume', exact: true }).click()
  await activeDialog.getByRole('button', { name: 'Discard workout' }).click()
  await activeDialog.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(activeDialog).toBeHidden()

  // Day 4 opened via deep link (#/plan) -> suppresses check-in so deep link isn't blocked.
  await page.clock.setFixedTime(new Date('2026-12-17T09:00:00'))
  await page.goto('/#/plan')
  await expect(page.getByRole('dialog', { name: 'Week plan' })).toBeVisible()
  await expect(page.getByTestId('daily-coach-checkin')).toHaveCount(0)
  await page.getByRole('dialog', { name: 'Week plan' }).getByRole('button', { name: 'Close' }).click()

  // Toggle Show the coach OFF in Settings -> hides kit links in Settings, Today, and suppresses Day 5 check-in!
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await assertCleanGymbuddiesLink(settings.getByTestId('settings-coach-kit-link'))
  await assertCleanGymbuddiesLink(settings.getByTestId('settings-about-kit-link'))
  await settings.getByRole('switch', { name: 'Show the coach' }).click()
  await expect(settings.getByTestId('settings-coach-kit-link')).toHaveCount(0)
  await expect(settings.getByTestId('settings-about-kit-link')).toHaveCount(0)
  await settings.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByTestId('today-kit-link')).toHaveCount(0)

  // Day 5 with showCoach: false -> daily check-in MUST NOT appear.
  await page.clock.setFixedTime(new Date('2026-12-18T09:00:00'))
  await page.reload()
  await expect(page.getByTestId('daily-coach-checkin')).toHaveCount(0)
  await expect(page.getByTestId('today-kit-link')).toHaveCount(0)

  expect(errors).toEqual([])
})

test('gymbuddies.online kit links appear cleanly across Today, CoachSheet (per-item + partner + View kit), Settings, and Finish (never active live sets)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)

  // 1. Today shows compact gymbuddies.online link.
  await assertCleanGymbuddiesLink(page.getByTestId('today-kit-link'))
  await expect(page.getByTestId('today-kit-link')).toContainText('gymbuddies.online')

  // 2. CoachSheet makes every individual kit item row tappable + visible gymbuddies.online credit + View kit button.
  await page.getByTestId('today-coach').click()
  const coachSheet = page.getByRole('dialog', { name: 'Coach' })
  await expect(coachSheet).toBeVisible()
  const items = coachSheet.getByTestId('coach-sheet-kit-item')
  const count = await items.count()
  expect(count).toBeGreaterThan(0)
  for (let i = 0; i < count; i++) {
    await assertCleanGymbuddiesLink(items.nth(i))
  }
  await assertCleanGymbuddiesLink(coachSheet.getByTestId('coach-sheet-partner-link'))
  await expect(coachSheet.getByTestId('coach-sheet-partner-link')).toContainText('gymbuddies.online')
  await assertCleanGymbuddiesLink(coachSheet.getByRole('link', { name: 'View kit' }))
  await assertNoOverflow(page, coachSheet)
  await coachSheet.getByRole('button', { name: 'Close' }).click()

  // 3. SettingsSheet shows Today's kit + About credit links.
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await assertCleanGymbuddiesLink(settings.getByTestId('settings-coach-kit-link'))
  await expect(settings.getByTestId('settings-coach-kit-link')).toContainText('gymbuddies.online')
  await assertCleanGymbuddiesLink(settings.getByTestId('settings-about-kit-link'))
  await settings.getByRole('button', { name: 'Close' }).click()

  // 4. LiveSession active sets have ZERO gymbuddies links; Finish summary shows finish-kit-link cleanly.
  await page.getByRole('button', { name: 'Start workout' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
  await gate.getByRole('button', { name: 'Accept and continue' }).click()
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  await expect(live.locator('a[href*="gymbuddies.online"]')).toHaveCount(0)

  // Complete all 15 working sets in sample Upper A to reach Finish summary.
  for (let i = 0; i < 15; i++) {
    await live.getByRole('button', { name: `Log set ${i % 3 + 1}`, exact: true }).click()
  }
  await expect(live.getByRole('heading', { name: 'All sets logged' })).toBeVisible()
  const finishKitLink = live.getByTestId('finish-kit-link')
  await assertCleanGymbuddiesLink(finishKitLink)
  await expect(finishKitLink).toContainText('gymbuddies.online')
  await assertNoOverflow(page, live)

  expect(errors).toEqual([])
})

test('Coach greeting Share button uses Web Share API when supported and falls back to clipboard copy cleanly', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  // 1. Native Web Share path (plus AbortError cancel stays quiet).
  await page.addInitScript(() => {
    const win = window as unknown as { __shared?: unknown[]; __shareCancel?: boolean }
    win.__shared = []
    win.__shareCancel = false
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: Record<string, string>) => {
        const active = navigator.userActivation ? navigator.userActivation.isActive : true
        if (win.__shareCancel) throw new DOMException('User cancelled', 'AbortError')
        win.__shared?.push({ ...data, _gestureActive: String(active) })
      },
    })
  })

  await page.clock.install({ time: new Date('2026-12-14T09:00:00') })
  await page.goto('/')
  await completeOnboarding(page, { name: 'Kelvin', coach: 'Theo' })

  await page.evaluate(() => sessionStorage.clear())
  await page.reload()

  const checkinDialog = page.getByRole('dialog', { name: 'Daily check-in' })
  const logoSplash = checkinDialog.getByTestId('launch-logo-splash')
  await expect(logoSplash).toBeVisible()
  await logoSplash.click()
  await expect(logoSplash).toHaveCount(0, { timeout: 2500 })

  const shareBtn = checkinDialog.getByTestId('daily-checkin-share')
  await expect(shareBtn).toBeVisible()
  await expect(shareBtn).toContainText('Share')
  const box = await shareBtn.boundingBox()
  expect(box && box.height >= 44 && box.width >= 44).toBe(true)

  // Cancel stays quiet
  await page.evaluate(() => {
    ;(window as unknown as { __shareCancel?: boolean }).__shareCancel = true
  })
  await shareBtn.click()
  await expect(shareBtn).toContainText('Share')

  // Real share sends canonical URL with zero user data / tracking
  await page.evaluate(() => {
    ;(window as unknown as { __shareCancel?: boolean }).__shareCancel = false
  })
  await shareBtn.click()
  await expect(shareBtn).toContainText('Shared')
  const shared = await page.evaluate(() => (window as unknown as { __shared?: Array<Record<string, string>> }).__shared)
  expect(shared).toHaveLength(1)
  expect(shared?.[0]).toEqual({
    title: "C' Lifts",
    text: 'Offline workout coach. No account, no ads. Installs from your browser like an app.',
    url: 'https://get.clifts.ghostaistudio.dev/',
    _gestureActive: 'true',
  })
  await assertNoOverflow(page, checkinDialog)

  // Dismiss to Today and verify Web Share from Today on phone (390px) and tablet (1024px) viewports.
  await checkinDialog.getByRole('button', { name: "See today's workout" }).click()
  await expect(checkinDialog).toBeHidden()
  const todayShare = page.getByTestId('today-share')
  await expect(todayShare).toBeVisible()
  await todayShare.click()
  await expect(todayShare).toHaveAttribute('aria-label', "Shared C' Lifts")
  const sharedBoth = await page.evaluate(() => (window as unknown as { __shared?: Array<Record<string, string>> }).__shared)
  expect(sharedBoth).toHaveLength(2)
  expect(sharedBoth?.[1]).toEqual(shared?.[0])
  await page.setViewportSize({ width: 1024, height: 900 })
  await expect(todayShare).toBeVisible()
  const tabletBox = await todayShare.boundingBox()
  expect(tabletBox && tabletBox.height >= 44 && tabletBox.width >= 44).toBe(true)
  await assertNoOverflow(page)
  await page.setViewportSize({ width: 320, height: 568 })
  await expect(todayShare).toBeVisible()
  await assertNoOverflow(page)
  await page.setViewportSize({ width: 390, height: 844 })

  // 2. Clipboard fallback path when navigator.share is absent (e.g. desktop browsers).
  await page.addInitScript(() => {
    const win = window as unknown as { __copied?: string[] }
    win.__copied = []
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          win.__copied?.push(text)
        },
      },
    })
  })

  await page.evaluate(() => sessionStorage.clear())
  await page.reload()
  await expect(logoSplash).toBeVisible()
  await logoSplash.click()
  await expect(logoSplash).toHaveCount(0, { timeout: 2500 })

  await expect(shareBtn).toContainText('Share')
  await shareBtn.click()
  await expect(shareBtn).toContainText('Link copied')
  const copied = await page.evaluate(() => (window as unknown as { __copied?: string[] }).__copied)
  expect(copied).toEqual(['https://get.clifts.ghostaistudio.dev/'])
  await expect(checkinDialog.locator('[role="status"]')).toContainText("C' Lifts link copied.")
  await assertNoOverflow(page, checkinDialog)

  // Dismiss to Today and verify the Today top-bar Share button works too (clipboard fallback + 48px target).
  await checkinDialog.getByRole('button', { name: "See today's workout" }).click()
  await expect(checkinDialog).toBeHidden()
  await expect(todayShare).toBeVisible()
  const tBox = await todayShare.boundingBox()
  expect(tBox && tBox.height >= 44 && tBox.width >= 44).toBe(true)
  await todayShare.click()
  await expect(page.getByText('Copied', { exact: true })).toBeVisible()
  const copiedAll = await page.evaluate(() => (window as unknown as { __copied?: string[] }).__copied)
  expect(copiedAll).toEqual(['https://get.clifts.ghostaistudio.dev/', 'https://get.clifts.ghostaistudio.dev/'])
  await assertNoOverflow(page)

  expect(errors).toEqual([])
})

test('iPhone Home Screen standalone PWA restarts from logo splash + greeting even when iOS persists sessionStorage and a panel hash', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await page.clock.install({ time: new Date('2026-12-14T09:00:00') })
  await page.goto('/')
  await completeOnboarding(page, { name: 'Kelvin', coach: 'Theo' })

  // Emulate iOS Home Screen standalone PWA where swipe-up quit persisted sessionStorage AND #/lifts hash,
  // while reopening from the Home Screen icon starts a fresh top-level `navigate` document load.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { configurable: true, value: true })
  })
  await page.goto('/?relaunch=1#/lifts')

  const checkinDialog = page.getByRole('dialog', { name: 'Daily check-in' })
  const logoSplash = checkinDialog.getByTestId('launch-logo-splash')
  await expect(logoSplash).toBeVisible()
  await expect(logoSplash.getByTestId('kbtech-credit')).toContainText('KBTech Global')
  await logoSplash.click()
  await expect(logoSplash).toHaveCount(0, { timeout: 2500 })
  await expect(checkinDialog.getByTestId('daily-checkin-heading')).toContainText('Good morning, Kelvin.')
  expect(new URL(page.url()).hash).toBe('')
  await checkinDialog.getByRole('button', { name: "See today's workout" }).click()
  await expect(checkinDialog).toBeHidden()

  // An in-app reload (Pull-to-Refresh, navType === 'reload') inside the same slot stays cleanly on Today.
  await page.reload()
  await expect(page.getByTestId('today-coach')).toBeVisible()
  await expect(page.getByTestId('daily-coach-checkin')).toHaveCount(0)

  expect(errors).toEqual([])
})
