import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

/** Seeds a returning lifter's bench history straight into IndexedDB (reload afterwards so the app reads it). */
async function seedBenchHistory(page: Page, lb: number) {
  await page.evaluate(async (weight) => {
    const req = indexedDB.open('CLiftsDB')
    const idb = await new Promise<IDBDatabase>((res, rej) => {
      req.onsuccess = () => res(req.result)
      req.onerror = () => rej(req.error)
    })
    const tx = idb.transaction('progressionState', 'readwrite')
    tx.objectStore('progressionState').put({
      stateKey: 'barbell_bench_press::6-8',
      exerciseId: 'barbell_bench_press',
      repRangeKey: '6-8',
      currentTargetWeightKg: Math.round((weight / 2.20462262) * 100) / 100,
      currentTargetDisplayWeight: weight,
      currentUnit: 'lb',
      consecutiveMissCount: 0,
      pendingResetConfirm: false,
      tempRepMaxBonus: 0,
      lastEvaluatedSessionId: null,
      reasonSummary: 'Hit 8, 8, 8 last time, so +5 lb.',
    })
    await new Promise((res, rej) => {
      tx.oncomplete = res
      tx.onerror = () => rej(tx.error)
    })
    idb.close()
  }, lb)
}

test('cold load makes zero requests to any other origin and logs no errors', async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin
  const foreign: string[] = []
  const errors: string[] = []
  page.on('request', (r) => {
    const url = r.url()
    if (!/^(data|blob):/.test(url) && new URL(url).origin !== origin) foreign.push(url)
  })
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(e.message))

  await openApp(page)
  await expect(page.getByRole('heading', { name: 'Upper A' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  // A CSP violation (say, an inline script) would show up here as a console error.
  expect(errors).toEqual([])
  expect(foreign).toEqual([])
})

test('works offline after the first load', async ({ page, context }) => {
  await openApp(page)
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  // Precache finished; make sure this page is controlled before cutting the network.
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)

  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Upper A' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start workout' })).toBeVisible()
  // Self-hosted font came from the cache too.
  expect(await page.evaluate(() => document.fonts.check('800 40px "Archivo Variable"'))).toBe(true)
})

test('Start workout is blocked until the clickwrap is accepted', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: 'Start workout' }).click()

  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await expect(gate).toBeVisible()
  await expect(gate.getByText(CLICKWRAP, { exact: true })).toBeVisible()
  await expect(gate.getByText(/Stop immediately if you feel sharp pain, dizziness/)).toBeVisible()
  const accept = gate.getByRole('button', { name: 'Accept and continue' })
  await expect(accept).toBeDisabled()

  // Walking away does not start anything.
  await gate.getByRole('button', { name: 'Not now' }).click()
  await expect(gate).toBeHidden()
  await expect(page.getByRole('dialog', { name: 'Upper A' })).toBeHidden()

  await page.getByRole('button', { name: 'Start workout' }).click()
  await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
  await expect(accept).toBeEnabled()
  await accept.click()
  await expect(gate).toBeHidden()
  await expect(page.getByRole('dialog', { name: 'Upper A' })).toBeVisible()

  // Accepted once: the next start goes straight through.
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Start workout' }).click()
  await expect(gate).toBeHidden()
  await expect(page.getByRole('dialog', { name: 'Upper A' })).toBeVisible()
})

test('Import backup also opens the clickwrap first', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Import backup' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await expect(gate).toBeVisible()

  // Accepting continues straight into the file picker.
  await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), gate.getByRole('button', { name: 'Accept and continue' }).click()])
  // A bad file comes back as a readable message, not a crash.
  await chooser.setFiles({ name: 'not-a-backup.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') })
  // Restoring replaces everything, so it now asks for one explicit confirmation first.
  await page.getByTestId('import-confirm').getByRole('button', { name: 'Replace everything' }).click()
  await expect(page.getByRole('status').filter({ hasText: /\w/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Upper A' })).toBeVisible()
})

test('the clickwrap links open the legal pages with the published v1 version (no draft banner)', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: 'Start workout' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  for (const name of ['Terms of Use', 'Privacy Policy', 'Medical Disclaimer']) {
    await gate.getByRole('link', { name }).click()
    const doc = page.getByRole('dialog', { name })
    await expect(doc).toBeVisible()
    await expect(doc.getByText('Version 2026-12-14')).toBeVisible()
    await expect(doc.getByText('Draft pending owner review.', { exact: false })).toHaveCount(0)
    await doc.getByRole('button', { name: 'Close' }).click()
    await expect(doc).toBeHidden()
    await expect(gate).toBeVisible()
  }
})

test('the theme toggle switches data-theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await openApp(page)
  const html = page.locator('html')
  await expect(html).toHaveAttribute('data-theme', 'dark')

  await page.getByRole('button', { name: 'Settings' }).click()
  const theme = page.getByRole('group', { name: 'Theme' })
  await theme.getByRole('button', { name: 'Light' }).click()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await theme.getByRole('button', { name: 'Dark' }).click()
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await theme.getByRole('button', { name: 'System' }).click()
  await expect(html).toHaveAttribute('data-theme', 'light')
})

test('Delete all data needs DELETE typed before it runs', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Light' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')

  await page.getByRole('button', { name: 'Delete all data' }).click()
  const confirm = page.getByRole('button', { name: 'Delete everything' })
  const field = page.getByLabel(/Type DELETE/)
  await expect(confirm).toBeDisabled()
  await field.fill('delete')
  await expect(confirm).toBeDisabled()
  await field.fill('DELET')
  await expect(confirm).toBeDisabled()
  await field.fill('DELETE')
  await expect(confirm).toBeEnabled()

  await Promise.all([page.waitForEvent('load'), confirm.click()])
  await expect(page.getByRole('heading', { name: 'Upper A' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})

test('tabs switch screens and each shows its own heading', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Body' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start workout' })).toBeHidden()
  for (const name of ['Progress', 'Log']) {
    await page.getByRole('button', { name, exact: true }).click()
    await expect(page.getByRole('heading', { name })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start workout' })).toBeHidden()
  }
  await page.getByRole('button', { name: 'Workout', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Upper A' })).toBeVisible()
})

test('gym profiles switch in 1 tap and plate edits feed the Today bar load', async ({ page }) => {
  await openApp(page)
  // Fresh install: the sample day shows light first-time starts, never made-up history (bench = empty 45 lb bar).
  await expect(page.getByText('A light first-time start you can change.').first()).toBeVisible()
  await expect(page.getByText(/last time/)).toHaveCount(0)
  // A returning lifter's 185 lb bench history then drives the Today bar load.
  await seedBenchHistory(page, 185)
  await page.reload()
  await expect(page.getByRole('img', { name: 'Per side: 45, 25 lb' })).toBeVisible()
  await page.getByRole('button', { name: /Commercial Gym/ }).click()
  const gyms = page.getByRole('dialog', { name: 'Gyms' })
  await expect(gyms).toBeVisible()

  // Switching the active gym does not trigger the clickwrap.
  await gyms.getByRole('button', { name: /^Home Gym/ }).click()
  await expect(gyms).toBeHidden()
  await expect(page.getByRole('dialog', { name: 'Before your first workout' })).toBeHidden()
  await expect(page.getByRole('button', { name: /Home Gym/ })).toBeVisible()

  // Editing plate weights triggers clickwrap once, persists, and updates Today's MiniLoad.
  await page.getByRole('button', { name: /Home Gym/ }).click()
  await gyms.getByRole('button', { name: 'Edit Home Gym' }).click()
  const editor = page.getByRole('dialog', { name: 'Home Gym' })
  await expect(editor).toBeVisible()
  // Each equipment row carries a 40 px pictogram; a path appearing means the lazy art chunk arrived.
  const icon = editor.locator('label', { hasText: 'Barbell' }).first().locator('svg').first()
  await expect(icon.locator('path').first()).toHaveAttribute('d', /\S/)
  expect((await icon.boundingBox())?.width).toBe(40)
  await editor.getByRole('button', { name: /Edit weights/ }).first().click()
  await editor.getByRole('button', { name: 'Remove 45 lb' }).click()

  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await expect(gate).toBeVisible()
  await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
  await gate.getByRole('button', { name: 'Accept and continue' }).click()
  await expect(editor.getByRole('button', { name: 'Remove 45 lb' })).toBeHidden()

  await editor.getByRole('button', { name: 'Close' }).click()
  await gyms.getByRole('button', { name: 'Close' }).click()
  // 185 lb without 45 lb plates loads 35 + 35 per side (45 bar + 140).
  await expect(page.getByRole('img', { name: 'Per side: 35, 35 lb' })).toBeVisible()
})

test('Body muscle picker filters lifts and custom lifts can be created offline', async ({ page, context }) => {
  await openApp(page)
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)

  await context.setOffline(true)
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Body' })).toBeVisible()
  await page.getByRole('button', { name: /^Quads/ }).click()
  await page.getByRole('button', { name: 'Show lifts for 1 muscle' }).click()

  const lib = page.getByRole('dialog', { name: 'Lifts' })
  await expect(lib).toBeVisible()
  await expect(lib.getByText('Barbell back squat')).toBeVisible()

  await lib.getByRole('button', { name: 'New lift' }).click()
  const form = page.getByRole('dialog', { name: 'New lift' })
  await form.getByLabel('Name').fill('Belt squat')
  await form.getByLabel('Primary muscle').selectOption('quads')
  await form.getByRole('button', { name: 'Save lift' }).click()

  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
  await gate.getByRole('button', { name: 'Accept and continue' }).click()

  await expect(form).toBeHidden()
  await expect(lib.getByText('Belt squat')).toBeVisible()
})

test('7-step two-phase plan builder picks body figure, previews target muscles, gates save behind clickwrap, and updates Today', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: 'Build my plan' }).click()
  const dialog = page.getByRole('dialog', { name: 'Build my plan' })
  await expect(dialog).toBeVisible()

  await expect(dialog.getByText('Your plan · 1 of 4')).toBeVisible()
  await dialog.getByRole('button', { name: /3 days/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await expect(dialog.getByText('Your plan · 2 of 4')).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'How long have you been lifting consistently?' })).toBeVisible()
  await dialog.getByRole('button', { name: /^Experienced/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await expect(dialog.getByText('Your plan · 3 of 5')).toBeVisible()
  await dialog.getByRole('button', { name: 'Build fresh for me' }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await expect(dialog.getByText('Your plan · 4 of 5')).toBeVisible()
  await dialog.getByRole('button', { name: /^Build muscle & physique/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await expect(dialog.getByText('Your plan · 5 of 5')).toBeVisible()
  await dialog.getByRole('button', { name: /^Hotel \/ Travel/ }).click()
  await dialog.getByRole('button', { name: 'Next · Personalize' }).click()
  await expect(dialog.getByText('Personalize · 1 of 3')).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'Which body should the muscle map show?' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Next' })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Male', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Next' })).toBeEnabled()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await expect(dialog.getByText('Personalize · 2 of 3')).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'Your weight and height' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await expect(dialog.getByText('Personalize · 3 of 3')).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'What should your coach call you?' })).toBeVisible()
  await dialog.getByPlaceholder('First name').fill('Sam')
  await dialog.getByRole('button', { name: 'Continue' }).click()
  await expect(dialog.getByTestId('coach-welcome-screen')).toBeVisible()
  await expect(dialog.getByTestId('coach-welcome-heading')).toContainText("Hi Sam,")
  await dialog.getByRole('button', { name: 'See my plan' }).click()

  // Preview works before legal acceptance, shows target muscles, renders cleanly with no raw escapes, and lets schedule chips re-tune live.
  await expect(dialog.getByText('3-Day Full Body')).toBeVisible()
  await expect(dialog.getByText('Why this plan')).toBeVisible()
  await expect(dialog.getByText(/\d+ lifts? matched to your gym/)).toBeVisible()
  await expect(dialog.getByText(/Shoulders|Chest|Quads/).first()).toBeVisible()
  await expect(dialog).not.toContainText('\\u')
  const shortChip = dialog.getByRole('button', { name: 'Short sessions (40 min or less)' })
  await expect(shortChip).toHaveAttribute('aria-pressed', 'false')
  await shortChip.click()
  await expect(shortChip).toHaveAttribute('aria-pressed', 'true')
  await expect(dialog.getByText('Trims sets and isolation rest for tighter gym windows.')).toBeVisible()
  await dialog.getByText('More about this plan').click()
  await expect(dialog.getByText(/Pair two non-competing lifts/)).toBeVisible()
  await dialog.getByText('Coaching for your goals').click()
  await expect(dialog.getByRole('heading', { name: 'If fat loss is your goal' })).toBeVisible()
  await expect(dialog.getByText(/Variations and assisted versions are valid training/)).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Before your first workout' })).toBeHidden()

  // Saving requires clickwrap.
  await dialog.getByRole('button', { name: 'Save this plan' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await expect(gate).toBeVisible()
  await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
  await gate.getByRole('button', { name: 'Accept and continue' }).click()

  await expect(dialog).toBeHidden()
  await expect(page.getByRole('button', { name: /Hotel \/ Travel/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Build my plan' })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Open week plan' })).toBeVisible()

  // Body tab reflects the chosen Male body map immediately.
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await expect(page.getByRole('group', { name: 'Muscle map figure' }).getByRole('button', { name: 'Male', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('iPhone Safari gets the Add to Home Screen steps', async ({ browser }) => {
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  })
  const page = await context.newPage()
  await openApp(page)
  const card = page.getByRole('region', { name: 'Install on your phone' })
  await expect(card.getByText('Scroll down and tap Add to Home Screen.')).toBeVisible()
  await expect(card.getByText('Keep Open as Web App switched on.')).toBeVisible()
  await card.getByRole('button', { name: 'Not now' }).click()
  await expect(card).toBeHidden()
  await context.close()
})

test('Body tab draws both views and the figure choice switches the art and survives a reload', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  const front = page.getByRole('img', { name: 'Front view' })
  const back = page.getByRole('img', { name: 'Back view' })
  // Mixed by default: the male front next to the female back.
  await expect(front).toHaveAttribute('data-figure', 'male')
  await expect(back).toHaveAttribute('data-figure', 'female')
  await expect(front.locator('path').first()).toBeVisible()
  await expect(back.locator('path').first()).toBeVisible()

  const figure = page.getByRole('group', { name: 'Muscle map figure' })
  await expect(figure.getByRole('button', { name: 'Both' })).toHaveAttribute('aria-pressed', 'true')
  await figure.getByRole('button', { name: 'Female', exact: true }).click()
  await expect(front).toHaveAttribute('data-figure', 'female')
  await expect(back).toHaveAttribute('data-figure', 'female')

  await page.reload()
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await expect(page.getByRole('group', { name: 'Muscle map figure' }).getByRole('button', { name: 'Female', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('img', { name: 'Front view' })).toHaveAttribute('data-figure', 'female')
  await expect(page.getByRole('img', { name: 'Back view' })).toHaveAttribute('data-figure', 'female')
})
