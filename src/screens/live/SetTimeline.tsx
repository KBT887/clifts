import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { listExerciseHistory, useLive, type DraftSet, type Exercise, type GymProfile, type SessionSlot, type SetType, type UnitSystem } from '../../db'
import { formatWeightShort, lastTimeLabels } from './lastTime'
import { nextPopTrack, startPopTrack } from './justLogged'
import { MAX_LOGGABLE_WEIGHT, stepWeight, weightStepHint } from '../../lib/progression'
import { formatRepsLeft } from '../../lib/effort'
import { hapticSelection } from '../../lib/haptics'
import { RECORD_LABEL, setRecords, type RecordKind } from '../../lib/setRecords'
import {
  SET_SWIPE_DEADZONE_PX,
  SET_SWIPE_THRESHOLD_PX,
  canStartSetSwipe,
  classifySetSwipe,
  dampSetSwipe,
  setSwipeProgress,
  shouldCommitSetSwipe,
} from '../../lib/setSwipe'
import { formatHoldClock, formatSeconds, formatSetScore, formatTargetRange, isTimedLift } from '../../lib/timed'
import { listPriorSets } from './priorSets'
import { weightCardText } from './repRange'
import { addOptimistic, commitEdit, editingFieldFor, optimisticFields, reconcileOptimistic, settleOptimistic, withOptimistic, type EditField, type EditTarget, type Optimistic, type SetPatch } from './setEditing'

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
  weightError: string | null
  /** Queues the write; resolves false when it failed (or was refused) so optimistic values roll back. */
  onUpdateSet: (setId: string, patch: SetPatch) => Promise<boolean>
  onCompleteSet?: (setId: string) => void
  onAddSet: () => void
  /** Deletes a set from the completed-set editor (the host shows an Undo toast). */
  onDeleteSet?: (setId: string) => void
}

interface SwipeRowProps {
  enabled: boolean
  label: string
  testId: string
  onComplete: () => void
  children: ReactNode
}

function SwipeableSetRow({ enabled, label, testId, onComplete, children }: SwipeRowProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const labelRef = useRef<HTMLSpanElement>(null)
  const cbRef = useRef({ enabled, onComplete, label })
  useEffect(() => {
    cbRef.current = { enabled, onComplete, label }
  }, [enabled, onComplete, label])

  useEffect(() => {
    const host = hostRef.current
    const card = cardRef.current
    const track = trackRef.current
    if (!host || !card || !track) return

    let pid = -1
    let engaged = false
    let startX = 0
    let startY = 0
    let lastX = 0
    let lastTime = 0
    let velocityX = 0
    let distance = 0
    let armed = false
    let suppressClickUntil = 0
    let settleTimer = 0

    const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const reset = (animate: boolean) => {
      window.clearTimeout(settleTimer)
      const anim = animate && !reduced()
      card.style.transition = anim ? 'transform 180ms cubic-bezier(0.23, 1, 0.32, 1)' : 'none'
      card.style.transform = 'translate3d(0, 0, 0)'
      track.style.transition = anim ? 'opacity 160ms ease-out' : 'none'
      track.style.opacity = '0'
      track.removeAttribute('data-armed')
      if (labelRef.current) labelRef.current.textContent = ''
      settleTimer = window.setTimeout(() => {
        card.style.transition = ''
        card.style.transform = ''
        track.style.transition = ''
      }, anim ? 190 : 0)
    }

    const onDown = (e: PointerEvent) => {
      if (!cbRef.current.enabled || pid !== -1 || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable="true"]')) return
      const dialog = host.closest('dialog')
      const sheetLeft = dialog ? dialog.getBoundingClientRect().left : 0
      if (!canStartSetSwipe({ clientX: e.clientX, sheetLeft, disabled: false, hasWeight: true })) return
      if (e.pointerType === 'mouse' && !(e.target instanceof Element && e.target.closest('button, a'))) e.preventDefault()
      pid = e.pointerId
      engaged = false
      startX = lastX = e.clientX
      startY = e.clientY
      lastTime = performance.now()
      velocityX = distance = 0
      armed = false
    }

    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== pid) return
      const dx = e.clientX - startX
      if (!engaged) {
        const decision = classifySetSwipe(dx, e.clientY - startY)
        if (decision === 'pending') return
        if (decision === 'cancel') {
          pid = -1
          return
        }
        engaged = true
        window.clearTimeout(settleTimer)
        try {
          host.setPointerCapture(e.pointerId)
        } catch {
          // Synthetic pointer events may not support capture.
        }
      }

      const now = performance.now()
      velocityX = velocityX * 0.4 + ((e.clientX - lastX) / Math.max(1, now - lastTime)) * 0.6
      lastX = e.clientX
      lastTime = now

      const shifted = dampSetSwipe(Math.max(0, dx - SET_SWIPE_DEADZONE_PX))
      distance = shifted
      const nextArmed = shifted >= SET_SWIPE_THRESHOLD_PX
      if (nextArmed && !armed) hapticSelection()
      armed = nextArmed

      if (!reduced()) {
        card.style.transition = 'none'
        card.style.transform = `translate3d(${shifted.toFixed(1)}px, 0, 0)`
      }
      track.style.transition = 'none'
      track.style.opacity = Math.min(1, setSwipeProgress(shifted) * 1.15).toFixed(3)
      if (nextArmed) track.setAttribute('data-armed', 'true')
      else track.removeAttribute('data-armed')
      if (labelRef.current) labelRef.current.textContent = nextArmed ? 'Done' : cbRef.current.label
    }

    const finish = (e: PointerEvent, cancelled: boolean) => {
      if (e.pointerId !== pid) return
      const wasEngaged = engaged
      pid = -1
      engaged = false
      if (!wasEngaged) return
      suppressClickUntil = performance.now() + 320
      const commit = !cancelled && shouldCommitSetSwipe({ distance, velocityX })
      reset(true)
      if (commit) cbRef.current.onComplete()
    }

    const onUp = (e: PointerEvent) => finish(e, false)
    const onCancel = (e: PointerEvent) => finish(e, true)
    const onClickCapture = (e: MouseEvent) => {
      if (performance.now() < suppressClickUntil) {
        e.preventDefault()
        e.stopPropagation()
      }
    }

    host.addEventListener('click', onClickCapture, { capture: true })
    host.addEventListener('pointerdown', onDown)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    return () => {
      window.clearTimeout(settleTimer)
      host.removeEventListener('click', onClickCapture, { capture: true })
      host.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
    }
  }, [])

  return (
    <div ref={hostRef} data-testid={testId} className="relative overflow-hidden rounded-xl" style={{ touchAction: 'pan-y' }}>
      <div
        ref={trackRef}
        aria-hidden="true"
        data-testid={`${testId}-track`}
        className="pointer-events-none absolute inset-0 flex items-center gap-2 rounded-xl px-3.5"
        style={{ background: 'var(--progress-bg)', color: 'var(--progress-ink)', opacity: 0 }}
      >
        <svg width="16" height="16" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2.5 7.5L5.5 10.5L11.5 3.5" />
        </svg>
        <span ref={labelRef} className="t-small font-semibold" />
      </div>
      <div ref={cardRef} className="relative" style={{ willChange: 'transform' }}>
        {children}
      </div>
    </div>
  )
}

/** Connected Direction E vertical set timeline (W / 1 -> 2 -> 3 -> + Add set) with 48x48 steppers and direct numeric entry. */
export function SetTimeline({
  slot,
  exercise,
  gym,
  unit,
  sets,
  activeSetId,
  weightError,
  onUpdateSet,
  onCompleteSet,
  onAddSet,
  onDeleteSet,
}: SetTimelineProps) {
  // Which set and field is being typed into: only that row renders the input, and the commit always targets it.
  const [editing, setEditing] = useState<EditTarget | null>(null)
  const [draftText, setDraftText] = useState('')
  const [editingCompletedId, setEditingCompletedId] = useState<string | null>(null)
  // Stepper / typed values written but not yet echoed by the live query, so quick taps step from the latest value.
  const [optimistic, setOptimistic] = useState<Optimistic>(() => new Map())
  const reconciled = reconcileOptimistic(optimistic, sets)
  if (reconciled !== optimistic) setOptimistic(reconciled)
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
      updateSet(setId, { reps: elapsed })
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
  const weightCard = weightCardText(gym ? weightStepHint(exercise, gym, unit) : null, unit, exercise.equipment === 'barbell' && exercise.loadMode === 'external')

  const updateSet = (setId: string, patch: SetPatch) => {
    const fields = optimisticFields(patch)
    if (fields.length > 0) setOptimistic((o) => addOptimistic(o, setId, patch))
    void onUpdateSet(setId, patch).then((ok) => {
      if (fields.length === 0) return
      setOptimistic((o) => settleOptimistic(o, setId, fields, ok))
      if (ok) setTimeout(() => setOptimistic((o) => settleOptimistic(o, setId, fields, 'expire')), 1500)
    })
  }

  const openEditor = (setId: string, field: EditField, initial: number | null) => {
    setEditing({ setId, field })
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

  const commitEditor = () => {
    const committed = commitEdit(editing, draftText, { timed, maxWeight: MAX_LOGGABLE_WEIGHT[unit] })
    setEditing(null)
    if (committed) updateSet(committed.setId, committed.patch)
  }

  const numberedRows: { set: DraftSet; workNum: number }[] = []
  let workingCounter = 0
  for (const set of sets) {
    if (set.setType !== 'warmup') workingCounter += 1
    numberedRows.push({ set, workNum: workingCounter })
  }

  return (
    <ol className="mt-3" aria-label="Sets">
      {numberedRows.map(({ set: storedSet, workNum }) => {
        const set = withOptimistic(storedSet, optimistic)
        const editingField = editingFieldFor(editing, set.id)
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
          const sideNote = [isWarm ? 'Excluded from progression' : null, lastLabels.get(set.id) ?? null].filter(Boolean).join(' · ')
          const weightText = set.weight === null ? null : String(set.weight)
          const repsText = timed ? formatSeconds(set.reps) : String(set.reps)
          const minusIcon = (
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <path d="M3.5 9H14.5" />
            </svg>
          )
          const plusIcon = (
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <path d="M3.5 9H14.5M9 3.5V14.5" />
            </svg>
          )
          const editorKeys = (e: KeyboardEvent<HTMLInputElement>) => {
            if (e.key === 'Enter') commitEditor()
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              setEditing(null)
            }
          }
          return (
            <li key={set.id} className="pb-3">
              {/* Set type badge (tap to cycle Working / Failure / Drop / Warm-up), row title and last time */}
              <div className="flex min-h-12 items-center gap-2">
                <button
                  type="button"
                  onClick={() => updateSet(set.id, { setType: nextSetType(set.setType) })}
                  aria-label={`Set type: ${TYPE_NAME[set.setType]}. Tap to change`}
                  className="press relative -ml-2.5 grid size-12 shrink-0 place-items-center rounded-full"
                >
                  <span className="grid size-7 place-items-center rounded-full bg-canvas text-[12px] font-extrabold text-ink shadow-[inset_0_0_0_2.5px_var(--text-ink)]">
                    {badge}
                  </span>
                </button>
                <span className="t-strong whitespace-nowrap">{rowTitle}</span>
                {sideNote && <span className="ml-auto min-w-0 text-right t-small text-muted">{sideNote}</span>}
              </div>

              <SwipeableSetRow
                enabled={Boolean(onCompleteSet && !set.completed && set.weight !== null && editingField === null)}
                label="Log"
                testId="active-set-swipe-row"
                onComplete={() => onCompleteSet?.(set.id)}
              >
                <div className="lv-cards">
                  {/* Weight card: label + big number (tap to type), then − / step / + */}
                  <div className="lv-card border border-line bg-surface">
                    <div className="lv-card-top">
                      <span className="lv-card-label">{weightCard.title}</span>
                      {editingField === 'weight' ? (
                        <input
                          ref={inputRef}
                          type="text"
                          inputMode="decimal"
                          aria-label="Weight value"
                          value={draftText}
                          onChange={(e) => setDraftText(e.target.value)}
                          onBlur={commitEditor}
                          onKeyDown={editorKeys}
                          className="lv-card-num h-12"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => openEditor(set.id, 'weight', set.weight)}
                          aria-label={set.weight === null ? 'Enter weight' : `Weight: ${set.weight} ${unit}. Tap to type`}
                          data-long={weightText !== null && weightText.length >= 5 ? 'true' : undefined}
                          className={`hover-surface lv-card-num ${weightText === null ? 'lv-card-num-empty' : ''}`}
                        >
                          {weightText ?? 'Enter'}
                        </button>
                      )}
                    </div>
                    <div className="lv-card-keys">
                      <button
                        type="button"
                        disabled={set.weight !== null && set.weight <= 0}
                        onClick={() =>
                          updateSet(set.id, {
                            weight: gym
                              ? stepWeight(set.weight, -1, exercise, gym, unit, slot.incrementOverrideKg)
                              : Math.max(0, (set.weight ?? 0) - (unit === 'lb' ? 5 : 2.5)),
                          })
                        }
                        aria-label="Decrease weight"
                        className="press lv-key"
                      >
                        {minusIcon}
                      </button>
                      <span className="lv-card-step">{weightCard.step}</span>
                      <button
                        type="button"
                        onClick={() =>
                          updateSet(set.id, {
                            weight: gym
                              ? stepWeight(set.weight, 1, exercise, gym, unit, slot.incrementOverrideKg)
                              : (set.weight ?? 0) + (unit === 'lb' ? 5 : 2.5),
                          })
                        }
                        aria-label="Increase weight"
                        className="press lv-key"
                      >
                        {plusIcon}
                      </button>
                    </div>
                  </div>

                  {/* Reps (or Seconds) card */}
                  <div className="lv-card border border-line bg-surface">
                    <div className="lv-card-top">
                      <span className="lv-card-label">{timed ? 'Seconds' : 'Reps'}</span>
                      {editingField === 'reps' ? (
                        <input
                          ref={inputRef}
                          type="text"
                          inputMode="numeric"
                          aria-label={timed ? 'Seconds value' : 'Reps value'}
                          value={draftText}
                          onChange={(e) => setDraftText(e.target.value)}
                          onBlur={commitEditor}
                          onKeyDown={editorKeys}
                          className="lv-card-num h-12"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => openEditor(set.id, 'reps', set.reps)}
                          aria-label={timed ? `Seconds: ${set.reps}. Tap to type` : `Reps: ${set.reps}. Tap to type`}
                          data-long={repsText.length >= 5 ? 'true' : undefined}
                          className="hover-surface lv-card-num"
                        >
                          {repsText}
                        </button>
                      )}
                    </div>
                    <div className="lv-card-keys">
                      <button
                        type="button"
                        disabled={set.reps <= (timed ? 5 : 0)}
                        onClick={() =>
                          updateSet(set.id, {
                            reps: timed ? Math.max(5, set.reps - 5) : Math.max(0, set.reps - 1),
                          })
                        }
                        aria-label={timed ? '5 seconds fewer' : 'One rep fewer'}
                        className="press lv-key"
                      >
                        {minusIcon}
                      </button>
                      <span className="lv-card-step">{timed ? '5 sec' : '1 rep'}</span>
                      <button
                        type="button"
                        disabled={set.reps >= (timed ? 600 : 100)}
                        onClick={() =>
                          updateSet(set.id, {
                            reps: timed ? Math.min(600, set.reps + 5) : Math.min(100, set.reps + 1),
                          })
                        }
                        aria-label={timed ? '5 seconds more' : 'One rep more'}
                        className="press lv-key"
                      >
                        {plusIcon}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Inline hold timer for timed lifts only (0 px impact on rep-based lifts) */}
                {timed && (
                  <button
                    type="button"
                    aria-pressed={isHolding}
                    data-testid="hold-timer-button"
                    onClick={() => handleToggleHold(set.id)}
                    className={`press lv-key mt-2.5 flex w-full items-center justify-center gap-2 px-3 t-strong tabular-nums ${
                      isHolding ? 'track-pill-active' : ''
                    }`}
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
                )}

                {editingCompletedId === set.id && (
                  <div className="flex items-center justify-between gap-2 pt-2">
                    {onDeleteSet && sets.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(null)
                          setEditingCompletedId(null)
                          onDeleteSet(set.id)
                        }}
                        className="press hover-surface min-h-12 rounded-xl px-3 t-strong text-muted"
                      >
                        Delete set
                      </button>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      onClick={() => setEditingCompletedId(null)}
                      className="press hover-surface min-h-12 rounded-xl px-3 t-strong"
                    >
                      Done editing
                    </button>
                  </div>
                )}
              </SwipeableSetRow>

              {weightError && set.id === activeSetId && (
                <p role="alert" className="mt-2 rounded-xl border border-line-strong bg-surface-2 px-3 py-2 t-small">
                  {weightError}
                </p>
              )}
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
                      className="effort-badge ml-2 inline-flex h-5 items-center rounded-full px-2 align-middle text-[11px] font-semibold leading-none whitespace-nowrap"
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
            {/* Swipe-to-log is for the active row only: an upcoming set is never logged out of order by a stray swipe. */}
            <SwipeableSetRow
              enabled={false}
              label="Log"
              testId="upcoming-set-swipe-row"
              onComplete={() => onCompleteSet?.(set.id)}
            >
              <div className="flex min-h-7 items-center justify-between gap-2 rounded-xl bg-canvas px-1 text-muted">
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
            </SwipeableSetRow>
          </li>
        )
      })}

      <li className="grid grid-cols-[28px_1fr] items-center gap-3 pt-0.5">
        <button
          type="button"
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
