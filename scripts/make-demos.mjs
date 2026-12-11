import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

// Pure: which of our lifts have a hand-checked MoveKit pair with both a clip and a poster in the catalog.
export function planDemos(catalog, pairs) {
  const exercises = Array.isArray(catalog?.exercises) ? catalog.exercises : []
  const bySlug = new Map(exercises.map((e) => [e?.slug, e]))
  const plan = []
  for (const [liftId, slug] of Object.entries(pairs ?? {})) {
    const files = bySlug.get(slug)?.files
    const video = files?.video?.path
    const poster = files?.poster?.path
    if (typeof video === 'string' && typeof poster === 'string') plan.push({ liftId, video, poster })
  }
  return plan.sort((a, b) => (a.liftId < b.liftId ? -1 : 1))
}

// Makes public/demos/ hold exactly <liftId>.mp4 and <liftId>.webp for the lifts that can be served.
export function syncDemos(root) {
  const movekit = resolve(root, 'movekit')
  const plan = planDemos(readJson(join(movekit, 'catalog.json')), readJson(join(root, 'scripts', 'demo-pairs.json')))
  const safe = (rel) => {
    const abs = resolve(movekit, rel)
    return abs.startsWith(movekit + sep) && existsSync(abs) ? abs : null
  }
  const wanted = new Map()
  const ids = []
  for (const { liftId, video, poster } of plan) {
    const v = safe(video)
    const p = safe(poster)
    if (!v || !p) continue
    wanted.set(`${liftId}.mp4`, v)
    wanted.set(`${liftId}.webp`, p)
    ids.push(liftId)
  }
  const out = join(root, 'public', 'demos')
  if (existsSync(out)) {
    for (const name of readdirSync(out)) if (!wanted.has(name)) rmSync(join(out, name), { recursive: true, force: true })
  }
  if (wanted.size) mkdirSync(out, { recursive: true })
  for (const [name, src] of wanted) {
    const dest = join(out, name)
    if (!existsSync(dest) || statSync(dest).size !== statSync(src).size) copyFileSync(src, dest)
  }
  return ids
}

// Dev-only: remote MoveKit preview URLs for exact matches, read from a local coverage file.
export function loadPreviews(coveragePath) {
  const rows = coveragePath ? readJson(coveragePath) : null
  const previews = {}
  if (!Array.isArray(rows)) return previews
  for (const { liftId, movekitSlug, match } of rows) {
    if (match !== 'exact' || typeof liftId !== 'string' || !/^[a-z0-9-]+$/.test(movekitSlug ?? '')) continue
    const base = `https://previews.movekit.com/exercises/${movekitSlug}`
    previews[liftId] = { video: `${base}/video.mp4`, poster: `${base}/poster.webp` }
  }
  return previews
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const ids = syncDemos(process.cwd())
  console.log(`Lift demos: ${ids.length} (${ids.length ? ids.join(', ') : 'no movekit/ folder'})`)
}
