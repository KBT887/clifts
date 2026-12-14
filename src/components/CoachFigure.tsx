import { useState } from 'react'
import { COACH_NAMES, coachAssetFor, type CoachAsset, type CoachPose } from '../lib/coach'
import type { CoachChoice } from '../db/settings'

export interface CoachFigureProps {
  /** Pass a pre-resolved asset or let CoachFigure resolve today's asset from coachChoice + pose. */
  asset?: CoachAsset
  choice?: CoachChoice
  pose?: CoachPose
  date?: Date
  /** Width/height utility classes for the lit studio tile. */
  className?: string
  /** Omit the tile backdrop/border when nested inside a shared coach-tile container (e.g. Both card). */
  plain?: boolean
  /** When set, wraps the tile in a >= 48px tappable button (e.g. Today -> Coach sheet). */
  onClick?: () => void
  ariaLabel?: string
  testId?: string
}

/**
 * Coach figure standing on the lit studio tile.
 * Renders the Tone C WebP from public/coach/ when available, falling back cleanly if offline before cache warm.
 */
export function CoachFigure({
  asset: passedAsset,
  choice = 'both',
  pose = 'kit',
  date,
  className = 'h-[112px] w-[84px]',
  plain = false,
  onClick,
  ariaLabel,
  testId,
}: CoachFigureProps) {
  const asset = passedAsset ?? coachAssetFor(choice, pose, date)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const tileClass = `${plain ? '' : 'coach-tile border border-line/70 '}relative overflow-hidden rounded-xl select-none ${className}`
  const inner =
    asset.artUrl && failedUrl !== asset.artUrl ? (
      <img
        src={asset.artUrl}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setFailedUrl(asset.artUrl)}
        className="h-full w-full object-contain object-bottom p-1"
      />
    ) : (
      <span aria-hidden="true" className="grid size-full place-items-center t-title text-ink/70">
        {COACH_NAMES[asset.sex]}
      </span>
    )

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel ?? `${COACH_NAMES[asset.sex]}, your coach, in today's kit`}
        data-testid={testId}
        data-coach-asset={asset.assetId}
        className={`press block min-h-12 min-w-12 shrink-0 ${tileClass}`}
      >
        {inner}
      </button>
    )
  }

  return (
    <div
      aria-hidden="true"
      data-testid={testId}
      data-coach-asset={asset.assetId}
      className={`shrink-0 ${tileClass}`}
    >
      {inner}
    </div>
  )
}
