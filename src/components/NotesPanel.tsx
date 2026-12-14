import { useMemo, useState } from 'react'
import { listRoutines, listWorkoutTimes, useLive, type Routine, type Settings } from '../db'
import { weeklyStreak } from '../lib/analytics'
import { momentum, momentumNote } from '../lib/momentum'
import { askForNotifications, notificationPermission, notificationsSupported } from '../lib/notify'
import { ignoresInARow, learnedTopic, nudgesInLastDays, rulesLine, type NudgeTopic } from '../lib/nudges'
import { safeRead } from '../screens/today/helpers'
import { Segmented } from './Segmented'
import { Toggle } from './Toggle'

const LEARNED: Record<NudgeTopic, string> = {
  plan: "today's plan gets you moving",
  streak: 'your streak gets you moving',
  comeback: 'a welcome-back note gets you moving',
  progress: 'hearing your numbers move gets you moving',
  milestone: 'round numbers get you moving',
}

const shortDate = (iso: string) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(iso))

/**
 * Notes: the only place the app talks first. This panel shows the same signals the decision uses,
 * so nothing about the rhythm reading is hidden, and every switch is one tap.
 */
export function NotesPanel({ settings, onChange }: { settings: Settings; onChange: (patch: Partial<Settings>) => void }) {
  const workouts = useLive(() => safeRead(() => listWorkoutTimes(), [] as { startedAt: string; completedAt: string }[]), [])
  const routines = useLive(() => safeRead(() => listRoutines(), [] as Routine[]), [])
  const [now] = useState(() => new Date())
  const [permission, setPermission] = useState(notificationPermission)
  const [message, setMessage] = useState<string | null>(null)
  const log = useMemo(() => settings.nudgeLog ?? [], [settings.nudgeLog])
  const learned = learnedTopic(log)
  const quietUntil = settings.nudgeQuietUntil && new Date(settings.nudgeQuietUntil) > now ? settings.nudgeQuietUntil : null

  const read = useMemo(() => {
    if (!workouts || !routines) return null
    const streak = weeklyStreak(workouts.map((w) => w.completedAt), routines, now)
    return momentum({
      now,
      workouts: workouts.map((w) => w.completedAt),
      plannedDays: [...new Set(routines.flatMap((r) => r.scheduleDays))],
      weeklyTarget: streak.target,
      thisWeek: streak.thisWeek,
      streakWeeks: streak.weeks,
      activeSession: false,
      ignoresInARow: ignoresInARow(log),
      nudgesLast7: nudgesInLastDays(log, 7, now).length,
    })
  }, [workouts, routines, log, now])

  const toggleNotify = async () => {
    setMessage(null)
    if (settings.nudgeNotify && permission === 'granted') {
      onChange({ nudgeNotify: false })
      return
    }
    const granted = await askForNotifications()
    setPermission(notificationPermission())
    onChange({ nudgeNotify: granted })
    if (!granted) setMessage("The browser said no. You can allow notifications for C' Lifts in its settings.")
  }

  return (
    <>
      <p className="t-small text-muted">One short note on Today, only when it has something true to say. No badge counts, no pop-ups, no streak guilt.</p>
      <div className="mt-3">
        <Segmented
          label="How often"
          value={settings.nudgePref ?? 'balanced'}
          options={[
            ['balanced', 'Balanced'],
            ['quiet', 'Quiet'],
            ['off', 'Off'],
          ]}
          onChange={(nudgePref) => onChange({ nudgePref })}
        />
      </div>
      {read && (
        <div className="mt-4 rounded-xl border border-line bg-surface-2 p-3">
          <p className="t-small font-semibold uppercase tracking-[0.08em] text-muted">How it reads your rhythm</p>
          <p className="mt-1 t-small text-muted">{momentumNote(read)}</p>
          <p className="mt-1 t-small text-muted">From your own workout log only. No location, no Wi-Fi, nothing sent anywhere.</p>
        </div>
      )}
      {learned && <p className="mt-3 t-small text-muted">What has worked for you: {LEARNED[learned]}.</p>}
      {quietUntil && <p className="mt-2 t-small text-muted">Quiet until {shortDate(quietUntil)}, after a few notes went unanswered.</p>}
      <p className="mt-2 t-small text-muted">{rulesLine()}</p>
      {notificationsSupported() && (
        <>
          <div className="mt-4 flex min-h-12 items-center justify-between gap-3">
            <span id="settings-nudge-notify-label" className="t-strong">
              Phone notification
            </span>
            <Toggle id="settings-nudge-notify-label" checked={settings.nudgeNotify === true && permission === 'granted'} onChange={() => void toggleNotify()} />
          </div>
          <p className="mt-1 t-small text-muted">
            Only when you leave the app with a note still open. The phone shows it itself; nothing is sent to a server.
            {permission === 'denied' ? ' Your browser is blocking notifications right now.' : ''}
          </p>
          {message && (
            <p role="status" className="mt-2 t-small">
              {message}
            </p>
          )}
        </>
      )}
    </>
  )
}
