import { useSyncExternalStore } from 'react'

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export interface InstallState {
  installed: boolean
  promptEvent: BeforeInstallPromptEvent | null
}

function isStandalone(): boolean {
  return matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

let state: InstallState = { installed: isStandalone(), promptEvent: null }
const listeners = new Set<() => void>()
const set = (next: Partial<InstallState>) => {
  state = { ...state, ...next }
  listeners.forEach((l) => l())
}

// Listen at import time: Chromium can fire beforeinstallprompt before React mounts.
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  set({ promptEvent: e as BeforeInstallPromptEvent })
})
window.addEventListener('appinstalled', () => set({ installed: true, promptEvent: null }))

export function useInstallState(): InstallState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

export async function promptInstall(): Promise<void> {
  const e = state.promptEvent
  if (!e) return
  await e.prompt()
  const { outcome } = await e.userChoice
  // The event can only be used once either way.
  set({ promptEvent: null, installed: outcome === 'accepted' })
}
