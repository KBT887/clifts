import type { CoachChoice } from '../db'
import { COACH_NAMES, coachAssetFor, type CoachAsset, type CoachPose, type CoachSex } from '../lib/coach'

export type CoachAvatarSize = 28 | 36 | 44 | 48

export interface CoachAvatarProps {
  asset?: CoachAsset
  choice?: CoachChoice
  pose?: CoachPose
  date?: Date
  size?: CoachAvatarSize
  className?: string
  onClick?: () => void
  ariaLabel?: string
  testId?: string
}

const SIZE_CLASS: Record<CoachAvatarSize, string> = {
  28: 'size-7',
  36: 'size-9',
  44: 'size-11',
  48: 'size-12',
}

/**
 * Calibrated shoulder-up bust crops so Theo & Tess's eyes sit ~44% down the circular frame
 * with chin and upper shoulders visible, reusing the existing full-body WebPs (0 kB new art).
 */
const BUST_CROP: Record<CoachSex, Record<CoachPose, string>> = {
  female: {
    kit: 'w-[132%] -translate-x-1/2 -translate-y-[5%]',
    ready: 'w-[158%] -translate-x-[54%] -translate-y-[5%]',
    form: 'w-[162%] -translate-x-[54%] -translate-y-[5%]',
    rest: 'w-[152%] -translate-x-[53%] -translate-y-[5%]',
    pr: 'w-[174%] -translate-x-1/2 -translate-y-[5%]',
  },
  male: {
    kit: 'w-[138%] -translate-x-1/2 -translate-y-[2%]',
    ready: 'w-[164%] -translate-x-[54%] -translate-y-[2%]',
    form: 'w-[166%] -translate-x-[54%] -translate-y-[2%]',
    rest: 'w-[156%] -translate-x-[53%] -translate-y-[2%]',
    pr: 'w-[178%] -translate-x-1/2 -translate-y-[2%]',
  },
}

function BustFallbackGlyph({ sex }: { sex: CoachSex }) {
  return (
    <svg viewBox="0 0 44 44" className="h-full w-full" aria-hidden="true">
      {sex === 'female' && (
        <path
          d="M27 10c4 0 7 3.5 7 8 0 2.5-1 5-2.5 6.5-.8-3-2-5.5-5-7z"
          fill="var(--bg-surface)"
          stroke="var(--text-ink)"
          strokeOpacity="0.3"
          strokeWidth="1"
        />
      )}
      <rect x="15" y="8" width="14" height="15" rx="6.5" fill="var(--text-ink)" fillOpacity="0.92" />
      <rect x="17.5" y="13" width="9" height="4" rx="2" fill="var(--bg-canvas)" />
      <path d="M10 38c1.5-7 5.5-10 12-10s10.5 3 12 10z" fill="var(--bg-canvas)" fillOpacity="0.86" />
    </svg>
  )
}

/** Circular shoulder-up coach bust portrait on the lit studio radial tile. */
export function CoachAvatar({
  asset: passedAsset,
  choice = 'both',
  pose = 'ready',
  date,
  size = 44,
  className = '',
  onClick,
  ariaLabel,
  testId,
}: CoachAvatarProps) {
  const asset = passedAsset ?? coachAssetFor(choice, pose, date)
  const frameClass = `coach-tile relative shrink-0 overflow-hidden rounded-full border-[1.5px] border-line-strong/60 select-none ${SIZE_CLASS[size]} ${className}`

  const inner = asset.artUrl ? (
    <img
      src={asset.artUrl}
      alt=""
      loading="lazy"
      decoding="async"
      className={`pointer-events-none absolute top-0 left-1/2 block h-auto max-w-none ${BUST_CROP[asset.sex][asset.pose]}`}
    />
  ) : (
    <BustFallbackGlyph sex={asset.sex} />
  )

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel ?? `${COACH_NAMES[asset.sex]}, your coach`}
        data-testid={testId}
        data-coach-asset={asset.assetId}
        className={`press block ${frameClass}`}
      >
        {inner}
      </button>
    )
  }

  return (
    <div aria-hidden="true" data-testid={testId} data-coach-asset={asset.assetId} className={frameClass}>
      {inner}
    </div>
  )
}

/** Overlapping 48 px Theo & Tess portrait pair for Onboarding Step 6 when Both is active. */
export function CoachDuoAvatar({
  pose = 'ready',
  date,
  size = 48,
  ringClass = 'ring-surface',
  testId,
}: {
  pose?: CoachPose
  date?: Date
  size?: CoachAvatarSize
  ringClass?: string
  testId?: string
}) {
  return (
    <div aria-hidden="true" data-testid={testId} className="flex shrink-0 items-center -space-x-2.5">
      <CoachAvatar choice="male" pose={pose} date={date} size={size} className={`ring-2 ${ringClass}`} />
      <CoachAvatar choice="female" pose={pose} date={date} size={size} className={`ring-2 ${ringClass}`} />
    </div>
  )
}
