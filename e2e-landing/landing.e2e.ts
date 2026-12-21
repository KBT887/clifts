import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { expect, test, type Page } from '@playwright/test'

const HEADLINE = 'Your workout coach. Offline. No account.'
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

test('all primary buttons open the app', async ({ page }) => {
  await page.goto('/')
  const buttons = page.locator('.bar .btn, .hero .btn, .built .btn')
  await expect(buttons).toHaveCount(3)
  for (const button of await buttons.all()) await expect(button).toHaveAttribute('href', APP_URL)
})

test('skip link, legal links and social metadata are available', async ({ page }) => {
  await page.goto('/')
  await page.keyboard.press('Tab')
  await expect(page.locator('.skip-link')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('main')).toBeFocused()
  for (const slug of ['privacy', 'terms', 'medical']) {
    await expect(page.locator(`.foot-links a[href="${APP_URL}#/${slug}"]`)).toHaveCount(1)
  }
  await expect(page.locator('meta[name="twitter:title"]')).toHaveAttribute('content', await page.locator('meta[property="og:title"]').getAttribute('content'))
  await expect(page.locator('meta[name="twitter:description"]')).toHaveAttribute('content', await page.locator('meta[property="og:description"]').getAttribute('content'))
  await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute('content', await page.locator('meta[property="og:image"]').getAttribute('content'))
  await expect(page.locator('meta[name="twitter:image:alt"]')).toHaveAttribute('content', await page.locator('meta[property="og:image:alt"]').getAttribute('content'))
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

for (const [id, labels] of [
  ['iphone', ['Page Menu', 'Share', 'Add to Home Screen', 'Open as Web App']],
  ['android', ['Get started', "Install C' Lifts", 'Install']],
] as const) {
  test(`${id} instructions follow the phone on scroll and rewind`, async ({ page }) => {
    await page.goto('/')
    const guide = page.locator('#' + id)
    await page.locator(`.hero a[href="#${id}"]`).click()
    await expect(guide.locator('a')).toHaveAttribute('href', APP_URL)
    await expect(guide.locator('li')).toHaveCount(labels.length)
    await expect(guide).toHaveAttribute('data-step', '1')
    await expect(guide.locator('.device')).toBeInViewport()
    for (const step of [...labels.keys(), 0]) {
      await guide.evaluate((el, fraction) => {
        const start = el.getBoundingClientRect().top + scrollY
        const distance = el.clientHeight - (el.firstElementChild as HTMLElement).offsetHeight
        scrollTo(0, start + distance * fraction)
      }, (step + 0.5) / labels.length)
      await expect(guide.locator('[aria-current="step"]')).toContainText(labels[step])
      await expect(guide.locator(step ? '.screen-' + (step + 1) : 'svg > .target')).toHaveCSS('opacity', '1')
    }
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(guide.locator('.walkthrough')).toHaveCSS('position', 'static')
    await expect(guide.locator('[aria-current]')).toHaveCount(0)
  })
}

test('enlarged steps work on a short phone and return focus', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  for (const id of ['iphone', 'android']) {
    const guide = page.locator('#' + id)
    await page.locator(`.hero a[href="#${id}"]`).click()
    await expect(guide.locator('.walkthrough')).toHaveCSS('position', 'static')
    const zoom = guide.locator('.zoom')
    await zoom.focus()
    await page.keyboard.press('Enter')
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Next step' }).click()
    await expect(dialog.locator('.screen-2')).toHaveCSS('opacity', '1')
    await dialog.getByRole('button', { name: 'Previous step' }).click()
    await expect(dialog.locator('svg > .target')).toHaveCSS('opacity', '1')
    await page.keyboard.press('Escape')
    await expect(zoom).toBeFocused()
    await expect(guide.locator('.device svg')).toHaveCount(1)
  }
})

test('dialog preserves step links and closes on the backdrop without motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const zoom = page.locator('#android .zoom')
  await zoom.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Previous step' }).click()
  await expect(dialog.getByRole('link', { name: "Open C' Lifts" })).toHaveAttribute('href', APP_URL)
  await page.mouse.click(1, 1)
  await expect(dialog).not.toBeVisible()
  await expect(zoom).toBeFocused()
})

test('install guides work without JavaScript', async ({ browser }) => {
  const page = await browser.newPage({ javaScriptEnabled: false })
  await page.goto('/')
  await expect(page.locator('#iphone .screen-3')).toHaveCSS('opacity', '1')
  await expect(page.locator('#android .screen-2')).toHaveCSS('opacity', '1')
  await expect(page.locator('#iphone ol')).toContainText('Add to Home Screen')
  await expect(page.locator('#android .install-note')).toContainText('Install and create shortcut')
  await page.close()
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
  // The hero link "Who built it" lands below the privacy section in one jump.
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
  await expect(page.locator('html')).not.toHaveClass(/js-motion/)
  await expect(page.locator('script[src^="/vendor/"]')).toHaveCount(0)
  await expect(page.locator('[data-scene="bar"] [data-count]')).toHaveText('185')
  await expect(page.locator('[data-scene="lock"] .lock-panel')).toBeVisible()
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
  await expect(page.locator('.pin-spacer')).toHaveCount(2)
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
  // 227_683 page images + 59_696 for the two coach figures + 70_000 for the two 3D form guide shots, plus 60_000 for textures.
  expect(total).toBeLessThan(227_683 + 59_696 + 70_000 + 60_000)
})

test('Star on GitHub is in the first viewport on phones and desktop', async ({ page }) => {
  for (const [width, height] of [[320, 568], [390, 844], [1440, 900]]) {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    const star = page.getByRole('banner').getByRole('link', { name: 'Star on GitHub' })
    await expect(star).toHaveAttribute('href', 'https://github.com/KBT887/clifts')
    await expect(star).toBeInViewport({ ratio: 1 })
    await page.evaluate(() => document.fonts.ready)
    // Both labels fit on a single row, including at 320px.
    expect((await page.locator('.bar').boundingBox())!.height).toBeLessThanOrEqual(88)
    await expect(page.locator('.hero .btn')).toBeInViewport({ ratio: 1 })
  }
})

test('keyboard reaches the app and GitHub with a visible focus ring', async ({ page }) => {
  await page.goto('/')
  await page.locator('.mark').focus()
  for (const link of ['.bar .btn', '.bar .star-link', '.hero .btn', '.bar-link', '.hint a:first-child', '.hint a:last-child', '#iphone a', '#iphone .zoom', '#android a', '#android .zoom', '.built .btn', '.built .star-link'].map((s) => page.locator(s))) {
    await page.keyboard.press('Tab')
    await expect(link).toBeFocused()
    await expect(link).toHaveCSS('outline-style', 'solid')
    await expect(link).toBeInViewport()
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  }
})

test('short screens show only finished plates and sets without pinning', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.pin-spacer')).toHaveCount(2)
  await page.setViewportSize({ width: 320, height: 660 })
  await expect(page.locator('.pin-spacer, .scene-bar .alt:visible, .scene-log .alt:visible')).toHaveCount(0)
  await expect(page.locator('.scene-bar [data-count]')).toHaveText('185')
  await expect(page.locator('.scene-log [data-next]')).toHaveText('3')
})

test('external links are safe', async ({ page }) => {
  await page.goto('/')
  const rels = await page.$$eval('a[target=_blank]', (as) => as.map((a) => a.getAttribute('rel') ?? ''))
  for (const rel of rels) expect(rel).toContain('noopener')
})

/** Every h1/h2 line: its transform, its opacity, and whether its mask clips. */
async function headlineLines(page: Page) {
  return page.evaluate(async () => {
    await Promise.all(document.getAnimations().map((a) => a.finished))
    return [...document.querySelectorAll('h1 .line > span, h2 .line > span')].map((el) => {
      let opacity = 1
      for (let n: Element | null = el; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity)
      return {
        text: el.textContent!.slice(0, 24),
        transform: getComputedStyle(el).transform,
        opacity,
        mask: getComputedStyle(el.parentElement!).overflow,
      }
    })
  })
}

const AT_REST = ['none', 'matrix(1, 0, 0, 1, 0, 0)']

test('headlines reveal with a mask', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.pin-spacer')).toHaveCount(2)
  await scrollInSteps(page)
  await expect.poll(async () => (await headlineLines(page)).filter((l) => !AT_REST.includes(l.transform)).map((l) => l.text)).toEqual([])
  const lines = await headlineLines(page)
  expect(lines.length).toBeGreaterThanOrEqual(10)
  for (const l of lines) {
    expect(l.opacity, l.text).toBe(1)
    expect(l.mask, l.text).toBe('hidden')
  }
  // Without the script there is no mask: v1 headlines.
  await page.evaluate(() => document.documentElement.classList.remove('js-motion'))
  for (const l of await headlineLines(page)) expect(l.mask, l.text).toBe('visible')
})

test('reduced motion has no wipes', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  const page = await context.newPage()
  await page.goto('/')
  await expect(page.locator('html')).not.toHaveClass(/js-motion/)
  await expect(page.locator('script[src^="/vendor/"]')).toHaveCount(0)
  // Straight away, without scrolling: every line is in place, untransformed.
  const lines = await page.$$eval('h1 .line > span, h2 .line > span', (els) => els.map((el) => getComputedStyle(el).transform))
  expect(lines.length).toBeGreaterThanOrEqual(10)
  for (const t of lines) expect(t).toBe('none')
  for (const l of await headlineLines(page)) {
    expect(l.transform, l.text).toBe('none')
    expect(l.opacity, l.text).toBe(1)
  }
  await context.close()
})

test('focus staging dims the rest', async ({ page }) => {
  await page.goto('/')
  const rows = () => page.$$eval('[data-scene="log"] [data-set]', (els) => els.map((el) => Number(getComputedStyle(el).opacity)))
  // Halfway through the log scene: one set is being logged.
  await expect(page.locator('.pin-spacer')).toHaveCount(2)
  await page.evaluate(() => {
    const st = ScrollTrigger.getAll().filter((t) => t.pin)[1]
    window.scrollTo(0, (st.start + st.end) / 2)
  })
  await expect.poll(async () => {
    const o = await rows()
    return o.includes(1) && o.some((v) => v < 0.8)
  }).toBe(true)
  // Past the end everything is back at full strength.
  await scrollInSteps(page)
  await expect
    .poll(() =>
      page.$$eval('[data-scene="log"] .scene-head, [data-scene="log"] .log-screen > *, [data-scene="log"] [data-set]', (els) =>
        els.map((el) => getComputedStyle(el).opacity).filter((o) => o !== '1'),
      ),
    )
    .toEqual([])
})

test('Theo and Tess are shown with the invented-coach and kit credit line', async ({ page }) => {
  await page.goto('/')
  const coaches = page.getByRole('region', { name: 'Meet Theo and Tess.' })
  await coaches.scrollIntoViewIfNeeded()
  await expect(coaches).toContainText('Theo and Tess are invented coaches with scripted tips. Kit by Gym Buddies Athleisure.')
  for (const name of ['Theo', 'Tess']) {
    const img = coaches.getByRole('img', { name: new RegExp(`^${name}, a cartoon coach`) })
    await expect(img).toBeVisible()
    expect(await img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true)
  }
})
