import { formatSets } from '../lib/formatSets'

/** Weekly working sets, done / target. Uses Competition Emerald fill inside a recessed machined well. */
export function VolumeBar({ done, target }: { done: number; target: number }) {
  const ratio = target > 0 ? Math.min(done / target, 1) : 0
  return (
    <span className="recessed-well relative block h-2 w-16 shrink-0 min-[400px]:w-24 overflow-hidden rounded-full" aria-hidden="true">
      <span className="absolute inset-y-0 left-0 w-full origin-left rounded-full bg-progress" style={{ transform: `scaleX(${ratio})` }} />
    </span>
  )
}

export function MuscleRow({ muscle, done, target }: { muscle: string; done: number; target: number }) {
  return (
    <li className="flex min-h-14 items-center gap-3 border-b border-line py-2">
      <span className="min-w-0 flex-1 t-strong">{muscle}</span>
      <VolumeBar done={done} target={target} />
      <span className="min-w-11 shrink-0 text-right whitespace-nowrap t-num-m" aria-label={`${formatSets(done)} of ${formatSets(target)} sets`}>
        {formatSets(done)}/{formatSets(target)}
      </span>
    </li>
  )
}
