import { db } from './schema'

/** Discards an in-progress draft without saving to session history. */
export async function discardActiveSession(): Promise<void> {
  await db.activeSession.delete('current')
}
