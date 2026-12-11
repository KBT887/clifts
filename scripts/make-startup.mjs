// Rasterises public/logo.svg into iOS launch images (public/startup/*.png) and rewrites the matching
// <link rel="apple-touch-startup-image"> block in index.html. iOS shows white without them.
// Swap the logo: replace public/logo.svg, run `npm run startup`, commit the PNGs and index.html.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const svg = readFileSync(new URL('../public/logo.svg', import.meta.url), 'utf8')
const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
const BG = '#1C1D1F'

// [css width, css height, device pixel ratio], portrait. iPhone SE to iPhone 17 Pro Max / Air, then common iPads.
const SIZES = [
  [375, 667, 2], // SE, 8
  [414, 736, 3], // 8 Plus
  [375, 812, 3], // X, XS, 11 Pro
  [414, 896, 2], // XR, 11
  [414, 896, 3], // XS Max, 11 Pro Max
  [360, 780, 3], // 12 mini, 13 mini
  [390, 844, 3], // 12, 13, 14
  [428, 926, 3], // 12 Pro Max, 13 Pro Max, 14 Plus
  [393, 852, 3], // 14 Pro, 15, 16
  [430, 932, 3], // 14 Pro Max, 15 Plus, 16 Plus
  [402, 874, 3], // 16 Pro, 17 Pro
  [420, 912, 3], // 17 Air
  [440, 956, 3], // 16 Pro Max, 17 Pro Max
  [810, 1080, 2], // iPad 10.2"
  [834, 1194, 2], // iPad Air, iPad Pro 11"
  [1024, 1366, 2], // iPad Pro 12.9"
]

mkdirSync(new URL('../public/startup/', import.meta.url), { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage()
const tags = []
for (const [w, h, dpr] of SIZES) {
  const pw = w * dpr
  const ph = h * dpr
  const mark = Math.round(Math.min(pw, ph) * 0.22)
  await page.setViewportSize({ width: pw, height: ph })
  await page.setContent(
    `<body style="margin:0;display:grid;place-items:center;width:${pw}px;height:${ph}px;background:${BG}">` +
      `<img src="${src}" width="${mark}" height="${mark}"></body>`,
  )
  const file = `${pw}x${ph}.png`
  await page.screenshot({ path: fileURLToPath(new URL(`../public/startup/${file}`, import.meta.url)) })
  tags.push(
    `    <link rel="apple-touch-startup-image" href="/startup/${file}" media="(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait)" />`,
  )
  console.log('wrote', file)
}
await browser.close()

const htmlUrl = new URL('../index.html', import.meta.url)
const html = readFileSync(htmlUrl, 'utf8')
const block = `<!-- startup:begin (npm run startup) -->\n${tags.join('\n')}\n    <!-- startup:end -->`
writeFileSync(htmlUrl, html.replace(/<!-- startup:begin[\s\S]*?<!-- startup:end -->/, block))
