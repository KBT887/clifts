import { db } from '../../db/schema'
import type { PriorSet } from '../../lib/setRecords'

/** Every set ever saved for `exerciseId`: what the record marks are judged against. Read-only; uses the existing [exerciseId+completedAt] index. */
export const listPriorSets = (exerciseId: string): Promise<PriorSet[]> =>
  db.loggedSets.where('[exerciseId+completedAt]').between([exerciseId, ''], [exerciseId, '￿']).toArray()
