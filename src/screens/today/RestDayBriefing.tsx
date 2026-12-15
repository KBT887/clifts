import { useMemo } from 'react'
import { FIGURE_PAIR } from '../../data/bodyart'
import { muscleName } from '../../data/muscles'
import { useLive, type BodyFigure, type CoachChoice, type CoachStyle, type Exercise, type LoggedSet, type Routine, type Settings } from '../../db'
import { db } from '../../db/schema'
import type { WorkoutTimeRow } from '../../db/sessionReads'
import { COACH_NAMES, coachAssetFor, coachStyleLabel } from '../../lib/coach'
import {
  buildRestDayRecovery,
  buildTrainingRecoveryNote,
  consecutiveTrainingDays,
  weekRecoveryMap,
  weekSessionSummaries,
  type Freshness,
} from '../../lib/freshness'
import { weekStart } from '../../lib/week'
import { BodyMap } from '../../components/BodyMap'
import { Button } from '../../components/Button'
import { CoachAvatar } from '../../components/CoachAvatar'
import { CoachVoiceCard } from '../../components/CoachVoiceCard'
import { cleanBodyFigure } from '../../lib/bodyFigure'

export interface RestDayBriefingProps {
  coachChoice: CoachChoice
  coachStyle: CoachStyle
  showCoach: boolean
  figure: BodyFigure | undefined
  settings: Pick<Settings, 'unitSystem' | 'firstName' | 'onboardingProfile' | 'completedWorkoutsCount'>
  lifts: readonly Exercise[]
  weekSets: readonly LoggedSet[]
  recentSets: readonly LoggedSet[]
  workouts: readonly WorkoutTimeRow[]
  now: Date
  next: { routine: Routine; dayName: string } | null
  onOpenCoach: () => void
  onOpenPlan: () => void
}

const STATUS_LABEL: Record<Freshness, string> = {
  just: 'Recovering',
  recovering: 'Recovering',
  fresh: 'Worked',
}

/**
 * Evidence-backed Rest Day recovery view on Today (lazy-loaded so training-day entry stays lean):
 * - Left pane (tablet) / top (phone): Front + back anatomical figure shaded by this week's worked muscles + week's completed workouts
 * - Right pane (tablet) / below (phone): Personalized Theo/Tess 4-beat sports-science protocol (Sleep, Protein, Active Recovery, Next Session) + collapsible peer-reviewed Research basis
 */
export function RestDayBriefing({
  coachChoice,
  coachStyle,
  showCoach,
  figure,
  settings,
  lifts,
  weekSets,
  recentSets,
  workouts,
  now,
  next,
  onOpenCoach,
  onOpenPlan,
}: RestDayBriefingProps) {
  const restAsset = coachAssetFor(coachChoice, 'rest', now)
  const [frontFigure, backFigure] = FIGURE_PAIR[cleanBodyFigure(figure)]
  const weekIso = useMemo(() => weekStart(now).toISOString(), [now])

  // Read optional logged bodyweight inside this lazy chunk (zero entry JS impact) for Morton (2018) protein benchmarks.
  const latestWeightKg = useLive<number | null>(
    () =>
      db.bodyLog
        .where('[kind+date]')
        .between(['weight', ''], ['weight', '\uffff'])
        .last()
        .then((e) => e?.value ?? null)
        .catch(() => null),
    [],
  )

  const map = useMemo(() => weekRecoveryMap(weekSets, recentSets, lifts, now), [weekSets, recentSets, lifts, now])
  const sessions = useMemo(
    () => weekSessionSummaries(workouts, weekSets, lifts, weekIso),
    [workouts, weekSets, lifts, weekIso],
  )
  const streakDays = useMemo(() => consecutiveTrainingDays(workouts, now), [workouts, now])
  const isBeginner = Boolean(settings.onboardingProfile?.tuning?.beginner) || settings.completedWorkoutsCount < 12

  const brief = useMemo(
    () =>
      buildRestDayRecovery({
        map,
        next,
        lifts,
        coachSex: restAsset.sex,
        coachStyle,
        bodyWeightKg: latestWeightKg ?? null,
        unitSystem: settings.unitSystem,
        goalIntent: settings.onboardingProfile?.goalIntent,
        isBeginner,
        consecutiveDays: streakDays,
        firstName: settings.firstName,
      }),
    [map, next, lifts, restAsset.sex, coachStyle, latestWeightKg, settings.unitSystem, settings.onboardingProfile, isBeginner, streakDays, settings.firstName],
  )

  const bodyCard = (
    <section
      data-testid="rest-day-body-map"
      aria-labelledby="rest-muscles-heading"
      className="rounded-2xl border border-line bg-surface p-4"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="rest-muscles-heading" className="t-title">
          Muscles this week
        </h2>
        <span className="shrink-0 whitespace-nowrap t-small text-muted tabular-nums">
          {map.totalWeekSets} {map.totalWeekSets === 1 ? 'set' : 'sets'}
        </span>
      </div>

      <div className="mt-3 flex items-center justify-center gap-4">
        <div className="flex flex-col items-center gap-1">
          <BodyMap figure={frontFigure} view="front" levels={map.levels} className="h-[190px] w-[96px]" />
          <span className="t-tab text-muted">Front</span>
        </div>
        <div className="flex flex-col items-center gap-1">
          <BodyMap figure={backFigure} view="back" levels={map.levels} className="h-[190px] w-[96px]" />
          <span className="t-tab text-muted">Back</span>
        </div>
      </div>

      {map.workedMuscles.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-1.5 border-t border-line pt-3" aria-label="Recovering and worked muscles">
          {map.workedMuscles.slice(0, 6).map((m) => (
            <li
              key={m.muscle}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas px-2.5 py-1 t-small text-ink"
            >
              <span
                aria-hidden="true"
                className={`size-1.5 shrink-0 rounded-full ${m.status === 'fresh' ? 'bg-[var(--emerald-dot)]' : 'bg-ink'}`}
              />
              <span>{m.label}</span>
              <span className="text-muted">· {m.sets > 0 ? `${m.sets}s` : STATUS_LABEL[m.status]}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 border-t border-line pt-3 t-small text-muted">
          All muscles are fresh. Worked muscles will light up here as you log sessions this week.
        </p>
      )}
    </section>
  )

  const workoutsCard = (
    <section
      data-testid="rest-day-week-workouts"
      aria-labelledby="rest-week-workouts-heading"
      className="rounded-2xl border border-line bg-surface p-4"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="rest-week-workouts-heading" className="t-title">
          Workouts this week
        </h2>
        <span className="shrink-0 whitespace-nowrap t-small text-muted tabular-nums">
          {sessions.length} {sessions.length === 1 ? 'session' : 'sessions'}
        </span>
      </div>

      {sessions.length > 0 ? (
        <ol className="mt-2.5 divide-y divide-line">
          {sessions.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate t-strong text-ink">{s.name}</p>
                {s.muscles.length > 0 && (
                  <p className="truncate t-small text-muted">{s.muscles.map(muscleName).join(' · ')}</p>
                )}
              </div>
              <div className="shrink-0 text-right">
                <p className="t-small font-semibold text-ink tabular-nums">
                  {s.setCount} {s.setCount === 1 ? 'set' : 'sets'}
                </p>
                {s.dayLabel && <p className="t-tab text-muted">{s.dayLabel}</p>}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-2 t-small text-muted">
          No workouts logged yet this week.{next ? ` First session up is ${next.routine.name} on ${next.dayName}.` : ''}
        </p>
      )}
    </section>
  )

  const evidenceDrawer = (
    <details
      data-testid="rest-day-research-sources"
      className="border-t border-line pt-3"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 t-small font-semibold text-muted hover-dim">
        <span>Research basis · {brief.sources.length} topics</span>
        <span className="t-tab text-muted">Sources</span>
      </summary>
      <ul className="mt-2 flex flex-col gap-2.5 pb-1">
        {brief.sources.map((src) => (
          <li key={src.topic} className="rounded-xl border border-line bg-surface px-3 py-2">
            <p className="t-tab font-bold text-ink uppercase">{src.topic}</p>
            <p className="mt-0.5 t-small text-muted">{src.summary}</p>
            <p className="mt-1 t-tab text-muted">{src.reference}</p>
          </li>
        ))}
      </ul>
      <p className="mt-2 t-tab text-muted">
        General training guidance from your local log. Not clinical advice.
      </p>
    </details>
  )

  const briefingCard = showCoach ? (
    <CoachVoiceCard
      surface="canvas"
      testId="rest-day-briefing"
      avatar={
        <CoachAvatar
          asset={restAsset}
          size={48}
          onClick={onOpenCoach}
          ariaLabel={`${COACH_NAMES[restAsset.sex]}, your coach. Open Coach`}
          testId="today-coach"
        />
      }
      speaker={COACH_NAMES[restAsset.sex]}
      subtitle="Recovery protocol"
      styleLabel={coachStyleLabel(coachStyle)}
      styleAriaLabel={`Coaching style: ${coachStyleLabel(coachStyle)}. Open Coach`}
      onStyleClick={onOpenCoach}
      lead={brief.lead}
      leadKey={`${restAsset.sex}-${coachStyle}-${map.totalWeekSets}-${latestWeightKg ?? 'none'}`}
      beats={brief.beats}
    >
      {next && (
        <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
          <div className="min-w-0">
            <p className="truncate t-small font-semibold text-ink">Next up · {next.dayName}</p>
            <p className="truncate t-small text-muted">
              {next.routine.name} · {next.routine.slots.length} {next.routine.slots.length === 1 ? 'lift' : 'lifts'}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenPlan}
            className="press hover-dim inline-flex min-h-11 shrink-0 items-center px-1 t-small font-semibold text-muted"
          >
            Plan
          </button>
        </div>
      )}
      {evidenceDrawer}
    </CoachVoiceCard>
  ) : (
    <section data-testid="rest-day-briefing" className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4">
      {brief.beats.map((b) => (
        <div key={b.num}>
          <p className="t-tab font-bold text-muted uppercase">{b.label}</p>
          <p className="mt-0.5 t-body text-ink">{b.text}</p>
        </div>
      ))}
      {evidenceDrawer}
    </section>
  )

  return (
    <div className="pane-2 mt-2 flex flex-col gap-3">
      <div className="flex min-w-0 flex-col gap-3">
        {bodyCard}
        {workoutsCard}
      </div>
      <div className="flex min-w-0 flex-col gap-3">{briefingCard}</div>
    </div>
  )
}

export interface TrainingRecoveryNoteProps {
  todayRoutine: Routine | null
  recentSets: readonly LoggedSet[]
  lifts: readonly Exercise[]
  now: Date
  coachChoice: CoachChoice
  coachStyle: CoachStyle
  showCoach: boolean
  isBeginner?: boolean
  onOpenCoach: () => void
  onOpenFreshBuild: () => void
}

/**
 * Plain-English, evidence-backed training-day recovery-spacing callout: cites recent lifts, set counts,
 * and 1.5–3 day recovery windows to explain why today's split protects recovering muscles,
 * or flags overlap with a 1-tap jump to Build Fresh.
 */
export function TrainingRecoveryNote({
  todayRoutine,
  recentSets,
  lifts,
  now,
  coachChoice,
  coachStyle,
  showCoach,
  isBeginner = false,
  onOpenCoach,
  onOpenFreshBuild,
}: TrainingRecoveryNoteProps) {
  const asset = coachAssetFor(coachChoice, 'ready', now)
  const note = useMemo(
    () =>
      buildTrainingRecoveryNote({
        todayRoutine,
        recentSets,
        lifts,
        now,
        coachSex: asset.sex,
        coachStyle,
        isBeginner,
      }),
    [todayRoutine, recentSets, lifts, now, asset.sex, coachStyle, isBeginner],
  )

  if (!note) return null

  return (
    <section
      data-testid="training-recovery-note"
      data-recovery-kind={note.kind}
      aria-label="Recovery spacing"
      className="rounded-2xl border border-line bg-surface px-3.5 py-3"
    >
      <div className="flex items-start gap-2.5">
        {showCoach && (
          <CoachAvatar
            asset={asset}
            size={28}
            onClick={onOpenCoach}
            ariaLabel={`${COACH_NAMES[asset.sex]}, recovery note`}
          />
        )}
        <div className="min-w-0 flex-1">
          <p className="t-tab font-bold text-muted uppercase">
            {note.kind === 'overlap' ? 'Recovery check' : 'Muscle spacing'}
          </p>
          <p className="mt-1 t-small text-ink">{note.text}</p>
          {note.suggestFreshBuild && (
            <Button
              variant="small"
              className="mt-2.5"
              data-testid="recovery-build-fresh-btn"
              onClick={onOpenFreshBuild}
            >
              Build fresh session
            </Button>
          )}
        </div>
      </div>
    </section>
  )
}
