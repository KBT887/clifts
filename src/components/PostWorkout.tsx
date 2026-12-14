import { useEffect, useId, useState, type FormEvent } from 'react'
import { version } from '../../package.json'
import { COMMUNITY_URL, GITHUB_URL, hasLink } from '../config/links'
import { countProgressPhotos, useLive, type Settings } from '../db'
import { listWorkoutDates } from '../db/history'
import {
  buildBackupFile,
  deliverBackupFile,
  getLinkedSyncFile,
  isSyncReminderDue,
  readBackupSyncPref,
  supportsFileSystemSync,
  syncNowToLinkedFile,
} from '../lib/backupSync'
import { MESSAGE_MAX, MESSAGE_MIN, pickPostWorkoutSheet, sendFeedback, type FeedbackCategory, type FeedbackResult, type PostWorkoutSheet } from '../lib/feedback'
import { useInstallState } from '../lib/install'
import { isNativeApp } from '../lib/native/bridge'
import { detectPlatform, isIosPlatform } from '../lib/platform'
import { Button } from './Button'
import { Segmented } from './Segmented'
import { Sheet } from './Sheet'

const LINK = 'press inline-flex min-h-12 w-full items-center justify-center rounded-xl border-[1.5px] border-line-strong px-4 t-strong hover-surface'

function BackupSheet({
  linkedFileName,
  onSaved,
  onClose,
}: {
  linkedFileName?: string | null
  onSaved: (iso: string) => void
  onClose: () => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const photoCount = useLive(countProgressPhotos) ?? 0
  const includePhotos = readBackupSyncPref().includePhotos

  // Build the file up front when sharing/downloading: Safari only allows share() straight from a tap.
  useEffect(() => {
    if (linkedFileName) return
    buildBackupFile(includePhotos)
      .then((res) => setFile(res.file))
      .catch(() => setStatus('The backup could not be prepared. Try again from Settings.'))
  }, [includePhotos, linkedFileName])

  const save = async () => {
    if (linkedFileName) {
      setBusy(true)
      const res = await syncNowToLinkedFile({ includePhotos, requestPermission: true })
      setBusy(false)
      if (!res.ok) return setStatus(res.message)
      onSaved(res.exportedAt)
      setSaved(true)
      return setStatus(`Synced to ${res.fileName}.`)
    }
    if (!file || (await deliverBackupFile(file)) === 'cancelled') return
    onSaved(new Date().toISOString())
    setSaved(true)
    setStatus('Backup saved.')
  }

  return (
    <Sheet open onClose={onClose} title="Back up your log">
      <p className="mt-1 t-body text-muted">
        {linkedFileName
          ? `Tap below to sync your latest workout to ${linkedFileName}.`
          : 'Your log lives only on this phone. Save a copy to iCloud Drive, Files, or Google Drive so a lost or reset phone does not take it with it.'}
      </p>
      {photoCount > 0 && includePhotos && (
        <p className="mt-2 t-small text-muted">
          Includes your {photoCount} progress {photoCount === 1 ? 'photo' : 'photos'} in one compressed ZIP.
        </p>
      )}
      <div className="mt-5 flex flex-col gap-2">
        {saved ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <Button disabled={linkedFileName ? busy : !file} onClick={() => void save()}>
            {linkedFileName ? `Sync to ${linkedFileName}` : 'Save backup file'}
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
  const { installed: pwaInstalled } = useInstallState()
  const installed = pwaInstalled || isNativeApp()
  const [kind, setKind] = useState<PostWorkoutSheet>(null)
  const [linkedFileName, setLinkedFileName] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    void (async () => {
      const syncPref = readBackupSyncPref()
      let lastBackupAt = settings.lastBackupAt

      // Opt-in automatic sync to a linked File System Access file (iCloud Drive / Google Drive / OneDrive).
      if (syncPref.autoSync && supportsFileSystemSync()) {
        const linked = await getLinkedSyncFile().catch(() => null)
        if (!live) return
        if (linked) {
          const res = await syncNowToLinkedFile({ includePhotos: syncPref.includePhotos, requestPermission: false })
          if (!live) return
          if (res.ok) {
            lastBackupAt = res.exportedAt
            onChange({ lastBackupAt })
          } else if (res.needsPermission) {
            setLinkedFileName(linked.fileName)
            return setKind('backup')
          }
        }
      }

      const dates = lastBackupAt ? [] : await listWorkoutDates().catch(() => [])
      const firstWorkoutAt = dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : null
      const iosTabOwnsBackup = !installed && !lastBackupAt && isIosPlatform(detectPlatform(navigator.userAgent, navigator.maxTouchPoints))
      const now = Date.now()
      const next: PostWorkoutSheet =
        syncPref.reminder === 'every_4'
          ? pickPostWorkoutSheet({ ...settings, lastBackupAt, firstWorkoutAt, iosTabOwnsBackup, now })
          : !iosTabOwnsBackup && isSyncReminderDue({ reminder: syncPref.reminder, completedWorkoutsCount: settings.completedWorkoutsCount, lastBackupAt, firstWorkoutAt, now })
            ? 'backup'
            : settings.completedWorkoutsCount >= 3 && !settings.starPromptDismissedAt
              ? 'star'
              : null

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

  if (kind === 'backup') return <BackupSheet linkedFileName={linkedFileName} onSaved={(iso) => onChange({ lastBackupAt: iso })} onClose={onDone} />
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
