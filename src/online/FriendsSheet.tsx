// Studio Glass Invite-Only Mutual Friends Sheet (lazy online-* chunk).
// Zero public search, zero follower counts: every connection requires a 7-day invite code + mutual approval.

import { useCallback, useEffect, useState } from 'react'
import { Button } from '../components/Button'
import { Sheet } from '../components/Sheet'
import { createFriendInvite, fetchFriends, mutateFriendship } from './api'
import { FoundingBadge } from './FoundingBadge'
import type { CreatedInvite, FriendList } from './types'

const expiryFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export function FriendsSheet({
  open,
  onClose,
  initialInviteCode = '',
  onChanged,
}: {
  open: boolean
  onClose: () => void
  initialInviteCode?: string
  onChanged?: () => void
}) {
  const [list, setList] = useState<FriendList | null>(null)
  const [loading, setLoading] = useState(false)
  const [invite, setInvite] = useState<CreatedInvite | null>(null)
  const [creating, setCreating] = useState(false)
  const [codeInput, setCodeInput] = useState(initialInviteCode)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const data = await fetchFriends()
      setList(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load friends right now.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    let active = true
    void fetchFriends()
      .then((data) => {
        if (active) {
          setList(data)
          setError(null)
          setLoading(false)
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Could not load friends right now.')
          setLoading(false)
        }
      })
    return () => {
      active = false
    }
  }, [open])

  const onCreateInvite = async () => {
    setCreating(true)
    setError(null)
    setStatus(null)
    try {
      const created = await createFriendInvite(5)
      setInvite(created)
      setStatus('7-day invite code ready. Share it with a friend — you still approve each request.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create invite code.')
    } finally {
      setCreating(false)
    }
  }

  const onRedeem = async () => {
    const trimmed = codeInput.trim()
    if (!trimmed) return
    setBusyKey('redeem')
    setError(null)
    setStatus(null)
    try {
      await mutateFriendship({ action: 'redeem', code: trimmed })
      setCodeInput('')
      setStatus('Friend request sent. They will appear once they accept.')
      await load()
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That invite code is invalid or expired.')
    } finally {
      setBusyKey(null)
    }
  }

  const runAction = async (
    action: 'accept' | 'remove' | 'block' | 'unblock',
    otherId: string,
    doneText: string,
  ) => {
    setBusyKey(`${action}:${otherId}`)
    setError(null)
    setStatus(null)
    try {
      await mutateFriendship({ action, otherId })
      setStatus(doneText)
      await load()
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update connection.')
    } finally {
      setBusyKey(null)
    }
  }

  const inviteUrl = invite && typeof location !== 'undefined' ? `${location.origin}/?invite=${encodeURIComponent(invite.code)}` : ''

  return (
    <Sheet open={open} onClose={onClose} title="Friends">
      <p className="mt-1 t-small text-muted">
        Invite-only and mutual. Friends can compare weekly streaks and plan adherence — lift weights stay private.
      </p>

      {status && (
        <p role="status" className="mt-3 rounded-xl border border-line bg-surface px-3.5 py-2.5 t-small text-ink">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 rounded-xl border border-line-strong bg-surface px-3.5 py-2.5 t-small text-ink">
          {error}
        </p>
      )}

      {/* Share a 7-day invite */}
      <section className="satin-card mt-4 rounded-2xl border border-line bg-surface p-4" aria-labelledby="invite-create-title">
        <div className="flex items-center justify-between gap-2">
          <h3 id="invite-create-title" className="t-title">Invite a friend</h3>
          <span className="t-small text-muted">Expires in 7 days</span>
        </div>
        {invite ? (
          <div className="mt-3">
            <div className="recessed-well rounded-xl px-4 py-3 text-center">
              <span data-testid="invite-code-value" className="t-num-m tracking-wider tabular-nums text-ink select-all">
                {invite.code}
              </span>
              <span className="mt-1 block t-small text-muted">
                {invite.usesLeft} {invite.usesLeft === 1 ? 'use' : 'uses'} left · expires {expiryFormat.format(invite.expiresAt)}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                onClick={async () => {
                  const ok = await copyText(invite.code)
                  setStatus(ok ? 'Invite code copied.' : `Code: ${invite.code}`)
                }}
              >
                Copy code
              </Button>
              <Button
                variant="secondary"
                onClick={async () => {
                  const ok = await copyText(inviteUrl)
                  setStatus(ok ? 'Invite link copied.' : inviteUrl)
                }}
              >
                Copy link
              </Button>
            </div>
          </div>
        ) : (
          <Button className="mt-3" disabled={creating} onClick={() => void onCreateInvite()}>
            {creating ? 'Creating code…' : 'Create invite code'}
          </Button>
        )}
      </section>

      {/* Redeem an invite */}
      <section className="satin-card mt-4 rounded-2xl border border-line bg-surface p-4" aria-labelledby="invite-redeem-title">
        <h3 id="invite-redeem-title" className="t-title">Enter a friend&apos;s code</h3>
        <div className="mt-3 flex gap-2">
          <input
            aria-label="Friend invite code"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
            placeholder="CL-XXXX-XXXX"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            maxLength={14}
            className="stat-well h-12 min-w-0 flex-1 rounded-xl px-3 t-strong tracking-wider uppercase"
          />
          <Button
            variant="small"
            disabled={!codeInput.trim() || busyKey === 'redeem'}
            onClick={() => void onRedeem()}
          >
            {busyKey === 'redeem' ? 'Sending…' : 'Send'}
          </Button>
        </div>
      </section>

      {/* Incoming requests */}
      {list && list.incoming.length > 0 && (
        <section className="mt-6 border-t border-line pt-4" aria-labelledby="incoming-requests-title">
          <h3 id="incoming-requests-title" className="t-title">Pending requests ({list.incoming.length})</h3>
          <ul className="mt-2 flex flex-col gap-2">
            {list.incoming.map((req) => (
              <li
                key={req.userId}
                data-testid={`incoming-request-${req.userId}`}
                className="satin-card flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate t-strong">{req.displayName}</span>
                    <FoundingBadge memberNumber={req.memberNumber} compact />
                  </div>
                  <span className="block t-small text-muted">Wants to compare weekly consistency</span>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void runAction('accept', req.userId, `${req.displayName} added to your crew.`)}
                    className="press min-h-11 rounded-full bg-progress px-3.5 t-small font-bold disabled:opacity-40"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void runAction('remove', req.userId, 'Request declined.')}
                    className="press glass-pill min-h-11 rounded-full px-3 t-small font-semibold disabled:opacity-40"
                  >
                    Decline
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Outgoing requests */}
      {list && list.outgoing.length > 0 && (
        <section className="mt-6 border-t border-line pt-4" aria-labelledby="outgoing-requests-title">
          <h3 id="outgoing-requests-title" className="t-title">Sent requests</h3>
          <ul className="mt-2 flex flex-col gap-2">
            {list.outgoing.map((req) => (
              <li key={req.userId} className="flex items-center justify-between gap-3 border-b border-line py-2.5">
                <div className="min-w-0">
                  <span className="block truncate t-strong">{req.displayName}</span>
                  <span className="block t-small text-muted">Waiting for approval</span>
                </div>
                <Button
                  variant="small"
                  disabled={busyKey !== null}
                  onClick={() => void runAction('remove', req.userId, 'Request cancelled.')}
                >
                  Cancel
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Accepted mutual friends */}
      <section className="mt-6 border-t border-line pt-4" aria-labelledby="mutual-friends-title">
        <h3 id="mutual-friends-title" className="t-title">
          Your crew {list ? `(${list.friends.length})` : ''}
        </h3>
        {loading && !list ? (
          <p className="mt-2 t-small text-muted">Loading friends…</p>
        ) : list && list.friends.length === 0 ? (
          <p className="mt-2 t-small text-muted">No friends connected yet. Share an invite code above to get started.</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {list?.friends.map((f) => (
              <li
                key={f.userId}
                data-testid={`friend-row-${f.userId}`}
                className="satin-card flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate t-strong">{f.displayName}</span>
                    <FoundingBadge memberNumber={f.memberNumber} compact />
                  </div>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void runAction('remove', f.userId, `Removed ${f.displayName}.`)}
                    className="press glass-pill min-h-11 rounded-full px-3 t-small font-semibold disabled:opacity-40"
                  >
                    Remove
                  </button>
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void runAction('block', f.userId, `Blocked ${f.displayName}.`)}
                    className="press min-h-11 rounded-full border border-line-strong px-3 t-small font-semibold text-muted hover-surface disabled:opacity-40"
                  >
                    Block
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Blocked list */}
      {list && list.blocked.length > 0 && (
        <section className="mt-6 border-t border-line pt-4" aria-labelledby="blocked-users-title">
          <h3 id="blocked-users-title" className="t-title">Blocked ({list.blocked.length})</h3>
          <p className="mt-1 t-small text-muted">Unblocking does not restore a friendship — a new invite and approval are required.</p>
          <ul className="mt-2 flex flex-col gap-2">
            {list.blocked.map((b) => (
              <li key={b.userId} className="flex items-center justify-between gap-3 border-b border-line py-2.5">
                <span className="truncate t-strong">{b.displayName}</span>
                <Button
                  variant="small"
                  disabled={busyKey !== null}
                  onClick={() => void runAction('unblock', b.userId, `Unblocked ${b.displayName}.`)}
                >
                  Unblock
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Sheet>
  )
}
