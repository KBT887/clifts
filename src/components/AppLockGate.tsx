import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  applyAppVisible,
  awaitLastLockWrite,
  checkLockStorageHealth,
  clearAppLockConfig,
  enrollBiometricLock,
  getAppLockAdapter,
  getPinCooldownMs,
  hydrateAppLockConfig,
  hydrateLockAttempts,
  isBiometricAvailable,
  isScopeLocked,
  isValidPin,
  LOCK_CHANGE_EVENT,
  lockNow,
  markScopeUnlocked,
  readAppLockConfig,
  recordAppHidden,
  setPinLock,
  verifyBiometricLock,
  verifyPin,
  writeAppLockConfig,
  type AppLockConfig,
  type LockGraceMs,
  type LockScope,
  type LockStorageHealth,
} from '../lib/appLock'
import { Button } from './Button'
import { Segmented } from './Segmented'

const SCOPE_OPTIONS: readonly [Exclude<LockScope, 'off'>, string][] = [
  ['body', 'Body & Photos'],
  ['app', 'Whole app'],
]

const GRACE_OPTIONS: readonly [string, string][] = [
  ['0', 'Now'],
  ['60000', '1 min'],
  ['300000', '5 min'],
]

const STORAGE_BLOCKED_MSG = 'Storage is blocked on this browser, so your lock cannot be saved.'
const STORAGE_BLOCKED_HELP = 'Allow site data or leave private browsing, then set up your lock again.'
const STORAGE_PARTIAL_MSG = 'Part of this browser storage is blocked, so your lock has no backup copy on this device. Allow site data to keep it safe.'
const NOT_SAVED_STATUS = 'Your lock was not saved and will turn off when you close the app.'
const RESTORED_NOTICE = 'Your privacy lock was restored from local backup after browser storage was cleared.'
const BLOCKED_HEALTH: LockStorageHealth = { localStorage: false, indexedDb: false, storageAvailable: false, canPersist: false }

const INPUT_CLS = 'mt-2 h-12 w-full rounded-xl border-[1.5px] border-line-strong bg-canvas px-3 text-center t-num-m text-ink disabled:opacity-50'

function LockIcon() {
  return (
    <span className="glass-pill mx-auto flex items-center justify-center rounded-full text-ink" style={{ width: 56, height: 56 }} aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="5" y="11" width="14" height="10" rx="3" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </svg>
    </span>
  )
}

function LockVerifyPanel({
  config,
  title,
  subtitle,
  allowRecovery = false,
  autoFocusPin = false,
  onVerified,
  onCancel,
}: {
  config: AppLockConfig
  title: string
  subtitle: string
  allowRecovery?: boolean
  autoFocusPin?: boolean
  onVerified: () => void
  onCancel?: () => void
}) {
  const id = useId()
  const pinInputRef = useRef<HTMLInputElement>(null)
  const bioLabel = getAppLockAdapter().label
  const hasBio = Boolean(config.credentialId)
  const hasPin = Boolean(config.pinHash && config.pinSalt)
  const [showPin, setShowPin] = useState(!hasBio && hasPin)
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [recovering, setRecovering] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const [, setTick] = useState(0)

  const cooldownSecs = Math.ceil(getPinCooldownMs() / 1000)
  const coolingDown = cooldownSecs > 0
  const [wasCoolingDown, setWasCoolingDown] = useState(coolingDown)
  if (coolingDown !== wasCoolingDown) {
    setWasCoolingDown(coolingDown)
    if (!coolingDown) setError(null)
  }

  // Pull the persisted attempt counter (localStorage + Dexie) so a reload never hides an active cooldown.
  useEffect(() => {
    let alive = true
    void hydrateLockAttempts()
      .then(() => {
        if (alive) setTick((n) => n + 1)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (!coolingDown) return
    const timer = setInterval(() => setTick((n) => n + 1), 500)
    return () => clearInterval(timer)
  }, [coolingDown])

  useEffect(() => {
    if (!autoFocusPin || !hasPin || !showPin || recovering || coolingDown || busy) return
    pinInputRef.current?.focus()
  }, [autoFocusPin, hasPin, showPin, recovering, coolingDown, busy])

  const runBio = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await verifyBiometricLock(config)
      if (res.ok) {
        onVerified()
        return
      }
      setError(res.message)
    } finally {
      setBusy(false)
    }
  }

  const submitPin = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || getPinCooldownMs() > 0) return
    setBusy(true)
    setError(null)
    try {
      const res = await verifyPin(pin.trim(), config)
      if (res.ok) {
        setPin('')
        onVerified()
        return
      }
      setPin('')
      if ((res.cooldownMs ?? 0) > 0 || getPinCooldownMs() > 0) {
        setError(null)
        setTick((n) => n + 1)
      } else {
        setError(res.message ?? 'Wrong passcode.')
      }
    } finally {
      setBusy(false)
    }
  }

  const wipeLocked = async () => {
    setBusy(true)
    try {
      const { wipeAllData } = await import('../db/backup')
      await wipeAllData()
      location.reload()
    } catch {
      setError('Could not erase device data. Clear browser storage for this site to reset.')
      setBusy(false)
    }
  }

  const cooldownMessage = coolingDown ? `Too many tries. Wait ${cooldownSecs}s and try again.` : null
  const deleteConfirmed = confirmText.trim().toUpperCase() === 'DELETE'

  return (
    <div className="satin-card w-full rounded-2xl border border-line bg-surface p-5 text-center" data-testid="app-lock-panel">
      <LockIcon />
      <h2 className="mt-4 t-title">{title}</h2>
      <p className="mt-1 t-small text-muted">{subtitle}</p>

      {!recovering ? (
        <div className="mt-5 flex flex-col gap-2">
          {hasBio && (
            <Button disabled={busy} onClick={() => void runBio()} data-testid="lock-unlock-bio">
              {busy ? 'Checking...' : `Unlock with ${bioLabel}`}
            </Button>
          )}

          {hasPin && showPin && (
            <form onSubmit={(e) => void submitPin(e)} className="mt-1 flex flex-col gap-2 text-left">
              <label htmlFor={`${id}-pin`} className="block text-center t-small font-semibold text-muted">
                Passcode (4–6 digits)
              </label>
              <input
                ref={pinInputRef}
                id={`${id}-pin`}
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="off"
                maxLength={6}
                disabled={busy || coolingDown}
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value.replace(/\D/g, '').slice(0, 6))
                  setError(null)
                }}
                placeholder="••••"
                data-testid="lock-pin-input"
                className={INPUT_CLS}
              />
              <Button type="submit" variant={hasBio ? 'secondary' : 'primary'} disabled={busy || coolingDown || pin.length < 4} data-testid="lock-pin-submit">
                Unlock with passcode
              </Button>
            </form>
          )}

          {hasBio && hasPin && !showPin && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setShowPin(true)
                requestAnimationFrame(() => pinInputRef.current?.focus())
              }}
              data-testid="lock-use-pin"
            >
              Use passcode
            </Button>
          )}

          {cooldownMessage ? (
            <>
              {/* The seconds tick every 500 ms: show them, but announce the lockout once instead of every tick. */}
              <p aria-hidden="true" className="mt-2 t-small text-ink" data-testid="lock-error">
                {cooldownMessage}
              </p>
              <p role="status" className="sr-only">
                Too many tries. Passcode entry is paused for a few seconds.
              </p>
            </>
          ) : (
            error && (
              <p role="alert" aria-live="polite" className="mt-2 t-small text-ink" data-testid="lock-error">
                {error}
              </p>
            )
          )}

          {onCancel && (
            <Button variant="quiet" disabled={busy} onClick={onCancel}>
              Cancel
            </Button>
          )}

          {allowRecovery && (
            <button
              type="button"
              onClick={() => setRecovering(true)}
              className="press hover-dim mt-2 min-h-12 t-small text-muted underline"
              data-testid="lock-recovery-open"
            >
              Locked out? Erase device data
            </button>
          )}
        </div>
      ) : (
        <div className="mt-4 rounded-xl border border-line-strong bg-canvas p-3 text-left">
          <label htmlFor={`${id}-wipe`} className="t-small font-semibold text-ink">
            Type DELETE to erase every workout, photo, and lock on this device. This cannot be undone.
          </label>
          <input
            id={`${id}-wipe`}
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            data-testid="lock-recovery-input"
            className="mt-2 h-12 w-full rounded-xl border-[1.5px] border-line-strong bg-surface px-3 t-body text-ink"
          />
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button disabled={busy || !deleteConfirmed} onClick={() => void wipeLocked()} data-testid="lock-recovery-confirm">
              Erase data
            </Button>
            <Button
              variant="quiet"
              disabled={busy}
              onClick={() => {
                setRecovering(false)
                setConfirmText('')
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Full-screen app launch lock OR in-tab Body & Photos lock gate. */
export function AppLockGate({
  mode,
  onUnlocked,
}: {
  mode: 'app' | 'body'
  onUnlocked: () => void
}) {
  const [config, setConfig] = useState<AppLockConfig>(() => readAppLockConfig())

  useEffect(() => {
    const sync = () => {
      const next = readAppLockConfig()
      setConfig(next)
      if (next.scope === 'off') onUnlocked()
    }
    if (config.scope === 'off') onUnlocked()
    window.addEventListener(LOCK_CHANGE_EVENT, sync)
    return () => window.removeEventListener(LOCK_CHANGE_EVENT, sync)
  }, [config.scope, onUnlocked])

  const handleVerified = () => {
    markScopeUnlocked(mode)
    onUnlocked()
  }

  if (mode === 'app') {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="C' Lifts is locked"
        data-testid="app-lock-screen"
        className="fixed inset-0 z-50 flex overflow-y-auto bg-canvas px-6 pt-[max(24px,env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))]"
      >
        <div className="m-auto w-full max-w-[520px]">
          <LockVerifyPanel
            config={config}
            title="C' Lifts is locked"
            subtitle="Unlock on this device to view your log and photos."
            allowRecovery
            autoFocusPin
            onVerified={handleVerified}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="px-6 pt-4 pb-8" data-testid="body-lock-screen">
      <header className="flex items-baseline justify-between gap-3">
        <h1 className="t-display">Body</h1>
        <span className="t-small text-muted">Locked</span>
      </header>
      <div className="mt-6">
        <LockVerifyPanel
          config={config}
          title="Body & Photos locked"
          subtitle="Unlock on this device to view measurements and progress photos."
          allowRecovery
          onVerified={handleVerified}
        />
      </div>
    </div>
  )
}

/** Headless privacy curtain + background grace-period re-lock controller. */
export function AppLockPrivacyGuard({
  tab,
  onAppLockChange,
}: {
  tab: string
  onAppLockChange: (locked: boolean) => void
}) {
  const [curtain, setCurtain] = useState(false)
  const onChangeRef = useRef(onAppLockChange)

  useEffect(() => {
    onChangeRef.current = onAppLockChange
  }, [onAppLockChange])

  // Restore a lock evicted from localStorage before anything else, so recovery can never leave the app open.
  useEffect(() => {
    let alive = true
    void hydrateAppLockConfig()
      .then((res) => {
        if (!alive) return
        if (res.config.scope === 'app' && isScopeLocked('app', res.config)) onChangeRef.current(true)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    const syncAppLock = () => onAppLockChange(isScopeLocked('app'))
    syncAppLock()

    const onVisibility = () => {
      const cfg = readAppLockConfig()
      if (cfg.scope === 'off') {
        setCurtain(false)
        return
      }
      if (document.visibilityState === 'hidden') {
        recordAppHidden()
        if (cfg.scope === 'app' || (cfg.scope === 'body' && tab === 'body')) {
          setCurtain(true)
        }
        return
      }
      applyAppVisible()
      setCurtain(false)
      onAppLockChange(isScopeLocked('app'))
    }

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener(LOCK_CHANGE_EVENT, syncAppLock)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener(LOCK_CHANGE_EVENT, syncAppLock)
    }
  }, [tab, onAppLockChange])

  if (!curtain) return null
  return (
    <div aria-hidden="true" data-testid="privacy-curtain" className="fixed inset-0 z-50 flex items-center justify-center bg-canvas">
      <LockIcon />
    </div>
  )
}

/** Inline verification gate used in Settings before weakening/disabling lock or exporting locked photos. */
export function InlineLockPrompt({
  title,
  subtitle,
  onVerified,
  onCancel,
}: {
  title: string
  subtitle: string
  onVerified: () => void
  onCancel: () => void
}) {
  return (
    <div className="mt-3">
      <LockVerifyPanel config={readAppLockConfig()} title={title} subtitle={subtitle} onVerified={onVerified} onCancel={onCancel} />
    </div>
  )
}

/** Body tab wrapper: gates Body content behind AppLockGate before any measurement/photo queries mount. */
export function BodyLockGate({
  children,
}: {
  children: (canLock: boolean, onLock: () => void) => ReactNode
}) {
  const [lockScope, setLockScope] = useState(() => readAppLockConfig().scope)
  const [locked, setLocked] = useState(() => isScopeLocked('body'))

  useEffect(() => {
    let alive = true
    const sync = () => {
      setLockScope(readAppLockConfig().scope)
      setLocked(isScopeLocked('body'))
    }
    window.addEventListener(LOCK_CHANGE_EVENT, sync)
    void hydrateAppLockConfig()
      .then((res) => {
        if (!alive) return
        setLockScope(res.config.scope)
        setLocked(isScopeLocked('body', res.config))
      })
      .catch(() => {})
    return () => {
      alive = false
      window.removeEventListener(LOCK_CHANGE_EVENT, sync)
    }
  }, [])

  if (locked) {
    return <AppLockGate mode="body" onUnlocked={() => setLocked(false)} />
  }
  return <>{children(lockScope !== 'off', () => lockNow('body'))}</>
}

/** Synchronous click-handler guard for Settings photo-inclusive exports while Body & Photos is locked. */
export function PhotoLockGuard({
  open,
  children,
}: {
  open: boolean
  children: (guardPhotos: (includePhotos: boolean, action: () => void) => void, prompt: ReactNode) => ReactNode
}) {
  const [pending, setPending] = useState<null | (() => void)>(null)
  const guardPhotos = (includePhotos: boolean, action: () => void) => {
    if (includePhotos && isScopeLocked('body')) {
      setPending(() => action)
      return
    }
    action()
  }
  const prompt =
    open && pending ? (
      <InlineLockPrompt
        title="Unlock to include progress photos"
        subtitle="Body & Photos is locked. Verify to export or sync your photos."
        onVerified={() => {
          const fn = pending
          setPending(null)
          fn()
        }}
        onCancel={() => setPending(null)}
      />
    ) : null
  return <>{children(guardPhotos, prompt)}</>
}

/** Settings -> Privacy lock card: enroll Face ID / Touch ID / Windows Hello or 4–6 digit passcode, scope, grace period, Lock now. */
export function AppLockSettingsCard({ onLocked }: { onLocked: () => void }) {
  const id = useId()
  const bioLabel = getAppLockAdapter().label
  const [config, setConfig] = useState<AppLockConfig>(() => readAppLockConfig())
  const [bioAvailable, setBioAvailable] = useState<boolean>(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [pinForm, setPinForm] = useState<boolean>(false)
  const [pin1, setPin1] = useState('')
  const [pin2, setPin2] = useState('')
  const [pendingAction, setPendingAction] = useState<null | { label: string; run: () => void }>(null)
  const [health, setHealth] = useState<LockStorageHealth | null>(null)
  const [restoredNotice, setRestoredNotice] = useState(false)

  useEffect(() => {
    let alive = true
    void isBiometricAvailable().then(setBioAvailable).catch(() => setBioAvailable(false))
    const sync = () => setConfig(readAppLockConfig())
    window.addEventListener(LOCK_CHANGE_EVENT, sync)
    void hydrateAppLockConfig()
      .then((res) => {
        if (!alive) return
        setConfig(res.config)
        if (res.recovered) setRestoredNotice(true)
      })
      .catch(() => {})
    void checkLockStorageHealth()
      .then((h) => {
        if (alive) setHealth(h)
      })
      .catch(() => {})
    return () => {
      alive = false
      window.removeEventListener(LOCK_CHANGE_EVENT, sync)
    }
  }, [])

  // Never report a lock as saved unless localStorage or IndexedDB actually accepted it.
  const confirmSaved = async (savedMessage: string | null): Promise<boolean> => {
    const res = await awaitLastLockWrite()
    if (!res.saved) {
      setHealth(BLOCKED_HEALTH)
      setStatus(NOT_SAVED_STATUS)
      return false
    }
    if (!res.localStorage || !res.indexedDb) {
      setHealth({ localStorage: res.localStorage, indexedDb: res.indexedDb, storageAvailable: false, canPersist: true })
    }
    if (savedMessage) setStatus(savedMessage)
    return true
  }

  const enabled = config.scope !== 'off'
  const hasBio = Boolean(config.credentialId)
  const hasPin = Boolean(config.pinHash && config.pinSalt)

  const handleEnrollBio = async () => {
    setBusy(true)
    setStatus(null)
    try {
      const res = await enrollBiometricLock(config.scope === 'off' ? 'body' : config.scope)
      if (res.ok) {
        setConfig(readAppLockConfig())
        await confirmSaved(`${bioLabel} lock enabled on this device.`)
      } else if (!res.cancelled) {
        setStatus(res.message)
      }
    } finally {
      setBusy(false)
    }
  }

  const handleSavePin = async (e: FormEvent) => {
    e.preventDefault()
    if (!isValidPin(pin1)) {
      setStatus('Enter 4 to 6 digits.')
      return
    }
    if (pin1 !== pin2) {
      setStatus('Passcodes do not match.')
      return
    }
    setBusy(true)
    setStatus(null)
    try {
      const saved = await setPinLock(pin1, config.scope === 'off' ? 'body' : config.scope)
      setConfig(saved)
      setPin1('')
      setPin2('')
      setPinForm(false)
      await confirmSaved('Passcode saved on this device.')
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Could not save passcode.')
    } finally {
      setBusy(false)
    }
  }

  const requireVerifyThen = (label: string, run: () => void) => {
    setStatus(null)
    setPendingAction({ label, run })
  }

  const handleScopeChange = (next: Exclude<LockScope, 'off'>) => {
    if (next === config.scope) return
    if (config.scope === 'app' && next === 'body') {
      requireVerifyThen('Confirm to unlock whole-app lock', () => {
        setConfig(writeAppLockConfig({ scope: 'body' }))
        void confirmSaved('Lock switched to Body & Photos.')
      })
      return
    }
    setConfig(writeAppLockConfig({ scope: next, graceMs: next === 'app' && config.graceMs === 0 ? 60_000 : config.graceMs }))
    void confirmSaved(next === 'app' ? 'Whole app will lock on launch and resume.' : 'Body & Photos locked.')
  }

  const handleGraceChange = (raw: string) => {
    const graceMs = Number(raw) as LockGraceMs
    setConfig(writeAppLockConfig({ graceMs }))
    void confirmSaved(null)
  }

  const handleLockNow = () => {
    lockNow()
    onLocked()
  }

  const badge = !enabled
    ? 'Off'
    : hasBio && hasPin
      ? `${bioLabel} + PIN`
      : hasBio
        ? bioLabel
        : 'Passcode'

  return (
    <div className="satin-card mt-3 rounded-2xl border border-line bg-surface p-3.5" data-testid="app-lock-card">
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="t-strong">App &amp; Body lock</h4>
        <span className="t-small text-muted" data-testid="app-lock-badge">{badge}</span>
      </div>

      {health && !health.storageAvailable && (
        <div
          role="alert"
          data-testid="lock-storage-warning"
          className="mt-3 rounded-xl border border-[rgb(245_158_11_/_0.4)] bg-[rgb(245_158_11_/_0.12)] px-3.5 py-2.5"
        >
          <p className="t-small font-semibold text-ink">{health.canPersist ? 'Lock backup unavailable' : 'Lock cannot be saved'}</p>
          <p className="mt-0.5 t-small text-ink">{health.canPersist ? STORAGE_PARTIAL_MSG : `${STORAGE_BLOCKED_MSG} ${STORAGE_BLOCKED_HELP}`}</p>
        </div>
      )}

      {restoredNotice && (
        <p role="status" className="mt-2 t-small text-muted" data-testid="lock-restored-notice">
          {RESTORED_NOTICE}
        </p>
      )}

      {pendingAction ? (
        <InlineLockPrompt
          title={pendingAction.label}
          subtitle="Verify first before changing lock protection."
          onVerified={() => {
            const fn = pendingAction.run
            setPendingAction(null)
            fn()
          }}
          onCancel={() => setPendingAction(null)}
        />
      ) : !enabled ? (
        <>
          <p className="mt-1 t-small text-muted">
            Gate Body &amp; progress photos or the whole app with {bioLabel === 'Biometrics' ? 'biometrics' : bioLabel} or a 4–6 digit passcode. Stays strictly on this device.
          </p>
          <p className="mt-1 t-small text-muted">
            The lock hides the app when you hand over your phone. It does not encrypt the log already stored on this device.
          </p>
          {!pinForm ? (
            <div className="mt-3 flex flex-col gap-2">
              {bioAvailable && (
                <Button variant="secondary" disabled={busy} onClick={() => void handleEnrollBio()} data-testid="lock-setup-bio">
                  {busy ? 'Setting up...' : `Set up ${bioLabel}`}
                </Button>
              )}
              <Button
                variant={bioAvailable ? 'quiet' : 'secondary'}
                disabled={busy}
                onClick={() => {
                  setStatus(null)
                  setPinForm(true)
                }}
                data-testid="lock-setup-pin"
              >
                {bioAvailable ? 'Use a passcode instead' : 'Set up passcode lock'}
              </Button>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSavePin(e)} className="mt-3 flex flex-col gap-2">
              <label htmlFor={`${id}-p1`} className="t-small font-semibold text-muted">
                Choose a 4–6 digit passcode
              </label>
              <input
                id={`${id}-p1`}
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="new-password"
                maxLength={6}
                value={pin1}
                onChange={(e) => setPin1(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="••••"
                data-testid="lock-new-pin"
                className={INPUT_CLS}
              />
              <label htmlFor={`${id}-p2`} className="mt-1 t-small font-semibold text-muted">
                Confirm passcode
              </label>
              <input
                id={`${id}-p2`}
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="new-password"
                maxLength={6}
                value={pin2}
                onChange={(e) => setPin2(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="••••"
                data-testid="lock-confirm-pin"
                className={INPUT_CLS}
              />
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Button type="submit" variant="secondary" disabled={busy || pin1.length < 4 || pin2.length < 4} data-testid="lock-save-pin">
                  Save passcode
                </Button>
                <Button
                  variant="quiet"
                  disabled={busy}
                  onClick={() => {
                    setPinForm(false)
                    setPin1('')
                    setPin2('')
                    setStatus(null)
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}
        </>
      ) : (
        <>
          <Segmented
            label="Protect"
            value={config.scope as Exclude<LockScope, 'off'>}
            options={SCOPE_OPTIONS}
            onChange={handleScopeChange}
            className="mt-3"
          />
          <Segmented
            label="Re-lock after"
            value={String(config.graceMs)}
            options={GRACE_OPTIONS}
            onChange={handleGraceChange}
            className="mt-3"
          />

          {pinForm ? (
            <form onSubmit={(e) => void handleSavePin(e)} className="mt-3 flex flex-col gap-2">
              <label htmlFor={`${id}-p1`} className="t-small font-semibold text-muted">
                {hasPin ? 'New 4–6 digit passcode' : 'Add backup passcode (4–6 digits)'}
              </label>
              <input
                id={`${id}-p1`}
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="new-password"
                maxLength={6}
                value={pin1}
                onChange={(e) => setPin1(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="••••"
                data-testid="lock-new-pin"
                className={INPUT_CLS}
              />
              <label htmlFor={`${id}-p2`} className="mt-1 t-small font-semibold text-muted">
                Confirm passcode
              </label>
              <input
                id={`${id}-p2`}
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="new-password"
                maxLength={6}
                value={pin2}
                onChange={(e) => setPin2(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="••••"
                data-testid="lock-confirm-pin"
                className={INPUT_CLS}
              />
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Button type="submit" variant="secondary" disabled={busy || pin1.length < 4 || pin2.length < 4} data-testid="lock-save-pin">
                  Save
                </Button>
                <Button
                  variant="quiet"
                  disabled={busy}
                  onClick={() => {
                    setPinForm(false)
                    setPin1('')
                    setPin2('')
                    setStatus(null)
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <div className="mt-3 flex flex-col gap-2">
              {!hasBio && bioAvailable && (
                <Button variant="secondary" disabled={busy} onClick={() => void handleEnrollBio()} data-testid="lock-add-bio">
                  Add {bioLabel}
                </Button>
              )}
              {!hasPin ? (
                <Button variant="secondary" disabled={busy} onClick={() => setPinForm(true)} data-testid="lock-add-pin">
                  Add backup passcode
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => requireVerifyThen('Verify to change passcode', () => setPinForm(true))}
                  data-testid="lock-change-pin"
                >
                  Change passcode
                </Button>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" disabled={busy} onClick={handleLockNow} data-testid="lock-now-btn">
                  Lock now
                </Button>
                <Button
                  variant="quiet"
                  disabled={busy}
                  onClick={() =>
                    requireVerifyThen('Verify to turn off lock', () => {
                      setConfig(clearAppLockConfig())
                      setStatus('Lock turned off.')
                    })
                  }
                  data-testid="lock-turn-off"
                >
                  Turn off
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {status && (
        <p role="status" className="mt-2 t-small text-muted" data-testid="app-lock-status">
          {status}
        </p>
      )}
    </div>
  )
}
