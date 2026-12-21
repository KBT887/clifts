import type { DraftSet } from '../../db'

export type EditField = 'reps' | 'weight'
export type SetPatch = Partial<Pick<DraftSet, 'weight' | 'reps' | 'setType'>>

/** The one number being typed into: which set and which field. Only that set's row renders the input. */
export interface EditTarget {
  setId: string
  field: EditField
}

/** The field being typed into on `setId`, or null when that row is not the one being edited. */
export function editingFieldFor(target: EditTarget | null, setId: string): EditField | null {
  return target && target.setId === setId ? target.field : null
}

export interface ParseOptions {
  timed: boolean
  maxWeight: number
}

/** Typed text -> patch for the field, or null to leave the set as it was (not a number). */
export function parseDraftField(field: EditField, text: string, { timed, maxWeight }: ParseOptions): SetPatch | null {
  const trimmed = text.trim()
  if (field === 'reps') {
    if (trimmed === '') return null
    const n = Number(trimmed)
    if (!Number.isFinite(n) || n < 0) return null
    return { reps: timed ? Math.min(600, Math.max(1, Math.round(n))) : Math.min(100, Math.round(n)) }
  }
  if (trimmed === '') return { weight: null }
  const n = Number(trimmed.replace(',', '.'))
  if (!Number.isFinite(n) || n < 0) return null
  return { weight: Math.min(maxWeight, Math.round(n * 100) / 100) }
}

/** Commits the open editor: the patch always goes to the set being edited, never to another row. */
export function commitEdit(target: EditTarget | null, text: string, opts: ParseOptions): { setId: string; patch: SetPatch } | null {
  if (!target) return null
  const patch = parseDraftField(target.field, text, opts)
  return patch ? { setId: target.setId, patch } : null
}

/**
 * Values a stepper tap or typed edit wrote but the live query has not echoed yet, keyed by set id and field,
 * with how many of those writes are still queued. An entry is only dropped once its writes have drained, so
 * quick + then - never shows an intermediate stored value or steps from it.
 */
export type Optimistic = ReadonlyMap<string, { value: number | null; pending: number }>

const FIELDS: readonly EditField[] = ['weight', 'reps']
const key = (setId: string, field: EditField) => `${setId} ${field}`

/** The fields of a patch that get an optimistic value. */
export const optimisticFields = (patch: SetPatch): EditField[] => FIELDS.filter((f) => patch[f] !== undefined)

/** The set with any optimistic weight / reps applied, so back-to-back taps step from the latest value. */
export function withOptimistic(set: DraftSet, optimistic: Optimistic): DraftSet {
  if (optimistic.size === 0) return set
  const w = optimistic.get(key(set.id, 'weight'))
  const r = optimistic.get(key(set.id, 'reps'))
  return w || r ? { ...set, ...(w ? { weight: w.value } : {}), ...(r ? { reps: r.value ?? set.reps } : {}) } : set
}

/** Records a queued write's values on top of any earlier optimistic value for that set. */
export function addOptimistic(optimistic: Optimistic, setId: string, patch: SetPatch): Optimistic {
  const next = new Map(optimistic)
  for (const f of optimisticFields(patch)) next.set(key(setId, f), { value: patch[f] ?? null, pending: (next.get(key(setId, f))?.pending ?? 0) + 1 })
  return next
}

/**
 * A queued write finished: count it off (true), or on failure (false) roll the fields back so the card shows
 * what is stored. 'expire' forgets drained values the store never echoed (another write changed them since).
 */
export function settleOptimistic(optimistic: Optimistic, setId: string, fields: readonly EditField[], ok: boolean | 'expire'): Optimistic {
  const next = new Map(optimistic)
  for (const f of fields) {
    const e = next.get(key(setId, f))
    if (!e) continue
    if (ok === true) next.set(key(setId, f), { value: e.value, pending: e.pending - 1 })
    else if (!ok || e.pending === 0) next.delete(key(setId, f))
  }
  return next
}

/** Drops drained values the stored sets now show (or sets that are gone); keeps ones still in flight. */
export function reconcileOptimistic(optimistic: Optimistic, sets: readonly DraftSet[]): Optimistic {
  if (optimistic.size === 0) return optimistic
  const byId = new Map(sets.map((s) => [s.id, s]))
  let next: Map<string, { value: number | null; pending: number }> | null = null
  for (const [k, e] of optimistic) {
    const [id, field] = k.split(' ') as [string, EditField]
    const s = byId.get(id)
    if (!s || (e.pending === 0 && s[field] === e.value)) (next ??= new Map(optimistic)).delete(k)
  }
  return next ?? optimistic
}
