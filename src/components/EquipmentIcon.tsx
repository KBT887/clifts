import { useEffect, useId, useState } from 'react'
import type { EquipmentId } from '../data/equipment'
import type { EquipmentIconArt, PathSet } from '../data/equipmentIcons'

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

function list(v: PathSet | undefined): readonly string[] {
  if (!v) return []
  return typeof v === 'string' ? [v] : v
}

function PlateLayer({ paths, colour, shadeId }: { paths: readonly string[]; colour: string; shadeId: string }) {
  if (paths.length === 0) return null
  return (
    <>
      {paths.map((d, i) => (
        <g key={i}>
          <path d={d} fill={colour} fillRule="evenodd" stroke="rgb(0 0 0 / 0.36)" strokeWidth="0.55" />
          <path d={d} fill={`url(#${shadeId})`} fillRule="evenodd" />
        </g>
      ))}
    </>
  )
}

/** Studio-lit physical hardware icon in a 48x48 box, matching MiniLoad's --hw-* material ramp. */
export function EquipmentIcon({ id, size = 40, className = 'block shrink-0' }: { id: EquipmentId; size?: number; className?: string }) {
  const uid = useId()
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
  const gSteelV = `${uid}-sv`
  const gSteelH = `${uid}-sh`
  const gSteelD = `${uid}-sd`
  const gRubber = `${uid}-rb`
  const gStackOn = `${uid}-so`
  const gStackOff = `${uid}-sf`
  const gShade = `${uid}-ps`

  const shroud = list(icon?.shroud)
  const steelH = list(icon?.steelH)
  const steelV = list(icon?.steelV)
  const steelD = list(icon?.steelD)
  const stackRest = list(icon?.stackRest)
  const stackActive = list(icon?.stackActive)
  const pad = list(icon?.pad)
  const plateBlue = list(icon?.plateBlue)
  const plateGreen = list(icon?.plateGreen)
  const plateYellow = list(icon?.plateYellow)
  const plateRed = list(icon?.plateRed)
  const steelFront = list(icon?.steelFront)

  const hasPlates = plateBlue.length > 0 || plateGreen.length > 0 || plateYellow.length > 0 || plateRed.length > 0
  const hasSteelV = steelV.length > 0 || steelFront.length > 0
  const hasStackOff = shroud.length > 0 || stackRest.length > 0

  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true" className={className}>
      {icon && (
        <>
          <defs>
            {hasSteelV && (
              <linearGradient id={gSteelV} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--hw-steel-mid)" />
                <stop offset="0.26" stopColor="var(--hw-steel-hi)" />
                <stop offset="0.54" stopColor="var(--hw-steel-mid)" />
                <stop offset="0.84" stopColor="var(--hw-steel-lo)" />
                <stop offset="1" stopColor="var(--hw-steel-rim)" />
              </linearGradient>
            )}
            {steelH.length > 0 && (
              <linearGradient id={gSteelH} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0" stopColor="var(--hw-steel-lo)" />
                <stop offset="0.34" stopColor="var(--hw-steel-hi)" />
                <stop offset="0.66" stopColor="var(--hw-steel-mid)" />
                <stop offset="1" stopColor="var(--hw-steel-lo)" />
              </linearGradient>
            )}
            {steelD.length > 0 && (
              <linearGradient id={gSteelD} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="var(--hw-steel-hi)" />
                <stop offset="0.42" stopColor="var(--hw-steel-mid)" />
                <stop offset="0.82" stopColor="var(--hw-steel-lo)" />
                <stop offset="1" stopColor="var(--hw-steel-rim)" />
              </linearGradient>
            )}
            {pad.length > 0 && (
              <linearGradient id={gRubber} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--hw-rubber-rim)" />
                <stop offset="0.18" stopColor="var(--hw-rubber-hi)" />
                <stop offset="0.48" stopColor="var(--hw-rubber-mid)" />
                <stop offset="0.84" stopColor="var(--hw-rubber-lo)" />
                <stop offset="1" stopColor="var(--hw-rubber-rim)" />
              </linearGradient>
            )}
            {stackActive.length > 0 && (
              <linearGradient id={gStackOn} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--hw-stack-hi)" />
                <stop offset="0.34" stopColor="var(--hw-stack-mid)" />
                <stop offset="1" stopColor="var(--hw-stack-lo)" />
              </linearGradient>
            )}
            {hasStackOff && (
              <linearGradient id={gStackOff} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--hw-stack-rest-hi)" />
                <stop offset="0.36" stopColor="var(--hw-stack-rest-mid)" />
                <stop offset="1" stopColor="var(--hw-stack-rest-lo)" />
              </linearGradient>
            )}
            {hasPlates && (
              <linearGradient id={gShade} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#fff" stopOpacity="0.34" />
                <stop offset="0.2" stopColor="#fff" stopOpacity="0.08" />
                <stop offset="0.5" stopColor="#000" stopOpacity="0" />
                <stop offset="0.78" stopColor="#000" stopOpacity="0.18" />
                <stop offset="0.94" stopColor="#000" stopOpacity="0.44" />
                <stop offset="1" stopColor="#fff" stopOpacity="0.12" />
              </linearGradient>
            )}
          </defs>

          {icon.shadow && <path d={icon.shadow} fill="rgb(0 0 0 / 0.25)" />}
          {shroud.map((d, i) => (
            <path key={`sh-${i}`} d={d} fill={`url(#${gStackOff})`} fillOpacity="0.55" stroke="var(--hw-groove)" strokeWidth="0.55" />
          ))}
          {steelH.map((d, i) => (
            <path key={`vh-${i}`} d={d} fill={`url(#${gSteelH})`} fillRule="evenodd" stroke="var(--hw-groove)" strokeWidth="0.6" strokeLinejoin="round" />
          ))}
          {steelD.map((d, i) => (
            <path key={`vd-${i}`} d={d} fill={`url(#${gSteelD})`} fillRule="evenodd" stroke="var(--hw-groove)" strokeWidth="0.6" strokeLinejoin="round" />
          ))}
          {steelV.map((d, i) => (
            <path key={`vv-${i}`} d={d} fill={`url(#${gSteelV})`} fillRule="evenodd" stroke="var(--hw-groove)" strokeWidth="0.6" strokeLinejoin="round" />
          ))}
          {icon.cable && (
            <>
              <path d={icon.cable} fill="none" stroke="var(--hw-groove)" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
              <path d={icon.cable} fill="none" stroke="var(--hw-steel-hi)" strokeWidth="0.9" strokeLinecap="round" strokeLinejoin="round" />
            </>
          )}
          {stackRest.map((d, i) => (
            <path key={`sr-${i}`} d={d} fill={`url(#${gStackOff})`} stroke="var(--hw-groove)" strokeWidth="0.5" />
          ))}
          {stackActive.map((d, i) => (
            <path key={`sa-${i}`} d={d} fill={`url(#${gStackOn})`} stroke="var(--hw-groove)" strokeWidth="0.5" />
          ))}
          {pad.map((d, i) => (
            <path key={`pd-${i}`} d={d} fill={`url(#${gRubber})`} fillRule="evenodd" stroke="var(--hw-groove)" strokeWidth="0.65" strokeLinejoin="round" />
          ))}
          <PlateLayer paths={plateBlue} colour="var(--plate-blue)" shadeId={gShade} />
          <PlateLayer paths={plateGreen} colour="var(--plate-green)" shadeId={gShade} />
          <PlateLayer paths={plateYellow} colour="var(--plate-yellow)" shadeId={gShade} />
          <PlateLayer paths={plateRed} colour="var(--plate-red)" shadeId={gShade} />
          {steelFront.map((d, i) => (
            <path key={`sf-${i}`} d={d} fill={`url(#${gSteelV})`} fillRule="evenodd" stroke="var(--hw-groove)" strokeWidth="0.55" strokeLinejoin="round" />
          ))}
          {icon.bore && <path d={icon.bore} fill="rgb(0 0 0 / 0.58)" stroke="rgb(255 255 255 / 0.16)" strokeWidth="0.3" />}
          {icon.groove && <path d={icon.groove} fill="none" stroke="rgb(0 0 0 / 0.36)" strokeWidth="0.65" strokeLinecap="round" strokeLinejoin="round" />}
          {icon.edge && <path d={icon.edge} fill="none" stroke="var(--hw-edge)" strokeWidth="0.75" strokeLinecap="round" strokeLinejoin="round" />}
        </>
      )}
    </svg>
  )
}
