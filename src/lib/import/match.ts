import type { Exercise } from '../../db/schema'

/** Case, accent, punctuation and word-order blind: "Bench Press (Barbell)" and "Barbell bench press" agree. */
export function nameKey(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .sort()
    .join(' ')
}

/** Lookup from an export's exercise name to a lift id, over every lift's name and aliases. */
export function makeMatcher(lifts: readonly Pick<Exercise, 'id' | 'name' | 'aliases'>[]): (name: string) => string | undefined {
  const byKey = new Map<string, string>()
  for (const l of lifts) for (const n of [l.name, ...l.aliases]) if (!byKey.has(nameKey(n))) byKey.set(nameKey(n), l.id)
  return (name) => byKey.get(nameKey(name))
}

/** Lifts whose name contains every typed word, best first. */
export function searchLifts<T extends Pick<Exercise, 'name' | 'aliases'>>(lifts: readonly T[], query: string, limit = 5): T[] {
  const words = nameKey(query).split(' ').filter(Boolean)
  if (words.length === 0) return []
  const hits = lifts.filter((l) => {
    const hay = [l.name, ...l.aliases].map(nameKey).join(' ')
    return words.every((w) => hay.includes(w))
  })
  return hits.sort((a, b) => a.name.length - b.name.length).slice(0, limit)
}
