import { useEffect, useMemo, useState } from 'react'
import '../onboarding/welcomeTagline.css'
import { Button } from '../../components/Button'
import { CoachKitBanner } from '../../components/CoachKitCredit'
import { CoachSpotlight } from '../../components/CoachSpotlight'
import { Sheet } from '../../components/Sheet'
import { getCoachKit } from '../../data/coachKits'
import type { Routine } from '../../db/schema'
import type { CoachChoice, CoachStyle, TrainingBlock } from '../../db/settings'
import { coachAssetFor, coachStyleLabel, localDayNumber, localGreetingSlot, localTimeOfDay, type CoachSex } from '../../lib/coach'
import { easyWeekSets, getBlockStatus } from '../../lib/trainingBlock'
import { dayIndex } from '../../lib/week'
import { estimateMinutes, FULL_DAY_NAMES, nextTrainingDay, todayRoutine } from '../today/helpers'
import { dailyCoachCopy } from './dailyCoachCopy'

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

export interface DailyCoachCheckinProps {
  open: boolean
  date: Date
  /** On a fresh cold launch (after quitting the app), plays the C' Lifts logo first and blends smoothly into the greeting. */
  launchIntro?: boolean
  coachChoice: CoachChoice
  coachStyle: CoachStyle
  firstName: string
  routines: readonly Routine[]
  trainingBlock: TrainingBlock | null
  onClose: () => void
  onStartWorkout: () => void
}

type LaunchPhase = 'play' | 'fade' | 'done'

const LAUNCH_PLAY_MS = 1920
const LAUNCH_PLAY_REDUCED_MS = 420
const LAUNCH_FADE_MS = 460
const LAUNCH_FADE_REDUCED_MS = 220

/**
 * Coach Check-in (lazy-loaded ONLY when triggered).
 * On a fresh cold launch (quit + reopen), starts with the signature machined C' Lifts logo medallion,
 * smoothly dissolves it away, and cross-blends straight into the user's local time-of-day coach greeting.
 * Shares CoachSpotlight's draggable Studio Glass & Editorial Briefing layout.
 */
export function DailyCoachCheckin({
  open,
  date,
  launchIntro = false,
  coachChoice,
  coachStyle,
  firstName,
  routines,
  trainingBlock,
  onClose,
  onStartWorkout,
}: DailyCoachCheckinProps) {
  const reducedMotion =
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  const launchKey = open && launchIntro ? `${date.getTime()}` : ''
  const [settled, setSettled] = useState<{ key: string; phase: 'fade' | 'done' } | null>(null)
  const launchPhase: LaunchPhase = !launchKey ? 'done' : settled?.key === launchKey ? settled.phase : 'play'

  useEffect(() => {
    if (!launchKey || launchPhase === 'done') return
    if (launchPhase === 'play') {
      const id = window.setTimeout(
        () => setSettled({ key: launchKey, phase: 'fade' }),
        reducedMotion ? LAUNCH_PLAY_REDUCED_MS : LAUNCH_PLAY_MS,
      )
      return () => window.clearTimeout(id)
    }
    const id = window.setTimeout(
      () => setSettled({ key: launchKey, phase: 'done' }),
      reducedMotion ? LAUNCH_FADE_REDUCED_MS : LAUNCH_FADE_MS,
    )
    return () => window.clearTimeout(id)
  }, [launchKey, launchPhase, reducedMotion])

  const skipLaunchLogo = () => {
    if (launchKey && launchPhase === 'play') setSettled({ key: launchKey, phase: 'fade' })
  }
  const asset = useMemo(() => coachAssetFor(coachChoice, 'kit', date), [coachChoice, date])
  const kit = useMemo(() => getCoachKit(asset.sex, asset.kitNumber), [asset.sex, asset.kitNumber])
  const todayIdx = dayIndex(date)
  const scheduled = useMemo(() => todayRoutine(routines, todayIdx), [routines, todayIdx])
  const next = useMemo(() => (scheduled ? null : nextTrainingDay(routines, todayIdx)), [routines, scheduled, todayIdx])
  const blockStatus = useMemo(() => getBlockStatus(trainingBlock, date), [trainingBlock, date])
  const isEasyWeek = Boolean(blockStatus?.isEasyWeek)

  const displaySlots = useMemo(() => {
    if (!scheduled) return []
    const ordered = [...scheduled.slots].sort((a, b) => a.order - b.order)
    return isEasyWeek ? ordered.map((slot) => ({ ...slot, targetSets: easyWeekSets(slot.targetSets) })) : ordered
  }, [scheduled, isEasyWeek])

  const liftCount = displaySlots.length
  const totalSets = useMemo(() => displaySlots.reduce((sum, s) => sum + s.targetSets, 0), [displaySlots])
  const minutes = useMemo(() => (scheduled ? estimateMinutes(displaySlots) : 0), [scheduled, displaySlots])

  const copy = useMemo(
    () =>
      dailyCoachCopy({
        sex: asset.sex,
        style: coachStyle,
        firstName,
        timeOfDay: localTimeOfDay(date),
        dayNumber: localDayNumber(date),
        dayName: FULL_DAY_NAMES[todayIdx],
        routineName: scheduled?.name ?? null,
        liftCount,
        totalSets,
        isEasyWeek,
        nextName: next?.routine.name ?? null,
        nextDay: next?.dayName ?? null,
      }),
    [asset.sex, coachStyle, firstName, date, todayIdx, scheduled?.name, liftCount, totalSets, isEasyWeek, next?.routine.name, next?.dayName],
  )

  const art = asset.artUrl ? (
    <img
      key={asset.assetId}
      src={asset.artUrl}
      alt=""
      data-coach-asset={asset.assetId}
      data-coach-kit={kit.id}
      className="pointer-events-none relative top-[18px] z-[2] h-[350px] w-auto max-w-none select-none object-contain drop-shadow-[0_14px_22px_rgba(0,0,0,0.32)]"
    />
  ) : (
    <div data-coach-asset={asset.assetId} data-coach-kit={kit.id}>
      <SilhouetteFallback sex={asset.sex} />
    </div>
  )

  const launchState = launchPhase === 'play' ? 'hold' : launchPhase === 'fade' ? 'show' : 'done'
  const blendEase = 'cubic-bezier(0.4, 0, 0.2, 1)'
  const revealEase = 'cubic-bezier(0.2, 0, 0, 1)'
  const splashStyle = {
    backgroundImage: 'var(--canvas-bg)',
    opacity: launchPhase === 'fade' ? 0 : 1,
    pointerEvents: launchPhase === 'fade' ? ('none' as const) : ('auto' as const),
    transition: reducedMotion ? 'opacity 180ms linear' : `opacity 420ms ${blendEase}`,
  }
  const logoGroupStyle = {
    opacity: launchPhase === 'fade' ? 0 : 1,
    transform: launchPhase === 'fade' && !reducedMotion ? 'scale(0.95)' : 'scale(1)',
    filter: launchPhase === 'fade' && !reducedMotion ? 'blur(5px)' : 'blur(0px)',
    transition: reducedMotion
      ? 'opacity 180ms linear'
      : `opacity 380ms ${blendEase}, transform 420ms ${blendEase}, filter 420ms ${blendEase}`,
  }
  const checkinStyle =
    launchState === 'hold'
      ? {
          opacity: 0,
          transform: reducedMotion ? 'none' : 'translateY(10px) scale(0.99)',
          pointerEvents: 'none' as const,
          transition: reducedMotion
            ? 'opacity 180ms linear'
            : `opacity 400ms ${revealEase} 80ms, transform 420ms ${revealEase} 80ms`,
        }
      : launchState === 'show'
        ? {
            opacity: 1,
            transform: 'translateY(0px) scale(1)',
            transition: reducedMotion
              ? 'opacity 180ms linear'
              : `opacity 400ms ${revealEase} 80ms, transform 420ms ${revealEase} 80ms`,
          }
        : undefined

  return (
    <Sheet open={open} onClose={onClose} swipeBack={launchPhase === 'done'} title="Daily check-in" full instant={launchIntro} hideTitle>
      {launchPhase !== 'done' && (
        <div
          data-testid="launch-logo-splash"
          data-phase={launchPhase}
          onClick={launchPhase === 'play' ? skipLaunchLogo : undefined}
          style={splashStyle}
          className="launch-splash fixed inset-0 z-40 grid place-items-center bg-canvas px-6 text-center"
          aria-hidden={launchPhase === 'fade' || undefined}
        >
          <div style={logoGroupStyle} className="launch-logo-group flex w-full flex-col items-center">
            <div className="welcome-mark welcome-medallion text-ink" aria-hidden="true">
              <svg viewBox="0 0 100 100">
                <g className="mark-ring">
                  <path
                    className="mark-c"
                    pathLength="1"
                    d="M64.78 27.02A30 30 0 1 0 64.78 72.98"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="16"
                  />
                </g>
                <rect className="mark-plate" x="73.5" y="16" width="11" height="30" rx="3" fill="#d7262e" />
                <path className="mark-l" d="M73.5 54h11v20h8v10H73.5z" fill="#2e8b4f" />
              </svg>
            </div>
            <p className="launch-wordmark mt-6 t-display text-ink">C&apos; Lifts</p>
            <div className="welcome-tagline-wrap">
              <div className="welcome-rule" aria-hidden="true">
                <span className="welcome-rule-bar">
                  <span className="welcome-rule-sheen" />
                </span>
                <span className="welcome-rule-dot" />
              </div>
              <p className="welcome-tagline t-body">
                <span className="welcome-mask">
                  <span className="welcome-line-lead">Offline workout coach.</span>
                </span>{' '}
                <span className="welcome-line-row">
                  <span className="welcome-mask">
                    <span className="welcome-clause welcome-clause-1">No account,</span>
                  </span>{' '}
                  <span className="welcome-mask">
                    <span className="welcome-clause welcome-clause-2">no tracking.</span>
                  </span>
                </span>
              </p>
            </div>
          </div>
        </div>
      )}
      <div
        data-testid="daily-coach-checkin"
        data-launch={launchState}
        aria-hidden={launchPhase === 'play' || undefined}
        style={checkinStyle}
        className="flex min-h-[calc(var(--app-h)-48px-max(8px,env(safe-area-inset-top))-max(24px,env(safe-area-inset-bottom)))] flex-col"
      >
        <div className="flex-1 pb-4">
          <CoachSpotlight
            key={open ? localGreetingSlot(date) : 'closed'}
            labelledBy="daily-checkin-heading"
            badge={copy.badge}
            tag={`${copy.speaker} · ${coachStyleLabel(coachStyle)}`}
            art={art}
            eyebrow={copy.eyebrow}
            intro={
              <>
                <h3
                  id="daily-checkin-heading"
                  data-testid="daily-checkin-heading"
                  className="text-[24px] leading-[29px] font-extrabold tracking-[-0.5px] text-ink"
                  style={{ fontStretch: '125%' }}
                >
                  {copy.greetingTop}
                  <br />
                  {copy.greetingBottom}
                </h3>

                <p
                  data-testid="daily-checkin-line"
                  className="border-l-[2.5px] border-ink pl-3 text-[14px] leading-[20px] text-muted"
                >
                  {copy.lead}
                </p>
              </>
            }
          >
            {/* Session facts chips */}
            <ul aria-label="Today's summary" className="flex flex-wrap gap-1.5">
              {scheduled ? (
                <>
                  <li className="recessed-track inline-flex h-7 items-center rounded-full px-2.5 text-[11px] font-semibold whitespace-nowrap text-ink">
                    {liftCount} {liftCount === 1 ? 'lift' : 'lifts'}
                  </li>
                  <li className="recessed-track inline-flex h-7 items-center rounded-full px-2.5 text-[11px] font-semibold whitespace-nowrap text-ink">
                    {totalSets} {totalSets === 1 ? 'set' : 'sets'}
                  </li>
                  <li className="recessed-track inline-flex h-7 items-center rounded-full px-2.5 text-[11px] font-semibold whitespace-nowrap text-ink">
                    ~{minutes} min
                  </li>
                  {isEasyWeek && (
                    <li className="easy-pill inline-flex h-7 items-center rounded-full px-2.5 text-[11px] font-semibold whitespace-nowrap">
                      Easy week
                    </li>
                  )}
                </>
              ) : (
                <>
                  <li className="recessed-track inline-flex h-7 items-center rounded-full px-2.5 text-[11px] font-semibold whitespace-nowrap text-ink">
                    Recovery day
                  </li>
                  {next && (
                    <li className="recessed-track inline-flex h-7 items-center rounded-full px-2.5 text-[11px] font-semibold whitespace-nowrap text-ink">
                      Next: {next.routine.name} · {next.dayName}
                    </li>
                  )}
                </>
              )}
            </ul>

            {/* Today's rotating outfit link to gymbuddies.online */}
            <div className="border-t border-line pt-2.5">
              <CoachKitBanner kit={kit} eyebrow="Today's outfit" testId="daily-checkin-kit-link" />
            </div>
          </CoachSpotlight>
        </div>

        {/* Frosted bottom action dock */}
        <div className="onb-dock glass-chrome sticky bottom-0 z-20 -mx-6 -mb-[max(24px,env(safe-area-inset-bottom))] flex flex-col gap-2 px-6 pt-3.5 pb-[max(24px,env(safe-area-inset-bottom))]">
          {scheduled ? (
            <>
              <Button onClick={onStartWorkout}>{copy.primaryCta}</Button>
              {copy.secondaryCta && (
                <Button variant="quiet" onClick={onClose}>
                  {copy.secondaryCta}
                </Button>
              )}
            </>
          ) : (
            <Button onClick={onClose}>{copy.primaryCta}</Button>
          )}
          <p data-testid="daily-checkin-disclosure" className="text-center text-[11.5px] leading-[15px] text-muted">
            {copy.disclosure}
          </p>
        </div>
      </div>
    </Sheet>
  )
}
