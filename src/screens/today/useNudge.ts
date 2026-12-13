/* oxlint-disable react-hooks/exhaustive-deps -- the daily decision runs once per open on purpose; the notify effect keeps its own deps */
import { useEffect, useRef, useState } from 'react'
import { weeklyStreak } from '../../lib/analytics'
import { cleanFirstName } from '../../lib/encourage'
import { inQuietHours, NUDGE_CONTRACT } from '../../lib/nudgeContract'
import type { Nudge } from '../../lib/nudges'
import { showNudgeNotification } from '../../lib/notify'
import type { Settings } from '../../db'
import type { Exercise, LoggedSet, Routine } from '../../db/schema'
import type { Unit } from '../../lib/units'

const DAY_MS = 86_400_000

export interface NudgeInput {
  settings: Settings
  onChangeSettings: (patch: Partial<Settings>) => void
  now: Date
  /** True once the workout log and routines have loaded: the decision never runs on half the facts. */
  ready: boolean
  /** Every finished workout, oldest first. */
  workouts: readonly { startedAt: string; completedAt: string }[]
  routines: readonly Routine[]
  /** Sets from the last 42 days, for the "your numbers are moving" note. */
  sets: readonly LoggedSet[]
  lifts: ReadonlyMap<string, Exercise>
  unit: Unit
  activeSession: boolean
  currentRoutine: Routine | null
  minutes: number
  onStart: () => void
}

export interface NudgeCardState {
  nudge: Nudge | null
  /** Started the day's session from the note. */
  start: () => void
  /** "Not today": one tap, no questions, and the note is gone until tomorrow. */
  dismiss: () => void
}

/**
 * Decides once per open whether today deserves a note, records what happened, and backs off.
 * Nothing here talks to a server. The only outward signal is an OS notification, and only if opted in.
 */
export function useNudge(input: NudgeInput): NudgeCardState {
  const [shown, setShown] = useState<{ nudge: Nudge; at: number } | null>(null)
  const decided = useRef(false)
  const notified = useRef(false)
  const settingsRef = useRef(input.settings)
  const changeRef = useRef(input.onChangeSettings)
  useEffect(() => {
    settingsRef.current = input.settings
    changeRef.current = input.onChangeSettings
  })

  // One decision per open, taken with the whole log in hand. It is a moment, not a reaction to every edit.
  useEffect(() => {
    if (!input.ready || decided.current) return
    decided.current = true
    void decide()
  }, [input.ready])

  // The engine is loaded on demand, so the first screen of the app stays as small as it was.
  async function decide() {
    const [{ retentionSignals }, { decideNudge, ignoresInARow, progressGain, settleLog }] = await Promise.all([
      import('../../lib/momentum'),
      import('../../lib/nudges'),
    ])
    const now = input.now
    const current = settingsRef.current
    const settled = settleLog(current.nudgeLog ?? [], input.workouts.map((w) => w.startedAt), now)

    // Three notes in a row that came to nothing earns a quiet spell, not a fourth note.
    let quietUntil = current.nudgeQuietUntil ?? null
    if (ignoresInARow(settled.log) >= NUDGE_CONTRACT.pauseAfterIgnores) {
      const paused = new Date(now.getTime() + NUDGE_CONTRACT.pauseDays * DAY_MS).toISOString()
      if (!quietUntil || new Date(quietUntil) < new Date(paused)) quietUntil = paused
    }

    const streak = weeklyStreak(input.workouts.map((w) => w.completedAt), input.routines, now)
    const signals = retentionSignals({
      now,
      workouts: input.workouts.map((w) => w.completedAt),
      plannedDays: [...new Set(input.routines.flatMap((r) => r.scheduleDays))],
      weeklyTarget: streak.target,
      thisWeek: streak.thisWeek,
      streakWeeks: streak.weeks,
      activeSession: input.activeSession,
      ignoresInARow: ignoresInARow(settled.log),
      nudgesLast7: settled.log.filter((r) => now.getTime() - new Date(r.shownAt).getTime() <= 7 * DAY_MS).length,
    })

    const facts = {
      routineName: input.currentRoutine?.name ?? null,
      liftCount: input.currentRoutine?.slots.length ?? 0,
      minutes: input.minutes,
      weeklyTarget: streak.target,
      thisWeek: streak.thisWeek,
      streakWeeks: streak.weeks,
      workoutCount: current.completedWorkoutsCount,
      gapDays: signals.gapDays,
      pr: progressGain(input.sets, input.lifts, input.unit, now),
    }

    const decision = decideNudge({
      now,
      signals,
      facts,
      pref: current.nudgePref ?? 'balanced',
      log: settled.log,
      quietUntil,
      lastWorkoutAt: input.workouts.at(-1)?.completedAt ?? null,
      name: cleanFirstName(current.firstName),
    })

    const patch: Partial<Settings> = {}
    if (settled.changed) patch.nudgeLog = settled.log
    if (quietUntil !== current.nudgeQuietUntil) patch.nudgeQuietUntil = quietUntil
    if (decision.nudge) {
      // A cap keeps the local log (and the backup) small; the learning only needs the recent past.
      patch.nudgeLog = [...settled.log, { id: decision.nudge.id, topic: decision.nudge.topic, shownAt: now.toISOString(), action: 'shown' as const }].slice(-60)
      setShown({ nudge: decision.nudge, at: now.getTime() })
    }
    if (Object.keys(patch).length > 0) changeRef.current(patch)
  }

  // Opted in: if the note is still untouched when the app is put away, one notification follows.
  useEffect(() => {
    if (!shown || !input.settings.nudgeNotify) return
    const onHide = () => {
      if (document.visibilityState !== 'hidden' || notified.current) return
      if (Date.now() - shown.at < 30_000) return
      if (inQuietHours(new Date())) return
      notified.current = true
      void showNudgeNotification(shown.nudge).then((sent) => {
        if (!sent) return
        const at = new Date().toISOString()
        const log = (settingsRef.current.nudgeLog ?? []).map((r) => (r.id === shown.nudge.id ? { ...r, notifiedAt: at } : r))
        changeRef.current({ nudgeLog: log })
      })
    }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [shown, input.settings.nudgeNotify])

  const act = (action: 'opened' | 'dismissed') => {
    if (!shown) return
    const log = (settingsRef.current.nudgeLog ?? []).map((r) => (r.id === shown.nudge.id ? { ...r, action } : r))
    changeRef.current({ nudgeLog: log })
    setShown(null)
  }

  return {
    nudge: shown?.nudge ?? null,
    start: () => {
      act('opened')
      input.onStart()
    },
    dismiss: () => act('dismissed'),
  }
}
