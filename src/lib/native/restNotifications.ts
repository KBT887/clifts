// Native rest-timer notification + iOS ActivityKit Live Activity + Android ongoing chronometer bridge.
// Imported strictly inside native builds (__NATIVE_SHELL__ === true) and unit tests;
// tree-shaken to 0 bytes in Web PWA builds.

import { registerPlugin } from '@capacitor/core'
import {
  REST_ACTION_ADD_15,
  REST_ACTION_NEXT_SET,
  REST_ACTION_TYPE_ID,
  REST_CHANNEL_DONE_ID,
  REST_CHANNEL_LIVE_ID,
  REST_NOTIFICATION_ID,
  buildRestActivityPayload,
  parseRestActionId,
  type RestActionKind,
  type RestActivityPayload,
  type RestPermissionState,
  type RestTimerSyncInput,
} from './restPayload'

export interface NativeRestActionEvent {
  action: RestActionKind
  source: 'notification' | 'live-activity' | 'deep-link'
}

export interface NativeRestTimerDriver {
  platform: 'ios' | 'android'
  ensurePermission: () => Promise<RestPermissionState>
  registerActions: () => Promise<void>
  scheduleRestComplete: (payload: RestActivityPayload) => Promise<void>
  cancelRestComplete: () => Promise<void>
  startOrUpdateLiveActivity: (payload: RestActivityPayload) => Promise<void>
  endLiveActivity: (completed: boolean) => Promise<void>
  addActionListener?: (cb: (event: NativeRestActionEvent) => void) => Promise<() => void>
}

export interface RestTimerLiveNativePlugin {
  isSupported: () => Promise<{ supported: boolean }>
  startOrUpdate: (opts: {
    exerciseName: string
    sessionName: string
    nextSetLabel: string
    durationSeconds: number
    startAtMs: number
    endAtMs: number
  }) => Promise<{ active: boolean }>
  end: (opts: { completed: boolean }) => Promise<void>
  consumePendingAction?: () => Promise<{ action?: string | null }>
  addListener?: (
    eventName: 'restTimerAction',
    listenerFunc: (event: { action?: string }) => void,
  ) => Promise<{ remove: () => Promise<void> }>
}

type ActionHandler = (event: NativeRestActionEvent) => void

let activeDriver: NativeRestTimerDriver | null = null
let driverCleanup: (() => void) | null = null
let permissionCached: RestPermissionState | null = null
let actionsRegistered = false
let lastSyncedSignature: string | null = null
let pendingAction: NativeRestActionEvent | null = null
const actionListeners = new Set<ActionHandler>()

function emitRestAction(event: NativeRestActionEvent): void {
  if (actionListeners.size === 0) {
    pendingAction = event
    return
  }
  for (const fn of actionListeners) {
    try {
      fn(event)
    } catch {
      // Never allow listener errors to break native event delivery.
    }
  }
}

/** Dispatches a raw deep link (`clifts://rest/*`) or native action ID into subscribed live-session handlers. */
export function handleNativeRestUrlOrAction(
  rawActionId?: string | null,
  deepLinkUrl?: string | null,
  source: NativeRestActionEvent['source'] = 'deep-link',
): boolean {
  const action = parseRestActionId(rawActionId, deepLinkUrl)
  if (!action) return false
  emitRestAction({ action, source })
  return true
}

/** Installs or clears the active native rest-timer driver (real Capacitor runtime or unit test double). */
export async function setRestTimerDriver(driver: NativeRestTimerDriver | null): Promise<void> {
  if (driverCleanup) {
    driverCleanup()
    driverCleanup = null
  }
  activeDriver = driver
  permissionCached = null
  actionsRegistered = false
  lastSyncedSignature = null

  if (!driver) return

  try {
    await driver.registerActions()
    actionsRegistered = true
  } catch {
    // Retry lazily on first rest timer start if native bridge was still warming up.
  }

  if (driver.addActionListener) {
    try {
      driverCleanup = await driver.addActionListener((ev) => emitRestAction(ev))
    } catch {
      driverCleanup = null
    }
  }
}

export function getRestTimerDriver(): NativeRestTimerDriver | null {
  return activeDriver
}

/** Resets module-level state for deterministic unit tests. */
export function resetRestNotificationsForTests(): void {
  if (driverCleanup) driverCleanup()
  driverCleanup = null
  activeDriver = null
  permissionCached = null
  actionsRegistered = false
  lastSyncedSignature = null
  pendingAction = null
  actionListeners.clear()
}

/** Subscribes LiveSession to native `+15s` / `Skip` / `Open` actions (replaying any queued cold-wake action). */
export function subscribeNativeRestActions(handler: ActionHandler): () => void {
  actionListeners.add(handler)
  if (pendingAction) {
    const queued = pendingAction
    pendingAction = null
    queueMicrotask(() => {
      if (actionListeners.has(handler)) handler(queued)
    })
  }
  return () => {
    actionListeners.delete(handler)
  }
}

/**
 * Idempotently syncs the OS-scheduled rest-complete alert + iOS Live Activity / Android ongoing chronometer.
 * Deduplicates repeated React renders with identical `(endAt, duration, exercise, nextSet)` signatures.
 */
export async function syncNativeRestTimer(input: RestTimerSyncInput): Promise<boolean> {
  const driver = activeDriver
  if (!driver) return false

  const payload = buildRestActivityPayload(input)
  if (!payload) {
    if (lastSyncedSignature !== null) {
      await cancelNativeRestTimer(false)
    }
    return false
  }

  if (payload.signature === lastSyncedSignature) return true
  lastSyncedSignature = payload.signature

  if (!actionsRegistered) {
    try {
      await driver.registerActions()
      actionsRegistered = true
    } catch {
      // Proceed best-effort even if action registration failed.
    }
  }

  if (permissionCached === null || permissionCached === 'prompt') {
    try {
      permissionCached = await driver.ensurePermission()
    } catch {
      permissionCached = 'denied'
    }
  }

  const tasks: Promise<unknown>[] = [driver.startOrUpdateLiveActivity(payload).catch(() => {})]
  if (permissionCached === 'granted') {
    tasks.push(driver.scheduleRestComplete(payload).catch(() => {}))
  }
  await Promise.all(tasks)
  return true
}

/** Cancels any pending OS rest-complete alert and dismisses the Live Activity / Android ongoing chronometer. */
export async function cancelNativeRestTimer(completed = false): Promise<void> {
  lastSyncedSignature = null
  const driver = activeDriver
  if (!driver) return
  await Promise.all([
    driver.cancelRestComplete().catch(() => {}),
    driver.endLiveActivity(completed).catch(() => {}),
  ])
}

let cachedLivePlugin: RestTimerLiveNativePlugin | null = null
function getRestTimerLivePlugin(): RestTimerLiveNativePlugin {
  if (!cachedLivePlugin) {
    cachedLivePlugin = registerPlugin<RestTimerLiveNativePlugin>('RestTimerLive')
  }
  return cachedLivePlugin
}

/** Creates the live Capacitor driver backed by `@capacitor/local-notifications` + first-party `RestTimerLive`. */
export async function createCapacitorRestTimerDriver(platform: 'ios' | 'android'): Promise<NativeRestTimerDriver> {
  const { LocalNotifications } = await import('@capacitor/local-notifications')
  const livePlugin = getRestTimerLivePlugin()

  const mapPerm = (raw: string | undefined): RestPermissionState =>
    raw === 'granted' ? 'granted' : raw === 'denied' ? 'denied' : 'prompt'

  return {
    platform,
    async ensurePermission(): Promise<RestPermissionState> {
      const cur = await LocalNotifications.checkPermissions()
      if (cur.display === 'granted') return 'granted'
      if (cur.display === 'denied') return 'denied'
      const req = await LocalNotifications.requestPermissions()
      return mapPerm(req.display)
    },
    async registerActions(): Promise<void> {
      await LocalNotifications.registerActionTypes({
        types: [
          {
            id: REST_ACTION_TYPE_ID,
            actions: [
              { id: REST_ACTION_ADD_15, title: '+15s' },
              { id: REST_ACTION_NEXT_SET, title: 'Next set', foreground: true },
            ],
          },
        ],
      })
      if (platform === 'android') {
        await Promise.all([
          LocalNotifications.createChannel({
            id: REST_CHANNEL_DONE_ID,
            name: 'Rest timer alerts',
            description: 'Sounds and vibrates when your rest timer finishes.',
            importance: 4,
            vibration: true,
            visibility: 1,
          }),
          LocalNotifications.createChannel({
            id: REST_CHANNEL_LIVE_ID,
            name: 'Live rest countdown',
            description: 'Silent ongoing countdown notification during rest.',
            importance: 2,
            vibration: false,
            visibility: 1,
          }),
        ])
      }
    },
    async scheduleRestComplete(payload: RestActivityPayload): Promise<void> {
      await LocalNotifications.cancel({ notifications: [{ id: REST_NOTIFICATION_ID }] }).catch(() => {})
      await LocalNotifications.schedule({
        notifications: [
          {
            id: payload.notificationId,
            title: payload.title,
            body: payload.body,
            actionTypeId: REST_ACTION_TYPE_ID,
            channelId: platform === 'android' ? REST_CHANNEL_DONE_ID : undefined,
            schedule: {
              at: new Date(payload.endAtMs),
              allowWhileIdle: true,
            },
            extra: {
              kind: 'rest-complete',
              exerciseName: payload.exerciseName,
              endAtMs: payload.endAtMs,
            },
          },
        ],
      })
    },
    async cancelRestComplete(): Promise<void> {
      await LocalNotifications.cancel({ notifications: [{ id: REST_NOTIFICATION_ID }] }).catch(() => {})
      await LocalNotifications.removeDeliveredNotifications({
        notifications: [{ id: REST_NOTIFICATION_ID, title: '', body: '' }],
      }).catch(() => {})
    },
    async startOrUpdateLiveActivity(payload: RestActivityPayload): Promise<void> {
      await livePlugin.startOrUpdate({
        exerciseName: payload.exerciseName,
        sessionName: payload.sessionName,
        nextSetLabel: payload.nextSetLabel,
        durationSeconds: payload.durationSeconds,
        startAtMs: payload.startAtMs,
        endAtMs: payload.endAtMs,
      })
    },
    async endLiveActivity(completed: boolean): Promise<void> {
      await livePlugin.end({ completed })
    },
    async addActionListener(cb: (event: NativeRestActionEvent) => void): Promise<() => void> {
      const removers: (() => void)[] = []

      const notifHandle = await LocalNotifications.addListener('localNotificationActionPerformed', (ev) => {
        const parsed = parseRestActionId(ev.actionId)
        if (parsed) cb({ action: parsed, source: 'notification' })
      })
      removers.push(() => void notifHandle.remove().catch(() => {}))

      if (livePlugin.addListener) {
        try {
          const liveHandle = await livePlugin.addListener('restTimerAction', (ev) => {
            const parsed = parseRestActionId(ev.action)
            if (parsed) cb({ action: parsed, source: 'live-activity' })
          })
          removers.push(() => void liveHandle.remove().catch(() => {}))
        } catch {
          // Live plugin event listener is optional on unsupported OS versions.
        }
      }

      if (livePlugin.consumePendingAction) {
        try {
          const pending = await livePlugin.consumePendingAction()
          const parsed = parseRestActionId(pending?.action)
          if (parsed) cb({ action: parsed, source: 'live-activity' })
        } catch {
          // Ignore on platforms without queued native actions.
        }
      }

      return () => {
        for (const fn of removers) fn()
      }
    },
  }
}
