import { expect, test } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

test('Body log: weight and a waist measurement are logged, edited, deleted and kept on reload', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Body', exact: true })).toBeVisible()

  // The switch is a tab list; arrow keys move between views.
  const muscles = page.getByRole('tab', { name: 'Muscles' })
  await expect(muscles).toHaveAttribute('aria-selected', 'true')
  await muscles.focus()
  await page.keyboard.press('ArrowRight')
  const measurements = page.getByRole('tab', { name: 'Measurements' })
  await expect(measurements).toHaveAttribute('aria-selected', 'true')
  await expect(measurements).toBeFocused()
  await expect(page.getByText('Stays on this phone.', { exact: true })).toBeVisible()

  // Empty state, then log a body weight (first save asks for the clickwrap).
  await page.getByRole('button', { name: 'Log body weight' }).click()
  const weightSheet = page.getByRole('dialog', { name: 'Body weight' })
  const weightField = weightSheet.getByLabel('Body weight (lb)')
  await expect(weightField).toHaveAttribute('inputmode', 'decimal')
  await weightField.fill('12')
  await weightSheet.getByRole('button', { name: 'Save' }).click()
  await expect(weightSheet.getByText('Enter a value between 45 and 1102 lb.')).toBeVisible()
  await expect(weightField).toHaveAttribute('aria-invalid', 'true')
  await weightField.fill('176.4')
  await weightSheet.getByRole('button', { name: 'Save' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
  await gate.getByRole('button', { name: 'Accept and continue' }).click()
  await expect(weightSheet).toBeHidden()

  await expect(page.getByTestId('body-weight-latest')).toHaveText('176.4 lb')
  await expect(page.getByRole('img', { name: /Body weight: 1 entry, latest 176.4 lb/ })).toBeVisible()

  // Waist: log, edit, delete.
  await page.getByRole('button', { name: /^Waist/ }).click()
  const waistSheet = page.getByRole('dialog', { name: 'Waist' })
  await waistSheet.getByLabel('Waist (in)').fill('32,5')
  await waistSheet.getByRole('button', { name: 'Save' }).click()
  await expect(waistSheet).toBeHidden()
  await expect(page.getByRole('button', { name: /^Waist/ })).toContainText('32.5 in')

  await page.getByRole('button', { name: /^Waist/ }).click()
  await waistSheet.getByRole('button', { name: /^Edit .*32.5 in/ }).click()
  await expect(waistSheet.getByLabel('Waist (in)')).toHaveValue('32.5')
  await waistSheet.getByLabel('Waist (in)').fill('33')
  await waistSheet.getByRole('button', { name: 'Save changes' }).click()
  await expect(waistSheet).toBeHidden()
  await expect(page.getByRole('button', { name: /^Waist/ })).toContainText('33 in')

  await page.getByRole('button', { name: /^Waist/ }).click()
  await waistSheet.getByRole('button', { name: /^Delete .*33 in/ }).click()
  await waistSheet.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(waistSheet.getByRole('button', { name: /^Edit/ })).toHaveCount(0)
  await waistSheet.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('button', { name: /^Waist/ })).toContainText('Not logged')

  await page.reload()
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByRole('tab', { name: 'Measurements' }).click()
  await expect(page.getByTestId('body-weight-latest')).toHaveText('176.4 lb')
})
