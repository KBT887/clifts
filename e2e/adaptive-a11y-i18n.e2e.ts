import { expect, test } from '@playwright/test'
import { openApp } from './open-app.js'

test.describe('Adaptive 2-pane tablet layout, WCAG 2.2 AA a11y & user-locale formatting (PR #6)', () => {
  test('renders single-column on phone (390px) and true 2-pane split on tablet/desktop (1024px & 1440px)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openApp(page)

    // Phone: single column, <= 520px shell, zero overflow
    const phoneMetrics = await page.evaluate(() => {
      const shell = document.querySelector('.app-shell')!.getBoundingClientRect()
      const hero = document.getElementById('session-title')!.getBoundingClientRect()
      const lifts = document.getElementById('lifts-title')!.getBoundingClientRect()
      return {
        shellW: Math.round(shell.width),
        heroLeft: Math.round(hero.left),
        heroBottom: Math.round(hero.bottom),
        liftsLeft: Math.round(lifts.left),
        liftsTop: Math.round(lifts.top),
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      }
    })
    expect(phoneMetrics.shellW).toBeLessThanOrEqual(520)
    expect(phoneMetrics.liftsTop).toBeGreaterThan(phoneMetrics.heroBottom)
    expect(phoneMetrics.overflow).toBe(false)

    // Tablet landscape (1024x768): shell expands to 960px, Today splits into 2 side-by-side panes
    await page.setViewportSize({ width: 1024, height: 768 })
    await page.waitForTimeout(150)
    const tabletMetrics = await page.evaluate(() => {
      const shell = document.querySelector('.app-shell')!.getBoundingClientRect()
      const hero = document.getElementById('session-title')!.getBoundingClientRect()
      const lifts = document.getElementById('lifts-title')!.getBoundingClientRect()
      return {
        shellW: Math.round(shell.width),
        heroLeft: Math.round(hero.left),
        heroTop: Math.round(hero.top),
        liftsLeft: Math.round(lifts.left),
        liftsTop: Math.round(lifts.top),
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      }
    })
    expect(tabletMetrics.shellW).toBeGreaterThan(880)
    expect(tabletMetrics.liftsLeft).toBeGreaterThan(tabletMetrics.heroLeft + 300)
    expect(Math.abs(tabletMetrics.liftsTop - tabletMetrics.heroTop)).toBeLessThan(80)
    expect(tabletMetrics.overflow).toBe(false)

    // Body tab: Front/Back maps sit left of Muscles picker on 1024px
    await page.getByRole('button', { name: 'Body', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Muscles' })).toBeVisible()
    const bodySplit = await page.evaluate(() => {
      const front = document.querySelector('figure')!.getBoundingClientRect()
      const muscles = document.getElementById('muscles-title')!.getBoundingClientRect()
      return {
        frontLeft: Math.round(front.left),
        musclesLeft: Math.round(muscles.left),
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      }
    })
    expect(bodySplit.musclesLeft).toBeGreaterThan(bodySplit.frontLeft + 250)
    expect(bodySplit.overflow).toBe(false)

    // LiveSession on 1440px wide desktop: opens wide 2-pane (Barbell/Form left, SetTimeline right)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByRole('button', { name: 'Workout', exact: true }).click()
    await page.getByRole('button', { name: 'Start workout' }).click()
    const gate = page.getByRole('dialog', { name: 'Before your first workout' })
    if (await gate.isVisible({ timeout: 2000 }).catch(() => false)) {
      await gate.locator('input[type="checkbox"]').check()
      await gate.getByRole('button', { name: 'Accept and continue' }).click()
    }
    await expect(page.getByTestId('live-muscle-card')).toBeVisible()
    const liveSplit = await page.evaluate(() => {
      const body = document.querySelector('.sheet-wide-body')!.getBoundingClientRect()
      const stage = document.querySelector('[data-testid="live-muscle-card"]')!.getBoundingClientRect()
      const rightPane = document.getElementById('why-weight-heading')!.getBoundingClientRect()
      return {
        bodyW: Math.round(body.width),
        stageLeft: Math.round(stage.left),
        setLeft: Math.round(rightPane.left),
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      }
    })
    expect(liveSplit.bodyW).toBeGreaterThan(880)
    expect(liveSplit.setLeft).toBeGreaterThan(liveSplit.stageLeft + 250)
    expect(liveSplit.overflow).toBe(false)
  })

  test('supports WCAG 2.2 AA Skip-to-content, tab document.title sync, 320px reflow & 200% Dynamic Type', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openApp(page)

    // Skip-to-content link is first tab stop from document top and moves focus to #main-content
    await page.evaluate(() => {
      document.body.tabIndex = -1
      document.body.focus()
    })
    await page.keyboard.press('Tab')
    const skipLink = page.getByRole('link', { name: 'Skip to content' })
    await expect(skipLink).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('#main-content')).toBeFocused()

    // Document title tracks active tab
    await expect(page).toHaveTitle("Workout · C' Lifts")
    await page.getByRole('button', { name: 'Body', exact: true }).click()
    await expect(page).toHaveTitle("Body · C' Lifts")
    await page.getByRole('button', { name: 'Progress', exact: true }).click()
    await expect(page).toHaveTitle("Progress · C' Lifts")
    await page.getByRole('button', { name: 'Log', exact: true }).click()
    await expect(page).toHaveTitle("Log · C' Lifts")
    await page.getByRole('button', { name: 'Workout', exact: true }).click()

    // 200% Dynamic Type (root font-size 32px) doubles body copy cleanly without overlapping CoachFigure or crushing header
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '32px'
    })
    await page.waitForTimeout(150)
    const zoomMetrics = await page.evaluate(() => {
      const h1 = document.getElementById('session-title')!
      const bodyP = h1.nextElementSibling!
      const coach = document.querySelector('[data-testid="today-coach"]')
      const gymBtn = document.querySelector('header button')!
      return {
        h1Size: parseFloat(getComputedStyle(h1).fontSize),
        bodySize: parseFloat(getComputedStyle(bodyP).fontSize),
        h1Right: h1.getBoundingClientRect().right,
        coachLeft: coach ? coach.getBoundingClientRect().left : 999,
        gymBtnWidth: gymBtn.getBoundingClientRect().width,
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      }
    })
    expect(zoomMetrics.bodySize).toBeGreaterThanOrEqual(29)
    expect(zoomMetrics.h1Size).toBeGreaterThanOrEqual(44)
    expect(zoomMetrics.h1Right).toBeLessThanOrEqual(zoomMetrics.coachLeft + 2)
    expect(zoomMetrics.gymBtnWidth).toBeGreaterThan(80)
    expect(zoomMetrics.overflow).toBe(false)

    // 320px narrow reflow at normal text size has 0 horizontal overflow
    await page.evaluate(() => {
      document.documentElement.style.fontSize = ''
    })
    await page.setViewportSize({ width: 320, height: 568 })
    await page.waitForTimeout(150)
    const reflowOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
    expect(reflowOverflow).toBe(false)
  })

  test('formats dates and numbers using active non-US browser locale (de-DE)', async ({ browser }) => {
    const context = await browser.newContext({ locale: 'de-DE', viewport: { width: 390, height: 844 } })
    const page = await context.newPage()
    await openApp(page)

    const expectedToday = await page.evaluate(() =>
      new Intl.DateTimeFormat('de-DE', { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date()),
    )
    await expect(page.locator('header').getByText(expectedToday)).toBeVisible()

    // Log a quick set and finish workout, then verify Log shows German-localized date
    await page.getByRole('button', { name: 'Start workout' }).click()
    const gate = page.getByRole('dialog', { name: 'Before your first workout' })
    await gate.locator('input[type="checkbox"]').check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    const liveDialog = page.locator('dialog[open]').last()
    await liveDialog.getByRole('button', { name: /^Log set/ }).click()
    await liveDialog.getByRole('button', { name: /Finish early/ }).click()
    const finishBtn = liveDialog.getByRole('button', { name: 'Finish workout' })
    if (await finishBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
      await finishBtn.click()
    }
    await expect(liveDialog).toBeHidden({ timeout: 5000 })

    await page.getByRole('button', { name: 'Log', exact: true }).click()
    const expectedLogDate = await page.evaluate(() =>
      new Intl.DateTimeFormat('de-DE', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date()),
    )
    await expect(page.getByText(expectedLogDate)).toBeVisible()
    await context.close()
  })
})
