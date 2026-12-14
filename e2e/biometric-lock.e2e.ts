import { expect, test } from '@playwright/test'
import { openApp } from './open-app.js'

test.describe('Biometric & passcode lock', () => {
  test('enrolls real WebAuthn platform authenticator under live Permissions-Policy, locks Body tab, and unlocks cleanly', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    })
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await cdp.send('WebAuthn.enable')
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    })

    const homeRes = await page.request.get('/')
    const pp = homeRes.headers()['permissions-policy'] ?? ''
    expect(pp).toContain('publickey-credentials-get=(self)')
    expect(pp).toContain('publickey-credentials-create=(self)')

    await openApp(page)
    await page.getByRole('button', { name: 'Settings' }).click()
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await settings.getByTestId('app-lock-card').scrollIntoViewIfNeeded()
    await expect(settings.getByTestId('app-lock-badge')).toHaveText('Off')
    await expect(settings.getByTestId('lock-setup-bio')).toHaveText('Set up Face ID')

    await settings.getByTestId('lock-setup-bio').click()
    await expect(settings.getByTestId('app-lock-status')).toContainText('Face ID lock enabled on this device')
    await expect(settings.getByTestId('app-lock-badge')).toHaveText('Face ID')

    // Close Settings, open Body tab, manually lock Body, confirm sensitive content is unmounted
    await settings.getByRole('button', { name: 'Close' }).click()
    await page.getByRole('button', { name: 'Body', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Body' })).toBeVisible()
    await page.getByTestId('body-lock-now').click()

    await expect(page.getByTestId('body-lock-screen')).toBeVisible()
    await expect(page.getByTestId('lock-unlock-bio')).toHaveText('Unlock with Face ID')
    await expect(page.getByRole('tab', { name: 'Measurements' })).toHaveCount(0)

    // Unlock Body via real WebAuthn assertion (UP+UV verified)
    await page.getByTestId('lock-unlock-bio').click()
    await expect(page.getByTestId('body-lock-screen')).toHaveCount(0)
    await expect(page.getByRole('tab', { name: 'Measurements' })).toBeVisible()
    await context.close()
  })

  test('gates whole app on cold launch with PIN fallback, rejects wrong PIN, and requires verification to turn off', async ({
    page,
  }) => {
    await openApp(page)
    await page.getByRole('button', { name: 'Settings' }).click()
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await settings.getByTestId('app-lock-card').scrollIntoViewIfNeeded()

    await settings.getByTestId('lock-setup-pin').click()
    await settings.getByTestId('lock-new-pin').fill('2580')
    await settings.getByTestId('lock-confirm-pin').fill('2580')
    await settings.getByTestId('lock-save-pin').click()
    await expect(settings.getByTestId('app-lock-badge')).toHaveText('Passcode')

    // Switch scope to Whole app
    await settings.getByRole('button', { name: 'Whole app' }).click()
    await expect(settings.getByTestId('app-lock-status')).toContainText('Whole app will lock')

    // Cold reload must start locked with zero workout DOM rendered underneath
    await page.reload()
    await expect(page.getByTestId('app-lock-screen')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Upper A' })).toHaveCount(0)

    // Wrong PIN rejected
    await page.getByTestId('lock-pin-input').fill('0000')
    await page.getByTestId('lock-pin-submit').click()
    await expect(page.getByTestId('lock-error')).toContainText('Wrong passcode')
    await expect(page.getByTestId('app-lock-screen')).toBeVisible()

    // Correct PIN unlocks full app
    await page.getByTestId('lock-pin-input').fill('2580')
    await page.getByTestId('lock-pin-submit').click()
    await expect(page.getByTestId('app-lock-screen')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Upper A' })).toBeVisible()

    // Turning off lock requires re-verifying PIN
    await page.getByRole('button', { name: 'Settings' }).click()
    await settings.getByTestId('app-lock-card').scrollIntoViewIfNeeded()
    await settings.getByTestId('lock-turn-off').click()
    await expect(settings.getByTestId('app-lock-panel')).toBeVisible()
    await settings.getByTestId('lock-pin-input').fill('2580')
    await settings.getByTestId('lock-pin-submit').click()
    await expect(settings.getByTestId('app-lock-badge')).toHaveText('Off')
  })

  test('guards locked photo ZIP export in Settings and supports DELETE lockout recovery', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: 'Settings' }).click()
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await settings.getByTestId('app-lock-card').scrollIntoViewIfNeeded()

    await settings.getByTestId('lock-setup-pin').click()
    await settings.getByTestId('lock-new-pin').fill('4321')
    await settings.getByTestId('lock-confirm-pin').fill('4321')
    await settings.getByTestId('lock-save-pin').click()

    // Lock now closes Settings and locks Body
    await settings.getByTestId('lock-now-btn').click()
    await expect(settings).not.toBeVisible()

    // Re-open Settings and try Export backup (ZIP) with photos ON while Body is locked -> must prompt
    await page.getByRole('button', { name: 'Settings' }).click()
    await settings.getByRole('button', { name: 'Export backup (ZIP)' }).scrollIntoViewIfNeeded()
    await settings.getByRole('button', { name: 'Export backup (ZIP)' }).click()
    await expect(settings.getByText('Unlock to include progress photos')).toBeVisible()

    // Verify inline PIN -> completes ZIP backup cleanly
    const downloadPromise = page.waitForEvent('download')
    await settings.getByTestId('lock-pin-input').fill('4321')
    await settings.getByTestId('lock-pin-submit').click()
    const dl = await downloadPromise
    expect(dl.suggestedFilename()).toMatch(/^clifts-backup-.*\.zip$/)

    // Switch to Whole app, reload locked, test DELETE recovery flow
    await settings.getByTestId('app-lock-card').scrollIntoViewIfNeeded()
    await settings.getByRole('button', { name: 'Whole app' }).click()
    await page.reload()
    await expect(page.getByTestId('app-lock-screen')).toBeVisible()

    await page.getByTestId('lock-recovery-open').click()
    await expect(page.getByTestId('lock-recovery-confirm')).toBeDisabled()
    await page.getByTestId('lock-recovery-input').fill('DELETE')
    await expect(page.getByTestId('lock-recovery-confirm')).toBeEnabled()
    await page.getByTestId('lock-recovery-confirm').click()

    // After wipe + reload, app lock is cleared
    await expect(page.getByTestId('app-lock-screen')).toHaveCount(0)
  })
})
