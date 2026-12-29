import { useState } from 'react'
import { getActiveGymProfile, getSettings, listRoutines, useLive, type Exercise } from '../../db'
import { sortedDumbbells } from '../../lib/progressionCore'
import type { Unit } from '../../lib/units'
import { regions } from './guide'
import { plannedRegions, prep, startingBell } from './training'

const field = 'min-h-12 rounded-xl border border-line bg-surface px-2 text-ink'

function StartingWeight() {
  const gym = useLive(getActiveGymProfile)
  const settings = useLive(() => getSettings())
  const [unit, setUnit] = useState<Unit>()
  const [tried, setTried] = useState('')
  const [effort, setEffort] = useState('')
  const u = unit ?? settings?.unitSystem ?? 'lb'
  const rack = gym?.equipmentIds.includes('dumbbells') ? sortedDumbbells(gym, u) : []
  const bell = startingBell(rack, Number(tried), effort === 'steady')
  return (
    <details className="border-b border-line">
      <summary className="min-h-12 cursor-pointer py-3 t-strong">Find a starting dumbbell weight</summary>
      <p className="t-small">For one exercise, practise unloaded first. If comfortable, try a light weight you can control. Stop if it hurts.</p>
      <div className="my-2 flex gap-2">
        <select aria-label="Weight tried per dumbbell" className={field + ' min-w-0 flex-1'} value={tried}
          onChange={e => { setTried(e.target.value); setEffort('') }}>
          <option value="">Weight tried</option>
          {rack.map(w => <option key={w} value={w}>{w} {u} each</option>)}
        </select>
        <select className={field} aria-label="Dumbbell units" value={u}
          onChange={e => { setUnit(e.target.value as Unit); setTried(''); setEffort('') }}>
          <option>lb</option><option>kg</option>
        </select>
      </div>
      <p className="t-small text-muted">{rack.length ? 'Using the rack at ' + gym?.name + '.' : 'Add dumbbells and rack weights to your gym to get a suggestion.'}</p>
      {tried && <select aria-label="How did the set feel?" className={field + ' my-2 w-full'} value={effort} onChange={e => setEffort(e.target.value)}>
        <option value="">How did the set feel?</option>
        <option value="steady">12–15 controlled reps</option>
        <option value="heavy">Too heavy or losing form</option>
        <option value="pain">Pain or discomfort</option>
      </select>}
      {effort && <p role="status" className="mb-2 t-strong">{effort === 'pain' ? 'Stop and get advice from a qualified professional.' :
        bell ? 'Try ' + bell + ' ' + u + ' per dumbbell. Check your form again.' : 'Practise without weights or find a lighter pair.'}</p>}
      <a className="inline-flex min-h-11 items-center t-small underline" href="https://www.mayoclinic.org/healthy-lifestyle/fitness/in-depth/weight-training/art-20045842" target="_blank" rel="noreferrer">Mayo Clinic weight training guide</a>
    </details>
  )
}

export default function TrainingPrep({ region, lifts }: { region: number; lifts: Exercise[] }) {
  const routines = useLive(() => listRoutines())
  const [target, setTarget] = useState('')
  const scheduled = (routines ?? []).filter(r => r.scheduleDays.length && r.slots.length)
  const routine = scheduled.find(r => r.id === target)
  const ids = routine ? plannedRegions(routine, lifts) : [region]
  return (
    <>
      <details className="border-b border-line">
        <summary className="min-h-12 cursor-pointer py-3 t-strong">Warm-up and stretches</summary>
        <select aria-label="Prepare for" value={target} className={field + ' w-full'} onChange={e => setTarget(e.target.value)}>
          <option value="">{regions[region][1]}</option>
          {scheduled.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        <h3 className="mt-3 t-strong">Before lifting</h3>
        <p className="t-small text-muted">Walk or cycle easily for 5–10 minutes, then rehearse each movement without weights.</p>
        {ids.map(id => <p className="mt-2 t-body" key={id}><strong>{regions[id][1]}</strong> · {prep[id][0]}</p>)}
        <h3 className="mt-3 t-strong">After lifting</h3>
        <p className="t-small text-muted">Cool down gradually. While warm, hold each side for 10–30 seconds. Breathe normally and stop before pain.</p>
        {ids.map(id => <p className="mt-2 t-body" key={id}><strong>{regions[id][1]}</strong> · {prep[id][1]}</p>)}
        <a className="inline-flex min-h-11 items-center t-small underline" target="_blank" rel="noreferrer"
          href="https://www.heart.org/en/healthy-living/exercise-and-physical-activity/fitness-basics/warm-up-cool-down">American Heart Association guidance</a>
      </details>
      <StartingWeight />
    </>
  )
}
