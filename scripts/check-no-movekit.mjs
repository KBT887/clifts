import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const FORBIDDEN = /movekit|previews\.movekit\.com/i

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))

/** Relative paths of files in `dir` whose bytes contain any MoveKit reference. */
export function findMovekitHits(dir) {
  return walk(dir)
    .filter((f) => FORBIDDEN.test(readFileSync(f).toString('latin1')))
    .map((f) => relative(dir, f))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = join(process.cwd(), 'dist')
  if (!existsSync(dist)) {
    console.error('MoveKit check failed: no dist/ folder. Run vite build first.')
    process.exit(1)
  }
  const hits = findMovekitHits(dist)
  if (hits.length) {
    console.error(`MoveKit check FAILED: forbidden reference found in:\n${hits.join('\n')}`)
    process.exit(1)
  }
  console.log(`MoveKit check OK: zero movekit references in dist (${walk(dist).length} files).`)
}
