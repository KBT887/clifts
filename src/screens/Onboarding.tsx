import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import './onboarding/welcomeTagline.css'
import '../styles/v32-onboarding.css'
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
  listLifts,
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
import {
  cleanCoachStyle,
  COACH_DISCLOSURE,
  COACH_NAMES,
  coachStyleLabel,
  defaultCoachStyleForExperience,
  localGreetingSlot,
  writeLastCoachGreetingSlot,
} from '../lib/coach'
import { coachIntroLine } from '../lib/coachOptions'
import { guidePlan } from '../lib/guidePlan'
import { cleanFirstName, MAX_NAME } from '../lib/encourage'
import { cmToFeetInches, defaultHeightUnit, parseHeightCm } from '../lib/height'
import { useInstallState } from '../lib/install'
import { isNativeApp } from '../lib/native/bridge'
import {
  DAY_OPTIONS,
  matchRoutine,
  type DaysPerWeek,
  type ExistingRoutineInput,
  type MatchedPlan,
  type ScheduleTuning,
  type TuningKey,
} from '../lib/matcher'
import {
  defaultFocusesForSplit,
  defaultSplitForDayCount,
  defaultWeekdaysForCount,
  splitPresetById,
  type DayFocusId,
  type SplitPresetId,
} from '../lib/splitFineTune'
import { cleanHidden } from './live/hiddenSwaps'
import { CoachWelcome } from './onboarding/CoachWelcome'
import { coachWelcomeCopy } from './onboarding/coachWelcomeCopy'
import { CurrentSplitStep } from './onboarding/CurrentSplitStep'
import { FigureStep } from './onboarding/FigureStep'
import { GoalStep } from './onboarding/GoalStep'
import { PlanPreview } from './onboarding/PlanPreview'
import { InfoIcon, SelectionIndicator } from './onboarding/SelectionChrome'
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
  getSurveySteps,
  gymSubtitle,
  intentFromSavedProfile,
  parseBodyFigure,
  parseDays,
  parseGoal,
  parseOptionalWeight,
  replacePlanNotice,
  resolveMatcherGoal,
  type ExperienceId,
  type GoalIntent,
  type GymOption,
  type MuscleFocus,
  type OnboardingAnswers,
  type SplitMode,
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

type View = 'survey' | 'welcome' | 'plan'
type PlanResult = { ok: true; plan: MatchedPlan } | { ok: false }

const ONBOARDING_COACH_CHOICES: readonly [CoachChoice, string][] = [
  ['male', 'Theo'],
  ['both', 'Both'],
  ['female', 'Tess'],
]

function GymIcon({ id, name }: { id: string; name: string }) {
  const key = `${id} ${name}`.toLowerCase()
  if (key.includes('home') || key.includes('garage') || key.includes('basement')) {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M4 14.5H15M6.5 14.5V19M12.5 14.5V19M4.5 9.5H12.5M6.5 9.5V14.5M17 7.5V14.5M20 7.5V14.5M17 11H20"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    )
  }
  if (key.includes('travel') || key.includes('hotel')) {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="4" y="8" width="16" height="11" rx="2.5" stroke="currentColor" strokeWidth="1.9" />
        <path d="M9 8V6.2A1.2 1.2 0 0 1 10.2 5h3.6A1.2 1.2 0 0 1 15 6.2V8" stroke="currentColor" strokeWidth="1.9" />
        <path d="M9.5 11.5V15.5M14.5 11.5V15.5M9.5 13.5H14.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      </svg>
    )
  }
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6.5 5V19M17.5 5V19M4 19H20M6.5 8.5H17.5M4.5 12H19.5"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function OnboardingContent({
  requireLegal,
  onBuildOwn,
  onSaved,
  onImport,
  onBackFromStart,
  onBackChange,
  onProgressChange,
}: Pick<OnboardingProps, 'requireLegal' | 'onBuildOwn' | 'onSaved'> & {
  onImport: (leaves: boolean) => void
  onBackFromStart?: () => void
  onBackChange?: (back: (() => void) | undefined) => void
  onProgressChange?: (hasProgress: boolean) => void
}) {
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
  const [splitMode, setSplitMode] = useState<SplitMode>('keep')
  const [splitId, setSplitId] = useState<SplitPresetId>('upper_lower')
  const [scheduleDays, setScheduleDays] = useState<number[]>(() => defaultWeekdaysForCount(4))
  const [dayFocuses, setDayFocuses] = useState<DayFocusId[]>(() => defaultFocusesForSplit('upper_lower', 4))
  const [allowSpacingReorder, setAllowSpacingReorder] = useState(true)
  const splitTouchedRef = useRef(false)
  const [storedEquipment, setStoredEquipment] = useState<readonly string[] | null>(null)
  const [gymTouched, setGymTouched] = useState(false)
  const [bodyFigure, setBodyFigure] = useState<BodyFigure | null>(null)
  const figureTouchedRef = useRef(false)
  const [coachPref, setCoachPref] = useState<{ choice: CoachChoice; show: boolean; explicitStyle?: CoachStyle }>({ choice: 'both', show: true })
  const coachChoiceTouchedRef = useRef(false)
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
        setCoachPref((prev) => ({
          choice: coachChoiceTouchedRef.current ? prev.choice : (settings.coachChoice ?? 'both'),
          show: settings.showCoach !== false,
          explicitStyle: cleanCoachStyle(settings.coachStyle),
        }))
        const savedFigure = parseBodyFigure(settings.bodyFigure)
        // Fresh installs default to 'mixed' in DEFAULT_SETTINGS; only preselect if the user already chose a figure or saved a plan.
        if (savedFigure && !figureTouchedRef.current && (settings.onboardingProfile || savedFigure !== 'mixed')) {
          setBodyFigure(savedFigure)
        }
        if (!settings.onboardingProfile) return
        const { daysPerWeek, focus, equipment, tuning: savedTuning, goalIntent: savedIntent, existingRoutine: savedExisting } =
          settings.onboardingProfile
        const savedDays = parseDays(daysPerWeek)
        const savedGoal = parseGoal(focus)
        const restored = intentFromSavedProfile(savedGoal, savedIntent)
        setStoredEquipment(equipment)
        if (!goalTouchedRef.current) {
          setGoalIntent(restored.goalIntent)
          setMuscleFocus(restored.muscleFocus)
        }
        if (savedExisting && !splitTouchedRef.current) {
          setSplitMode('keep')
          setSplitId(savedExisting.splitId)
          setScheduleDays([...savedExisting.scheduleDays])
          setDayFocuses([...savedExisting.dayFocuses])
          setAllowSpacingReorder(savedExisting.allowSpacingReorder !== false)
        } else if (savedDays && !splitTouchedRef.current) {
          const fallbackSplit = defaultSplitForDayCount(savedDays)
          setSplitId(fallbackSplit)
          setScheduleDays(defaultWeekdaysForCount(savedDays))
          setDayFocuses(defaultFocusesForSplit(fallbackSplit, savedDays))
        }
        // Only "new" (or a saved existing routine) can be told cleanly from the stored profile.
        setAnswers((prev) => ({
          ...prev,
          days: prev.days ?? savedDays,
          experience: prev.experience ?? (savedTuning?.beginner ? 'new' : savedExisting ? 'some' : null),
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

  const steps = useMemo(() => getSurveySteps(answers.experience), [answers.experience])
  const currentStep = steps[Math.min(stepIndex, steps.length - 1)] ?? SURVEY_STEPS[0]

  // Lazily prefill the latest logged body weight only when reaching the stats step (keeps bodyLog out of entry JS).
  useEffect(() => {
    if (currentStep.id !== 'stats' || bodyLogPrefilledRef.current) return
    bodyLogPrefilledRef.current = true
    let cancelled = false
    void import('../db/bodyLog')
      .then(async ({ bodyValueIn, latestBodyEntry }) => {
        const latestWeight = await latestBodyEntry('weight')
        if (cancelled || !latestWeight || weightTouchedRef.current) return
        const unit = weightUnitTouchedRef.current ? weightUnit : initialUnitRef.current
        const shown = bodyValueIn(latestWeight, unit)
        initialWeightRef.current = { value: shown, unit, canonical: latestWeight.value }
        setWeightText(String(shown))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [currentStep.id, weightUnit])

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

  const existingRoutineInput: ExistingRoutineInput | null = useMemo(() => {
    if (answers.experience !== 'some' && answers.experience !== 'experienced') return null
    if (splitMode !== 'keep') return null
    if (scheduleDays.length < 2 || scheduleDays.length > 6 || dayFocuses.length !== scheduleDays.length) return null
    return {
      splitId,
      scheduleDays,
      dayFocuses,
      experience: answers.experience,
      allowSpacingReorder,
    }
  }, [answers.experience, splitMode, scheduleDays, dayFocuses, splitId, allowSpacingReorder])

  const [useVariations, setUseVariations] = useState(false)
  const savedLifts = useLive(listLifts)
  const planResult: PlanResult | null = useMemo(() => {
    if ((view !== 'plan' && view !== 'welcome') || answers.days === null || answers.goal === null || !selectedGym) return null
    try {
      const plan = matchRoutine(buildMatchInput(answers.days, answers.goal, selectedGym.equipmentIds, tuning, hiddenIds, existingRoutineInput))
      return { ok: true, plan }
    } catch {
      return { ok: false }
    }
  }, [view, answers.days, answers.goal, selectedGym, tuning, hiddenIds, existingRoutineInput])
  const alternate = planResult?.ok && savedLifts && selectedGym && !existingRoutineInput
    ? guidePlan(planResult.plan.days, savedLifts, selectedGym.equipmentIds, hiddenIds) : null
  const variations = useVariations ? alternate : null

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

  const canAdvance = currentStep.isComplete(answers, selectedGym?.id ?? null, bodyFigure, statsValid, firstName)
  const replaceNotice = replacePlanNotice(existingRoutines?.length ?? 0)

  const planTotalSteps = steps.find((s) => s.phase === 'plan')?.phaseTotal ?? 4
  const planPct = currentStep.phase === 'plan' ? (currentStep.phaseIndex / currentStep.phaseTotal) * 100 : 100
  const personalizePct = currentStep.phase === 'personalize' ? (currentStep.phaseIndex / currentStep.phaseTotal) * 100 : 0

  const syncSplitForDayCount = (days: DaysPerWeek) => {
    setScheduleDays(defaultWeekdaysForCount(days))
    setSplitId((prev) => {
      const next = splitPresetById(prev).validDays.includes(days) ? prev : defaultSplitForDayCount(days)
      setDayFocuses(defaultFocusesForSplit(next, days))
      return next
    })
  }

  const selectDays = (days: DaysPerWeek) => {
    setAnswers((a) => ({ ...a, days }))
    if (!splitTouchedRef.current || scheduleDays.length !== days) {
      syncSplitForDayCount(days)
    }
  }
  const selectExperience = (experience: ExperienceId) => {
    tuningTouchedRef.current = true
    setAnswers((a) => ({ ...a, experience }))
    setTuning((prev) => ({ ...prev, beginner: experience === 'new' }))
    if ((experience === 'some' || experience === 'experienced') && answers.days && !splitTouchedRef.current) {
      syncSplitForDayCount(answers.days)
    }
  }
  const handleChangeSplitMode = (mode: SplitMode) => {
    splitTouchedRef.current = true
    setSplitMode(mode)
  }
  const handleToggleWeekday = (dayIdx: number) => {
    splitTouchedRef.current = true
    const has = scheduleDays.includes(dayIdx)
    if (has && scheduleDays.length <= 2) return
    if (!has && scheduleDays.length >= 6) return
    const nextScheduleDays = has
      ? scheduleDays.filter((d) => d !== dayIdx)
      : [...scheduleDays, dayIdx].sort((a, b) => a - b)
    const nextCount = nextScheduleDays.length as DaysPerWeek
    setAnswers((a) => ({ ...a, days: nextCount }))
    setScheduleDays(nextScheduleDays)

    if (splitId === 'custom') {
      const prevMap = new Map<number, DayFocusId>()
      scheduleDays.forEach((d, idx) => prevMap.set(d, dayFocuses[idx] ?? 'full_body'))
      const defaults = defaultFocusesForSplit('custom', nextCount)
      setDayFocuses(nextScheduleDays.map((d, idx) => prevMap.get(d) ?? defaults[idx]))
      return
    }

    const nextSplit = splitPresetById(splitId).validDays.includes(nextCount) ? splitId : defaultSplitForDayCount(nextCount)
    if (nextSplit !== splitId) setSplitId(nextSplit)
    setDayFocuses(defaultFocusesForSplit(nextSplit, nextCount))
  }
  const handleSelectSplit = (nextSplit: SplitPresetId) => {
    splitTouchedRef.current = true
    setSplitId(nextSplit)
    setDayFocuses(defaultFocusesForSplit(nextSplit, scheduleDays.length))
  }
  const handleChangeDayFocus = (index: number, focus: DayFocusId) => {
    splitTouchedRef.current = true
    setDayFocuses((prev) => prev.map((item, idx) => (idx === index ? focus : item)))
  }
  const handleToggleSpacingReorder = () => {
    splitTouchedRef.current = true
    setAllowSpacingReorder((prev) => !prev)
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
  }
  const selectCoachChoice = (choice: CoachChoice) => {
    coachChoiceTouchedRef.current = true
    setCoachPref((prev) => ({ ...prev, choice }))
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
      setFirstName('')
      nameTouchedRef.current = false
    }
    if (stepIndex < steps.length - 1) {
      setDir('next')
      setStepIndex((i) => i + 1)
    } else {
      setSaveError(null)
      setView(coachPref.show ? 'welcome' : 'plan')
    }
  }

  const handleNext = () => {
    if (!canAdvance) return
    if (currentStep.id === 'gym' && selectedGym && answers.gymId !== selectedGym.id) {
      // Lock in the preselected gym so going back preserves it.
      setGymTouched(true)
      setAnswers((a) => ({ ...a, gymId: selectedGym.id }))
    }
    if (stepIndex < steps.length - 1) {
      setDir('next')
      setStepIndex((i) => i + 1)
    } else {
      setSaveError(null)
      setView(coachPref.show ? 'welcome' : 'plan')
    }
  }

  const handleBack = () => {
    if (stepIndex > 0) {
      setDir('back')
      setStepIndex((i) => i - 1)
    }
  }

  const handleBackFromWelcome = () => {
    setDir('back')
    setSaveError(null)
    setView('survey')
  }

  const handleContinueFromWelcome = () => {
    setDir('next')
    setSaveError(null)
    setView('plan')
  }

  const handleBackFromPlan = () => {
    setDir('back')
    setSaveError(null)
    setView('survey')
  }

  const backRef = useRef({
    handleBack,
    handleBackFromWelcome,
    handleBackFromPlan,
    onBackFromStart,
  })
  useEffect(() => {
    backRef.current = { handleBack, handleBackFromWelcome, handleBackFromPlan, onBackFromStart }
  })

  useEffect(() => {
    if (!onBackChange) return
    if (view === 'welcome') {
      onBackChange(() => backRef.current.handleBackFromWelcome())
    } else if (view === 'plan') {
      onBackChange(() => backRef.current.handleBackFromPlan())
    } else if (stepIndex > 0) {
      onBackChange(() => backRef.current.handleBack())
    } else if (onBackFromStart) {
      onBackChange(() => backRef.current.onBackFromStart?.())
    } else {
      onBackChange(undefined)
    }
  }, [view, stepIndex, onBackFromStart, onBackChange])

  useEffect(() => () => onBackChange?.(undefined), [onBackChange])

  useEffect(() => {
    onProgressChange?.(stepIndex > 0 || view !== 'survey')
  }, [stepIndex, view, onProgressChange])

  useEffect(() => () => onProgressChange?.(false), [onProgressChange])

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
    const profile = buildOnboardingProfile(answers.days, answers.goal, gym.equipmentIds, tuning, goalIntent, existingRoutineInput)
    const cleanedName = cleanFirstName(firstName)
    const figureToSave = figureTouchedRef.current ? bodyFigure : null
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
          await (await import('../db/boot')).bootSeed()
          if (variations) await replacePlan(variations.days, profile, variations.choices)
          else await replacePlan(plan.days, profile)
          const prefPatch: Partial<Settings> = {}
          if (cleanedName) prefPatch.firstName = cleanedName
          if (figureToSave) prefPatch.bodyFigure = figureToSave
          if (coachChoiceTouchedRef.current) prefPatch.coachChoice = coachPref.choice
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
          writeLastCoachGreetingSlot(localGreetingSlot())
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
    currentStep.id === 'gym'
      ? 'Next \u00b7 Personalize'
      : currentStep.id === 'name'
        ? coachPref.show
          ? 'Continue'
          : 'See my plan'
        : 'Next'
  const showPersonalizeSkip = currentStep.phase === 'personalize'
  const activeCoachStyle = coachPref.explicitStyle ?? defaultCoachStyleForExperience(answers.experience)
  const welcomeDisclosure = coachWelcomeCopy(coachPref.choice, cleanFirstName(firstName)).disclosure

  return (
    <>
      <div
        ref={topRef}
        className="flex min-h-[calc(var(--app-h)-48px-max(8px,env(safe-area-inset-top))-max(24px,env(safe-area-inset-bottom)))] flex-col"
      >
        <div className="flex-1 pb-6" data-dir={dir ?? 'next'}>
          {view === 'survey' ? (
            <>
              <div className="flex min-h-10 items-center justify-between gap-3">
                <p className="v32-eyebrow" data-testid="onboarding-phase-label">
                  <span className="text-ink">{currentStep.phase === 'plan' ? 'Your plan' : 'Personalize'}</span>
                  {' / '}
                  {currentStep.phaseIndex} of {currentStep.phaseTotal}
                </p>
              </div>

              <div className="flex w-full gap-1.5" aria-hidden="true" data-testid="onboarding-progress-tracks">
                <div className="recessed-well v32-prog-track h-1.5 overflow-hidden rounded-full" style={{ flex: planTotalSteps }}>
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
                <div className="recessed-well v32-prog-track h-1.5 flex-[3] overflow-hidden rounded-full">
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

              {currentStep.id === 'name' && coachPref.show && (
                <CoachVoiceCard
                  surface="canvas"
                  className="mt-5"
                  testId="onboarding-coach-intro"
                  avatar={
                    coachPref.choice === 'both' ? (
                      <CoachDuoAvatar pose="ready" size={48} ringClass="ring-surface" />
                    ) : (
                      <CoachAvatar choice={coachPref.choice} pose="ready" size={48} />
                    )
                  }
                  speaker={coachPref.choice === 'both' ? `${COACH_NAMES.male} & ${COACH_NAMES.female}` : COACH_NAMES[coachPref.choice]}
                  subtitle={coachPref.choice === 'both' ? 'Your coaches' : 'Your coach'}
                  styleLabel={coachStyleLabel(activeCoachStyle)}
                  lead={coachIntroLine(coachPref.choice, cleanFirstName(firstName))}
                  leadTestId="coach-intro-line"
                />
              )}

              <h3 key={`h-${currentStep.id}`} id={questionId} className="step-head mt-4 text-[28px] leading-[32px] font-extrabold tracking-[-0.5px]" style={{ fontStretch: '125%' }}>
                {currentStep.question}
              </h3>
              {currentStep.subtitle && (
                <p key={`sub-${currentStep.id}`} className="step-head mt-1.5 t-small text-muted">
                  {currentStep.subtitle}
                </p>
              )}

              {currentStep.id === 'days' && (
                <>
                  <div key={`l-${currentStep.id}`} role="group" aria-labelledby={questionId} className="step-list mt-4 flex flex-col gap-2">
                    {DAY_OPTIONS.map((days) => {
                      const selected = answers.days === days
                      return (
                        <button
                          key={days}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => selectDays(days)}
                          className={`press onb-card flex min-h-[62px] w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left ${
                            selected ? 'onb-card-selected' : ''
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`grid size-10 shrink-0 place-items-center rounded-full t-num-m font-extrabold ${
                              selected ? 'onb-badge-selected' : 'onb-badge'
                            }`}
                          >
                            {days}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block t-strong text-ink">{days} days</span>
                            <span className="mt-0.5 block t-small text-muted">{DAY_DESCRIPTIONS[days]}</span>
                          </span>
                          <SelectionIndicator selected={selected} />
                        </button>
                      )
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleImport(false)}
                    className="press hover-dim mt-4 flex min-h-11 w-full items-center justify-center gap-1 t-small text-muted"
                  >
                    <span>Coming from Strong or Hevy?</span>
                    <span className="font-semibold text-ink underline underline-offset-4">Import your log</span>
                  </button>
                </>
              )}

              {currentStep.id === 'experience' && (
                <div key={`l-${currentStep.id}`} role="group" aria-labelledby={questionId} className="step-list mt-5 flex flex-col gap-2.5">
                  {EXPERIENCE_OPTIONS.map((opt) => {
                    const selected = answers.experience === opt.id
                    const voiceLabel = coachStyleLabel(defaultCoachStyleForExperience(opt.id))
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => selectExperience(opt.id)}
                        className={`press onb-card flex min-h-[104px] w-full items-center gap-3.5 rounded-2xl px-4 py-3.5 text-left ${
                          selected ? 'onb-card-selected' : ''
                        }`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block t-strong text-ink">{opt.name}</span>
                          <span className="mt-1 block t-small text-muted">{opt.description}</span>
                          <span
                            className={`mt-2.5 inline-flex items-center rounded-full px-2.5 py-0.5 text-xs leading-4 font-semibold ${
                              selected ? 'onb-voice-pill onb-voice-pill-selected' : 'onb-voice-pill'
                            }`}
                          >
                            Default voice: {voiceLabel}
                          </span>
                        </span>
                        <SelectionIndicator selected={selected} />
                      </button>
                    )
                  })}
                </div>
              )}

              {currentStep.id === 'currentSplit' && (
                <CurrentSplitStep
                  questionId={questionId}
                  splitMode={splitMode}
                  splitId={splitId}
                  scheduleDays={scheduleDays}
                  dayFocuses={dayFocuses}
                  allowSpacingReorder={allowSpacingReorder}
                  onChangeSplitMode={handleChangeSplitMode}
                  onToggleWeekday={handleToggleWeekday}
                  onSelectSplit={handleSelectSplit}
                  onChangeDayFocus={handleChangeDayFocus}
                  onToggleSpacingReorder={handleToggleSpacingReorder}
                />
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
                          className={`press onb-card flex min-h-[80px] w-full items-center gap-3.5 rounded-2xl px-4 py-3.5 text-left ${
                            selected ? 'onb-card-selected' : ''
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`grid size-10 shrink-0 place-items-center rounded-[12px] ${
                              selected ? 'onb-badge-selected' : 'onb-badge'
                            }`}
                          >
                            <GymIcon id={gym.id} name={gym.name} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block t-strong text-ink">{gym.name}</span>
                            <span className="mt-0.5 block t-small text-muted">{gymSubtitle(gym)}</span>
                          </span>
                          <SelectionIndicator selected={selected} />
                        </button>
                      )
                    })}
                  </div>
                  <div className="onb-info mt-3.5 flex items-start gap-2.5 rounded-2xl px-4 py-3.5">
                    <InfoIcon />
                    <p className="t-small text-muted">
                      Fine-tune your exact equipment anytime under the gym name on Today.
                    </p>
                  </div>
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
                  className="step-list mt-1.5 flex flex-col gap-3"
                  onSubmit={(e) => {
                    e.preventDefault()
                    handleNext()
                  }}
                >
                  <p className="t-small text-muted">Optional. Stays on your phone.</p>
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
                    className="stat-well mt-1 h-14 w-full rounded-2xl px-4 t-body text-ink placeholder:text-muted/60"
                  />
                  {coachPref.show && (
                    <div className="mt-2">
                      <p className="text-xs font-bold uppercase tracking-[0.07em] text-muted">
                        Choose your coach
                      </p>
                      <div
                        role="group"
                        aria-label="Choose your coach"
                        className="mt-2 grid grid-cols-3 gap-2"
                      >
                        {ONBOARDING_COACH_CHOICES.map(([id, label]) => {
                          const selected = coachPref.choice === id
                          return (
                            <button
                              key={id}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => selectCoachChoice(id)}
                              className={`press onb-card flex flex-col items-center justify-center gap-1.5 rounded-2xl px-2 py-2.5 text-center ${
                                selected ? 'onb-card-selected' : ''
                              }`}
                            >
                              {id === 'both' ? (
                                <CoachDuoAvatar pose="ready" size={36} ringClass="ring-surface" />
                              ) : (
                                <CoachAvatar choice={id} pose="ready" size={36} />
                              )}
                              <span className="text-[13px] font-bold text-ink">{label}</span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}
                  <p className="t-small text-muted">{COACH_DISCLOSURE}</p>
                </form>
              )}
            </>
          ) : view === 'welcome' ? (
            <CoachWelcome
              choice={coachPref.choice}
              onChangeChoice={selectCoachChoice}
              firstName={cleanFirstName(firstName)}
              coachStyle={activeCoachStyle}
              daysPerWeek={answers.days ?? DAY_OPTIONS[0]}
              goalIntent={goalIntent}
              gymName={selectedGym?.name ?? ''}
              templateName={planResult?.ok ? planResult.plan.templateName : null}
              fineTuned={Boolean(planResult?.ok && planResult.plan.advice.fineTune)}
            />
          ) : (
            <>
              {!!alternate?.choices.size && (
                <label className="flex min-h-12 items-center gap-3 t-body">
                  <input type="checkbox" checked={useVariations} onChange={e => setUseVariations(e.target.checked)} />
                  Include {alternate.choices.size} Gym Guide {alternate.choices.size === 1 ? 'variation' : 'variations'} and save them to my lifts
                </label>
              )}
              <PlanPreview
                plan={planResult?.ok ? { ...planResult.plan, days: variations?.days ?? planResult.plan.days } : null}
                variations={variations?.choices}
                daysPerWeek={answers.days ?? DAY_OPTIONS[0]}
                gymName={selectedGym?.name ?? ''}
                tuning={tuning}
                onToggleTuning={toggleTuning}
                firstName={cleanFirstName(firstName)}
                goalIntent={goalIntent}
                coachChoice={coachPref.choice}
                coachStyle={activeCoachStyle}
                showCoach={coachPref.show}
                allowSpacingReorder={allowSpacingReorder}
                onToggleSpacingReorder={handleToggleSpacingReorder}
              />
            </>
          )}
        </div>

        <div className="onb-dock glass-chrome sticky bottom-0 z-20 -mx-6 -mb-[max(24px,env(safe-area-inset-bottom))] px-6 pt-3.5 pb-[max(24px,env(safe-area-inset-bottom))]">
          {view === 'survey' ? (
            stepIndex === 0 ? (
              <div className="flex gap-3">
                <Button
                  variant="small"
                  className="h-14 min-w-[104px] shrink-0"
                  aria-label="Skip: import a Strong or Hevy CSV, or build my own"
                  onClick={handleSkipStep}
                >
                  Skip
                </Button>
                <div className="min-w-0 flex-1">
                  <Button disabled={!canAdvance} onClick={handleNext}>
                    Next
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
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
                {showPersonalizeSkip && (
                  <Button variant="quiet" onClick={handleSkipStep}>
                    Skip
                  </Button>
                )}
              </div>
            )
          ) : view === 'welcome' ? (
            <div className="flex flex-col gap-2">
              <div className="flex gap-3">
                <Button variant="small" className="h-14 min-w-[104px] shrink-0" onClick={handleBackFromWelcome}>
                  Back
                </Button>
                <div className="min-w-0 flex-1">
                  <Button onClick={handleContinueFromWelcome}>
                    See my plan
                  </Button>
                </div>
              </div>
              <p className="text-center text-xs leading-4 text-muted">{welcomeDisclosure}</p>
            </div>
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
      className="welcome-screen wv flex min-h-[calc(var(--app-h)-48px-max(8px,env(safe-area-inset-top))-max(24px,env(safe-area-inset-bottom)))] flex-col"
      data-intro={phase}
      onAnimationEnd={(e) => {
        if (e.animationName === 'wv-dock-end') onSettled()
      }}
    >
      <div className="wv-body">
        {/* Inline copy of public/logo.svg: the C ring in ink, red plate and green L, inside the app-icon tile. */}
        <div className="wv-tile" aria-hidden="true">
          <svg viewBox="0 0 100 100">
            <path className="wv-c" pathLength="1" d="M64.78 27.02A30 30 0 1 0 64.78 72.98" fill="none" stroke="currentColor" strokeWidth="16" />
            <rect className="wv-plate" x="73.5" y="16" width="11" height="30" rx="3" fill="#d7262e" />
            <path className="wv-l" d="M73.5 54h11v20h8v10H73.5z" fill="#2e8b4f" />
          </svg>
        </div>
        <h3 className="wv-title t-display text-ink">C&apos; Lifts</h3>
        <p className="wv-tag t-body">Offline workout coach. No account, no ads.</p>
        <div className="wv-bb" aria-hidden="true">
          <span className="wv-sheen">
            <i />
          </span>
        </div>
        <p className="wv-load t-small">
          <b>45 + 25 lb per side</b> on a 45 lb bar
        </p>
        <div className="wv-rule" aria-hidden="true" />
        <ul className="wv-stats">
          <li>
            <b>100%</b>
            <span>Offline</span>
          </li>
          <li>
            <b>Plate</b>
            <span>Math</span>
          </li>
          <li>
            <b>Zero</b>
            <span>Signal</span>
          </li>
        </ul>
      </div>

      <div className="wv-dock">
        <Button onClick={onStart}>
          <span>Get started</span>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </Button>
        <Button variant="secondary" onClick={onImport}>
          Import from Strong or Hevy
        </Button>
        <button
          type="button"
          onClick={onSample}
          className="press hover-dim mx-auto inline-flex min-h-11 items-center justify-center px-4 t-small font-medium text-muted underline underline-offset-4"
        >
          Try the sample day
        </button>
      </div>
    </div>
  )
}

function InstallStep({ hasNativePrompt, onContinue }: { hasNativePrompt: boolean; onContinue: () => void }) {
  return (
    <div className="flex min-h-[calc(var(--app-h)-48px-max(8px,env(safe-area-inset-top))-max(24px,env(safe-area-inset-bottom)))] flex-col">
      <div className="flex-1 pt-2 pb-6">
        <h3 className="step-head t-num-l">Install on your phone</h3>
        <div className="step-list mt-2">
          <InstallGuide variant="sheet" />
          <aside className="onb-info mt-3.5 rounded-2xl p-4">
            <p className="t-strong text-ink">Why install?</p>
            <p className="mt-1 t-small text-muted">
              Safari can clear plain browser tabs after 7 idle days. Installed home-screen apps keep your workouts.
            </p>
          </aside>
        </div>
      </div>
      <div className="onb-dock glass-chrome sticky bottom-0 z-20 -mx-6 -mb-[max(24px,env(safe-area-inset-bottom))] px-6 pt-3.5 pb-[max(24px,env(safe-area-inset-bottom))]">
        <Button variant={hasNativePrompt ? 'secondary' : 'primary'} onClick={onContinue}>
          Continue in browser
        </Button>
      </div>
    </div>
  )
}

/** 7-step two-phase plan builder: Your plan (4) + Personalize (3). Previewing is free; saving goes through the legal gate. */
export function Onboarding({ open, intro = false, onClose, requireLegal, onBuildOwn, onSaved }: OnboardingProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const { installed: pwaInstalled, promptEvent } = useInstallState()
  const installed = pwaInstalled || isNativeApp()
  const [stage, setStage] = useState<'welcome' | 'install' | 'builder'>('welcome')
  const [settled, setSettled] = useState(false)
  const [running, setRunning] = useState(false)
  const [importOpen, setImportOpen] = useState<boolean | null>(null) // null until first opened, so the chunk loads on demand
  const [importLeaves, setImportLeaves] = useState(true) // Welcome & Skip: Done leaves the builder. Step-1 offer: Done returns to it.
  const [builderBack, setBuilderBack] = useState<(() => void) | undefined>(undefined)
  const [hasProgress, setHasProgress] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (!open) {
      setConfirmDiscard(false)
      setHasProgress(false)
    }
  }
  const registerBuilderBack = useCallback((fn: (() => void) | undefined) => {
    setBuilderBack(() => fn)
  }, [])
  const handleProgressChange = useCallback((next: boolean) => {
    setHasProgress(next)
  }, [])

  const activeStage: 'welcome' | 'install' | 'builder' = open && intro ? stage : 'builder'
  const showWelcome = activeStage === 'welcome'
  const showInstall = activeStage === 'install'
  const playing = showWelcome && !settled

  // Start once the dialog is open. A tap anywhere skips straight to the settled welcome CTA.
  // Under full motion, taps before the dock fades in (~1900 ms) settle the intro without firing an invisible button (Close still works in 1 tap).
  useEffect(() => {
    if (!playing) return
    let dialog: HTMLDialogElement | null = null
    let timer = 0
    let startedAt = 0
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const end = () => setSettled(true)
    const onDown = (e: PointerEvent) => {
      const inHead = e.target instanceof Element && Boolean(e.target.closest('.sheet-head'))
      const beforeReveal = !reduced && startedAt > 0 && performance.now() - startedAt < 1900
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
      timer = window.setTimeout(end, reduced ? 400 : 2800) // fallback: controls can never stay hidden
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

  const handleBackFromBuilderStart = useMemo(
    () => (intro ? () => setStage(installed ? 'welcome' : 'install') : undefined),
    [intro, installed],
  )

  const sheetOnBack = showInstall ? () => setStage('welcome') : activeStage === 'builder' ? builderBack : undefined
  const shouldConfirmClose = activeStage === 'builder' && hasProgress

  // Prevent native Escape from closing the builder <dialog> while survey answers are in progress.
  useEffect(() => {
    if (!open || !shouldConfirmClose || confirmDiscard) return
    const dialog = hostRef.current?.closest('dialog')
    if (!dialog) return
    const onCancel = (e: Event) => {
      e.preventDefault()
      setConfirmDiscard(true)
    }
    dialog.addEventListener('cancel', onCancel)
    return () => dialog.removeEventListener('cancel', onCancel)
  }, [open, shouldConfirmClose, confirmDiscard])

  const handleRequestClose = () => {
    if (shouldConfirmClose && !confirmDiscard) {
      setConfirmDiscard(true)
      return
    }
    setConfirmDiscard(false)
    onClose()
  }

  const keepGoing = () => {
    setConfirmDiscard(false)
    const dialog = hostRef.current?.closest('dialog')
    if (dialog && !dialog.open) dialog.showModal()
  }

  const confirmAndClose = () => {
    setConfirmDiscard(false)
    onClose()
  }

  return (
    <>
      <Sheet
        open={open}
        onClose={handleRequestClose}
        onBack={sheetOnBack}
        swipeBack={!playing}
        title="Build my plan"
        full
        instant={intro}
        hideTitle={showWelcome || showInstall}
      >
        <div ref={hostRef} className="v32-onb">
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
              <OnboardingContent
                requireLegal={requireLegal}
                onBuildOwn={onBuildOwn}
                onSaved={onSaved}
                onImport={openImport}
                onBackFromStart={handleBackFromBuilderStart}
                onBackChange={registerBuilderBack}
                onProgressChange={handleProgressChange}
              />
            ))}
        </div>
        {importOpen !== null && (
          <Suspense fallback={null}>
            <ImportSheet open={importOpen} onClose={() => setImportOpen(false)} onDone={importLeaves ? onSaved : () => setImportOpen(false)} />
          </Suspense>
        )}
      </Sheet>

      <Sheet open={open && confirmDiscard} onClose={keepGoing} title="Discard answers?">
        <p className="mt-1 t-body text-muted">Your plan answers so far will not be saved.</p>
        <div className="mt-4 flex flex-col gap-2">
          <Button variant="primary" onClick={confirmAndClose} data-testid="onboarding-discard-confirm">
            Discard answers
          </Button>
          <Button variant="quiet" onClick={keepGoing}>
            Keep going
          </Button>
        </div>
      </Sheet>
    </>
  )
}
