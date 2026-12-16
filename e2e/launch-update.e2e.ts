import { expect, test, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { openApp } from './open-app.js'

// A private copy of dist/ is served on its own port, so "deploying" (editing its sw.js) never touches the
// shared dist/ other specs use. Serial: every test edits the same copy.
const PORT = Number(process.env.E2E_UPDATE_PORT) || 4420
const ORIGIN = `http://localhost:${PORT}`
const COPY = resolve('D:/Claude/clifts-ptr-launch-update/worker4/e2e-dist')
const ORIGINAL = resolve(COPY, 'sw.original.js')
const SW = resolve(COPY, 'sw.js')

test.describe.configure({ mode: 'serial' })
test.use({ baseURL: ORIGIN, viewport: { width: 390, height: 844 } })

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

let server: ChildProcess | undefined

test.beforeAll(async () => {
  test.setTimeout(120_000)
  rmSync(COPY, { recursive: true, force: true })
  cpSync(resolve('dist'), COPY, { recursive: true })
  writeFileSync(ORIGINAL, readFileSync(SW))
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--outDir', COPY, '--port', String(PORT), '--strictPort', '--bypass-lock'], {
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  const deadline = Date.now() + 30_000
  for (;;) {
    const up = await fetch(ORIGIN).then((r) => r.ok, () => false)
    if (up) break
    if (Date.now() > deadline) throw new Error('private vite preview did not start')
    await new Promise((r) => setTimeout(r, 300))
  }
})

test.afterAll(() => {
  server?.kill()
  if (existsSync(ORIGINAL)) rmSync(COPY, { recursive: true, force: true })
})

test.beforeEach(() => {
  writeFileSync(SW, readFileSync(ORIGINAL))
})

/** A new deploy: sw.js bytes change, and the new worker can tell us its tag. */
function deploy(tag: string) {
  const src = readFileSync(ORIGINAL, 'utf8')
  writeFileSync(
    SW,
    `${src}\n// deploy ${tag}\nself.addEventListener('message', (e) => { if (e.data === '__deploy_tag' && e.ports[0]) e.ports[0].postMessage('${tag}') })\n`,
  )
}

/** An evaluate that lands mid-navigation just reports nothing yet; the poll retries. */
const safe = <T,>(p: Promise<T>) => p.catch(() => null)

const swTag = (page: Page) =>
  safe(page.evaluate(
    () =>
      new Promise<string | null>((res) => {
        const c = navigator.serviceWorker.controller
        if (!c) return res(null)
        const ch = new MessageChannel()
        ch.port1.onmessage = (e) => res(String(e.data))
        c.postMessage('__deploy_tag', [ch.port2])
        setTimeout(() => res('no-reply'), 1500)
      }),
  ))

async function waitForController(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15_000 }).toBe(true)
}

/** Remembers, across reloads, whether the update screen ever rendered and what it said. */
async function watchUpdateScreen(page: Page) {
  await page.addInitScript(() => {
    const check = () => {
      const el = document.querySelector('[data-testid="launch-update-screen"]')
      if (el) sessionStorage.setItem('e2e.sawUpdateScreen', el.textContent ?? '')
    }
    new MutationObserver(check).observe(document, { childList: true, subtree: true })
    check()
  })
}
const sawUpdateScreen = (page: Page) =>
  page.evaluate(() => sessionStorage.getItem('e2e.sawUpdateScreen')).catch(() => '')

test('a new deploy shows the update screen on launch, reloads exactly once into the new worker, and never loops', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await watchUpdateScreen(page)
  await openApp(page)
  await waitForController(page)
  expect(await swTag(page)).toBe('no-reply') // old worker knows no tag
  const before = await page.evaluate(() => navigator.serviceWorker.controller!.scriptURL)

  deploy('v-next')
  let loads = 0
  page.on('load', () => (loads += 1))
  await page.evaluate(() => sessionStorage.removeItem('e2e.sawUpdateScreen'))
  await page.reload() // cold launch with a new build waiting on the server
  const afterReloadLoads = () => loads

  await expect.poll(() => sawUpdateScreen(page), { timeout: 15_000 }).toContain('Updating to the newest version')
  await expect.poll(afterReloadLoads, { timeout: 15_000 }).toBeGreaterThanOrEqual(2) // our reload + exactly the auto reload
  await expect.poll(() => swTag(page), { timeout: 15_000 }).toBe('v-next')
  expect(await page.evaluate(() => navigator.serviceWorker.controller!.scriptURL)).toBe(before)
  expect(Number(await page.evaluate(() => sessionStorage.getItem('clifts.launchUpdateAt')))).toBeGreaterThan(Date.now() - 20_000)
  await expect(page.getByTestId('launch-update-screen')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible()

  const settled = loads
  await page.waitForTimeout(10_000)
  expect(loads, 'no second automatic reload within 10 s').toBe(settled)
  expect(settled, 'exactly one automatic reload').toBe(2)
  expect(errors).toEqual([])
})

test('a live workout with a logged set is never interrupted by a new deploy', async ({ page }) => {
  await watchUpdateScreen(page)
  await openApp(page)
  await waitForController(page)

  await page.getByRole('button', { name: 'Start workout' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await gate.waitFor({ state: 'visible', timeout: 2500 }).catch(() => {})
  if (await gate.isVisible().catch(() => false)) {
    await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
    await gate.getByRole('button', { name: 'Accept and continue' }).click()
    await expect(gate).toBeHidden()
  }
  const live = page.getByRole('dialog', { name: 'Upper A' })
  await expect(live).toBeVisible()
  await live.getByRole('button', { name: /^Log (warm-up|set \d+)$/ }).click()
  await expect(live.getByRole('region', { name: 'Rest timer' })).toBeVisible()
  await page.waitForTimeout(500) // let the set persist to IndexedDB

  deploy('v-during-workout')
  let loads = 0
  page.on('load', () => (loads += 1))
  await page.evaluate(() => sessionStorage.removeItem('e2e.sawUpdateScreen'))
  await page.reload() // the workout resumes; no update is applied under it
  await expect(page.getByRole('dialog', { name: 'Upper A' })).toBeVisible()
  await page.waitForTimeout(10_000)
  expect(await sawUpdateScreen(page)).toBeNull()
  await expect(page.getByTestId('launch-update-screen')).toHaveCount(0)
  expect(loads, 'only our own reload').toBe(1)
  expect(await page.evaluate(() => sessionStorage.getItem('clifts.launchUpdateAt'))).toBeNull()
  expect(await swTag(page)).not.toBe('v-during-workout')
})

test('an offline launch shows no update screen and no delay', async ({ page, context }) => {
  await watchUpdateScreen(page)
  await openApp(page)
  await waitForController(page)
  deploy('v-offline')
  await context.setOffline(true)
  let loads = 0
  page.on('load', () => (loads += 1))
  await page.evaluate(() => sessionStorage.removeItem('e2e.sawUpdateScreen'))
  const t0 = Date.now()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible({ timeout: 5000 })
  expect(Date.now() - t0, 'offline launch is not delayed').toBeLessThan(4000)
  await page.waitForTimeout(10_000)
  expect(await sawUpdateScreen(page)).toBeNull()
  expect(loads).toBe(1)
})
