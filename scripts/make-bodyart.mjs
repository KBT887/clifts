// Generates src/data/bodyart/{male,female}.ts from react-native-body-highlighter 3.2.0 (MIT).
// Usage: node scripts/make-bodyart.mjs <unpacked package dir> [figma export dir]
// The package files are read as text and never executed. Path strings are copied verbatim.
// Bounding boxes come from headless Chrome (the repo's @playwright/test, installed Chrome).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

const [PKG, FIGMA_DIR] = process.argv.slice(2)
if (!PKG) {
  console.error('Usage: node scripts/make-bodyart.mjs <unpacked react-native-body-highlighter dir> [figma export dir]')
  process.exit(1)
}
const OUT = join(import.meta.dirname, '..', 'src', 'data', 'bodyart')

const SLUG_TO_MUSCLE = {
  chest: 'chest',
  deltoids: 'shoulders',
  biceps: 'biceps',
  triceps: 'triceps',
  forearm: 'forearms',
  abs: 'abs',
  obliques: 'abs',
  trapezius: 'upper_back',
  gluteal: 'glutes',
  quadriceps: 'quads',
  hamstring: 'hamstrings',
  adductors: 'adductors',
  calves: 'calves',
  'lower-back': 'lower_back',
  'upper-back': 'upper_back', // the largest path on each side becomes lats, below
}
const DETAIL = new Set(['head', 'hair', 'neck', 'hands', 'knees', 'ankles', 'feet', 'tibialis'])
// Order follows MUSCLES in src/data/muscles.ts.
const TILE_VIEW = {
  chest: 'front',
  shoulders: 'front',
  biceps: 'front',
  triceps: 'back',
  forearms: 'front',
  abs: 'front',
  upper_back: 'back',
  lats: 'back',
  lower_back: 'back',
  glutes: 'back',
  quads: 'front',
  hamstrings: 'back',
  adductors: 'front',
  calves: 'back',
}
const MARGIN = 0.03 // of the figure height, on every side of each full view
// Tuned by eye on the contact sheets: the lit muscle keeps clear space on every side, and the
// floor stops small muscles (lower back, lats, chest) from zooming far past their neighbours.
const CROP_SCALE_X = 1.35 // window width, at least this much wider than the muscle
const CROP_SCALE_Y = 1.2 // window height, at least this much taller (tall muscles would otherwise shrink in a 4:3 window)
const CROP_FLOOR = 0.55 // narrowest tile window, relative to the figure width
const TILE_ASPECT = 4 / 3 // width / height of the tile window; MusclePicker draws it at aspect-[4/3]

const FIGURES = {
  male: { front: 'bodyFront', back: 'bodyBack', wrapper: 'SvgMaleWrapper' },
  female: { front: 'bodyFemaleFront', back: 'bodyFemaleBack', wrapper: 'SvgFemaleWrapper' },
}

/** [{ slug, side, d }] in source order, from an asset file read as text. */
function readParts(file) {
  const src = readFileSync(file, 'utf8')
  const out = []
  let slug = null
  let side = 'common'
  const re = /slug:\s*"([a-z-]+)"|\b(left|right|common):\s*\[|"([Mm][^"]+)"/g
  for (const m of src.matchAll(re)) {
    if (m[1]) slug = m[1]
    else if (m[2]) side = m[2]
    else if (m[3] && slug) out.push({ slug, side, d: m[3] })
  }
  return out
}

/** The wrapper's two outline paths, front then back. */
function readOutlines(file) {
  const list = [...readFileSync(file, 'utf8').matchAll(/\bd=\s*"([Mm][^"]+)"/g)].map((m) => m[1])
  if (list.length !== 2) throw new Error(`${file}: expected 2 outline paths, found ${list.length}`)
  return { front: list[0], back: list[1] }
}

const union = (boxes) => {
  const x0 = Math.min(...boxes.map((b) => b.x))
  const y0 = Math.min(...boxes.map((b) => b.y))
  const x1 = Math.max(...boxes.map((b) => b.x + b.width))
  const y1 = Math.max(...boxes.map((b) => b.y + b.height))
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}
const r2 = (n) => Math.round(n * 100) / 100
const boxStr = (b) => [b.x, b.y, b.width, b.height].map(r2).join(' ')

const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage()
/** getBBox for each path string, in order. */
async function bboxes(paths) {
  return page.evaluate((list) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    document.body.append(svg)
    const out = list.map((d) => {
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path')
      p.setAttribute('d', d)
      svg.append(p)
      const b = p.getBBox()
      return { x: b.x, y: b.y, width: b.width, height: b.height }
    })
    svg.remove()
    return out
  }, paths)
}

const figures = {}
for (const [figure, files] of Object.entries(FIGURES)) {
  const outlines = readOutlines(join(PKG, 'dist', 'components', `${files.wrapper}.js`))
  const art = { views: {}, tiles: {}, sourceCounts: {} }
  for (const view of ['front', 'back']) {
    const parts = readParts(join(PKG, 'dist', 'assets', `${files[view]}.js`))
    art.sourceCounts[view] = parts.length
    const boxes = await bboxes(parts.map((p) => p.d))
    const [outlineBox] = await bboxes([outlines[view]])
    parts.forEach((p, i) => (p.box = boxes[i]))

    // Lats: the largest upper-back path on each side.
    for (const side of ['left', 'right']) {
      const ub = parts.filter((p) => p.slug === 'upper-back' && p.side === side)
      if (ub.length === 0) continue
      const area = (p) => p.box.width * p.box.height
      ub.reduce((a, b) => (area(b) > area(a) ? b : a)).muscle = 'lats'
    }
    const muscles = {}
    const muscleBoxes = {}
    const detail = []
    for (const p of parts) {
      const muscle = p.muscle ?? SLUG_TO_MUSCLE[p.slug]
      if (muscle) {
        ;(muscles[muscle] ??= []).push(p.d)
        ;(muscleBoxes[muscle] ??= []).push(p.box)
      } else if (DETAIL.has(p.slug)) detail.push(p.d)
      else throw new Error(`${figure} ${view}: unknown slug "${p.slug}"`)
    }
    const hairBoxes = parts.filter((p) => p.slug === 'hair').map((p) => p.box)
    art.views[view] = { silhouette: outlines[view], muscles, detail, figureBox: union([outlineBox, ...boxes]), muscleBoxes, hairBox: hairBoxes.length ? union(hairBoxes) : null }
  }
  figures[figure] = art
}
await browser.close()


/** Window of `side` centred on `c`, moved to stay inside [lo, hi] (centred on it when it cannot fit). */
const place = (c, side, lo, hi) => (side >= hi - lo ? (lo + hi) / 2 - side / 2 : Math.min(hi - side, Math.max(lo, c - side / 2)))

const HEADER = `// Body illustration paths from react-native-body-highlighter 3.2.0 (https://github.com/HichamELBSI/react-native-body-highlighter).
// Copyright (c) 2022 ELABBASSI Hicham. MIT, see THIRD_PARTY_NOTICES.md.
// Generated by scripts/make-bodyart.mjs from the package's asset files; the path strings are unmodified. Do not edit by hand.
`

mkdirSync(OUT, { recursive: true })
for (const [figure, art] of Object.entries(figures)) {
  const data = { front: null, back: null, tiles: {} }
  for (const view of ['front', 'back']) {
    const { silhouette, muscles, detail, figureBox: fb } = art.views[view]
    // Same 1:2 box for every view: equal box sizes draw every figure at the same height, feet and heads level.
    // One vertical span for both views of a figure, so heads and feet sit level and the scale matches exactly.
    const both = union([art.views.front.figureBox, art.views.back.figureBox])
    const height = both.height * (1 + 2 * MARGIN)
    const width = height / 2
    const viewBox = { x: fb.x + fb.width / 2 - width / 2, y: both.y - both.height * MARGIN, width, height }
    data[view] = { viewBox: boxStr(viewBox), silhouette, muscles, detail }
  }
  for (const [muscle, view] of Object.entries(TILE_VIEW)) {
    const { figureBox: fb, muscleBoxes, hairBox } = art.views[view]
    if (!muscleBoxes[muscle]) throw new Error(`${figure}: ${muscle} has no paths in the ${view} view`)
    const mb = union(muscleBoxes[muscle])
    const width = Math.max(mb.width * CROP_SCALE_X, mb.height * CROP_SCALE_Y * TILE_ASPECT, fb.width * CROP_FLOOR)
    const height = width / TILE_ASPECT
    const x = place(mb.x + mb.width / 2, width, fb.x, fb.x + fb.width)
    let y = place(mb.y + mb.height / 2, height, fb.y, fb.y + fb.height)
    // A thin strip of hair along the top edge reads as a stray line: start the window just below it when the muscle still fits.
    const hairEnd = hairBox ? hairBox.y + hairBox.height + 2 : -Infinity
    if (hairEnd > y && hairEnd - y < height * 0.15 && hairEnd <= mb.y && mb.y + mb.height <= hairEnd + height) y = hairEnd
    data.tiles[muscle] = { view, box: boxStr({ x, y, width, height }) }
  }
  art.data = data
  const file = join(OUT, `${figure}.ts`)
  writeFileSync(file, `${HEADER}import type { FigureArt } from './index'\n\nconst art: FigureArt = ${JSON.stringify(data, null, 2)}\n\nexport default art\n`)
  console.log('wrote', file, `(front ${art.sourceCounts.front} + back ${art.sourceCounts.back} paths, plus 2 outlines)`)
}

// Standalone SVGs for Figma: plain hex from src/index.css.
if (FIGMA_DIR) {
  const css = readFileSync(join(import.meta.dirname, '..', 'src', 'index.css'), 'utf8')
  const token = (theme, name) => {
    const block = css.match(theme === 'dark' ? /\[data-theme="dark"\] \{([^}]*)\}/ : /\[data-theme="light"\] \{([^}]*)\}/)[1]
    return block.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i'))[1]
  }
  mkdirSync(FIGMA_DIR, { recursive: true })
  const svg = (viewBox, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">\n${body}\n</svg>\n`
  const paths = (list, attrs) => list.map((d) => `<path d="${d}" ${attrs}/>`).join('\n')
  const drawView = (v, theme, lit) => {
    const ink = token(theme, 'text-ink')
    const rest = `fill="${ink}" fill-opacity="0.15"`
    return [
      `<path d="${v.silhouette}" fill="${token(theme, 'body-base')}"/>`,
      ...Object.entries(v.muscles).map(([m, list]) => paths(list, m === lit ? `fill="${ink}"` : rest)),
      paths(v.detail, rest),
    ].join('\n')
  }
  let n = 0
  for (const [figure, { data }] of Object.entries(figures)) {
    for (const theme of ['dark', 'light']) {
      for (const view of ['front', 'back']) {
        writeFileSync(join(FIGMA_DIR, `${figure}-${view}-${theme}.svg`), svg(data[view].viewBox, drawView(data[view], theme)))
        n++
      }
      for (const [muscle, { view, box }] of Object.entries(data.tiles)) {
        writeFileSync(join(FIGMA_DIR, `${figure}-tile-${muscle}-${theme}.svg`), svg(box, drawView(data[view], theme, muscle)))
        n++
      }
    }
  }
  console.log(`wrote ${n} SVG files to ${FIGMA_DIR}`)
}
