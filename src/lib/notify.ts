/** Opt-in OS notifications. Local only: no server, no push subscription, no account. */
import type { Nudge } from './nudges'

export const notificationsSupported = (): boolean =>
  typeof window !== 'undefined' && 'Notification' in window && typeof navigator !== 'undefined' && 'serviceWorker' in navigator

export function notificationPermission(): NotificationPermission | 'unavailable' {
  if (!notificationsSupported()) return 'unavailable'
  return Notification.permission
}

/** Ask once, inside a click. True only when granted. iOS needs the app on the Home Screen first. */
export async function askForNotifications(): Promise<boolean> {
  if (!notificationsSupported()) return false
  try {
    if (Notification.permission === 'granted') return true
    if (Notification.permission === 'denied') return false
    return (await Notification.requestPermission()) === 'granted'
  } catch {
    return false
  }
}

/**
 * Shows one note through the service worker where there is one, so it still lands when the tab
 * is in the background. One tag for every note, so a second replaces the first instead of stacking.
 */
export async function showNudgeNotification(n: Nudge): Promise<boolean> {
  if (notificationPermission() !== 'granted') return false
  const title = "C' Lifts"
  const options: NotificationOptions = {
    body: n.notify,
    tag: 'clifts-note',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    data: { url: '/' },
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration()
    if (reg?.showNotification) {
      await reg.showNotification(title, options)
      return true
    }
    new Notification(title, options)
    return true
  } catch {
    return false
  }
}
