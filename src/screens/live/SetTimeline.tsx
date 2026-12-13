import { useEffect, useMemo, useRef, useState } from 'react'
import { listExerciseHistory, useLive, type DraftSet, type Exercise, type GymProfile, type SessionSlot, type SetType, type UnitSystem } from '../../db'
import { formatWeightShort, lastTimeLabels } from './lastTime'
import { nextPopTrack, startPopTrack } from './justLogged'
import { MAX_LOGGABLE_WEIGHT, stepWeight, weightStepHint } from '../../lib/progression'
import { formatRepsLeft } from '../../lib/effort'
import { RECORD_LABEL, setRecords, type RecordKind } from '../../lib/setRecords'
import { formatHoldClock, formatSeconds, formatSetScore, formatTargetRange, isTimedLift } from '../../lib/timed'
import { listPriorSets } from './priorSets'

const TYPE_CYCLE: readonly SetType[] = ['working', 'failure', 'drop', 'warmup']
const TYPE_NAME: Record<SetType, string> = {
  warmup: 'Warm-up',
  working: 'Working',
  drop: 'Drop',
  failure: 'Failure',
}

function nextSetType(cur: SetType): SetType {
  const idx = TYPE_CYCLE.indexOf(cur)
  return TYPE_CYCLE[(idx + 1) % TYPE_CYCLE.length]
}

function badgeLabel(set: DraftSet, workingNumber: number): string {
  if (set.setType === 'warmup') return 'W'
  if (set.setType === 'drop') return 'D'
  if (set.setType === 'failure') return 'F'
  return String(workingNumber)
}

export interface SetTimelineProps {
  slot: SessionSlot
  exercise: Exercise
  gym: GymProfile | undefined
  unit: UnitSystem
  sets: readonly DraftSet[]
  activeSetId: string | null
  busy: boolean
  weightError: string | null
  onUpdateSet: (setId: string, patch: Partial<Pick<DraftSet, 'weight' | 'reps' | 'setType'>>) => void
  onAddSet: () => void
}

/** Connected Direction E vertical set timeline (W / 1 -> 2 -> 3 -> + Add set) with 48x48 steppers and direct numeric entry. */
export function SetTimeline({
  slot,
  exercise,
  gym,
  unit,
  sets,
  activeSetId,
  busy,
  weightError,
  onUpdateSet,
  onAddSet,
}: SetTimelineProps) {
  const [editingField, setEditingField] = useState<'reps' | 'weight' | null>(null)
  const [draftText, setDraftText] = useState('')
  const [editingCompletedId, setEditingCompletedId] = useState<string | null>(null)
  const [holdTimer, setHoldTimer] = useState<{ setId: string; startedAt: number } | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const inputRef = useRef<HTMLInputElement>(null)
  const timed = isTimedLift(exercise)

  const activeHoldStart =
    holdTimer && (holdTimer.setId === activeSetId || holdTimer.setId === editingCompletedId) ? holdTimer.startedAt : null

  useEffect(() => {
    if (activeHoldStart === null) return
    const id = window.setInterval(() => setNowMs(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [activeHoldStart])

  const handleToggleHold = (setId: string) => {
    const now = Date.now()
    if (holdTimer && holdTimer.setId === setId) {
      const elapsed = Math.min(600, Math.max(1, Math.round((now - holdTimer.startedAt) / 1000)))
      setHoldTimer(null)
      onUpdateSet(setId, { reps: elapsed })
    } else {
      setNowMs(now)
      setHoldTimer({ setId, startedAt: now })
    }
  }
  // Which badge pops: only a set logged since the last render (see justLogged.ts).
  const [pop, setPop] = useState(() => ({ sets, track: startPopTrack(sets) }))
  if (pop.sets !== sets) setPop({ sets, track: nextPopTrack(pop.track, sets) })
  const clearPop = (id: string) =>
    setPop((p) => ({ ...p, track: { ...p.track, popped: new Set([...p.track.popped].filter((x) => x !== id)) } }))

  const prevSets = useLive(
    () => listExerciseHistory(exercise.id, 1).then((h) => h[0]?.sets ?? []).catch(() => []),
    [exercise.id],
  )
  const lastLabels = lastTimeLabels(prevSets ?? [], sets, unit, exercise)

  // All earlier sets of this lift, read once when the lift becomes active; tagged so a stale result for the previous lift is never used.
  const prior = useLive(() => listPriorSets(exercise.id).then((rows) => ({ id: exercise.id, rows })).catch(() => ({ id: exercise.id, rows: [] })), [exercise.id])
  const records = useMemo(
    () => (prior?.id === exercise.id ? setRecords(prior.rows, sets, exercise, unit) : new Map<string, RecordKind>()),
    [prior, exercise, sets, unit],
  )

  const effectiveMax = slot.repMax + slot.tempRepMaxBonus
  const targetRepText = timed
    ? slot.tempRepMaxBonus > 0
      ? `Target ${formatTargetRange(slot.repMin, effectiveMax, true)} (+${slot.tempRepMaxBonus}s)`
      : `Target ${formatTargetRange(slot.repMin, slot.repMax, true)}`
    : slot.tempRepMaxBonus > 0
      ? `Target ${slot.repMin}–${effectiveMax} reps (+${slot.tempRepMaxBonus})`
      : slot.repMin === slot.repMax
        ? `Target ${slot.repMin} reps`
        : `Target ${slot.repMin}–${slot.repMax} reps`

  const openEditor = (field: 'reps' | 'weight', initial: number | null) => {
    setEditingField(field)
    setDraftText(initial === null ? '' : String(initial))
    requestAnimationFrame(() => {
      const el = inputRef.current
      if (el) {
        el.focus()
        el.select()
        // iOS standalone keyboard viewport recovery
        el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      }
    })
  }

  const commitEditor = (set: DraftSet) => {
    if (!editingField) return
    const trimmed = draftText.trim()
    if (editingField === 'reps') {
      const n = Number(trimmed)
      if (Number.isFinite(n) && n >= 0) {
        onUpdateSet(set.id, { reps: timed ? Math.min(600, Math.max(1, Math.round(n))) : Math.min(100, Math.round(n)) })
      }
    } else {
      if (trimmed === '') {
        onUpdateSet(set.id, { weight: null })
      } else {
        const n = Number(trimmed.replace(',', '.'))
        if (Number.isFinite(n) && n >= 0) {
          onUpdateSet(set.id, { weight: Math.min(MAX_LOGGABLE_WEIGHT[unit], Math.round(n * 100) / 100) })
        }
      }
    }
    setEditingField(null)
  }

  const numberedRows: { set: DraftSet; workNum: number }[] = []
  let workingCounter = 0
  for (const set of sets) {
    if (set.setType !== 'warmup') workingCounter += 1
    numberedRows.push({ set, workNum: workingCounter })
  }

  return (
    <ol className="mt-3" aria-label="Sets">
      {numberedRows.map(({ set, workNum }) => {
        const isActive = set.id === activeSetId || set.id === editingCompletedId
        const isWarm = set.setType === 'warmup'
        const badge = badgeLabel(set, workNum)
        const rowTitle = isWarm
          ? 'Warm-up'
          : set.setType === 'drop'
            ? `Drop set ${workNum}`
            : set.setType === 'failure'
              ? `Set ${workNum} (Failure)`
              : `Set ${workNum}`

        if (isActive) {
          const isHolding = timed && holdTimer !== null && holdTimer.setId === set.id
          const runningSec = isHolding ? Math.max(0, Math.floor((nowMs - holdTimer.startedAt) / 1000)) : 0
          return (
            <li key={set.id} className="relative grid grid-cols-[28px_1fr] gap-3 pb-3">
              <span aria-hidden="true" className="absolute top-7 bottom-0 left-[13px] w-[2px] bg-line" />
              <button
                type="button"
                disabled={busy}
                onClick={() => onUpdateSet(set.id, { setType: nextSetType(set.setType) })}
                aria-label={`Set type: ${TYPE_NAME[set.setType]}. Tap to change`}
                className="press relative -ml-2.5 -mt-2.5 grid size-12 place-items-center rounded-full"
              >
                <span className="grid size-7 place-items-center rounded-full bg-canvas text-[12px] font-extrabold text-ink shadow-[inset_0_0_0_2.5px_var(--text-ink)]">
                  {badge}
                </span>
              </button>

              <div className="min-w-0">
                <div className="flex min-h-7 items-baseline justify-between gap-2">
                  <span className="t-strong">{rowTitle}</span>
                  <span className="t-small text-muted">
                    {isWarm ? 'Excluded from progression' : targetRepText}
                  </span>
                </div>
                {lastLabels.has(set.id) && <p className="t-small text-muted">{lastLabels.get(set.id)}</p>}

                <div className="mt-1.5 rounded-xl border border-line bg-surface px-3 py-1">
                  {/* Reps or Seconds stepper */}
                  <div className="grid min-h-[60px] grid-cols-[1fr_48px_82px_48px] items-center gap-1">
                    <span className="t-strong">{timed ? 'Seconds' : 'Reps'}</span>
                    <button
                      type="button"
                      disabled={busy || set.reps <= (timed ? 5 : 0)}
                      onClick={() =>
                        onUpdateSet(set.id, {
                          reps: timed ? Math.max(5, set.reps - 5) : Math.max(0, set.reps - 1),
                        })
                      }
                      aria-label={timed ? '5 seconds fewer' : 'One rep fewer'}
                      className="press hover-surface grid size-12 place-items-center rounded-xl bg-surface-2 disabled:opacity-35"
                    >
                      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                        <path d="M3.5 9H14.5" />
                      </svg>
                    </button>
                    {editingField === 'reps' ? (
                      <input
                        ref={inputRef}
                        type="text"
                        inputMode="numeric"
                        aria-label={timed ? 'Seconds value' : 'Reps value'}
                        value={draftText}
                        onChange={(e) => setDraftText(e.target.value)}
                        onBlur={() => commitEditor(set)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitEditor(set)
                          if (e.key === 'Escape') setEditingField(null)
                        }}
                        className="h-12 w-full rounded-xl border-[1.5px] border-ink bg-canvas text-center t-num-l outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openEditor('reps', set.reps)}
                        aria-label={timed ? `Seconds: ${set.reps}. Tap to type` : `Reps: ${set.reps}. Tap to type`}
                        className="hover-surface min-h-12 rounded-xl text-center t-num-l tabular-nums"
                      >
                        {timed ? formatSeconds(set.reps) : set.reps}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy || set.reps >= (timed ? 600 : 100)}
                      onClick={() =>
                        onUpdateSet(set.id, {
                          reps: timed ? Math.min(600, set.reps + 5) : Math.min(100, set.reps + 1),
                        })
                      }
                      aria-label={timed ? '5 seconds more' : 'One rep more'}
                      className="press hover-surface grid size-12 place-items-center rounded-xl bg-surface-2 disabled:opacity-35"
                    >
                      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                        <path d="M3.5 9H14.5M9 3.5V14.5" />
                      </svg>
                    </button>
                  </div>

                  {/* Inline hold timer for timed lifts only (0 px impact on rep-based lifts) */}
                  {timed && (
                    <div className="border-t border-line py-2">
                      <button
                        type="button"
                        disabled={busy}
                        aria-pressed={isHolding}
                        data-testid="hold-timer-button"
                        onClick={() => handleToggleHold(set.id)}
                        className={`press flex h-12 min-h-12 w-full items-center justify-center gap-2 rounded-xl border-[1.5px] px-3 t-strong tabular-nums ${
                          isHolding
                            ? 'border-ink bg-ink text-on-ink'
                            : 'hover-surface border-line-strong bg-canvas text-ink'
                        } disabled:opacity-40`}
                      >
                        {isHolding ? (
                          <>
                            <span aria-hidden="true" className="size-2.5 rounded-[2px] bg-current" />
                            <span>Stop · {formatHoldClock(runningSec)}</span>
                          </>
                        ) : (
                          <>
                            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <circle cx="8" cy="9" r="5.5" />
                              <path d="M8 6.5V9L9.8 10.2M6.2 1.8H9.8" />
                            </svg>
                            <span>Start hold</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {/* Weight stepper */}
                  <div className="grid min-h-[60px] grid-cols-[1fr_48px_82px_48px] items-center gap-1 border-t border-line">
                    <span className="min-w-0">
                      <span className="block t-strong">Weight</span>
                      <span className="block truncate t-small text-muted">
                        {gym ? weightStepHint(exercise, gym, unit) : unit}
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={busy || (set.weight !== null && set.weight <= 0)}
                      onClick={() =>
                        onUpdateSet(set.id, {
                          weight: gym
                            ? stepWeight(set.weight, -1, exercise, gym, unit, slot.incrementOverrideKg)
                            : Math.max(0, (set.weight ?? 0) - (unit === 'lb' ? 5 : 2.5)),
                        })
                      }
                      aria-label="Decrease weight"
                      className="press hover-surface grid size-12 place-items-center rounded-xl bg-surface-2 disabled:opacity-35"
                    >
                      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                        <path d="M3.5 9H14.5" />
                      </svg>
                    </button>
                    {editingField === 'weight' ? (
                      <input
                        ref={inputRef}
                        type="text"
                        inputMode="decimal"
                        aria-label="Weight value"
                        value={draftText}
                        onChange={(e) => setDraftText(e.target.value)}
                        onBlur={() => commitEditor(set)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitEditor(set)
                          if (e.key === 'Escape') setEditingField(null)
                        }}
                        className="h-12 w-full rounded-xl border-[1.5px] border-ink bg-canvas text-center t-num-l !text-[22px] outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openEditor('weight', set.weight)}
                        aria-label={set.weight === null ? 'Enter weight' : `Weight: ${set.weight} ${unit}. Tap to type`}
                        className={`hover-surface min-h-12 whitespace-nowrap rounded-xl px-0.5 text-center ${
                          set.weight === null
                            ? 't-strong text-muted underline decoration-line-strong underline-offset-4'
                            : String(set.weight).length >= 4
                              ? 't-num-l !text-[20px]'
                              : 't-num-l'
                        }`}
                      >
                        {set.weight === null ? 'Enter' : set.weight}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        onUpdateSet(set.id, {
                          weight: gym
                            ? stepWeight(set.weight, 1, exercise, gym, unit, slot.incrementOverrideKg)
                            : (set.weight ?? 0) + (unit === 'lb' ? 5 : 2.5),
                        })
                      }
                      aria-label="Increase weight"
                      className="press hover-surface grid size-12 place-items-center rounded-xl bg-surface-2 disabled:opacity-35"
                    >
                      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                        <path d="M3.5 9H14.5M9 3.5V14.5" />
                      </svg>
                    </button>
                  </div>

                  {editingCompletedId === set.id && (
                    <div className="border-t border-line py-2 text-right">
                      <button
                        type="button"
                        onClick={() => setEditingCompletedId(null)}
                        className="press hover-surface min-h-12 rounded-xl px-3 t-strong"
                      >
                        Done editing
                      </button>
                    </div>
                  )}
                </div>

                {weightError && set.id === activeSetId && (
                  <p role="alert" className="mt-2 rounded-xl border border-line-strong bg-surface-2 px-3 py-2 t-small">
                    {weightError}
                  </p>
                )}
              </div>
            </li>
          )
        }

        // Completed row (tappable to edit inline)
        if (set.completed) {
          const effortText = !isWarm ? formatRepsLeft(set.repsLeft) : null
          return (
            <li key={set.id} className="relative grid grid-cols-[28px_1fr] gap-3 pb-2.5">
              <span aria-hidden="true" className="absolute top-7 bottom-0 left-[13px] w-[2px] bg-line" />
              <span
                aria-label={`${rowTitle}, done`}
                onAnimationEnd={() => pop.track.popped.has(set.id) && clearPop(set.id)}
                className={`relative grid size-7 place-items-center rounded-full text-[12px] font-extrabold ${
                  isWarm ? 'bg-surface-2 text-muted' : 'bg-progress'
                }${pop.track.popped.has(set.id) ? ' set-pop' : ''}`}
              >
                {isWarm ? (
                  'W'
                ) : (
                  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M2.5 7.5L5.5 10.5L11.5 3.5" />
                  </svg>
                )}
              </span>
              <button
                type="button"
                onClick={() => setEditingCompletedId(set.id)}
                className={`hover-surface -my-2 -mx-2 flex min-h-12 items-center justify-between gap-2 rounded-xl px-2 text-left ${
                  isWarm ? 't-small text-muted' : 't-body text-ink'
                }`}
              >
                <span>
                  {rowTitle}
                  {effortText && (
                    <span
                      data-testid="set-effort-chip"
                      className="ml-2 inline-block rounded-md px-1.5 align-middle t-small font-medium leading-[18px] whitespace-nowrap text-muted shadow-[inset_0_0_0_1px_var(--line-default)]"
                    >
                      {effortText}
                    </span>
                  )}
                  {records.has(set.id) && (
                    <span
                      role="img"
                      aria-label={`Record: ${RECORD_LABEL[records.get(set.id)!].toLowerCase()}`}
                      className="record-tag ml-2 inline-block rounded-md px-1.5 align-middle t-small font-semibold leading-[18px] whitespace-nowrap text-ink shadow-[inset_0_0_0_1px_var(--text-ink)]"
                    >
                      {RECORD_LABEL[records.get(set.id)!]}
                    </span>
                  )}
                  {lastLabels.has(set.id) && <span className="block t-small font-normal text-muted">{lastLabels.get(set.id)}</span>}
                </span>
                <span className={`${isWarm ? 'font-semibold' : 'font-bold'} tabular-nums`}>
                  {timed ? formatSetScore(set.weight, unit, set.reps, true, exercise) : `${formatWeightShort(set.weight, unit, exercise)} × ${set.reps}`}
                </span>
              </button>
            </li>
          )
        }

        // Upcoming set row
        return (
          <li key={set.id} className="relative grid grid-cols-[28px_1fr] gap-3 pb-2.5">
            <span aria-hidden="true" className="absolute top-7 bottom-0 left-[13px] w-[2px] bg-line" />
            <span
              aria-label={`${rowTitle}, upcoming`}
              className={`relative grid size-7 place-items-center rounded-full text-[12px] font-extrabold ${
                isWarm ? 'bg-surface-2 text-muted' : 'bg-canvas text-muted shadow-[inset_0_0_0_1.5px_var(--line-strong)]'
              }`}
            >
              {badge}
            </span>
            <div className="flex min-h-7 items-center justify-between gap-2 text-muted">
              <span>
                <span className={isWarm ? 't-small' : 't-body'}>{rowTitle}</span>
                {lastLabels.has(set.id) && <span className="block t-small">{lastLabels.get(set.id)}</span>}
              </span>
              <span className="t-small font-semibold tabular-nums">
                {formatWeightShort(set.weight, unit, exercise)} ×{' '}
                {timed
                  ? isWarm
                    ? formatSeconds(set.reps)
                    : formatTargetRange(slot.repMin, effectiveMax, true)
                  : isWarm
                    ? set.reps
                    : `${slot.repMin}–${effectiveMax}`}
              </span>
            </div>
          </li>
        )
      })}

      <li className="grid grid-cols-[28px_1fr] items-center gap-3 pt-0.5">
        <button
          type="button"
          disabled={busy}
          onClick={onAddSet}
          className="press hover-surface col-span-2 -ml-2 flex min-h-12 items-center gap-3 rounded-xl px-2 t-strong text-ink disabled:opacity-40"
        >
          <span className="grid size-7 shrink-0 place-items-center rounded-full shadow-[inset_0_0_0_1.5px_var(--line-strong)]">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <path d="M2.5 7H11.5M7 2.5V11.5" />
            </svg>
          </span>
          <span>Add set</span>
        </button>
      </li>
    </ol>
  )
}
