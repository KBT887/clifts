import { expect, test, type Locator, type Page } from '@playwright/test'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

async function stepToCoachWelcome(page: Page, coach: 'Theo' | 'Tess' | 'Both' = 'Theo') {
  const dialog = page.getByRole('dialog', { name: 'Build my plan' })
  await expect(dialog).toBeVisible()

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

  await dialog.getByPlaceholder('First name').fill('Kelvin')
  await dialog.getByRole('group', { name: 'Choose your coach' }).getByRole('button', { name: coach, exact: true }).click()
  await dialog.getByRole('button', { name: 'Continue' }).click()

  const welcome = dialog.getByTestId('coach-welcome-screen')
  await expect(welcome).toBeVisible()
  return { dialog, welcome }
}

async function dragVertically(page: Page, locator: Locator, deltaY: number) {
  const box = await locator.boundingBox()
  expect(box).not.toBeNull()
  const cx = box!.x + box!.width / 2
  const cy = box!.y + Math.min(box!.height / 2, 48)
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  const steps = 10
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(cx, cy + (deltaY * i) / steps)
  }
  await page.mouse.up()
}

test('CoachWelcome shows red shorts by default and lets users drag the Personalized for you card down to see the full fit', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await page.clock.install({ time: new Date('2026-12-14T09:00:00') })
  await page.goto('/')
  const { dialog, welcome } = await stepToCoachWelcome(page, 'Theo')

  const img = welcome.locator('img[data-coach-asset="m-ready"]')
  const card = welcome.getByTestId('coach-spotlight-card')
  const stage = welcome.getByTestId('coach-spotlight-stage')
  const toggle = welcome.getByTestId('coach-fit-toggle')

  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true)
  await expect(card).toHaveAttribute('data-fit-state', 'briefing')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(toggle).toContainText('Full fit')

  // Default 3/4 framing exposes Theo's red shorts (52%..71% of portrait height) above the briefing card.
  const imgBoxDefault = await img.boundingBox()
  const cardBoxDefault = await card.boundingBox()
  expect(imgBoxDefault).not.toBeNull()
  expect(cardBoxDefault).not.toBeNull()
  const visibleFraction = (cardBoxDefault!.y - imgBoxDefault!.y) / imgBoxDefault!.height
  expect(visibleFraction).toBeGreaterThanOrEqual(0.67)
  expect(visibleFraction).toBeLessThan(0.88)

  // Drag the "Personalized for you / Welcome to C' Lifts." intro block DOWN to reveal the full head-to-sneakers fit.
  await dragVertically(page, welcome.getByTestId('coach-welcome-heading'), 150)
  await expect(card).toHaveAttribute('data-fit-state', 'full')
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(toggle).toContainText('Briefing')

  // Wait for smooth drawer transition to finish and verify 100% of portrait & stage sit cleanly above the card.
  await expect.poll(async () => {
    const sb = await stage.boundingBox()
    const cb = await card.boundingBox()
    return sb && cb ? Math.round(cb.y - (sb.y + sb.height)) : -999
  }).toBeGreaterThanOrEqual(4)

  const imgBoxFull = await img.boundingBox()
  const cardBoxFull = await card.boundingBox()
  expect(cardBoxFull!.y).toBeGreaterThan(imgBoxFull!.y + imgBoxFull!.height)

  // Switching Coach on deck while in Full Fit keeps Full Fit open so users can inspect Both and Tess outfits too.
  await welcome.getByRole('group', { name: 'Coach on deck' }).getByRole('button', { name: 'Both', exact: true }).click()
  await expect(card).toHaveAttribute('data-fit-state', 'full')
  await expect(welcome.locator('img[data-coach-asset]')).toHaveCount(2)
  await welcome.getByRole('group', { name: 'Coach on deck' }).getByRole('button', { name: 'Tess', exact: true }).click()
  await expect(card).toHaveAttribute('data-fit-state', 'full')
  await expect(welcome.locator('img[data-coach-asset="f-ready"]')).toBeVisible()

  // Drag the card back UP to return to the briefing layout.
  await dragVertically(page, welcome.getByTestId('coach-welcome-heading'), -150)
  await expect(card).toHaveAttribute('data-fit-state', 'briefing')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')

  // Single-tap Full fit button also toggles cleanly (WCAG 2.5.7 dragging alternative).
  await toggle.click()
  await expect(card).toHaveAttribute('data-fit-state', 'full')
  await welcome.getByTestId('coach-spotlight-handle').click()
  await expect(card).toHaveAttribute('data-fit-state', 'briefing')

  // Complete onboarding to test Day 2 DailyCoachCheckin drag-reveal too.
  await welcome.getByRole('group', { name: 'Coach on deck' }).getByRole('button', { name: 'Theo', exact: true }).click()
  await dialog.getByRole('button', { name: 'See my plan' }).click()
  await dialog.getByRole('button', { name: 'Save this plan' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  if (await gate.isVisible().catch(() => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(gate).toBeHidden()
  }
  await expect(dialog).toBeHidden()

  // Advance to Day 2 -> Returning-day DailyCoachCheckin also exposes shorts by default and drags down for full fit.
  await page.clock.setFixedTime(new Date('2026-12-15T09:00:00'))
  await page.reload()

  const checkin = page.getByTestId('daily-coach-checkin')
  await expect(checkin).toBeVisible()
  const dailyImg = checkin.locator('img[data-coach-asset]')
  const dailyCard = checkin.getByTestId('coach-spotlight-card')
  const dailyStage = checkin.getByTestId('coach-spotlight-stage')
  await expect.poll(() => dailyImg.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true)

  const dailyImgDefault = await dailyImg.boundingBox()
  const dailyCardDefault = await dailyCard.boundingBox()
  expect((dailyCardDefault!.y - dailyImgDefault!.y) / dailyImgDefault!.height).toBeGreaterThanOrEqual(0.67)

  await dragVertically(page, checkin.getByTestId('daily-checkin-heading'), 150)
  await expect(dailyCard).toHaveAttribute('data-fit-state', 'full')
  await expect.poll(async () => {
    const sb = await dailyStage.boundingBox()
    const cb = await dailyCard.boundingBox()
    return sb && cb ? Math.round(cb.y - (sb.y + sb.height)) : -999
  }).toBeGreaterThanOrEqual(4)

  const docOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
  expect(docOverflow).toBe(false)
  expect(errors).toEqual([])
})
