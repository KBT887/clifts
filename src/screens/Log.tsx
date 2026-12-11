import { useState } from 'react'
import { useLive } from '../db'
import { listSessions } from '../db/history'
import { Button } from '../components/Button'
import { SessionSheet } from './log/SessionSheet'

const PAGE = 30
const when = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
const SOURCE_LABEL = { live: '', strong_csv: 'Imported from Strong', hevy_csv: 'Imported from Hevy' } as const

/** Log tab: every finished workout, newest first, loaded 30 at a time so years of imports stay light. */
export function Log() {
  const [limit, setLimit] = useState(PAGE)
  const [openId, setOpenId] = useState<string | null>(null)
  const page = useLive(() => listSessions(limit), [limit])

  return (
    <div className="px-6 pt-4 pb-8">
      <h1 className="t-display">Log</h1>
      {page && page.total === 0 && <p className="mt-4 t-body text-muted">Finished workouts are listed here.</p>}
      {page && page.total > 0 && (
        <ul className="mt-4">
          {page.items.map(({ session, setCount }) => (
            <li key={session.id} className="border-b border-line">
              <button type="button" onClick={() => setOpenId(session.id)} className="press hover-surface flex min-h-16 w-full items-center justify-between gap-3 py-2 text-left">
                <span className="min-w-0">
                  <span className="block truncate t-strong">{session.routineSnapshotName || 'Workout'}</span>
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
      {page && page.items.length < page.total && (
        <Button variant="secondary" className="mt-4" onClick={() => setLimit((n) => n + PAGE)}>
          Show older ({page.total - page.items.length} more)
        </Button>
      )}
      <SessionSheet sessionId={openId} onClose={() => setOpenId(null)} />
    </div>
  )
}
