import { barAndPlates, type EquipmentKind, type GymProfile, type LoadMode, type ProgressionState, type UnitSystem } from '../db'
import type { SampleLift } from '../data/sample'
import { DEFAULT_BAR, DEFAULT_PLATES, loadBar } from '../lib/plates'
import { displayWeightIn } from '../lib/units'
import { loadKindFor } from '../screens/today/helpers'
import { MiniLoad } from './MiniLoad'

/** One sample lift: name, set scheme, gym-loaded glyph, working weight and the progression note. */
export function LiftRow({ lift, unit, gym }: { lift: SampleLift; unit: UnitSystem; gym?: GymProfile }) {
  const load = lift.load[unit]
  const { bar: barWeight, plates: availablePlates } = gym ? barAndPlates(gym, unit) : { bar: DEFAULT_BAR[unit], plates: DEFAULT_PLATES[unit] }
  const bar = lift.kind === 'barbell' ? loadBar(load.weight, barWeight, availablePlates) : null
  const plates = bar?.loadable ? bar.perSide : []
  return (
    <li className="flex flex-col gap-1.5 border-b border-line py-4">
      <h3 className="t-title">{lift.name}</h3>
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1 t-strong text-muted">{lift.scheme}</span>
        <MiniLoad kind={lift.kind} plates={plates} unit={unit} weight={load.weight} />
        <span className="flex items-baseline gap-[3px] whitespace-nowrap">
          <span className="t-num-l">{load.weight}</span>
          <span className="t-small text-muted">{lift.kind === 'dumbbell' ? `${unit} each` : unit}</span>
        </span>
      </div>
      <p className="t-small text-muted">{load.note}</p>
    </li>
  )
}

/** One lift from a saved routine: live prescribed weight, gym-loaded glyph, and deterministic progression rationale. */
export function PlannedLiftRow({
  name,
  scheme,
  equipment,
  loadMode = 'external',
  unit,
  gym,
  progression,
}: {
  name: string
  scheme: string
  equipment: EquipmentKind
  loadMode?: LoadMode
  unit: UnitSystem
  gym?: GymProfile
  progression?: ProgressionState
}) {
  const kind = loadKindFor(equipment)
  const weight = progression
    ? displayWeightIn(
        {
          weightKg: progression.currentTargetWeightKg,
          displayWeight: progression.currentTargetDisplayWeight,
          loggedUnit: progression.currentUnit,
        },
        unit,
      )
    : undefined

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

  return (
    <li className="flex flex-col gap-1.5 border-b border-line py-4">
      <h3 className="t-title">{name}</h3>
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1 t-strong text-muted">{scheme}</span>
        {kind && <MiniLoad kind={kind} plates={plates} unit={unit} weight={weight} />}
        {weightText !== null && (
          <span className="flex items-baseline gap-[3px] whitespace-nowrap">
            <span className="t-num-l">{weightText}</span>
            {unitSuffix && <span className="t-small text-muted">{unitSuffix}</span>}
          </span>
        )}
      </div>
      <p className="t-small text-muted">
        {progression ? progression.reasonSummary : loadMode === 'bodyweight_plus_extra' ? 'Start at bodyweight (0 added)' : 'Weight is set on your first workout'}
      </p>
    </li>
  )
}
