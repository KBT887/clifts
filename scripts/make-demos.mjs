import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const DEFAULT_SOURCE_DIR = 'D:\\Claude\\clifts-demos\\seedance\\out_skin'
export const DENY_LIFTS = new Set()
export const RETRY_CLIP_BYTES = 145 * 1024
export const MAX_CLIP_BYTES = 150 * 1024

const FILE_RE = /^([a-z0-9_]+)\.(theo|tess)\.seedance\.mp4$/
const STAMP_FILE = '.stamp.json'

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

/** Parses `<liftId>.<coach>.seedance.mp4`; returns null for helper files such as `_lineup.mp4`. */
export function parseDemoFilename(name) {
  const m = FILE_RE.exec(name)
  if (!m) return null
  return { liftId: m[1], coach: m[2] }
}

/** Verifies `<liftId>.<coach>.check.json` exists in sourceDir or sibling `../out/` and has `pass === true`. */
export function hasPassingCheck(sourceDir, liftId, coach) {
  const name = `${liftId}.${coach}.check.json`
  const direct = join(sourceDir, name)
  if (existsSync(direct)) return readJson(direct)?.pass === true
  const sibling = resolve(sourceDir, '..', 'out', name)
  if (existsSync(sibling)) return readJson(sibling)?.pass === true
  return false
}

/** Pure planner over a source directory: valid filename, not denied, and passing check.json. */
export function planSeedanceDemos(sourceDir, { denyLifts = DENY_LIFTS } = {}) {
  if (!sourceDir || !existsSync(sourceDir)) return []
  const byLift = new Map()
  for (const fileName of readdirSync(sourceDir).sort()) {
    const parsed = parseDemoFilename(fileName)
    if (!parsed) continue
    if (denyLifts.has(parsed.liftId)) continue
    if (!hasPassingCheck(sourceDir, parsed.liftId, parsed.coach)) continue
    if (!byLift.has(parsed.liftId)) {
      byLift.set(parsed.liftId, {
        liftId: parsed.liftId,
        coach: parsed.coach,
        fileName,
        inputPath: join(sourceDir, fileName),
      })
    }
  }
  return [...byLift.values()].sort((a, b) => (a.liftId < b.liftId ? -1 : 1))
}

export function hasFfmpeg(ffmpegBin = 'ffmpeg') {
  const res = spawnSync(ffmpegBin, ['-version'], { stdio: 'ignore' })
  return res.status === 0
}

function runFfmpeg(ffmpegBin, args) {
  const res = spawnSync(ffmpegBin, args, { encoding: 'utf8' })
  if (res.status !== 0) {
    throw new Error(`ffmpeg failed (${res.status}): ${res.stderr?.trim() || 'unknown error'}`)
  }
}

/** Encodes a single clip to 960x540 H.264 MP4 (native fps, < 150 KB) + frame-0 WebP poster with 8-char sha256 hash. */
export function encodeClipToDir(inputPath, outDir, liftId, { ffmpegBin = 'ffmpeg' } = {}) {
  const tmpMp4 = join(outDir, `.tmp-${liftId}.mp4`)
  const tmpWebp = join(outDir, `.tmp-${liftId}.webp`)
  try {
    const encodeMp4 = (crf) =>
      runFfmpeg(ffmpegBin, [
        '-y',
        '-v',
        'error',
        '-i',
        inputPath,
        '-vf',
        'scale=960:540',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-crf',
        String(crf),
        '-preset',
        'slow',
        '-movflags',
        '+faststart',
        '-an',
        tmpMp4,
      ])

    encodeMp4(26)
    let mp4Bytes = statSync(tmpMp4).size
    if (mp4Bytes > RETRY_CLIP_BYTES) {
      encodeMp4(27)
      mp4Bytes = statSync(tmpMp4).size
    }
    if (mp4Bytes >= MAX_CLIP_BYTES) {
      encodeMp4(28)
      mp4Bytes = statSync(tmpMp4).size
    }
    if (mp4Bytes >= MAX_CLIP_BYTES) {
      throw new Error(`Encoded clip ${liftId} is ${mp4Bytes} bytes (cap ${MAX_CLIP_BYTES})`)
    }

    runFfmpeg(ffmpegBin, ['-y', '-v', 'error', '-i', tmpMp4, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '82', tmpWebp])

    const hash = createHash('sha256').update(readFileSync(tmpMp4)).digest('hex').slice(0, 8)
    const finalMp4 = join(outDir, `${liftId}.${hash}.mp4`)
    const finalWebp = join(outDir, `${liftId}.${hash}.webp`)
    renameSync(tmpMp4, finalMp4)
    renameSync(tmpWebp, finalWebp)
    return { hash, mp4Bytes }
  } finally {
    rmSync(tmpMp4, { force: true })
    rmSync(tmpWebp, { force: true })
  }
}

/**
 * Encodes approved Seedance form clips into git-ignored `public/demos/<liftId>.<hash>.{mp4,webp}`
 * and returns the build-time manifest `{ [liftId]: { coach, hash } }`.
 * Missing source folder or missing ffmpeg returns `{}` cleanly so builds still succeed.
 */
/** Rebuilds the build-time manifest from `.stamp.json` for clips already present in outDir. */
function manifestFromStamp(outDir) {
  const stamp = readJson(join(outDir, STAMP_FILE)) ?? {}
  const manifest = {}
  for (const entry of Object.values(stamp)) {
    if (!entry?.liftId || typeof entry.hash !== 'string') continue
    if (!existsSync(join(outDir, `${entry.liftId}.${entry.hash}.mp4`))) continue
    if (!existsSync(join(outDir, `${entry.liftId}.${entry.hash}.webp`))) continue
    manifest[entry.liftId] = { coach: entry.coach, hash: entry.hash }
  }
  return manifest
}

export function syncDemos(root, options = {}) {
  const sourceDir = options.sourceDir ?? process.env.CLIFTS_DEMOS_DIR ?? DEFAULT_SOURCE_DIR
  const ffmpegBin = options.ffmpegBin ?? 'ffmpeg'
  const encode = options.encode ?? encodeClipToDir
  const outDir = join(root, 'public', 'demos')
  const stampPath = join(outDir, STAMP_FILE)

  // No source folder on this machine (e.g. any machine other than the Windows box that holds the Seedance
  // clips): keep whatever is already in public/demos and rebuild the manifest from its stamp. Never wipe.
  if (!sourceDir || !existsSync(sourceDir)) return manifestFromStamp(outDir)

  const plan = planSeedanceDemos(sourceDir)
  if (plan.length === 0) {
    if (existsSync(outDir)) {
      for (const name of readdirSync(outDir)) rmSync(join(outDir, name), { recursive: true, force: true })
    }
    return {}
  }

  const prevStamp = readJson(stampPath) ?? {}
  const items = plan.map((item) => {
    const st = statSync(item.inputPath)
    const cached = prevStamp[item.fileName]
    const cacheValid =
      cached &&
      cached.liftId === item.liftId &&
      cached.coach === item.coach &&
      typeof cached.hash === 'string' &&
      cached.size === st.size &&
      cached.mtimeMs === st.mtimeMs &&
      existsSync(join(outDir, `${item.liftId}.${cached.hash}.mp4`)) &&
      existsSync(join(outDir, `${item.liftId}.${cached.hash}.webp`)) &&
      statSync(join(outDir, `${item.liftId}.${cached.hash}.mp4`)).size < MAX_CLIP_BYTES
    return { ...item, size: st.size, mtimeMs: st.mtimeMs, cachedHash: cacheValid ? cached.hash : null }
  })

  const needsEncode = items.some((i) => !i.cachedHash)
  if (needsEncode && !options.encode && !hasFfmpeg(ffmpegBin)) {
    // ffmpeg missing: skip encoding but keep existing encoded demos rather than deleting them.
    return manifestFromStamp(outDir)
  }

  mkdirSync(outDir, { recursive: true })
  const manifest = {}
  const nextStamp = {}
  const wanted = new Set([STAMP_FILE])

  for (const item of items) {
    const hash = item.cachedHash ?? encode(item.inputPath, outDir, item.liftId, { ffmpegBin }).hash
    manifest[item.liftId] = { coach: item.coach, hash }
    nextStamp[item.fileName] = {
      liftId: item.liftId,
      coach: item.coach,
      hash,
      size: item.size,
      mtimeMs: item.mtimeMs,
    }
    wanted.add(`${item.liftId}.${hash}.mp4`)
    wanted.add(`${item.liftId}.${hash}.webp`)
  }

  for (const name of readdirSync(outDir)) {
    if (!wanted.has(name)) rmSync(join(outDir, name), { recursive: true, force: true })
  }
  writeFileSync(stampPath, JSON.stringify(nextStamp, null, 2))
  return manifest
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const sourceFlag = process.argv.indexOf('--source')
  const sourceArg = sourceFlag !== -1 ? process.argv[sourceFlag + 1] : undefined
  const requested = sourceArg ?? process.env.CLIFTS_DEMOS_DIR ?? DEFAULT_SOURCE_DIR
  const manifest = syncDemos(process.cwd(), sourceArg ? { sourceDir: resolve(sourceArg) } : {})
  const ids = Object.keys(manifest)
  if (!requested || !existsSync(requested)) {
    console.log(`Lift demos: source dir not found (${requested || 'unset'}) — skipped, kept ${ids.length} existing clip(s)`)
  } else {
    console.log(`Lift demos: ${ids.length} clips (${ids.length ? ids.join(', ') : 'none'})`)
  }
}
