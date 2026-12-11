import { useEffect, useRef, useState } from 'react'
import { DEFAULT_SETTINGS, getSettings, listRoutines, requestPersistence, updateSettings, useLive, type Routine, type Settings } from './db'
import { Button } from './components/Button'
import { LegalGate, LegalPage, type RequireLegal } from './components/Legal'
import { SettingsSheet } from './components/SettingsSheet'
import { Sheet } from './components/Sheet'
import { TAB_LABELS, TabBar, type Tab } from './components/TabBar'
import { LEGAL_VERSION, type LegalSlug } from './config/legal'
import { SAMPLE_TODAY } from './data/sample'
import { applyTheme, followSystemTheme } from './lib/theme'
import { dayIndex } from './lib/week'
import { Body } from './screens/Body'
import { GymSheet } from './screens/GymSheet'
import { LiftLibrary } from './screens/LiftLibrary'
import { Onboarding } from './screens/Onboarding'
import { Planner } from './screens/Planner'
import { RoutineEditor } from './screens/RoutineEditor'
import { Today } from './screens/Today'
import { safeRead, todayRoutine } from './screens/today/helpers'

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
  const [gateOpen, setGateOpen] = useState(false)
  const [liveOpen, setLiveOpen] = useState(false)
  const [legal, setLegal] = useState(legalFromHash)
  const [panel, setPanel] = useState(panelFromHash)
  const pending = useRef<(() => void) | null>(null)
  const hashNavigated = useRef(false)
  const routines = useLive(() => safeRead(() => listRoutines(), [] as Routine[]), [])
  const liveTitle = routines && routines.length > 0 ? (todayRoutine(routines, dayIndex())?.name ?? 'Rest day') : SAMPLE_TODAY.title

  useEffect(() => {
    void getSettings().then((s) => {
      setSettings(s)
      setLoaded(true)
    })
    const onHash = () => {
      hashNavigated.current = true
      setLegal(legalFromHash())
      setPanel((p) => panelFromHash() ?? p)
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

  const change = (patch: Partial<Settings>) => {
    setSettings((s) => ({ ...s, ...patch }))
    void updateSettings(patch)
  }

  const requireLegal: RequireLegal = (action) => {
    if (settings.legalAcceptedAt && settings.legalVersion === LEGAL_VERSION) return action()
    pending.current = action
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
    if (panelFromHash()) history.replaceState(null, '', location.pathname + location.search)
    setPanel(null)
  }

  const closeLegal = () => {
    if (hashNavigated.current) return history.back()
    history.replaceState(null, '', location.pathname + location.search)
    setLegal(null)
  }

  return (
    <div className="mx-auto flex h-dvh max-w-[520px] flex-col">
      <main className="flex-1 overflow-y-auto overscroll-contain pt-[env(safe-area-inset-top)]">
        {tab === 'workout' ? (
          <Today
            settings={settings}
            onOpenSettings={() => setSettingsOpen(true)}
            onDismissInstall={() => change({ installGuideDismissedAt: new Date().toISOString() })}
            onOpenGym={() => setPanel('gym')}
            onOpenPlan={() => setPanel('plan')}
            onOpenBuild={() => setPanel('build')}
          />
        ) : tab === 'body' ? (
          <Body requireLegal={requireLegal} />
        ) : (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <h1 className="t-title">{TAB_LABELS[tab]}</h1>
            <p className="mt-1 t-body text-muted">Arrives in a later update.</p>
          </div>
        )}
      </main>

      {tab === 'workout' && (
        <div className="border-t border-line bg-canvas px-6 py-3">
          <Button onClick={() => requireLegal(() => setLiveOpen(true))}>Start workout</Button>
        </div>
      )}
      <TabBar tab={tab} onChange={setTab} />

      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} settings={settings} onChange={change} requireLegal={requireLegal} />
      <LegalGate
        open={gateOpen}
        onClose={() => {
          pending.current = null
          setGateOpen(false)
        }}
        onAccept={acceptLegal}
      />
      <Sheet open={liveOpen} onClose={() => setLiveOpen(false)} title={liveTitle}>
        <p className="mt-1 mb-2 t-body text-muted">Set logging arrives in a later update. Today stays a preview until then.</p>
      </Sheet>
      <GymSheet open={panel === 'gym'} onClose={closePanel} requireLegal={requireLegal} />
      <Planner open={panel === 'plan'} onClose={closePanel} requireLegal={requireLegal} onOpenBuild={() => setPanel('build')} />
      <Onboarding open={panel === 'build'} onClose={closePanel} requireLegal={requireLegal} onBuildOwn={() => setPanel('routine')} onSaved={closePanel} />
      <LiftLibrary open={panel === 'lifts'} onClose={closePanel} requireLegal={requireLegal} />
      <RoutineEditor routineId={panel === 'routine' ? 'new' : null} onClose={() => setPanel('plan')} requireLegal={requireLegal} />
      <LegalPage slug={legal} onClose={closeLegal} />
    </div>
  )
}
