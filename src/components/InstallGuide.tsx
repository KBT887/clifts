import { useState, type ReactNode } from 'react'
import { exportBackupJson } from '../db/backup'
import { promptInstall, useInstallState } from '../lib/install'
import { detectPlatform, isIosPlatform, type InstallPlatform } from '../lib/platform'
import { Button } from './Button'

const IN_APP = "This app's built-in browser can't install C' Lifts, and data saved here would not carry over."

/** One true line per browser kind (spec §11.3). Only `ios-safari` gets Safari's numbered steps, below. */
const INSTALL_LINE: Record<Exclude<InstallPlatform, 'ios-safari'>, string> = {
  'ios-other': "Tap Share in this browser's address bar or menu, then Add to Home Screen, then Add. If Add to Home Screen isn't there, open this page in Safari and add it from there.",
  'ios-inapp': `${IN_APP} Open its ••• or Share menu, choose Open in Safari, then add C' Lifts to your Home Screen from there.`,
  'android-chrome': "Open the ⋮ menu, tap Add to Home screen or Install app, then Install. Inside another app, choose Open in Chrome first.",
  'android-samsung': "Tap the install icon in the address bar if it shows. Otherwise open the ☰ menu, tap Add page to, then Home screen.",
  'android-firefox': "Open the ⋮ menu and tap Install or Add to Home screen. C' Lifts then works offline and opens like an app.",
  'android-inapp': `${IN_APP} Open its ⋮ or ••• menu, choose Open in browser or Open in Chrome, then install from there.`,
  'desktop-chromium': "Click the install icon at the right of the address bar, or open the browser menu and choose Install. C' Lifts then opens in its own window and works offline.",
  'desktop-safari': "In the menu bar, choose File > Add to Dock (macOS Sonoma or later). C' Lifts then opens in its own window.",
  'desktop-firefox': "Firefox can't install C' Lifts as an app on most computers, so it works right here in this tab. On Windows, newer Firefox versions may offer Add to taskbar in the address bar.",
  // True in every browser: the fallback for anything not positively recognised.
  unknown: "Open your browser's menu and look for Add to Home Screen or Install. If you can't find it, C' Lifts still works in this tab.",
}

const ShareIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-label="Share" role="img" className="inline-block align-[-3px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3V15M7.5 7.5L12 3L16.5 7.5" />
    <path d="M8 10H6C5.4 10 5 10.4 5 11V20C5 20.6 5.4 21 6 21H18C18.6 21 19 20.6 19 20V11C19 10.4 18.6 10 18 10H16" />
  </svg>
)

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="satin-card mt-4 divide-y divide-line rounded-2xl border border-line bg-surface px-4">
      {items.map((item, i) => (
        <li key={i} className="flex items-start gap-3.5 py-3.5 t-body">
          <span
            aria-hidden="true"
            className="install-step-badge grid size-8 shrink-0 place-items-center rounded-full text-[12.5px] leading-none font-extrabold tracking-tight"
          >
            {String(i + 1).padStart(2, '0')}
          </span>
          <span className="min-w-0 flex-1 pt-1">{item}</span>
        </li>
      ))}
    </ol>
  )
}

function downloadBackup(blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `clifts-backup-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * How to put C' Lifts on the Home Screen, for the browser in hand.
 * `card` is the dismissible Today card (hidden once installed); `sheet` is the Settings view.
 * On an uninstalled iOS Safari tab with logged workouts, never pitch install as a remedy (the Home Screen
 * app has separate storage and opens empty); offer a 1-tap backup file right after Workout #1 instead.
 */
export function InstallGuide({
  variant,
  dismissed = false,
  completedWorkouts = 0,
  lastBackupAt = null,
  onDismiss,
  onBackupSaved,
}: {
  variant: 'card' | 'sheet'
  dismissed?: boolean
  completedWorkouts?: number
  lastBackupAt?: string | null
  onDismiss?: () => void
  onBackupSaved?: (iso: string) => void
}) {
  const { installed, promptEvent } = useInstallState()
  const [backupMessage, setBackupMessage] = useState<string | null>(null)
  if (installed) return variant === 'card' ? null : <p className="mt-3 t-body text-muted">C' Lifts is already installed on this device.</p>

  const platform = detectPlatform(navigator.userAgent, navigator.maxTouchPoints)
  const isIosTab = isIosPlatform(platform)

  if (isIosTab && completedWorkouts > 0) {
    if (variant === 'sheet') {
      return (
        <p className="mt-3 t-body text-muted">
          You already have logged workouts in this browser tab. Adding to the Home Screen opens a separate empty app — export a backup in Settings first, then import it after you install.
        </p>
      )
    }
    if (lastBackupAt) return null
    const saveBackup = async () => {
      try {
        downloadBackup(await exportBackupJson())
        const iso = new Date().toISOString()
        setBackupMessage('Backup saved.')
        onBackupSaved?.(iso)
      } catch (e) {
        setBackupMessage(e instanceof Error ? e.message : 'Backup could not be saved.')
      }
    }
    return (
      <section aria-labelledby="ios-backup-title" className="mt-8 rounded-xl border-[1.5px] border-line-strong bg-surface p-4">
        <h2 id="ios-backup-title" className="t-title">
          Back up your log
        </h2>
        <p className="mt-1 t-body text-muted">
          Safari can clear tab storage after 7 days without a visit. Save a backup file now — adding to the Home Screen starts a separate empty log.
        </p>
        <Button className="mt-4" onClick={() => void saveBackup()}>
          Save backup file
        </Button>
        {backupMessage && (
          <p role="status" className="mt-2 t-small text-muted">
            {backupMessage}
          </p>
        )}
      </section>
    )
  }

  if (variant === 'card' && dismissed) return null

  let body: ReactNode
  if (promptEvent) {
    body = variant === 'sheet' ? (
      <div className="satin-card mt-4 rounded-2xl border border-line bg-surface p-4">
        <div className="flex items-start gap-3.5">
          <span
            aria-hidden="true"
            className="install-step-badge grid size-8 shrink-0 place-items-center rounded-full text-[12.5px] leading-none font-extrabold tracking-tight"
          >
            01
          </span>
          <p className="min-w-0 flex-1 pt-0.5 t-body text-muted">
            Works offline and opens like an app. Your log stays on this device.
          </p>
        </div>
        <Button className="mt-4" onClick={() => void promptInstall()}>
          Install C&apos; Lifts
        </Button>
      </div>
    ) : (
      <>
        <p className="mt-1 t-body text-muted">Works offline and opens like an app. Your log stays on this device.</p>
        <Button className="mt-4" onClick={() => void promptInstall()}>
          Install C&apos; Lifts
        </Button>
      </>
    )
  } else if (platform === 'ios-safari') {
    body = (
      <>
        <p className="mt-1 t-body text-muted">On iPhone and iPad, Safari keeps tab data apart from Home Screen apps. Install before you log.</p>
        <Steps
          items={[
            <>
              Tap <strong>Share</strong> <ShareIcon />. If you don't see it, tap <strong>•••</strong> first.
            </>,
            <>
              Scroll down and tap <strong>Add to Home Screen</strong>.
            </>,
            <>
              Keep <strong>Open as Web App</strong> switched on.
            </>,
            <>
              Tap <strong>Add</strong>.
            </>,
          ]}
        />
      </>
    )
  } else if (variant === 'sheet') {
    body = (
      <div className="satin-card mt-4 flex items-start gap-3.5 rounded-2xl border border-line bg-surface p-4">
        <span
          aria-hidden="true"
          className="install-step-badge grid size-8 shrink-0 place-items-center rounded-full text-[12.5px] leading-none font-extrabold tracking-tight"
        >
          01
        </span>
        <p className="min-w-0 flex-1 pt-0.5 t-body text-ink">{INSTALL_LINE[platform]}</p>
      </div>
    )
  } else {
    body = <p className="mt-1 t-body text-muted">{INSTALL_LINE[platform]}</p>
  }

  if (variant === 'sheet') return <div className="mt-1">{body}</div>
  return (
    <section aria-labelledby="install-title" className="mt-8 rounded-xl border border-line bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <h2 id="install-title" className="pt-1 t-title">
          Install on your phone
        </h2>
        <button type="button" onClick={onDismiss} className="hover-dim -mt-2 -mr-2 min-h-12 shrink-0 rounded-xl px-3 t-strong text-muted">
          Not now
        </button>
      </div>
      {body}
    </section>
  )
}
