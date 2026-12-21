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

/** Optimistic values a stepper tap wrote but the live query has not echoed back yet, per set id. */
export type Optimistic = ReadonlyMap<string, Pick<SetPatch, 'weight' | 'reps'>>

/** The set with any optimistic weight / reps applied, so back-to-back taps step from the latest value. */
export function withOptimistic(set: DraftSet, optimistic: Optimistic): DraftSet {
  const o = optimistic.get(set.id)
  if (!o) return set
  return {
    ...set,
    ...(o.weight !== undefined ? { weight: o.weight } : {}),
    ...(o.reps !== undefined ? { reps: o.reps } : {}),
  }
}

/** Records a tap's value on top of any earlier optimistic value for that set. */
export function addOptimistic(optimistic: Optimistic, setId: string, patch: Pick<SetPatch, 'weight' | 'reps'>): Optimistic {
  const next = new Map(optimistic)
  next.set(setId, { ...next.get(setId), ...patch })
  return next
}

/** Drops optimistic values the stored sets now show (or sets that are gone); keeps ones still in flight. */
export function reconcileOptimistic(optimistic: Optimistic, sets: readonly DraftSet[]): Optimistic {
  if (optimistic.size === 0) return optimistic
  const byId = new Map(sets.map((s) => [s.id, s]))
  let changed = false
  const next = new Map<string, Pick<SetPatch, 'weight' | 'reps'>>()
  for (const [id, o] of optimistic) {
    const s = byId.get(id)
    if (!s) {
      changed = true
      continue
    }
    const rest: Pick<SetPatch, 'weight' | 'reps'> = {}
    if (o.weight !== undefined && o.weight !== s.weight) rest.weight = o.weight
    if (o.reps !== undefined && o.reps !== s.reps) rest.reps = o.reps
    if (rest.weight === undefined && rest.reps === undefined) {
      changed = true
      continue
    }
    if (rest.weight !== o.weight || rest.reps !== o.reps) changed = true
    next.set(id, rest)
  }
  return changed ? next : optimistic
}
