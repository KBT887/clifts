import { beforeEach, describe, expect, it } from 'vitest'
import { exportBackupJson, getSettings, importBackupJson, updateSettings } from '../../db'
import { db } from '../../db/schema'
import { cleanHidden } from './hiddenSwaps'

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('hidden swap lifts', () => {
  it('defaults to none and is saved through settings', async () => {
    expect(cleanHidden((await getSettings()).hiddenSwapLifts)).toEqual([])
    await updateSettings({ hiddenSwapLifts: ['cable_chest_fly'] })
    expect((await getSettings()).hiddenSwapLifts).toEqual(['cable_chest_fly'])
  })

  it('survives export and import', async () => {
    await updateSettings({ hiddenSwapLifts: ['leg_extension', 'cable_chest_fly'] })
    const blob = await exportBackupJson()
    await Promise.all(db.tables.map((t) => t.clear()))
    await importBackupJson(blob)
    expect((await getSettings()).hiddenSwapLifts).toEqual(['leg_extension', 'cable_chest_fly'])
  })

  it('reads a wrong shape from an import as an empty or cleaned list', async () => {
    for (const bad of ['oops', 7, { a: 1 }, null]) expect(cleanHidden(bad)).toEqual([])
    expect(cleanHidden(['a', 3, null, 'a', 'b'])).toEqual(['a', 'b'])
    const good = JSON.parse(await (await exportBackupJson()).text())
    good.tables.settings = [{ key: 'hiddenSwapLifts', value: 'not-an-array' }]
    await importBackupJson(new Blob([JSON.stringify(good)]))
    expect(cleanHidden((await getSettings()).hiddenSwapLifts)).toEqual([])
  })
})
