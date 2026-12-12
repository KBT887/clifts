// Lift notes: one short plain-text note per lift, kept on this device and in the backup file.
// Loaded only by lazy screens and, on demand, by backup import: keep it out of the entry bundle.
import { db } from './schema'

export const MAX_NOTE = 280

/** The note as it is stored: trimmed. An empty result means "no note". */
export const cleanNote = (text: string) => text.trim()

/** The first invalid field of a stored note row, or null when it is sound. Used at the backup import boundary. */
export function badNoteField(input: object): string | null {
  const row = input as Record<string, unknown>
  if (typeof row.id !== 'string' || row.id === '') return 'id'
  if (typeof row.note !== 'string' || row.note.length > MAX_NOTE) return 'note'
  return null
}

/** The note on a lift, or undefined when there is none. Reads only: safe inside useLive. */
export async function getLiftNote(exerciseId: string): Promise<string | undefined> {
  const row = await db.liftNotes.get(exerciseId)
  return row && row.note !== '' ? row.note : undefined
}

/** Saves the trimmed note; an empty note removes it. Returns what was stored, or undefined when removed. */
export async function saveLiftNote(exerciseId: string, text: string): Promise<string | undefined> {
  const note = cleanNote(text)
  if (note.length > MAX_NOTE) throw new Error(`A note can be at most ${MAX_NOTE} characters.`)
  if (note === '') {
    await db.liftNotes.delete(exerciseId)
    return undefined
  }
  await db.liftNotes.put({ id: exerciseId, note })
  return note
}
