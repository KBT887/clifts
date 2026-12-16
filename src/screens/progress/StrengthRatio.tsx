import { useState } from 'react'
import { useLive } from '../../db'
import { bodyValueIn, latestBodyEntry, shortDate } from '../../db/bodyLog'
import type { Exercise } from '../../db/schema'
import { isTimedLift } from '../../lib/timed'
import type { Unit } from '../../lib/units'
import { bodyWeightAgeDays, strengthRatio } from './ratioMath'

const STALE_DAYS = 90

/** A lift's best e1RM next to the person's own body weight, with the next round mark. No scales, labels or comparisons. */
export function StrengthRatio({ lift, e1rm, unit }: { lift: Pick<Exercise, 'loadMode' | 'equipment' | 'trackingMode'>; e1rm: number | undefined; unit: Unit }) {
  const [now] = useState(() => Date.now())
  const latestLoad = useLive(() => latestBodyEntry('weight').then((entry) => ({ entry: entry ?? null })), [])
  if (lift.loadMode !== 'external' || isTimedLift(lift) || !latestLoad) return null

  const latest = latestLoad.entry
  if (!latest) return <p className="v32-ratio mt-0 t-small text-muted" data-testid="strength-ratio">Log your body weight on the Body tab to see this lift next to it.</p>

  const body = bodyValueIn(latest, unit)
  const result = strengthRatio({ e1rm, unit, bodyWeight: body, bodyUnit: unit })
  if (!result) return null
  // Dumbbell loads are logged per hand, so the number is never doubled.
  const each = lift.equipment === 'dumbbell' ? ' each hand' : ''

  return (
    <div className="v32-ratio" data-testid="strength-ratio">
      <p className="v32-record">{result.ratio}x body weight</p>
      <p className="mt-1 t-small text-muted">Best estimated one-rep max, {e1rm} {unit}{each}, next to your {body} {unit} body weight.</p>
      {result.next && <p className="mt-2 t-strong">Next mark: {result.next.mark}x, which is {result.next.weight} {unit}{each}.</p>}
      {bodyWeightAgeDays(latest.date, now) > STALE_DAYS && <p className="mt-1 t-small text-muted">Body weight from {shortDate(latest.date)}</p>}
    </div>
  )
}
