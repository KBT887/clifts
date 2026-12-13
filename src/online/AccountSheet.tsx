// Studio Glass Account, @Username, Private/Public Privacy, Multi-Device Cloud Sync & Erasure Sheet.
// Strictly personal account controls ONLY (all friend search/people/rankings live in Tab 4 Feed).
// Strictly lazy-loaded inside assets/online-*.js (0 kB cold entry JS, 0 kB Workbox precache).

import { useCallback, useEffect, useState } from 'react'
import { Button } from '../components/Button'
import { Sheet } from '../components/Sheet'
import { Toggle } from '../components/Toggle'
import { listRoutines } from '../db/routineReads'
import { updateSettings, type Settings } from '../db/settings'
import { plannedPerWeek } from '../lib/analytics'
import {
  checkUsernameAvailable,
  deleteCloudAccount,
  enrollAccount,
  fetchAccountProfile,
  patchAccountProfile,
} from './api'
import {
  getAuthProviderMode,
  getAuthSession,
  signInWithProvider,
  signOutFromProvider,
} from './auth'
import { FoundingBadge } from './FoundingBadge'
import { ProfileSheet } from './ProfileSheet'
import {
  clearLocalCloudState,
  discardConflictItems,
  enableAndInitialSync,
  readSyncSummary,
  saveCachedProfile,
  syncNow,
} from './sync'
import { USERNAME_SYNTAX_RE } from './format'
import { LockIcon } from './uiHelpers'
import type { AccountProfile, AuthSession, SyncSummary, Visibility } from './types'

const timeFmt = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' })

function formatSyncTime(ms: number | null): string {
  if (!ms) return 'Not synced yet'
  if (Date.now() - ms < 60_000) return 'Synced just now'
  return `Synced at ${timeFmt.format(ms)}`
}

export function AccountSheet({
  open,
  onClose,
  settings,
  onChange,
  requireLegal,
  pendingProfileHandle = '',
  onOpenFeed,
}: {
  open: boolean
  onClose: () => void
  settings: Settings
  onChange: (patch: Partial<Settings>) => void
  requireLegal: (action: () => void) => void
  pendingProfileHandle?: string
  onOpenFeed?: (handle?: string) => void
}) {
  const providerMode = getAuthProviderMode()
  const [session, setSession] = useState<AuthSession | null>(null)
  const [profile, setProfile] = useState<AccountProfile | null>(null)
  const [summary, setSummary] = useState<SyncSummary | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  // Enrollment & editing state
  const [usernameInput, setUsernameInput] = useState('')
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'unavailable' | 'invalid'>('idle')
  const [displayName, setDisplayName] = useState(settings.firstName?.trim() || '')
  // Quebec Law 25 s. 9.1: Private is ALWAYS preselected by default.
  const [enrollVisibility, setEnrollVisibility] = useState<Visibility>('private')
  // Separate cloud sync opt-in & show-weights checkboxes: strictly UNCHECKED by default.
  const [optInChecked, setOptInChecked] = useState(false)
  const [showWeightsChecked, setShowWeightsChecked] = useState(false)

  // Signed-in controls
  const [renaming, setRenaming] = useState(false)
  const [renameInput, setRenameInput] = useState('')
  const [renameStatus, setRenameStatus] = useState<'idle' | 'checking' | 'available' | 'unavailable' | 'invalid'>('idle')
  const [confirmVisibility, setConfirmVisibility] = useState<Visibility | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const fetchAccountSnapshot = useCallback(async () => {
    const [authSess, syncSum] = await Promise.all([getAuthSession(), readSyncSummary()])
    if (!authSess) {
      return { authSess, syncSum, fetched: null as AccountProfile | null }
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { authSess, syncSum, fetched: syncSum.cachedProfile }
    }
    const fetched = await fetchAccountProfile()
    await saveCachedProfile(fetched)
    return { authSess, syncSum, fetched }
  }, [])

  const applySnapshot = useCallback((snap: Awaited<ReturnType<typeof fetchAccountSnapshot>>) => {
    setSession(snap.authSess)
    setSummary(snap.syncSum)
    setProfile(snap.fetched)
    if (snap.fetched) {
      setDisplayName(snap.fetched.displayName)
      setRenameInput(snap.fetched.username)
    } else if (snap.syncSum.cachedProfile) {
      setDisplayName(snap.syncSum.cachedProfile.displayName)
    }
    setError(null)
    setLoading(false)
  }, [])

  useEffect(() => {
    if (!open) return
    let active = true
    void fetchAccountSnapshot()
      .then((snap) => {
        if (active) applySnapshot(snap)
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Could not load account status.')
          setLoading(false)
        }
      })
    return () => {
      active = false
    }
  }, [open, fetchAccountSnapshot, applySnapshot])

  // Debounced live username availability check for enrollment (when already signed in to provider)
  const cleanEnrollHandle = usernameInput.replace(/^@/, '').trim()
  useEffect(() => {
    if (!open || profile || !session) return
    if (cleanEnrollHandle.length === 0) return
    if (!USERNAME_SYNTAX_RE.test(cleanEnrollHandle)) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setUsernameStatus('checking')
      void checkUsernameAvailable(cleanEnrollHandle, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return
          setUsernameStatus(res.available ? 'available' : 'unavailable')
        })
        .catch(() => {
          if (!controller.signal.aborted) setUsernameStatus('idle')
        })
    }, 280)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [open, profile, session, cleanEnrollHandle])

  // Debounced live username availability check for rename
  const cleanRenameHandle = renameInput.replace(/^@/, '').trim()
  useEffect(() => {
    if (!open || !profile || !renaming) return
    if (!cleanRenameHandle || cleanRenameHandle.toLowerCase() === profile.username.toLowerCase()) return
    if (!USERNAME_SYNTAX_RE.test(cleanRenameHandle)) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setRenameStatus('checking')
      void checkUsernameAvailable(cleanRenameHandle, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return
          setRenameStatus(res.available ? 'available' : 'unavailable')
        })
        .catch(() => {
          if (!controller.signal.aborted) setRenameStatus('idle')
        })
    }, 280)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [open, profile, renaming, cleanRenameHandle])

  const enrollHandleSyntaxValid = USERNAME_SYNTAX_RE.test(cleanEnrollHandle)
  const shownEnrollHint =
    cleanEnrollHandle.length === 0
      ? 'idle'
      : !enrollHandleSyntaxValid
        ? 'invalid'
        : session
          ? usernameStatus
          : 'idle'

  const completeEnrollment = async () => {
    const cleanName = displayName.trim().slice(0, 30)
    if (!enrollHandleSyntaxValid) {
      setError('Username must be 3 to 20 letters, numbers, or underscores starting with a letter.')
      return
    }
    if (!cleanName) {
      setError('Enter a display name (1 to 30 characters).')
      return
    }
    setBusy(true)
    setError(null)
    setStatus(null)
    try {
      const signed = await signInWithProvider(cleanName)
      setSession(signed)
      const routines = await listRoutines().catch(() => [])
      const plannedDaysPerWeek = Math.max(1, plannedPerWeek(routines))
      const tzOffsetMin = -new Date().getTimezoneOffset()
      const { profile: enrolled } = await enrollAccount({
        username: cleanEnrollHandle,
        displayName: cleanName,
        visibility: enrollVisibility,
        cloudSyncOptIn: optInChecked,
        profileSharingOptIn: optInChecked,
        showWeightsPublic: showWeightsChecked,
        plannedDaysPerWeek,
        tzOffsetMin,
      })
      const enabled = enrolled.cloudSyncOptInAt !== null
      await updateSettings({ cloudSyncEnabled: enabled })
      await saveCachedProfile(enrolled)
      if (enabled) {
        await enableAndInitialSync(enrolled)
      }
      onChange({ cloudSyncEnabled: enabled })
      setSummary(await readSyncSummary())
      setProfile(enrolled)
      setDisplayName(enrolled.displayName)
      setRenameInput(enrolled.username)
      setStatus(
        enrolled.isFoundingMember
          ? `Signed in as @${enrolled.username} · Founding Member #${enrolled.memberNumber.toLocaleString('en-US')}.`
          : `Signed in as @${enrolled.username} · Member #${enrolled.memberNumber.toLocaleString('en-US')}.`,
      )
      if (pendingProfileHandle && enabled) {
        onClose()
        onOpenFeed?.(pendingProfileHandle)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in could not be completed.')
    } finally {
      setBusy(false)
    }
  }

  const handleSignInTap = () => {
    requireLegal(() => {
      void completeEnrollment()
    })
  }

  const handleToggleSync = async () => {
    if (!profile || busy) return
    const nextEnabled = profile.cloudSyncOptInAt === null
    setBusy(true)
    setError(null)
    setStatus(null)
    try {
      const updated = await patchAccountProfile({
        cloudSyncOptIn: nextEnabled,
        expectedPrivacyVersion: profile.privacyVersion,
      })
      await updateSettings({ cloudSyncEnabled: nextEnabled })
      await saveCachedProfile(updated)
      if (nextEnabled) {
        const res = await enableAndInitialSync(updated)
        onChange({ cloudSyncEnabled: true })
        setStatus(
          res.blockedByForeignOwner
            ? 'Cloud sync is on. Local workouts from a previous account were not uploaded.'
            : res.error ?? (res.pushed > 0 ? `Cloud sync on. Synced ${res.pushed} item${res.pushed === 1 ? '' : 's'}.` : 'Cloud sync is on.'),
        )
      } else {
        onChange({ cloudSyncEnabled: false })
        setStatus('Cloud sync paused. Workouts continue saving locally on this device.')
      }
      setProfile(updated)
      setSummary(await readSyncSummary())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update cloud sync setting.')
    } finally {
      setBusy(false)
    }
  }

  const handleConfirmVisibility = async (targetVis: Visibility) => {
    if (!profile || busy) return
    setBusy(true)
    setError(null)
    setStatus(null)
    try {
      const updated = await patchAccountProfile({
        visibility: targetVis,
        expectedPrivacyVersion: profile.privacyVersion,
      })
      setProfile(updated)
      await saveCachedProfile(updated)
      setConfirmVisibility(null)
      setStatus(
        targetVis === 'private'
          ? 'Account is now Private. Public-derived followers will need to request approval.'
          : 'Account is now Public for signed-in C\' Lifts members.',
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update account privacy.')
    } finally {
      setBusy(false)
    }
  }

  const handleToggleShowWeights = async () => {
    if (!profile || busy) return
    const nextShow = !profile.showWeightsPublic
    setBusy(true)
    setError(null)
    setStatus(null)
    try {
      const updated = await patchAccountProfile({
        showWeightsPublic: nextShow,
        expectedPrivacyVersion: profile.privacyVersion,
      })
      setProfile(updated)
      await saveCachedProfile(updated)
      if (nextShow && updated.cloudSyncOptInAt !== null) {
        await enableAndInitialSync(updated, { forceRefreshSummaries: true })
        setStatus('Working weights enabled on shared workout summaries.')
      } else {
        setStatus('Working weights hidden and cleared from shared workout summaries.')
      }
      setSummary(await readSyncSummary())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update weight sharing.')
    } finally {
      setBusy(false)
    }
  }

  const handleSaveName = async () => {
    if (!profile || busy) return
    const clean = displayName.trim().slice(0, 30)
    if (!clean || clean === profile.displayName) return
    setBusy(true)
    setError(null)
    try {
      const updated = await patchAccountProfile({ displayName: clean })
      setProfile(updated)
      await saveCachedProfile(updated)
      setStatus('Display name updated.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update display name.')
    } finally {
      setBusy(false)
    }
  }

  const handleSaveUsername = async () => {
    if (!profile || busy) return
    if (!USERNAME_SYNTAX_RE.test(cleanRenameHandle)) {
      setError('Username must be 3 to 20 letters, numbers, or underscores starting with a letter.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const updated = await patchAccountProfile({
        username: cleanRenameHandle,
        expectedPrivacyVersion: profile.privacyVersion,
      })
      setProfile(updated)
      await saveCachedProfile(updated)
      setRenameInput(updated.username)
      setRenaming(false)
      setStatus(`Username updated to @${updated.username}. Your old username is held for 90 days.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update username.')
    } finally {
      setBusy(false)
    }
  }

  const handleSyncNow = async () => {
    setBusy(true)
    setError(null)
    setStatus(null)
    try {
      const res = await syncNow()
      setSummary(await readSyncSummary())
      if (res.error) setError(res.error)
      else setStatus(res.pushed || res.pulled ? `Synced ${res.pushed} up, ${res.pulled} down.` : 'Everything is up to date.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleResolveConflicts = async () => {
    setBusy(true)
    setError(null)
    try {
      await discardConflictItems()
      await syncNow()
      setSummary(await readSyncSummary())
      setStatus('Synced latest server version.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resolve sync conflict.')
    } finally {
      setBusy(false)
    }
  }

  const handleSignOut = async () => {
    setBusy(true)
    setError(null)
    try {
      await signOutFromProvider()
      await clearLocalCloudState()
      await updateSettings({ cloudSyncEnabled: false })
      onChange({ cloudSyncEnabled: false })
      setSession(null)
      setProfile(null)
      setOptInChecked(false)
      setShowWeightsChecked(false)
      setStatus('Signed out. Your local workouts remain on this device.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign out.')
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteAccount = async () => {
    if (confirmText !== 'DELETE') return
    setBusy(true)
    setError(null)
    try {
      await deleteCloudAccount()
      await signOutFromProvider()
      await clearLocalCloudState({ resetLocalOwner: true })
      await updateSettings({ cloudSyncEnabled: false })
      onChange({ cloudSyncEnabled: false })
      setSession(null)
      setProfile(null)
      setDeleting(false)
      setConfirmText('')
      setOptInChecked(false)
      setShowWeightsChecked(false)
      setStatus('Account and cloud data deleted permanently. Your local log on this phone was not erased.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete account right now.')
    } finally {
      setBusy(false)
    }
  }

  const syncOn = profile ? profile.cloudSyncOptInAt !== null : Boolean(settings.cloudSyncEnabled)

  return (
    <>
      <Sheet open={open} onClose={onClose} title="Account & sync">
        {pendingProfileHandle && !profile && (
          <p role="status" className="mt-2 rounded-xl border border-line bg-surface px-3.5 py-2.5 t-small text-ink">
            Sign in to view <span className="font-semibold">@{pendingProfileHandle}</span> on C&apos; Lifts.
          </p>
        )}
        {status && (
          <p role="status" className="mt-2 rounded-xl border border-line bg-surface px-3.5 py-2.5 t-small text-ink">
            {status}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-2 rounded-xl border border-line-strong bg-surface px-3.5 py-2.5 t-small text-ink">
            {error}
          </p>
        )}

        {loading && !profile ? (
          <p className="mt-4 t-body text-muted">Checking account…</p>
        ) : !profile ? (
          /* Signed-out / enrollment view */
          <div className="mt-3 flex flex-col gap-4">
            <div className="satin-card rounded-2xl border border-line bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="t-title">Optional online mode</h3>
                <span className="inline-flex shrink-0 items-center rounded-full bg-progress px-2.5 py-1 text-[11px] font-bold leading-none">
                  Founding 10,000
                </span>
              </div>
              <p className="mt-2 t-small text-muted">
                Offline lifting stays free forever with no account. Claim a @username to sync workouts across devices, lock in a Founding #1–#10,000 badge, and unlock the Crew Feed.
              </p>
            </div>

            {providerMode === 'unconfigured' ? (
              <p className="rounded-xl border border-line bg-surface px-3.5 py-3 t-small text-muted">
                Online accounts are not active on this deployment yet. All workouts stay saved locally on this device.
              </p>
            ) : (
              <div className="satin-card rounded-2xl border border-line bg-surface p-4">
                <label htmlFor="m6a-username" className="block t-strong">
                  Choose your @username
                </label>
                <div className="stat-well mt-1.5 flex h-12 items-center gap-1.5 rounded-xl px-3">
                  <span aria-hidden="true" className="t-strong text-muted">@</span>
                  <input
                    id="m6a-username"
                    data-testid="enroll-username-input"
                    value={usernameInput}
                    onChange={(e) => setUsernameInput(e.target.value)}
                    maxLength={20}
                    placeholder="kelvin_lifts"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="h-full min-w-0 flex-1 bg-transparent t-body text-ink outline-none placeholder:text-muted"
                  />
                  {shownEnrollHint === 'available' && (
                    <span className="shrink-0 text-[12px] font-bold text-[var(--emerald-dot)]">Available</span>
                  )}
                  {shownEnrollHint === 'unavailable' && (
                    <span className="shrink-0 text-[12px] font-semibold text-muted">Unavailable</span>
                  )}
                </div>
                <p className="mt-1.5 t-small text-muted">
                  {shownEnrollHint === 'invalid'
                    ? '3 to 20 letters, numbers, or underscores, starting with a letter.'
                    : 'Friends can search for you by @username inside Feed.'}
                </p>

                <label htmlFor="m6a-display-name" className="mt-4 block t-strong">
                  Display name
                </label>
                <input
                  id="m6a-display-name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={30}
                  placeholder="First name"
                  autoComplete="nickname"
                  className="stat-well mt-1.5 h-12 w-full rounded-xl px-3 t-body"
                />

                {/* Quebec Law 25 s. 9.1: Private preselected by default */}
                <fieldset className="mt-4">
                  <legend className="t-strong">Account privacy</legend>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      data-testid="enroll-vis-private"
                      aria-pressed={enrollVisibility === 'private'}
                      onClick={() => setEnrollVisibility('private')}
                      className={`press rounded-xl border p-3 text-left ${
                        enrollVisibility === 'private'
                          ? 'border-ink bg-canvas'
                          : 'border-line bg-surface-2'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 t-strong">
                        <LockIcon size={13} />
                        Private
                      </span>
                      <span className="mt-1 block text-[11px] leading-snug text-muted">
                        Default. Exact @username only; approve every request.
                      </span>
                    </button>
                    <button
                      type="button"
                      data-testid="enroll-vis-public"
                      aria-pressed={enrollVisibility === 'public'}
                      onClick={() => setEnrollVisibility('public')}
                      className={`press rounded-xl border p-3 text-left ${
                        enrollVisibility === 'public'
                          ? 'border-ink bg-canvas'
                          : 'border-line bg-surface-2'
                      }`}
                    >
                      <span className="block t-strong">Public</span>
                      <span className="mt-1 block text-[11px] leading-snug text-muted">
                        Any signed-in member can find &amp; view your routine.
                      </span>
                    </button>
                  </div>
                </fieldset>

                <label className="mt-4 flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-line bg-canvas p-3">
                  <input
                    type="checkbox"
                    data-testid="cloud-sync-optin-checkbox"
                    checked={optInChecked}
                    onChange={(e) => setOptInChecked(e.target.checked)}
                    className="mt-0.5 size-[22px] shrink-0 accent-[var(--emerald-dot)]"
                  />
                  <span className="min-w-0">
                    <span className="block t-strong">Enable multi-device cloud sync &amp; Crew Feed</span>
                    <span className="mt-0.5 block t-small text-muted">
                      Syncs workouts and routines to Cloudflare D1 and enables the Feed tab. Notes, gym names, clock times, and body data never share. Clerk handles sign-in.
                    </span>
                  </span>
                </label>

                <label className="mt-2.5 flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-line bg-canvas p-3">
                  <input
                    type="checkbox"
                    data-testid="show-weights-optin-checkbox"
                    checked={showWeightsChecked}
                    onChange={(e) => setShowWeightsChecked(e.target.checked)}
                    className="mt-0.5 size-[22px] shrink-0 accent-[var(--emerald-dot)]"
                  />
                  <span className="min-w-0">
                    <span className="block t-strong">Show working weights on shared workouts</span>
                    <span className="mt-0.5 block t-small text-muted">
                      Off by default. You can turn this off anytime to clear weights immediately.
                    </span>
                  </span>
                </label>

                <Button
                  className="mt-4"
                  disabled={busy || !enrollHandleSyntaxValid || !displayName.trim()}
                  onClick={handleSignInTap}
                >
                  {busy
                    ? 'Setting up…'
                    : session
                      ? `Claim @${cleanEnrollHandle}`
                      : providerMode === 'clerk'
                        ? 'Continue with Clerk'
                        : 'Sign in (Local preview)'}
                </Button>
                {providerMode === 'local' && (
                  <p className="mt-2 t-small text-muted">
                    Local preview sign-in is active on localhost before live Clerk keys are connected.
                  </p>
                )}
              </div>
            )}
          </div>
        ) : (
          /* Signed-in view — strictly personal account, privacy, sync & erasure controls */
          <div className="mt-3 flex flex-col gap-4">
            <section className="satin-card rounded-2xl border border-line bg-surface p-4" aria-labelledby="account-member-title">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 id="account-member-title" className="truncate t-title">
                    {profile.displayName}
                  </h3>
                  <p className="mt-0.5 truncate t-strong text-muted">@{profile.username}</p>
                  <p className="mt-0.5 t-small text-muted">
                    {profile.isFoundingMember
                      ? `Member #${profile.memberNumber.toLocaleString('en-US')} of 10,000 · Lifetime sync & Feed`
                      : `Member #${profile.memberNumber.toLocaleString('en-US')}`}
                  </p>
                </div>
                <FoundingBadge memberNumber={profile.memberNumber} testId="account-founding-badge" />
              </div>

              <div className="mt-4 flex gap-2 border-t border-line pt-3">
                <input
                  aria-label="Edit display name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={30}
                  className="stat-well h-12 min-w-0 flex-1 rounded-xl px-3 t-body"
                />
                <Button
                  variant="small"
                  disabled={busy || !displayName.trim() || displayName.trim() === profile.displayName}
                  onClick={() => void handleSaveName()}
                >
                  Save
                </Button>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="secondary" className="flex-1" onClick={() => setPreviewOpen(true)}>
                  Preview my profile
                </Button>
                <Button
                  variant="quiet"
                  onClick={() => {
                    setRenaming((v) => !v)
                    setRenameInput(profile.username)
                    setRenameStatus('idle')
                  }}
                >
                  {renaming ? 'Cancel' : 'Change @username'}
                </Button>
              </div>

              {renaming && (
                <div className="mt-3 rounded-xl border border-line bg-canvas p-3">
                  <label htmlFor="m6a-rename-input" className="block t-small font-semibold text-ink">
                    New @username (allowed once every 30 days)
                  </label>
                  <div className="stat-well mt-1.5 flex h-11 items-center gap-1.5 rounded-xl px-3">
                    <span aria-hidden="true" className="t-strong text-muted">@</span>
                    <input
                      id="m6a-rename-input"
                      value={renameInput}
                      onChange={(e) => setRenameInput(e.target.value)}
                      maxLength={20}
                      autoCapitalize="none"
                      spellCheck={false}
                      className="h-full min-w-0 flex-1 bg-transparent t-body text-ink outline-none"
                    />
                    {renameStatus === 'available' && (
                      <span className="shrink-0 text-[11px] font-bold text-[var(--emerald-dot)]">Available</span>
                    )}
                    {renameStatus === 'unavailable' && (
                      <span className="shrink-0 text-[11px] font-semibold text-muted">Unavailable</span>
                    )}
                  </div>
                  <p className="mt-1.5 text-[11px] text-muted">
                    Your old @username is held for 90 days so nobody can impersonate it.
                  </p>
                  <Button
                    variant="small"
                    className="mt-2.5"
                    disabled={
                      busy ||
                      !USERNAME_SYNTAX_RE.test(cleanRenameHandle) ||
                      cleanRenameHandle.toLowerCase() === profile.username.toLowerCase() ||
                      renameStatus === 'unavailable'
                    }
                    onClick={() => void handleSaveUsername()}
                  >
                    Save @username
                  </Button>
                </div>
              )}
            </section>

            {/* Account privacy (Private | Public) + Show lift weights */}
            <section className="satin-card rounded-2xl border border-line bg-surface p-4" aria-labelledby="account-privacy-title">
              <div className="flex items-center justify-between gap-2">
                <h3 id="account-privacy-title" className="t-title">Profile privacy</h3>
                <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                  {profile.visibility === 'private' && <LockIcon size={11} />}
                  {profile.visibility === 'public' ? 'Public' : 'Private'}
                </span>
              </div>
              <p className="mt-1 t-small text-muted">
                {profile.visibility === 'private'
                  ? 'Exact @username search only. You approve each follow request before anyone sees your routine or workouts.'
                  : 'Any signed-in C\' Lifts member can find your @username and view your routine, consistency, and recent workouts. Never indexed by search engines.'}
              </p>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="account-vis-private"
                  disabled={busy || profile.visibility === 'private'}
                  onClick={() => setConfirmVisibility('private')}
                  className={`press min-h-11 rounded-xl border px-3 t-strong ${
                    profile.visibility === 'private'
                      ? 'border-ink bg-canvas text-ink'
                      : 'border-line bg-surface-2 text-muted'
                  }`}
                >
                  Private
                </button>
                <button
                  type="button"
                  data-testid="account-vis-public"
                  disabled={busy || profile.visibility === 'public'}
                  onClick={() => setConfirmVisibility('public')}
                  className={`press min-h-11 rounded-xl border px-3 t-strong ${
                    profile.visibility === 'public'
                      ? 'border-ink bg-canvas text-ink'
                      : 'border-line bg-surface-2 text-muted'
                  }`}
                >
                  Public
                </button>
              </div>

              {confirmVisibility && (
                <div className="mt-3 rounded-xl border border-line-strong bg-canvas p-3" data-testid="visibility-confirm-box">
                  <p className="t-strong">
                    {confirmVisibility === 'private' ? 'Switch account to Private?' : 'Switch account to Public?'}
                  </p>
                  <p className="mt-1 t-small text-muted">
                    {confirmVisibility === 'private'
                      ? 'Anyone who followed while you were Public will need to request approval again. Followers you already approved while Private stay approved.'
                      : profile.pendingIncomingCount > 0
                        ? `Any signed-in member can view your routine and recent workouts. Your ${profile.pendingIncomingCount} pending follow request${profile.pendingIncomingCount === 1 ? '' : 's'} will be approved.`
                        : 'Any signed-in C\' Lifts member will be able to find @' + profile.username + ' and view your routine, consistency, and recent workouts.'}
                  </p>
                  <div className="mt-3 flex gap-2">
                    <Button
                      variant="small"
                      disabled={busy}
                      onClick={() => void handleConfirmVisibility(confirmVisibility)}
                    >
                      {confirmVisibility === 'private' ? 'Confirm Private' : 'Confirm Public'}
                    </Button>
                    <Button variant="quiet" className="flex-1" onClick={() => setConfirmVisibility(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}

              <div className="mt-4 flex min-h-11 items-center justify-between gap-3 border-t border-line pt-3">
                <span id="account-show-weights-label" className="min-w-0">
                  <span className="block t-strong">Show lift weights</span>
                  <span className="block t-small text-muted">
                    Off by default. Turning off erases shared weights immediately.
                  </span>
                </span>
                <Toggle
                  id="account-show-weights-label"
                  checked={profile.showWeightsPublic}
                  onChange={() => void handleToggleShowWeights()}
                />
              </div>
            </section>

            {/* Cloud sync status & toggle */}
            <section className="satin-card rounded-2xl border border-line bg-surface p-4" aria-labelledby="account-sync-title">
              <div className="flex min-h-11 items-center justify-between gap-3">
                <span id="account-sync-title" className="t-title">
                  Cloud sync &amp; Feed
                </span>
                <Toggle id="account-sync-title" checked={syncOn} onChange={() => void handleToggleSync()} />
              </div>
              <p className="mt-1 t-small text-muted">
                Workouts save to this phone first, then sync in the background. Manage follows and search @usernames in the Feed tab.
              </p>

              {summary?.blockedByForeignOwner && (
                <p role="status" className="mt-2.5 rounded-xl border border-line-strong bg-canvas px-3 py-2 t-small text-muted">
                  Local workouts created by a previous account on this phone were left private and not uploaded.
                </p>
              )}

              <div className="recessed-well mt-3 flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className={`size-2.5 shrink-0 rounded-full ${
                      syncOn && (summary?.conflictCount ?? 0) === 0
                        ? 'bg-[var(--emerald-dot)]'
                        : 'bg-line-strong'
                    }`}
                  />
                  <span data-testid="sync-status-text" className="truncate t-small font-semibold text-ink">
                    {busy
                      ? 'Syncing…'
                      : !syncOn
                        ? 'Sync paused'
                        : (summary?.conflictCount ?? 0) > 0
                          ? `${summary?.conflictCount} sync conflict${summary?.conflictCount === 1 ? '' : 's'} to review`
                          : (summary?.pendingCount ?? 0) > 0
                            ? `${summary?.pendingCount} change${summary?.pendingCount === 1 ? '' : 's'} queued offline`
                            : 'All workouts synced'}
                  </span>
                </div>
                <span className="shrink-0 t-small tabular-nums text-muted">
                  {syncOn ? formatSyncTime(summary?.lastSyncedAt ?? null) : 'Local only'}
                </span>
              </div>

              <div className="mt-3 flex flex-col gap-2">
                <Button variant="secondary" disabled={busy || !syncOn} onClick={() => void handleSyncNow()}>
                  {busy ? 'Syncing…' : 'Sync now'}
                </Button>
                {(summary?.conflictCount ?? 0) > 0 && (
                  <Button variant="quiet" disabled={busy} onClick={() => void handleResolveConflicts()}>
                    Keep latest server version
                  </Button>
                )}
              </div>
            </section>

            {/* Sign out & Delete cloud account */}
            <section className="mt-2 border-t border-line pt-4">
              <Button variant="secondary" disabled={busy} onClick={() => void handleSignOut()}>
                Sign out
              </Button>
              <p className="mt-1.5 t-small text-muted">Signing out keeps all local workouts on this device.</p>

              {!deleting ? (
                <Button variant="quiet" className="mt-3" disabled={busy} onClick={() => setDeleting(true)}>
                  Delete account &amp; cloud data
                </Button>
              ) : (
                <div className="mt-3 rounded-2xl border-[1.5px] border-line-strong bg-surface p-4">
                  <label htmlFor="confirm-delete-account" className="block t-strong">
                    Type DELETE to permanently erase your account, cloud workouts, routines, and follows.
                  </label>
                  <p className="mt-1 t-small text-muted">
                    This cannot be undone. Your member number is never reissued and @{profile.username} is held for 90 days. Workouts stored on this phone stay unless you also erase local data.
                  </p>
                  <input
                    id="confirm-delete-account"
                    value={confirmText}
                    onChange={(e) => setConfirmText(e.target.value)}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    className="stat-well mt-3 h-12 w-full rounded-xl px-3 t-body"
                  />
                  <div className="mt-3 flex flex-col gap-2">
                    <Button disabled={busy || confirmText !== 'DELETE'} onClick={() => void handleDeleteAccount()}>
                      Delete account &amp; cloud data
                    </Button>
                    <Button
                      variant="quiet"
                      onClick={() => {
                        setDeleting(false)
                        setConfirmText('')
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </Sheet>

      <ProfileSheet
        username={previewOpen && profile ? profile.username : null}
        previewAsOther
        unit={settings.unitSystem}
        onClose={() => setPreviewOpen(false)}
      />
    </>
  )
}
