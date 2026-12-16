import { useCallback, useEffect, useState } from 'react'
import { getSettings, updateSettings } from '../../db/settings'

/** An imported backup can hold anything under this key: keep only a clean list of strings. */
export function cleanHidden(v: unknown): string[] {
  return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : []
}

/** Lifts hidden from the swap sheet, read each time the sheet opens, written only on a tap. */
export function useHiddenSwaps(open: boolean) {
  const [hidden, setHidden] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    let live = true
    getSettings()
      .then((s) => live && setHidden(cleanHidden(s.hiddenSwapLifts)))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [open])

  const set = useCallback((next: string[]) => {
    setHidden(next)
    void updateSettings({ hiddenSwapLifts: next }).catch(() => {})
  }, [])

  return { hidden, hide: (id: string) => set([...hidden, id]), unhide: (id: string) => set(hidden.filter((x) => x !== id)) }
}
