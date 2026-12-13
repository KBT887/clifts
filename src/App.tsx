import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { discardActiveSession } from './db/activeSession'
import { listRoutines } from './db/routineReads'
import type { ActiveSession, Routine } from './db/schema'
import { getActiveSession } from './db/sessionReads'
import { DEFAULT_SETTINGS, getSettings, requestPersistence, updateSettings, type Settings } from './db/settings'
import { useLive } from './db/useLive'
import { Button } from './components/Button'
import type { RequireLegal } from './components/Legal'
import { TabBar, type Tab } from './components/TabBar'
import { LEGAL_VERSION, type LegalSlug } from './config/legalVersion'
import { resolveCoachStyle } from './lib/coachStyle'
import { applyTheme, followSystemTheme } from './lib/theme'
import { dayIndex } from './lib/week'
import { Today } from './screens/Today'
import { safeRead, todayRoutine } from './screens/today/helpers'

const loadLegal = () => import('./components/Legal')
const LegalGate = lazy(() => loadLegal().then((m) => ({ default: m.LegalGate })))
const LegalPage = lazy(() => loadLegal().then((m) => ({ default: m.LegalPage })))

const Progress = lazy(() => import('./screens/Progress').then((m) => ({ default: m.Progress })))
const Log = lazy(() => import('./screens/Log').then((m) => ({ default: m.Log })))
const FeedScreen = lazy(() =>
  import('./online/FeedScreen')
    .then((m) => ({ default: m.FeedScreen }))
    .catch(() => ({
      default: ({ requireLegal }: { requireLegal: RequireLegal }) => <Log requireLegal={requireLegal} />,
    })),
)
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

const handleFromPath = (): string => {
  const m = location.pathname.match(/^\/@([A-Za-z][A-Za-z0-9_]{2,19})$/)
  return m ? m[1] : ''
}
const legalFromHash = (): LegalSlug | null => {
  const m = location.hash.match(/^#\/(terms|privacy|medical)$/)
  return m ? (m[1] as LegalSlug) : null
}

// Deep links to the Milestone 2 screens: #/gym, #/plan, #/build, #/lifts, #/routine (a new routine).
type Panel = 'gym' | 'plan' | 'build' | 'lifts' | 'routine'
const panelFromHash = (): Panel | null => {
  const m = location.hash.match(/^#\/(gym|plan|build|lifts|routine)$/)
  return m ? (m[1] as Panel) : null
}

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
  const [panel, setPanel] = useState(panelFromHash)
  const [mountedPanels, setMountedPanels] = useState<Partial<Record<Panel, true>>>(() => {
    const initial = panelFromHash()
    return initial ? { [initial]: true } : {}
  })
  const [firstOpen, setFirstOpen] = useState(false)
  const [profileHandle, setProfileHandle] = useState(handleFromPath)
  const pending = useRef<(() => void) | null>(null)
  const hashNavigated = useRef(false)
  const routines = useLive(() => safeRead(() => listRoutines(), [] as Routine[]), [])
  const activeSession = useLive(() => safeRead<ActiveSession | undefined>(() => getActiveSession(), undefined), [])
  const activeLoggedCount = activeSession ? activeSession.draftSets.filter((s) => s.completed).length : 0
  const currentRoutine = routines && routines.length > 0 ? (todayRoutine(routines, dayIndex()) ?? routines[0]) : null

  const autoResume = liveMode === 'auto' && activeLoggedCount > 0
  const liveOpen = liveMode === 'open' || autoResume
  const liveMounted = liveMountedUser || autoResume

  const openLive = () => {
    setLiveMountedUser(true)
    setLiveMode('open')
  }

  const closeLive = () => {
    setLiveMode('closed')
    setAdhocRoutine(null)
    const before = settings.completedWorkoutsCount
    void getSettings().then((fresh) => {
      setSettings(fresh)
      // Only a finish raises the count (closing or discarding does not), so this is the one post-workout moment.
      if (fresh.completedWorkoutsCount > before) {
        setAfterFinish(fresh)
        if (fresh.cloudSyncEnabled) void import('./online/sync').then((m) => m.triggerSyncNow()).catch(() => {})
      }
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
    void updateSettings({ firstBuilderDoneAt: new Date().toISOString() }).then(setSettings)
  }

  const openPanel = (next: Panel) => {
    if (next !== 'build') endFirstOpen()
    setMountedPanels((prev) => (prev[next] ? prev : { ...prev, [next]: true }))
    setPanel(next)
  }

  useEffect(() => {
    void Promise.all([safeRead(() => getSettings(), DEFAULT_SETTINGS), safeRead(() => listRoutines(), [] as Routine[])]).then(([s, rs]) => {
      setSettings(s)
      setLoaded(true)
      // First open only: no plan, builder never left, not a returning user. Opens on the welcome intro.
      const fresh =
        rs.length === 0 && !s.firstBuilderDoneAt && !s.onboardingProfile && !s.legalAcceptedAt && s.completedWorkoutsCount === 0
      const pathHandle = handleFromPath()
      if (pathHandle) {
        if (s.cloudSyncEnabled) {
          setTab('log')
        } else {
          setSettingsMounted(true)
          setSettingsOpen(true)
        }
      } else if (fresh && !panelFromHash() && !legalFromHash()) {
        setFirstOpen(true)
        setMountedPanels((prev) => ({ ...prev, build: true }))
        setPanel('build')
      }
    })
    const onHash = () => {
      hashNavigated.current = true
      setLegal(legalFromHash())
      const next = panelFromHash()
      if (next) {
        setMountedPanels((prev) => (prev[next] ? prev : { ...prev, [next]: true }))
        setPanel(next)
      }
    }
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

  // Wait for stored settings so the default never overwrites what theme-boot.js already painted.
  useEffect(() => {
    if (!loaded) return
    applyTheme(settings.theme)
    return followSystemTheme(settings.theme)
  }, [loaded, settings.theme])

  // Fetch Settings and Legal chunks right after first paint, then mount closed so taps open without delay.
  useEffect(() => {
    if (!loaded) return
    void loadSettings().then(() => setSettingsMounted(true))
    void loadLegal().then(() => setLegalMounted(true))
  }, [loaded])

  // Idle maintenance: prune/LRU-cap demo cache, warm chosen coach kit art, check storage pressure once a day, request persistence, and sync if opted in.
  const coachChoice = settings.coachChoice ?? 'both'
  const cloudSyncEnabled = settings.cloudSyncEnabled === true
  useEffect(() => {
    if (!loaded) return
    const run = () => {
      void import('./lib/demoCache').then(async (m) => {
        await m.pruneStaleDemoCache()
        await m.warmCoachArt(coachChoice)
      })
      void import('./lib/storageHealth').then((m) => m.runDailyStorageCheck())
      if (cloudSyncEnabled) void import('./online/sync').then((m) => m.startBackgroundSync()).catch(() => {})
      if (typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches) {
        void requestPersistence()
      }
    }
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void) => number
      cancelIdleCallback?: (id: number) => void
    }
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(run)
      return () => w.cancelIdleCallback?.(id)
    }
    const id = window.setTimeout(run, 1500)
    return () => window.clearTimeout(id)
  }, [loaded, coachChoice, cloudSyncEnabled])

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

  // Hold the canvas blank until stored settings load so Today never flashes ahead of the first-open intro.
  if (!loaded) return <div className="h-dvh bg-canvas" aria-busy="true" />

  return (
    <div className="mx-auto flex h-dvh max-w-[520px] flex-col">
      <main className="flex-1 overflow-y-auto overscroll-contain pt-[env(safe-area-inset-top)]">
        {tab === 'workout' ? (
          <Today
            settings={settings}
            requireLegal={requireLegal}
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
            onResumeWorkout={openLive}
          />
        ) : tab === 'body' ? (
          <Suspense fallback={null}>
            <Body requireLegal={requireLegal} />
          </Suspense>
        ) : (
          <Suspense fallback={null}>
            {tab === 'progress' ? (
              <Progress />
            ) : cloudSyncEnabled ? (
              <FeedScreen
                requireLegal={requireLegal}
                initialProfileHandle={profileHandle}
                onClearInitialProfileHandle={() => {
                  setProfileHandle('')
                  if (handleFromPath()) history.replaceState(null, '', '/' + location.hash)
                }}
              />
            ) : (
              <Log requireLegal={requireLegal} />
            )}
          </Suspense>
        )}
      </main>

      {tab === 'workout' && (
        <div className="px-6 pt-2 pb-1.5">
          <Button onClick={() => requireLegal(openLive)}>
            {activeLoggedCount > 0 ? 'Resume workout' : 'Start workout'}
          </Button>
        </div>
      )}
      <TabBar tab={tab} onChange={setTab} showFeedTab={cloudSyncEnabled} />

      {settingsMounted && (
        <Suspense fallback={null}>
          <SettingsSheet
            open={settingsOpen}
            onClose={() => {
              setSettingsOpen(false)
              if (profileHandle && !cloudSyncEnabled) {
                setProfileHandle('')
                if (handleFromPath()) history.replaceState(null, '', '/' + location.hash)
              }
            }}
            settings={settings}
            onChange={change}
            requireLegal={requireLegal}
            pendingProfileHandle={!cloudSyncEnabled ? profileHandle : ''}
            onOpenFeed={(handle) => {
              if (handle) setProfileHandle(handle)
              setTab('log')
            }}
          />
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
      {legal !== null && (
        <Suspense fallback={null}>
          <LegalPage slug={legal} onClose={closeLegal} />
        </Suspense>
      )}
    </div>
  )
}
