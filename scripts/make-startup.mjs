// Rasterises public/logo.svg into iOS launch images (public/startup/*.png) and rewrites the matching
// <link rel="apple-touch-startup-image"> block in index.html. iOS shows white without them.
// Swap the logo: replace public/logo.svg, run `npm run startup`, commit the PNGs and index.html.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const svg = readFileSync(new URL('../public/logo.svg', import.meta.url), 'utf8')
const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
const kbSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="420 668 1090 594"><defs><clipPath id="f"><rect transform="translate(965 967) rotate(-22.8)" x="-3000" y="0" width="6000" height="3000"/></clipPath><clipPath id="b"><rect transform="translate(965 967) rotate(-22.8)" x="-3000" y="-3000" width="6000" height="3000"/></clipPath><mask id="l" maskUnits="userSpaceOnUse" x="-5000" y="-5000" width="10000" height="10000"><rect x="-5000" y="-5000" width="10000" height="10000" fill="#fff"/><g clip-path="url(#f)"><path transform="translate(965 967) rotate(-22.8)" d="M-573 0a573 184 0 1 0 1146 0a573 184 0 1 0 -1146 0ZM-543 -14a551 152 0 1 0 1102 0a551 152 0 1 0 -1102 0Z" fill="#000" fill-rule="evenodd" stroke="#000" stroke-width="30" stroke-linejoin="round"/></g></mask><mask id="r" maskUnits="userSpaceOnUse" x="-5000" y="-5000" width="10000" height="10000"><rect x="-5000" y="-5000" width="10000" height="10000" fill="#fff"/><rect x="610" y="665" width="730" height="600" fill="#000"/></mask></defs><g fill="#ededea" mask="url(#l)"><path d="M625 680H735V935L930 680H1065L848 965L1060 1250H922L735 995V1250H625Z"/><path fill-rule="evenodd" d="M1090 680H1135C1235 680 1305 740 1305 830C1305 885 1278 925 1232 948C1290 975 1325 1030 1325 1095C1325 1185 1250 1250 1150 1250H1108L922 1000V930ZM1030 785V905H1130C1166 905 1190 880 1190 845C1190 810 1166 785 1130 785ZM1030 992V1162H1148C1192 1162 1220 1130 1220 1078C1220 1025 1192 992 1148 992Z"/></g><g fill="#22e8ff" fill-rule="evenodd"><g mask="url(#r)"><g clip-path="url(#b)"><path transform="translate(965 967) rotate(-22.8)" d="M-573 0a573 184 0 1 0 1146 0a573 184 0 1 0 -1146 0ZM-543 -14a551 152 0 1 0 1102 0a551 152 0 1 0 -1102 0Z"/></g></g><g clip-path="url(#f)"><path transform="translate(965 967) rotate(-22.8)" d="M-573 0a573 184 0 1 0 1146 0a573 184 0 1 0 -1146 0ZM-543 -14a551 152 0 1 0 1102 0a551 152 0 1 0 -1102 0Z"/></g></g></svg>`
const kbSrc = `data:image/svg+xml;base64,${Buffer.from(kbSvg).toString('base64')}`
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
  const bottom = Math.round(ph * 0.058)
  const kickerPx = Math.round(dpr * 10)
  const kbMarkH = Math.round(dpr * 16)
  const kbTextPx = Math.round(dpr * 13.5)
  const gapPx = Math.round(dpr * 7)
  await page.setViewportSize({ width: pw, height: ph })
  await page.setContent(
    `<body style="margin:0;position:relative;display:grid;place-items:center;width:${pw}px;height:${ph}px;background:${BG};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif">` +
      `<img src="${src}" width="${mark}" height="${mark}">` +
      `<div style="position:absolute;left:0;right:0;bottom:${bottom}px;display:flex;flex-direction:column;align-items:center;gap:${Math.round(dpr * 6)}px">` +
      `<span style="font-size:${kickerPx}px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#a6a8ab;opacity:0.8">POWERED BY</span>` +
      `<span style="display:inline-flex;align-items:center;gap:${gapPx}px">` +
      `<img src="${kbSrc}" style="height:${kbMarkH}px;width:auto;display:block">` +
      `<span style="font-size:${kbTextPx}px;font-weight:750;letter-spacing:-0.02em;color:#ededea;line-height:1">KBTech <span style="font-weight:500;color:#a6a8ab">Global</span></span>` +
      `</span></div></body>`,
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
