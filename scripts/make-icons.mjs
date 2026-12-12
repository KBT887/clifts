// Rasterises public/logo.svg into the PWA and Apple icons with the installed Chrome.
// Swap the logo: replace public/logo.svg, run `npm run icons`, commit the PNGs.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const svg = readFileSync(new URL('../public/logo.svg', import.meta.url), 'utf8')
const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
const BG = '#1C1D1F'

// scale = share of the canvas the logo fills. Maskable keeps it inside the 80% safe zone.
const ICONS = [
  { file: 'icon-192.png', size: 192, scale: 1, bg: BG },
  { file: 'icon-512.png', size: 512, scale: 1, bg: BG }, // the mark has no disc of its own: a light C vanishes on a light launcher
  { file: 'icon-512-maskable.png', size: 512, scale: 0.72, bg: BG },
  { file: 'apple-touch-icon-180.png', size: 180, scale: 0.86, bg: BG },
]

const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage()
for (const { file, size, scale, bg } of ICONS) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(
    `<body style="margin:0;display:grid;place-items:center;width:${size}px;height:${size}px;background:${bg ?? 'transparent'}">` +
      `<img src="${src}" width="${Math.round(size * scale)}" height="${Math.round(size * scale)}"></body>`,
  )
  await page.screenshot({ path: fileURLToPath(new URL(`../public/icons/${file}`, import.meta.url)), omitBackground: !bg })
  console.log('wrote', file)
}
await browser.close()
