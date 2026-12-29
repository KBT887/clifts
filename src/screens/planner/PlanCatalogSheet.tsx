import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '../../components/Button'
import { EquipmentIcon } from '../../components/EquipmentIcon'
import type { RequireLegal } from '../../components/Legal'
import { Segmented } from '../../components/Segmented'
import { Sheet } from '../../components/Sheet'
import { GYM_PRESETS } from '../../data/gymPresets'
import { LIFTS } from '../../data/lifts'
import {
  MORE_PLANS,
  adaptCatalogPlan,
  estimateCatalogMinutes,
  filterCatalogPlans,
  type CatalogSwap,
  type PlanDaysFilter,
} from '../../data/morePlans'
import { formatTargetMuscles } from '../../data/muscles'
import {
  getActiveGymProfile,
  getSettings,
  listLifts,
  replacePlan,
  useLive,
  type Exercise,
  type RoutineSlot,
} from '../../db'
import { primaryEquipmentId } from '../../lib/liftEquipment'
import { DAY_NAMES } from '../../lib/week'
import { cleanHidden } from '../live/hiddenSwaps'

export interface PlanCatalogSheetProps {
  open: boolean
  onClose: () => void
  requireLegal: RequireLegal
  existingRoutineCount: number
}

const FILTER_OPTIONS: readonly [PlanDaysFilter, string][] = [
  ['all', 'All'],
  ['2-3', '2\u20133 days'],
  ['4', '4 days'],
  ['5-6', '5\u20136 days'],
]

function ChevronRight() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 text-muted"
    >
      <path d="M6 4L10 8L6 12" />
    </svg>
  )
}

function ChevronLeft() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      <path d="M10 4L6 8L10 12" />
    </svg>
  )
}

function ChevronDown({ className = '' }: { className?: string }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 text-muted ${className}`}
    >
      <path d="M4 6L8 10L12 6" />
    </svg>
  )
}

function formatScheme(slot: Pick<RoutineSlot, 'targetSets' | 'repMin' | 'repMax'>): string {
  const reps = slot.repMin === slot.repMax ? String(slot.repMin) : `${slot.repMin}\u2013${slot.repMax}`
  return `${slot.targetSets} \u00d7 ${reps}`
}

function formatSwapLine(swap: CatalogSwap, nameOf: (id: string) => string): string {
  const from = nameOf(swap.from)
  return swap.to ? `${from}, swapped for ${nameOf(swap.to)}` : `${from}, left out for this gym`
}

/** Full-screen catalog of ready-made weekly plans with day-count filters, gym-adapted preview, and clickwrap-gated apply. */
export function PlanCatalogSheet({ open, onClose, requireLegal, existingRoutineCount }: PlanCatalogSheetProps) {
  const topRef = useRef<HTMLDivElement>(null)
  const [filter, setFilter] = useState<PlanDaysFilter>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [confirmReplace, setConfirmReplace] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const activeGym = useLive(() => getActiveGymProfile().catch(() => undefined), [])
  const storedLifts = useLive(() => listLifts().catch(() => [] as Exercise[]), [])
  const hiddenSwapLifts = useLive(() => getSettings().then((s) => cleanHidden(s.hiddenSwapLifts)).catch(() => [] as string[]), [])
  const hiddenIds = useMemo(() => new Set(hiddenSwapLifts ?? []), [hiddenSwapLifts])

  const gym = activeGym ?? GYM_PRESETS[0]
  const lifts: readonly Exercise[] = storedLifts && storedLifts.length > 0 ? storedLifts : LIFTS
  const liftById = useMemo(() => new Map(lifts.map((l) => [l.id, l])), [lifts])
  const nameOf = (id: string) => liftById.get(id)?.name ?? id

  const visiblePlans = useMemo(() => filterCatalogPlans(MORE_PLANS, filter), [filter])
  const selectedPlan = useMemo(
    () => (selectedId ? MORE_PLANS.find((p) => p.id === selectedId) ?? null : null),
    [selectedId],
  )
  const adapted = useMemo(
    () => (selectedPlan ? adaptCatalogPlan(selectedPlan, gym, lifts, hiddenIds) : null),
    [selectedPlan, gym, lifts, hiddenIds],
  )

  const swapSourceByDayAndTo = useMemo(() => {
    const map = new Map<string, string>()
    if (!adapted) return map
    for (const swap of adapted.swaps) {
      if (swap.to) map.set(`${swap.dayName}::${swap.to}`, swap.from)
    }
    return map
  }, [adapted])

  // Reset scroll position when switching between list and preview.
  useEffect(() => {
    const dialog = topRef.current?.closest('dialog')
    if (dialog) dialog.scrollTop = 0
  }, [selectedId, open])

  const handleClose = () => {
    setSelectedId(null)
    setConfirmReplace(false)
    setSaveError(null)
    onClose()
  }

  const handleBackToList = () => {
    setConfirmReplace(false)
    setSaveError(null)
    setSelectedId(null)
  }

  const doUsePlan = () => {
    if (!adapted || saving) return
    const daysToSave = adapted.days
    const profile = {
      daysPerWeek: adapted.plan.daysPerWeek,
      focus: adapted.plan.focus,
      equipment: [...gym.equipmentIds],
    }
    setSaveError(null)
    requireLegal(() => {
      void (async () => {
        setSaving(true)
        setSaveError(null)
        try {
          await replacePlan(daysToSave, profile)
          setConfirmReplace(false)
          setSelectedId(null)
          onClose()
        } catch (err) {
          setSaveError(err instanceof Error ? err.message : 'The plan could not be saved. Try again.')
        } finally {
          setSaving(false)
        }
      })()
    })
  }

  const handleUsePlan = () => {
    if (!adapted || saving) return
    if (existingRoutineCount > 0 && !confirmReplace) {
      setSaveError(null)
      setConfirmReplace(true)
      return
    }
    doUsePlan()
  }

  return (
    <Sheet open={open} onClose={handleClose} title="Ready-made plans" full>
      <div
        ref={topRef}
        className="flex min-h-[calc(var(--app-h)-48px-max(8px,env(safe-area-inset-top))-max(24px,env(safe-area-inset-bottom)))] flex-col"
      >
        {!adapted ? (
          <div className="pb-6">
            <Segmented
              label="Filter plans by days per week"
              hideLabel
              track="bg-surface"
              className="mt-2"
              value={filter}
              onChange={setFilter}
              options={FILTER_OPTIONS}
            />
            <p className="mt-3 t-small text-muted">
              {visiblePlans.length} {visiblePlans.length === 1 ? 'plan' : 'plans'} {'\u00b7'} Adapted for {gym.name}
            </p>
            <ul aria-label="Ready-made plans" className="mt-3 flex flex-col gap-2.5">
              {visiblePlans.map((plan) => (
                <li key={plan.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmReplace(false)
                      setSaveError(null)
                      setSelectedId(plan.id)
                    }}
                    className="press hover-surface flex w-full items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3.5 text-left"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block t-title text-ink">{plan.name}</span>
                      <span className="mt-1 block t-small font-semibold text-muted">
                        {plan.daysPerWeek} days a week {'\u00b7'} {estimateCatalogMinutes(plan.days)}
                      </span>
                      <span className="mt-1.5 block t-body text-muted">{plan.summary}</span>
                    </span>
                    <ChevronRight />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <>
            <div className="flex-1 pb-6">
              <button
                type="button"
                onClick={handleBackToList}
                className="press hover-dim -ml-2 inline-flex min-h-12 items-center gap-1 px-2 t-strong text-muted"
              >
                <ChevronLeft />
                All plans
              </button>

              <h3 className="mt-1 t-num-l">{adapted.plan.name}</h3>
              <p className="mt-1 t-body text-muted">
                {adapted.plan.daysPerWeek} days a week {'\u00b7'} {gym.name} {'\u00b7'} {adapted.sessionMinutes}
              </p>
              <p className="mt-2 t-body">{adapted.plan.summary}</p>

              {adapted.swaps.length > 0 && (
                <details className="group mt-4 rounded-xl border border-line bg-surface px-4">
                  <summary className="press hover-dim flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-3 t-strong [&::-webkit-details-marker]:hidden">
                    <span>
                      {adapted.swaps.length} {adapted.swaps.length === 1 ? 'lift' : 'lifts'} adapted for {gym.name}
                    </span>
                    <ChevronDown className="transition-transform duration-200 ease-[var(--ease-out)] group-open:rotate-180 motion-reduce:transition-none" />
                  </summary>
                  <ul className="divide-y divide-line border-t border-line">
                    {adapted.swaps.map((swap, index) => (
                      <li key={`${swap.dayName}-${swap.from}-${swap.to ?? 'out'}-${index}`} className="py-2.5">
                        <p className="t-body">{formatSwapLine(swap, nameOf)}</p>
                        <p className="t-small text-muted">{swap.dayName}</p>
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              <div className="mt-5 flex flex-col gap-3">
                {adapted.days.map((day) => {
                  const weekday = DAY_NAMES[day.scheduleDay] ?? ''
                  const slots = [...day.slots].sort((a, b) => a.order - b.order)
                  const dayHasEquipment = slots.some((s) => primaryEquipmentId(liftById.get(s.exerciseId)) !== null)
                  return (
                    <section key={`${day.scheduleDay}-${day.name}`} className="rounded-xl border border-line bg-surface px-4 py-3.5">
                      <div className="flex items-baseline justify-between gap-3">
                        <h4 className="t-title">{day.name}</h4>
                        {weekday && <span className="shrink-0 t-small font-semibold text-muted">{weekday}</span>}
                      </div>
                      <ol className="mt-2.5 divide-y divide-line border-t border-line">
                        {slots.map((slot) => {
                          const lift = liftById.get(slot.exerciseId)
                          const equipId = primaryEquipmentId(lift)
                          const muscles = lift ? formatTargetMuscles(lift.primaryMuscles, lift.secondaryMuscles) : null
                          const swappedFrom = swapSourceByDayAndTo.get(`${day.name}::${slot.exerciseId}`)
                          return (
                            <li key={`${slot.order}-${slot.exerciseId}`} className="flex items-center justify-between gap-2.5 py-2.5 last:pb-0">
                              <span className="flex min-w-0 flex-1 items-center gap-2.5">
                                {dayHasEquipment && (
                                  <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center">
                                    {equipId ? (
                                      <EquipmentIcon id={equipId} size={28} />
                                    ) : (
                                      <span className="h-[2px] w-3 rounded-full bg-line-strong" />
                                    )}
                                  </span>
                                )}
                                <span className="min-w-0 flex-1">
                                  <span className="block t-body">{nameOf(slot.exerciseId)}</span>
                                  {muscles?.summary && <span className="block t-small text-muted">{muscles.summary}</span>}
                                  {swappedFrom && (
                                    <span className="block t-small text-muted">Swapped from {nameOf(swappedFrom)}</span>
                                  )}
                                </span>
                              </span>
                              <span className="shrink-0 whitespace-nowrap t-strong text-muted">{formatScheme(slot)}</span>
                            </li>
                          )
                        })}
                      </ol>
                    </section>
                  )
                })}
              </div>
            </div>

            <div className="sticky bottom-0 -mx-6 -mb-[max(24px,env(safe-area-inset-bottom))] border-t border-line bg-canvas px-6 pt-3 pb-[max(24px,env(safe-area-inset-bottom))]">
              <div className="flex flex-col gap-2">
                {saveError && (
                  <p role="alert" className="rounded-xl border-[1.5px] border-line-strong bg-surface px-3 py-2.5 t-small text-ink">
                    {saveError}
                  </p>
                )}
                {confirmReplace && existingRoutineCount > 0 ? (
                  <div
                    role="alert"
                    data-testid="plan-catalog-confirm-replace"
                    className="rounded-xl border-[1.5px] border-line-strong bg-surface p-3.5"
                  >
                    <p className="t-strong text-ink">
                      Replace your {existingRoutineCount} {existingRoutineCount === 1 ? 'routine' : 'routines'}? Past workouts stay.
                    </p>
                    <div className="mt-3 flex flex-col gap-2">
                      <Button disabled={saving} onClick={doUsePlan} data-testid="plan-catalog-confirm-btn">
                        {saving ? 'Saving...' : 'Replace and use plan'}
                      </Button>
                      <Button variant="quiet" disabled={saving} onClick={() => setConfirmReplace(false)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                    {existingRoutineCount > 0 && (
                      <p className="text-center t-small text-muted">
                        Replaces your current weekly schedule. Past logged workouts stay.
                      </p>
                    )}
                    <Button disabled={saving} onClick={handleUsePlan}>
                      {saving ? 'Saving...' : 'Use this plan'}
                    </Button>
                    <Button variant="quiet" disabled={saving} onClick={handleBackToList}>
                      Back to plans
                    </Button>
                  </>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </Sheet>
  )
}
