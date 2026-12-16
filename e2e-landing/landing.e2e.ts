import { expect, test, type Page } from '@playwright/test'

const HEADLINE = 'Your lifting log. Offline. No account.'
const APP_URL = 'https://clifts.ghostaistudio.dev/'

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

test('no scripts, no errors, no outside requests', async ({ page, baseURL }) => {
  const errors: string[] = []
  const outside: string[] = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => !r.url().startsWith(baseURL!) && outside.push(r.url()))
  await page.goto('/')
  await scrollToBottom(page)
  await page.waitForLoadState('networkidle')
  expect(await page.evaluate(() => document.scripts.length)).toBe(0)
  // The CSP allows no inline styles either.
  expect(await page.locator('[style], style').count()).toBe(0)
  expect(errors).toEqual([])
  expect(outside).toEqual([])
})

test('external links are safe', async ({ page }) => {
  await page.goto('/')
  const rels = await page.$$eval('a[target=_blank]', (as) => as.map((a) => a.getAttribute('rel') ?? ''))
  for (const rel of rels) expect(rel).toContain('noopener')
})
