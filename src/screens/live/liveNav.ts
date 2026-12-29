import type { DraftSet, SessionSlot } from '../../db'

type SetLike = Pick<DraftSet, 'id' | 'slotIndex' | 'setOrder' | 'setType' | 'completed'>

/** 1-based number of `set` among its lift's working (non-warm-up) sets, in set order. Shared by the main button and the "Set N of M" line. */
export function workingSetNumber(slotSets: readonly SetLike[], set: SetLike): number {
  const working = slotSets
    .filter((s) => s.slotIndex === set.slotIndex && s.setType !== 'warmup')
    .sort((a, b) => a.setOrder - b.setOrder)
  const idx = working.findIndex((s) => s.id === set.id)
  return idx >= 0 ? idx + 1 : 1
}

/** Short name for a set in toasts: "Warm-up", "Drop set 3", or "Set 2". */
export function setDisplayName(allSets: readonly SetLike[], set: SetLike): string {
  if (set.setType === 'warmup') return 'Warm-up'
  const n = workingSetNumber(allSets, set)
  return set.setType === 'drop' ? `Drop set ${n}` : `Set ${n}`
}

/** The next lift (after `fromSlotIndex`, wrapping round) that still has an open set; null when every set is done. */
export function nextOpenSlotIndex(
  orderedSlots: readonly Pick<SessionSlot, 'slotIndex'>[],
  draftSets: readonly SetLike[],
  fromSlotIndex: number | null,
): number | null {
  const open = new Set(draftSets.filter((s) => !s.completed).map((s) => s.slotIndex))
  const withOpen = orderedSlots.filter((sl) => open.has(sl.slotIndex))
  if (withOpen.length === 0) return null
  const fromPos = fromSlotIndex === null ? -1 : orderedSlots.findIndex((sl) => sl.slotIndex === fromSlotIndex)
  const after = withOpen.find((sl) => orderedSlots.indexOf(sl) > fromPos)
  return (after ?? withOpen[0]).slotIndex
}
