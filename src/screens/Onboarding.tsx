import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react'
import { BodyMap } from '../components/BodyMap'
import { Button } from '../components/Button'
import type { RequireLegal } from '../components/Legal'
import { Sheet } from '../components/Sheet'
import { BODY_FIGURE_OPTIONS, FIGURE_PAIR } from '../data/bodyart'
import {
  getActiveGymProfile,
  getSettings,
  listGymProfiles,
  listRoutines,
  replacePlan,
  setActiveGymProfile,
  updateSettings,
  useLive,
  type BodyFigure,
} from '../db'
import {
  DAY_OPTIONS,
  GOALS,
  matchRoutine,
  type DaysPerWeek,
  type GoalId,
  type MatchedPlan,
  type ScheduleTuning,
  type TuningKey,
} from '../lib/matcher'
import { PlanPreview } from './onboarding/PlanPreview'
import {
  FALLBACK_GYMS,
  GOAL_DESCRIPTIONS,
  SURVEY_STEPS,
  buildMatchInput,
  buildOnboardingProfile,
  findMatchingGymId,
  gymSubtitle,
  parseBodyFigure,
  parseDays,
  parseGoal,
  replacePlanNotice,
  type GymOption,
  type OnboardingAnswers,
} from './onboarding/steps'

const ImportSheet = lazy(() => import('./import/ImportSheet').then((m) => ({ default: m.ImportSheet })))

export interface OnboardingProps {
  open: boolean
  onClose: () => void
  requireLegal: RequireLegal
  /** "Build my own" in the skip menu: the app opens an empty routine editor. */
  onBuildOwn: () => void
  /** Called after the matched plan has been saved. */
  onSaved: () => void
}

type View = 'survey' | 'plan'
type PlanResult = { ok: true; plan: MatchedPlan } | { ok: false }

function choiceButtonClass(selected: boolean) {
  return `press flex w-full rounded-xl border-[1.5px] px-4 py-3 text-left ${
    selected ? 'border-ink bg-ink text-on-ink' : 'border-line bg-surface hover-surface'
  }`
}

function OnboardingContent({ requireLegal, onBuildOwn, onSaved }: Pick<OnboardingProps, 'requireLegal' | 'onBuildOwn' | 'onSaved'>) {
  const topRef = useRef<HTMLDivElement>(null)
  const questionId = useId()

  const [stepIndex, setStepIndex] = useState(0)
  const [view, setView] = useState<View>('survey')
  const [answers, setAnswers] = useState<OnboardingAnswers>({ days: null, goal: null, gymId: null })
  const [tuning, setTuning] = useState<ScheduleTuning>({})
  const tuningTouchedRef = useRef(false)
  const [bodyFigure, setBodyFigure] = useState<BodyFigure>('mixed')
  const figureTouchedRef = useRef(false)
  const [storedEquipment, setStoredEquipment] = useState<readonly string[] | null>(null)
  const [gymTouched, setGymTouched] = useState(false)
  const [skipOpen, setSkipOpen] = useState(false)
  const [importOpen, setImportOpen] = useState<boolean | null>(null) // null until first opened, so the chunk loads on demand
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const liveGyms = useLive(async () => {
    try {
      const rows = await listGymProfiles()
      return rows.length > 0 ? rows : null
    } catch {
      return null
    }
  }, [])

  const activeGym = useLive(async () => {
    try {
      return (await getActiveGymProfile()) ?? null
    } catch {
      return null
    }
  }, [])

  const existingRoutines = useLive(async () => {
    try {
      return await listRoutines()
    } catch {
      return []
    }
  }, [])

  // Preselect from stored settings once on open without overwriting a choice the user already tapped.
  useEffect(() => {
    let cancelled = false
    void getSettings()
      .then((settings) => {
        if (cancelled) return
        const savedFigure = parseBodyFigure(settings.bodyFigure)
        if (savedFigure && !figureTouchedRef.current) {
          setBodyFigure(savedFigure)
        }
        if (!settings.onboardingProfile) return
        const { daysPerWeek, focus, equipment, tuning: savedTuning } = settings.onboardingProfile
        const savedDays = parseDays(daysPerWeek)
        const savedGoal = parseGoal(focus)
        setStoredEquipment(equipment)
        setAnswers((prev) => ({
          days: prev.days ?? savedDays,
          goal: prev.goal ?? savedGoal,
          gymId: prev.gymId,
        }))
        if (savedTuning && !tuningTouchedRef.current) {
          setTuning({ ...savedTuning })
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  // Reset dialog scroll to top when moving between steps or opening the plan.
  useEffect(() => {
    const dialog = topRef.current?.closest('dialog')
    if (dialog) dialog.scrollTop = 0
  }, [stepIndex, view])

  const gymOptions: readonly GymOption[] = useMemo(() => {
    if (!liveGyms) return FALLBACK_GYMS
    return liveGyms.map((g) => ({ id: g.id, name: g.name, equipmentIds: g.equipmentIds, fromFallback: false }))
  }, [liveGyms])

  const resolvedGymId = useMemo(() => {
    if (gymTouched) return answers.gymId
    if (answers.gymId && gymOptions.some((g) => g.id === answers.gymId)) return answers.gymId
    if (activeGym && gymOptions.some((g) => g.id === activeGym.id)) return activeGym.id
    if (storedEquipment) return findMatchingGymId(storedEquipment, gymOptions)
    return null
  }, [gymTouched, answers.gymId, activeGym, storedEquipment, gymOptions])

  const selectedGym = useMemo(
    () => gymOptions.find((g) => g.id === resolvedGymId) ?? null,
    [gymOptions, resolvedGymId],
  )

  const planResult: PlanResult | null = useMemo(() => {
    if (view !== 'plan' || answers.days === null || answers.goal === null || !selectedGym) return null
    try {
      const plan = matchRoutine(buildMatchInput(answers.days, answers.goal, selectedGym.equipmentIds, tuning))
      return { ok: true, plan }
    } catch {
      return { ok: false }
    }
  }, [view, answers.days, answers.goal, selectedGym, tuning])

  const currentStep = SURVEY_STEPS[stepIndex]
  const canAdvance = currentStep.isComplete(answers, selectedGym?.id ?? null)
  const replaceNotice = replacePlanNotice(existingRoutines?.length ?? 0)

  const selectDays = (days: DaysPerWeek) => setAnswers((a) => ({ ...a, days }))
  const selectGoal = (goal: GoalId) => setAnswers((a) => ({ ...a, goal }))
  const selectGym = (gymId: string) => {
    setGymTouched(true)
    setAnswers((a) => ({ ...a, gymId }))
  }
  const selectFigure = (figure: BodyFigure) => {
    figureTouchedRef.current = true
    setBodyFigure(figure)
  }
  const toggleTuning = (key: TuningKey) => {
    tuningTouchedRef.current = true
    setTuning((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const handleNext = () => {
    if (!canAdvance) return
    if (currentStep.id === 'gym' && selectedGym && answers.gymId !== selectedGym.id) {
      // Lock in the preselected gym so going back preserves it.
      setGymTouched(true)
      setAnswers((a) => ({ ...a, gymId: selectedGym.id }))
    }
    if (currentStep.id === 'figure') {
      void updateSettings({ bodyFigure }).catch(() => {})
    }
    if (stepIndex < SURVEY_STEPS.length - 1) {
      setStepIndex((i) => i + 1)
    } else {
      setSaveError(null)
      setView('plan')
    }
  }

  const handleBack = () => {
    if (stepIndex > 0) setStepIndex((i) => i - 1)
  }

  const handleBackFromPlan = () => {
    setSaveError(null)
    setView('survey')
  }

  const handleChangeAnswers = () => {
    setSaveError(null)
    setView('survey')
    setStepIndex(0)
  }

  const handleBuildOwn = () => {
    setSkipOpen(false)
    onBuildOwn()
  }

  const handleImport = () => {
    setSkipOpen(false)
    requireLegal(() => setImportOpen(true))
  }

  const handleSave = () => {
    if (!planResult?.ok || answers.days === null || answers.goal === null || !selectedGym || saving) return
    const plan = planResult.plan
    const gym = selectedGym
    const profile = buildOnboardingProfile(answers.days, answers.goal, gym.equipmentIds, tuning)
    setSaveError(null)
    requireLegal(() => {
      void (async () => {
        setSaving(true)
        setSaveError(null)
        try {
          await replacePlan(plan.days, profile)
          try {
            await setActiveGymProfile(gym.id)
          } catch (err) {
            if (!gym.fromFallback) throw err
          }
          onSaved()
        } catch (err) {
          setSaveError(err instanceof Error ? err.message : 'The plan could not be saved. Try again.')
        } finally {
          setSaving(false)
        }
      })()
    })
  }

  return (
    <>
      <div
        ref={topRef}
        className="flex min-h-[calc(100dvh-48px-max(8px,env(safe-area-inset-top))-max(24px,env(safe-area-inset-bottom)))] flex-col"
      >
        <div className="flex-1 pb-6">
          {view === 'survey' ? (
            <>
              <div className="flex min-h-12 items-center justify-between gap-3">
                <p className="t-small text-muted">
                  Step {stepIndex + 1} of {SURVEY_STEPS.length}
                </p>
                {stepIndex === 0 && (
                  <button
                    type="button"
                    onClick={() => setSkipOpen(true)}
                    aria-label="Skip: import a Strong or Hevy CSV, or build my own"
                    className="press hover-surface -mr-2 inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl px-3 t-strong text-muted"
                  >
                    Skip
                  </button>
                )}
              </div>

              <div className="flex gap-1.5" aria-hidden="true">
                {SURVEY_STEPS.map((step, i) => (
                  <span key={step.id} className={`h-1 flex-1 rounded-full ${i <= stepIndex ? 'bg-ink' : 'bg-line'}`} />
                ))}
              </div>

              <h3 id={questionId} className="mt-5 t-num-l">
                {currentStep.question}
              </h3>

              {currentStep.id === 'days' && (
                <div role="group" aria-labelledby={questionId} className="mt-5 flex flex-col gap-2.5">
                  {DAY_OPTIONS.map((days) => {
                    const selected = answers.days === days
                    return (
                      <button
                        key={days}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => selectDays(days)}
                        className={`${choiceButtonClass(selected)} min-h-[60px] items-baseline gap-3`}
                      >
                        <span className="t-num-l w-8 shrink-0">{days}</span>
                        <span className="t-strong">days a week</span>
                      </button>
                    )
                  })}
                </div>
              )}

              {currentStep.id === 'goal' && (
                <div role="group" aria-labelledby={questionId} className="mt-5 flex flex-col gap-2.5">
                  {GOALS.map((goal) => {
                    const selected = answers.goal === goal.id
                    return (
                      <button
                        key={goal.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => selectGoal(goal.id)}
                        className={`${choiceButtonClass(selected)} min-h-[72px] flex-col justify-center gap-1`}
                      >
                        <span className="t-strong">{goal.name}</span>
                        <span className={`t-small ${selected ? 'text-on-ink opacity-80' : 'text-muted'}`}>
                          {GOAL_DESCRIPTIONS[goal.id]}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}

              {currentStep.id === 'gym' && (
                <>
                  <div role="group" aria-labelledby={questionId} className="mt-5 flex flex-col gap-2.5">
                    {gymOptions.map((gym) => {
                      const selected = selectedGym?.id === gym.id
                      return (
                        <button
                          key={gym.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => selectGym(gym.id)}
                          className={`${choiceButtonClass(selected)} min-h-[72px] flex-col justify-center gap-1`}
                        >
                          <span className="t-strong">{gym.name}</span>
                          <span className={`t-small ${selected ? 'text-on-ink opacity-80' : 'text-muted'}`}>
                            {gymSubtitle(gym)}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                  <p className="mt-4 t-small text-muted">Fine-tune the equipment later under the gym name on Today.</p>
                </>
              )}

              {currentStep.id === 'figure' && (
                <>
                  <div role="group" aria-labelledby={questionId} className="mt-5 grid grid-cols-3 gap-2">
                    {BODY_FIGURE_OPTIONS.map(([id, label]) => {
                      const selected = bodyFigure === id
                      const [frontFigure, backFigure] = FIGURE_PAIR[id]
                      return (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => selectFigure(id)}
                          className={`press hover-surface flex min-h-12 min-w-12 flex-col items-center gap-2 rounded-xl border-[1.5px] bg-surface p-1 pb-2.5 ${
                            selected ? 'border-ink' : 'border-line'
                          }`}
                          style={selected ? { boxShadow: 'inset 0 0 0 1.5px var(--text-ink)' } : undefined}
                        >
                          <span
                            aria-hidden="true"
                            className="flex h-[164px] w-full items-center justify-center rounded-[9px] bg-canvas md:h-[204px]"
                          >
                            {id === 'mixed' ? (
                              <span className="flex items-center justify-center gap-0.5 md:gap-1">
                                <BodyMap figure={frontFigure} view="front" className="h-[88px] w-[44px] shrink-0 md:h-[124px] md:w-[62px]" />
                                <BodyMap figure={backFigure} view="back" className="h-[88px] w-[44px] shrink-0 md:h-[124px] md:w-[62px]" />
                              </span>
                            ) : (
                              <BodyMap figure={frontFigure} view="front" className="h-[144px] w-[72px] shrink-0 md:h-[184px] md:w-[92px]" />
                            )}
                          </span>
                          <span className={`t-body ${selected ? 'font-bold' : ''}`}>{label}</span>
                        </button>
                      )
                    })}
                  </div>
                  <p className="mt-4 t-small text-muted">
                    This only changes the drawings. Your plan is the same either way, and you can switch on the Body tab.
                  </p>
                </>
              )}
            </>
          ) : (
            <PlanPreview
              plan={planResult?.ok ? planResult.plan : null}
              daysPerWeek={answers.days ?? DAY_OPTIONS[0]}
              gymName={selectedGym?.name ?? ''}
              tuning={tuning}
              onToggleTuning={toggleTuning}
            />
          )}
        </div>

        <div className="sticky bottom-0 -mx-6 -mb-[max(24px,env(safe-area-inset-bottom))] border-t border-line bg-canvas px-6 pt-3 pb-[max(24px,env(safe-area-inset-bottom))]">
          {view === 'survey' ? (
            stepIndex === 0 ? (
              <Button disabled={!canAdvance} onClick={handleNext}>
                Next
              </Button>
            ) : (
              <div className="flex gap-3">
                <Button variant="small" className="h-14 min-w-[104px] shrink-0" onClick={handleBack}>
                  Back
                </Button>
                <div className="min-w-0 flex-1">
                  <Button disabled={!canAdvance} onClick={handleNext}>
                    Next
                  </Button>
                </div>
              </div>
            )
          ) : !planResult?.ok ? (
            <Button variant="secondary" onClick={handleBackFromPlan}>
              Back
            </Button>
          ) : (
            <div className="flex flex-col gap-2">
              {saveError && (
                <p role="alert" className="rounded-xl border-[1.5px] border-line-strong bg-surface px-3 py-2.5 t-small text-ink">
                  {saveError}
                </p>
              )}
              {replaceNotice && <p className="text-center t-small text-muted">{replaceNotice}</p>}
              <Button disabled={saving} onClick={handleSave}>
                {saving ? 'Saving...' : 'Save this plan'}
              </Button>
              <Button variant="quiet" disabled={saving} onClick={handleChangeAnswers}>
                Change answers
              </Button>
            </div>
          )}
        </div>
      </div>

      <Sheet open={skipOpen} onClose={() => setSkipOpen(false)} title="Skip plan builder">
        <div className="mt-3 flex flex-col gap-3">
          <Button variant="primary" onClick={handleBuildOwn}>
            Build my own routine
          </Button>
          <Button variant="secondary" onClick={handleImport}>
            Import a Strong or Hevy CSV
          </Button>
        </div>
      </Sheet>
      {importOpen !== null && (
        <Suspense fallback={null}>
          <ImportSheet open={importOpen} onClose={() => setImportOpen(false)} onDone={onSaved} />
        </Suspense>
      )}
    </>
  )
}

/** 4-step plan builder: days per week, goal, gym, body figure. Previewing is free; saving goes through the legal gate. */
export function Onboarding({ open, onClose, requireLegal, onBuildOwn, onSaved }: OnboardingProps) {
  return (
    <Sheet open={open} onClose={onClose} title="Build my plan" full>
      {open && <OnboardingContent requireLegal={requireLegal} onBuildOwn={onBuildOwn} onSaved={onSaved} />}
    </Sheet>
  )
}
