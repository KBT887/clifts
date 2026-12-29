import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { EQUIPMENT, EQUIPMENT_CATEGORIES, type EquipmentCategory, type EquipmentId } from '../data/equipment'
import { MUSCLES, type MuscleId } from '../data/muscles'
import {
  createCustomLift,
  updateCustomLift,
  type CustomLiftInput,
  type EquipmentKind,
  type Exercise,
  type LoadMode,
  type ProgressionCategory,
  type TrackingMode,
} from '../db'
import { Button } from './Button'
import { EquipmentIcon } from './EquipmentIcon'
import type { RequireLegal } from './Legal'
import { Segmented } from './Segmented'
import { Sheet } from './Sheet'

export interface LiftFormProps {
  open: boolean
  onClose: () => void
  requireLegal: RequireLegal
  /** When provided, edits this custom lift instead of creating a new one. */
  lift?: Exercise | null
  draft?: Partial<CustomLiftInput>
  /** Called with the saved lift after create or update succeeds. */
  onSaved?: (lift: Exercise) => void
}

const EQUIPMENT_KINDS: readonly { value: EquipmentKind; label: string }[] = [
  { value: 'barbell', label: 'Barbell' },
  { value: 'dumbbell', label: 'Dumbbell' },
  { value: 'cable', label: 'Cable' },
  { value: 'machine', label: 'Machine' },
  { value: 'bodyweight', label: 'Bodyweight' },
]

const LOAD_MODES: readonly { value: LoadMode; label: string; hint: string }[] = [
  { value: 'external', label: 'Weight you add', hint: 'Barbell, dumbbells, cable stack or machine weight.' },
  { value: 'bodyweight_plus_extra', label: 'Bodyweight, can add weight', hint: 'Pull-ups, dips or weighted bodyweight lifts.' },
  { value: 'assisted', label: 'Machine takes weight off', hint: 'Assisted pull-up or dip machine.' },
]

const PROGRESSION_CATEGORIES: readonly { value: ProgressionCategory; label: string; hint: string }[] = [
  { value: 'lower_compound', label: 'Lower-body compound', hint: 'Squats, hinges, lunges and leg presses.' },
  { value: 'upper_compound', label: 'Upper-body compound', hint: 'Presses, rows, pull-ups and dips.' },
  { value: 'isolation', label: 'Isolation', hint: 'Single-joint work like curls, raises and extensions.' },
]

const TRACKING_MODES: readonly [TrackingMode, string][] = [
  ['reps', 'Reps'],
  ['seconds', 'Seconds'],
]

const CATEGORY_LABELS: Record<EquipmentCategory, string> = {
  free_weights: 'Free weights',
  benches_racks: 'Benches and racks',
  cables: 'Cables',
  machines: 'Machines',
}

const EQUIPMENT_NAMES = new Map<EquipmentId, string>(EQUIPMENT.map((e) => [e.id, e.name]))

/** Create or edit a custom lift. Saves locally to IndexedDB behind the legal gate. */
export function LiftForm({ open, onClose, requireLegal, lift = null, draft, onSaved }: LiftFormProps) {
  const nameId = useId()
  const muscleId = useId()
  const kindId = useId()
  const loadGroup = useId()
  const categoryGroup = useId()

  const [name, setName] = useState('')
  const [primaryMuscle, setPrimaryMuscle] = useState<MuscleId | ''>(MUSCLES[0].id)
  const [equipment, setEquipment] = useState<EquipmentKind | ''>('barbell')
  const [requiredEquipment, setRequiredEquipment] = useState<EquipmentId[]>([])
  const [loadMode, setLoadMode] = useState<LoadMode>('external')
  const [progressionCategory, setProgressionCategory] = useState<ProgressionCategory>('upper_compound')
  const [trackingMode, setTrackingMode] = useState<TrackingMode>('reps')
  const [equipOpen, setEquipOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const prevOpen = useRef(false)
  const prevLiftId = useRef<string | null>(null)

  useEffect(() => {
    const opening = open && !prevOpen.current
    const switchedLift = open && (lift?.id ?? null) !== prevLiftId.current
    if (opening || switchedLift) {
      const initial = lift ?? draft
      setName(initial?.name ?? '')
      setPrimaryMuscle(initial?.primaryMuscles?.[0] ?? (draft ? '' : MUSCLES[0].id))
      setEquipment(initial?.equipment ?? (draft ? '' : 'barbell'))
      setRequiredEquipment(initial?.requiredEquipment ?? [])
      setLoadMode(initial?.loadMode ?? 'external')
      setProgressionCategory(initial?.progressionCategory ?? 'upper_compound')
      setTrackingMode(initial?.trackingMode === 'seconds' ? 'seconds' : 'reps')
      setEquipOpen(Boolean(initial?.requiredEquipment?.length))
      setError(null)
      setSaving(false)
    }
    prevOpen.current = open
    prevLiftId.current = lift?.id ?? null
  }, [open, lift, draft])

  const toggleEquipment = (id: EquipmentId) => {
    setRequiredEquipment((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (saving) return
    if (!primaryMuscle || !equipment) return setError('Choose a muscle and equipment type for this lift.')
    setError(null)

    const prevTimed = lift?.trackingMode === 'seconds'
    const nextTimed = trackingMode === 'seconds'
    const payload: CustomLiftInput = {
      name,
      equipment,
      requiredEquipment,
      loadMode,
      progressionCategory,
      primaryMuscles: [primaryMuscle],
      trackingMode,
      ...(!lift && nextTimed ? { defaultRepRange: { min: 30, max: 60 }, defaultRestSeconds: 60 } : {}),
      ...(lift && prevTimed !== nextTimed
        ? nextTimed
          ? { defaultRepRange: { min: 30, max: 60 }, defaultRestSeconds: 60 }
          : {
              defaultRepRange: progressionCategory === 'isolation' ? { min: 10, max: 15 } : { min: 6, max: 10 },
              defaultRestSeconds: progressionCategory === 'isolation' ? 90 : 150,
            }
        : {}),
    }

    requireLegal(() => {
      void (async () => {
        setSaving(true)
        try {
          const saved = lift ? await updateCustomLift(lift.id, payload) : await createCustomLift(payload)
          onSaved?.(saved)
          onClose()
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Could not save the lift.')
        } finally {
          setSaving(false)
        }
      })()
    })
  }

  const selectedEquipSummary =
    requiredEquipment.length === 0
      ? 'None selected'
      : requiredEquipment.map((id) => EQUIPMENT_NAMES.get(id) ?? id).join(', ')

  return (
    <Sheet open={open} onClose={onClose} title={lift ? 'Edit lift' : 'New lift'} full>
      <form onSubmit={handleSubmit} noValidate className="mt-4 flex flex-col gap-5 pb-6">
        <div>
          <label htmlFor={nameId} className="block t-strong">
            Name
          </label>
          <input
            id={nameId}
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Landmine press"
            autoComplete="off"
            className="mt-2 h-12 w-full rounded-xl border-[1.5px] border-line-strong bg-surface px-3 t-body text-ink placeholder:text-muted"
          />
        </div>

        <div>
          <label htmlFor={muscleId} className="block t-strong">
            Primary muscle
          </label>
          <select
            id={muscleId}
            value={primaryMuscle}
            onChange={(e) => setPrimaryMuscle(e.target.value as MuscleId)}
            className="mt-2 h-12 w-full rounded-xl border-[1.5px] border-line-strong bg-surface px-3 t-body text-ink"
          >
            {!primaryMuscle && <option value="">Choose a muscle</option>}
            {MUSCLES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor={kindId} className="block t-strong">
            Equipment kind
          </label>
          <select
            id={kindId}
            value={equipment}
            onChange={(e) => setEquipment(e.target.value as EquipmentKind)}
            className="mt-2 h-12 w-full rounded-xl border-[1.5px] border-line-strong bg-surface px-3 t-body text-ink"
          >
            {!equipment && <option value="">Choose equipment</option>}
            {EQUIPMENT_KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <Segmented
            label="Track by"
            value={trackingMode}
            options={TRACKING_MODES}
            onChange={setTrackingMode}
            track="bg-surface"
            className=""
          />
          {trackingMode === 'seconds' && (
            <p className="mt-1.5 t-small text-muted">Defaults to 30–60s holds with an inline hold timer.</p>
          )}
        </div>

        <fieldset>
          <legend className="t-strong">How it is loaded</legend>
          <div className="mt-2 flex flex-col gap-2">
            {LOAD_MODES.map((opt) => {
              const checked = loadMode === opt.value
              return (
                <label
                  key={opt.value}
                  className={`flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border-[1.5px] p-3 ${
                    checked ? 'border-ink bg-surface-2' : 'border-line bg-surface'
                  }`}
                >
                  <input
                    type="radio"
                    name={loadGroup}
                    value={opt.value}
                    checked={checked}
                    onChange={() => setLoadMode(opt.value)}
                    className="mt-0.5 size-5 shrink-0 accent-[var(--text-ink)]"
                  />
                  <span className="min-w-0">
                    <span className="block t-strong">{opt.label}</span>
                    <span className="block t-small text-muted">{opt.hint}</span>
                  </span>
                </label>
              )
            })}
          </div>
        </fieldset>

        <fieldset>
          <legend className="t-strong">Progression category</legend>
          <div className="mt-2 flex flex-col gap-2">
            {PROGRESSION_CATEGORIES.map((opt) => {
              const checked = progressionCategory === opt.value
              return (
                <label
                  key={opt.value}
                  className={`flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border-[1.5px] p-3 ${
                    checked ? 'border-ink bg-surface-2' : 'border-line bg-surface'
                  }`}
                >
                  <input
                    type="radio"
                    name={categoryGroup}
                    value={opt.value}
                    checked={checked}
                    onChange={() => setProgressionCategory(opt.value)}
                    className="mt-0.5 size-5 shrink-0 accent-[var(--text-ink)]"
                  />
                  <span className="min-w-0">
                    <span className="block t-strong">{opt.label}</span>
                    <span className="block t-small text-muted">{opt.hint}</span>
                  </span>
                </label>
              )
            })}
          </div>
        </fieldset>

        <fieldset>
          <legend className="t-strong">Equipment needed (optional)</legend>
          <p className="mt-1 t-small text-muted">Leave blank if this lift needs no gear.</p>
          <button
            type="button"
            aria-expanded={equipOpen}
            onClick={() => setEquipOpen((v) => !v)}
            className="press hover-surface mt-2 flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border-[1.5px] border-line-strong bg-surface px-3.5 py-2.5 text-left"
          >
            <span className="min-w-0 flex-1">
              <span className="block t-strong">
                {requiredEquipment.length === 0 ? 'Choose equipment' : `${requiredEquipment.length} selected`}
              </span>
              <span className="block truncate t-small text-muted">{selectedEquipSummary}</span>
            </span>
            <svg
              width="18"
              height="18"
              viewBox="0 0 18 18"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={`shrink-0 text-muted transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${equipOpen ? 'rotate-180' : ''}`}
            >
              <path d="M4.5 6.75L9 11.25L13.5 6.75" />
            </svg>
          </button>

          {equipOpen && (
            <div className="mt-3 flex flex-col gap-4 rounded-xl border border-line bg-surface p-3">
              {EQUIPMENT_CATEGORIES.map((cat) => {
                const items = EQUIPMENT.filter((item) => item.category === cat.id)
                return (
                  <div key={cat.id}>
                    <h3 className="t-small font-semibold text-muted">{CATEGORY_LABELS[cat.id]}</h3>
                    <div className="mt-1.5 flex flex-col gap-1">
                      {items.map((item) => {
                        const checked = requiredEquipment.includes(item.id)
                        return (
                          <label
                            key={item.id}
                            className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-2.5 ${
                              checked ? 'bg-surface-2' : 'hover-surface'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleEquipment(item.id)}
                              className="size-5 shrink-0 accent-[var(--text-ink)]"
                            />
                            <span className={`shrink-0 transition-opacity duration-150 ${checked ? 'opacity-100' : 'opacity-70'}`}>
                              <EquipmentIcon id={item.id} size={28} />
                            </span>
                            <span className="t-body">{item.name}</span>
                          </label>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </fieldset>

        {error && (
          <p role="alert" className="rounded-xl border-[1.5px] border-ink bg-surface-2 px-3.5 py-2.5 t-strong text-ink">
            {error}
          </p>
        )}

        <div className="flex flex-col gap-2 pt-1">
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving...' : lift ? 'Save changes' : 'Save lift'}
          </Button>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Sheet>
  )
}
