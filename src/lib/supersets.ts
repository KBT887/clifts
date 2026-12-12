import type { DraftSet } from '../db/schema'

export interface SupersetSlotLike {
  supersetGroup?: string
}

export interface IndexedSupersetSlot extends SupersetSlotLike {
  slotIndex: number
}

export interface SupersetAction {
  nextSlotIndex: number
  startRest: boolean
}

function normalizedGroup(slot: SupersetSlotLike): string | null {
  if (typeof slot.supersetGroup !== 'string') return null
  const trimmed = slot.supersetGroup.trim()
  return trimmed.length > 0 ? trimmed : null
}

/**
 * Returns the starting indices `i` of every valid adjacent 2-slot pair `(i, i + 1)`.
 * A group id is valid only if it appears on exactly two slots and those two slots are adjacent
 * (strict 2-lift pairs; orphan singletons, split pairs, and 3+ giant sets are rejected).
 */
function validPairStarts(slots: readonly SupersetSlotLike[]): number[] {
  const positions = new Map<string, number[]>()
  for (let i = 0; i < slots.length; i++) {
    const g = normalizedGroup(slots[i])
    if (!g) continue
    const list = positions.get(g)
    if (list) list.push(i)
    else positions.set(g, [i])
  }

  const starts: number[] = []
  for (const idxs of positions.values()) {
    if (idxs.length === 2 && idxs[1] === idxs[0] + 1) {
      starts.push(idxs[0])
    }
  }
  return starts.sort((a, b) => a - b)
}

function pairLetter(pairIndex: number): string {
  let n = pairIndex
  let out = ''
  do {
    out = String.fromCharCode(65 + (n % 26)) + out
    n = Math.floor(n / 26) - 1
  } while (n >= 0)
  return out
}

function stripGroup<T extends SupersetSlotLike>(slot: T): T {
  if (slot.supersetGroup === undefined) return slot
  const copy = { ...slot }
  delete copy.supersetGroup
  return copy
}

function nextGroupId(slots: readonly SupersetSlotLike[]): string {
  const used = new Set<string>()
  for (const s of slots) {
    const g = normalizedGroup(s)
    if (g) used.add(g)
  }
  let n = 1
  while (used.has(`ss_${n}`)) n += 1
  return `ss_${n}`
}

/**
 * Assigns deterministic labels ('A1', 'A2', 'B1', 'B2', ...) to valid adjacent 2-slot pairs
 * sharing a `supersetGroup` id. Unpaired slots, orphan singletons, split pairs, and 3+ chains receive null.
 */
export function supersetLabels(slots: readonly SupersetSlotLike[]): (string | null)[] {
  const labels: (string | null)[] = Array.from({ length: slots.length }, () => null)
  const starts = validPairStarts(slots)
  starts.forEach((start, pairIndex) => {
    const letter = pairLetter(pairIndex)
    labels[start] = `${letter}1`
    labels[start + 1] = `${letter}2`
  })
  return labels
}

/**
 * Removes any invalid or orphaned `supersetGroup` (any group that is not an exact 2-slot adjacent pair),
 * e.g. after deleting or reordering a slot.
 */
export function cleanSupersets<T extends SupersetSlotLike>(slots: readonly T[]): T[] {
  const validIndices = new Set<number>()
  for (const start of validPairStarts(slots)) {
    validIndices.add(start)
    validIndices.add(start + 1)
  }
  return slots.map((slot, index) => {
    if (validIndices.has(index)) {
      const g = normalizedGroup(slot)!
      return slot.supersetGroup === g ? slot : { ...slot, supersetGroup: g }
    }
    return stripGroup(slot)
  })
}

/**
 * Reports whether `slots[index]` can be paired with `slots[index + 1]` ('pair'),
 * is already paired with `slots[index + 1]` ('unpair'), or cannot toggle (null).
 */
export function pairActionForSlot(slots: readonly SupersetSlotLike[], index: number): 'pair' | 'unpair' | null {
  if (index < 0 || index >= slots.length - 1) return null
  const starts = new Set(validPairStarts(slots))
  if (starts.has(index)) return 'unpair'
  // Block chaining onto an existing pair: `index` is A2 (start at index - 1) or `index + 1` is B1 (start at index + 1).
  if (starts.has(index - 1) || starts.has(index + 1)) return null
  return 'pair'
}

/**
 * Toggles a strict 2-lift superset between `slots[index]` and `slots[index + 1]`.
 * - If already validly paired together: unpairs both slots.
 * - If neither is paired with another slot: pairs both under a fresh `supersetGroup` id.
 * - If either is already paired with a different slot (would form a 3+ giant set): no-op.
 */
export function togglePairWithNext<T extends SupersetSlotLike>(slots: readonly T[], index: number): T[] {
  const cleaned = cleanSupersets(slots)
  const action = pairActionForSlot(cleaned, index)
  if (!action) return cleaned

  if (action === 'unpair') {
    return cleaned.map((slot, i) => (i === index || i === index + 1 ? stripGroup(slot) : slot))
  }

  const groupId = nextGroupId(cleaned)
  return cleaned.map((slot, i) => (i === index || i === index + 1 ? { ...slot, supersetGroup: groupId } : slot))
}

/**
 * Computes the next active slot and whether the rest timer should start right after `loggedSet` is logged.
 * - Warm-up sets behave normally (stay on current slot, normal rest).
 * - Working/failure/drop on A1 when partner A2 still has an unlogged working set at or before the same round:
 *   jumps straight to A2 with NO rest timer (`startRest: false`).
 * - Working/failure/drop on A2 when partner A1 still has an unlogged working set:
 *   cues A1 as next and starts the rest timer (`startRest: true`).
 * - When the partner has finished all working sets (uneven set counts) or the slot is solo:
 *   behaves like a normal lift (rest while sets remain, advance to next pending slot when finished).
 */
export function nextSupersetAction(
  slots: readonly IndexedSupersetSlot[],
  draftSets: readonly DraftSet[],
  loggedSet: Pick<DraftSet, 'id' | 'slotIndex' | 'setType'>,
): SupersetAction {
  const isDone = (s: DraftSet) => s.completed || s.id === loggedSet.id
  const remainingAnywhere = draftSets.some((s) => !isDone(s))
  if (!remainingAnywhere) {
    return { nextSlotIndex: loggedSet.slotIndex, startRest: false }
  }

  const orderedSlots = [...slots].sort((a, b) => a.slotIndex - b.slotIndex)
  const hasPendingIn = (slotIndex: number) => draftSets.some((s) => s.slotIndex === slotIndex && !isDone(s))

  const soloNextSlot = (): number => {
    if (hasPendingIn(loggedSet.slotIndex)) return loggedSet.slotIndex
    const forward = orderedSlots.find((sl) => sl.slotIndex > loggedSet.slotIndex && hasPendingIn(sl.slotIndex))
    const fallback = orderedSlots.find((sl) => hasPendingIn(sl.slotIndex))
    return forward?.slotIndex ?? fallback?.slotIndex ?? loggedSet.slotIndex
  }

  // Warm-up sets always stay on the current lift with normal rest.
  if (loggedSet.setType === 'warmup') {
    return { nextSlotIndex: soloNextSlot(), startRest: true }
  }

  const starts = validPairStarts(orderedSlots)
  let pair: readonly [IndexedSupersetSlot, IndexedSupersetSlot] | null = null
  for (const start of starts) {
    const first = orderedSlots[start]
    const second = orderedSlots[start + 1]
    if (first.slotIndex === loggedSet.slotIndex || second.slotIndex === loggedSet.slotIndex) {
      pair = [first, second]
      break
    }
  }

  if (!pair) {
    return { nextSlotIndex: soloNextSlot(), startRest: true }
  }

  const [first, second] = pair
  const isWork = (s: DraftSet) => s.setType !== 'warmup'

  if (loggedSet.slotIndex === first.slotIndex) {
    const myWorkDone = draftSets.filter((s) => s.slotIndex === first.slotIndex && isWork(s) && isDone(s)).length
    const partnerWorkDone = draftSets.filter((s) => s.slotIndex === second.slotIndex && isWork(s) && isDone(s)).length
    const partnerWorkPending = draftSets.some((s) => s.slotIndex === second.slotIndex && isWork(s) && !isDone(s))
    // Partner's next working round is (partnerWorkDone + 1); jump without rest if it is at or before our round (myWorkDone).
    if (partnerWorkPending && partnerWorkDone < myWorkDone) {
      return { nextSlotIndex: second.slotIndex, startRest: false }
    }
    return { nextSlotIndex: soloNextSlot(), startRest: true }
  }

  // Logged working/failure/drop set on the second lift (A2).
  const partnerWorkPending = draftSets.some((s) => s.slotIndex === first.slotIndex && isWork(s) && !isDone(s))
  if (partnerWorkPending) {
    return { nextSlotIndex: first.slotIndex, startRest: true }
  }
  return { nextSlotIndex: soloNextSlot(), startRest: true }
}
