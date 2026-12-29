import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { getSettings, listLifts, useLive } from '../../db'
import { getSessionDetail, listAllSessionTimes, listLiftSets } from '../../db/history'
import { deleteSessionUndoable } from '../../db/undoDelete'
import { Button } from '../../components/Button'
import type { RequireLegal } from '../../components/Legal'
import { Sheet } from '../../components/Sheet'
import { UndoToast, type UndoAction, type UndoToastItem } from '../../components/UndoToast'
import { sessionSetRecords, type RecordKind } from '../../lib/setRecords'
import { SetRow } from './SetRow'
import { buildRoutineDraft } from './routineDraft'

const RoutineEditor = lazy(() => import('../RoutineEditor').then((m) => ({ default: m.RoutineEditor })))

const when = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })

/** One finished workout: sets grouped by lift, each editable, plus delete session. */
export function SessionSheet({
  sessionId,
  onClose,
  requireLegal,
  onDeleted,
  undoToast,
  onDismissUndo,
}: {
  sessionId: string | null
  onClose: () => void
  requireLegal: RequireLegal
  onDeleted: (action: UndoAction) => void
  undoToast: UndoToastItem | null
  onDismissUndo: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [editing, setEditing] = useState(false)
  const detail = useLive(() => (sessionId ? getSessionDetail(sessionId) : Promise.resolve(undefined)), [sessionId])
  const lifts = useLive(() => listLifts().catch(() => []), [])
  const unit = useLive(() => getSettings().then((s) => s.unitSystem))

  const exerciseKey = useMemo(
    () => (detail ? [...new Set(detail.sets.map((s) => s.exerciseId))].sort().join(',') : ''),
    [detail],
  )
  const recordContext = useLive(async () => {
    if (!sessionId || !exerciseKey) return undefined
    const ids = exerciseKey.split(',')
    const [sessions, liftSets] = await Promise.all([
      listAllSessionTimes(),
      Promise.all(ids.map(async (id) => [id, await listLiftSets(id)] as const)),
    ])
    return { sessionId, sessions, byLift: new Map(liftSets) }
  }, [sessionId, exerciseKey])

  const liftById = useMemo(() => new Map((lifts ?? []).map((l) => [l.id, l])), [lifts])
  const records = useMemo<Map<string, RecordKind>>(() => {
    if (!detail || !unit || !recordContext || recordContext.sessionId !== detail.session.id) {
      return new Map()
    }
    return sessionSetRecords(detail.session, detail.sets, recordContext.byLift, recordContext.sessions, liftById, unit)
  }, [detail, unit, recordContext, liftById])

  // Deleting a session's last set removes the session too: close the sheet instead of leaving it empty.
  const seen = useRef<string | null>(null)
  useEffect(() => {
    if (!sessionId) seen.current = null
    else if (detail) seen.current = sessionId
    else if (seen.current === sessionId) onClose()
  }, [detail, sessionId, onClose])

  // Memoised so the editor keeps one draft while the sheet re-renders; nothing is written until the editor saves.
  const draft = useMemo(
    () => (detail && lifts ? buildRoutineDraft(detail.session, detail.sets, lifts) : undefined),
    [detail, lifts],
  )

  const close = () => {
    setEditing(false)
    setConfirming(false)
    setDeleting(false)
    onClose()
  }

  const removeSession = async () => {
    if (!detail || deleting) return
    setDeleting(true)
    try {
      const undone = await deleteSessionUndoable(detail.session.id)
      if (undone) onDeleted({ label: 'Workout deleted.', undo: undone.undo })
      close()
    } finally {
      setDeleting(false)
    }
  }
  // Order lifts by first appearance in the session.
  const groups = new Map<string, NonNullable<typeof detail>['sets']>()
  for (const s of detail?.sets ?? []) groups.set(s.exerciseId, [...(groups.get(s.exerciseId) ?? []), s])

  return (
    <>
      <Sheet
        open={sessionId !== null}
        onClose={close}
        title={detail?.session.routineSnapshotName || 'Workout'}
        titleAside={
          detail?.session.isEasyWeek ? (
            <span
              data-testid="session-easy-week-badge"
              className="easy-pill inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-[11px] font-semibold leading-none whitespace-nowrap"
            >
              Easy week
            </span>
          ) : undefined
        }
      >
        {detail && unit && (
          <>
            <p className="t-small text-muted">{when.format(new Date(detail.session.startedAt))}</p>
            {[...groups].map(([id, sets]) => (
              <section key={id} className="mt-4" aria-label={lifts?.find((l) => l.id === id)?.name ?? id}>
                <h3 className="t-strong">{lifts?.find((l) => l.id === id)?.name ?? id}</h3>
                <ul>
                  {sets.map((s, i) => {
                    // Same numbering as the live screen: warm-ups are W, the rest count 1, 2, 3.
                    const n = sets.slice(0, i + 1).filter((x) => x.setType !== 'warmup').length
                    return (
                      <SetRow
                        key={s.id}
                        set={s}
                        label={s.setType === 'warmup' ? 'Warm-up' : `Set ${n}`}
                        unit={unit}
                        lift={liftById.get(s.exerciseId)}
                        record={records.get(s.id)}
                        onDeleted={onDeleted}
                      />
                    )
                  })}
                </ul>
              </section>
            ))}
            <div className={`mt-6 flex flex-col gap-3 ${undoToast ? 'pb-24' : ''}`}>
              {!confirming && (
                <div>
                  <Button variant="secondary" disabled={!draft || draft.slots.length === 0} onClick={() => setEditing(true)}>
                    Save as routine
                  </Button>
                  {draft && draft.slots.length === 0 && <p className="mt-2 t-small text-muted">None of these lifts exist any more.</p>}
                  {draft && draft.slots.length > 0 && draft.leftOut > 0 && (
                    <p className="mt-2 t-small text-muted">
                      {draft.leftOut} {draft.leftOut === 1 ? 'lift was' : 'lifts were'} left out.
                    </p>
                  )}
                </div>
              )}
              {confirming ? (
                <div role="alertdialog" aria-label="Delete workout">
                  <p className="t-body">
                    {detail.sets.length === 1
                      ? 'Delete this workout and its 1 set?'
                      : `Delete this workout and all ${detail.sets.length} sets?`}
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <Button variant="small" onClick={() => setConfirming(false)}>Keep</Button>
                    <Button variant="small" disabled={deleting} onClick={() => void removeSession()}>Delete workout</Button>
                  </div>
                </div>
              ) : (
                <Button variant="quiet" onClick={() => setConfirming(true)}>Delete workout</Button>
              )}
            </div>
          </>
        )}
        <UndoToast item={sessionId !== null ? undoToast : null} onDismiss={onDismissUndo} placement="sheet" />
      </Sheet>
      {editing && draft && (
        <Suspense fallback={null}>
          <RoutineEditor routineId="new" draft={draft} onClose={() => setEditing(false)} requireLegal={requireLegal} />
        </Suspense>
      )}
    </>
  )
}
