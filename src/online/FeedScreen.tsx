// Studio Glass Tab 4 Feed Screen (Crew | My Log) — lazy online-* chunk only.
// Mounted ONLY when the lifter is signed in with cloud sync enabled (signed-out/offline users keep Tab 4 as Log).
// Houses ALL social features strictly inside Feed: @username search, incoming requests, People sheet,
// Lifter profiles, Crew Consistency Rankings (3.A), and text-only Recent Crew Workouts (M6a).

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '../components/Button'
import type { RequireLegal } from '../components/Legal'
import { Segmented } from '../components/Segmented'
import { getSettings } from '../db/settings'
import { useLive } from '../db/useLive'
import { Log } from '../screens/Log'
import {
  fetchAccountProfile,
  fetchCrewFeed,
  fetchFollows,
  mutateFollow,
  searchUsers,
} from './api'
import { ConsistencyRankingsCard } from './ConsistencyRankingsCard'
import { FoundingBadge } from './FoundingBadge'
import { PeopleSheet } from './PeopleSheet'
import { ProfileSheet } from './ProfileSheet'
import { saveCachedProfile } from './sync'
import { formatDayOnly, formatSharedWeight } from './format'
import { LockIcon, Monogram, SearchIcon, UsersIcon } from './uiHelpers'
import type { AccountProfile, CrewActivityItem, FollowSummaryItem, SearchResult } from './types'

type FeedSubTab = 'crew' | 'log'

const FEED_TABS: readonly [FeedSubTab, string][] = [
  ['crew', 'Crew'],
  ['log', 'My Log'],
]

export function FeedScreen({
  requireLegal,
  initialProfileHandle = '',
  onClearInitialProfileHandle,
}: {
  requireLegal: RequireLegal
  initialProfileHandle?: string
  onClearInitialProfileHandle?: () => void
}) {
  const settings = useLive(() => getSettings())
  const unit = settings?.unitSystem ?? 'lb'
  const searchInputRef = useRef<HTMLInputElement>(null)

  const [subTab, setSubTab] = useState<FeedSubTab>('crew')
  const [myProfile, setMyProfile] = useState<AccountProfile | null>(null)
  const [incoming, setIncoming] = useState<FollowSummaryItem[]>([])
  const [activity, setActivity] = useState<CrewActivityItem[]>([])
  const [activityLoaded, setActivityLoaded] = useState(false)
  const [offlineNote, setOfflineNote] = useState<string | null>(null)

  const [query, setQuery] = useState('')
  const [searchResults, setSearchResults] = useState<SearchResult[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)

  const [peopleOpen, setPeopleOpen] = useState(false)
  const [selectedProfile, setSelectedProfile] = useState<string | null>(null)
  const [deepLinkDismissed, setDeepLinkDismissed] = useState(false)
  const [refreshNonce, setRefreshNonce] = useState(0)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [copiedLink, setCopiedLink] = useState(false)
  const [status, setStatus] = useState<string | null>(null)

  const activeProfileHandle =
    selectedProfile ?? (!deepLinkDismissed && initialProfileHandle ? initialProfileHandle : null)

  const loadCrewData = useCallback(async () => {
    const [acct, reqs, items] = await Promise.all([
      fetchAccountProfile(),
      fetchFollows('incoming', null, 20),
      fetchCrewFeed(20),
    ])
    if (acct) await saveCachedProfile(acct)
    return { acct, incoming: reqs.items, items }
  }, [])

  const triggerRefresh = useCallback(() => {
    setRefreshNonce((n) => n + 1)
  }, [])

  useEffect(() => {
    let active = true
    const run =
      typeof navigator !== 'undefined' && navigator.onLine === false
        ? Promise.reject(new Error('offline'))
        : loadCrewData()
    void run
      .then((res) => {
        if (!active) return
        setMyProfile(res.acct)
        setIncoming(res.incoming)
        setActivity(res.items)
        setOfflineNote(null)
        setActivityLoaded(true)
      })
      .catch(() => {
        if (!active) return
        setOfflineNote('You are offline. Switch to My Log to view or edit local workouts.')
        setActivityLoaded(true)
      })
    return () => {
      active = false
    }
  }, [loadCrewData, refreshNonce])

  const cleanQuery = query.replace(/^@/, '').trim().toLowerCase()

  // Debounced @username search with AbortController so stale responses never flash.
  useEffect(() => {
    if (cleanQuery.length < 3) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setSearching(true)
      setSearchError(null)
      void searchUsers(cleanQuery, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return
          setSearchResults(res)
          setSearching(false)
        })
        .catch((err) => {
          if (controller.signal.aborted) return
          setSearchError(err instanceof Error ? err.message : 'Search failed.')
          setSearching(false)
        })
    }, 280)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [cleanQuery, refreshNonce])

  const shownSearchResults = cleanQuery.length >= 3 ? searchResults : null

  const handleQuickFollow = async (username: string) => {
    setBusyKey(`follow:${username}`)
    setStatus(null)
    try {
      const res = await mutateFollow({ action: 'follow', username })
      setStatus(res.receipt.status === 201 ? `Follow request sent to @${username}.` : `Following @${username}.`)
      triggerRefresh()
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Could not follow account.')
    } finally {
      setBusyKey(null)
    }
  }

  const handleRequestDecision = async (edgeId: string, username: string, action: 'approve' | 'decline') => {
    setBusyKey(`${action}:${edgeId}`)
    setStatus(null)
    try {
      await mutateFollow({ action, edgeId })
      setStatus(action === 'approve' ? `Approved @${username}.` : `Declined @${username}.`)
      triggerRefresh()
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Could not update request.')
    } finally {
      setBusyKey(null)
    }
  }

  const handleCopyMyLink = async () => {
    if (!myProfile?.username) return
    const url = `${location.origin}/@${myProfile.username}`
    try {
      await navigator.clipboard.writeText(url)
      setCopiedLink(true)
      window.setTimeout(() => setCopiedLink(false), 2000)
    } catch {
      setStatus(`Your link: ${url}`)
    }
  }

  const closeProfileSheet = () => {
    setSelectedProfile(null)
    if (initialProfileHandle && !deepLinkDismissed) {
      setDeepLinkDismissed(true)
      onClearInitialProfileHandle?.()
    }
  }

  const focusSearch = () => {
    searchInputRef.current?.focus()
    searchInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  return (
    <div className="px-6 pt-4 pb-8" data-testid="feed-screen">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="t-display">Feed</h1>
        <div className="flex items-center gap-2">
          {myProfile?.username && (
            <button
              type="button"
              onClick={() => void handleCopyMyLink()}
              className="press glass-pill inline-flex min-h-10 max-w-[128px] items-center rounded-full px-3 t-small font-semibold"
              data-testid="feed-copy-link"
            >
              <span className="truncate">{copiedLink ? 'Copied' : `@${myProfile.username}`}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setPeopleOpen(true)}
            className="press glass-pill inline-flex min-h-10 items-center gap-1.5 rounded-full px-3.5 t-small font-semibold"
            data-testid="feed-people-btn"
          >
            <UsersIcon size={15} />
            <span>People</span>
            {incoming.length > 0 && (
              <span
                data-testid="feed-pending-badge"
                className="inline-flex min-w-5 items-center justify-center rounded-full bg-progress px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums"
              >
                {incoming.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Crew | My Log Switch */}
      <Segmented
        label="Feed view"
        hideLabel
        value={subTab}
        options={FEED_TABS}
        onChange={setSubTab}
        track="bg-surface"
        className="mt-4"
      />

      {subTab === 'log' ? (
        <div className="mt-4" data-testid="feed-my-log">
          <Log requireLegal={requireLegal} embedded />
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-5" data-testid="feed-crew-view">
          {status && (
            <p role="status" className="rounded-xl border border-line bg-surface px-3.5 py-2.5 t-small text-ink">
              {status}
            </p>
          )}

          {/* @username Search (lives strictly in Feed) */}
          <section className="satin-card rounded-2xl border border-line bg-surface p-4" aria-labelledby="feed-search-title">
            <label htmlFor="feed-username-search" id="feed-search-title" className="block t-strong">
              Find lifters by @username
            </label>
            <div className="stat-well mt-2 flex h-12 items-center gap-2 rounded-xl px-3">
              <SearchIcon size={16} className="shrink-0 text-muted" />
              <span aria-hidden="true" className="t-strong text-muted">@</span>
              <input
                ref={searchInputRef}
                id="feed-username-search"
                data-testid="feed-username-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="username"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={21}
                className="h-full min-w-0 flex-1 bg-transparent t-body text-ink outline-none placeholder:text-muted"
              />
              {query.length > 0 && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setQuery('')
                    setSearchResults(null)
                    setSearchError(null)
                  }}
                  className="press px-1.5 t-small font-semibold text-muted"
                >
                  Clear
                </button>
              )}
            </div>
            <p className="mt-1.5 t-small text-muted">
              Public accounts match by prefix (3+ chars). Private accounts match only on their exact @username.
            </p>

            {searchError && (
              <p role="alert" className="mt-2.5 t-small text-ink">
                {searchError}
              </p>
            )}

            {cleanQuery.length >= 3 && searching && !shownSearchResults && (
              <p className="mt-3 t-small text-muted">Searching @{cleanQuery}…</p>
            )}

            {shownSearchResults && (
              <div className="mt-3 border-t border-line pt-2" data-testid="feed-search-results">
                {shownSearchResults.length === 0 ? (
                  <p className="py-2 t-small text-muted">
                    No account matches @{cleanQuery}. Private accounts require their exact username.
                  </p>
                ) : (
                  <ul className="flex flex-col divide-y divide-line">
                    {shownSearchResults.map((r) => (
                      <li key={r.username} data-testid={`search-result-${r.username}`} className="flex items-center justify-between gap-2.5 py-2.5">
                        <button
                          type="button"
                          onClick={() => setSelectedProfile(r.username)}
                          className="press flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          <Monogram
                            label={r.visibility === 'public' ? r.displayName : r.username}
                            locked={r.visibility === 'private'}
                            size="sm"
                          />
                          <span className="min-w-0 flex-1">
                            {r.visibility === 'public' ? (
                              <>
                                <span className="flex flex-wrap items-center gap-1.5">
                                  <span className="truncate t-strong">{r.displayName}</span>
                                  {r.isFoundingMember && <FoundingBadge memberNumber={r.memberNumber} compact />}
                                </span>
                                <span className="block truncate t-small text-muted">
                                  @{r.username} · Public
                                </span>
                              </>
                            ) : (
                              <>
                                <span className="flex items-center gap-1.5">
                                  <span className="truncate t-strong">@{r.username}</span>
                                  <LockIcon size={12} className="shrink-0 text-muted" />
                                </span>
                                <span className="block truncate t-small text-muted">Private account</span>
                              </>
                            )}
                          </span>
                        </button>

                        {r.relationship === 'none' ? (
                          <Button
                            variant="small"
                            disabled={busyKey === `follow:${r.username}`}
                            onClick={() => void handleQuickFollow(r.username)}
                          >
                            {r.visibility === 'public' ? 'Follow' : 'Request'}
                          </Button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setSelectedProfile(r.username)}
                            className="press glass-pill inline-flex min-h-9 shrink-0 items-center rounded-full px-3 t-small font-semibold"
                          >
                            {r.relationship === 'following' ? 'Following' : 'Requested'}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>

          {/* Incoming Follow Requests Strip */}
          {incoming.length > 0 && (
            <section className="satin-card rounded-2xl border border-line bg-surface p-4" aria-labelledby="feed-requests-title" data-testid="feed-incoming-requests">
              <div className="flex items-center justify-between gap-2">
                <h2 id="feed-requests-title" className="t-title">Follow requests</h2>
                <span className="inline-flex items-center rounded-full bg-progress px-2 py-0.5 text-[11px] font-bold leading-none tabular-nums">
                  {incoming.length}
                </span>
              </div>
              <ul className="mt-2.5 flex flex-col divide-y divide-line">
                {incoming.map((req) => (
                  <li key={req.edgeId} className="flex items-center justify-between gap-2 py-2.5 first:pt-1 last:pb-1">
                    <button
                      type="button"
                      onClick={() => setSelectedProfile(req.username)}
                      className="press flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <Monogram label={req.displayName ?? req.username} size="sm" />
                      <span className="min-w-0">
                        <span className="block truncate t-strong">{req.displayName ?? `@${req.username}`}</span>
                        <span className="block truncate t-small text-muted">@{req.username}</span>
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        variant="small"
                        disabled={busyKey === `approve:${req.edgeId}`}
                        onClick={() => void handleRequestDecision(req.edgeId, req.username, 'approve')}
                      >
                        Approve
                      </Button>
                      <button
                        type="button"
                        disabled={busyKey === `decline:${req.edgeId}`}
                        onClick={() => void handleRequestDecision(req.edgeId, req.username, 'decline')}
                        className="press inline-flex min-h-9 items-center rounded-full border border-line px-2.5 t-small font-semibold text-muted"
                      >
                        Decline
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Crew Consistency Rankings (Decision 3.A — lives strictly in Feed) */}
          <ConsistencyRankingsCard
            onOpenProfile={(handle) => setSelectedProfile(handle)}
            onFocusSearch={focusSearch}
            refreshNonce={refreshNonce}
          />

          {/* Recent Crew Workouts (M6a text-only allowlisted stream; zero photos/comments until M6b) */}
          <section aria-labelledby="feed-recent-title" data-testid="feed-recent-workouts">
            <div className="satin-card rounded-2xl border border-line bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 id="feed-recent-title" className="t-title">Recent workouts</h2>
                <span className="t-small text-muted">Crew</span>
              </div>

              {offlineNote && !activity.length ? (
                <p className="mt-3 t-small text-muted">{offlineNote}</p>
              ) : !activityLoaded ? (
                <p className="mt-3 t-small text-muted">Loading crew workouts…</p>
              ) : activity.length === 0 ? (
                <p className="mt-3 t-small text-muted">
                  Follow lifters by @username above to see their recent workouts and routines.
                </p>
              ) : (
                <ul className="mt-3 flex flex-col divide-y divide-line">
                  {activity.map((item) => (
                    <li key={item.id} className="py-3 first:pt-1 last:pb-1">
                      <button
                        type="button"
                        onClick={() => setSelectedProfile(item.username)}
                        className="press block w-full text-left"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <Monogram label={item.displayName} size="sm" />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate t-strong">{item.displayName}</span>
                                {item.isSelf && (
                                  <span className="rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-muted">
                                    You
                                  </span>
                                )}
                                {!item.isSelf && item.isMutual && (
                                  <span className="rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-muted">
                                    Mutual
                                  </span>
                                )}
                                {item.isFoundingMember && <FoundingBadge memberNumber={item.memberNumber} compact />}
                              </div>
                              <span className="block truncate t-small text-muted">@{item.username}</span>
                            </div>
                          </div>
                          <span className="shrink-0 t-small text-muted">{formatDayOnly(item.dayIso)}</span>
                        </div>

                        <div className="recessed-well mt-2.5 rounded-xl px-3 py-2.5">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="truncate t-strong">{item.routineName}</span>
                            <span className="shrink-0 t-small tabular-nums text-muted">
                              {item.setsCount} {item.setsCount === 1 ? 'set' : 'sets'}
                              {item.durationMin > 0 ? ` · ${item.durationMin} min` : ''}
                              {item.prCount > 0 ? ` · ${item.prCount} PR` : ''}
                            </span>
                          </div>
                          {item.exercises.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              {item.exercises.slice(0, 5).map((ex, i) => (
                                <span
                                  key={`${item.id}-ex-${i}`}
                                  className="rounded-md border border-line bg-surface px-2 py-0.5 text-[11px] font-medium text-muted"
                                >
                                  {ex.name} · {ex.setsCount}
                                  {item.weightsKg && typeof ex.topWeightKg === 'number' && ex.topWeightKg > 0
                                    ? ` (${formatSharedWeight(ex.topWeightKg, unit)})`
                                    : ''}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      )}

      {/* People Sheet (opened ONLY from Feed) */}
      <PeopleSheet
        open={peopleOpen}
        myUsername={myProfile?.username ?? null}
        onClose={() => setPeopleOpen(false)}
        onOpenProfile={(handle) => {
          setPeopleOpen(false)
          setSelectedProfile(handle)
        }}
        onChanged={triggerRefresh}
      />

      {/* Profile Sheet (opened from search, requests, rankings, crew workouts, People, or /@handle link) */}
      <ProfileSheet
        username={activeProfileHandle}
        unit={unit}
        onClose={closeProfileSheet}
        onChanged={triggerRefresh}
      />
    </div>
  )
}
