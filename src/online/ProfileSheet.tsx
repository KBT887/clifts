// Studio Glass Lifter Profile Sheet (Public, Approved Private, Locked Private Stub, or Self Preview).
// Strictly lazy-loaded inside assets/online-*.js. Never displays vanity follower counts on other people's profiles.

import { useCallback, useEffect, useState } from 'react'
import { Button } from '../components/Button'
import { Sheet } from '../components/Sheet'
import { fetchUserProfile, mutateFollow, reportUserAccount } from './api'
import { FoundingBadge } from './FoundingBadge'
import { formatDayOnly, formatSharedWeight } from './format'
import { LockIcon, Monogram } from './uiHelpers'
import type { AccountReportReason, ProfileView } from './types'

const REPORT_REASONS: readonly [AccountReportReason, string][] = [
  ['offensive_handle', 'Offensive username'],
  ['impersonation', 'Impersonation'],
  ['harassment', 'Harassment'],
]

export function ProfileSheet({
  username,
  previewAsOther = false,
  unit = 'lb',
  onClose,
  onChanged,
}: {
  username: string | null
  previewAsOther?: boolean
  unit?: 'lb' | 'kg'
  onClose: () => void
  onChanged?: () => void
}) {
  const open = Boolean(username)
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const [profile, setProfile] = useState<ProfileView | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirmBlock, setConfirmBlock] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [reportReason, setReportReason] = useState<AccountReportReason>('offensive_handle')
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reqKey = username ? `${username.toLowerCase()}::${previewAsOther ? '1' : '0'}` : null

  const reload = useCallback(async (handle: string, asOther: boolean) => {
    const key = `${handle.toLowerCase()}::${asOther ? '1' : '0'}`
    try {
      const data = await fetchUserProfile(handle, asOther)
      setProfile(data)
      setNotFound(data === null)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load profile.')
    } finally {
      setLoadedKey(key)
    }
  }, [])

  useEffect(() => {
    if (!username) return
    let active = true
    const key = `${username.toLowerCase()}::${previewAsOther ? '1' : '0'}`
    void fetchUserProfile(username, previewAsOther)
      .then((data) => {
        if (!active) return
        setProfile(data)
        setNotFound(data === null)
        setError(null)
        setStatus(null)
        setConfirmBlock(false)
        setReporting(false)
        setLoadedKey(key)
      })
      .catch((err) => {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Could not load profile.')
        setLoadedKey(key)
      })
    return () => {
      active = false
    }
  }, [username, previewAsOther])

  const loading = open && loadedKey !== reqKey

  const handleFollowToggle = async () => {
    if (!profile || !username || busy) return
    setBusy(true)
    setError(null)
    setStatus(null)
    try {
      if (profile.relationship === 'none') {
        const res = await mutateFollow({ action: 'follow', username: profile.username })
        setStatus(res.receipt.status === 201 ? `Follow request sent to @${profile.username}.` : `Following @${profile.username}.`)
      } else if ((profile.relationship === 'following' || profile.relationship === 'pending') && profile.edgeId) {
        const wasPending = profile.relationship === 'pending'
        await mutateFollow({ action: 'unfollow', edgeId: profile.edgeId })
        setStatus(wasPending ? 'Follow request cancelled.' : `Unfollowed @${profile.username}.`)
      }
      await reload(username, previewAsOther)
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update follow status.')
    } finally {
      setBusy(false)
    }
  }

  const handleBlock = async () => {
    if (!profile || busy) return
    setBusy(true)
    setError(null)
    try {
      await mutateFollow({ action: 'block', username: profile.username })
      onChanged?.()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not block account.')
    } finally {
      setBusy(false)
    }
  }

  const handleReport = async () => {
    if (!profile || busy) return
    setBusy(true)
    setError(null)
    try {
      await reportUserAccount(profile.username, reportReason)
      setReporting(false)
      setStatus(`Report recorded for @${profile.username}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit report.')
    } finally {
      setBusy(false)
    }
  }

  const title = username ? `@${username.replace(/^@/, '')}` : 'Profile'
  const isSelfView = profile?.kind === 'shared' && profile.relationship === 'self'
  const canModerate = Boolean(profile) && !isSelfView && !previewAsOther

  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {previewAsOther && (
        <p role="status" className="mt-2 rounded-xl border border-line bg-surface px-3.5 py-2.5 t-small text-muted">
          Previewing how signed-in C&apos; Lifts members see your profile.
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

      {loading ? (
        <p className="mt-4 t-body text-muted">Loading profile…</p>
      ) : notFound || !profile ? (
        <div className="satin-card mt-3 rounded-2xl border border-line bg-surface p-5 text-center" data-testid="profile-not-found">
          <p className="t-title">Account not found</p>
          <p className="mt-1.5 t-small text-muted">
            This username does not exist or is unavailable.
          </p>
        </div>
      ) : profile.kind === 'private' ? (
        /* Locked Private Stub: strictly minimal, zero display name / founding / stats / routines */
        <div className="mt-3 flex flex-col gap-4" data-testid="profile-locked-private">
          <div className="satin-card flex flex-col items-center rounded-2xl border border-line bg-surface p-6 text-center">
            <Monogram label={profile.username} locked size="lg" />
            <h3 className="mt-3 t-title">@{profile.username}</h3>
            <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-[11px] font-semibold text-muted">
              <LockIcon size={11} />
              Private account
            </span>
            <p className="mt-3 max-w-[30ch] t-small text-muted">
              This account is private. Send a follow request to see their consistency, workout routine, and recent sessions.
            </p>
            {!previewAsOther && (
              <div className="mt-4 w-full">
                {profile.relationship === 'pending' ? (
                  <Button variant="secondary" disabled={busy} onClick={() => void handleFollowToggle()}>
                    Requested · Cancel
                  </Button>
                ) : (
                  <Button disabled={busy} onClick={() => void handleFollowToggle()}>
                    Request to follow
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Shared Profile (Public OR Approved Private OR Self) */
        <div className="mt-3 flex flex-col gap-4" data-testid="profile-shared">
          {/* Header */}
          <section className="satin-card rounded-2xl border border-line bg-surface p-4">
            <div className="flex items-center gap-3.5">
              <Monogram label={profile.displayName} size="lg" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h3 className="truncate t-title">{profile.displayName}</h3>
                  {profile.isMutual && (
                    <span className="rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-muted">
                      Mutual
                    </span>
                  )}
                </div>
                <p className="mt-0.5 truncate t-small text-muted">@{profile.username}</p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <FoundingBadge memberNumber={profile.memberNumber} compact />
                  <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-muted">
                    {profile.visibility === 'private' && <LockIcon size={10} />}
                    {profile.visibility === 'public' ? 'Public' : 'Private'}
                  </span>
                </div>
              </div>
            </div>

            {!isSelfView && !previewAsOther && (
              <div className="mt-4">
                {profile.relationship === 'following' ? (
                  <Button variant="secondary" disabled={busy} onClick={() => void handleFollowToggle()}>
                    Following
                  </Button>
                ) : profile.relationship === 'pending' ? (
                  <Button variant="secondary" disabled={busy} onClick={() => void handleFollowToggle()}>
                    Requested · Cancel
                  </Button>
                ) : (
                  <Button disabled={busy} onClick={() => void handleFollowToggle()}>
                    Follow
                  </Button>
                )}
              </div>
            )}
          </section>

          {/* Consistency */}
          {profile.consistency && (
            <section className="satin-card rounded-2xl border border-line bg-surface p-4" aria-labelledby="prof-consistency-h">
              <h4 id="prof-consistency-h" className="t-title">Consistency</h4>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <div className="recessed-well rounded-xl p-2.5 text-center">
                  <span className="block t-num-m tabular-nums text-ink">
                    {profile.consistency.streakWeeks}w
                  </span>
                  <span className="block text-[11px] font-semibold text-muted">Streak</span>
                </div>
                <div className="recessed-well rounded-xl p-2.5 text-center">
                  <span className="block t-num-m tabular-nums text-ink">
                    {profile.consistency.thisWeekWorkouts}/{profile.consistency.weeklyTarget}
                  </span>
                  <span className="block text-[11px] font-semibold text-muted">This week</span>
                </div>
                <div className="recessed-well rounded-xl p-2.5 text-center">
                  <span className="block t-num-m tabular-nums text-ink">
                    {profile.consistency.adherencePct}%
                  </span>
                  <span className="block text-[11px] font-semibold text-muted">4-wk plan</span>
                </div>
              </div>
              <div className="recessed-well mt-3 h-1.5 w-full overflow-hidden rounded-full">
                <span
                  aria-hidden="true"
                  className="streak-bar-fill block h-full w-full rounded-full bg-progress"
                  style={{ transform: `scaleX(${Math.min(1, profile.consistency.adherencePct / 100)})` }}
                />
              </div>
              <p className="mt-2 t-small tabular-nums text-muted">
                {profile.consistency.workouts28d} workouts in the last 28 days · {profile.consistency.workoutsTotal} total
              </p>
            </section>
          )}

          {/* Workout routine */}
          <section className="satin-card rounded-2xl border border-line bg-surface p-4" aria-labelledby="prof-routine-h" data-testid="profile-routines">
            <h4 id="prof-routine-h" className="t-title">Workout routine</h4>
            {profile.routines.length === 0 ? (
              <p className="mt-2 t-small text-muted">No routines shared yet.</p>
            ) : (
              <div className="mt-3 flex flex-col gap-3">
                {profile.routines.map((r) => (
                  <div key={r.id} className="recessed-well rounded-xl p-3">
                    <p className="t-strong">{r.name}</p>
                    {r.slots.length > 0 && (
                      <ul className="mt-2 flex flex-col divide-y divide-line">
                        {r.slots.map((slot, idx) => (
                          <li key={`${r.id}-${idx}`} className="flex items-center justify-between gap-2 py-1.5 first:pt-0 last:pb-0">
                            <span className="truncate t-small text-ink">{slot.exerciseName}</span>
                            <span className="shrink-0 t-small tabular-nums text-muted">
                              {slot.targetSets} × {slot.repMin === slot.repMax ? slot.repMin : `${slot.repMin}–${slot.repMax}`}
                              {slot.trackingMode === 'seconds' ? 's' : ''}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Recent workouts (day-only dates, zero clock times/notes/gym names) */}
          <section className="satin-card rounded-2xl border border-line bg-surface p-4" aria-labelledby="prof-recent-h" data-testid="profile-recent-workouts">
            <h4 id="prof-recent-h" className="t-title">Recent workouts</h4>
            {profile.recentWorkouts.length === 0 ? (
              <p className="mt-2 t-small text-muted">No workouts logged yet.</p>
            ) : (
              <ul className="mt-2 flex flex-col divide-y divide-line">
                {profile.recentWorkouts.map((w) => (
                  <li key={w.id} className="py-3 first:pt-1 last:pb-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate t-strong">{w.routineName}</span>
                      <span className="shrink-0 t-small text-muted">{formatDayOnly(w.dayIso)}</span>
                    </div>
                    <p className="mt-0.5 t-small tabular-nums text-muted">
                      {w.setsCount} {w.setsCount === 1 ? 'set' : 'sets'}
                      {w.durationMin > 0 ? ` · ${w.durationMin} min` : ''}
                      {w.prCount > 0 ? ` · ${w.prCount} PR${w.prCount === 1 ? '' : 's'}` : ''}
                    </p>
                    {w.exercises.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {w.exercises.slice(0, 6).map((ex, i) => (
                          <span
                            key={`${w.id}-ex-${i}`}
                            className="rounded-md border border-line bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-muted"
                          >
                            {ex.name} · {ex.setsCount}
                            {profile.showWeightsPublic && typeof ex.topWeightKg === 'number' && ex.topWeightKg > 0
                              ? ` (${formatSharedWeight(ex.topWeightKg, unit)})`
                              : ''}
                          </span>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* Safety controls: Block & Report (reason-code only, zero free text) */}
      {canModerate && profile && (
        <section className="mt-5 border-t border-line pt-4">
          {!confirmBlock && !reporting && (
            <div className="flex gap-2">
              <Button variant="quiet" className="flex-1" disabled={busy} onClick={() => setConfirmBlock(true)}>
                Block @{profile.username}
              </Button>
              <Button variant="quiet" className="flex-1" disabled={busy} onClick={() => setReporting(true)}>
                Report
              </Button>
            </div>
          )}

          {confirmBlock && (
            <div className="rounded-2xl border border-line-strong bg-surface p-3.5">
              <p className="t-strong">Block @{profile.username}?</p>
              <p className="mt-1 t-small text-muted">
                This removes follows in both directions and hides both accounts from each other.
              </p>
              <div className="mt-3 flex gap-2">
                <Button variant="small" disabled={busy} onClick={() => void handleBlock()}>
                  Confirm block
                </Button>
                <Button variant="quiet" className="flex-1" onClick={() => setConfirmBlock(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {reporting && (
            <div className="rounded-2xl border border-line-strong bg-surface p-3.5">
              <p className="t-strong">Report @{profile.username}</p>
              <div className="mt-2.5 flex flex-col gap-1.5">
                {REPORT_REASONS.map(([code, label]) => (
                  <label key={code} className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-line bg-canvas px-3">
                    <input
                      type="radio"
                      name="m6a-report-reason"
                      checked={reportReason === code}
                      onChange={() => setReportReason(code)}
                      className="size-4 accent-[var(--emerald-dot)]"
                    />
                    <span className="t-small font-semibold text-ink">{label}</span>
                  </label>
                ))}
              </div>
              <div className="mt-3 flex gap-2">
                <Button variant="small" disabled={busy} onClick={() => void handleReport()}>
                  Submit report
                </Button>
                <Button variant="quiet" className="flex-1" onClick={() => setReporting(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </section>
      )}
    </Sheet>
  )
}
