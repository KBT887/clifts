import { expect, test } from '@playwright/test'
import { openApp } from './open-app.js'

test.describe('On-device private AI Theo & Tess (Option B)', () => {
  test('opens Ask Coach from Today with 0 external requests, enforces medical/persona guardrails, and applies a 1-tap swap', async ({
    page,
  }) => {
    const externalUrls: string[] = []
    page.on('request', (req) => {
      const url = req.url()
      if (/^https?:\/\//i.test(url) && !url.startsWith('http://127.0.0.1') && !url.startsWith('http://localhost')) {
        externalUrls.push(url)
      }
    })

    // Build a quick 4-day commercial gym plan so a real saved routine exists to swap
    await openApp(page)
    await page.getByRole('button', { name: 'Build my plan' }).click()
    const onboarding = page.getByRole('dialog', { name: 'Build my plan' })
    await onboarding.getByRole('button', { name: /4 days/i }).click()
    await onboarding.getByRole('button', { name: 'Next' }).click()
    await onboarding.getByRole('button', { name: /^Experienced/i }).click()
    await onboarding.getByRole('button', { name: 'Next' }).click()
    await onboarding.getByRole('button', { name: /^Build muscle/i }).click()
    await onboarding.getByRole('button', { name: 'Next' }).click()
    await onboarding.getByRole('button', { name: /^Commercial Gym/i }).click()
    await onboarding.getByRole('button', { name: 'Next · Personalize' }).click()
    await onboarding.getByRole('button', { name: 'Male', exact: true }).click()
    await onboarding.getByRole('button', { name: 'Next' }).click()
    await onboarding.getByRole('button', { name: 'Next' }).click()
    await onboarding.getByRole('button', { name: 'Continue' }).click()
    await onboarding.getByRole('button', { name: 'See my plan' }).click()
    await onboarding.getByRole('button', { name: /Save plan|Save this plan|Use this plan/i }).click()
    const legal = page.getByRole('dialog', { name: 'Before your first workout' })
    await legal.waitFor({ state: 'visible' })
    await legal.locator('input[type="checkbox"]').check()
    await legal.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(legal).toBeHidden()
    await expect(onboarding).toBeHidden()
    await page.locator('#session-title').waitFor({ state: 'visible' })

    // Open Ask Theo / Tess right from Today
    const askBtn = page.getByTestId('today-ask-coach')
    await expect(askBtn).toBeVisible()
    await askBtn.click()

    const sheet = page.locator('dialog[open]').last()
    await expect(sheet.getByTestId('ai-coach-disclosure')).toContainText('never sends your workout log to a server')

    // Toggle AI Engine drawer and verify honest on-device options with ZERO network calls
    await sheet.getByTestId('ai-engine-toggle').click()
    await expect(sheet.getByTestId('ai-engine-panel')).toBeVisible()
    expect(externalUrls).toEqual([])
    await sheet.getByTestId('ai-engine-toggle').click()

    // Ask for a sore-shoulder swap -> verify mandatory medical safety caution + 1-tap Apply swap card
    await sheet.locator('#ask-coach-input').fill('My shoulder is sore today, swap the first lift')
    await sheet.getByRole('button', { name: 'Ask', exact: true }).click()

    const latestReply = sheet.getByTestId('ai-coach-reply').last()
    await expect(latestReply).toContainText(/doctor or physio/i)
    await expect(latestReply).not.toContainText('!')
    const swapProposal = latestReply.getByTestId('ai-proposal-swap_lift')
    await expect(swapProposal).toBeVisible()
    const swapTitle = await swapProposal.locator('p.t-strong').textContent()
    expect(swapTitle).toContain('Swap')

    // Explicit 1-tap apply updates the saved routine cleanly
    await swapProposal.getByTestId('ai-apply-swap_lift').click()
    await expect(swapProposal.getByTestId('ai-apply-swap_lift')).toHaveText('Applied')

    // Zero external network traffic happened across the entire flow
    expect(externalUrls).toEqual([])
  })

  test('streams and sanitizes Chrome Built-in AI output into strict Theo & Tess voice', async ({ page }) => {
    await page.addInitScript(() => {
      ;(window as unknown as { LanguageModel?: unknown }).LanguageModel = {
        availability: async () => 'available',
        create: async () => ({
          async *promptStreaming() {
            yield '<think>Checking numbers</think>GREAT JOB!! 💪 '
            yield 'Keep bench around RPE 8 today!'
          },
          destroy() {},
        }),
      }
    })

    await openApp(page)
    await page.getByTestId('today-ask-coach').click()
    const sheet = page.locator('dialog[open]').last()
    await expect(sheet.getByTestId('ai-coach-engine-badge')).toContainText('Chrome Built-in AI')

    await sheet.getByRole('button', { name: 'Review my week' }).click()
    const reply = sheet.getByTestId('ai-coach-reply').last()
    await expect(reply).toContainText('about 2 reps left')
    const text = (await reply.textContent()) ?? ''
    expect(text).not.toContain('<think>')
    expect(text).not.toContain('!')
    expect(text).not.toContain('💪')
    expect(text).not.toMatch(/\bRPE\b/i)
  })
})
