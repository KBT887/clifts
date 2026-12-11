import { EQUIPMENT } from '../data/equipment'
import { GYM_PRESETS } from '../data/gymPresets'
import { DEFAULT_BAR, DEFAULT_PLATES } from '../lib/plates'
import type { UnitSystem } from './index'
import { db, type GymProfile } from './schema'

const KNOWN_EQUIPMENT: ReadonlySet<string> = new Set(EQUIPMENT.map((e) => e.id))
const range = (from: number, to: number, step: number) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step)

export const MAX_NAME = 30

function defaultProfile(id: string, name: string, equipmentIds: string[]): GymProfile {
  return {
    id,
    name,
    equipmentIds,
    barWeightLb: DEFAULT_BAR.lb,
    barWeightKg: DEFAULT_BAR.kg,
    platesLb: [...DEFAULT_PLATES.lb],
    platesKg: [...DEFAULT_PLATES.kg],
    dumbbellWeightsLb: range(5, 100, 5),
    dumbbellWeightsKg: range(2.5, 50, 2.5),
    autoWarmupSets: true,
  }
}

/** Boot: when the table is empty, add the three GYM_PRESETS as profiles (same ids, default weights) and make the first active. Idempotent. */
export async function ensureGymProfiles(): Promise<void> {
  await db.transaction('rw', db.gymProfiles, db.settings, async () => {
    if ((await db.gymProfiles.count()) > 0) return
    await db.gymProfiles.bulkAdd(GYM_PRESETS.map((p) => defaultProfile(p.id, p.name, [...p.equipmentIds])))
    await db.settings.put({ key: 'activeGymProfileId', value: GYM_PRESETS[0].id })
  })
}

/** The presets first, in preset order, then the user's own gyms by name. */
export async function listGymProfiles(): Promise<GymProfile[]> {
  const all = await db.gymProfiles.toArray()
  const rank = (id: string) => {
    const i = GYM_PRESETS.findIndex((p) => p.id === id)
    return i < 0 ? GYM_PRESETS.length : i
  }
  return all.sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name))
}

/** The active profile; the first profile when the stored id is stale; `undefined` only while the table is still empty. Never writes. */
export async function getActiveGymProfile(): Promise<GymProfile | undefined> {
  const [row, all] = await Promise.all([db.settings.get('activeGymProfileId'), listGymProfiles()])
  return all.find((p) => p.id === row?.value) ?? all[0]
}

/** Stores settings.activeGymProfileId. Rejects for an unknown id. */
export async function setActiveGymProfile(id: string): Promise<void> {
  await db.transaction('rw', db.gymProfiles, db.settings, async () => {
    if (!(await db.gymProfiles.get(id))) throw new Error('That gym no longer exists.')
    await db.settings.put({ key: 'activeGymProfileId', value: id })
  })
}

function checkName(raw: string, others: GymProfile[]): string {
  const name = raw.trim()
  if (name.length < 1 || name.length > MAX_NAME) throw new Error(`Give the gym a name of 1 to ${MAX_NAME} characters.`)
  if (others.some((o) => o.name.toLowerCase() === name.toLowerCase())) throw new Error('You already have a gym with that name.')
  return name
}

function checkList(list: number[], label: string, max: number, maxCount: number, unit: UnitSystem | 'any', order: 'desc' | 'asc'): number[] {
  const u = unit === 'any' ? '' : ` ${unit}`
  if (!Array.isArray(list) || list.some((n) => typeof n !== 'number' || !Number.isFinite(n) || n <= 0)) throw new Error(`Every ${label} size must be a number above 0.`)
  if (list.some((n) => n > max)) throw new Error(`A ${label} size can be at most ${max}${u}.`)
  if (new Set(list).size !== list.length) throw new Error(`Each ${label} size can be listed once.`)
  if (list.length > maxCount) throw new Error(`A gym can hold at most ${maxCount} ${label} sizes.`)
  return [...list].sort((a, b) => (order === 'desc' ? b - a : a - b))
}

function checkBar(n: number, unit: UnitSystem): number {
  const max = unit === 'lb' ? 220 : 100
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) throw new Error(`The bar weight in ${unit} must be a number above 0.`)
  if (n > max) throw new Error(`The bar weight can be at most ${max} ${unit}.`)
  return n
}

function validate(p: GymProfile, others: GymProfile[]): GymProfile {
  if (!Array.isArray(p.equipmentIds) || p.equipmentIds.some((id) => !KNOWN_EQUIPMENT.has(id))) throw new Error('One of the equipment items is not recognised.')
  if (new Set(p.equipmentIds).size !== p.equipmentIds.length) throw new Error('Each equipment item can be listed once.')
  return {
    ...p,
    name: checkName(p.name, others),
    barWeightLb: checkBar(p.barWeightLb, 'lb'),
    barWeightKg: checkBar(p.barWeightKg, 'kg'),
    platesLb: checkList(p.platesLb, 'plate', 100, 20, 'lb', 'desc'),
    platesKg: checkList(p.platesKg, 'plate', 100, 20, 'kg', 'desc'),
    dumbbellWeightsLb: checkList(p.dumbbellWeightsLb, 'dumbbell', 300, 80, 'lb', 'asc'),
    dumbbellWeightsKg: checkList(p.dumbbellWeightsKg, 'dumbbell', 300, 80, 'kg', 'asc'),
  }
}

/** A new gym. Copies equipment and weights from `copyFromId`, else starts with nothing checked and the default weights. */
export async function createGymProfile(name: string, copyFromId?: string): Promise<GymProfile> {
  return db.transaction('rw', db.gymProfiles, async () => {
    const all = await db.gymProfiles.toArray()
    const source = copyFromId === undefined ? undefined : all.find((p) => p.id === copyFromId)
    if (copyFromId !== undefined && !source) throw new Error('The gym to copy no longer exists.')
    const id = 'gym_' + crypto.randomUUID()
    const base = source
      ? { ...source, id, equipmentIds: [...source.equipmentIds], platesLb: [...source.platesLb], platesKg: [...source.platesKg], dumbbellWeightsLb: [...source.dumbbellWeightsLb], dumbbellWeightsKg: [...source.dumbbellWeightsKg] }
      : defaultProfile(id, name, [])
    const profile = { ...base, name: checkName(name, all) }
    await db.gymProfiles.add(profile)
    return profile
  })
}

/** Validates the whole profile after the patch and saves it. Rejects with a readable Error. */
export async function updateGymProfile(id: string, patch: Partial<Omit<GymProfile, 'id'>>): Promise<GymProfile> {
  return db.transaction('rw', db.gymProfiles, async () => {
    const all = await db.gymProfiles.toArray()
    const current = all.find((p) => p.id === id)
    if (!current) throw new Error('That gym no longer exists.')
    const next = validate({ ...current, ...patch, id }, all.filter((p) => p.id !== id))
    await db.gymProfiles.put(next)
    return next
  })
}

/** Refuses to delete the last profile. Deleting the active one activates another. */
export async function deleteGymProfile(id: string): Promise<void> {
  await db.transaction('rw', db.gymProfiles, db.settings, async () => {
    const all = await listGymProfiles()
    if (!all.some((p) => p.id === id)) return
    if (all.length === 1) throw new Error('This is your only gym, so it cannot be deleted. Add another gym first.')
    const active = (await db.settings.get('activeGymProfileId'))?.value
    await db.gymProfiles.delete(id)
    if (active === id || !all.some((p) => p.id === active)) {
      await db.settings.put({ key: 'activeGymProfileId', value: all.find((p) => p.id !== id)!.id })
    }
  })
}

/** What loadBar needs from a profile: `loadBar(total, bar, plates)`. */
export function barAndPlates(profile: GymProfile, unit: UnitSystem): { bar: number; plates: number[] } {
  return unit === 'lb' ? { bar: profile.barWeightLb, plates: profile.platesLb } : { bar: profile.barWeightKg, plates: profile.platesKg }
}
