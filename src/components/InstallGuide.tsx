import type { ReactNode } from 'react'
import { promptInstall, useInstallState } from '../lib/install'
import { detectPlatform } from '../lib/platform'
import { Button } from './Button'

const ShareIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-label="Share" role="img" className="inline-block align-[-3px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3V15M7.5 7.5L12 3L16.5 7.5" />
    <path d="M8 10H6C5.4 10 5 10.4 5 11V20C5 20.6 5.4 21 6 21H18C18.6 21 19 20.6 19 20V11C19 10.4 18.6 10 18 10H16" />
  </svg>
)

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="mt-3 flex flex-col gap-3">
      {items.map((item, i) => (
        <li key={i} className="flex gap-3 t-body">
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 t-small font-bold">{i + 1}</span>
          <span className="pt-px">{item}</span>
        </li>
      ))}
    </ol>
  )
}

/**
 * How to put C' Lifts on the Home Screen, for the browser in hand.
 * `card` is the dismissible Today card (hidden once installed); `sheet` is the Settings view.
 */
export function InstallGuide({ variant, onDismiss }: { variant: 'card' | 'sheet'; onDismiss?: () => void }) {
  const { installed, promptEvent } = useInstallState()
  if (installed) return variant === 'card' ? null : <p className="mt-3 t-body text-muted">C' Lifts is already installed on this device.</p>

  const platform = detectPlatform(navigator.userAgent, navigator.maxTouchPoints)
  let body: ReactNode
  if (promptEvent) {
    body = (
      <>
        <p className="mt-1 t-body text-muted">Works offline and opens like an app. Your log stays on this device.</p>
        <Button className="mt-4" onClick={() => void promptInstall()}>
          Install C' Lifts
        </Button>
      </>
    )
  } else if (platform === 'ios-inapp') {
    body = (
      <p className="mt-1 t-body text-muted">
        This app browser cannot install C' Lifts. Open the menu, choose Open in Safari, then add C' Lifts to your Home Screen from there. Data saved here would not carry over.
      </p>
    )
  } else if (platform === 'ios-safari') {
    body = (
      <>
        <p className="mt-1 t-body text-muted">On iPhone and iPad, Safari keeps tab data apart from Home Screen apps. Install before you log.</p>
        <Steps
          items={[
            <>
              Tap <strong>Share</strong> <ShareIcon /> in the toolbar.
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
  } else {
    body = <p className="mt-1 t-body text-muted">Open your browser menu and choose Install app or Add to Home screen. C' Lifts then works offline and opens like an app.</p>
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
