import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadPreviews, planDemos, syncDemos } from './make-demos.mjs'

let root
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'demos-'))
  mkdirSync(join(root, 'scripts'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const ex = (slug, v = `assets/${slug}.mp4`, p = `assets/${slug}.webp`) => ({ slug, files: { video: { path: v }, poster: { path: p } } })
const write = (rel, data = 'x') => {
  mkdirSync(join(root, rel, '..'), { recursive: true })
  writeFileSync(join(root, rel), data)
}
const setup = (exercises, pairs) => {
  write('movekit/catalog.json', JSON.stringify({ exercises }))
  write('scripts/demo-pairs.json', JSON.stringify(pairs))
}
const served = () => (existsSync(join(root, 'public/demos')) ? readdirSync(join(root, 'public/demos')).sort() : [])

describe('syncDemos', () => {
  it('copies only paired, present clips under our lift ids', () => {
    setup([ex('a'), ex('b'), ex('c')], { lift_a: 'a', lift_gone: 'zzz', lift_c: 'c' })
    for (const s of ['a', 'b', 'c']) {
      write(`movekit/assets/${s}.mp4`)
      write(`movekit/assets/${s}.webp`)
    }
    expect(syncDemos(root)).toEqual(['lift_a', 'lift_c'])
    expect(served()).toEqual(['lift_a.mp4', 'lift_a.webp', 'lift_c.mp4', 'lift_c.webp'])
  })

  it('returns [] and removes stale files without a movekit folder', () => {
    write('scripts/demo-pairs.json', '{}')
    write('public/demos/old.mp4')
    expect(syncDemos(root)).toEqual([])
    expect(served()).toEqual([])
  })

  it('skips a lift whose source file is missing', () => {
    setup([ex('a')], { lift_a: 'a' })
    write('movekit/assets/a.mp4')
    expect(syncDemos(root)).toEqual([])
    expect(served()).toEqual([])
  })

  it('skips a path that escapes movekit/', () => {
    setup([ex('a', '../x.mp4')], { lift_a: 'a' })
    write('x.mp4')
    write('movekit/assets/a.webp')
    expect(syncDemos(root)).toEqual([])
    expect(served()).toEqual([])
  })
})

describe('planDemos', () => {
  it('returns [] for a null or garbage catalog', () => {
    expect(planDemos(null, { a: 'b' })).toEqual([])
    expect(planDemos({ exercises: 'no' }, { a: 'b' })).toEqual([])
    expect(planDemos({ exercises: [null, 3] }, { a: 'b' })).toEqual([])
  })
})

describe('loadPreviews', () => {
  it('keeps exact rows with a valid slug only', () => {
    const file = join(root, 'cov.json')
    writeFileSync(
      file,
      JSON.stringify([
        { liftId: 'l1', movekitSlug: 'good-slug', match: 'exact' },
        { liftId: 'l2', movekitSlug: 'near-slug', match: 'close' },
        { liftId: 'l3', movekitSlug: '../bad', match: 'exact' },
      ]),
    )
    expect(loadPreviews(file)).toEqual({
      l1: {
        video: 'https://previews.movekit.com/exercises/good-slug/video.mp4',
        poster: 'https://previews.movekit.com/exercises/good-slug/poster.webp',
      },
    })
  })

  it('returns {} for a missing file or no path', () => {
    expect(loadPreviews(join(root, 'nope.json'))).toEqual({})
    expect(loadPreviews(undefined)).toEqual({})
  })
})
