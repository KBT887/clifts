import { db, type Exercise } from './schema'

export async function listLifts(): Promise<Exercise[]> {
  const rows = await db.exercises.toArray()
  return rows.sort((a, b) => a.name.localeCompare(b.name))
}
