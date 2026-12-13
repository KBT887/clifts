import { expect, test } from '@playwright/test'
import { openApp } from './open-app.js'

test('iPhone 16 Pro Max (440x956) fills full viewport height edge-to-edge with zero bottom gap in main shell and full sheets', async ({ page }) => {
  await page.setViewportSize({ width: 440, height: 956 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await openApp(page)

  // Verify the CSS rule explicitly switches --app-h to 100vh inside standalone/fullscreen media queries
  // and drops background-attachment: fixed (which clips on iOS standalone PWAs).
  const cssAudit = await page.evaluate(() => {
    const htmlStyle = getComputedStyle(document.documentElement)
    let hasStandalone100vh = false
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        for (const rule of Array.from(sheet.cssRules)) {
          if (rule instanceof CSSMediaRule && /display-mode:\s*standalone/.test(rule.conditionText)) {
            if (/--app-h:\s*100vh/.test(rule.cssText)) hasStandalone100vh = true
          }
        }
      } catch {
        // Ignore non-readable stylesheets.
      }
    }
    const rootShell = document.querySelector('#root > div')
    const shellRect = rootShell?.getBoundingClientRect()
    const navRect = document.querySelector('nav[aria-label="Main"]')?.getBoundingClientRect()
    return {
      bgAttachment: htmlStyle.backgroundAttachment,
      hasStandalone100vh,
      innerHeight: window.innerHeight,
      shellHeight: shellRect ? Math.round(shellRect.height) : 0,
      shellBottom: shellRect ? Math.round(shellRect.bottom) : 0,
      navBottomGap: navRect ? Math.round(window.innerHeight - navRect.bottom) : 999,
    }
  })

  expect(cssAudit.hasStandalone100vh).toBe(true)
  expect(cssAudit.bgAttachment).not.toBe('fixed')
  expect(cssAudit.shellHeight).toBe(956)
  expect(cssAudit.shellBottom).toBe(956)
  // Floating TabBar sits right above the bottom padding (~12px without safe-area inset), zero 62px chin gap.
  expect(cssAudit.navBottomGap).toBeLessThanOrEqual(20)

  // Verify full-screen sheets (e.g. Build my plan) also span all 956 px edge-to-edge.
  await page.getByRole('button', { name: 'Build my plan' }).click()
  const sheet = page.getByRole('dialog', { name: 'Build my plan' })
  await expect(sheet).toBeVisible()
  const sheetBox = await sheet.boundingBox()
  expect(Math.round(sheetBox!.height)).toBe(956)

  expect(errors).toEqual([])
})
