import { useRef } from 'react'
import { CoachKitBanner } from '../../components/CoachKitCredit'
import { CoachSilhouette, CoachSpotlight } from '../../components/CoachSpotlight'
import { getCoachKitForAsset } from '../../data/coachKits'
import type { CoachChoice, CoachStyle } from '../../db'
import { coachAssetFor, coachStyleLabel } from '../../lib/coach'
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
      <div className="coach-art-dual relative flex items-start justify-center">
        {theoAsset.artUrl ? (
          <img
            key={theoAsset.assetId}
            src={theoAsset.artUrl}
            alt=""
            data-coach-asset={theoAsset.assetId}
            className="coach-art-pair pointer-events-none relative z-[2] -mr-6 w-auto max-w-none select-none object-contain"
          />
        ) : (
          <CoachSilhouette sex="male" />
        )}
        {tessAsset.artUrl ? (
          <img
            key={tessAsset.assetId}
            src={tessAsset.artUrl}
            alt=""
            data-coach-asset={tessAsset.assetId}
            className="coach-art-pair pointer-events-none relative z-[1] -ml-6 w-auto max-w-none select-none object-contain"
          />
        ) : (
          <CoachSilhouette sex="female" />
        )}
      </div>
    ) : singleAsset.artUrl ? (
      <img
        key={singleAsset.assetId}
        src={singleAsset.artUrl}
        alt=""
        data-coach-asset={singleAsset.assetId}
        className="coach-art pointer-events-none relative w-auto max-w-none select-none object-contain"
      />
    ) : (
      <CoachSilhouette sex={singleAsset.sex} />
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
          <h3 id="coach-welcome-heading" data-testid="coach-welcome-heading" className="coach-greeting">
            {copy.greetingTop}
            <span className="coach-greeting-sub">{copy.greetingBottom}</span>
          </h3>

          <p data-testid="coach-welcome-line" className="text-[14px] leading-[20px] text-muted">
            <strong className="font-bold text-ink">{copy.leadPrefix}</strong> {copy.leadBody}
          </p>
        </>
      }
    >
      {/* Clean typographic personalized setup recap */}
      <ul aria-label="Your personalized setup" className="flex flex-wrap items-center gap-x-2 gap-y-1 t-small font-medium text-muted">
        <li className="text-ink font-semibold">{daysPerWeek} days / week</li>
        {goalChip && (
          <>
            <li aria-hidden="true">·</li>
            <li>{goalChip}</li>
          </>
        )}
        {gymName && (
          <>
            <li aria-hidden="true">·</li>
            <li>{gymName}</li>
          </>
        )}
      </ul>

      {/* Borderless hairline apparel partner credit */}
      <CoachKitBanner kit={welcomeKit} eyebrow="Coach kit" testId="welcome-kit-link" />

      {/* Live 1-tap Coach switcher */}
      <div ref={switcherRef} className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
        <span className="t-small font-semibold text-muted">Coach on deck</span>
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
                className={`press min-h-11 min-w-11 rounded-full px-3 t-small whitespace-nowrap ${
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
