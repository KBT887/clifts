// Studio Glass Crew Consistency Rankings Card for Progress tab (lazy online-* chunk).
// Mounted ONLY when the lifter is signed in with cloud sync enabled (zero social UI for offline/signed-out users).
// Ranks strictly on weekly streaks, workouts completed, and plan adherence — zero lift weights ever shared.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Segmented } from '../components/Segmented'
import { fetchConsistencyRankings } from './api'
import { FoundingBadge } from './FoundingBadge'
import { FriendsSheet } from './FriendsSheet'
import type { ConsistencyRankings, RankingEntry } from './types'

type MetricKey = 'streak' | 'adherence' | 'workouts'

const METRICS: readonly [MetricKey, string][] = [
  ['streak', 'Streak'],
  ['adherence', 'Adherence'],
  ['workouts', '28 days'],
]

function sortEntries(entries: readonly RankingEntry[], metric: MetricKey): RankingEntry[] {
  return [...entries].sort((a, b) => {
    if (metric === 'adherence') {
      return b.adherencePct - a.adherencePct || b.streakWeeks - a.streakWeeks || b.workouts28d - a.workouts28d || a.memberNumber - b.memberNumber
    }
    if (metric === 'workouts') {
      return b.workouts28d - a.workouts28d || b.adherencePct - a.adherencePct || b.streakWeeks - a.streakWeeks || a.memberNumber - b.memberNumber
    }
    return b.streakWeeks - a.streakWeeks || b.adherencePct - a.adherencePct || b.workouts28d - a.workouts28d || a.memberNumber - b.memberNumber
  })
}

function primaryValue(entry: RankingEntry, metric: MetricKey): string {
  if (metric === 'adherence') return `${entry.adherencePct}%`
  if (metric === 'workouts') return `${entry.workouts28d}`
  return `${entry.streakWeeks} ${entry.streakWeeks === 1 ? 'wk' : 'wks'}`
}

function barRatio(entry: RankingEntry, metric: MetricKey, maxWorkouts: number): number {
  if (metric === 'adherence') return Math.min(1, Math.max(0, entry.adherencePct / 100))
  if (metric === 'workouts') return Math.min(1, Math.max(0, entry.workouts28d / Math.max(1, maxWorkouts)))
  return Math.min(1, Math.max(0, entry.thisWeekWorkouts / Math.max(1, entry.weeklyTarget)))
}

export function ConsistencyRankingsCard() {
  const [data, setData] = useState<ConsistencyRankings | null>(null)
  const [metric, setMetric] = useState<MetricKey>('streak')
  const [loading, setLoading] = useState(true)
  const [offlineNote, setOfflineNote] = useState<string | null>(null)
  const [friendsOpen, setFriendsOpen] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetchConsistencyRankings()
      setData(res)
      setOfflineNote(null)
    } catch {
      setOfflineNote('Connect to refresh crew rankings. Your own streak stays offline above.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    const run =
      typeof navigator !== 'undefined' && navigator.onLine === false
        ? Promise.reject(new Error('offline'))
        : fetchConsistencyRankings()
    void run
      .then((res) => {
        if (active) {
          setData(res)
          setOfflineNote(null)
          setLoading(false)
        }
      })
      .catch(() => {
        if (active) {
          setOfflineNote('Connect to refresh crew rankings. Your own streak stays offline above.')
          setLoading(false)
        }
      })
    return () => {
      active = false
    }
  }, [])

  const sorted = useMemo(() => (data ? sortEntries(data.entries, metric) : []), [data, metric])
  const maxWorkouts = useMemo(() => Math.max(1, ...sorted.map((e) => e.workouts28d)), [sorted])

  return (
    <>
      <section className="mt-6" aria-labelledby="rankings-title" data-testid="consistency-rankings-card">
        <div className="satin-card rounded-2xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 id="rankings-title" className="t-title">Crew consistency</h2>
            <button
              type="button"
              onClick={() => setFriendsOpen(true)}
              className="press glass-pill inline-flex min-h-9 items-center rounded-full px-3 t-small font-semibold"
            >
              Friends
            </button>
          </div>

          <Segmented
            label="Ranking metric"
            hideLabel
            value={metric}
            options={METRICS}
            onChange={setMetric}
            track="bg-surface-2"
            className="mt-3"
          />

          {loading && !data ? (
            <p className="mt-4 t-small text-muted">Loading crew consistency…</p>
          ) : offlineNote && !data ? (
            <p className="mt-4 t-small text-muted">{offlineNote}</p>
          ) : sorted.length === 0 ? (
            <p className="mt-4 t-small text-muted">Enable cloud sync in Settings to see crew consistency.</p>
          ) : (
            <ol className="mt-3 flex flex-col divide-y divide-line">
              {sorted.map((entry, idx) => {
                const rank = idx + 1
                const ratio = barRatio(entry, metric, maxWorkouts)
                return (
                  <li key={entry.userId} data-testid={`ranking-row-${rank}`} className="py-3 first:pt-1 last:pb-1">
                    <div className="flex items-center gap-3">
                      <span
                        aria-label={`Rank ${rank}`}
                        className={`grid size-7 shrink-0 place-items-center rounded-full text-[12px] font-bold tabular-nums ${
                          rank === 1 ? 'bg-progress' : 'recessed-well text-muted'
                        }`}
                      >
                        {rank}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate t-strong">{entry.displayName}</span>
                          {entry.isSelf && (
                            <span className="rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-muted">
                              You
                            </span>
                          )}
                          {entry.isFoundingMember && <FoundingBadge memberNumber={entry.memberNumber} compact />}
                        </div>
                        <span className="mt-0.5 block t-small tabular-nums text-muted">
                          {entry.thisWeekWorkouts}/{entry.weeklyTarget} this week · {entry.adherencePct}% plan · {entry.workouts28d} in 28d
                        </span>
                      </div>
                      <span className="shrink-0 t-num-m tabular-nums text-ink">{primaryValue(entry, metric)}</span>
                    </div>
                    <div className="recessed-well mt-2 h-1.5 w-full overflow-hidden rounded-full">
                      <span
                        aria-hidden="true"
                        className="streak-bar-fill block h-full w-full rounded-full bg-progress"
                        style={{ transform: `scaleX(${ratio})` }}
                      />
                    </div>
                  </li>
                )
              })}
            </ol>
          )}

          {sorted.length === 1 && (
            <div className="mt-3 border-t border-line pt-3">
              <button
                type="button"
                onClick={() => setFriendsOpen(true)}
                className="press glass-pill inline-flex min-h-11 w-full items-center justify-center rounded-full px-4 t-small font-semibold"
              >
                Invite friends to compare streaks
              </button>
            </div>
          )}
        </div>
        <p className="mt-2 t-small text-muted">
          Ranked on weekly streaks, workouts completed, and plan adherence. Lift weights stay private.
        </p>
      </section>

      <FriendsSheet open={friendsOpen} onClose={() => setFriendsOpen(false)} onChanged={() => void load()} />
    </>
  )
}
