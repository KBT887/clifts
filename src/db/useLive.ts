import { liveQuery } from 'dexie'
import { useEffect, useState } from 'react'

/**
 * Runs a read from this folder (listLifts, listRoutines, getActiveGymProfile ...) and runs it again
 * whenever the tables it read change. `undefined` until the first result arrives.
 */
export function useLive<T>(query: () => Promise<T>, deps: readonly unknown[] = []): T | undefined {
  const [value, setValue] = useState<T>()
  useEffect(() => {
    const sub = liveQuery(query).subscribe({ next: setValue, error: (e) => console.error(e) })
    return () => sub.unsubscribe()
    // The caller lists what the query closes over, as with useEffect.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return value
}
