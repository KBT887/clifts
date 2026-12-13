import { describe, expect, it } from 'vitest'
import { walkEntryGraph } from './entry-graph.mjs'
import { FORBIDDEN_ENTRY_MODULES, FORBIDDEN_ENTRY_PREFIXES } from './entry-rules.mjs'

describe('entry static import graph', () => {
  it('keeps write engines, full catalogs, legal prose and the db barrel out of the cold entry', () => {
    const hits = walkEntryGraph().filter(
      (node) => FORBIDDEN_ENTRY_MODULES.includes(node.file) || FORBIDDEN_ENTRY_PREFIXES.some((p) => node.file.startsWith(p)),
    )
    expect(hits).toEqual([])
  })

  it('uses sampleExercises for the first-visit sample instead of the full lift catalog', () => {
    const files = new Set(walkEntryGraph().map((node) => node.file))
    expect(files.has('src/data/sampleExercises.ts')).toBe(true)
    expect(files.has('src/data/lifts.ts')).toBe(false)
  })
})
