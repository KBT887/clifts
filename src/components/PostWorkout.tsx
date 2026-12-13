import { useEffect, useId, useState, type FormEvent } from 'react'
import { version } from '../../package.json'
import { COMMUNITY_URL, GITHUB_URL, hasLink } from '../config/links'
import { countProgressPhotos, exportBackupJson, useLive, type Settings } from '../db'
import { listWorkoutDates } from '../db/history'
import { MESSAGE_MAX, MESSAGE_MIN, pickPostWorkoutSheet, sendFeedback, type FeedbackCategory, type FeedbackResult, type PostWorkoutSheet } from '../lib/feedback'
import { useInstallState } from '../lib/install'
import { detectPlatform, isIosPlatform } from '../lib/platform'
import { Button } from './Button'
import { Segmented } from './Segmented'
import { Sheet } from './Sheet'

const LINK = 'press inline-flex min-h-12 w-full items-center justify-center rounded-xl border-[1.5px] border-line-strong px-4 t-strong hover-surface'

function download(file: File) {
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function BackupSheet({ onSaved, onClose }: { onSaved: (iso: string) => void; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [saved, setSaved] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const photoCount = useLive(countProgressPhotos) ?? 0

  // Build the file up front: Safari only allows share() straight from a tap, with no slow await in between.
  useEffect(() => {
    exportBackupJson()
      .then((blob) => setFile(new File([blob], `clifts-backup-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' })))
      .catch(() => setStatus('The backup could not be prepared. Try again from Settings.'))
  }, [])

  const save = async () => {
    if (!file) return
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] })
      else download(file)
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return // the share sheet was closed: nothing saved
      download(file)
    }
    onSaved(new Date().toISOString())
    setSaved(true)
    setStatus('Backup saved.')
  }

  return (
    <Sheet open onClose={onClose} title="Back up your log">
      <p className="mt-1 t-body text-muted">Your log lives only on this phone. Save a copy to Files, Drive or a message to yourself, so a lost or reset phone does not take it with it.</p>
      {photoCount > 0 && <p className="mt-2 t-small text-muted">Progress photos are not in the backup file. Open each one on the Body tab and use Save to phone to keep a copy.</p>}
      <div className="mt-5 flex flex-col gap-2">
        {saved ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <Button disabled={!file} onClick={() => void save()}>
            Save backup file
          </Button>
        )}
        {!saved && (
          <Button variant="quiet" onClick={onClose}>
            Not now
          </Button>
        )}
      </div>
      {status && (
        <p role="status" className="mt-2 t-small text-muted">
          {status}
        </p>
      )}
    </Sheet>
  )
}

const CATEGORIES: readonly [FeedbackCategory, string][] = [
  ['bug', 'Bug'],
  ['feature', 'Idea'],
  ['lift-request', 'Missing lift'],
]

export function StarSheet({
  open = true,
  intro = "Hope you're enjoying C' Lifts. It is free, with no ads and no account. Star it on GitHub or send feedback below.",
  onClose,
}: {
  open?: boolean
  intro?: string
  onClose: () => void
}) {
  const [category, setCategory] = useState<FeedbackCategory>('bug')
  const [message, setMessage] = useState('')
  const [website, setWebsite] = useState('')
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<FeedbackResult | null>(null)
  const ids = useId()
  const valid = message.trim().length >= MESSAGE_MIN && message.length <= MESSAGE_MAX

  const send = async (e: FormEvent) => {
    e.preventDefault()
    if (!valid || sending) return
    setSending(true)
    const r = await sendFeedback({ category, message, appVersion: version, website })
    setSending(false)
    setResult(r)
    if (r.ok) setMessage('')
  }

  return (
    <Sheet open={open} onClose={onClose} title="Help shape C' Lifts">
      <p className="mt-1 t-body text-muted">{intro}</p>
      {(hasLink(GITHUB_URL) || hasLink(COMMUNITY_URL)) && (
        <div className="mt-4 flex flex-col gap-2">
          {hasLink(GITHUB_URL) && (
            <a className={LINK} href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
              Star C' Lifts on GitHub
            </a>
          )}
          {hasLink(COMMUNITY_URL) && (
            <a className={LINK} href={COMMUNITY_URL} target="_blank" rel="noopener noreferrer">
              Join the community
            </a>
          )}
        </div>
      )}

      <form className="mt-6" onSubmit={(e) => void send(e)} aria-labelledby={`${ids}-h`}>
        <h3 id={`${ids}-h`} className="t-strong">
          Send feedback
        </h3>
        <Segmented label="What is it about?" value={category} options={CATEGORIES} onChange={setCategory} className="mt-2" />
        <label htmlFor={`${ids}-msg`} className="mt-4 block t-strong">
          Your message
        </label>
        <textarea
          id={`${ids}-msg`}
          rows={4}
          maxLength={MESSAGE_MAX}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          aria-describedby={`${ids}-count ${ids}-what`}
          className="mt-1.5 w-full rounded-xl border-[1.5px] border-line-strong bg-surface p-3 t-body"
        />
        <p id={`${ids}-count`} className="mt-1 t-small text-muted">
          {message.length} / {MESSAGE_MAX}
          {message.trim().length < MESSAGE_MIN && ` · at least ${MESSAGE_MIN} characters`}
        </p>
        {/* Honeypot: hidden from people and screen readers; bots that fill every field get a fake success. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label>
            Website
            <input name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
          </label>
        </div>
        <p id={`${ids}-what`} className="mt-3 t-small text-muted">
          Sending leaves this phone. What is sent: your message, its category and the app version. No name, no email.
        </p>
        <Button type="submit" className="mt-3" disabled={!valid || sending}>
          {sending ? 'Sending…' : 'Send'}
        </Button>
        {result && (
          <p role="status" className="mt-2 t-small text-muted">
            {result.text}
          </p>
        )}
      </form>
    </Sheet>
  )
}

/**
 * At most one calm sheet right after a finished workout (never during a session or on a cold load).
 * `settings` must be read fresh from the database after the finish.
 */
export default function PostWorkout({ settings, onChange, onDone }: { settings: Settings; onChange: (patch: Partial<Settings>) => void; onDone: () => void }) {
  const { installed } = useInstallState()
  const [kind, setKind] = useState<PostWorkoutSheet>(null)

  useEffect(() => {
    let live = true
    void (async () => {
      const dates = settings.lastBackupAt ? [] : await listWorkoutDates().catch(() => [])
      const platform = detectPlatform(navigator.userAgent, navigator.maxTouchPoints)
      const next = pickPostWorkoutSheet({
        ...settings,
        firstWorkoutAt: dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : null,
        // Same rule as InstallGuide's Today card: an uninstalled iPhone tab that never backed up gets that card instead.
        iosTabOwnsBackup: !installed && !settings.lastBackupAt && isIosPlatform(platform), // same test as InstallGuide's iPhone-tab offer
        now: Date.now(),
      })
      if (!live) return
      if (next) setKind(next)
      else onDone()
    })()
    return () => {
      live = false
    }
    // Decided once per finish; App remounts this component for the next one.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (kind === 'backup') return <BackupSheet onSaved={(iso) => onChange({ lastBackupAt: iso })} onClose={onDone} />
  if (kind === 'star')
    return (
      <StarSheet
        intro="A few workouts in — hope you're enjoying C' Lifts. It is free, with no ads and no account. Star it on GitHub or send feedback below."
        onClose={() => {
          onChange({ starPromptDismissedAt: new Date().toISOString() })
          onDone()
        }}
      />
    )
  return null
}
