import { describe, expect, it } from 'vitest'
import type { Exercise, LoggedSet, Routine } from '../../db'
import { estimateMinutes, formatScheme, loadKindFor, nextTrainingDay, safeRead, scheduledDays, todayPrimaryVolume, todayRoutine } from './helpers'

const lift = (id: string, primaryMuscles: Exercise['primaryMuscles'], secondaryMuscles: Exercise['secondaryMuscles'] = []): Exercise => ({
  id,
  name: id,
  aliases: [],
  equipment: 'barbell',
  requiredEquipment: [],
  loadMode: 'external',
  progressionCategory: 'upper_compound',
  primaryMuscles,
  secondaryMuscles,
  defaultRepRange: { min: 6, max: 10 },
  defaultRestSeconds: 120,
  cues: null,
  isCustom: false,
})

const routine = (id: string, name: string, scheduleDays: number[], exerciseIds: string[] = ['bench']): Routine => ({
  id,
  name,
  isTemplate: false,
  scheduleDays,
  slots: exerciseIds.map((exerciseId, order) => ({
    exerciseId,
    order,
    targetSets: 3,
    repMin: 6,
    repMax: 10,
    restSeconds: 120,
  })),
})

const set = (completedAt: Date, exerciseId: string): LoggedSet => ({
  id: Math.random().toString(),
  sessionId: 's1',
  exerciseId,
  repRangeKey: '6-10',
  setOrder: 1,
  setType: 'working',
  weightKg: 80,
  displayWeight: 175,
  loggedUnit: 'lb',
  reps: 8,
  isOffDayFrozen: false,
  completedAt: completedAt.toISOString(),
})

describe('todayRoutine and nextTrainingDay', () => {
  const plan = [routine('r1', 'Upper A', [0, 3]), routine('r2', 'Lower A', [1, 4])]

  it('finds today when scheduled and returns null on a rest day', () => {
    expect(todayRoutine(plan, 0)?.name).toBe('Upper A')
    expect(todayRoutine(plan, 4)?.name).toBe('Lower A')
    expect(todayRoutine(plan, 2)).toBeNull()
    expect(todayRoutine(plan, 6)).toBeNull()
  })

  it('finds the next scheduled day, wrapping from Sunday to Monday', () => {
    expect(nextTrainingDay(plan, 2)).toMatchObject({ dayIndex: 3, dayName: 'Thursday', routine: { name: 'Upper A' } })
    expect(nextTrainingDay(plan, 5)).toMatchObject({ dayIndex: 0, dayName: 'Monday', routine: { name: 'Upper A' } })
    expect(nextTrainingDay(plan, 6)).toMatchObject({ dayIndex: 0, dayName: 'Monday', routine: { name: 'Upper A' } })
  })

  it('returns null when no routine is scheduled on any day', () => {
    expect(nextTrainingDay([routine('r1', 'Unscheduled', [])], 2)).toBeNull()
    expect(nextTrainingDay([], 2)).toBeNull()
  })

  it('collects all scheduled weekday indices', () => {
    expect([...scheduledDays(plan)].sort()).toEqual([0, 1, 3, 4])
  })
})

describe('estimateMinutes', () => {
  it('sums targetSets * (restSeconds + 40) seconds and rounds to nearest 5 minutes', () => {
    // 5 lifts * 3 sets * (120 + 40)s = 2400s = 40 min
    const five = Array.from({ length: 5 }, () => ({ targetSets: 3, restSeconds: 120 }))
    expect(estimateMinutes(five)).toBe(40)

    // 6 lifts * 3 sets * (150 + 40)s = 3420s = 57 min -> 55 min
    const six = Array.from({ length: 6 }, () => ({ targetSets: 3, restSeconds: 150 }))
    expect(estimateMinutes(six)).toBe(55)

    // 4 lifts * 3 sets * (90 + 40)s = 1560s = 26 min -> 25 min
    const four = Array.from({ length: 4 }, () => ({ targetSets: 3, restSeconds: 90 }))
    expect(estimateMinutes(four)).toBe(25)
  })

  it('returns 0 for empty slots and at least 5 for tiny non-empty sessions', () => {
    expect(estimateMinutes([])).toBe(0)
    expect(estimateMinutes([{ targetSets: 1, restSeconds: 60 }])).toBe(5)
  })
})

describe('formatScheme and loadKindFor', () => {
  it('formats set and rep ranges cleanly', () => {
    expect(formatScheme({ targetSets: 3, repMin: 6, repMax: 10 })).toBe('3 × 6–10')
    expect(formatScheme({ targetSets: 5, repMin: 5, repMax: 5 })).toBe('5 × 5')
  })

  it('maps equipment kinds to MiniLoad kinds and hides bodyweight', () => {
    expect(loadKindFor('barbell')).toBe('barbell')
    expect(loadKindFor('dumbbell')).toBe('dumbbell')
    expect(loadKindFor('cable')).toBe('cable')
    expect(loadKindFor('machine')).toBe('cable')
    expect(loadKindFor('bodyweight')).toBeNull()
  })
})

describe('todayPrimaryVolume', () => {
  const lifts = [lift('bench', ['chest'], ['triceps']), lift('row', ['upper_back'], ['biceps']), lift('squat', ['quads'], ['glutes'])]
  const upper = routine('u', 'Upper A', [0, 3], ['bench', 'row'])
  const lower = routine('l', 'Lower A', [1, 4], ['squat'])
  const now = new Date(2024, 11, 11, 12, 0) // Wednesday

  it('returns weekly volume only for primary muscles trained today, with display names', () => {
    const sets = [set(new Date(2024, 11, 9, 10, 0), 'bench'), set(new Date(2024, 11, 10, 10, 0), 'squat')]
    const rows = todayPrimaryVolume([upper, lower], upper, lifts, sets, now)
    expect(rows).toEqual([
      { muscleId: 'chest', muscle: 'Chest', done: 1, target: 6 },
      { muscleId: 'upper_back', muscle: 'Upper back', done: 0, target: 6 },
    ])
  })
})

describe('safeRead', () => {
  it('returns the resolved value or falls back on rejection', async () => {
    await expect(safeRead(async () => ['ok'], [])).resolves.toEqual(['ok'])
    await expect(
      safeRead(async () => {
        throw new Error('stub')
      }, ['fallback']),
    ).resolves.toEqual(['fallback'])
  })
})
