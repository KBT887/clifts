import { lazy, Suspense } from 'react'
import { formatTargetMuscles, type MuscleId } from '../data/muscles'
import { barAndPlates } from '../db/gymReads'
import type { EquipmentKind, GymProfile, LoadMode, ProgressionState } from '../db/schema'
import type { UnitSystem } from '../db/settings'
import { DEFAULT_BAR, DEFAULT_PLATES, loadBar } from '../lib/plates'
import { EASY_WEEK_REASON } from '../lib/trainingBlock'
import { displayWeightIn } from '../lib/units'
import { loadKindFor } from '../screens/today/helpers'

const LazyMiniLoad = lazy(() => import('./MiniLoad').then((m) => ({ default: m.MiniLoad })))

/** One planned lift (saved routine or first-visit sample): prescribed or light-start weight, gym-loaded glyph, and deterministic progression rationale. */
export function PlannedLiftRow({
  name,
  scheme,
  equipment,
  loadMode = 'external',
  primaryMuscles,
  secondaryMuscles,
  lastReps,
  timed = false,
  unit,
  gym,
  progression,
  starter,
  easyWeight,
  onSelect,
}: {
  name: string
  scheme: string
  equipment: EquipmentKind
  loadMode?: LoadMode
  primaryMuscles?: readonly MuscleId[]
  secondaryMuscles?: readonly MuscleId[]
  /** Reps (or seconds) of the heaviest set in the last logged session. */
  lastReps?: number
  /** Timed hold: reps are seconds. */
  timed?: boolean
  unit: UnitSystem
  gym?: GymProfile
  progression?: ProgressionState
  /** First weight and its reason (last logged session, else a light start) when there is no progression state yet. */
  starter?: { weight: number; reason: string }
  /** Overridden lightened load during a planned easy week; preserves saved progression targets. */
  easyWeight?: number
  /** Opens lift details (anatomy diagram & form cues) when tapped. */
  onSelect?: () => void
}) {
  const kind = loadKindFor(equipment)
  const weight =
    easyWeight !== undefined
      ? easyWeight
      : progression
        ? displayWeightIn(
            {
              weightKg: progression.currentTargetWeightKg,
              displayWeight: progression.currentTargetDisplayWeight,
              loggedUnit: progression.currentUnit,
            },
            unit,
          )
        : starter?.weight

  const { bar: barWeight, plates: availablePlates } = gym ? barAndPlates(gym, unit) : { bar: DEFAULT_BAR[unit], plates: DEFAULT_PLATES[unit] }
  const bar = kind === 'barbell' && weight !== undefined ? loadBar(weight, barWeight, availablePlates) : null
  const plates = bar?.loadable ? bar.perSide : []

  const unitSuffix =
    loadMode === 'bodyweight_plus_extra' && weight === 0
      ? ''
      : kind === 'dumbbell'
        ? `${unit} each`
        : loadMode === 'assisted'
          ? `${unit} assist`
          : unit

  const weightText =
    weight === undefined
      ? null
      : loadMode === 'bodyweight_plus_extra' && weight === 0
        ? 'BW'
        : loadMode === 'bodyweight_plus_extra'
          ? `+${weight}`
          : String(weight)

  const muscles = primaryMuscles && primaryMuscles.length > 0 ? formatTargetMuscles(primaryMuscles, secondaryMuscles) : null
  const repUnit = timed ? 'sec' : 'reps'
  const reason =
    easyWeight !== undefined
      ? EASY_WEEK_REASON
      : progression
        ? progression.reasonSummary
        : loadMode === 'bodyweight_plus_extra'
          ? 'Start at bodyweight (0 added)'
          : starter
            ? starter.reason
            : 'Weight is set on your first workout'

  const content = (
    <>
      <span className="v32-lift-icon" aria-hidden={kind ? undefined : 'true'}>
        {kind ? (
          <Suspense fallback={<span aria-hidden="true" className="block h-8 w-[52px] shrink-0" />}>
            <LazyMiniLoad kind={kind} plates={plates} unit={unit} weight={weight} />
          </Suspense>
        ) : (
          <span className="v32-lift-bw">BW</span>
        )}
      </span>
      <span className="v32-lift-main">
        <span className="v32-lift-name">{name}</span>
        <span className="v32-lift-sub">
          {scheme} {repUnit}
        </span>
        <span className="v32-lift-why">{reason}</span>
      </span>
      <span className="v32-lift-load">
        {weightText !== null && (
          <span className="v32-lift-weight">
            {weightText}
            {unitSuffix && ` ${unitSuffix}`}
          </span>
        )}
        {easyWeight !== undefined && loadMode === 'external' && weight !== undefined && weight > 0 ? (
          <span data-testid="lift-easy-label" className="easy-ink v32-lift-sub font-semibold">
            ~85% easy
          </span>
        ) : lastReps !== undefined ? (
          <span className="v32-lift-sub">
            Last {lastReps} {repUnit}
          </span>
        ) : null}
      </span>
    </>
  )

  return (
    <li className="v32-lift">
      {onSelect ? (
        <button
          type="button"
          onClick={onSelect}
          className="v32-lift-row press"
        >
          {content}
          <span className="sr-only">
            {muscles ? `. ${muscles.summary}. View target muscles and form cues` : '. View target muscles and form cues'}
          </span>
        </button>
      ) : (
        <div className="v32-lift-row">{content}</div>
      )}
    </li>
  )
}
