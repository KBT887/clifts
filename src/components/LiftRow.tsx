import { lazy, Suspense } from 'react'
import { MIXED_FIGURE } from '../data/bodyart'
import { cleanBodyFigure } from '../lib/bodyFigure'
import { formatTargetMuscles, type MuscleId } from '../data/muscles'
import { barAndPlates } from '../db/gymReads'
import type { EquipmentKind, GymProfile, LoadMode, ProgressionState } from '../db/schema'
import type { BodyFigure, UnitSystem } from '../db/settings'
import { DEFAULT_BAR, DEFAULT_PLATES, loadBar } from '../lib/plates'
import { EASY_WEEK_REASON } from '../lib/trainingBlock'
import { displayWeightIn } from '../lib/units'
import { loadKindFor } from '../screens/today/helpers'

const LazyBodyMap = lazy(() => import('./BodyMap').then((m) => ({ default: m.BodyMap })))
const LazyMiniLoad = lazy(() => import('./MiniLoad').then((m) => ({ default: m.MiniLoad })))

/** One planned lift (saved routine or first-visit sample): prescribed or light-start weight, gym-loaded glyph, and deterministic progression rationale. */
export function PlannedLiftRow({
  name,
  scheme,
  equipment,
  loadMode = 'external',
  primaryMuscles,
  secondaryMuscles,
  figure,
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
  /** Saved body map figure for the anatomical muscle thumbnail. */
  figure?: BodyFigure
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

  const primaryMuscle = primaryMuscles?.[0]
  const cleanFigure = figure === undefined ? undefined : cleanBodyFigure(figure)
  const thumbFigure = primaryMuscle && cleanFigure ? (cleanFigure === 'mixed' ? MIXED_FIGURE[primaryMuscle] : cleanFigure) : undefined
  const muscles = primaryMuscles && primaryMuscles.length > 0 ? formatTargetMuscles(primaryMuscles, secondaryMuscles) : null

  const content = (
    <div className="flex w-full items-start gap-3">
      {primaryMuscle && (
        <span
          aria-hidden="true"
          className="mt-0.5 block w-[68px] shrink-0 overflow-hidden rounded-lg border border-line bg-surface p-0.5"
        >
          <Suspense fallback={<span className="block aspect-[4/3] w-full rounded-[6px] bg-canvas" />}>
            <LazyBodyMap
              figure={thumbFigure}
              only={primaryMuscle}
              className="block aspect-[4/3] w-full overflow-hidden rounded-[6px] bg-canvas"
            />
          </Suspense>
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="t-title">{name}</h3>
            {muscles && (
              <p className="mt-0.5 t-small text-muted">
                <span className="font-semibold text-ink">{muscles.primary}</span>
                {muscles.secondary ? ` \u00b7 ${muscles.secondary}` : ''}
              </p>
            )}
          </div>
          {onSelect && (
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              className="mt-1 shrink-0 text-muted"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6 3.5L10.5 8L6 12.5" />
            </svg>
          )}
        </div>
        <div className="flex items-center gap-2.5">
          <span className="min-w-0 flex-1 t-strong text-muted">{scheme}</span>
          {kind && (
            <Suspense fallback={<span aria-hidden="true" className="block h-8 w-[52px] shrink-0" />}>
              <LazyMiniLoad kind={kind} plates={plates} unit={unit} weight={weight} />
            </Suspense>
          )}
          {weightText !== null && (
            <span className="flex flex-col items-end whitespace-nowrap">
              <span className="flex items-baseline gap-[3px]">
                <span className="t-num-l">{weightText}</span>
                {unitSuffix && <span className="t-small text-muted">{unitSuffix}</span>}
              </span>
              {easyWeight !== undefined && loadMode === 'external' && weight !== undefined && weight > 0 && (
                <span
                  data-testid="lift-easy-label"
                  className="easy-ink mt-0.5 text-[11px] font-semibold leading-[14px] tabular-nums"
                >
                  ~85% easy
                </span>
              )}
            </span>
          )}
        </div>
        <p className="t-small text-muted">
          {easyWeight !== undefined
            ? EASY_WEEK_REASON
            : progression
              ? progression.reasonSummary
              : loadMode === 'bodyweight_plus_extra'
                ? 'Start at bodyweight (0 added)'
                : starter
                  ? starter.reason
                  : 'Weight is set on your first workout'}
        </p>
      </div>
    </div>
  )

  return (
    <li className="border-b border-line">
      {onSelect ? (
        <button
          type="button"
          onClick={onSelect}
          aria-label={muscles ? `${name}, ${muscles.summary}. View target muscles and form cues` : `${name}. View target muscles and form cues`}
          className="press hover-dim flex min-h-12 w-full flex-col gap-1.5 py-4 text-left"
        >
          {content}
        </button>
      ) : (
        <div className="flex flex-col gap-1.5 py-4">{content}</div>
      )}
    </li>
  )
}
