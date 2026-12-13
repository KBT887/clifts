import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Button } from '../components/Button'
import { CoachAvatar, CoachDuoAvatar } from '../components/CoachAvatar'
import { CoachVoiceCard } from '../components/CoachVoiceCard'
import { InstallGuide } from '../components/InstallGuide'
import type { RequireLegal } from '../components/Legal'
import { Sheet } from '../components/Sheet'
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
  type CoachChoice,
  type CoachStyle,
  type HeightUnit,
  type Settings,
  type UnitSystem,
} from '../db'
import { cleanCoachStyle, coachIntroLine, COACH_NAMES, defaultCoachStyleForExperience } from '../lib/coach'
import { cleanFirstName, MAX_NAME } from '../lib/encourage'
import { cmToFeetInches, defaultHeightUnit, parseHeightCm } from '../lib/height'
import { useInstallState } from '../lib/install'
import {
  DAY_OPTIONS,
  matchRoutine,
  type DaysPerWeek,
  type MatchedPlan,
  type ScheduleTuning,
  type TuningKey,
} from '../lib/matcher'
import { cleanHidden } from './live/hiddenSwaps'
import { FigureStep } from './onboarding/FigureStep'
import { GoalStep } from './onboarding/GoalStep'
import { PlanPreview } from './onboarding/PlanPreview'
import { StatsStep } from './onboarding/StatsStep'
import {
  DAY_DESCRIPTIONS,
  EXPERIENCE_OPTIONS,
  FALLBACK_GYMS,
  SURVEY_STEPS,
  buildMatchInput,
  buildOnboardingProfile,
  convertWeightText,
  findMatchingGymId,
  gymSubtitle,
  intentFromSavedProfile,
  parseBodyFigure,
  parseDays,
  parseGoal,
  parseOptionalWeight,
  replacePlanNotice,
  resolveMatcherGoal,
  type ChoiceOption,
  type ExperienceId,
  type GoalIntent,
  type GymOption,
  type MuscleFocus,
  type OnboardingAnswers,
} from './onboarding/steps'

const ImportSheet = lazy(() => import('./import/ImportSheet').then((m) => ({ default: m.ImportSheet })))

export interface OnboardingProps {
  open: boolean
  /** First open: plays the 1.4 s logo load into a welcome CTA screen before step 1. */
  intro?: boolean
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

function ChoiceList<T extends string>({
  labelId,
  options,
  value,
  onSelect,
}: {
  labelId: string
  options: readonly ChoiceOption<T>[]
  value: T | null
  onSelect: (id: T) => void
}) {
  return (
    <div role="group" aria-labelledby={labelId} className="step-list mt-5 flex flex-col gap-2.5">
      {options.map((opt) => {
        const selected = value === opt.id
        return (
          <button
            key={opt.id}
            type="button"
            aria-pressed={selected}
            onClick={() => onSelect(opt.id)}
            className={`${choiceButtonClass(selected)} min-h-[72px] flex-col justify-center gap-1`}
          >
            <span className="t-strong">{opt.name}</span>
            <span className={`t-small ${selected ? 'text-on-ink opacity-80' : 'text-muted'}`}>{opt.description}</span>
          </button>
        )
      })}
    </div>
  )
}

function OnboardingContent({
  requireLegal,
  onBuildOwn,
  onSaved,
  onImport,
}: Pick<OnboardingProps, 'requireLegal' | 'onBuildOwn' | 'onSaved'> & { onImport: (leaves: boolean) => void }) {
  const topRef = useRef<HTMLDivElement>(null)
  const questionId = useId()

  const [stepIndex, setStepIndex] = useState(0)
  // Which way the last move went: sets the heading slide and whether the progress segment fills. Null until the first move.
  const [dir, setDir] = useState<'next' | 'back' | null>(null)
  const [view, setView] = useState<View>('survey')
  const [answers, setAnswers] = useState<OnboardingAnswers>({
    days: null,
    experience: null,
    goal: null,
    gymId: null,
  })
  const [goalIntent, setGoalIntent] = useState<GoalIntent | null>(null)
  const [muscleFocus, setMuscleFocus] = useState<MuscleFocus>('balanced')
  const [tuning, setTuning] = useState<ScheduleTuning>({})
  const tuningTouchedRef = useRef(false)
  const goalTouchedRef = useRef(false)
  const [storedEquipment, setStoredEquipment] = useState<readonly string[] | null>(null)
  const [gymTouched, setGymTouched] = useState(false)
  const [bodyFigure, setBodyFigure] = useState<BodyFigure | null>(null)
  const figureTouchedRef = useRef(false)
  const [coachPref, setCoachPref] = useState<{ choice: CoachChoice; show: boolean; explicitStyle?: CoachStyle }>({ choice: 'both', show: true })
  const [firstName, setFirstName] = useState('')
  const nameTouchedRef = useRef(false)

  // Step 6 (Personalize 2 of 3): independent weight and height state (persisted only inside requireLegal on Save).
  const [weightUnit, setWeightUnit] = useState<UnitSystem>('lb')
  const [weightText, setWeightText] = useState('')
  const [heightUnit, setHeightUnit] = useState<HeightUnit>('ft_in')
  const [cmText, setCmText] = useState('')
  const [feetText, setFeetText] = useState('')
  const [inchesText, setInchesText] = useState('')
  const initialUnitRef = useRef<UnitSystem>('lb')
  const initialHeightCmRef = useRef<number | null>(null)
  const initialWeightRef = useRef<{ value: number; unit: UnitSystem; canonical: number } | null>(null)
  const weightUnitTouchedRef = useRef(false)
  const weightTouchedRef = useRef(false)
  const heightUnitTouchedRef = useRef(false)
  const heightTouchedRef = useRef(false)
  const bodyLogPrefilledRef = useRef(false)

  const [skipOpen, setSkipOpen] = useState(false)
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

  const hiddenSwapLifts = useLive(() => getSettings().then((s) => cleanHidden(s.hiddenSwapLifts)).catch(() => [] as string[]), [])
  const hiddenIds = useMemo(() => new Set(hiddenSwapLifts ?? []), [hiddenSwapLifts])

  // Preselect from stored settings once on open without overwriting a choice the user already tapped.
  useEffect(() => {
    let cancelled = false
    void getSettings()
      .then((settings) => {
        if (cancelled) return
        initialUnitRef.current = settings.unitSystem
        initialHeightCmRef.current = settings.heightCm ?? null
        if (!weightUnitTouchedRef.current) {
          setWeightUnit(settings.unitSystem)
        }
        if (!heightUnitTouchedRef.current) {
          setHeightUnit(settings.heightUnit ?? defaultHeightUnit(settings.unitSystem))
        }
        if (settings.heightCm != null && !heightTouchedRef.current) {
          setCmText(String(Number(settings.heightCm.toFixed(1))))
          const { feet, inches } = cmToFeetInches(settings.heightCm)
          setFeetText(String(feet))
          setInchesText(String(inches))
        }
        if (settings.firstName && !nameTouchedRef.current) {
          setFirstName(settings.firstName)
        }
        setCoachPref({
          choice: settings.coachChoice ?? 'both',
          show: settings.showCoach !== false,
          explicitStyle: cleanCoachStyle(settings.coachStyle),
        })
        const savedFigure = parseBodyFigure(settings.bodyFigure)
        // Fresh installs default to 'mixed' in DEFAULT_SETTINGS; only preselect if the user already chose a figure or saved a plan.
        if (savedFigure && !figureTouchedRef.current && (settings.onboardingProfile || savedFigure !== 'mixed')) {
          setBodyFigure(savedFigure)
        }
        if (!settings.onboardingProfile) return
        const { daysPerWeek, focus, equipment, tuning: savedTuning, goalIntent: savedIntent } = settings.onboardingProfile
        const savedDays = parseDays(daysPerWeek)
        const savedGoal = parseGoal(focus)
        const restored = intentFromSavedProfile(savedGoal, savedIntent)
        setStoredEquipment(equipment)
        if (!goalTouchedRef.current) {
          setGoalIntent(restored.goalIntent)
          setMuscleFocus(restored.muscleFocus)
        }
        // Only "new" can be told from the saved tuning.
        setAnswers((prev) => ({
          ...prev,
          days: prev.days ?? savedDays,
          experience: prev.experience ?? (savedTuning?.beginner ? 'new' : null),
          goal: prev.goal ?? savedGoal,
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

  // Lazily prefill the latest logged body weight only when reaching the stats step (keeps bodyLog out of entry JS).
  useEffect(() => {
    if (SURVEY_STEPS[stepIndex]?.id !== 'stats' || bodyLogPrefilledRef.current) return
    bodyLogPrefilledRef.current = true
    let cancelled = false
    void import('../db/bodyLog')
      .then(async ({ bodyValueIn, listBodyEntries }) => {
        const entries = await listBodyEntries()
        if (cancelled) return
        const latestWeight = entries.filter((e) => e.kind === 'weight').at(-1)
        if (!latestWeight || weightTouchedRef.current) return
        const unit = weightUnitTouchedRef.current ? weightUnit : initialUnitRef.current
        const shown = bodyValueIn(latestWeight, unit)
        initialWeightRef.current = { value: shown, unit, canonical: latestWeight.value }
        setWeightText(String(shown))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [stepIndex, weightUnit])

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
      const plan = matchRoutine(buildMatchInput(answers.days, answers.goal, selectedGym.equipmentIds, tuning, hiddenIds))
      return { ok: true, plan }
    } catch {
      return { ok: false }
    }
  }, [view, answers.days, answers.goal, selectedGym, tuning, hiddenIds])

  const parsedWeight = useMemo(() => parseOptionalWeight(weightText, weightUnit), [weightText, weightUnit])
  const parsedHeight = useMemo(
    () =>
      heightUnit === 'cm'
        ? parseHeightCm({ unit: 'cm', cm: cmText })
        : parseHeightCm({ unit: 'ft_in', feet: feetText, inches: inchesText }),
    [heightUnit, cmText, feetText, inchesText],
  )
  const weightError = 'error' in parsedWeight ? parsedWeight.error : null
  const heightError = 'error' in parsedHeight ? parsedHeight.error : null
  const statsValid = weightError === null && heightError === null

  const currentStep = SURVEY_STEPS[stepIndex]
  const canAdvance = currentStep.isComplete(answers, selectedGym?.id ?? null, bodyFigure, statsValid)
  const replaceNotice = replacePlanNotice(existingRoutines?.length ?? 0)

  const planPct = currentStep.phase === 'plan' ? (currentStep.phaseIndex / 4) * 100 : 100
  const personalizePct = currentStep.phase === 'personalize' ? (currentStep.phaseIndex / 3) * 100 : 0

  const selectDays = (days: DaysPerWeek) => setAnswers((a) => ({ ...a, days }))
  const selectExperience = (experience: ExperienceId) => {
    tuningTouchedRef.current = true
    setAnswers((a) => ({ ...a, experience }))
    setTuning((prev) => ({ ...prev, beginner: experience === 'new' }))
  }
  const selectGoalIntent = (intent: GoalIntent) => {
    goalTouchedRef.current = true
    setGoalIntent(intent)
    setAnswers((a) => ({ ...a, goal: resolveMatcherGoal(intent, muscleFocus) }))
    setTuning((prev) => ({ ...prev, busyStretch: intent === 'lean' }))
  }
  const selectMuscleFocus = (focus: MuscleFocus) => {
    goalTouchedRef.current = true
    setMuscleFocus(focus)
    if (goalIntent && goalIntent !== 'strength') {
      setAnswers((a) => ({ ...a, goal: focus }))
    }
  }
  const selectGym = (gymId: string) => {
    setGymTouched(true)
    setAnswers((a) => ({ ...a, gymId }))
  }
  const selectFigure = (figure: BodyFigure) => {
    figureTouchedRef.current = true
    setBodyFigure(figure)
    void updateSettings({ bodyFigure: figure }).catch(() => {})
  }
  const toggleTuning = (key: TuningKey) => {
    tuningTouchedRef.current = true
    setTuning((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const handleWeightUnitChange = (next: UnitSystem) => {
    if (next === weightUnit) return
    weightUnitTouchedRef.current = true
    setWeightText((prev) => convertWeightText(prev, weightUnit, next))
    setWeightUnit(next)
  }

  const handleWeightTextChange = (text: string) => {
    weightTouchedRef.current = true
    setWeightText(text)
  }

  const handleHeightUnitChange = (next: HeightUnit) => {
    if (next === heightUnit) return
    heightUnitTouchedRef.current = true
    if (!('error' in parsedHeight) && !parsedHeight.empty) {
      if (next === 'cm') {
        setCmText(String(Number(parsedHeight.cm.toFixed(1))))
      } else {
        const { feet, inches } = cmToFeetInches(parsedHeight.cm)
        setFeetText(String(feet))
        setInchesText(String(inches))
      }
    }
    setHeightUnit(next)
  }

  const handleCmTextChange = (text: string) => {
    heightTouchedRef.current = true
    setCmText(text)
  }

  const handleFeetTextChange = (text: string) => {
    heightTouchedRef.current = true
    setFeetText(text)
  }

  const handleInchesTextChange = (text: string) => {
    heightTouchedRef.current = true
    setInchesText(text)
  }

  const handleSkipStep = () => {
    if (currentStep.id === 'days') {
      setSkipOpen(true)
      return
    }
    if (currentStep.id === 'stats') {
      if (weightError) {
        setWeightText('')
        weightTouchedRef.current = false
      }
      if (heightError) {
        setCmText('')
        setFeetText('')
        setInchesText('')
        heightTouchedRef.current = false
      }
    }
    if (currentStep.id === 'name') {
      setSaveError(null)
      setView('plan')
      return
    }
    if (stepIndex < SURVEY_STEPS.length - 1) {
      setDir('next')
      setStepIndex((i) => i + 1)
    }
  }

  const handleNext = () => {
    if (!canAdvance) return
    if (currentStep.id === 'gym' && selectedGym && answers.gymId !== selectedGym.id) {
      // Lock in the preselected gym so going back preserves it.
      setGymTouched(true)
      setAnswers((a) => ({ ...a, gymId: selectedGym.id }))
    }
    if (currentStep.id === 'figure' && bodyFigure) {
      void updateSettings({ bodyFigure }).catch(() => {})
    }
    if (stepIndex < SURVEY_STEPS.length - 1) {
      setDir('next')
      setStepIndex((i) => i + 1)
    } else {
      setSaveError(null)
      setView('plan')
    }
  }

  const handleBack = () => {
    if (stepIndex > 0) {
      setDir('back')
      setStepIndex((i) => i - 1)
    }
  }

  const handleBackFromPlan = () => {
    setDir('back')
    setSaveError(null)
    setView('survey')
  }

  const handleChangeAnswers = () => {
    setDir('back')
    setSaveError(null)
    setView('survey')
    setStepIndex(0)
  }

  const handleBuildOwn = () => {
    setSkipOpen(false)
    onBuildOwn()
  }

  const handleImport = (leaves: boolean) => {
    setSkipOpen(false)
    onImport(leaves)
  }

  const handleSave = () => {
    if (!planResult?.ok || answers.days === null || answers.goal === null || !selectedGym || saving) return
    const plan = planResult.plan
    const gym = selectedGym
    const profile = buildOnboardingProfile(answers.days, answers.goal, gym.equipmentIds, tuning, goalIntent)
    const cleanedName = cleanFirstName(firstName)
    const weightToSave = !('error' in parsedWeight) && !parsedWeight.empty ? parsedWeight.value : null
    const heightToSave = !('error' in parsedHeight) && !parsedHeight.empty ? parsedHeight.cm : null
    const heightCleared = heightTouchedRef.current && initialHeightCmRef.current !== null && !('error' in parsedHeight) && parsedHeight.empty
    const shouldWriteWeight =
      weightToSave !== null &&
      (initialWeightRef.current === null ||
        (weightTouchedRef.current &&
          (weightUnit !== initialWeightRef.current.unit || Math.abs(weightToSave - initialWeightRef.current.value) > 0.01)))
    const unitToSave = weightUnit
    const heightUnitToSave = heightUnit
    const saveWeightUnit = weightUnitTouchedRef.current || unitToSave !== initialUnitRef.current || weightToSave !== null
    const saveHeightUnit = heightUnitTouchedRef.current || heightToSave !== null

    setSaveError(null)
    requireLegal(() => {
      void (async () => {
        setSaving(true)
        setSaveError(null)
        try {
          await replacePlan(plan.days, profile)
          const prefPatch: Partial<Settings> = {}
          if (cleanedName) prefPatch.firstName = cleanedName
          if (!coachPref.explicitStyle) prefPatch.coachStyle = defaultCoachStyleForExperience(answers.experience)
          if (saveWeightUnit) prefPatch.unitSystem = unitToSave
          if (saveHeightUnit) prefPatch.heightUnit = heightUnitToSave
          if (heightToSave !== null) prefPatch.heightCm = heightToSave
          else if (heightCleared) prefPatch.heightCm = null
          if (Object.keys(prefPatch).length > 0) await updateSettings(prefPatch)
          if (shouldWriteWeight && weightToSave !== null) {
            const { saveBodyEntry, localDate } = await import('../db/bodyLog')
            await saveBodyEntry({
              kind: 'weight',
              date: localDate(),
              typedValue: weightToSave,
              typedUnit: unitToSave,
            })
          }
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

  const nextLabel =
    currentStep.id === 'gym' ? 'Next \u00b7 Personalize' : currentStep.id === 'name' ? 'See my plan' : 'Next'
  const showSkip = currentStep.id === 'days' || currentStep.phase === 'personalize'

  return (
    <>
      <div
        ref={topRef}
        className="flex min-h-[calc(100dvh-48px-max(8px,env(safe-area-inset-top))-max(24px,env(safe-area-inset-bottom)))] flex-col"
      >
        <div className="flex-1 pb-6" data-dir={dir ?? 'next'}>
          {view === 'survey' ? (
            <>
              <div className="flex min-h-12 items-center justify-between gap-3">
                <p className="t-small text-muted" data-testid="onboarding-phase-label">
                  <span className="font-semibold text-ink">
                    {currentStep.phase === 'plan' ? 'Your plan' : 'Personalize'}
                  </span>
                  {' \u00b7 '}
                  {currentStep.phaseIndex} of {currentStep.phaseTotal}
                </p>
                {showSkip && (
                  <button
                    type="button"
                    onClick={handleSkipStep}
                    aria-label={
                      currentStep.id === 'days' ? 'Skip: import a Strong or Hevy CSV, or build my own' : undefined
                    }
                    className="press glass-pill inline-flex min-h-10 min-w-12 items-center justify-center rounded-full px-3.5 t-small font-semibold text-muted"
                  >
                    Skip
                  </button>
                )}
              </div>

              <div className="flex w-full gap-1.5" aria-hidden="true" data-testid="onboarding-progress-tracks">
                <div className="recessed-well h-1.5 flex-[4] overflow-hidden rounded-full">
                  {planPct > 0 && (
                    <span
                      key={dir === 'next' && currentStep.phase === 'plan' ? `bar-plan-${stepIndex}` : 'bar-plan'}
                      className={`block h-full rounded-full bg-progress ${
                        dir === 'next' && currentStep.phase === 'plan' ? 'bar-fill' : ''
                      }`}
                      style={{ width: `${planPct}%` }}
                    />
                  )}
                </div>
                <div className="recessed-well h-1.5 flex-[3] overflow-hidden rounded-full">
                  {personalizePct > 0 && (
                    <span
                      key={dir === 'next' && currentStep.phase === 'personalize' ? `bar-pers-${stepIndex}` : 'bar-pers'}
                      className={`block h-full rounded-full bg-progress ${
                        dir === 'next' && currentStep.phase === 'personalize' ? 'bar-fill' : ''
                      }`}
                      style={{ width: `${personalizePct}%` }}
                    />
                  )}
                </div>
              </div>

              <h3 key={`h-${currentStep.id}`} id={questionId} className="step-head mt-5 t-num-l">
                {currentStep.question}
              </h3>
              {currentStep.subtitle && (
                <p key={`sub-${currentStep.id}`} className="step-head mt-1.5 t-small text-muted">
                  {currentStep.subtitle}
                </p>
              )}

              {currentStep.id === 'days' && (
                <div key={`l-${currentStep.id}`} role="group" aria-labelledby={questionId} className="step-list mt-5 flex flex-col gap-2.5">
                  {DAY_OPTIONS.map((days) => {
                    const selected = answers.days === days
                    return (
                      <button
                        key={days}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => selectDays(days)}
                        className={`${choiceButtonClass(selected)} min-h-[68px] items-center gap-3.5`}
                      >
                        <span
                          aria-hidden="true"
                          className={`grid size-9 shrink-0 place-items-center rounded-[10px] t-num-m font-extrabold ${
                            selected
                              ? 'bg-on-ink/15 text-on-ink'
                              : 'border border-line bg-canvas/80 text-ink'
                          }`}
                        >
                          {days}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block t-strong">{days} days</span>
                          <span className={`block t-small ${selected ? 'text-on-ink opacity-80' : 'text-muted'}`}>
                            {DAY_DESCRIPTIONS[days]}
                          </span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}

              {currentStep.id === 'experience' && (
                <ChoiceList key={currentStep.id} labelId={questionId} options={EXPERIENCE_OPTIONS} value={answers.experience} onSelect={selectExperience} />
              )}

              {currentStep.id === 'goal' && (
                <GoalStep
                  questionId={questionId}
                  goalIntent={goalIntent}
                  muscleFocus={muscleFocus}
                  onSelectGoal={selectGoalIntent}
                  onSelectFocus={selectMuscleFocus}
                />
              )}

              {currentStep.id === 'gym' && (
                <>
                  <div key={`l-${currentStep.id}`} role="group" aria-labelledby={questionId} className="step-list mt-5 flex flex-col gap-2.5">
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
                  <p className="mt-4 t-small text-muted">Fine-tune your exact equipment anytime under the gym name on Today.</p>
                </>
              )}

              {currentStep.id === 'figure' && (
                <FigureStep questionId={questionId} value={bodyFigure} onSelect={selectFigure} />
              )}

              {currentStep.id === 'stats' && (
                <StatsStep
                  weightUnit={weightUnit}
                  weightText={weightText}
                  weightError={weightError}
                  onChangeWeightUnit={handleWeightUnitChange}
                  onChangeWeightText={handleWeightTextChange}
                  heightUnit={heightUnit}
                  cmText={cmText}
                  feetText={feetText}
                  inchesText={inchesText}
                  heightError={heightError}
                  onChangeHeightUnit={handleHeightUnitChange}
                  onChangeCmText={handleCmTextChange}
                  onChangeFeetText={handleFeetTextChange}
                  onChangeInchesText={handleInchesTextChange}
                  onSubmit={handleNext}
                />
              )}

              {currentStep.id === 'name' && (
                <form
                  key="l-name"
                  className="step-list mt-5 flex flex-col gap-3"
                  onSubmit={(e) => {
                    e.preventDefault()
                    handleNext()
                  }}
                >
                  {coachPref.show && (
                    <CoachVoiceCard
                      surface="canvas"
                      testId="onboarding-coach-intro"
                      avatar={
                        coachPref.choice === 'both' ? (
                          <CoachDuoAvatar pose="ready" size={48} ringClass="ring-surface" />
                        ) : (
                          <CoachAvatar choice={coachPref.choice} pose="ready" size={48} />
                        )
                      }
                      speaker={coachPref.choice === 'both' ? `${COACH_NAMES.male} & ${COACH_NAMES.female}` : COACH_NAMES[coachPref.choice]}
                      subtitle={coachPref.choice === 'both' ? 'Your coaches \u00b7 Take turns by day' : 'Your coach'}
                      lead={coachIntroLine(coachPref.choice, cleanFirstName(firstName))}
                      leadTestId="coach-intro-line"
                    />
                  )}
                  <input
                    type="text"
                    value={firstName}
                    onChange={(e) => {
                      nameTouchedRef.current = true
                      setFirstName(e.target.value)
                    }}
                    maxLength={MAX_NAME}
                    autoComplete="given-name"
                    enterKeyHint="done"
                    aria-labelledby={questionId}
                    placeholder="First name"
                    className="h-14 w-full rounded-xl border-[1.5px] border-line bg-surface px-4 t-body text-ink placeholder:text-muted focus:border-ink focus:outline-none"
                  />
                  <p className="t-small text-muted">Optional. Stays on this device and is only used to greet you.</p>
                </form>
              )}
            </>
          ) : (
            <PlanPreview
              plan={planResult?.ok ? planResult.plan : null}
              daysPerWeek={answers.days ?? DAY_OPTIONS[0]}
              gymName={selectedGym?.name ?? ''}
              tuning={tuning}
              onToggleTuning={toggleTuning}
              firstName={cleanFirstName(firstName)}
              goalIntent={goalIntent}
              coachChoice={coachPref.choice}
              coachStyle={coachPref.explicitStyle ?? defaultCoachStyleForExperience(answers.experience)}
              showCoach={coachPref.show}
            />
          )}
        </div>

        <div className="sticky bottom-0 -mx-6 -mb-[max(24px,env(safe-area-inset-bottom))] border-t border-line bg-canvas px-6 pt-3 pb-[max(24px,env(safe-area-inset-bottom))]">
          {view === 'survey' ? (
            stepIndex === 0 ? (
              <div className="flex flex-col gap-1">
                <Button disabled={!canAdvance} onClick={handleNext}>
                  Next
                </Button>
                <Button variant="quiet" onClick={() => handleImport(false)}>
                  Coming from Strong or Hevy? Import your log
                </Button>
              </div>
            ) : (
              <div className="flex gap-3">
                <Button variant="small" className="h-14 min-w-[104px] shrink-0" onClick={handleBack}>
                  Back
                </Button>
                <div className="min-w-0 flex-1">
                  <Button disabled={!canAdvance} onClick={handleNext}>
                    {nextLabel}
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
          <Button variant="secondary" onClick={() => handleImport(true)}>
            Import a Strong or Hevy CSV
          </Button>
        </div>
      </Sheet>
    </>
  )
}

function WelcomeScreen({
  phase,
  onSettled,
  onStart,
  onImport,
  onSample,
}: {
  phase: 'wait' | 'run' | undefined
  onSettled: () => void
  onStart: () => void
  onImport: () => void
  onSample: () => void
}) {
  return (
    <div
      className="welcome-screen flex min-h-[calc(100dvh-48px-max(8px,env(safe-area-inset-top))-max(24px,env(safe-area-inset-bottom)))] flex-col"
      data-intro={phase}
      onAnimationEnd={(e) => {
        if (e.animationName === 'welcome-dock-in' || e.animationName === 'intro-fade') onSettled()
      }}
    >
      <div className="flex flex-1 flex-col items-center justify-center px-2 text-center">
        {/* Inline copy of public/logo.svg with the C ring in currentColor ink so both themes hold contrast. */}
        <div className="welcome-mark text-ink" aria-hidden="true">
          <svg viewBox="0 0 100 100">
            <g className="mark-ring">
              <path className="mark-c" pathLength="1" d="M64.78 27.02A30 30 0 1 0 64.78 72.98" fill="none" stroke="currentColor" strokeWidth="16" />
            </g>
            <rect className="mark-plate" x="73.5" y="16" width="11" height="30" rx="3" fill="#d7262e" />
            <path className="mark-l" d="M73.5 54h11v20h8v10H73.5z" fill="#2e8b4f" />
          </svg>
        </div>
        <div className="welcome-copy">
          <h3 className="mt-6 t-display text-ink">C&apos; Lifts</h3>
          <p className="mt-2.5 max-w-[260px] text-balance t-body text-muted">Offline strength log. No account, no tracking.</p>
        </div>
      </div>

      <div className="welcome-dock flex flex-col pt-4">
        <Button onClick={onStart}>Get started</Button>
        <div className="mt-2 flex flex-col">
          <Button variant="quiet" onClick={onImport}>
            Import from Strong or Hevy
          </Button>
          <Button variant="quiet" onClick={onSample}>
            Try the sample day
          </Button>
        </div>
      </div>
    </div>
  )
}

function InstallStep({ hasNativePrompt, onContinue }: { hasNativePrompt: boolean; onContinue: () => void }) {
  return (
    <div className="flex min-h-[calc(100dvh-48px-max(8px,env(safe-area-inset-top))-max(24px,env(safe-area-inset-bottom)))] flex-col">
      <div className="flex-1 pt-4 pb-6">
        <h3 className="step-head t-num-l">Install on your phone</h3>
        <div className="step-list mt-4">
          <InstallGuide variant="sheet" />
        </div>
      </div>
      <div className="sticky bottom-0 -mx-6 -mb-[max(24px,env(safe-area-inset-bottom))] border-t border-line bg-canvas px-6 pt-3 pb-[max(24px,env(safe-area-inset-bottom))]">
        <Button variant={hasNativePrompt ? 'quiet' : 'secondary'} onClick={onContinue}>
          Continue in browser
        </Button>
      </div>
    </div>
  )
}

/** 7-step two-phase plan builder: Your plan (4) + Personalize (3). Previewing is free; saving goes through the legal gate. */
export function Onboarding({ open, intro = false, onClose, requireLegal, onBuildOwn, onSaved }: OnboardingProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const { installed, promptEvent } = useInstallState()
  const [stage, setStage] = useState<'welcome' | 'install' | 'builder'>('welcome')
  const [settled, setSettled] = useState(false)
  const [running, setRunning] = useState(false)
  const [importOpen, setImportOpen] = useState<boolean | null>(null) // null until first opened, so the chunk loads on demand
  const [importLeaves, setImportLeaves] = useState(true) // Welcome & Skip: Done leaves the builder. Step-1 offer: Done returns to it.

  const activeStage: 'welcome' | 'install' | 'builder' = open && intro ? stage : 'builder'
  const showWelcome = activeStage === 'welcome'
  const showInstall = activeStage === 'install'
  const playing = showWelcome && !settled

  // Start once the dialog is open. A tap anywhere skips straight to the settled welcome CTA.
  // Under full motion, taps before the dock fades in (~1450 ms) settle the intro without firing an invisible button (Close still works in 1 tap).
  useEffect(() => {
    if (!playing) return
    let dialog: HTMLDialogElement | null = null
    let timer = 0
    let startedAt = 0
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const end = () => setSettled(true)
    const onDown = (e: PointerEvent) => {
      const inHead = e.target instanceof Element && Boolean(e.target.closest('.sheet-head'))
      const beforeReveal = !reduced && startedAt > 0 && performance.now() - startedAt < 1450
      setSettled(true)
      if (!inHead && beforeReveal && dialog) {
        const stop = (ev: MouseEvent) => {
          ev.preventDefault()
          ev.stopPropagation()
        }
        dialog.addEventListener('click', stop, { capture: true, once: true })
        window.setTimeout(() => dialog?.removeEventListener('click', stop, { capture: true }), 400)
      }
    }
    const id = requestAnimationFrame(() => {
      dialog = hostRef.current?.closest('dialog') ?? null
      startedAt = performance.now()
      dialog?.addEventListener('pointerdown', onDown, { capture: true, once: true })
      setRunning(true)
      timer = window.setTimeout(end, reduced ? 400 : 2200) // fallback: controls can never stay hidden
    })
    return () => {
      cancelAnimationFrame(id)
      clearTimeout(timer)
      dialog?.removeEventListener('pointerdown', onDown, { capture: true })
    }
  }, [playing])

  const phase = playing ? (running ? 'run' : 'wait') : undefined

  const openImport = (leaves: boolean) => {
    setImportLeaves(leaves)
    requireLegal(() => setImportOpen(true))
  }

  return (
    <Sheet open={open} onClose={onClose} title="Build my plan" full instant={intro} hideTitle={showWelcome || showInstall}>
      <div ref={hostRef}>
        {open &&
          (showWelcome ? (
            <WelcomeScreen
              phase={phase}
              onSettled={() => setSettled(true)}
              onStart={() => {
                setSettled(true)
                setStage(installed ? 'builder' : 'install')
              }}
              onImport={() => openImport(true)}
              onSample={onClose}
            />
          ) : showInstall ? (
            <InstallStep hasNativePrompt={promptEvent !== null} onContinue={() => setStage('builder')} />
          ) : (
            <OnboardingContent requireLegal={requireLegal} onBuildOwn={onBuildOwn} onSaved={onSaved} onImport={openImport} />
          ))}
      </div>
      {importOpen !== null && (
        <Suspense fallback={null}>
          <ImportSheet open={importOpen} onClose={() => setImportOpen(false)} onDone={importLeaves ? onSaved : () => setImportOpen(false)} />
        </Suspense>
      )}
    </Sheet>
  )
}
