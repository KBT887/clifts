import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { discardActiveSession } from './db/activeSession'
import { listRoutines } from './db/routineReads'
import type { ActiveSession, Routine } from './db/schema'
import { getActiveSession } from './db/sessionReads'
import { DEFAULT_SETTINGS, getSettings, requestPersistence, updateSettings, type Settings } from './db/settings'
import { useLive } from './db/useLive'
import { Button } from './components/Button'
import type { RequireLegal } from './components/Legal'
import { TAB_LABELS, TabBar, type Tab } from './components/TabBar'
import { LEGAL_VERSION, type LegalSlug } from './config/legalVersion'
import {
  clearLastCoachGreetingSlot,
  isStandaloneColdLaunch,
  localGreetingSlot,
  readLastCoachGreetingSlot,
  shouldPlayLaunchLogo,
  shouldShowDailyCoachCheckin,
  writeLastCoachGreetingSlot,
} from './lib/coach'
import { resolveCoachStyle } from './lib/coachStyle'
import { applyTheme, followSystemTheme } from './lib/theme'
import { dayIndex } from './lib/week'
import { Today } from './screens/Today'
import {
  isRestDayStartGuarded,
  isSameLocalDay,
  msUntilNextLocalMidnight,
  resolveStartWorkoutAction,
  safeRead,
  todayRoutine,
} from './screens/today/helpers'

const loadLegal = () => import('./components/Legal')
const LegalGate = lazy(() => loadLegal().then((m) => ({ default: m.LegalGate })))
const LegalPage = lazy(() => loadLegal().then((m) => ({ default: m.LegalPage })))

const Progress = lazy(() => import('./screens/Progress').then((m) => ({ default: m.Progress })))
const Log = lazy(() => import('./screens/Log').then((m) => ({ default: m.Log })))
const Body = lazy(() => import('./screens/Body').then((m) => ({ default: m.Body })))
const GymSheet = lazy(() => import('./screens/GymSheet').then((m) => ({ default: m.GymSheet })))
const LiftLibrary = lazy(() => import('./screens/LiftLibrary').then((m) => ({ default: m.LiftLibrary })))
const LiveSession = lazy(() => import('./screens/LiveSession').then((m) => ({ default: m.LiveSession })))
const Onboarding = lazy(() => import('./screens/Onboarding').then((m) => ({ default: m.Onboarding })))
const Planner = lazy(() => import('./screens/Planner').then((m) => ({ default: m.Planner })))
const RoutineEditor = lazy(() => import('./screens/RoutineEditor').then((m) => ({ default: m.RoutineEditor })))
const loadSettings = () => import('./components/SettingsSheet').then((m) => ({ default: m.SettingsSheet }))
const SettingsSheet = lazy(loadSettings)
const PostWorkout = lazy(() => import('./components/PostWorkout'))
const DailyCoachCheckin = lazy(() => import('./screens/daily/DailyCoachCheckin').then((m) => ({ default: m.DailyCoachCheckin })))
const PullToRefresh = lazy(() => import('./components/UpdateBanner').then((m) => ({ default: m.PullToRefresh })))

const BLANK = <div className="h-[var(--app-h)] bg-canvas" aria-busy="true" />
const isAppLockOn = () => {
  try {
    return (localStorage.getItem('clifts.appLock') || '').includes('"scope":"app"')
  } catch {
    return false
  }
}

const matchHash = <T extends string>(rx: RegExp): T | null => (location.hash.match(rx)?.[1] as T | undefined) ?? null
const legalFromHash = () => matchHash<LegalSlug>(/^#\/(terms|privacy|medical)$/)

// Deep links to the Milestone 2 screens: #/gym, #/plan, #/build, #/lifts, #/routine (a new routine).
type Panel = 'gym' | 'plan' | 'build' | 'lifts' | 'routine'
const panelFromHash = () => matchHash<Panel>(/^#\/(gym|plan|build|lifts|routine)$/)

export default function App() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [loaded, setLoaded] = useState(false)
  const [tab, setTab] = useState<Tab>('workout')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsMounted, setSettingsMounted] = useState(false)
  const [legalMounted, setLegalMounted] = useState(false)
  const [gateOpen, setGateOpen] = useState(false)
  const [liveMode, setLiveMode] = useState<'auto' | 'open' | 'closed'>('auto')
  const [liveMountedUser, setLiveMountedUser] = useState(false)
  const [adhocRoutine, setAdhocRoutine] = useState<Routine | null>(null)
  const [afterFinish, setAfterFinish] = useState<Settings | null>(null)
  const [legal, setLegal] = useState(legalFromHash)
  const [coldPwa] = useState(() => isStandaloneColdLaunch())
  const [panel, setPanel] = useState<Panel | null>(() => (coldPwa ? null : panelFromHash()))
  const [mountedPanels, setMountedPanels] = useState<Partial<Record<Panel, true>>>(() => {
    const initial = coldPwa ? null : panelFromHash()
    return initial ? { [initial]: true } : {}
  })
  const [firstOpen, setFirstOpen] = useState(false)
  const [dailyCheckin, setDailyCheckin] = useState<{ open: boolean; date: Date; launchIntro: boolean } | null>(null)
  const [appLocked, setAppLocked] = useState(isAppLockOn)
  const [pendingUnlockCheckin, setPendingUnlockCheckin] = useState(false)
  const [bootRoutines, setBootRoutines] = useState<Routine[] | undefined>(undefined)
  const [now, setNow] = useState(() => new Date())
  const pending = useRef<(() => void) | null>(null)
  const hashNavigated = useRef(false)
  const mainRef = useRef<HTMLElement>(null)
  const shellRef = useRef<HTMLDivElement>(null)
  const liveRoutines = useLive(() => safeRead(() => listRoutines(), [] as Routine[]), [])
  const routines = liveRoutines ?? bootRoutines
  const activeSession = useLive(() => safeRead<ActiveSession | undefined>(() => getActiveSession(), undefined), [])
  const activeLoggedCount = activeSession ? activeSession.draftSets.filter((s) => s.completed).length : 0
  const todayIdx = dayIndex(now)
  const scheduledToday = routines && routines.length > 0 ? todayRoutine(routines, todayIdx) : null
  const currentRoutine = scheduledToday ?? (routines && routines.length > 0 ? routines[0] : null)
  const isRestDayGuard = isRestDayStartGuarded({
    routines,
    scheduledToday,
    activeLoggedCount,
    completedWorkoutsCount: settings.completedWorkoutsCount,
  })
  const [restCautionTick, setRestCautionTick] = useState(0)

  // Keep the active local calendar day fresh across midnight, wake-from-sleep, and tab switches.
  useEffect(() => {
    let timerId = 0
    const refresh = () => {
      const fresh = new Date()
      setNow((prev) => (isSameLocalDay(prev, fresh) ? prev : fresh))
    }
    const schedule = () => {
      window.clearTimeout(timerId)
      // +50ms avoids firing 1ms before local midnight due to timer coalescing.
      timerId = window.setTimeout(() => {
        refresh()
        schedule()
      }, msUntilNextLocalMidnight(new Date()) + 50)
    }
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      refresh()
      schedule()
    }
    const onFocus = () => {
      refresh()
      schedule()
    }
    schedule()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearTimeout(timerId)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onFocus)
    }
  }, [])

  const autoResume = liveMode === 'auto' && activeLoggedCount > 0
  const liveOpen = liveMode === 'open' || autoResume
  const liveMounted = liveMountedUser || autoResume

  const openLive = () => {
    setLiveMountedUser(true)
    setLiveMode('open')
  }

  const startWorkout = () => {
    if (resolveStartWorkoutAction(isRestDayGuard) === 'rest_caution') {
      setRestCautionTick((t) => t + 1)
    } else {
      requireLegal(openLive)
    }
  }

  const closeLive = () => {
    setLiveMode('closed')
    setAdhocRoutine(null)
    const before = settings.completedWorkoutsCount
    void getSettings().then((fresh) => {
      setSettings(fresh)
      // Only a finish raises the count (closing or discarding does not), so this is the one post-workout moment.
      if (fresh.completedWorkoutsCount > before) setAfterFinish(fresh)
    })
  }

  const startAdhocWorkout = (r: Routine) =>
    requireLegal(() => {
      setAdhocRoutine(r)
      if (activeSession && activeLoggedCount === 0) {
        void discardActiveSession().finally(openLive)
      } else {
        openLive()
      }
    })

  // Leaving the builder in any way (close, build my own, save) ends the first open for good.
  const endFirstOpen = () => {
    if (!firstOpen) return
    setFirstOpen(false)
    writeLastCoachGreetingSlot(localGreetingSlot())
    void updateSettings({ firstBuilderDoneAt: new Date().toISOString() }).then(setSettings)
  }

  const mountPanel = (next: Panel) => setMountedPanels((prev) => (prev[next] ? prev : { ...prev, [next]: true }))

  const openPanel = (next: Panel) => {
    if (next !== 'build') endFirstOpen()
    mountPanel(next)
    setPanel(next)
  }

  const openDailyCheckinIfDue = (
    s: Settings,
    hasPlan: boolean,
    activeLogged: number,
    hasOverlay: boolean,
    isFirst: boolean,
    isFreshBoot = false,
    forceColdLaunch = false,
  ) => {
    const now = new Date()
    const currentSlot = localGreetingSlot(now)
    const lastGreetingSlot = forceColdLaunch ? null : readLastCoachGreetingSlot()
    if (
      !shouldShowDailyCoachCheckin({
        currentSlot,
        lastGreetingSlot,
        hasPlan,
        showCoach: s.showCoach !== false,
        firstOpen: isFirst,
        activeLoggedCount: activeLogged,
        hasOverlayOrDeepLink: hasOverlay,
      })
    ) {
      return
    }
    writeLastCoachGreetingSlot(currentSlot)
    setDailyCheckin({ open: true, date: now, launchIntro: shouldPlayLaunchLogo(isFreshBoot, lastGreetingSlot) })
  }

  useEffect(() => {
    let cancelled = false
    if (coldPwa) {
      clearLastCoachGreetingSlot()
      if (panelFromHash()) history.replaceState(null, '', location.pathname + location.search)
    }
    void Promise.all([
      safeRead(() => getSettings(), DEFAULT_SETTINGS),
      safeRead(() => listRoutines(), [] as Routine[]),
      safeRead<ActiveSession | undefined>(() => getActiveSession(), undefined),
      // Fail closed: the lock is reconciled with its IndexedDB copy before anything is painted, so a tampered
      // or cleared localStorage value cannot flash the log (or keep the lock off) on the next launch.
      import('./lib/appLock')
        .then((m) => m.resolveAppLockAtBoot())
        .catch(isAppLockOn),
    ]).then(([s, rs, active, locked]) => {
      if (cancelled) return
      setSettings(s)
      setBootRoutines(rs)
      setAppLocked(locked)
      setLoaded(true)
      const hasDeepLink = Boolean((!coldPwa && panelFromHash()) || legalFromHash())
      // First open only: no plan, builder never left, not a returning user. Opens on the welcome intro.
      const fresh =
        rs.length === 0 && !s.firstBuilderDoneAt && !s.onboardingProfile && !s.legalAcceptedAt && s.completedWorkoutsCount === 0
      if (fresh && !hasDeepLink) {
        setFirstOpen(true)
        mountPanel('build')
        setPanel('build')
        return
      }
      const activeLogged = active ? active.draftSets.filter((d) => d.completed).length : 0
      if (locked && !hasDeepLink && rs.length > 0 && activeLogged === 0 && s.showCoach !== false) {
        setPendingUnlockCheckin(true)
        return
      }
      openDailyCheckinIfDue(s, rs.length > 0, activeLogged, hasDeepLink || locked, false, true, coldPwa)
    })
    const onHash = () => {
      hashNavigated.current = true
      setLegal(legalFromHash())
      const next = panelFromHash()
      if (next) {
        setDailyCheckin((d) => (d ? { ...d, open: false } : null))
        mountPanel(next)
        setPanel(next)
      }
    }
    addEventListener('hashchange', onHash)
    return () => {
      cancelled = true
      removeEventListener('hashchange', onHash)
    }
  }, [coldPwa])

  const hasOverlay = Boolean(
    appLocked || liveOpen || panel || legal !== null || settingsOpen || gateOpen || afterFinish || dailyCheckin?.open,
  )

  // Greet again when an open PWA is resumed in a new local time-of-day window (e.g. morning -> evening or next day).
  useEffect(() => {
    if (!loaded) return
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      openDailyCheckinIfDue(
        settings,
        (routines?.length ?? 0) > 0,
        activeLoggedCount,
        hasOverlay || tab !== 'workout',
        firstOpen,
      )
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [loaded, settings, routines, firstOpen, activeLoggedCount, hasOverlay, tab])

  const closeDailyCheckin = () => {
    if (dailyCheckin) writeLastCoachGreetingSlot(localGreetingSlot(dailyCheckin.date))
    setDailyCheckin((d) => (d ? { ...d, open: false } : null))
  }

  const startFromDailyCheckin = () => {
    closeDailyCheckin()
    requireLegal(openLive)
  }

  const onAppLockChange = (nextLocked: boolean) => {
    setAppLocked(nextLocked)
    if (!nextLocked && pendingUnlockCheckin) {
      setPendingUnlockCheckin(false)
      openDailyCheckinIfDue(
        settings,
        (routines?.length ?? 0) > 0,
        activeLoggedCount,
        Boolean(liveOpen || panel || legal !== null || settingsOpen || gateOpen || afterFinish),
        firstOpen,
        true,
        coldPwa,
      )
    }
  }
  useEffect(() => {
    if (!loaded) return
    applyTheme(settings.theme)
    return followSystemTheme(settings.theme)
  }, [loaded, settings.theme])

  // Keep document title synced to active tab for screen readers and desktop/tablet tab switchers (WCAG 2.4.2).
  useEffect(() => {
    document.title = `${TAB_LABELS[tab]} · C' Lifts`
  }, [tab])

  // Fetch Settings and Legal chunks right after first paint, then mount closed so taps open without delay.
  useEffect(() => {
    if (!loaded) return
    void loadSettings().then(() => setSettingsMounted(true))
    void loadLegal().then(() => setLegalMounted(true))
  }, [loaded])

  // Auto-update on cold launch and on resume (lazy, rules in lib/launchUpdate.ts); never during a live workout.
  const liveRef = useRef(false)
  useEffect(() => {
    liveRef.current = liveOpen || activeLoggedCount > 0
  })
  useEffect(() => {
    if (!loaded) return
    let stop: (() => void) | undefined
    let gone = false
    void import('./components/UpdateBanner').then((m) => {
      if (!gone) stop = m.startLaunchUpdate(() => liveRef.current)
    }, () => {})
    return () => {
      gone = true
      stop?.()
    }
  }, [loaded])

  // Anonymous daily/weekly/monthly aggregate user count (lives inside lazy UpdateBanner chunk: 0 kB entry JS).
  useEffect(() => {
    if (!loaded || settings.anonymousCountEnabled === false) return
    let gone = false
    const report = () => {
      void import('./components/UpdateBanner').then((m) => {
        if (!gone) void m.maybeReportUsage()
      }, () => {})
    }
    report()
    const onVisible = () => {
      if (document.visibilityState === 'visible') report()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', report)
    return () => {
      gone = true
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', report)
    }
  }, [loaded, settings.anonymousCountEnabled])

  // Idle maintenance: prune/LRU-cap demo cache, warm chosen coach kit art, check storage pressure once a day, and request persistence in standalone mode.
  const coachChoice = settings.coachChoice ?? 'both'
  useEffect(() => {
    if (!loaded) return
    const run = () => {
      void import('./lib/demoCache').then(async (m) => {
        await m.pruneStaleDemoCache()
        await m.warmCoachArt(coachChoice)
      })
      void import('./lib/storageHealth').then((m) => m.runDailyStorageCheck())
      if (typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches) {
        void requestPersistence()
      }
    }
    const w = window as typeof window & { requestIdleCallback?: (cb: () => void) => number; cancelIdleCallback?: (id: number) => void }
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(run)
      return () => w.cancelIdleCallback?.(id)
    }
    const id = setTimeout(run, 1500)
    return () => clearTimeout(id)
  }, [loaded, coachChoice])

  const change = (patch: Partial<Settings>) => {
    setSettings((s) => ({ ...s, ...patch }))
    void updateSettings(patch)
  }

  const requireLegal: RequireLegal = (action) => {
    if (settings.legalAcceptedAt && settings.legalVersion === LEGAL_VERSION) return action()
    pending.current = action
    setLegalMounted(true)
    setGateOpen(true)
  }

  const acceptLegal = () => {
    const action = pending.current
    pending.current = null
    setGateOpen(false)
    change({ legalAcceptedAt: new Date().toISOString(), legalVersion: LEGAL_VERSION })
    void requestPersistence()
    // Still inside the click, so a file picker opened by the action is allowed.
    action?.()
  }

  const closePanel = () => {
    endFirstOpen()
    if (panelFromHash()) history.replaceState(null, '', location.pathname + location.search)
    setPanel(null)
    // Sync display preferences (bodyFigure, firstName) saved inside Onboarding or other panels.
    void getSettings().then(setSettings).catch(() => {})
  }

  const closeLegal = () => {
    if (hashNavigated.current) return history.back()
    history.replaceState(null, '', location.pathname + location.search)
    setLegal(null)
  }

  // Hold the canvas blank until stored settings and the lock state load, so Today never flashes ahead of the
  // first-open intro and a cleared lock value never flashes unlocked data.
  if (!loaded) return BLANK

  if (appLocked) {
    return (
      <Suspense fallback={BLANK}>
        <PullToRefresh locked scrollRef={mainRef} shellRef={shellRef} disabled onAppLockChange={onAppLockChange} />
      </Suspense>
    )
  }

  return (
    <div className="app-shell relative mx-auto h-[var(--app-h)] overflow-hidden">
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <Suspense fallback={null}>
        <PullToRefresh scrollRef={mainRef} shellRef={shellRef} disabled={hasOverlay} tab={tab} onAppLockChange={onAppLockChange} />
      </Suspense>
      <div ref={shellRef} className="ptr-shell flex h-full flex-col">
        <main id="main-content" tabIndex={-1} ref={mainRef} className="flex-1 overflow-y-auto overscroll-contain pt-[env(safe-area-inset-top)]">
        {tab === 'workout' ? (
          <Today
            settings={settings}
            requireLegal={requireLegal}
            now={now}
            todayIndex={todayIdx}
            routines={routines}
            onChangeSettings={change}
            onOpenSettings={() => {
              setSettingsMounted(true)
              setSettingsOpen(true)
            }}
            onDismissInstall={() => change({ installGuideDismissedAt: new Date().toISOString() })}
            onBackupSaved={(iso) => change({ lastBackupAt: iso })}
            onOpenGym={() => openPanel('gym')}
            onOpenPlan={() => openPanel('plan')}
            onOpenBuild={() => openPanel('build')}
            onStartAdhocWorkout={startAdhocWorkout}
            onStartWorkout={startWorkout}
            onResumeWorkout={openLive}
            restCautionTick={restCautionTick}
            onStartPlannedAnyway={() => requireLegal(openLive)}
          />
        ) : tab === 'body' ? (
          <Suspense fallback={null}>
            <Body requireLegal={requireLegal} />
          </Suspense>
        ) : (
          <Suspense fallback={null}>{tab === 'progress' ? <Progress /> : <Log requireLegal={requireLegal} />}</Suspense>
        )}
        </main>

        {tab === 'workout' && (
          <div className="v32-start-dock dock-centered relative px-6 pt-2 pb-1.5">
            <Button onClick={startWorkout}>
              {activeLoggedCount > 0 ? 'Resume workout' : 'Start workout'}
            </Button>
          </div>
        )}
        <TabBar tab={tab} onChange={setTab} />
      </div>

      {settingsMounted && (
        <Suspense fallback={null}>
          <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} settings={settings} onChange={change} requireLegal={requireLegal} />
        </Suspense>
      )}
      {(legalMounted || gateOpen) && (
        <Suspense fallback={null}>
          <LegalGate
            open={gateOpen}
            onClose={() => {
              pending.current = null
              setGateOpen(false)
            }}
            onAccept={acceptLegal}
          />
        </Suspense>
      )}
      {liveMounted && (
        <Suspense fallback={null}>
          <LiveSession
            open={liveOpen}
            onClose={closeLive}
            routine={adhocRoutine ?? currentRoutine}
            unit={settings.unitSystem}
            requireLegal={requireLegal}
            coachStyle={resolveCoachStyle(settings)}
            onChangeCoachStyle={(coachStyle) => change({ coachStyle })}
          />
        </Suspense>
      )}
      {afterFinish && (
        <Suspense fallback={null}>
          <PostWorkout key={afterFinish.completedWorkoutsCount} settings={afterFinish} onChange={change} onDone={() => setAfterFinish(null)} />
        </Suspense>
      )}
      <Suspense fallback={null}>
        {mountedPanels.gym && <GymSheet open={panel === 'gym'} onClose={closePanel} requireLegal={requireLegal} />}
        {mountedPanels.plan && (
          <Planner
            open={panel === 'plan'}
            onClose={closePanel}
            requireLegal={requireLegal}
            onOpenBuild={() => openPanel('build')}
            trainingBlock={settings.trainingBlock ?? null}
            onChangeTrainingBlock={(trainingBlock) => change({ trainingBlock })}
          />
        )}
        {mountedPanels.lifts && <LiftLibrary open={panel === 'lifts'} onClose={closePanel} requireLegal={requireLegal} />}
        {mountedPanels.routine && (
          <RoutineEditor routineId={panel === 'routine' ? 'new' : null} onClose={() => openPanel('plan')} requireLegal={requireLegal} />
        )}
      </Suspense>
      {mountedPanels.build && (
        <Suspense fallback={firstOpen && panel === 'build' ? <div className="fixed inset-0 z-50 bg-canvas" aria-hidden="true" /> : null}>
          <Onboarding open={panel === 'build'} intro={firstOpen} onClose={closePanel} requireLegal={requireLegal} onBuildOwn={() => openPanel('routine')} onSaved={closePanel} />
        </Suspense>
      )}
      {dailyCheckin && (
        <Suspense fallback={dailyCheckin.open ? <div className="fixed inset-0 z-50 bg-canvas" aria-hidden="true" /> : null}>
          <DailyCoachCheckin
            open={dailyCheckin.open}
            date={dailyCheckin.date}
            launchIntro={dailyCheckin.launchIntro}
            coachChoice={coachChoice}
            coachStyle={resolveCoachStyle(settings)}
            firstName={(settings.firstName ?? '').trim()}
            routines={routines}
            trainingBlock={settings.trainingBlock ?? null}
            onClose={closeDailyCheckin}
            onStartWorkout={startFromDailyCheckin}
          />
        </Suspense>
      )}
      {legal !== null && (
        <Suspense fallback={null}>
          <LegalPage slug={legal} onClose={closeLegal} />
        </Suspense>
      )}
    </div>
  )
}
