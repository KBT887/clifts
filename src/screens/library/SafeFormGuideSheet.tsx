import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import '../../styles/v32-progress.css'
import type { FormGuideSheetProps } from './FormGuideSheet'

const FormGuideSheet = lazy(() => import('./FormGuideSheet'))

/** Loading, offline and error copy for the Form Guide, always with a way out. */
export function FormGuideNotice({
  title,
  message,
  busy = false,
  onClose,
  onRetry,
}: {
  title: string
  message: string
  busy?: boolean
  onClose: () => void
  onRetry?: () => void
}) {
  return (
    <div className="fg-notice" role={busy ? 'status' : 'alert'} data-testid={busy ? 'fg-loading' : 'fg-error'}>
      {busy && <span className="fg-spinner" aria-hidden="true" />}
      <h2 className="fg-notice-title">{title}</h2>
      <p className="fg-notice-msg">{message}</p>
      <div className="fg-notice-actions">
        {onRetry && (
          <button type="button" data-testid="fg-retry" onClick={onRetry} className="press fg-notice-btn">
            Try again
          </button>
        )}
        <button type="button" data-testid="fg-notice-close" onClick={onClose} className="press fg-notice-btn fg-notice-primary">
          Close
        </button>
      </div>
    </div>
  )
}

/** Stand-in modal shown while the guide's code loads, or after it failed. */
function NoticeDialog({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (!d.open) d.showModal()
    d.focus({ preventScroll: true })
    return () => {
      if (d.open) d.close()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      aria-label={label}
      className="fg-dialog fg-dialog-notice"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClose={(e) => {
        if (e.target === e.currentTarget && !e.currentTarget.open) onClose()
      }}
    >
      {children}
    </dialog>
  )
}

class FormGuideBoundary extends Component<{ liftName: string; onClose: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    const { liftName, onClose } = this.props
    return (
      <NoticeDialog label={`${liftName} 3D Form Guide`} onClose={onClose}>
        <FormGuideNotice
          title="Form guide unavailable"
          message={typeof navigator !== 'undefined' && navigator.onLine === false ? 'It needs a connection the first time it opens. Your workout is safe.' : 'The form guide could not open. Your workout is safe.'}
          onClose={onClose}
        />
      </NoticeDialog>
    )
  }
}

/**
 * The lazy 3D Form Guide behind its own error boundary and a loading stand-in, so a failed chunk or a
 * render fault closes only the guide, never the app. Returns focus to the control that opened it.
 */
export function SafeFormGuideSheet(props: FormGuideSheetProps) {
  const [opener] = useState<HTMLElement | null>(() => (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null))
  useEffect(
    () => () => {
      // Wait a frame: the guide's own modal closes in this same commit and the opener is inert until it has.
      if (!opener || typeof requestAnimationFrame === 'undefined') return
      requestAnimationFrame(() => {
        if (opener.isConnected && !opener.closest('[inert]')) opener.focus({ preventScroll: true })
      })
    },
    [opener],
  )
  return (
    <FormGuideBoundary liftName={props.liftName} onClose={props.onClose}>
      <Suspense
        fallback={
          <NoticeDialog label={`${props.liftName} 3D Form Guide`} onClose={props.onClose}>
            <FormGuideNotice busy title="Loading form guide" message={props.liftName} onClose={props.onClose} />
          </NoticeDialog>
        }
      >
        <FormGuideSheet {...props} />
      </Suspense>
    </FormGuideBoundary>
  )
}
