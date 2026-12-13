import { CoachKitBanner } from '../../components/CoachKitCredit'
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
    <svg viewBox="0 0 120 180" className="mt-10 h-56 w-auto opacity-85" aria-hidden="true">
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
}

/**
 * Direction 2: Editorial Briefing Spotlight — full-screen post-personalization coach welcome.
 * Pairs an eye-level Tone C studio portrait with an overlapping frosted Briefing Card and setup chips.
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
}: CoachWelcomeProps) {
  const theoAsset = coachAssetFor('male', 'ready')
  const tessAsset = coachAssetFor('female', 'ready')
  const singleAsset = choice === 'female' ? tessAsset : theoAsset
  const welcomeKit = choice === 'both' ? null : getCoachKitForAsset(singleAsset)
  const cleanTemplate = templateName
    ? templateName.replace(/^\d+-Day\s+/i, `${daysPerWeek}-day `).replace(/\s*\([^)]*\)$/, '').replace(/\//g, ' / ')
    : `${daysPerWeek}-day`
  const copy = coachWelcomeCopy(choice, firstName, cleanTemplate, gymName)
  const goalChip = goalIntent ? GOAL_CHIP_LABEL[goalIntent] : null

  return (
    <section
      data-testid="coach-welcome-screen"
      aria-labelledby="coach-welcome-heading"
      className="pt-1 pb-2"
    >
      {/* Eye-level rim-lit Studio Glass spotlight hero */}
      <div className="coach-spotlight-hero coach-welcome-hero-in relative flex h-[296px] items-start justify-center overflow-hidden rounded-[28px]">
        <div className="absolute inset-x-3.5 top-3.5 z-10 flex items-center justify-between gap-2">
          <span className="easy-pill inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[12px] font-bold leading-none whitespace-nowrap">
            <span className="size-1.5 rounded-full bg-[var(--emerald-dot)]" aria-hidden="true" />
            {copy.badge}
          </span>
          <span className="coach-spotlight-tag inline-flex h-7 items-center rounded-full px-3 text-[11.5px] font-semibold leading-none whitespace-nowrap">
            {copy.speaker} · {coachStyleLabel(coachStyle)}
          </span>
        </div>

        {choice === 'both' ? (
          <div className="relative top-7 z-[2] flex items-start justify-center">
            {theoAsset.artUrl ? (
              <img
                key={theoAsset.assetId}
                src={theoAsset.artUrl}
                alt=""
                data-coach-asset={theoAsset.assetId}
                className="pointer-events-none relative z-[2] -mr-10 h-[396px] w-auto max-w-none select-none object-contain drop-shadow-[0_14px_20px_rgba(0,0,0,0.34)]"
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
                className="pointer-events-none relative z-[1] -ml-10 h-[396px] w-auto max-w-none select-none object-contain drop-shadow-[0_14px_20px_rgba(0,0,0,0.34)]"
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
            className="pointer-events-none relative top-5 z-[2] h-[460px] w-auto max-w-none select-none object-contain drop-shadow-[0_16px_24px_rgba(0,0,0,0.34)]"
          />
        ) : (
          <SilhouetteFallback sex={singleAsset.sex} />
        )}

        <div className="coach-spotlight-fade pointer-events-none absolute inset-x-0 bottom-0 z-[4] h-28" aria-hidden="true" />
      </div>

      {/* Overlapping frosted Satin Briefing Card */}
      <div className="satin-card coach-welcome-card-in relative z-10 -mt-9 flex flex-col gap-3 rounded-3xl border border-line bg-surface p-4">
        <p className="easy-ink text-[11px] font-bold uppercase tracking-[0.08em]">
          Personalized for you
        </p>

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
        <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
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
                  onClick={() => onChangeChoice(id)}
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
      </div>
    </section>
  )
}
