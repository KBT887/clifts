import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { GITHUB_URL, hasLink } from '../config/links'
import { BODY_FIGURE_OPTIONS } from '../data/bodyart'
import { countProgressPhotos, exportBackupJson, exportCsv, importBackupJson, useLive, wipeAllData, type Settings } from '../db'
import { COACH_CHOICE_OPTIONS } from '../lib/coach'
import { cleanFirstName, MAX_NAME } from '../lib/encourage'
import { canStore, formatMb, readStorageHealth, type StorageHealth } from '../lib/storageHealth'
import { THEME_KEY } from '../lib/theme'
import notices from '../../THIRD_PARTY_NOTICES.md?raw'
import { Button } from './Button'
import { InstallGuide } from './InstallGuide'
import { LegalLinks } from './Legal'
import { Segmented } from './Segmented'
import { Sheet } from './Sheet'
import { Toggle } from './Toggle'

const ImportSheet = lazy(() => import('../screens/import/ImportSheet').then((m) => ({ default: m.ImportSheet })))
const StarSheet = lazy(() => import('./PostWorkout').then((m) => ({ default: m.StarSheet })))
const NotesPanel = lazy(() => import('./NotesPanel').then((m) => ({ default: m.NotesPanel })))
const AccountSheet = lazy(() =>
  import('../online/AccountSheet')
    .then((m) => ({ default: m.AccountSheet }))
    .catch(() => ({
      default: ({ open, onClose }: { open: boolean; onClose: () => void }) => (
        <Sheet open={open} onClose={onClose} title="Account & sync">
          <p className="mt-2 t-body text-muted">Connect to the internet to sign in or manage cloud sync. Your local workouts stay saved offline.</p>
        </Sheet>
      ),
    })),
)

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6 border-t border-line pt-4">
      <h3 className="t-title">{title}</h3>
      {children}
    </section>
  )
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// The licence block of the notice file, so the app shows the same text the repo ships.
const BODY_ART_LICENSE = notices.split('```')[1].trim()

const today = () => new Date().toISOString().slice(0, 10)

export function SettingsSheet({
  open,
  onClose,
  settings,
  onChange,
  requireLegal,
  pendingProfileHandle = '',
  onOpenFeed,
}: {
  open: boolean
  onClose: () => void
  settings: Settings
  onChange: (patch: Partial<Settings>) => void
  /** Runs `action` now if the clickwrap is accepted, otherwise after the user accepts it. */
  requireLegal: (action: () => void) => void
  pendingProfileHandle?: string
  onOpenFeed?: (handle?: string) => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [installOpen, setInstallOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState<boolean | null>(null) // null until first opened, so PostWorkout stays lazy
  const [csvOpen, setCsvOpen] = useState<boolean | null>(null) // null until first opened, so the chunk loads on demand
  const [accountOpen, setAccountOpen] = useState<boolean | null>(null) // null until first opened, so assets/online-* never loads offline
  const [handleDismissed, setHandleDismissed] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const [storageHealth, setStorageHealth] = useState<StorageHealth | null>(null)
  const photoCount = useLive(countProgressPhotos) ?? 0
  const autoOpenAccount = open && Boolean(pendingProfileHandle) && !handleDismissed
  const showAccount = accountOpen === true || autoOpenAccount

  useEffect(() => {
    if (!open) return
    void readStorageHealth().then(setStorageHealth).catch(() => {})
  }, [open])

  async function run(task: () => Promise<void>) {
    setMessage(null)
    try {
      await task()
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Something went wrong. Nothing was changed.')
    }
  }

  const exportJson = () =>
    run(async () => {
      download(await exportBackupJson(), `clifts-backup-${today()}.json`)
      onChange({ lastBackupAt: new Date().toISOString() })
      setMessage('Backup saved.')
    })

  const exportSets = () =>
    run(async () => {
      download(await exportCsv(), `clifts-sets-${today()}.csv`)
      setMessage('CSV saved.')
    })

  const onFile = (file: File | undefined) => {
    if (!file) return
    void run(async () => {
      try {
        if (!(await canStore(file.size * 3))) {
          throw new Error('This phone is too low on storage space to restore that backup. Free up space and try again.')
        }
        await importBackupJson(file)
      } finally {
        if (fileRef.current) fileRef.current.value = ''
      }
      location.reload()
    })
  }

  const wipe = () =>
    run(async () => {
      await wipeAllData()
      localStorage.removeItem(THEME_KEY)
      location.reload()
    })

  return (
    <>
      <Sheet open={open} onClose={onClose} title="Settings">
        {storageHealth?.level === 'critical' && storageHealth.free !== null && (
          <p role="status" className="mb-4 rounded-xl border border-line-strong bg-surface px-3.5 py-2.5 t-small text-muted">
            This phone is low on space for C&apos; Lifts ({formatMb(storageHealth.free)} left). Photos take the most room. Export a backup to keep everything safe.
          </p>
        )}
        <Segmented
          label="Theme"
          value={settings.theme}
          options={[
            ['dark', 'Dark'],
            ['light', 'Light'],
            ['system', 'System'],
          ]}
          onChange={(theme) => onChange({ theme })}
        />
        <Segmented
          label="Units"
          value={settings.unitSystem}
          options={[
            ['lb', 'lb'],
            ['kg', 'kg'],
          ]}
          onChange={(unitSystem) => onChange({ unitSystem })}
        />
        <Segmented
          label="Body map"
          value={settings.bodyFigure ?? 'mixed'}
          options={BODY_FIGURE_OPTIONS}
          onChange={(bodyFigure) => onChange({ bodyFigure })}
        />
        <Segmented
          label="Coach"
          value={settings.coachChoice ?? 'both'}
          options={COACH_CHOICE_OPTIONS}
          onChange={(coachChoice) => onChange({ coachChoice })}
        />
        <div className="mt-4 flex min-h-12 items-center justify-between gap-3">
          <span id="settings-show-coach-label" className="t-strong">
            Show the coach
          </span>
          <Toggle id="settings-show-coach-label" checked={settings.showCoach !== false} onChange={() => onChange({ showCoach: settings.showCoach === false })} />
        </div>

        <div className="mt-5">
          <label htmlFor="first-name" className="block t-strong">
            Your first name
          </label>
          <input
            id="first-name"
            key={settings.firstName ?? ''}
            defaultValue={settings.firstName ?? ''}
            maxLength={MAX_NAME}
            autoComplete="given-name"
            enterKeyHint="done"
            onBlur={(e) => {
              const firstName = cleanFirstName(e.target.value)
              if (firstName !== (settings.firstName ?? '')) onChange({ firstName })
            }}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className="mt-1.5 h-12 w-full rounded-xl border-[1.5px] border-line-strong bg-surface px-3 t-body"
          />
          <p className="mt-1.5 t-small text-muted">Only used for encouragement. It stays on this phone.</p>
        </div>

        <Section title="Notes">
          <div className="mt-3">
            {open && (
              <Suspense fallback={null}>
                <NotesPanel settings={settings} onChange={onChange} />
              </Suspense>
            )}
          </div>
        </Section>

        <Section title="Account & sync">
          <p className="mt-1 t-small text-muted">
            {settings.cloudSyncEnabled
              ? 'Cloud sync is enabled. Manage your @username, privacy, Founding status, or sync status.'
              : 'Optional @username account, multi-device cloud sync, and Founding #1–#10,000 status. Offline lifting stays free forever.'}
          </p>
          <Button variant="secondary" className="mt-3" onClick={() => setAccountOpen(true)}>
            {settings.cloudSyncEnabled ? 'Manage account & sync' : 'Set up account & sync'}
          </Button>
        </Section>

        <Section title="Your data">
          <p className="mt-1 t-small text-muted">Everything lives on this device. Keep a backup somewhere safe.</p>
          {photoCount > 0 && (
            <p className="mt-1 t-small text-muted">Progress photos are not in the backup file. Open each one on the Body tab and use Save to phone to keep a copy.</p>
          )}
          <div className="mt-3 flex flex-col gap-2">
            <Button variant="secondary" onClick={() => void exportJson()}>
              Export backup
            </Button>
            <Button variant="secondary" onClick={() => requireLegal(() => fileRef.current?.click())}>
              Import backup
            </Button>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden data-testid="import-file" onChange={(e) => onFile(e.target.files?.[0])} />
            <Button variant="secondary" onClick={() => requireLegal(() => setCsvOpen(true))}>
              Import Strong or Hevy CSV
            </Button>
            <Button variant="secondary" onClick={() => void exportSets()}>
              Export CSV
            </Button>
          </div>
          {message && (
            <p role="status" className="mt-3 t-body">
              {message}
            </p>
          )}

          {!deleting ? (
            <Button variant="secondary" className="mt-4" onClick={() => setDeleting(true)}>
              Delete all data
            </Button>
          ) : (
            <div className="mt-4 rounded-xl border-[1.5px] border-line-strong p-3">
              <label htmlFor="confirm-delete" className="t-strong">
                Type DELETE to erase every workout and setting on this device. This cannot be undone.
              </label>
              <input
                id="confirm-delete"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                className="mt-3 h-12 w-full rounded-xl border-[1.5px] border-line-strong bg-canvas px-3 t-body"
              />
              <div className="mt-3 flex flex-col gap-2">
                <Button disabled={confirmText !== 'DELETE'} onClick={() => void wipe()}>
                  Delete everything
                </Button>
                <Button
                  variant="quiet"
                  onClick={() => {
                    setDeleting(false)
                    setConfirmText('')
                  }}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </Section>

        <Section title="Feedback">
          <p className="mt-1 t-small text-muted">Hope you're enjoying C' Lifts. Share an idea, report a bug, or star the repo on GitHub.</p>
          <div className="mt-3 flex flex-col gap-2">
            <Button variant="secondary" onClick={() => setFeedbackOpen(true)}>
              Send feedback
            </Button>
            {hasLink(GITHUB_URL) && (
              <a
                href={GITHUB_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="press hover-surface inline-flex min-h-12 w-full items-center justify-center rounded-xl border-[1.5px] border-line-strong px-4 t-strong"
              >
                Star C' Lifts on GitHub
              </a>
            )}
          </div>
        </Section>

        <Section title="Install on your phone">
          <Button variant="secondary" className="mt-3" onClick={() => setInstallOpen(true)}>
            Show install steps
          </Button>
        </Section>

        <Section title="Legal">
          <div className="mt-3">
            <LegalLinks />
          </div>
        </Section>

        <Section title="About">
          <p className="mt-1 t-body text-muted">C' Lifts by KB. Free, open source, offline, no account.</p>
          <p className="mt-2 t-body text-muted">
            Licensed under the GNU Affero General Public License, version 3 (AGPL-3.0). You may study, share and change the source under that licence; there is no warranty.
          </p>
          {hasLink(GITHUB_URL) && (
            <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className="press hover-dim mt-2 flex min-h-12 items-center t-strong underline underline-offset-2">
              Source code
            </a>
          )}
          <p className="mt-2 t-body text-muted">Inspired by GymMane by InlitX.</p>
          <p className="mt-2 t-body text-muted">Typeface: Archivo by Omnibus-Type, licensed under the SIL Open Font License 1.1.</p>
          <p className="mt-2 t-body text-muted">Body illustrations: react-native-body-highlighter by ELABBASSI Hicham, licensed under the MIT License.</p>
          <details className="mt-2">
            <summary className="press hover-dim flex min-h-12 cursor-pointer items-center t-strong">MIT License text</summary>
            <pre className="mt-1 whitespace-pre-wrap font-sans t-small text-muted">{BODY_ART_LICENSE}</pre>
          </details>
        </Section>
      </Sheet>

      <Sheet open={installOpen} onClose={() => setInstallOpen(false)} title="Install on your phone">
        <InstallGuide variant="sheet" completedWorkouts={settings.completedWorkoutsCount} />
      </Sheet>
      {feedbackOpen !== null && (
        <Suspense fallback={null}>
          <StarSheet open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
        </Suspense>
      )}
      {csvOpen !== null && (
        <Suspense fallback={null}>
          <ImportSheet open={csvOpen} onClose={() => setCsvOpen(false)} />
        </Suspense>
      )}
      {(accountOpen !== null || autoOpenAccount) && (
        <Suspense fallback={null}>
          <AccountSheet
            open={showAccount}
            onClose={() => {
              setAccountOpen(false)
              if (pendingProfileHandle) setHandleDismissed(true)
            }}
            settings={settings}
            onChange={onChange}
            requireLegal={requireLegal}
            pendingProfileHandle={pendingProfileHandle}
            onOpenFeed={(handle) => {
              setAccountOpen(false)
              onClose()
              onOpenFeed?.(handle)
            }}
          />
        </Suspense>
      )}
    </>
  )
}
