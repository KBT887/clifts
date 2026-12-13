import type { CoachChoice } from '../db/settings'
import { APPAREL_PARTNER, getCoachKitForAsset, kitPrimaryUrl, type CoachKit } from '../data/coachKits'
import { coachAssetFor, type CoachAsset, type CoachPose } from '../lib/coach'

function ExternalArrowIcon({ className = 'size-3.5 shrink-0' }: { className?: string }) {
  return (
    <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M4.5 9.5L9.5 4.5M5.25 4.5H9.5V8.75" />
    </svg>
  )
}

export interface CoachKitBannerProps {
  /** Exact kit being worn, or null when displaying a dual-coach general partner credit (e.g. Onboarding Both). */
  kit: CoachKit | null
  eyebrow?: string
  ctaLabel?: string
  testId?: string
  className?: string
}

/**
 * Tasteful Studio Glass apparel partner link row for spotlight cards (CoachWelcome, DailyCoachCheckin, Finish).
 * Zero tracking parameters; clear Gym Buddies Athleisure brand attribution + gymbuddies.online domain.
 */
export function CoachKitBanner({
  kit,
  eyebrow = "Today's outfit",
  ctaLabel = APPAREL_PARTNER.domain,
  testId,
  className = '',
}: CoachKitBannerProps) {
  const href = kit ? kitPrimaryUrl(kit) : APPAREL_PARTNER.url
  const title = kit ? kit.name : `Kits by ${APPAREL_PARTNER.brand}`
  const attribution = kit ? `Kit by ${APPAREL_PARTNER.brand}` : 'Apparel partner'

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-testid={testId}
      className={`press recessed-track hover-dim flex w-full flex-col gap-1.5 rounded-2xl px-3.5 py-2.5 text-left ${className}`}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="truncate text-[11px] leading-[15px] font-bold uppercase tracking-[0.06em] text-muted">{eyebrow}</span>
        <span className="glass-pill inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold whitespace-nowrap text-ink">
          <span>{ctaLabel}</span>
          <ExternalArrowIcon className="size-3 shrink-0" />
        </span>
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[13.5px] leading-[18px] font-semibold text-ink">{title}</span>
        <span className="block truncate text-[11.5px] leading-[16px] text-muted">{attribution}</span>
      </span>
    </a>
  )
}

export interface TodayKitCreditProps {
  choice: CoachChoice
  pose?: CoachPose
  date: Date
  asset?: CoachAsset
  testId?: string
  className?: string
}

/**
 * Compact 1-line Studio Glass kit credit for Today and RestDayBriefing.
 * Lazy-loaded from Today so coachKits stays out of the cold entry bundle (+0 entry modules).
 */
export function TodayKitCredit({
  choice,
  pose = 'kit',
  date,
  asset: passedAsset,
  testId = 'today-kit-link',
  className = '',
}: TodayKitCreditProps) {
  const asset = passedAsset ?? coachAssetFor(choice, pose, date)
  const kit = getCoachKitForAsset(asset)
  return (
    <a
      href={kitPrimaryUrl(kit)}
      target="_blank"
      rel="noopener noreferrer"
      data-testid={testId}
      aria-label={`Today's kit: ${kit.name}, by ${APPAREL_PARTNER.brand} at ${APPAREL_PARTNER.domain}`}
      className={`press onb-info hover-dim flex min-h-9 w-full items-center justify-between gap-2.5 rounded-xl px-3 py-1.5 text-left ${className}`}
    >
      <span className="min-w-0 flex-1 truncate text-[12px] leading-[16px] text-muted">
        <span className="font-semibold text-ink">Today&apos;s kit</span>
        {' · '}
        <span>{kit.name}</span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 text-[12px] leading-[16px] font-semibold whitespace-nowrap text-ink">
        <span>{APPAREL_PARTNER.domain}</span>
        <ExternalArrowIcon className="size-3 shrink-0 text-muted" />
      </span>
    </a>
  )
}

export interface SettingsKitLinkProps {
  choice: CoachChoice
  date?: Date
}

/** Clean coach kit row inside Settings under Coach (hidden when Show the coach is off). */
export function SettingsKitLink({ choice, date }: SettingsKitLinkProps) {
  const asset = coachAssetFor(choice, 'kit', date)
  const kit = getCoachKitForAsset(asset)
  return (
    <a
      href={kitPrimaryUrl(kit)}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="settings-coach-kit-link"
      className="press hover-surface mt-3 flex w-full flex-col gap-1 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-left"
    >
      <span className="flex items-center justify-between gap-2">
        <span className="text-[11px] leading-[15px] font-bold uppercase tracking-[0.06em] text-muted">Today&apos;s kit</span>
        <span className="inline-flex shrink-0 items-center gap-1 t-small font-semibold whitespace-nowrap text-ink">
          <span>{APPAREL_PARTNER.domain}</span>
          <ExternalArrowIcon className="size-3.5 shrink-0 text-muted" />
        </span>
      </span>
      <span className="block truncate t-small font-semibold text-ink">{kit.name}</span>
      <span className="block truncate text-[12px] leading-[16px] text-muted">Kit by {APPAREL_PARTNER.brand}</span>
    </a>
  )
}
