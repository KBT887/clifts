import { randomBytes } from 'node:crypto'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkBundle } from './check-bundle.mjs'

const temps = []
function makeFixture({
  entryBytes = 1000,
  cssBytes = 200,
  lazyBytes = 500,
  modules = ['src/main.tsx', 'src/App.tsx'],
  allowlist = ['src/main.tsx', 'src/App.tsx'],
  precache = [
    { url: 'assets/index-entry.js', size: 1000, revision: null },
    { url: 'assets/lazy-chunk.js', size: 500, revision: null },
  ],
  writeMeta = true,
} = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'clifts-bundle-'))
  temps.push(dir)
  mkdirSync(join(dir, 'dist', 'assets'), { recursive: true })
  mkdirSync(join(dir, 'node_modules', '.tmp'), { recursive: true })
  mkdirSync(join(dir, 'scripts'), { recursive: true })

  // Incompressible bytes so gzip size reliably exceeds small test budgets.
  const noise = (n) => randomBytes(n).toString('base64').slice(0, n)
  writeFileSync(join(dir, 'dist', 'assets', 'index-entry.js'), noise(entryBytes))
  writeFileSync(join(dir, 'dist', 'assets', 'index-entry.css'), noise(cssBytes))
  writeFileSync(join(dir, 'dist', 'assets', 'lazy-chunk.js'), noise(lazyBytes))
  writeFileSync(join(dir, 'dist', 'index.html'), '<link rel="stylesheet" href="/assets/index-entry.css">')
  if (allowlist !== null) {
    writeFileSync(join(dir, 'scripts', 'entry-allowlist.json'), JSON.stringify(allowlist))
  }
  if (writeMeta) {
    writeFileSync(
      join(dir, 'node_modules', '.tmp', 'entry-graph.json'),
      JSON.stringify({ entry: 'assets/index-entry.js', chunks: ['assets/index-entry.js'], modules }),
    )
    writeFileSync(join(dir, 'node_modules', '.tmp', 'precache.json'), JSON.stringify(precache))
  }
  return dir
}

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop(), { recursive: true, force: true })
})

describe('check-bundle v2 guard', () => {
  it('passes a clean build within budgets and allowlist', () => {
    const dir = makeFixture()
    const res = checkBundle({ cwd: dir })
    expect(res.ok).toBe(true)
    expect(res.failures).toEqual([])
  })

  it('fails when metadata files are missing', () => {
    const dir = makeFixture({ writeMeta: false })
    const res = checkBundle({ cwd: dir })
    expect(res.ok).toBe(false)
    expect(res.failures[0]).toContain('missing')
  })

  it('fails when entry JS exceeds its gzip budget', () => {
    const dir = makeFixture({ entryBytes: 5000 })
    const res = checkBundle({
      cwd: dir,
      budgets: { entryJsGzipKb: 0.5, entryCssGzipKb: 16, lazyChunkGzipKb: 32, precacheKb: 1650, precacheEntries: 78 },
    })
    expect(res.ok).toBe(false)
    expect(res.failures.some((f) => f.includes('entry JS'))).toBe(true)
  })

  it('fails when a forbidden module leaks into the entry graph', () => {
    const dir = makeFixture({ modules: ['src/main.tsx', 'src/data/lifts.ts'], allowlist: ['src/main.tsx', 'src/data/lifts.ts'] })
    const res = checkBundle({ cwd: dir })
    expect(res.ok).toBe(false)
    expect(res.failures.some((f) => f.includes('forbidden modules in entry') && f.includes('src/data/lifts.ts'))).toBe(true)
  })

  it('fails when an unreviewed new module enters the entry graph', () => {
    const dir = makeFixture({ modules: ['src/main.tsx', 'src/App.tsx', 'src/lib/newThing.ts'] })
    const res = checkBundle({ cwd: dir })
    expect(res.ok).toBe(false)
    expect(res.failures.some((f) => f.includes('new entry modules need review') && f.includes('src/lib/newThing.ts'))).toBe(true)
  })

  it('fails when a runtime-only asset lands in Workbox precache', () => {
    const dir = makeFixture({
      precache: [
        { url: 'assets/index-entry.js', size: 1000, revision: null },
        { url: 'coach/m-kit1.webp', size: 20000, revision: 'abc' },
      ],
    })
    const res = checkBundle({ cwd: dir })
    expect(res.ok).toBe(false)
    expect(res.failures.some((f) => f.includes('runtime-only assets in precache') && f.includes('coach/m-kit1.webp'))).toBe(true)
  })
})
