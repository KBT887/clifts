import { useCallback, useRef, useState } from 'react'
import { useLive } from '../db'
import { listSessions } from '../db/history'
import { Button } from '../components/Button'
import type { RequireLegal } from '../components/Legal'
import { UndoToast, type UndoAction, type UndoToastItem } from '../components/UndoToast'
import { SessionSheet } from './log/SessionSheet'
import { TrainingCalendar, type PickedDay } from './log/TrainingCalendar'
import { daySessions } from './log/calendarData'

const PAGE = 30
const when = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
const pickedDayFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long' })
const SOURCE_LABEL = { live: '', strong_csv: 'Imported from Strong', hevy_csv: 'Imported from Hevy' } as const

/** Log tab: every finished workout, newest first, loaded 30 at a time so years of imports stay light. */
export function Log({ requireLegal }: { requireLegal: RequireLegal }) {
  const [limit, setLimit] = useState(PAGE)
  const [openId, setOpenId] = useState<string | null>(null)
  const [undo, setUndo] = useState<UndoToastItem | null>(null)
  const nextUndoId = useRef(0)
  const showUndo = useCallback((action: UndoAction) => {
    setUndo({ id: ++nextUndoId.current, ...action })
  }, [])
  const dismissUndo = useCallback(() => setUndo(null), [])
  const page = useLive(() => listSessions(limit), [limit])
  const [picked, setPicked] = useState<PickedDay | null>(null)
  const dayKey = picked ? `${picked.year}-${picked.month}-${picked.day}` : ''
  const dayItems = useLive(() => (picked ? daySessions(picked.year, picked.month, picked.day) : Promise.resolve(null)), [dayKey])
  // While the day's rows load after a tap, keep showing the full list rather than flashing empty.
  const items = picked && dayItems ? dayItems : page?.items

  return (
    <div className={`px-6 pt-4 ${undo && openId === null ? 'pb-24' : 'pb-8'}`}>
      <h1 className="t-display">Log</h1>
      {page && page.total === 0 && <p className="mt-4 t-body text-muted">Finished workouts are listed here.</p>}
      {page && page.total > 0 && (
        <div className="pane-2 mt-4">
          <div className="pane-sticky min-w-0">
            <TrainingCalendar selected={picked} onSelect={setPicked} />
          </div>
          <div className="min-w-0">
            {picked && (
              <div className="mt-4 flex min-h-11 items-center justify-between gap-3">
                <p className="t-strong">Workouts on {pickedDayFmt.format(new Date(picked.year, picked.month, picked.day))}</p>
                <button type="button" onClick={() => setPicked(null)} className="press hover-dim min-h-11 px-2 t-strong underline underline-offset-4">
                  Show all
                </button>
              </div>
            )}
            {picked && dayItems?.length === 0 && <p className="mt-2 t-body text-muted">No workouts on this day.</p>}
            {items && (
              <ul className="mt-4">
                {items.map(({ session, setCount }) => (
                  <li key={session.id} className="border-b border-line">
                    <button type="button" onClick={() => setOpenId(session.id)} className="press hover-surface flex min-h-16 w-full items-center justify-between gap-3 py-2 text-left">
                      <span className="min-w-0">
                        {session.isEasyWeek ? (
                          <span className="flex items-center gap-2">
                            <span className="truncate t-strong">{session.routineSnapshotName || 'Workout'}</span>
                            <span
                              data-testid="log-easy-week-badge"
                              className="easy-pill inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-[11px] font-semibold leading-none whitespace-nowrap"
                            >
                              Easy week
                            </span>
                          </span>
                        ) : (
                          <span className="block truncate t-strong">{session.routineSnapshotName || 'Workout'}</span>
                        )}
                        <span className="block t-small text-muted">
                          {when.format(new Date(session.startedAt))}
                          {SOURCE_LABEL[session.source] && ` · ${SOURCE_LABEL[session.source]}`}
                        </span>
                      </span>
                      <span className="shrink-0 t-num-m">{setCount} {setCount === 1 ? 'set' : 'sets'}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {!picked && page.items.length < page.total && (
              <Button variant="secondary" className="mt-4" onClick={() => setLimit((n) => n + PAGE)}>
                Show older ({page.total - page.items.length} more)
              </Button>
            )}
          </div>
        </div>
      )}
      <SessionSheet
        sessionId={openId}
        onClose={() => setOpenId(null)}
        requireLegal={requireLegal}
        onDeleted={showUndo}
        undoToast={undo}
        onDismissUndo={dismissUndo}
      />
      <UndoToast item={openId === null ? undo : null} onDismiss={dismissUndo} placement="page" />
    </div>
  )
}
