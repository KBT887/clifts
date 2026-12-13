import { useState } from 'react'
import { COACH_NAMES, coachAssetFor, type CoachAsset, type CoachPose, type CoachSex } from '../lib/coach'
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
 * Clean geometric studio silhouette shown only while redrawn coach WebPs are pending in public/coach/.
 * Automatically replaced by the real WebP image as soon as public/coach/<assetId>.webp is present.
 */
function StudioFallbackGlyph({ sex, pose }: { sex: CoachSex; pose: CoachPose }) {
  const isFemale = sex === 'female'
  return (
    <svg viewBox="0 0 80 108" className="h-full w-full p-2" aria-hidden="true">
      {/* Soft ground shadow */}
      <ellipse cx="40" cy="99" rx="18" ry="3" fill="rgb(0 0 0 / 0.28)" />

      {/* Athletic head + subtle sleek visor (zero ghost motif) */}
      {isFemale && (
        <path
          d="M49 16c6 0 11 5 11 12 0 4-2 8-4 10-1-5-3-9-8-11z"
          fill="var(--bg-surface)"
          stroke="var(--text-ink)"
          strokeOpacity="0.28"
          strokeWidth="1.2"
        />
      )}
      <rect x="30" y="13" width="20" height="21" rx="9" fill="var(--text-ink)" fillOpacity="0.92" />
      <rect x="33.5" y="20" width="13" height="5.5" rx="2.75" fill="var(--bg-canvas)" />
      {/* Tiny C' Lifts red/green ear-pod accents */}
      <circle cx="29.5" cy="23.5" r="1.6" fill="var(--plate-red)" />
      <circle cx="50.5" cy="23.5" r="1.6" fill="var(--plate-green)" />

      {/* Torso (kit silhouette) */}
      <path
        d={
          isFemale
            ? 'M29 39c0-2.5 3-4 11-4s11 1.5 11 4l-2 22c-1 2-3 3-9 3s-8-1-9-3z'
            : 'M25 39c0-2.8 4-4.5 15-4.5s15 1.7 15 4.5l-3.5 23c-1 2-3.5 3-11.5 3s-10.5-1-11.5-3z'
        }
        fill="var(--bg-canvas)"
        fillOpacity="0.86"
      />

      {/* Pose-specific arms */}
      {pose === 'pr' ? (
        <>
          <path d="M27 42L16 22" stroke="var(--text-ink)" strokeOpacity="0.9" strokeWidth="6" strokeLinecap="round" />
          <path d="M53 42L64 22" stroke="var(--text-ink)" strokeOpacity="0.9" strokeWidth="6" strokeLinecap="round" />
        </>
      ) : pose === 'form' ? (
        <>
          <path d="M27 43L18 30" stroke="var(--text-ink)" strokeOpacity="0.9" strokeWidth="5.5" strokeLinecap="round" />
          <path d="M53 43L59 61" stroke="var(--text-ink)" strokeOpacity="0.9" strokeWidth="5.5" strokeLinecap="round" />
        </>
      ) : pose === 'rest' ? (
        <>
          <path d="M27 43L20 56L26 62" fill="none" stroke="var(--text-ink)" strokeOpacity="0.9" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M53 43L61 52" stroke="var(--text-ink)" strokeOpacity="0.9" strokeWidth="5.5" strokeLinecap="round" />
        </>
      ) : (
        <>
          <path d="M26 42L19 63" stroke="var(--text-ink)" strokeOpacity="0.9" strokeWidth="5.8" strokeLinecap="round" />
          <path d="M54 42L61 63" stroke="var(--text-ink)" strokeOpacity="0.9" strokeWidth="5.8" strokeLinecap="round" />
        </>
      )}

      {/* Legs */}
      <path d="M33.5 64L31 94" stroke="var(--text-ink)" strokeOpacity="0.9" strokeWidth="6.5" strokeLinecap="round" />
      <path d="M46.5 64L49 94" stroke="var(--text-ink)" strokeOpacity="0.9" strokeWidth="6.5" strokeLinecap="round" />
      {/* Shorts / leggings accent band */}
      <rect x="28.5" y="60" width="23" height="12" rx="4" fill="var(--bg-surface-2)" />
    </svg>
  )
}

/**
 * Coach figure standing on the WCAG-verified lit studio tile (Figma One sweep/Coach spot).
 * Renders the redrawn WebP from public/coach/ when present, or the clean studio glyph until ready.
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
      <StudioFallbackGlyph sex={asset.sex} pose={asset.pose} />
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
