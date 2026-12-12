import { describe, expect, it } from 'vitest'
import type { DraftSet } from '../db/schema'
import {
  cleanSupersets,
  nextSupersetAction,
  pairActionForSlot,
  supersetLabels,
  togglePairWithNext,
  type IndexedSupersetSlot,
} from './supersets'

interface TestSlot {
  id: number
  supersetGroup?: string
}

const makeSlots = (count: number): TestSlot[] => Array.from({ length: count }, (_, id) => ({ id }))

function makeSet(
  id: string,
  slotIndex: number,
  setOrder: number,
  over: Partial<DraftSet> = {},
): DraftSet {
  return {
    id,
    slotIndex,
    exerciseId: `ex_${slotIndex}`,
    repRangeKey: '8-12',
    setOrder,
    setType: 'working',
    weight: 100,
    unit: 'lb',
    reps: 10,
    completed: false,
    completedAt: null,
    ...over,
  }
}

function buildSets(counts: readonly number[], exerciseIds?: readonly string[]): DraftSet[] {
  const sets: DraftSet[] = []
  counts.forEach((n, slotIndex) => {
    for (let i = 1; i <= n; i++) {
      sets.push(
        makeSet(`s_${slotIndex}_${i}`, slotIndex, i, {
          exerciseId: exerciseIds?.[slotIndex] ?? `ex_${slotIndex}`,
        }),
      )
    }
  })
  return sets
}

describe('supersetLabels', () => {
  it('returns null for empty or unpaired slot lists', () => {
    expect(supersetLabels([])).toEqual([])
    expect(supersetLabels([{}, {}, {}])).toEqual([null, null, null])
  })

  it('assigns A1/A2, B1/B2 deterministically to valid adjacent 2-slot pairs', () => {
    const slots = [
      { supersetGroup: 'g1' },
      { supersetGroup: 'g1' },
      {},
      { supersetGroup: 'g2' },
      { supersetGroup: 'g2' },
    ]
    expect(supersetLabels(slots)).toEqual(['A1', 'A2', null, 'B1', 'B2'])
  })

  it('ignores orphan singletons, split non-adjacent groups, 3-lift chains, and blank ids', () => {
    const slots = [
      { supersetGroup: 'orphan' },
      { supersetGroup: 'split' },
      { supersetGroup: 'valid' },
      { supersetGroup: 'valid' },
      { supersetGroup: 'split' },
      { supersetGroup: 'giant' },
      { supersetGroup: 'giant' },
      { supersetGroup: 'giant' },
      { supersetGroup: '   ' },
      { supersetGroup: '   ' },
    ]
    expect(supersetLabels(slots)).toEqual([null, null, 'A1', 'A2', null, null, null, null, null, null])
  })
})

describe('togglePairWithNext and pairActionForSlot', () => {
  it('pairs two unpaired adjacent slots and assigns deterministic group id', () => {
    const base = makeSlots(3)
    const paired = togglePairWithNext(base, 0)
    expect(paired[0].supersetGroup).toBeTruthy()
    expect(paired[0].supersetGroup).toBe(paired[1].supersetGroup)
    expect(paired[2].supersetGroup).toBeUndefined()
    expect(supersetLabels(paired)).toEqual(['A1', 'A2', null])
  })

  it('unpairs two slots that are already paired together', () => {
    const paired = togglePairWithNext(makeSlots(3), 0)
    const unpaired = togglePairWithNext(paired, 0)
    expect(unpaired.map((s) => s.supersetGroup)).toEqual([undefined, undefined, undefined])
    expect(supersetLabels(unpaired)).toEqual([null, null, null])
  })

  it('rejects chaining a 3rd lift after an existing pair (strict 2-lift pairs)', () => {
    const paired = togglePairWithNext(makeSlots(3), 0)
    expect(pairActionForSlot(paired, 0)).toBe('unpair')
    expect(pairActionForSlot(paired, 1)).toBeNull()
    const attempt = togglePairWithNext(paired, 1)
    expect(attempt).toEqual(paired)
    expect(supersetLabels(attempt)).toEqual(['A1', 'A2', null])
  })

  it('rejects chaining a 3rd lift before an existing pair (strict 2-lift pairs)', () => {
    const paired = togglePairWithNext(makeSlots(3), 1)
    expect(pairActionForSlot(paired, 0)).toBeNull()
    expect(pairActionForSlot(paired, 1)).toBe('unpair')
    const attempt = togglePairWithNext(paired, 0)
    expect(attempt).toEqual(paired)
    expect(supersetLabels(attempt)).toEqual([null, 'A1', 'A2'])
  })

  it('supports multiple independent 2-lift pairs and ignores out-of-bounds indices', () => {
    let slots = makeSlots(4)
    slots = togglePairWithNext(slots, 0)
    slots = togglePairWithNext(slots, 2)
    expect(supersetLabels(slots)).toEqual(['A1', 'A2', 'B1', 'B2'])
    expect(slots[0].supersetGroup).not.toBe(slots[2].supersetGroup)
    expect(togglePairWithNext(slots, -1)).toEqual(slots)
    expect(togglePairWithNext(slots, 3)).toEqual(slots)
    expect(pairActionForSlot(slots, 3)).toBeNull()
  })
})

describe('cleanSupersets', () => {
  it('clears orphaned supersetGroup when one slot of a pair is deleted', () => {
    const paired = togglePairWithNext(makeSlots(3), 0)
    const afterDelete = cleanSupersets([paired[1], paired[2]])
    expect(afterDelete.map((s) => s.supersetGroup)).toEqual([undefined, undefined])
    expect(supersetLabels(afterDelete)).toEqual([null, null])
  })

  it('clears broken pair when a reorder separates the two slots, but preserves swapping within the pair', () => {
    const paired = togglePairWithNext(makeSlots(3), 0)
    // Reorder moves slot 2 between 0 and 1 -> pair is broken and cleaned
    const separated = cleanSupersets([paired[0], paired[2], paired[1]])
    expect(separated.map((s) => s.supersetGroup)).toEqual([undefined, undefined, undefined])
    // Swapping A1 and A2 keeps them adjacent -> pair stays valid
    const swapped = cleanSupersets([paired[1], paired[0], paired[2]])
    expect(supersetLabels(swapped)).toEqual(['A1', 'A2', null])
  })

  it('strips 3-lift giant sets while keeping separate valid 2-lift pairs intact', () => {
    const mixed = [
      { id: 0, supersetGroup: 'bad3' },
      { id: 1, supersetGroup: 'bad3' },
      { id: 2, supersetGroup: 'bad3' },
      { id: 3, supersetGroup: 'good2' },
      { id: 4, supersetGroup: 'good2' },
    ]
    const cleaned = cleanSupersets(mixed)
    expect(cleaned.map((s) => s.supersetGroup)).toEqual([undefined, undefined, undefined, 'good2', 'good2'])
    expect(supersetLabels(cleaned)).toEqual([null, null, null, 'A1', 'A2'])
  })
})

describe('nextSupersetAction', () => {
  it('runs a full 3-round A1->A2 (no rest) -> A2->A1 (rest) cycle and advances to the next lift after the pair finishes', () => {
    const slots: IndexedSupersetSlot[] = [
      { slotIndex: 0, supersetGroup: 'ss_1' },
      { slotIndex: 1, supersetGroup: 'ss_1' },
      { slotIndex: 2 },
    ]
    let sets = buildSets([3, 3, 2])
    const logNext = (slotIndex: number) => {
      const target = sets.find((s) => s.slotIndex === slotIndex && !s.completed)!
      sets = sets.map((s) => (s.id === target.id ? { ...s, completed: true } : s))
      return nextSupersetAction(slots, sets, target)
    }

    // Round 1
    expect(logNext(0)).toEqual({ nextSlotIndex: 1, startRest: false })
    expect(logNext(1)).toEqual({ nextSlotIndex: 0, startRest: true })
    // Round 2
    expect(logNext(0)).toEqual({ nextSlotIndex: 1, startRest: false })
    expect(logNext(1)).toEqual({ nextSlotIndex: 0, startRest: true })
    // Round 3
    expect(logNext(0)).toEqual({ nextSlotIndex: 1, startRest: false })
    expect(logNext(1)).toEqual({ nextSlotIndex: 2, startRest: true })
    // Trailing solo lift
    expect(logNext(2)).toEqual({ nextSlotIndex: 2, startRest: true })
    expect(logNext(2)).toEqual({ nextSlotIndex: 2, startRest: false })
  })

  it('handles uneven 4v3 set counts (A1 has more sets than A2)', () => {
    const slots: IndexedSupersetSlot[] = [
      { slotIndex: 0, supersetGroup: 'ss_1' },
      { slotIndex: 1, supersetGroup: 'ss_1' },
      { slotIndex: 2 },
    ]
    let sets = buildSets([4, 3, 1])
    const logNext = (slotIndex: number) => {
      const target = sets.find((s) => s.slotIndex === slotIndex && !s.completed)!
      sets = sets.map((s) => (s.id === target.id ? { ...s, completed: true } : s))
      return nextSupersetAction(slots, sets, target)
    }

    // 3 paired rounds
    for (let r = 0; r < 3; r++) {
      expect(logNext(0)).toEqual({ nextSlotIndex: 1, startRest: false })
      expect(logNext(1)).toEqual({ nextSlotIndex: 0, startRest: true })
    }
    // Round 4: A2 is done, so A1 behaves like a normal solo lift and advances to slot 2 with rest
    expect(logNext(0)).toEqual({ nextSlotIndex: 2, startRest: true })
    expect(logNext(2)).toEqual({ nextSlotIndex: 2, startRest: false })
  })

  it('handles uneven 5v3 set counts (A1 stays on A1 with rest for remaining solo sets before advancing)', () => {
    const slots: IndexedSupersetSlot[] = [
      { slotIndex: 0, supersetGroup: 'ss_1' },
      { slotIndex: 1, supersetGroup: 'ss_1' },
      { slotIndex: 2 },
    ]
    let sets = buildSets([5, 3, 1])
    const logNext = (slotIndex: number) => {
      const target = sets.find((s) => s.slotIndex === slotIndex && !s.completed)!
      sets = sets.map((s) => (s.id === target.id ? { ...s, completed: true } : s))
      return nextSupersetAction(slots, sets, target)
    }

    for (let r = 0; r < 3; r++) {
      expect(logNext(0)).toEqual({ nextSlotIndex: 1, startRest: false })
      expect(logNext(1)).toEqual({ nextSlotIndex: 0, startRest: true })
    }
    // Set 4 of A1: A2 is finished, A1 still has Set 5 -> stays on A1 with normal rest
    expect(logNext(0)).toEqual({ nextSlotIndex: 0, startRest: true })
    // Set 5 of A1 -> advances to slot 2 with rest
    expect(logNext(0)).toEqual({ nextSlotIndex: 2, startRest: true })
  })

  it('handles uneven 3v4 set counts (A2 has more sets than A1)', () => {
    const slots: IndexedSupersetSlot[] = [
      { slotIndex: 0, supersetGroup: 'ss_1' },
      { slotIndex: 1, supersetGroup: 'ss_1' },
      { slotIndex: 2 },
    ]
    let sets = buildSets([3, 4, 1])
    const logNext = (slotIndex: number) => {
      const target = sets.find((s) => s.slotIndex === slotIndex && !s.completed)!
      sets = sets.map((s) => (s.id === target.id ? { ...s, completed: true } : s))
      return nextSupersetAction(slots, sets, target)
    }

    expect(logNext(0)).toEqual({ nextSlotIndex: 1, startRest: false })
    expect(logNext(1)).toEqual({ nextSlotIndex: 0, startRest: true })
    expect(logNext(0)).toEqual({ nextSlotIndex: 1, startRest: false })
    expect(logNext(1)).toEqual({ nextSlotIndex: 0, startRest: true })
    expect(logNext(0)).toEqual({ nextSlotIndex: 1, startRest: false })
    // A2 set 3: A1 is done, A2 still has set 4 -> stays on A2 with normal rest
    expect(logNext(1)).toEqual({ nextSlotIndex: 1, startRest: true })
    // A2 set 4: advances to slot 2 with rest
    expect(logNext(1)).toEqual({ nextSlotIndex: 2, startRest: true })
  })

  it('keeps warm-up sets on the current slot with normal rest, while failure and drop sets alternate', () => {
    const slots: IndexedSupersetSlot[] = [
      { slotIndex: 0, supersetGroup: 'ss_1' },
      { slotIndex: 1, supersetGroup: 'ss_1' },
    ]
    const sets: DraftSet[] = [
      makeSet('a_w1', 0, 1, { setType: 'warmup', completed: true }),
      makeSet('a_1', 0, 2, { setType: 'failure' }),
      makeSet('a_2', 0, 3, { setType: 'working' }),
      makeSet('b_w1', 1, 1, { setType: 'warmup' }),
      makeSet('b_1', 1, 2, { setType: 'drop' }),
      makeSet('b_2', 1, 3, { setType: 'working' }),
    ]

    // Warm-up on A1 stays on A1 with normal rest
    expect(nextSupersetAction(slots, sets, sets[0])).toEqual({ nextSlotIndex: 0, startRest: true })

    // Failure set on A1 jumps to A2 with no rest
    sets[1].completed = true
    expect(nextSupersetAction(slots, sets, sets[1])).toEqual({ nextSlotIndex: 1, startRest: false })

    // Warm-up on A2 stays on A2 with normal rest
    sets[3].completed = true
    expect(nextSupersetAction(slots, sets, sets[3])).toEqual({ nextSlotIndex: 1, startRest: true })

    // Drop set on A2 cues A1 with rest
    sets[4].completed = true
    expect(nextSupersetAction(slots, sets, sets[4])).toEqual({ nextSlotIndex: 0, startRest: true })
  })

  it('leaves non-paired solo slots untouched (including wrap-around and final set)', () => {
    const slots: IndexedSupersetSlot[] = [{ slotIndex: 0 }, { slotIndex: 1 }]
    const sets = buildSets([2, 1])

    // Solo slot 0 set 1 -> stays on 0 with rest
    sets[0].completed = true
    expect(nextSupersetAction(slots, sets, sets[0])).toEqual({ nextSlotIndex: 0, startRest: true })

    // Manually finish slot 1 while slot 0 still has set 2 -> wraps back to slot 0 with rest
    sets[2].completed = true
    expect(nextSupersetAction(slots, sets, sets[2])).toEqual({ nextSlotIndex: 0, startRest: true })

    // Finish remaining set on slot 0 -> workout done, no rest
    sets[1].completed = true
    expect(nextSupersetAction(slots, sets, sets[1])).toEqual({ nextSlotIndex: 0, startRest: false })
  })

  it('does not jump from A1 to A2 if A2 is already ahead in completed working rounds', () => {
    const slots: IndexedSupersetSlot[] = [
      { slotIndex: 0, supersetGroup: 'ss_1' },
      { slotIndex: 1, supersetGroup: 'ss_1' },
    ]
    const sets = buildSets([3, 3])
    // User jumped to A2 first and logged 2 working sets
    sets[3].completed = true
    sets[4].completed = true

    // Logging A1 set 1 (round 1 <= A2's 2 completed) stays on A1 with rest
    sets[0].completed = true
    expect(nextSupersetAction(slots, sets, sets[0])).toEqual({ nextSlotIndex: 0, startRest: true })

    // Logging A1 set 2 (round 2 <= A2's 2 completed) stays on A1 with rest
    sets[1].completed = true
    expect(nextSupersetAction(slots, sets, sets[1])).toEqual({ nextSlotIndex: 0, startRest: true })

    // Logging A1 set 3 (round 3 > A2's 2 completed, A2 still has set 3) jumps to A2 with no rest
    sets[2].completed = true
    expect(nextSupersetAction(slots, sets, sets[2])).toEqual({ nextSlotIndex: 1, startRest: false })
  })

  it('preserves alternating pair flow after a mid-session partner exercise swap', () => {
    const slots: IndexedSupersetSlot[] = [
      { slotIndex: 0, supersetGroup: 'ss_1' },
      { slotIndex: 1, supersetGroup: 'ss_1' },
    ]
    // Slot 1 had its exercise swapped mid-session (different exerciseId, same slotIndex & supersetGroup)
    const sets: DraftSet[] = [
      makeSet('a1', 0, 1, { exerciseId: 'barbell_bench_press', completed: true }),
      makeSet('a2', 0, 2, { exerciseId: 'barbell_bench_press' }),
      makeSet('b1_swapped', 1, 1, { exerciseId: 'dumbbell_one_arm_row', completed: true }),
      makeSet('b2_swapped', 1, 2, { exerciseId: 'dumbbell_one_arm_row' }),
    ]

    // Logging swapped A2 set 1 still returns to A1 with rest
    expect(nextSupersetAction(slots, sets, sets[2])).toEqual({ nextSlotIndex: 0, startRest: true })
    // Logging A1 set 2 still jumps to swapped A2 with no rest
    sets[1].completed = true
    expect(nextSupersetAction(slots, sets, sets[1])).toEqual({ nextSlotIndex: 1, startRest: false })
    // Logging swapped A2 set 2 ends the 2-lift workout with no rest
    sets[3].completed = true
    expect(nextSupersetAction(slots, sets, sets[3])).toEqual({ nextSlotIndex: 1, startRest: false })
  })
})
