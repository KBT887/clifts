import { useMemo } from 'react'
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
  coachChoice: CoachChoice
  coachStyle: CoachStyle
  firstName: string
  routines: readonly Routine[]
  trainingBlock: TrainingBlock | null
  onClose: () => void
  onStartWorkout: () => void
}

/**
 * Returning-day Coach Check-in (Day 2+ only, lazy-loaded ONLY when triggered).
 * Shares CoachSpotlight's draggable Studio Glass & Editorial Briefing layout:
 * 3/4 portrait by default (top + shorts/bottoms visible) and smooth pull-down to reveal the full fit,
 * with today's rotating outfit link to gymbuddies.online and 1-tap jump to lifting or Today.
 */
export function DailyCoachCheckin({
  open,
  date,
  coachChoice,
  coachStyle,
  firstName,
  routines,
  trainingBlock,
  onClose,
  onStartWorkout,
}: DailyCoachCheckinProps) {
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

  return (
    <Sheet open={open} onClose={onClose} title="Daily check-in" full hideTitle>
      <div
        data-testid="daily-coach-checkin"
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
