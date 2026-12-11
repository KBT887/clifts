export interface PopTrack {
  /** Completed flag of every set id seen on the previous render. */
  seen: ReadonlyMap<string, boolean>
  /** Sets logged since they were last cleared: only these badges pop. */
  popped: ReadonlySet<string>
}

type SetLike = { id: string; completed: boolean }

export function startPopTrack(sets: readonly SetLike[]): PopTrack {
  return { seen: new Map(sets.map((s) => [s.id, s.completed])), popped: new Set() }
}

/** A set pops only when it was known and open on the last render and is complete now. A new exercise (no known ids) or an edit of an already-complete set never pops. */
export function nextPopTrack(prev: PopTrack, sets: readonly SetLike[]): PopTrack {
  const sameList = sets.some((s) => prev.seen.has(s.id))
  const popped = new Set<string>()
  if (sameList) {
    for (const s of sets) {
      if (s.completed && (prev.popped.has(s.id) || prev.seen.get(s.id) === false)) popped.add(s.id)
    }
  }
  return { seen: new Map(sets.map((s) => [s.id, s.completed])), popped }
}
