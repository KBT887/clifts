import type { BodyFigure } from '../db'
import { MIXED_FIGURE } from '../data/bodyart'
import { MUSCLES, type MuscleId } from '../data/muscles'
import { cleanBodyFigure } from '../lib/bodyFigure'
import type { MuscleVolume } from '../lib/volume'
import { BodyMap, type Figure } from './BodyMap'

export interface MusclePickerProps {
  selected: readonly MuscleId[]
  onToggle: (muscle: MuscleId) => void
  /** When given, each tile shows that muscle's weekly working sets as done / target. */
  volume?: readonly MuscleVolume[]
  /** Which body the tiles draw. Undefined while settings load (tiles stay empty boxes). */
  figure: BodyFigure | undefined
}

const sets = (n: number) => String(Math.round(n * 10) / 10)

const tileFigure = (figure: BodyFigure | undefined, muscle: MuscleId): Figure | undefined => {
  if (figure === undefined) return undefined
  const clean = cleanBodyFigure(figure)
  return clean === 'mixed' ? MIXED_FIGURE[muscle] : clean
}

/** 3-column grid of muscle tiles (anatomical crop, name, sets). Each tile is a toggle button of at least 48 x 48 px. */
export function MusclePicker({ selected, onToggle, volume, figure }: MusclePickerProps) {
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
              className={`press flex h-full w-full flex-col items-center gap-1 rounded-xl border-[1.5px] bg-surface p-1 pb-2 ${on ? 'border-ink' : 'border-line'}`}
              style={on ? { boxShadow: 'inset 0 0 0 1.5px var(--text-ink)' } : undefined}
            >
              {/* A framed window, so the crop edge reads as framing, not as a cut. */}
              <BodyMap figure={tileFigure(figure, id)} only={id} className="block aspect-[4/3] w-full overflow-hidden rounded-[9px] bg-canvas" />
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
