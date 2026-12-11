import { useEffect, useState } from 'react'
import type { EquipmentId } from '../data/equipment'
import type { EquipmentIconArt } from '../data/equipmentIcons'

type Art = Record<EquipmentId, EquipmentIconArt>

// One lazy chunk shared by every icon, so the art stays out of the entry bundle.
let loaded: Art | undefined
let pending: Promise<Art> | undefined
function load(): Promise<Art> {
  if (!pending) {
    pending = import('../data/equipmentIcons').then((m) => (loaded = m.default))
    pending.catch(() => (pending = undefined)) // let a later mount retry
  }
  return pending
}

/** Four-layer pictogram in a 48x48 box; ink is currentColor. Renders the empty box until the chunk arrives. */
export function EquipmentIcon({ id, size = 40 }: { id: EquipmentId; size?: number }) {
  const [, setReady] = useState(0)
  useEffect(() => {
    if (loaded) return
    let live = true
    load().then(
      () => live && setReady((n) => n + 1),
      (e: unknown) => console.error(e),
    )
    return () => {
      live = false
    }
  }, [])
  const icon = loaded?.[id]
  const stroke = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' } as const
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true" className="block">
      {icon?.tint && <path d={icon.tint} fill="currentColor" fillRule="evenodd" opacity=".3" />}
      {icon?.fine && <path d={icon.fine} {...stroke} strokeWidth="1.25" />}
      {icon?.frame && <path d={icon.frame} {...stroke} strokeWidth="2.5" />}
      {icon?.mass && <path d={icon.mass} fill="currentColor" fillRule="evenodd" />}
    </svg>
  )
}
