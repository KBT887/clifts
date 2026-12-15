// A persisted generation counter for the local database.
//
// Undo tokens live in the tab that made the delete. Restoring a backup or wiping the data in ANOTHER tab used to
// leave that stale token able to re-insert rows into the replaced database. Every delete stamps its token with
// the current epoch; a restore or wipe writes a brand-new one, so old tokens (including "no epoch yet") stop matching.

import { db } from './schema'

export const UNDO_EPOCH_KEY = 'clifts.undoEpoch'

/** Current persisted undo epoch, or undefined on a fresh database. */
export async function readUndoEpoch(): Promise<string | undefined> {
  const row = await db.settings.get(UNDO_EPOCH_KEY)
  return typeof row?.value === 'string' && row.value ? row.value : undefined
}

/** A fresh epoch value. Uses a UUID so two tabs cannot ever mint the same one. */
export function newUndoEpoch(): string {
  return crypto.randomUUID()
}
