// Pure payload, channel, and action builders for native rest-timer notifications,
// iOS ActivityKit Live Activities, and Android ongoing chronometer timers.
// Zero browser/Capacitor runtime imports so unit tests run cleanly in node.

export const REST_NOTIFICATION_ID = 41001
export const REST_ONGOING_NOTIFICATION_ID = 41002
export const REST_ACTION_TYPE_ID = 'CLIFTS_REST_COMPLETE'
export const REST_CHANNEL_DONE_ID = 'clifts_rest_done'
export const REST_CHANNEL_LIVE_ID = 'clifts_rest_live'

export const REST_ACTION_ADD_15 = 'add15'
export const REST_ACTION_NEXT_SET = 'open'
export const REST_ACTION_SKIP = 'skip'

export type RestActionKind = 'add15' | 'skip' | 'open'
export type RestPermissionState = 'granted' | 'denied' | 'prompt'

export interface RestTimerSyncInput {
  endAt: string | null
  durationSeconds: number
  exerciseName: string
  sessionName?: string
  nextLabel?: string | null
  nowMs?: number
}

export interface RestActivityPayload {
  notificationId: number
  ongoingId: number
  exerciseName: string
  sessionName: string
  nextSetLabel: string
  durationSeconds: number
  startAtMs: number
  endAtMs: number
  title: string
  body: string
  signature: string
}

/** True only when the rest timer has at least 1 full second remaining. */
export function shouldScheduleRestAlert(endAtMs: number, nowMs: number = Date.now()): boolean {
  return Number.isFinite(endAtMs) && endAtMs - nowMs >= 1000
}

/** Strips leading "Next: " duplication when composing compact lock-screen copy. */
function cleanNextLabel(raw: string | null | undefined, exerciseName: string): string {
  const trimmed = (raw ?? '').trim()
  if (trimmed.length > 0) return trimmed
  return `Next: ${exerciseName}`
}

/** Builds a normalized native payload for OS local notifications + Live Activity / Android chronometer. */
export function buildRestActivityPayload(input: RestTimerSyncInput): RestActivityPayload | null {
  if (!input.endAt) return null
  const nowMs = input.nowMs ?? Date.now()
  const endAtMs = Date.parse(input.endAt)
  if (!shouldScheduleRestAlert(endAtMs, nowMs)) return null

  const exerciseName = input.exerciseName.trim() || 'Workout'
  const sessionName = (input.sessionName ?? '').trim() || "C' Lifts"
  const remainingSec = Math.max(1, Math.ceil((endAtMs - nowMs) / 1000))
  const durationSeconds = Math.max(remainingSec, Math.round(input.durationSeconds || remainingSec))
  const startAtMs = Math.min(nowMs, endAtMs - durationSeconds * 1000)
  const nextSetLabel = cleanNextLabel(input.nextLabel, exerciseName)

  const title = 'Rest complete'
  const body =
    input.nextLabel && input.nextLabel.trim().length > 0
      ? `${input.nextLabel.trim()} · ${exerciseName}`
      : `${exerciseName} — ready for your next set`

  return {
    notificationId: REST_NOTIFICATION_ID,
    ongoingId: REST_ONGOING_NOTIFICATION_ID,
    exerciseName,
    sessionName,
    nextSetLabel,
    durationSeconds,
    startAtMs,
    endAtMs,
    title,
    body,
    signature: `${Math.round(endAtMs / 500)}|${durationSeconds}|${exerciseName}|${nextSetLabel}`,
  }
}

/** Maps notification action IDs and `clifts://rest/*` deep-link URLs to typed rest actions. */
export function parseRestActionId(rawActionId?: string | null, deepLinkUrl?: string | null): RestActionKind | null {
  const fromUrl = parseRestDeepLink(deepLinkUrl)
  if (fromUrl) return fromUrl

  const id = (rawActionId ?? '').trim().toLowerCase()
  if (id === 'add15' || id === '+15s' || id === 'rest_add_15') return 'add15'
  if (id === 'skip' || id === 'dismiss' || id === 'rest_skip') return 'skip'
  if (id === 'open' || id === 'next' || id === 'next_set' || id === 'tap') return 'open'
  return null
}

/** Parses `clifts://rest/add15`, `clifts://rest/skip`, or `clifts://rest/open` deep links. */
export function parseRestDeepLink(rawUrl?: string | null): RestActionKind | null {
  if (!rawUrl) return null
  const trimmed = rawUrl.trim()
  if (!trimmed.toLowerCase().startsWith('clifts://rest/')) return null
  const slug = trimmed.slice('clifts://rest/'.length).split(/[?#]/, 1)[0].toLowerCase()
  if (slug === 'add15') return 'add15'
  if (slug === 'skip') return 'skip'
  if (slug === 'open' || slug === 'next') return 'open'
  return null
}
