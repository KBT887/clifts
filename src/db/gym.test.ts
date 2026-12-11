import { beforeEach, describe, expect, it } from 'vitest'
import { GYM_PRESETS } from '../data/gymPresets'
import { loadBar } from '../lib/plates'
import { barAndPlates, createGymProfile, deleteGymProfile, ensureGymProfiles, getActiveGymProfile, listGymProfiles, setActiveGymProfile, updateGymProfile } from './gym'
import { db } from './schema'

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

const activeId = async () => (await db.settings.get('activeGymProfileId'))?.value

describe('ensureGymProfiles', () => {
  it('seeds the presets with default weights and activates the first', async () => {
    await ensureGymProfiles()
    const list = await listGymProfiles()
    expect(list.map((p) => p.id)).toEqual(GYM_PRESETS.map((p) => p.id))
    expect(list[1]).toMatchObject({ name: 'Home Gym', equipmentIds: ['barbell', 'squat_rack', 'flat_bench'], barWeightLb: 45, barWeightKg: 20, autoWarmupSets: true })
    expect(list[0].dumbbellWeightsLb).toHaveLength(20)
    expect(list[0].dumbbellWeightsKg).toHaveLength(20)
    expect(list[0].dumbbellWeightsKg[0]).toBe(2.5)
    expect(await activeId()).toBe('gym_commercial')
  })

  it('is idempotent and never overwrites an edited preset', async () => {
    await ensureGymProfiles()
    await updateGymProfile('gym_home', { equipmentIds: ['barbell'] })
    await setActiveGymProfile('gym_travel')
    await ensureGymProfiles()
    expect((await db.gymProfiles.get('gym_home'))?.equipmentIds).toEqual(['barbell'])
    expect(await db.gymProfiles.count()).toBe(3)
    expect(await activeId()).toBe('gym_travel')
  })
})

describe('listing and the active gym', () => {
  it('lists presets first, then own gyms by name', async () => {
    await ensureGymProfiles()
    await createGymProfile('Zed')
    await createGymProfile('Alpha')
    expect((await listGymProfiles()).map((p) => p.name)).toEqual(['Commercial Gym', 'Home Gym', 'Hotel / Travel', 'Alpha', 'Zed'])
  })

  it('falls back to the first gym on a stale id, without writing', async () => {
    await ensureGymProfiles()
    await db.settings.put({ key: 'activeGymProfileId', value: 'gym_gone' })
    expect((await getActiveGymProfile())?.id).toBe('gym_commercial')
    expect(await activeId()).toBe('gym_gone')
  })

  it('is undefined on an empty table', async () => {
    expect(await getActiveGymProfile()).toBeUndefined()
  })

  it('switches, and rejects an unknown id', async () => {
    await ensureGymProfiles()
    await setActiveGymProfile('gym_home')
    expect((await getActiveGymProfile())?.id).toBe('gym_home')
    await expect(setActiveGymProfile('nope')).rejects.toThrow()
    expect(await activeId()).toBe('gym_home')
  })
})

describe('createGymProfile', () => {
  it('starts empty with default weights', async () => {
    await ensureGymProfiles()
    const p = await createGymProfile('  Garage ')
    expect(p.id).toMatch(/^gym_/)
    expect(p).toMatchObject({ name: 'Garage', equipmentIds: [], barWeightLb: 45, platesLb: [45, 35, 25, 10, 5, 2.5] })
    expect(await db.gymProfiles.get(p.id)).toEqual(p)
  })

  it('copies equipment and weights from another gym', async () => {
    await ensureGymProfiles()
    await updateGymProfile('gym_home', { platesLb: [45, 10], barWeightLb: 35 })
    const p = await createGymProfile('Copy', 'gym_home')
    expect(p).toMatchObject({ name: 'Copy', equipmentIds: ['barbell', 'squat_rack', 'flat_bench'], platesLb: [45, 10], barWeightLb: 35 })
    expect(p.id).not.toBe('gym_home')
  })

  it('rejects a bad, duplicate or unknown-source request', async () => {
    await ensureGymProfiles()
    await expect(createGymProfile('   ')).rejects.toThrow(/name/)
    await expect(createGymProfile('x'.repeat(31))).rejects.toThrow(/name/)
    await expect(createGymProfile('home gym')).rejects.toThrow(/already/)
    await expect(createGymProfile('Ok', 'missing')).rejects.toThrow()
    expect(await db.gymProfiles.count()).toBe(3)
  })
})

describe('updateGymProfile validation', () => {
  beforeEach(ensureGymProfiles)
  const bad: [string, Parameters<typeof updateGymProfile>[1]][] = [
    ['empty name', { name: '  ' }],
    ['long name', { name: 'x'.repeat(31) }],
    ['duplicate name, any case', { name: 'COMMERCIAL gym' }],
    ['unknown equipment', { equipmentIds: ['jetpack'] }],
    ['duplicate equipment', { equipmentIds: ['barbell', 'barbell'] }],
    ['zero bar', { barWeightLb: 0 }],
    ['NaN bar', { barWeightKg: NaN }],
    ['heavy lb bar', { barWeightLb: 221 }],
    ['heavy kg bar', { barWeightKg: 101 }],
    ['negative plate', { platesLb: [45, -5] }],
    ['Infinity plate', { platesKg: [Infinity] }],
    ['heavy plate', { platesKg: [101] }],
    ['duplicate plate', { platesLb: [45, 45] }],
    ['21 plates', { platesLb: Array.from({ length: 21 }, (_, i) => i + 1) }],
    ['zero dumbbell', { dumbbellWeightsLb: [0, 5] }],
    ['heavy dumbbell', { dumbbellWeightsKg: [301] }],
    ['duplicate dumbbell', { dumbbellWeightsLb: [5, 5] }],
    ['81 dumbbells', { dumbbellWeightsLb: Array.from({ length: 81 }, (_, i) => i + 1) }],
  ]
  it.each(bad)('rejects %s and saves nothing', async (_label, patch) => {
    const before = await db.gymProfiles.get('gym_home')
    await expect(updateGymProfile('gym_home', patch)).rejects.toThrow()
    expect(await db.gymProfiles.get('gym_home')).toEqual(before)
  })

  it('allows keeping its own name and rejects an unknown id', async () => {
    await expect(updateGymProfile('gym_home', { name: 'home gym' })).resolves.toMatchObject({ name: 'home gym' })
    await expect(updateGymProfile('nope', {})).rejects.toThrow()
  })

  it('trims the name and sorts plates heaviest first, dumbbells lightest first', async () => {
    const p = await updateGymProfile('gym_home', { name: ' Basement ', platesLb: [5, 45, 10], dumbbellWeightsKg: [20, 2.5, 10] })
    expect(p.name).toBe('Basement')
    expect(p.platesLb).toEqual([45, 10, 5])
    expect(p.dumbbellWeightsKg).toEqual([2.5, 10, 20])
    expect(await db.gymProfiles.get('gym_home')).toEqual(p)
  })
})

describe('deleteGymProfile', () => {
  it('activates the first remaining gym when the active one goes', async () => {
    await ensureGymProfiles()
    await deleteGymProfile('gym_commercial')
    expect(await db.gymProfiles.get('gym_commercial')).toBeUndefined()
    expect(await activeId()).toBe('gym_home')
  })

  it('keeps the active gym when another goes', async () => {
    await ensureGymProfiles()
    await deleteGymProfile('gym_home')
    expect(await activeId()).toBe('gym_commercial')
  })

  it('refuses the last gym', async () => {
    await ensureGymProfiles()
    await deleteGymProfile('gym_home')
    await deleteGymProfile('gym_travel')
    await expect(deleteGymProfile('gym_commercial')).rejects.toThrow(/only gym/)
    expect(await db.gymProfiles.count()).toBe(1)
  })
})

describe('barAndPlates', () => {
  it('feeds loadBar for lb and kg', async () => {
    await ensureGymProfiles()
    const p = await updateGymProfile('gym_home', { platesLb: [45, 10], platesKg: [20, 5] })
    const lb = barAndPlates(p, 'lb')
    expect(lb).toEqual({ bar: 45, plates: [45, 10] })
    expect(loadBar(155, lb.bar, lb.plates)).toEqual({ loadable: true, perSide: [45, 10] })
    expect(loadBar(160, lb.bar, lb.plates).loadable).toBe(false)
    const kg = barAndPlates(p, 'kg')
    expect(kg).toEqual({ bar: 20, plates: [20, 5] })
    expect(loadBar(70, kg.bar, kg.plates)).toEqual({ loadable: true, perSide: [20, 5] })
  })
})
