import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DENY_LIFTS, hasPassingCheck, parseDemoFilename, planSeedanceDemos, syncDemos, syncFormGuides } from './make-demos.mjs'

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

  it('never deletes fg_* form guide files or .form-guides-stamp.json during syncDemos pruning', () => {
    write(join(root, 'public', 'demos', 'fg_barbell_bench_press_stage.11223344.mp4'), 'fg')
    write(join(root, 'public', 'demos', 'fg_barbell_bench_press_stage.11223344.webp'), 'fgp')
    write(join(root, 'public', 'demos', '.form-guides-stamp.json'), '{}')
    write(join(root, 'public', 'demos', 'stale.deadbeef.mp4'), 'old')
    expect(syncDemos(root, { sourceDir: srcDir })).toEqual({})
    expect(served()).toEqual([
      '.form-guides-stamp.json',
      'fg_barbell_bench_press_stage.11223344.mp4',
      'fg_barbell_bench_press_stage.11223344.webp',
    ])
  })
})

describe('syncFormGuides', () => {
  const DEMO_FILE_RE = /^fg_[a-z0-9_-]+\.[a-f0-9]+\.(mp4|webp)$/i

  it('encodes flat hashed fg_* files, reuses stamp cache on repeat runs, and survives missing source dir', () => {
    const fgSrc = join(root, 'renders', 'round3')
    const specs = [
      {
        liftId: 'barbell_bench_press',
        assets: [
          { slot: 'stage', kind: 'video', fileName: '20-rep-loop.mp4' },
          { slot: 'chest', kind: 'image', fileName: '03-top.png' },
        ],
      },
    ]
    write(join(fgSrc, '20-rep-loop.mp4'), 'rep-video')
    write(join(fgSrc, '03-top.png'), 'chest-img')
    write(join(root, 'public', 'demos', 'fg_barbell_bench_press_old.00000000.webp'), 'stale')

    const encodeAsset = vi.fn((_inputPath, outDir, liftId, asset) => {
      const hash = asset.kind === 'video' ? 'a1b2c3d4' : 'e5f60718'
      const base = `fg_${liftId}_${asset.slot}.${hash}`
      if (asset.kind === 'video') write(join(outDir, `${base}.mp4`), 'v')
      write(join(outDir, `${base}.webp`), 'w')
      return { hash, bytes: 1 }
    })

    const first = syncFormGuides(root, { sourceDir: fgSrc, specs, encodeAsset })
    expect(first).toEqual({ barbell_bench_press: { stage: 'a1b2c3d4', chest: 'e5f60718' } })
    expect(encodeAsset).toHaveBeenCalledTimes(2)
    for (const f of served().filter((n) => n !== '.form-guides-stamp.json')) {
      expect(DEMO_FILE_RE.test(f)).toBe(true)
    }
    expect(served()).not.toContain('fg_barbell_bench_press_old.00000000.webp')

    // Second run uses stamp cache
    const second = syncFormGuides(root, { sourceDir: fgSrc, specs, encodeAsset })
    expect(second).toEqual(first)
    expect(encodeAsset).toHaveBeenCalledTimes(2)

    // Changing vf invalidates only the changed slot and re-encodes with the new filter
    const croppedSpecs = [
      {
        liftId: 'barbell_bench_press',
        assets: [
          { slot: 'stage', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=1080:810:0:262' },
          { slot: 'chest', kind: 'image', fileName: '03-top.png' },
        ],
      },
    ]
    syncFormGuides(root, { sourceDir: fgSrc, specs: croppedSpecs, encodeAsset })
    expect(encodeAsset).toHaveBeenCalledTimes(3)
    expect(encodeAsset.mock.calls[2][3].vf).toBe('crop=1080:810:0:262')

    // Missing source dir rebuilds from stamp without wiping
    const fallback = syncFormGuides(root, { sourceDir: join(root, 'missing-dir'), specs: croppedSpecs, encodeAsset })
    expect(fallback).toEqual(first)
  })

  it('supports per-spec sourceDir and preserves cached entries when another spec folder is absent', () => {
    const dirA = join(root, 'lift-a')
    const dirB = join(root, 'lift-b')
    write(join(dirA, '03-top.png'), 'a')
    write(join(dirB, '03-triceps.png'), 'b')

    const encodeAsset = vi.fn((_inputPath, outDir, liftId, asset) => {
      const hash = liftId === 'lift_a' ? 'aaaaaaaa' : 'bbbbbbbb'
      write(join(outDir, `fg_${liftId}_${asset.slot}.${hash}.webp`), 'w')
      return { hash, bytes: 1 }
    })

    const specs = [
      { liftId: 'lift_a', sourceDir: dirA, assets: [{ slot: 'chest', kind: 'image', fileName: '03-top.png', vf: 'scale=64:64' }] },
      { liftId: 'lift_b', sourceDir: dirB, assets: [{ slot: 'triceps', kind: 'image', fileName: '03-triceps.png', vf: 'scale=64:64' }] },
    ]
    const initial = syncFormGuides(root, { specs, encodeAsset })
    expect(initial).toEqual({ lift_a: { chest: 'aaaaaaaa' }, lift_b: { triceps: 'bbbbbbbb' } })

    // Remove lift_b's source folder and rebuild: lift_b stays cached and intact.
    rmSync(dirB, { recursive: true, force: true })
    const partial = syncFormGuides(root, { specs, encodeAsset })
    expect(partial).toEqual(initial)
    expect(served()).toContain('fg_lift_b_triceps.bbbbbbbb.webp')
  })
})
