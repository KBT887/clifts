import { formatSets } from '../lib/formatSets'

/** Weekly working sets, done / target. Uses the full One sweep progress gradient left to right (never a slice). */
export function VolumeBar({ done, target }: { done: number; target: number }) {
  const ratio = target > 0 ? Math.min(done / target, 1) : 0
  return (
    <span className="relative block h-2 w-24 shrink-0 overflow-hidden rounded bg-line" aria-hidden="true">
      <span className="absolute inset-y-0 left-0 w-full origin-left rounded bg-sweep" style={{ transform: `scaleX(${ratio})` }} />
    </span>
  )
}

export function MuscleRow({ muscle, done, target }: { muscle: string; done: number; target: number }) {
  return (
    <li className="flex h-[52px] items-center gap-3 border-b border-line">
      <span className="min-w-0 flex-1 t-strong">{muscle}</span>
      <VolumeBar done={done} target={target} />
      <span className="w-11 text-right t-num-m" aria-label={`${formatSets(done)} of ${formatSets(target)} sets`}>
        {formatSets(done)}/{formatSets(target)}
      </span>
    </li>
  )
}
