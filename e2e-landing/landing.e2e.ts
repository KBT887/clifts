import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { expect, test, type Page } from '@playwright/test'

const HEADLINE = 'Your lifting log. Offline. No account.'
const APP_URL = 'https://clifts.ghostaistudio.dev/'
declare const ScrollTrigger: { getAll(): { pin?: Element; start: number; end: number }[] }

const CSP = readFileSync(join('landing', '_headers'), 'utf8').match(/Content-Security-Policy: (.+)/)![1]

/** Brings each image on screen for a couple of frames so every lazy one gets requested, then ends at the bottom. */
async function scrollToBottom(page: Page) {
  await page.evaluate(async () => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    for (const img of document.images) {
      img.scrollIntoView({ block: 'center' })
      await frame()
    }
    window.scrollTo(0, document.documentElement.scrollHeight)
    await frame()
  })
}

/** WCAG 2 contrast ratio between two computed `rgb()` / `rgba()` colours. */
function contrast(a: string, b: string): number {
  const lum = (c: string) => {
    const [r, g, bl] = (c.match(/[\d.]+/g) ?? []).slice(0, 3).map((v) => {
      const s = Number(v) / 255
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

test('no horizontal overflow', async ({ page }) => {
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    expect(fits, `overflow at ${width}px`).toBe(true)
  }
})

test('one h1 with the headline', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('h1')).toHaveCount(1)
  await expect(page.locator('h1')).toHaveText(HEADLINE)
})

test('primary button opens the app', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('link', { name: "Open C' Lifts" }).first()).toHaveAttribute('href', APP_URL)
})

test('images have alt, size and load', async ({ page }) => {
  await page.goto('/')
  await scrollToBottom(page)
  await page.waitForFunction(() => [...document.images].every((i) => i.complete))
  const imgs = await page.$$eval('img', (els) =>
    els.map((i) => ({
      src: i.getAttribute('src'),
      alt: i.getAttribute('alt')?.trim() ?? '',
      width: i.getAttribute('width'),
      height: i.getAttribute('height'),
      loaded: i.naturalWidth > 0,
      inHero: !!i.closest('.hero'),
      loading: i.getAttribute('loading'),
    })),
  )
  expect(imgs.length).toBeGreaterThan(0)
  for (const img of imgs) {
    expect(img.alt, `${img.src} alt`).not.toBe('')
    expect(img.width, `${img.src} width`).toBeTruthy()
    expect(img.height, `${img.src} height`).toBeTruthy()
    expect(img.loaded, `${img.src} loaded`).toBe(true)
    if (!img.inHero) expect(img.loading, `${img.src} lazy`).toBe('lazy')
  }
})

test('content visible with reduced motion', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce', javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto('/')
  const opacities = await page.evaluate(async () => {
    await Promise.all(document.getAnimations().map((a) => a.finished))
    return [...document.querySelectorAll('.rise')].map((s) => getComputedStyle(s).opacity)
  })
  expect(opacities.length).toBeGreaterThan(0)
  for (const o of opacities) expect(o).toBe('1')
  await context.close()
})

test('light scheme contrast', async ({ browser }) => {
  const context = await browser.newContext({ colorScheme: 'light' })
  const page = await context.newPage()
  await page.goto('/')
  const pairs = await page.evaluate(() =>
    [...document.querySelectorAll('.muted')].map((el) => {
      let node: Element | null = el
      let bg = 'rgba(0, 0, 0, 0)'
      while (node) {
        bg = getComputedStyle(node).backgroundColor
        if (!/rgba?\(.*,\s*0\)$/.test(bg)) break
        node = node.parentElement
      }
      return { fg: getComputedStyle(el).color, bg, text: el.textContent!.slice(0, 30) }
    }),
  )
  expect(pairs.length).toBeGreaterThan(0)
  for (const { fg, bg, text } of pairs) expect(contrast(fg, bg), text).toBeGreaterThanOrEqual(4.5)
  await context.close()
})

test('install hint present', async ({ page }) => {
  await page.goto('/')
  const text = await page.locator('body').innerText()
  expect(text).toContain('Add to Home Screen')
  expect(text).toContain('Install app')
})

test('only self-hosted scripts, no errors, no outside requests', async ({ page, baseURL }) => {
  const errors: string[] = []
  const outside: string[] = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => !r.url().startsWith(baseURL!) && outside.push(r.url()))
  // vite preview ignores _headers, so serve the page with the production CSP: a blocked script or style shows up as a console error.
  await page.route(`${baseURL}/`, async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': CSP } })
  })
  await page.goto('/')
  await scrollToBottom(page)
  await page.waitForLoadState('networkidle')
  const scripts = await page.$$eval('script', (els) => els.map((s) => ({ src: s.getAttribute('src'), inline: s.textContent!.trim() })))
  expect(scripts.length).toBeGreaterThan(0)
  for (const s of scripts) {
    expect(s.src, 'no inline scripts').toBeTruthy()
    expect(s.src!.startsWith('/vendor/') || s.src === '/motion.js', s.src!).toBe(true)
    expect(s.inline).toBe('')
  }
  // The CSP allows no style elements either (GSAP writes styles through the CSSOM, which CSP permits).
  expect(await page.locator('style').count()).toBe(0)
  expect(errors).toEqual([])
  expect(outside).toEqual([])
})

/** Scrolls down a third of a screen at a time so every scrubbed scene passes through its whole range. */
async function scrollInSteps(page: Page) {
  await page.evaluate(async () => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    for (let y = 0; y < document.documentElement.scrollHeight; y += Math.round(innerHeight / 3)) {
      window.scrollTo(0, y)
      await frame()
    }
    window.scrollTo(0, document.documentElement.scrollHeight)
    await frame()
  })
}

/** Rendered scene elements left (nearly) invisible. Dimmed is fine (the locked log is meant to be faint); gone is not. */
async function hiddenSceneParts(page: Page) {
  return page.evaluate(async () => {
    await Promise.all(document.getAnimations().map((a) => a.finished))
    return [...document.querySelectorAll('[data-scene], [data-scene] *')]
      .filter((el) => el.getClientRects().length > 0 && Number(getComputedStyle(el).opacity) < 0.1)
      .map((el) => `${el.tagName.toLowerCase()}.${el.getAttribute('class') ?? ''} ${getComputedStyle(el).opacity}`)
  })
}

async function scenesReachEndState(page: Page) {
  await page.goto('/')
  await expect(page.locator('html')).toHaveClass(/js-motion/)
  // At the top the bar is still empty: the scene really starts from 45.
  await expect(page.locator('[data-scene="bar"] [data-count]')).toHaveText('45')
  await scrollInSteps(page)
  await expect(page.locator('[data-scene="bar"]')).toContainText('185')
  await expect(page.locator('[data-scene="bar"] [data-count]')).toHaveText('185')
  await expect(page.locator('[data-scene="log"] [data-next]')).toHaveText('3')
  await expect(page.locator('[data-scene="timer"] [data-count]')).toHaveText('1:00')
  await expect(page.locator('[data-scene="lock"]')).toHaveAttribute('data-done', 'true')
}

test('scenes reach their end state', async ({ page }) => {
  await scenesReachEndState(page)
})

test.describe('at 1440', () => {
  test.use({ viewport: { width: 1440, height: 900 } })
  test('scenes reach their end state', async ({ page }) => {
    await scenesReachEndState(page)
  })
})

test('lock still closes after a jump past it', async ({ page }) => {
  // The header link "Who built it" lands below the privacy section in one jump.
  await page.goto('/#built')
  await page.locator('#privacy').scrollIntoViewIfNeeded()
  await expect(page.locator('[data-scene="lock"]')).toHaveAttribute('data-done', 'true')
  const [stage, cover] = await Promise.all([page.locator('.lock-stage').boundingBox(), page.locator('.lock-panel').boundingBox()])
  // The cover sits over the whole stage: nothing of the log shows.
  expect(Math.abs(stage!.y - cover!.y)).toBeLessThan(1)
  expect(Math.abs(stage!.height - cover!.height)).toBeLessThan(1)
})

test('reduced motion shows final states without pinning', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  const page = await context.newPage()
  await page.goto('/')
  await expect(page.locator('html')).toHaveClass(/js-motion/)
  await expect(page.locator('[data-scene="bar"] [data-count]')).toHaveText('185')
  await expect(page.locator('[data-scene="lock"]')).toHaveAttribute('data-done', 'true')
  await expect(page.locator('[data-scene="timer"] [data-count]')).toHaveText('1:00')
  await expect(page.locator('[data-scene="log"] [data-next]')).toHaveText('3')
  expect(await page.locator('.pin-spacer').count()).toBe(0)
  const opacities = await page.evaluate(async () => {
    await Promise.all(document.getAnimations().map((a) => a.finished))
    return [...document.querySelectorAll('.rise, [data-scene]')].map((s) => getComputedStyle(s).opacity)
  })
  expect(opacities.length).toBeGreaterThan(4)
  for (const o of opacities) expect(o).toBe('1')
  expect(await hiddenSceneParts(page)).toEqual([])
  await context.close()
})

test('turning on reduced motion mid-scene shows the final numbers', async ({ page }) => {
  await page.goto('/')
  // Stop halfway through the bar scene, where the total is still on its way up.
  await page.evaluate(() => {
    const st = ScrollTrigger.getAll().find((t) => t.pin)!
    window.scrollTo(0, (st.start + st.end) / 2)
  })
  await expect(page.locator('[data-scene="bar"] [data-count]')).not.toHaveText('185')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('[data-scene="bar"] [data-count]')).toHaveText('185')
  await expect(page.locator('[data-scene="timer"] [data-count]')).toHaveText('1:00')
  await expect(page.locator('[data-scene="log"] [data-next]')).toHaveText('3')
  expect(await page.locator('.pin-spacer').count()).toBe(0)
})

test('no JS is v1', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto('/')
  await expect(page.locator('html')).not.toHaveClass(/js-motion/)
  for (const scene of ['bar', 'log', 'timer', 'lock']) await expect(page.locator(`[data-scene="${scene}"]`)).toBeVisible()
  await expect(page.locator('[data-scene="bar"] [data-count]')).toHaveText('185')
  await expect(page.locator('[data-scene="bar"] [data-plate]')).toHaveCount(4)
  await expect(page.locator('[data-scene="log"] [data-set].is-done')).toHaveCount(2)
  await expect(page.locator('[data-scene="timer"] [data-count]')).toBeVisible()
  await expect(page.locator('[data-scene="lock"]')).toContainText("C' Lifts is locked")
  expect(await hiddenSceneParts(page)).toEqual([])
  await context.close()
})

test('scripts stay small', async ({ page }) => {
  const files: string[] = []
  page.on('response', (r) => {
    const path = new URL(r.url()).pathname
    if (path.endsWith('.js')) files.push(path)
  })
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  expect(files.length).toBe(3)
  const gzip = files.reduce((sum, f) => sum + gzipSync(readFileSync(join('landing', f))).length, 0)
  expect(gzip).toBeLessThan(60_000)
})

// v2 shipped 227,683 bytes of images over a full scroll; the texture pass added about 34 kB, so 60 kB is the headroom.
test('textures stay light', async ({ page }) => {
  const bodies: Promise<number>[] = []
  page.on('response', (r) => {
    if ((r.headers()['content-type'] ?? '').startsWith('image/')) bodies.push(r.body().then((b) => b.length).catch(() => 0))
  })
  await page.goto('/')
  await scrollToBottom(page)
  await page.waitForLoadState('networkidle')
  const total = (await Promise.all(bodies)).reduce((a, b) => a + b, 0)
  expect(total).toBeGreaterThan(0)
  expect(total).toBeLessThan(227_683 + 60_000)
})

test('external links are safe', async ({ page }) => {
  await page.goto('/')
  const rels = await page.$$eval('a[target=_blank]', (as) => as.map((a) => a.getAttribute('rel') ?? ''))
  for (const rel of rels) expect(rel).toContain('noopener')
})
