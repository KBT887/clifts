// Studio Glass People Sheet: Following, Followers, Requests, Blocked & @username Share Link.
// Opened ONLY from Tab 4 Feed (never from Settings or Progress). Strictly lazy online-* chunk.

import { useCallback, useEffect, useState } from 'react'
import { Button } from '../components/Button'
import { Segmented } from '../components/Segmented'
import { Sheet } from '../components/Sheet'
import { fetchBlockedUsers, fetchFollows, mutateFollow } from './api'
import { FoundingBadge } from './FoundingBadge'
import { LockIcon, Monogram } from './uiHelpers'
import type { BlockedUserItem, FollowSummaryItem } from './types'

type PeopleTab = 'following' | 'followers' | 'incoming'

export function PeopleSheet({
  open,
  myUsername,
  onClose,
  onOpenProfile,
  onChanged,
}: {
  open: boolean
  myUsername: string | null
  onClose: () => void
  onOpenProfile: (username: string) => void
  onChanged?: () => void
}) {
  const [tab, setTab] = useState<PeopleTab>('following')
  const [following, setFollowing] = useState<FollowSummaryItem[]>([])
  const [followers, setFollowers] = useState<FollowSummaryItem[]>([])
  const [incoming, setIncoming] = useState<FollowSummaryItem[]>([])
  const [blocked, setBlocked] = useState<BlockedUserItem[]>([])
  const [loadedOnce, setLoadedOnce] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const fetchAll = useCallback(async () => {
    const [f1, f2, f3, b] = await Promise.all([
      fetchFollows('following', null, 50),
      fetchFollows('followers', null, 50),
      fetchFollows('incoming', null, 50),
      fetchBlockedUsers(),
    ])
    return {
      following: f1.items,
      followers: f2.items,
      incoming: f3.items,
      blocked: b,
    }
  }, [])

  const reload = useCallback(async () => {
    try {
      const data = await fetchAll()
      setFollowing(data.following)
      setFollowers(data.followers)
      setIncoming(data.incoming)
      setBlocked(data.blocked)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load people.')
    } finally {
      setLoadedOnce(true)
    }
  }, [fetchAll])

  useEffect(() => {
    if (!open) return
    let active = true
    void fetchAll()
      .then((data) => {
        if (!active) return
        setFollowing(data.following)
        setFollowers(data.followers)
        setIncoming(data.incoming)
        setBlocked(data.blocked)
        setError(null)
        setLoadedOnce(true)
      })
      .catch((err) => {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Could not load people.')
        setLoadedOnce(true)
      })
    return () => {
      active = false
    }
  }, [open, fetchAll])

  const runAction = async (
    key: string,
    action: () => Promise<unknown>,
    successMsg: string,
  ) => {
    setBusyId(key)
    setError(null)
    setStatus(null)
    try {
      await action()
      setStatus(successMsg)
      await reload()
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action could not be completed.')
    } finally {
      setBusyId(null)
    }
  }

  const handleCopyLink = async () => {
    if (!myUsername) return
    const url = `${location.origin}/@${myUsername}`
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setStatus(`Your link: ${url}`)
    }
  }

  const tabOptions: readonly [PeopleTab, string][] = [
    ['following', `Following (${following.length})`],
    ['followers', `Followers (${followers.length})`],
    ['incoming', incoming.length > 0 ? `Requests (${incoming.length})` : 'Requests'],
  ]

  const rows = tab === 'following' ? following : tab === 'followers' ? followers : incoming

  return (
    <Sheet open={open} onClose={onClose} title="People">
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

      {/* Shareable /@username link */}
      {myUsername && (
        <div className="satin-card mt-3 flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-3.5">
          <div className="min-w-0">
            <span className="block text-[11px] font-semibold uppercase tracking-wide text-muted">Your link</span>
            <span className="block truncate t-strong">/@{myUsername}</span>
          </div>
          <Button variant="small" onClick={() => void handleCopyLink()}>
            {copied ? 'Copied' : 'Copy @link'}
          </Button>
        </div>
      )}

      <Segmented
        label="People lists"
        hideLabel
        value={tab}
        options={tabOptions}
        onChange={setTab}
        track="bg-surface-2"
        className="mt-4"
      />

      {!loadedOnce ? (
        <p className="mt-4 t-body text-muted">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="mt-4 t-small text-muted">
          {tab === 'following'
            ? 'Not following anyone yet. Search by @username in Feed.'
            : tab === 'followers'
              ? 'No followers yet. Share your @username link above.'
              : 'No pending follow requests.'}
        </p>
      ) : (
        <ul className="mt-3 flex flex-col divide-y divide-line">
          {rows.map((item) => (
            <li key={item.edgeId} className="flex items-center justify-between gap-2.5 py-3">
              <button
                type="button"
                onClick={() => onOpenProfile(item.username)}
                className="press flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <Monogram label={item.displayName ?? item.username} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate t-strong">{item.displayName ?? `@${item.username}`}</span>
                    {item.isMutual && (
                      <span className="rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-muted">
                        Mutual
                      </span>
                    )}
                    {item.memberNumber !== null && item.isFoundingMember && (
                      <FoundingBadge memberNumber={item.memberNumber} compact />
                    )}
                  </span>
                  <span className="mt-0.5 flex items-center gap-1 truncate t-small text-muted">
                    <span>@{item.username}</span>
                    {item.visibility === 'private' && <LockIcon size={11} />}
                  </span>
                </span>
              </button>

              {tab === 'following' && (
                <button
                  type="button"
                  disabled={busyId === item.edgeId}
                  onClick={() =>
                    void runAction(
                      item.edgeId,
                      () => mutateFollow({ action: 'unfollow', edgeId: item.edgeId }),
                      `Unfollowed @${item.username}.`,
                    )
                  }
                  className="press glass-pill inline-flex min-h-9 shrink-0 items-center rounded-full px-3 t-small font-semibold"
                >
                  Following
                </button>
              )}

              {tab === 'followers' && (
                <button
                  type="button"
                  disabled={busyId === item.edgeId}
                  onClick={() =>
                    void runAction(
                      item.edgeId,
                      () => mutateFollow({ action: 'removeFollower', edgeId: item.edgeId }),
                      `Removed @${item.username} from followers.`,
                    )
                  }
                  className="press inline-flex min-h-9 shrink-0 items-center rounded-full border border-line px-3 t-small font-semibold text-muted"
                >
                  Remove
                </button>
              )}

              {tab === 'incoming' && (
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    variant="small"
                    disabled={busyId === item.edgeId}
                    onClick={() =>
                      void runAction(
                        item.edgeId,
                        () => mutateFollow({ action: 'approve', edgeId: item.edgeId }),
                        `Approved @${item.username}.`,
                      )
                    }
                  >
                    Approve
                  </Button>
                  <button
                    type="button"
                    disabled={busyId === item.edgeId}
                    onClick={() =>
                      void runAction(
                        item.edgeId,
                        () => mutateFollow({ action: 'decline', edgeId: item.edgeId }),
                        `Declined @${item.username}.`,
                      )
                    }
                    className="press inline-flex min-h-9 items-center rounded-full border border-line px-2.5 t-small font-semibold text-muted"
                  >
                    Decline
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Blocked accounts */}
      {blocked.length > 0 && (
        <section className="mt-6 border-t border-line pt-4">
          <h3 className="t-title">Blocked ({blocked.length})</h3>
          <p className="mt-1 t-small text-muted">
            Unblocking does not restore prior follows.
          </p>
          <ul className="mt-2 flex flex-col divide-y divide-line">
            {blocked.map((b) => (
              <li key={b.blockId} className="flex items-center justify-between gap-2 py-2.5">
                <span className="truncate t-strong">@{b.username}</span>
                <Button
                  variant="small"
                  disabled={busyId === b.blockId}
                  onClick={() =>
                    void runAction(
                      b.blockId,
                      () => mutateFollow({ action: 'unblock', blockId: b.blockId }),
                      `Unblocked @${b.username}.`,
                    )
                  }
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
