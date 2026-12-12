import { Sheet } from '../../components/Sheet'
import { listExerciseHistory, useLive, type UnitSystem } from '../../db'
import { formatSeconds } from '../../lib/timed'
import { displayWeightIn } from '../../lib/units'

const dateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

export interface HistorySheetProps {
  open: boolean
  onClose: () => void
  exerciseId: string | null
  exerciseName: string
  unit: UnitSystem
  timed?: boolean
}

/** Past logged sessions for the active lift inside the Live Set screen. */
export function HistorySheet({ open, onClose, exerciseId, exerciseName, unit, timed = false }: HistorySheetProps) {
  const entries = useLive(
    () => (open && exerciseId ? listExerciseHistory(exerciseId, 8).catch(() => []) : Promise.resolve([])),
    [open, exerciseId],
  )

  return (
    <Sheet open={open} onClose={onClose} title={exerciseName ? `${exerciseName} history` : 'History'}>
      <div className="mt-3">
        {entries === undefined ? (
          <p className="t-body text-muted">Loading history...</p>
        ) : entries.length === 0 ? (
          <p className="t-body text-muted">No logged sessions for this lift yet.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {entries.map(({ session, sets }) => {
              const dt = session.completedAt ?? session.startedAt
              return (
                <li key={session.id} className="rounded-xl border border-line bg-canvas p-3.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="t-strong">{dateFmt.format(new Date(dt))}</span>
                    <span className="t-small text-muted">
                      {session.routineSnapshotName}
                      {session.isOffDayFrozen ? ' · Off day' : ''}
                    </span>
                  </div>
                  <ol className="mt-2 flex flex-col gap-1 border-t border-line pt-2">
                    {sets.map((s) => (
                      <li key={s.id} className="flex items-baseline justify-between t-small">
                        <span className="text-muted">
                          {s.setType === 'warmup'
                            ? 'Warm-up'
                            : s.setType === 'drop'
                              ? 'Drop'
                              : s.setType === 'failure'
                                ? 'Failure'
                                : `Set ${s.setOrder}`}
                        </span>
                        <span className="font-semibold text-ink tabular-nums">
                          {displayWeightIn(s, unit)} {unit} × {timed ? formatSeconds(s.reps) : s.reps}
                        </span>
                      </li>
                    ))}
                  </ol>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </Sheet>
  )
}
