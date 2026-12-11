import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))

// Relative paths of files whose bytes contain the MoveKit preview host (any file type).
export function findPreviewHost(dir) {
  return walk(dir)
    .filter((f) => readFileSync(f).includes('previews.movekit.com'))
    .map((f) => relative(dir, f))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = join(process.cwd(), 'dist')
  if (!existsSync(dist)) {
    console.error('Preview check failed: no dist/ folder. Run vite build first.')
    process.exit(1)
  }
  const hits = findPreviewHost(dist)
  if (hits.length) {
    console.error(`Preview check FAILED: previews.movekit.com found in:\n${hits.join('\n')}`)
    process.exit(1)
  }
  console.log(`Preview check OK: no previews.movekit.com in dist (${walk(dist).length} files).`)
}
