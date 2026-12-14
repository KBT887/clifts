import { useRef } from 'react'
import { CoachKitBanner } from '../../components/CoachKitCredit'
import { CoachSpotlight } from '../../components/CoachSpotlight'
import { getCoachKitForAsset } from '../../data/coachKits'
import type { CoachChoice, CoachStyle } from '../../db'
import { coachAssetFor, coachStyleLabel, type CoachSex } from '../../lib/coach'
import type { DaysPerWeek } from '../../lib/matcher'
import { coachWelcomeCopy } from './coachWelcomeCopy'
import type { GoalIntent } from './steps'

const COACH_TABS: readonly [CoachChoice, string][] = [
  ['male', 'Theo'],
  ['both', 'Both'],
  ['female', 'Tess'],
]

const GOAL_CHIP_LABEL: Record<GoalIntent, string> = {
  muscle: 'Build muscle',
  strength: 'Get stronger',
  lean: 'Lose weight',
}

function SilhouetteFallback({ sex }: { sex: CoachSex }) {
  return (
    <svg viewBox="0 0 120 180" className="mt-14 h-64 w-auto opacity-85" aria-hidden="true">
      {sex === 'female' && (
        <path
          d="M72 24c10 0 16 8 16 18 0 6-2.5 11.5-6.5 15-2-7-5-13-12-17z"
          fill="var(--bg-surface)"
          stroke="var(--text-ink)"
          strokeOpacity="0.28"
          strokeWidth="2"
        />
      )}
      <circle cx="60" cy="40" r="20" fill="var(--text-ink)" fillOpacity="0.88" />
      <path d="M28 118c4-28 16-42 32-42s28 14 32 42v42H28z" fill="var(--text-ink)" fillOpacity="0.72" />
    </svg>
  )
}

export interface CoachWelcomeProps {
  choice: CoachChoice
  onChangeChoice: (next: CoachChoice) => void
  firstName: string
  coachStyle: CoachStyle
  daysPerWeek: DaysPerWeek
  goalIntent: GoalIntent | null
  gymName: string
  templateName?: string | null
  fineTuned?: boolean
}

/**
 * Direction 2: Editorial Briefing Spotlight — full-screen post-personalization coach welcome.
 * Pairs a 3/4 rim-lit Tone C portrait (shorts/bottoms visible by default) with a draggable
 * frosted Briefing Card that pulls down cleanly to reveal the complete head-to-sneakers outfit.
 */
export function CoachWelcome({
  choice,
  onChangeChoice,
  firstName,
  coachStyle,
  daysPerWeek,
  goalIntent,
  gymName,
  templateName,
  fineTuned = false,
}: CoachWelcomeProps) {
  const theoAsset = coachAssetFor('male', 'ready')
  const tessAsset = coachAssetFor('female', 'ready')
  const singleAsset = choice === 'female' ? tessAsset : theoAsset
  const welcomeKit = choice === 'both' ? null : getCoachKitForAsset(singleAsset)
  const cleanTemplate = templateName
    ? fineTuned
      ? templateName
      : templateName.replace(/^\d+-Day\s+/i, `${daysPerWeek}-day `).replace(/\s*\([^)]*\)$/, '').replace(/\//g, ' / ')
    : `${daysPerWeek}-day`
  const copy = coachWelcomeCopy(choice, firstName, cleanTemplate, gymName, fineTuned)
  const goalChip = goalIntent ? GOAL_CHIP_LABEL[goalIntent] : null
  const switcherRef = useRef<HTMLDivElement>(null)

  const handleSelectCoach = (next: CoachChoice) => {
    onChangeChoice(next)
    const dialog = switcherRef.current?.closest('dialog')
    if (dialog && dialog.scrollTop > 0) {
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      dialog.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' })
    }
  }

  const art =
    choice === 'both' ? (
      <div className="relative top-[42px] z-[2] flex items-start justify-center">
        {theoAsset.artUrl ? (
          <img
            key={theoAsset.assetId}
            src={theoAsset.artUrl}
            alt=""
            data-coach-asset={theoAsset.assetId}
            className="pointer-events-none relative z-[2] -mr-6 h-[320px] w-auto max-w-none select-none object-contain drop-shadow-[0_14px_20px_rgba(0,0,0,0.32)]"
          />
        ) : (
          <SilhouetteFallback sex="male" />
        )}
        {tessAsset.artUrl ? (
          <img
            key={tessAsset.assetId}
            src={tessAsset.artUrl}
            alt=""
            data-coach-asset={tessAsset.assetId}
            className="pointer-events-none relative z-[1] -ml-6 h-[320px] w-auto max-w-none select-none object-contain drop-shadow-[0_14px_20px_rgba(0,0,0,0.32)]"
          />
        ) : (
          <SilhouetteFallback sex="female" />
        )}
      </div>
    ) : singleAsset.artUrl ? (
      <img
        key={singleAsset.assetId}
        src={singleAsset.artUrl}
        alt=""
        data-coach-asset={singleAsset.assetId}
        className="pointer-events-none relative top-[18px] z-[2] h-[350px] w-auto max-w-none select-none object-contain drop-shadow-[0_14px_22px_rgba(0,0,0,0.32)]"
      />
    ) : (
      <SilhouetteFallback sex={singleAsset.sex} />
    )

  return (
    <CoachSpotlight
      testId="coach-welcome-screen"
      labelledBy="coach-welcome-heading"
      badge={copy.badge}
      tag={`${copy.speaker} · ${coachStyleLabel(coachStyle)}`}
      art={art}
      dual={choice === 'both'}
      eyebrow="Personalized for you"
      intro={
        <>
          <h3
            id="coach-welcome-heading"
            data-testid="coach-welcome-heading"
            className="text-[24px] leading-[29px] font-extrabold tracking-[-0.5px] text-ink"
            style={{ fontStretch: '125%' }}
          >
            {copy.greetingTop}
            <br />
            {copy.greetingBottom}
          </h3>

          <p
            data-testid="coach-welcome-line"
            className="border-l-[2.5px] border-ink pl-3 text-[14px] leading-[20px] text-muted"
          >
            <strong className="font-bold text-ink">{copy.leadPrefix}</strong> {copy.leadBody}
          </p>
        </>
      }
    >
      {/* Personalized setup recap chips */}
      <ul aria-label="Your personalized setup" className="flex flex-wrap gap-1.5">
        <li className="recessed-track inline-flex h-7 items-center rounded-full px-2.5 text-[11px] font-semibold whitespace-nowrap text-ink">
          {daysPerWeek} days / week
        </li>
        {goalChip && (
          <li className="recessed-track inline-flex h-7 items-center rounded-full px-2.5 text-[11px] font-semibold whitespace-nowrap text-ink">
            {goalChip}
          </li>
        )}
        {gymName && (
          <li className="recessed-track inline-flex h-7 items-center rounded-full px-2.5 text-[11px] font-semibold whitespace-nowrap text-ink">
            {gymName}
          </li>
        )}
      </ul>

      {/* Apparel partner kit credit (zero tracking params) */}
      <CoachKitBanner
        kit={welcomeKit}
        eyebrow="Coach kit"
        ctaLabel="View kit · gymbuddies.online"
        testId="welcome-kit-link"
      />

      {/* Live 1-tap Coach switcher */}
      <div ref={switcherRef} className="flex items-center justify-between gap-2 border-t border-line pt-2.5">
        <span className="text-[12.5px] font-semibold text-muted">Coach on deck</span>
        <div
          role="group"
          aria-label="Coach on deck"
          className="recessed-track inline-grid grid-cols-3 gap-0.5 rounded-full p-1"
        >
          {COACH_TABS.map(([id, label]) => {
            const active = choice === id
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => handleSelectCoach(id)}
                className={`press min-h-8 rounded-full px-3 text-[12px] whitespace-nowrap ${
                  active ? 'track-pill-active font-bold' : 'font-semibold text-muted hover-dim'
                }`}
              >
                {label}
              </button>
            )
          })}
        </div>
      </div>
    </CoachSpotlight>
  )
}
