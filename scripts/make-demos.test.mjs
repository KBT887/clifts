import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DENY_LIFTS, hasPassingCheck, parseDemoFilename, planSeedanceDemos, syncDemos } from './make-demos.mjs'

let root
let srcDir
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'demos-'))
  srcDir = join(root, 'seedance', 'out_skin')
  mkdirSync(srcDir, { recursive: true })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const write = (absPath, data = 'x') => {
  mkdirSync(join(absPath, '..'), { recursive: true })
  writeFileSync(absPath, data)
}
const served = () => (existsSync(join(root, 'public', 'demos')) ? readdirSync(join(root, 'public', 'demos')).sort() : [])

describe('parseDemoFilename', () => {
  it('parses valid <liftId>.<coach>.seedance.mp4 filenames', () => {
    expect(parseDemoFilename('barbell_bench_press.theo.seedance.mp4')).toEqual({
      liftId: 'barbell_bench_press',
      coach: 'theo',
    })
    expect(parseDemoFilename('barbell_back_squat.tess.seedance.mp4')).toEqual({
      liftId: 'barbell_back_squat',
      coach: 'tess',
    })
  })

  it('ignores helper files and unknown coaches', () => {
    expect(parseDemoFilename('_lineup.mp4')).toBeNull()
    expect(parseDemoFilename('barbell_bench_press.alex.seedance.mp4')).toBeNull()
    expect(parseDemoFilename('barbell_bench_press.theo.skin.json')).toBeNull()
  })
})

describe('planSeedanceDemos & hasPassingCheck', () => {
  it('requires pass === true from sourceDir or sibling ../out/, includes cable_seated_row, and enforces denyLifts', () => {
    expect(DENY_LIFTS.size).toBe(0)

    // Passing check in sourceDir directly
    write(join(srcDir, 'barbell_bench_press.theo.seedance.mp4'), 'bench')
    write(join(srcDir, 'barbell_bench_press.theo.check.json'), JSON.stringify({ pass: true }))

    // Passing check in sibling ../out/
    write(join(srcDir, 'barbell_back_squat.tess.seedance.mp4'), 'squat')
    write(join(root, 'seedance', 'out', 'barbell_back_squat.tess.check.json'), JSON.stringify({ pass: true }))

    // Rebuilt cable_seated_row now approved and included by default
    write(join(srcDir, 'cable_seated_row.tess.seedance.mp4'), 'row')
    write(join(srcDir, 'cable_seated_row.tess.check.json'), JSON.stringify({ pass: true }))

    // Failing check
    write(join(srcDir, 'leg_press.theo.seedance.mp4'), 'leg')
    write(join(srcDir, 'leg_press.theo.check.json'), JSON.stringify({ pass: false }))

    // Missing check
    write(join(srcDir, 'dumbbell_curl.theo.seedance.mp4'), 'curl')

    // Helper video ignored
    write(join(srcDir, '_lineup.mp4'), 'lineup')

    expect(hasPassingCheck(srcDir, 'barbell_bench_press', 'theo')).toBe(true)
    expect(hasPassingCheck(srcDir, 'barbell_back_squat', 'tess')).toBe(true)
    expect(hasPassingCheck(srcDir, 'cable_seated_row', 'tess')).toBe(true)
    expect(hasPassingCheck(srcDir, 'leg_press', 'theo')).toBe(false)

    const plan = planSeedanceDemos(srcDir)
    expect(plan.map((p) => ({ liftId: p.liftId, coach: p.coach }))).toEqual([
      { liftId: 'barbell_back_squat', coach: 'tess' },
      { liftId: 'barbell_bench_press', coach: 'theo' },
      { liftId: 'cable_seated_row', coach: 'tess' },
    ])

    const filtered = planSeedanceDemos(srcDir, { denyLifts: new Set(['cable_seated_row']) })
    expect(filtered.map((p) => p.liftId)).toEqual(['barbell_back_squat', 'barbell_bench_press'])
  })

  it('returns [] when source directory does not exist', () => {
    expect(planSeedanceDemos(join(root, 'missing'))).toEqual([])
  })
})

describe('syncDemos', () => {
  it('encodes approved clips with hashed filenames, uses stamp cache on repeat runs, and prunes stale files', () => {
    write(join(srcDir, 'barbell_bench_press.theo.seedance.mp4'), 'bench-bytes')
    write(join(root, 'seedance', 'out', 'barbell_bench_press.theo.check.json'), JSON.stringify({ pass: true }))
    write(join(root, 'public', 'demos', 'stale_old.deadbeef.mp4'), 'old')

    const encode = vi.fn((_inputPath, outDir, liftId) => {
      const hash = 'a1b2c3d4'
      write(join(outDir, `${liftId}.${hash}.mp4`), 'encoded-mp4')
      write(join(outDir, `${liftId}.${hash}.webp`), 'encoded-webp')
      return { hash, mp4Bytes: 11 }
    })

    const first = syncDemos(root, { sourceDir: srcDir, encode })
    expect(first).toEqual({ barbell_bench_press: { coach: 'theo', hash: 'a1b2c3d4' } })
    expect(encode).toHaveBeenCalledTimes(1)
    expect(served()).toEqual(['.stamp.json', 'barbell_bench_press.a1b2c3d4.mp4', 'barbell_bench_press.a1b2c3d4.webp'])

    // Second run with unchanged source file skips re-encoding
    const second = syncDemos(root, { sourceDir: srcDir, encode })
    expect(second).toEqual(first)
    expect(encode).toHaveBeenCalledTimes(1)
  })

  it('keeps existing demos and rebuilds the manifest from the stamp when the source directory is missing', () => {
    write(join(root, 'public', 'demos', 'barbell_bench_press.a1b2c3d4.mp4'), 'old-mp4')
    write(join(root, 'public', 'demos', 'barbell_bench_press.a1b2c3d4.webp'), 'old-webp')
    write(
      join(root, 'public', 'demos', '.stamp.json'),
      JSON.stringify({
        'barbell_bench_press.theo.seedance.mp4': {
          liftId: 'barbell_bench_press',
          coach: 'theo',
          hash: 'a1b2c3d4',
          size: 7,
          mtimeMs: 1,
        },
      }),
    )
    expect(syncDemos(root, { sourceDir: join(root, 'nope') })).toEqual({
      barbell_bench_press: { coach: 'theo', hash: 'a1b2c3d4' },
    })
    expect(served()).toEqual(['.stamp.json', 'barbell_bench_press.a1b2c3d4.mp4', 'barbell_bench_press.a1b2c3d4.webp'])
  })

  it('prunes stale files when the source directory exists but has no approved clips', () => {
    write(join(root, 'public', 'demos', 'old.12345678.mp4'), 'old')
    expect(syncDemos(root, { sourceDir: srcDir })).toEqual({})
    expect(served()).toEqual([])
  })

  it('returns {} cleanly when ffmpeg is unavailable and keeps any demos already present', () => {
    write(join(srcDir, 'barbell_bench_press.theo.seedance.mp4'), 'bench-bytes')
    write(join(srcDir, 'barbell_bench_press.theo.check.json'), JSON.stringify({ pass: true }))
    expect(syncDemos(root, { sourceDir: srcDir, ffmpegBin: 'definitely-not-a-real-ffmpeg-binary-xyz' })).toEqual({})
    expect(served()).toEqual([])
  })
})
