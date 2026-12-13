import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { findMovekitHits } from './check-no-movekit.mjs'

let dir
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'no-movekit-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('findMovekitHits', () => {
  it('returns [] when dist has no movekit references', () => {
    mkdirSync(join(dir, 'assets'), { recursive: true })
    writeFileSync(join(dir, 'index.html'), '<html><body>ok</body></html>')
    writeFileSync(join(dir, 'assets', 'index.js'), 'const x = "/demos/barbell_bench_press.abc12345.mp4"')
    expect(findMovekitHits(dir)).toEqual([])
  })

  it('catches any case-insensitive movekit or preview host string', () => {
    mkdirSync(join(dir, 'assets'), { recursive: true })
    writeFileSync(join(dir, 'assets', 'a.js'), 'https://previews.movekit.com/exercises/bench/video.mp4')
    writeFileSync(join(dir, 'assets', 'b.txt'), 'Licensed from MoveKit')
    writeFileSync(join(dir, 'assets', 'clean.js'), 'console.log("clean")')
    expect(findMovekitHits(dir).sort()).toEqual([join('assets', 'a.js'), join('assets', 'b.txt')])
  })
})
