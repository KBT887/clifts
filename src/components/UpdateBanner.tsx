import { useEffect, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { getActiveSession } from '../db/sessionReads'
import { createLaunchUpdater } from '../lib/launchUpdate'
import { isNativeApp } from '../lib/native/bridge'
import { createSwUpdateMonitor, shouldShowUpdateBanner, type SwUpdateController } from '../lib/swUpdate'
import { LaunchUpdateScreen } from './LaunchUpdateScreen'
import { AppLockGate, AppLockPrivacyGuard } from './AppLockGate'
import { PullToRefresh as BasePullToRefresh } from './PullToRefresh'
export { AppLockGate, AppLockPrivacyGuard, AppLockSettingsCard, BodyLockGate, InlineLockPrompt, PhotoLockGuard } from './AppLockGate'
export { maybeReportUsage, USAGE_COUNTER_KEY } from '../lib/usageCounter'

export function PullToRefresh(
  props: Parameters<typeof BasePullToRefresh>[0] & {
    tab?: string
    locked?: boolean
    onAppLockChange?: (locked: boolean) => void
  },
) {
  const { tab, locked, onAppLockChange, ...rest } = props
  if (locked && onAppLockChange) {
    return <AppLockGate mode="app" onUnlocked={() => onAppLockChange(false)} />
  }
  return (
    <>
      <BasePullToRefresh {...rest} />
      {onAppLockChange && <AppLockPrivacyGuard tab={tab ?? 'workout'} onAppLockChange={onAppLockChange} />}
    </>
  )
}

let launchScreen: { root: Root; el: HTMLElement } | null = null

/** Shows or removes the launch update screen in its own root, so it covers every first screen App can render. */
function setLaunchUpdateScreen(show: boolean) {
  if (show && !launchScreen) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const root = createRoot(el)
    root.render(<LaunchUpdateScreen />)
    launchScreen = { root, el }
  } else if (!show && launchScreen) {
    launchScreen.root.unmount()
    launchScreen.el.remove()
    launchScreen = null
  }
}

/**
 * Cold launch / resume auto-update (lives in this already-loaded lazy chunk: no new precache entry, 0 kB entry JS).
 * `liveBlocked` reports an open LiveSession; an active session with logged sets is read from IndexedDB here, so a
 * workout that has not reached App's state yet still blocks the update. Returns a stop function.
 */
export function startLaunchUpdate(liveBlocked: () => boolean): () => void {
  if (isNativeApp()) return () => {}
  const updater = createLaunchUpdater({
    isBlocked: async () =>
      liveBlocked() || Boolean((await getActiveSession())?.draftSets.some((s) => s.completed)),
    onApplying: setLaunchUpdateScreen,
  })
  return updater.dispose
}

export interface UpdateBannerProps {
  /** True when a workout has logged sets in progress so updates never interrupt a live session. */
  suppressed?: boolean
}

/**
 * Quiet Studio Glass banner shown on Today only when a new Service Worker release is installed and waiting.
 * Tapping Refresh activates the waiting release immediately while keeping all local Dexie workout data intact.
 */
export function UpdateBanner({ suppressed = false }: UpdateBannerProps) {
  const [updateReady, setUpdateReady] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [applying, setApplying] = useState(false)
  const controllerRef = useRef<SwUpdateController | null>(null)

  useEffect(() => {
    if (isNativeApp()) return
    const controller = createSwUpdateMonitor({
      onUpdateReady: (ready) => setUpdateReady(ready),
    })
    controllerRef.current = controller
    return () => {
      controller.dispose()
      controllerRef.current = null
    }
  }, [])

  if (isNativeApp() || !shouldShowUpdateBanner({ updateReady, suppressed, dismissed })) return null

  const handleRefresh = () => {
    if (applying) return
    setApplying(true)
    controllerRef.current?.applyUpdate()
  }

  return (
    <aside
      role="status"
      aria-live="polite"
      data-testid="update-banner"
      className="satin-card coach-voice-in mt-4 flex items-center justify-between gap-2.5 rounded-2xl border border-line bg-surface px-3.5 py-2.5"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="size-2 shrink-0 rounded-full bg-[var(--emerald-dot)]" aria-hidden="true" />
        <div className="min-w-0">
          <p className="truncate t-small font-semibold leading-[18px] text-ink">Update ready</p>
          <p className="truncate text-[11.5px] leading-[15px] text-muted">Your workouts stay saved.</p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={handleRefresh}
          disabled={applying}
          data-testid="update-banner-refresh"
          className="press glass-pill inline-flex min-h-9 items-center justify-center rounded-full px-3.5 text-[13px] font-semibold whitespace-nowrap text-ink disabled:opacity-60"
        >
          {applying ? 'Refreshing...' : 'Refresh'}
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss update notice"
          className="press hover-dim -mr-1.5 grid size-9 shrink-0 place-items-center rounded-full text-muted"
        >
          <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M5.5 5.5L14.5 14.5M14.5 5.5L5.5 14.5" />
          </svg>
        </button>
      </div>
    </aside>
  )
}
