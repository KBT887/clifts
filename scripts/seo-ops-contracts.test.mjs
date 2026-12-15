import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// Pre-launch contracts: SEO metadata, static error page, OG card, PWA precache exclusions and CI/uptime workflows.
const root = fileURLToPath(new URL('..', import.meta.url))
const read = (rel) => readFileSync(join(root, rel), 'utf8')
const ORIGIN = 'https://clifts.ghostaistudio.dev'

const metaContent = (html, attr, key) => {
  const rx = new RegExp(`<meta\\s+${attr}="${key.replace(/[.:]/g, '\\$&')}"\\s+content="([^"]*)"`, 'i')
  return html.match(rx)?.[1]
}

// Third-party telemetry, analytics or beacon hosts that must never appear in shipped pages or workflows.
const TELEMETRY = /google-analytics|googletagmanager|gtag\(|plausible\.io|segment\.(io|com)|mixpanel|amplitude|posthog|sentry\.io|datadoghq|newrelic|hotjar|clarity\.ms|cloudflareinsights|beacon/i

describe('robots.txt and sitemap.xml', () => {
  it('allows the site, blocks the API and points at the sitemap', () => {
    const robots = read('public/robots.txt')
    expect(robots).toMatch(/^User-agent: \*$/m)
    expect(robots).toMatch(/^Allow: \/$/m)
    expect(robots).toMatch(/^Disallow: \/api\/$/m)
    expect(robots).toMatch(new RegExp(`^Sitemap: ${ORIGIN}/sitemap\\.xml$`, 'm'))
  })

  it('lists the canonical origin in a valid sitemaps.org urlset', () => {
    const xml = read('public/sitemap.xml')
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')
    expect(xml).toContain(`<loc>${ORIGIN}/</loc>`)
    expect(xml.trim().endsWith('</urlset>')).toBe(true)
    expect(xml.match(/<url>/g)?.length).toBe(xml.match(/<\/url>/g)?.length)
  })
})

describe('public/404.html', () => {
  const html = read('public/404.html')

  it('has no script at all, so it holds under script-src self', () => {
    expect(html).not.toMatch(/<script\b/i)
    expect(html).not.toMatch(/\son[a-z]+\s*=/i)
    expect(html).not.toMatch(/javascript:/i)
  })

  it('says page not found and links back to the app root', () => {
    expect(html).toContain('Page not found')
    expect(html).toMatch(/<a [^>]*href="\/"[^>]*>Back to C' Lifts<\/a>/)
    expect(html).toMatch(/<meta name="robots" content="noindex"/)
  })

  it('carries dark Studio Glass and light Concrete styles', () => {
    expect(html).toMatch(/#1c1d1f/i)
    expect(html).toContain('@media (prefers-color-scheme: light)')
    expect(html).not.toMatch(TELEMETRY)
    expect(html).not.toMatch(/https?:\/\//)
  })
})

describe('public/og-card.png', () => {
  const path = join(root, 'public', 'og-card.png')
  const buf = readFileSync(path)

  it('is a real PNG at 1200x630', () => {
    expect([...buf.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(buf.toString('ascii', 12, 16)).toBe('IHDR')
    expect(buf.readUInt32BE(16)).toBe(1200)
    expect(buf.readUInt32BE(20)).toBe(630)
  })

  it('stays under 60 kB', () => {
    expect(statSync(path).size).toBeLessThan(60_000)
  })
})

describe('index.html metadata', () => {
  const html = read('index.html')

  it('keeps the app shell intact', () => {
    expect(html).toContain('<script src="/theme-boot.js"></script>')
    expect(html).toContain('<script type="module" src="/src/main.tsx"></script>')
    expect(html).toContain('<!-- startup:begin (npm run startup) -->')
    expect(html).toContain('<!-- startup:end -->')
  })

  it('declares the canonical URL', () => {
    expect(html).toContain(`<link rel="canonical" href="${ORIGIN}/" />`)
  })

  it('has complete Open Graph and Twitter card tags', () => {
    expect(metaContent(html, 'property', 'og:type')).toBe('website')
    expect(metaContent(html, 'property', 'og:site_name')).toBe("C' Lifts")
    expect(metaContent(html, 'property', 'og:title')).toBe("C' Lifts by KB — Offline Strength Training Log")
    expect(metaContent(html, 'property', 'og:description')).toBeTruthy()
    expect(metaContent(html, 'property', 'og:url')).toBe(`${ORIGIN}/`)
    expect(metaContent(html, 'property', 'og:image')).toBe(`${ORIGIN}/og-card.png`)
    expect(metaContent(html, 'property', 'og:image:width')).toBe('1200')
    expect(metaContent(html, 'property', 'og:image:height')).toBe('630')
    expect(metaContent(html, 'property', 'og:image:alt')).toBeTruthy()
    expect(metaContent(html, 'name', 'twitter:card')).toBe('summary_large_image')
    expect(metaContent(html, 'name', 'twitter:title')).toBeTruthy()
    expect(metaContent(html, 'name', 'twitter:description')).toBeTruthy()
    expect(metaContent(html, 'name', 'twitter:image')).toBe(`${ORIGIN}/og-card.png`)
  })

  it('has one valid SoftwareApplication JSON-LD block and no other inline script', () => {
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    const inline = scripts.filter(([, attrs]) => !/\bsrc=/.test(attrs))
    expect(inline).toHaveLength(1)
    const [, attrs, body] = inline[0]
    expect(attrs.trim()).toBe('type="application/ld+json"')
    const ld = JSON.parse(body)
    expect(ld).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: "C' Lifts",
      applicationCategory: 'HealthApplication',
      operatingSystem: 'Web, iOS, Android',
      url: `${ORIGIN}/`,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    })
    expect(html).not.toMatch(TELEMETRY)
  })
})

describe('vite.config.ts precache exclusions', () => {
  const config = read('vite.config.ts')

  it('never precaches the 404 page', () => {
    expect(config).toContain("globIgnores: ['404.html']")
  })

  it('keeps /api/ and /404.html out of the navigation fallback', () => {
    const denylist = config.match(/navigateFallbackDenylist:\s*\[([^\]]*)\]/)?.[1] ?? ''
    expect(denylist).toContain('/^\\/api\\//')
    expect(denylist).toContain('/^\\/404\\.html$/')
  })
})

describe('GitHub workflows', () => {
  const ciPath = '.github/workflows/web-ci.yml'
  const uptimePath = '.github/workflows/uptime-check.yml'

  it('both workflows exist', () => {
    expect(existsSync(join(root, ciPath))).toBe(true)
    expect(existsSync(join(root, uptimePath))).toBe(true)
  })

  it('web CI runs on dev, staging and main with read-only permissions', () => {
    const ci = read(ciPath)
    expect(ci).toMatch(/push:\s*\n\s*branches: \[dev, staging, main\]/)
    expect(ci).toMatch(/pull_request:\s*\n\s*branches: \[dev, staging, main\]/)
    expect(ci).toMatch(/permissions:\s*\n\s*contents: read/)
    expect(ci).not.toMatch(/contents: write|secrets\./)
    expect(ci.match(/runs-on: ([\w-]+)/g)).toEqual(Array(3).fill('runs-on: ubuntu-latest'))
  })

  it('web CI gates lint, function types, tests and both builds', () => {
    const ci = read(ciPath)
    for (const step of [
      'npm ci',
      'npm run lint',
      'npx tsc --noEmit -p functions/tsconfig.json',
      'npm test',
      'npm run build',
      'npm run build:native',
    ]) {
      expect(ci).toContain(step)
    }
  })

  it('web CI blocks on runtime advisories and only reports devDependency ones', () => {
    const ci = read(ciPath)
    expect(ci).toContain('dependency-audit:')
    expect(ci).toContain('npm ci --ignore-scripts')
    expect(ci).toMatch(/run: npm audit --omit=dev --audit-level=moderate\s*$/m)
    expect(ci).toContain('npm audit --audit-level=moderate || true')
  })

  it('web CI runs the Playwright suites after the build job and keeps the report on failure', () => {
    const ci = read(ciPath)
    expect(ci).toContain('e2e-matrix:')
    expect(ci).toMatch(/e2e-matrix:[\s\S]*needs: quality-and-build/)
    expect(ci).toContain('npx playwright install --with-deps chromium')
    expect(ci).toContain('npx playwright test e2e/app.e2e.ts e2e/adaptive-a11y-i18n.e2e.ts e2e/scaling-offline.e2e.ts')
    expect(ci).toMatch(/if: failure\(\)[\s\S]*path: playwright-report/)
  })

  it('uptime check runs every 6 hours, read-only, and never posts feedback', () => {
    const up = read(uptimePath)
    expect(up).toContain("cron: '17 */6 * * *'")
    expect(up).toContain('workflow_dispatch:')
    expect(up).toMatch(/permissions:\s*\n\s*contents: read/)
    expect(up).toContain('runs-on: ubuntu-latest')
    expect(up).toContain('https://clifts.ghostaistudio.dev')
    for (const path of ['/manifest.webmanifest', '/sw.js', '/robots.txt', '/og-card.png', '/api/feedback']) {
      expect(up).toContain(path)
    }
    expect(up).toContain('"405"')
    expect(up).toContain('"404"')
    expect(up).toMatch(/content-security-policy/i)
    expect(up).toMatch(/permissions-policy/i)
    const code = up
      .split('\n')
      .filter((line) => !/^\s*#/.test(line))
      .join('\n')
    const curls = code.split('\n').filter((line) => /\bcurl\b/.test(line))
    expect(curls.length).toBeGreaterThanOrEqual(4)
    for (const line of curls) {
      expect(line).not.toMatch(/\s-X\s|--request\s|--data|\s-d\s|--form|\s-F\s|--json|\s-T\s|--upload-file/)
    }
    expect(code).not.toMatch(/discord|webhook/i)
    expect(up).not.toMatch(/secrets\./)
  })

  it('neither workflow sends third-party telemetry', () => {
    for (const path of [ciPath, uptimePath]) {
      expect(read(path)).not.toMatch(TELEMETRY)
    }
  })

  it('pins every GitHub Action to a full 40-character commit SHA and pins XcodeGen 2.43.0', () => {
    for (const path of [ciPath, '.github/workflows/native-build.yml', uptimePath]) {
      const lines = read(path).split(/\r?\n/)
      for (const line of lines) {
        if (/^\s*-?\s*uses:\s*/.test(line)) {
          expect(line, `${path}: ${line}`).toMatch(/@[0-9a-f]{40}(\s+#.*)?$/)
        }
      }
    }
    const nativeCi = read('.github/workflows/native-build.yml')
    expect(nativeCi).toContain('XcodeGen/releases/download/2.43.0/xcodegen.zip')
    expect(nativeCi).not.toContain('brew install xcodegen')
  })
})
