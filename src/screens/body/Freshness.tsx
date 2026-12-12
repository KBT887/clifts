import { useMemo } from 'react'
import { muscleName, type MuscleId } from '../../data/muscles'
import type { Exercise, LoggedSet } from '../../db/schema'
import { muscleFreshness, type Freshness as Group } from '../../lib/freshness'

const GROUPS: readonly [Group, string][] = [
  ['just', 'Just worked'],
  ['recovering', 'Recovering'],
  ['fresh', 'Fresh'],
]

/** Text-only estimate of which muscles were worked in the last 3 days, from the sets the person logged. */
export function Freshness({ sets, lifts, now }: { sets: readonly LoggedSet[]; lifts: readonly Exercise[]; now: Date }) {
  const { groups, quiet } = useMemo(() => {
    const all = muscleFreshness(sets, lifts, now)
    const g: Record<Group, MuscleId[]> = { just: [], recovering: [], fresh: [] }
    for (const m of all) g[m.status].push(m.muscle)
    return { groups: g, quiet: all.every((m) => m.hoursSince === null) }
  }, [sets, lifts, now])
  return (
    <section className="mt-6" aria-labelledby="freshness-title">
      <h2 id="freshness-title" className="t-title">
        Freshness
      </h2>
      <p className="mt-1 t-small text-muted">An estimate from the sets you logged in the last 3 days.</p>
      {quiet ? (
        <p className="mt-3 t-body">Everything is fresh. No sets logged in the last 3 days.</p>
      ) : (
        <dl className="mt-3 flex flex-col gap-3">
          {GROUPS.filter(([key]) => groups[key].length > 0).map(([key, label]) => (
            <div key={key}>
              <dt className="t-strong">{label}</dt>
              <dd className="t-body text-muted">{groups[key].map(muscleName).join(', ')}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}
