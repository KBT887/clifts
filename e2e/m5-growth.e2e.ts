import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

/** Start, log every set through the live screen, and finish one workout. */
async function finishWorkout(page: Page) {
  await page.getByRole('button', { name: /^(Start|Resume) workout$/ }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  if (await gate.isVisible().catch(() => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(gate).toBeHidden()
  }
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  const done = live.getByRole('heading', { name: 'All sets logged' })
  for (let i = 0; i < 40 && !(await done.isVisible()); i++) {
    // force: never wait on the held button that turns into "Finish workout" after the last set.
    await live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ }).click({ timeout: 3000, force: true }).catch(() => {})
  }
  await expect(done).toBeVisible()
  await live.getByRole('button', { name: 'Finish workout' }).click()
  await expect(live).toBeHidden()
}

test('star card after workout 3 only, feedback states, dismissal sticks, backup sheet after workout 4', async ({ page }) => {
  test.setTimeout(240_000)
  const star = page.getByRole('dialog', { name: "Help shape C' Lifts" })
  const backup = page.getByRole('dialog', { name: 'Back up your log' })

  const bodies: unknown[] = []
  let calls = 0
  await page.route('**/api/feedback', async (route) => {
    bodies.push(route.request().postDataJSON())
    calls++
    await route.fulfill(calls === 1 ? { status: 204 } : { status: 429, headers: { 'Retry-After': '540' } })
  })

  await openApp(page)
  for (let n = 1; n <= 2; n++) {
    await finishWorkout(page)
    await page.waitForTimeout(500) // give a wrong sheet time to appear
    await expect(star).toHaveCount(0)
    await expect(backup).toHaveCount(0)
  }

  await finishWorkout(page)
  await expect(star).toBeVisible()
  await expect(star.getByRole('link', { name: "Star C' Lifts on GitHub" })).toHaveAttribute('href', 'https://github.com/KBT887/clifts')
  await expect(star.getByRole('link', { name: 'Join the community' })).toHaveAttribute('href', 'https://github.com/KBT887/clifts/discussions')
  await expect(star.getByText('Your message, its category and the app version. No name, no email.', { exact: false })).toBeVisible()
  await expect(star.getByRole('link')).toHaveCount(2)

  const send = star.getByRole('button', { name: 'Send' })
  const field = star.getByLabel('Your message')
  await field.fill('too short')
  await expect(send).toBeDisabled()
  await star.getByRole('button', { name: 'Missing lift' }).click()
  await field.fill('Please add the belt squat.')
  await send.click()
  await expect(star.getByRole('status')).toHaveText('Sent. Thank you, it helps.')
  await expect(field).toHaveValue('')
  expect(bodies[0]).toMatchObject({ category: 'lift-request', message: 'Please add the belt squat.', website: '' })

  await field.fill('One more thought about rest timers.')
  await send.click()
  await expect(star.getByRole('status')).toHaveText('You have sent a few messages already. Try again in about 9 minutes.')

  await star.getByRole('button', { name: 'Close' }).click()
  await expect(star).toBeHidden()

  // Dismissal is stored: never on a cold load, and never again after a later finish.
  await page.reload()
  await page.waitForTimeout(500)
  await expect(star).toHaveCount(0)

  await finishWorkout(page)
  await expect(backup).toBeVisible()
  await expect(star).toHaveCount(0)
  await backup.getByRole('button', { name: 'Not now' }).click()
  await expect(backup).toBeHidden()
  await expect(star).toHaveCount(0)
  expect(calls).toBe(2)
})

test('Settings and Finish screen both open the feedback & GitHub Star sheet on demand from day 1', async ({ page }) => {
  const star = page.getByRole('dialog', { name: "Help shape C' Lifts" })
  await page.route('**/api/feedback', async (route) => {
    await route.fulfill({ status: 204 })
  })

  await openApp(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings.getByRole('link', { name: "Star C' Lifts on GitHub" })).toHaveAttribute('href', 'https://github.com/KBT887/clifts')
  await settings.getByRole('button', { name: 'Send feedback' }).click()
  await expect(star).toBeVisible()
  await expect(star.getByText("Hope you're enjoying C' Lifts.", { exact: false })).toBeVisible()
  await star.getByLabel('Your message').fill('Love the offline plate math.')
  await star.getByRole('button', { name: 'Send' }).click()
  await expect(star.getByRole('status')).toHaveText('Sent. Thank you, it helps.')
  await star.getByRole('button', { name: 'Close' }).click()
  await expect(star).toBeHidden()
  await settings.getByRole('button', { name: 'Close' }).click()

  // Complete 1 workout up to the Finish summary screen (no auto pop-up on finish, quiet link available immediately).
  await page.getByRole('button', { name: 'Start workout' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
  await gate.getByRole('button', { name: 'Accept and continue' }).click()
  const live = page.getByRole('dialog', { name: 'Upper A' })
  const done = live.getByRole('heading', { name: 'All sets logged' })
  for (let i = 0; i < 40 && !(await done.isVisible()); i++) {
    await live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ }).click({ timeout: 3000, force: true }).catch(() => {})
  }
  await expect(done).toBeVisible()
  await live.getByRole('button', { name: "Enjoying C' Lifts? Send feedback or star on GitHub" }).click()
  await expect(star).toBeVisible()
  await expect(star.getByRole('link', { name: "Star C' Lifts on GitHub" })).toHaveAttribute('href', 'https://github.com/KBT887/clifts')
  await star.getByRole('button', { name: 'Close' }).click()
  await expect(star).toBeHidden()
  await live.getByRole('button', { name: 'Finish workout' }).click()
  await expect(live).toBeHidden()
  await page.waitForTimeout(400)
  await expect(star).toHaveCount(0)
})
