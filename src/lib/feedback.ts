// Anonymous feedback (spec §11) and which post-workout sheet to show. This POST and the opt-in rest-alert relay (restPush.ts) are the app's only network calls.

import { FEEDBACK_URL } from '../config/links'
import { isNativeApp } from './native/bridge'

export type FeedbackCategory = 'bug' | 'feature' | 'lift-request'
export const MESSAGE_MIN = 10
export const MESSAGE_MAX = 1500

export interface FeedbackInput {
  category: FeedbackCategory
  message: string
  appVersion: string
  /** Honeypot: a hidden field people never fill. */
  website: string
}

export interface FeedbackResult {
  ok: boolean
  text: string
}

const OFFLINE = 'You are offline, so nothing was sent. Your message is still here: send it when you have a connection.'

/**
 * POST to the relay and turn every outcome into one plain sentence. Never throws.
 * Web builds post to the relative `/api/feedback`; native builds are served from capacitor://localhost or
 * http://localhost, where a relative URL is a 404, so they post to the production relay and rely on its CORS headers.
 */
export async function sendFeedback(input: FeedbackInput, timeoutMs = 10_000): Promise<FeedbackResult> {
  if (globalThis.navigator?.onLine === false) return { ok: false, text: OFFLINE }
  let res: Response
  try {
    res = await fetch(isNativeApp() ? FEEDBACK_URL : '/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch {
    return { ok: false, text: OFFLINE }
  }
  if (res.ok) return { ok: true, text: 'Sent. Thank you, it helps.' }
  if (res.status === 429) {
    const minutes = Math.max(1, Math.ceil(Number(res.headers.get('Retry-After') || 600) / 60))
    return { ok: false, text: `You have sent a few messages already. Try again in about ${minutes} minute${minutes === 1 ? '' : 's'}.` }
  }
  if (res.status === 400) return { ok: false, text: `This message was not accepted. Keep it between ${MESSAGE_MIN} and ${MESSAGE_MAX} characters and try again.` }
  if (res.status < 500) return { ok: false, text: 'Feedback could not be sent. Your message is still here: try again later.' }
  return { ok: false, text: 'Feedback is not reaching the developer right now. Your message is still here: try again later.' }
}

export type PostWorkoutSheet = 'backup' | 'star' | null

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * The one sheet to show right after a finish, if any. Backup beats the star card.
 * Backup: every 4th finished workout, or 14+ days since the last backup (or since the first workout, if never backed up),
 * unless the iPhone-tab backup card on Today already owns the offer. Star: from workout 3, until dismissed once.
 */
export function pickPostWorkoutSheet(s: {
  completedWorkoutsCount: number
  lastBackupAt: string | null
  starPromptDismissedAt: string | null
  firstWorkoutAt: string | null
  iosTabOwnsBackup: boolean
  now: number
}): PostWorkoutSheet {
  const since = s.lastBackupAt ?? s.firstWorkoutAt
  const backupDue = s.completedWorkoutsCount % 4 === 0 || (since !== null && s.now - Date.parse(since) >= 14 * DAY_MS)
  if (s.completedWorkoutsCount > 0 && backupDue && !s.iosTabOwnsBackup) return 'backup'
  if (s.completedWorkoutsCount >= 3 && !s.starPromptDismissedAt) return 'star'
  return null
}
