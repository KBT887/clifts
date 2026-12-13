import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { BUDGETS, ENTRY_ALLOWLIST, FORBIDDEN_ENTRY_MODULES, FORBIDDEN_ENTRY_PREFIXES, FORBIDDEN_PRECACHE } from './entry-rules.mjs'

export function checkBundle({
  cwd = process.cwd(),
  updateAllowlist = false,
  budgets = BUDGETS,
  forbiddenModules = FORBIDDEN_ENTRY_MODULES,
  forbiddenPrefixes = FORBIDDEN_ENTRY_PREFIXES,
  forbiddenPrecache = FORBIDDEN_PRECACHE,
  allowlistPath = ENTRY_ALLOWLIST,
} = {}) {
  const dist = join(cwd, 'dist')
  const tmp = join(cwd, 'node_modules', '.tmp')
  const graphPath = join(tmp, 'entry-graph.json')
  const precachePath = join(tmp, 'precache.json')

  if (!existsSync(graphPath)) {
    return { ok: false, failures: [`${graphPath} missing (run vite build first).`], summary: null }
  }
  if (!existsSync(precachePath)) {
    return { ok: false, failures: [`${precachePath} missing (run vite build first).`], summary: null }
  }

  const graph = JSON.parse(readFileSync(graphPath, 'utf8'))
  const precache = JSON.parse(readFileSync(precachePath, 'utf8'))
  const gz = (relPath) => gzipSync(readFileSync(join(dist, relPath))).length / 1000
  const failures = []

  const entryKb = graph.chunks.reduce((sum, file) => sum + gz(file), 0)
  if (entryKb > budgets.entryJsGzipKb) {
    failures.push(`entry JS ${entryKb.toFixed(2)} kB gzip > ${budgets.entryJsGzipKb} kB (${graph.chunks.join(', ')})`)
  }

  const html = readFileSync(join(dist, 'index.html'), 'utf8')
  const cssKb = [...html.matchAll(/href="\/(assets\/[^"]+\.css)"/g)].reduce((sum, match) => sum + gz(match[1]), 0)
  if (cssKb > budgets.entryCssGzipKb) {
    failures.push(`CSS ${cssKb.toFixed(2)} kB gzip > ${budgets.entryCssGzipKb} kB`)
  }

  const forbiddenHits = graph.modules.filter(
    (m) => forbiddenModules.includes(m) || forbiddenPrefixes.some((p) => m.startsWith(p)),
  )
  if (forbiddenHits.length > 0) {
    failures.push(`forbidden modules in entry: ${forbiddenHits.join(', ')} (find importer with: npm test -- entry-graph)`)
  }

  const fullAllowlistPath = join(cwd, allowlistPath)
  if (updateAllowlist) {
    writeFileSync(fullAllowlistPath, JSON.stringify(graph.modules, null, 2) + '\n')
  } else {
    if (!existsSync(fullAllowlistPath)) {
      failures.push(`entry allowlist ${allowlistPath} missing (generate with: node scripts/check-bundle.mjs --update-allowlist)`)
    } else {
      const allow = new Set(JSON.parse(readFileSync(fullAllowlistPath, 'utf8')))
      const added = graph.modules.filter((m) => !allow.has(m))
      if (added.length > 0) {
        failures.push(`new entry modules need review (+0 kB rule): ${added.join(', ')}; accept with --update-allowlist in the same PR`)
      }
    }
  }

  const precacheKb = precache.reduce((sum, entry) => sum + entry.size, 0) / 1000
  if (precacheKb > budgets.precacheKb) {
    failures.push(`precache ${precacheKb.toFixed(0)} kB > ${budgets.precacheKb} kB`)
  }
  if (precache.length > budgets.precacheEntries) {
    failures.push(`precache ${precache.length} entries > ${budgets.precacheEntries}`)
  }
  const badPrecache = precache.filter((e) => forbiddenPrecache.some((rx) => rx.test(e.url))).map((e) => e.url)
  if (badPrecache.length > 0) {
    failures.push(`runtime-only assets in precache: ${badPrecache.join(', ')}`)
  }

  const entrySet = new Set(graph.chunks)
  for (const entry of precache.filter((e) => e.url.endsWith('.js') && !entrySet.has(e.url))) {
    const full = join(dist, entry.url)
    if (!existsSync(full)) continue
    const kb = gz(entry.url)
    if (kb > budgets.lazyChunkGzipKb) {
      failures.push(`lazy chunk ${entry.url} ${kb.toFixed(2)} kB gzip > ${budgets.lazyChunkGzipKb} kB`)
    }
  }

  const summary = {
    entry: graph.entry,
    entryKb,
    cssKb,
    precacheKb,
    precacheEntries: precache.length,
    budgets,
  }
  return { ok: failures.length === 0, failures, summary }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = checkBundle({ updateAllowlist: process.argv.includes('--update-allowlist') })
  if (!result.ok) {
    console.error('Bundle check FAILED:\n- ' + result.failures.join('\n- '))
    process.exit(1)
  }
  const { entry, entryKb, cssKb, precacheKb, precacheEntries, budgets } = result.summary
  console.log(
    `Bundle check OK: ${entry} is ${entryKb.toFixed(2)}/${budgets.entryJsGzipKb} kB gzip (${(budgets.entryJsGzipKb - entryKb).toFixed(2)} kB under budget), CSS ${cssKb.toFixed(2)}/${budgets.entryCssGzipKb} kB, precache ${precacheKb.toFixed(0)}/${budgets.precacheKb} kB (${precacheEntries}/${budgets.precacheEntries} entries).`,
  )
}
