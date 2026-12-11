import { MUSCLES, type MuscleId } from '../data/muscles'
import { BODY_MUSCLES } from '../data/bodymap'
import type { MuscleVolume } from '../lib/volume'
import { BodyMap } from './BodyMap'

export interface MusclePickerProps {
  selected: readonly MuscleId[]
  onToggle: (muscle: MuscleId) => void
  /** When given, each tile shows that muscle's weekly working sets as done / target. */
  volume?: readonly MuscleVolume[]
}

const sets = (n: number) => String(Math.round(n * 10) / 10)

/** 3-column grid of muscle tiles (small silhouette, name, sets). Each tile is a toggle button of at least 48 x 48 px. */
export function MusclePicker({ selected, onToggle, volume }: MusclePickerProps) {
  return (
    <ul className="grid grid-cols-3 gap-2">
      {MUSCLES.map(({ id, name }) => {
        const on = selected.includes(id)
        const v = volume?.find((x) => x.muscle === id)
        return (
          <li key={id}>
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(id)}
              className={`press flex h-full min-h-[132px] w-full flex-col items-center gap-1 rounded-xl border-[1.5px] bg-surface px-1 pt-2 pb-2 ${on ? 'border-ink' : 'border-line'}`}
              style={on ? { boxShadow: 'inset 0 0 0 1.5px var(--text-ink)' } : undefined}
            >
              <BodyMap view={BODY_MUSCLES.front[id] ? 'front' : 'back'} only={id} className="size-16" />
              <span className={`t-small ${on ? 'font-bold' : ''}`}>{name}</span>
              {v && (
                <span className="t-num-m" aria-label={`${sets(v.done)} of ${sets(v.target)} sets`}>
                  {sets(v.done)}/{sets(v.target)}
                </span>
              )}
            </button>
          </li>
        )
      })}
    </ul>
  )
}
