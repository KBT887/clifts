import type { UnitSystem } from '../db'
import type { SampleLift } from '../data/sample'
import { DEFAULT_BAR, DEFAULT_PLATES, loadBar } from '../lib/plates'
import { MiniLoad } from './MiniLoad'

/** One planned lift: name, set scheme, load glyph, working weight and the progression note. */
export function LiftRow({ lift, unit }: { lift: SampleLift; unit: UnitSystem }) {
  const load = lift.load[unit]
  const bar = lift.kind === 'barbell' ? loadBar(load.weight, DEFAULT_BAR[unit], DEFAULT_PLATES[unit]) : null
  const plates = bar?.loadable ? bar.perSide : []
  return (
    <li className="flex flex-col gap-1.5 border-b border-line py-4">
      <h3 className="t-title">{lift.name}</h3>
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1 t-strong text-muted">{lift.scheme}</span>
        <MiniLoad kind={lift.kind} plates={plates} unit={unit} />
        <span className="flex items-baseline gap-[3px] whitespace-nowrap">
          <span className="t-num-l">{load.weight}</span>
          <span className="t-small text-muted">{lift.kind === 'dumbbell' ? `${unit} each` : unit}</span>
        </span>
      </div>
      <p className="t-small text-muted">{load.note}</p>
    </li>
  )
}
