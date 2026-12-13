import { Component, type ErrorInfo, type ReactNode } from 'react'
import { version } from '../../package.json'
import { Button } from './Button'
import { buildCrashLog } from './crashLog'

function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

interface State {
  error: Error | null
  stack: string | null
  note: string
}

/** Top-level boundary. Catches render faults and never touches IndexedDB, so the log is still there after a reload. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null, stack: null, note: '' }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  componentDidCatch(_error: Error, info: ErrorInfo) {
    this.setState({ stack: info.componentStack ?? null })
  }

  private backup = async () => {
    try {
      const { exportBackupJson } = await import('../db/backup')
      saveFile(await exportBackupJson(), `clifts-emergency-backup-${new Date().toISOString().slice(0, 10)}.json`)
      this.setState({ note: 'Backup downloaded.' })
    } catch {
      this.setState({ note: 'The backup could not be made. Your data is still on this device; reload and try Settings > Export backup.' })
    }
  }

  private copyLog = async () => {
    const text = buildCrashLog(this.state.error, this.state.stack, version, navigator.userAgent)
    try {
      await navigator.clipboard.writeText(text)
      this.setState({ note: 'Crash log copied.' })
    } catch {
      this.setState({ note: 'Could not copy. Nothing was sent anywhere.' })
    }
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <main role="alert" className="flex min-h-[var(--app-h)] flex-col justify-center bg-canvas px-6 py-10 text-ink">
        <div className="mx-auto flex w-full max-w-md flex-col gap-3">
          <h1 className="t-title">Something went wrong</h1>
          <p className="t-body text-muted">
            C' Lifts hit a problem and stopped. Your workouts are safe: nothing was changed or deleted. You can save a backup first, then reload.
          </p>
          <div className="mt-3 flex flex-col gap-2">
            <Button onClick={this.backup}>Export Emergency JSON Backup</Button>
            <Button variant="secondary" onClick={this.copyLog}>
              Copy Sanitized Crash Log
            </Button>
            <Button variant="quiet" onClick={() => location.reload()}>
              Reload
            </Button>
          </div>
          <p className="t-small text-muted" aria-live="polite">
            {this.state.note}
          </p>
        </div>
      </main>
    )
  }
}
