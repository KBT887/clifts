// Studio Glass Account, Founding Member #1-#10,000, Multi-Device Cloud Sync & Account Erasure Sheet.
// Strictly lazy-loaded inside assets/online-*.js (0 kB cold entry JS, 0 kB Workbox precache).

import { useCallback, useEffect, useState } from 'react'
import { Button } from '../components/Button'
import { Sheet } from '../components/Sheet'
import { Toggle } from '../components/Toggle'
import { listRoutines } from '../db/routineReads'
import { updateSettings, type Settings } from '../db/settings'
import { plannedPerWeek } from '../lib/analytics'
import {
  deleteCloudAccount,
  enrollAccount,
  fetchAccountProfile,
  fetchFriends,
  patchAccountProfile,
} from './api'
import {
  getAuthProviderMode,
  getAuthSession,
  signInWithProvider,
  signOutFromProvider,
} from './auth'
import { FoundingBadge } from './FoundingBadge'
import { FriendsSheet } from './FriendsSheet'
import {
  clearLocalCloudState,
  discardConflictItems,
  enableAndInitialSync,
  readSyncSummary,
  saveCachedProfile,
  syncNow,
} from './sync'
import type { AccountProfile, AuthSession, SyncSummary } from './types'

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
  initialInviteCode = '',
}: {
  open: boolean
  onClose: () => void
  settings: Settings
  onChange: (patch: Partial<Settings>) => void
  requireLegal: (action: () => void) => void
  initialInviteCode?: string
}) {
  const providerMode = getAuthProviderMode()
  const [session, setSession] = useState<AuthSession | null>(null)
  const [profile, setProfile] = useState<AccountProfile | null>(null)
  const [summary, setSummary] = useState<SyncSummary | null>(null)
  const [friendCounts, setFriendCounts] = useState<{ friends: number; incoming: number } | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [displayName, setDisplayName] = useState(settings.firstName?.trim() || '')
  // Separate cloud sync opt-in checkbox: strictly UNCHECKED by default.
  const [optInChecked, setOptInChecked] = useState(false)
  const [friendsOpen, setFriendsOpen] = useState(false)
  const [inviteHandled, setInviteHandled] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const fetchAccountSnapshot = useCallback(async () => {
    const [authSess, syncSum] = await Promise.all([getAuthSession(), readSyncSummary()])
    if (!authSess) {
      return { authSess, syncSum, fetched: null as AccountProfile | null, counts: null as { friends: number; incoming: number } | null }
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { authSess, syncSum, fetched: syncSum.cachedProfile, counts: null }
    }
    const fetched = await fetchAccountProfile()
    await saveCachedProfile(fetched)
    const f = fetched ? await fetchFriends().catch(() => null) : null
    return {
      authSess,
      syncSum,
      fetched,
      counts: f ? { friends: f.friends.length, incoming: f.incoming.length } : null,
    }
  }, [])

  const applySnapshot = useCallback((snap: Awaited<ReturnType<typeof fetchAccountSnapshot>>) => {
    setSession(snap.authSess)
    setSummary(snap.syncSum)
    setProfile(snap.fetched)
    setFriendCounts(snap.counts)
    if (snap.fetched) setDisplayName(snap.fetched.displayName)
    else if (snap.syncSum.cachedProfile) setDisplayName(snap.syncSum.cachedProfile.displayName)
    setError(null)
    setLoading(false)
  }, [])

  const refreshState = useCallback(async () => {
    try {
      const snap = await fetchAccountSnapshot()
      applySnapshot(snap)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load account status.')
      setLoading(false)
    }
  }, [fetchAccountSnapshot, applySnapshot])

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

  const showFriends = friendsOpen || (open && Boolean(profile) && Boolean(initialInviteCode) && !inviteHandled)

  const completeEnrollment = async () => {
    const cleanName = displayName.trim().slice(0, 30)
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
        displayName: cleanName,
        cloudSyncOptIn: optInChecked,
        plannedDaysPerWeek,
        tzOffsetMin,
      })
      const enabled = enrolled.cloudSyncOptInAt !== null
      await updateSettings({ cloudSyncEnabled: enabled })
      if (enabled) {
        await enableAndInitialSync()
      }
      onChange({ cloudSyncEnabled: enabled })
      setSummary(await readSyncSummary())
      const f = await fetchFriends().catch(() => null)
      if (f) setFriendCounts({ friends: f.friends.length, incoming: f.incoming.length })
      setProfile(enrolled)
      setDisplayName(enrolled.displayName)
      await saveCachedProfile(enrolled)
      setStatus(
        enrolled.isFoundingMember
          ? `Signed in as Founding Member #${enrolled.memberNumber.toLocaleString('en-US')}.`
          : `Signed in as Member #${enrolled.memberNumber.toLocaleString('en-US')}.`,
      )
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
      const updated = await patchAccountProfile({ cloudSyncOptIn: nextEnabled })
      setProfile(updated)
      await saveCachedProfile(updated)
      await updateSettings({ cloudSyncEnabled: nextEnabled })
      onChange({ cloudSyncEnabled: nextEnabled })
      if (nextEnabled) {
        const res = await enableAndInitialSync()
        setStatus(res.error ?? (res.pushed > 0 ? `Cloud sync on. Synced ${res.pushed} workout${res.pushed === 1 ? '' : 's'}.` : 'Cloud sync is on.'))
      } else {
        setStatus('Cloud sync paused. Workouts continue saving locally on this device.')
      }
      setSummary(await readSyncSummary())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update cloud sync setting.')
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
      setFriendCounts(null)
      setOptInChecked(false)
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
      await clearLocalCloudState()
      await updateSettings({ cloudSyncEnabled: false })
      onChange({ cloudSyncEnabled: false })
      setSession(null)
      setProfile(null)
      setFriendCounts(null)
      setDeleting(false)
      setConfirmText('')
      setOptInChecked(false)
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
          /* Signed-out / unenrolled view */
          <div className="mt-3 flex flex-col gap-4">
            <div className="satin-card rounded-2xl border border-line bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="t-title">Optional online mode</h3>
                <span className="inline-flex shrink-0 items-center rounded-full bg-progress px-2.5 py-1 text-[11px] font-bold leading-none">
                  Founding 10,000
                </span>
              </div>
              <p className="mt-2 t-small text-muted">
                Offline lifting stays free forever with no account. Sign in to sync workouts across devices, claim a Founding #1–#10,000 spot, and compare weekly consistency with invited friends.
              </p>
            </div>

            {providerMode === 'unconfigured' ? (
              <p className="rounded-xl border border-line bg-surface px-3.5 py-3 t-small text-muted">
                Online accounts are not active on this deployment yet. All workouts stay saved locally on this device.
              </p>
            ) : (
              <div className="satin-card rounded-2xl border border-line bg-surface p-4">
                <label htmlFor="m6a-display-name" className="block t-strong">
                  Display name
                </label>
                <input
                  id="m6a-display-name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={30}
                  placeholder="First name or handle"
                  autoComplete="nickname"
                  className="stat-well mt-1.5 h-12 w-full rounded-xl px-3 t-body"
                />
                <p className="mt-1.5 t-small text-muted">Shown only to mutual friends you approve.</p>

                <label className="mt-4 flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-line bg-canvas p-3">
                  <input
                    type="checkbox"
                    data-testid="cloud-sync-optin-checkbox"
                    checked={optInChecked}
                    onChange={(e) => setOptInChecked(e.target.checked)}
                    className="mt-0.5 size-[22px] shrink-0 accent-[var(--emerald-dot)]"
                  />
                  <span className="min-w-0">
                    <span className="block t-strong">Enable multi-device cloud sync &amp; consistency rankings</span>
                    <span className="mt-0.5 block t-small text-muted">
                      Syncs workouts to Cloudflare D1 and calculates weekly streaks and plan adherence for mutual friends. Lift weights stay private. Clerk handles sign-in.
                    </span>
                  </span>
                </label>

                <Button className="mt-4" disabled={busy || !displayName.trim()} onClick={handleSignInTap}>
                  {busy
                    ? 'Signing in…'
                    : session
                      ? 'Finish account setup'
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
          /* Signed-in view */
          <div className="mt-3 flex flex-col gap-4">
            <section className="satin-card rounded-2xl border border-line bg-surface p-4" aria-labelledby="account-member-title">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 id="account-member-title" className="truncate t-title">
                    {profile.displayName}
                  </h3>
                  <p className="mt-0.5 t-small text-muted">
                    {profile.isFoundingMember
                      ? `Member #${profile.memberNumber.toLocaleString('en-US')} of 10,000 · Lifetime sync & rankings`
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
            </section>

            {/* Cloud sync status & toggle */}
            <section className="satin-card rounded-2xl border border-line bg-surface p-4" aria-labelledby="account-sync-title">
              <div className="flex min-h-11 items-center justify-between gap-3">
                <span id="account-sync-title" className="t-title">
                  Cloud sync
                </span>
                <Toggle id="account-sync-title" checked={syncOn} onChange={() => void handleToggleSync()} />
              </div>
              <p className="mt-1 t-small text-muted">
                Workouts save to this phone first, then sync in the background when you have signal.
              </p>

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
                            ? `${summary?.pendingCount} workout${summary?.pendingCount === 1 ? '' : 's'} queued offline`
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

            {/* Friends & Invites */}
            <section className="satin-card rounded-2xl border border-line bg-surface p-4" aria-labelledby="account-friends-title">
              <div className="flex items-center justify-between gap-2">
                <h3 id="account-friends-title" className="t-title">Friends &amp; invites</h3>
                {friendCounts && friendCounts.incoming > 0 && (
                  <span className="inline-flex items-center rounded-full bg-progress px-2.5 py-0.5 text-[11px] font-bold">
                    {friendCounts.incoming} pending
                  </span>
                )}
              </div>
              <p className="mt-1 t-small text-muted">
                {friendCounts
                  ? `${friendCounts.friends} mutual ${friendCounts.friends === 1 ? 'friend' : 'friends'} · consistency rankings on Progress`
                  : 'Invite-only mutual friends for weekly consistency rankings.'}
              </p>
              <Button variant="secondary" className="mt-3" onClick={() => setFriendsOpen(true)}>
                Manage friends &amp; invites
              </Button>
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
                    Type DELETE to permanently erase your account, cloud workouts, friend connections, and invite codes.
                  </label>
                  <p className="mt-1 t-small text-muted">
                    This cannot be undone. Your member number will not be reissued. Workouts stored on this phone stay unless you also erase local data.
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

      <FriendsSheet
        open={showFriends}
        onClose={() => {
          setFriendsOpen(false)
          if (initialInviteCode) setInviteHandled(true)
        }}
        initialInviteCode={initialInviteCode}
        onChanged={() => void refreshState()}
      />
    </>
  )
}
