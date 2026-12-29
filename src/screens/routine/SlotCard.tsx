import type { EquipmentId } from '../../data/equipment'
import type { RoutineSlot } from '../../db'
import { EquipmentIcon } from '../../components/EquipmentIcon'
import { Stepper } from '../../components/Stepper'
import { formatTargetRange } from '../../lib/timed'

export interface DraftSlot extends RoutineSlot {
  uid: string
}

const REP_PRESETS: readonly [number, number][] = [
  [5, 8],
  [6, 10],
  [8, 12],
  [10, 15],
  [12, 15],
]

const SECONDS_PRESETS: readonly [number, number][] = [
  [20, 30],
  [30, 45],
  [30, 60],
  [45, 60],
  [60, 90],
]

function formatRest(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export interface SlotCardProps {
  slot: DraftSlot
  index: number
  total: number
  name: string
  timed?: boolean
  equipmentId?: EquipmentId | null
  supersetLabel?: string | null
  pairAction?: 'pair' | 'unpair' | null
  nextName?: string
  onTogglePair?: () => void
  onChange: (patch: Partial<RoutineSlot>) => void
  onMoveUp: () => void
  onMoveDown: () => void
  onRemove: () => void
}

/** One lift inside the routine editor: reorder/remove, working sets, rep range, rest and optional 2-lift superset link. */
export function SlotCard({
  slot,
  index,
  total,
  name,
  timed = false,
  equipmentId,
  supersetLabel,
  pairAction,
  nextName,
  onTogglePair,
  onChange,
  onMoveUp,
  onMoveDown,
  onRemove,
}: SlotCardProps) {
  const isPaired = Boolean(supersetLabel)
  const itemClass = isPaired
    ? `border-l-2 border-line-strong pl-2.5${pairAction === 'unpair' ? '' : ' mb-3 last:mb-0'}`
    : pairAction === 'pair'
      ? ''
      : 'mb-3 last:mb-0'

  return (
    <li className={itemClass} aria-label={name}>
      <div className="@container rounded-xl border border-line bg-surface p-3.5">
        <div className="flex flex-col gap-1.5 @[304px]:flex-row @[304px]:items-start @[304px]:justify-between @[304px]:gap-2">
          <div className="flex min-w-0 flex-1 items-start gap-2 pt-1">
            {equipmentId && (
              <span className="shrink-0">
                <EquipmentIcon id={equipmentId} size={30} />
              </span>
            )}
            <div className="flex min-w-0 flex-1 items-baseline gap-1.5">
              {supersetLabel ? (
                <span
                  data-testid="slot-superset-badge"
                  className="inline-flex h-6 shrink-0 items-center rounded-md bg-ink px-1.5 t-tab font-extrabold leading-none text-on-ink"
                >
                  {supersetLabel}
                </span>
              ) : (
                <span className="shrink-0 t-small text-muted">{index + 1}.</span>
              )}
              <h4 className="min-w-0 flex-1 break-words t-strong">{name}</h4>
            </div>
          </div>
          <div className="flex shrink-0 items-center justify-between @[304px]:justify-end @[304px]:-mr-1.5">
            <div className="flex items-center">
              <button
                type="button"
                onClick={onMoveUp}
                disabled={index === 0}
                aria-label={`Move ${name} up`}
                className="press hover-surface grid size-11 place-items-center rounded-xl disabled:opacity-30"
              >
                <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 14V4M4.5 8.5L9 4L13.5 8.5" />
                </svg>
              </button>
              <button
                type="button"
                onClick={onMoveDown}
                disabled={index === total - 1}
                aria-label={`Move ${name} down`}
                className="press hover-surface grid size-11 place-items-center rounded-xl disabled:opacity-30"
              >
                <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 4V14M4.5 9.5L9 14L13.5 9.5" />
                </svg>
              </button>
            </div>
            <div className="ml-2 border-l border-line pl-2">
              <button
                type="button"
                onClick={onRemove}
                aria-label={`Remove ${name}`}
                className="press hover-surface grid size-11 place-items-center rounded-xl text-muted"
              >
                <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M4.5 4.5L13.5 13.5M13.5 4.5L4.5 13.5" />
                </svg>
              </button>
            </div>
          </div>
        </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <span className="t-strong">Working sets</span>
        <Stepper value={slot.targetSets} min={1} max={10} label="Working sets" onChange={(targetSets) => onChange({ targetSets })} />
      </div>

      <div className="mt-3 border-t border-line pt-3">
        <div className="flex items-baseline justify-between gap-2">
          <span className="t-strong">{timed ? 'Hold time' : 'Rep range'}</span>
          <span className="t-small text-muted tabular-nums">
            {timed
              ? formatTargetRange(slot.repMin, slot.repMax, true)
              : slot.repMin === slot.repMax
                ? `${slot.repMin} reps`
                : `${slot.repMin}-${slot.repMax} reps`}
          </span>
        </div>
        <div role="group" aria-label={timed ? 'Hold time quick picks' : 'Rep range quick picks'} className="mt-2 flex flex-wrap gap-1.5">
          {(timed ? SECONDS_PRESETS : REP_PRESETS).map(([min, max]) => {
            const active = slot.repMin === min && slot.repMax === max
            return (
              <button
                key={`${min}-${max}`}
                type="button"
                aria-pressed={active}
                onClick={() => onChange({ repMin: min, repMax: max })}
                className={`press min-h-12 min-w-[54px] flex-1 rounded-xl border-[1.5px] px-2 t-small font-semibold whitespace-nowrap tabular-nums ${
                  active ? 'border-ink bg-ink text-on-ink' : 'border-line bg-canvas text-muted hover-surface'
                }`}
              >
                {timed ? `${min}–${max}s` : `${min}-${max}`}
              </button>
            )
          })}
        </div>
        <div className="mt-2.5 grid grid-cols-1 gap-2.5 @[304px]:grid-cols-2">
          <div className="flex flex-col gap-1">
            <span className="t-small text-muted">{timed ? 'Min sec' : 'Min reps'}</span>
            <Stepper
              value={slot.repMin}
              min={timed ? 5 : 1}
              max={timed ? 600 : 50}
              step={timed ? 5 : 1}
              label={timed ? 'Min sec' : 'Min reps'}
              format={timed ? (v) => `${v}s` : undefined}
              className="w-full"
              onChange={(repMin) => onChange({ repMin, repMax: Math.max(repMin, slot.repMax) })}
            />
          </div>
          <div className="flex flex-col gap-1">
            <span className="t-small text-muted">{timed ? 'Max sec' : 'Max reps'}</span>
            <Stepper
              value={slot.repMax}
              min={timed ? 5 : 1}
              max={timed ? 600 : 50}
              step={timed ? 5 : 1}
              label={timed ? 'Max sec' : 'Max reps'}
              format={timed ? (v) => `${v}s` : undefined}
              className="w-full"
              onChange={(repMax) => onChange({ repMax, repMin: Math.min(repMax, slot.repMin) })}
            />
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <span className="t-strong">Rest</span>
        <Stepper value={slot.restSeconds} min={0} max={600} step={15} label="Rest" format={formatRest} onChange={(restSeconds) => onChange({ restSeconds })} />
      </div>
      </div>

      {pairAction && onTogglePair && (
        <div className="flex items-center justify-between gap-2 py-1">
          {pairAction === 'unpair' ? (
            <>
              <span className="min-w-0 truncate pl-1 t-small text-muted">Alternate sets · rest after pair</span>
              <button
                type="button"
                onClick={onTogglePair}
                aria-label={`Unpair ${supersetLabel ?? ''} ${name} and ${nextName ?? 'next lift'}`.replace(/\s+/g, ' ').trim()}
                className="press hover-surface inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-xl px-3 t-small font-semibold text-ink"
              >
                <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 5H5a3 3 0 000 6h1M10 5h1a3 3 0 010 6h-1" />
                </svg>
                <span>Unpair</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onTogglePair}
              aria-label={`Pair with next: ${name} and ${nextName ?? 'next lift'}`}
              className="press hover-surface inline-flex min-h-12 items-center gap-1.5 rounded-xl px-3 t-small font-semibold text-muted"
            >
              <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6.5 5H5a3 3 0 000 6h1.5M9.5 5H11a3 3 0 010 6H9.5M5.5 8h5" />
              </svg>
              <span>Pair with next</span>
            </button>
          )}
        </div>
      )}
    </li>
  )
}
