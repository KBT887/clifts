import { existsSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { parseAst } from 'vite'

const EXT = ['', '.ts', '.tsx', '/index.ts', '/index.tsx']

function resolveLocal(from, spec) {
  if (!spec.startsWith('.')) return null
  const clean = spec.split('?')[0]
  if (/\.(css|md|json|webp|png|svg)$/.test(clean)) return null
  for (const ext of EXT) {
    const candidate = resolve(dirname(from), clean + ext)
    if (/\.tsx?$/.test(candidate) && existsSync(candidate)) return candidate
  }
  throw new Error(`entry-graph: cannot resolve ${spec} from ${from}`)
}

/**
 * Walks the static import/export closure starting at `entry`.
 * Skips statement-level `import type` and `export type`; dynamic `import()` is never followed.
 * An `import { type A } from './x'` without statement-level `type` intentionally counts as a value edge
 * because `verbatimModuleSyntax: true` preserves it as a side-effect import `import './x'`.
 */
export function walkEntryGraph(entry = 'src/main.tsx', root = process.cwd()) {
  const seen = new Map()
  const stack = [[resolve(root, entry), null]]
  while (stack.length > 0) {
    const [file, by] = stack.pop()
    if (seen.has(file)) continue
    seen.set(file, by)
    const ast = parseAst(readFileSync(file, 'utf8'), { lang: file.endsWith('x') ? 'tsx' : 'ts' }, file)
    for (const node of ast.body) {
      const src = node.source?.value
      if (!src) continue
      if (node.type === 'ImportDeclaration' && node.importKind === 'type') continue
      if ((node.type === 'ExportNamedDeclaration' || node.type === 'ExportAllDeclaration') && node.exportKind === 'type') continue
      const target = resolveLocal(file, src)
      if (target) stack.push([target, file])
    }
  }
  const rel = (f) => (f ? relative(root, f).replace(/\\/g, '/') : null)
  return [...seen].map(([file, importedBy]) => ({ file: rel(file), importedBy: rel(importedBy) }))
}
