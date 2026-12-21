import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { GITHUB_URL, hasLink } from '../config/links'
import { BODY_FIGURE_OPTIONS } from '../data/bodyart'
import { APPAREL_PARTNER } from '../data/coachKits'
import { countProgressPhotos, exportCsv, importBackupFile, peekBackupMeta, useLive, wipeAllData, type BackupMeta, type Settings } from '../db'
import {
  buildBackupFile,
  deliverBackupFile,
  getLinkedSyncFile,
  inspectLinkedSyncFile,
  linkSyncFile,
  readBackupSyncPref,
  supportsFileSystemSync,
  syncNowToLinkedFile,
  triggerFileDownload,
  unlinkSyncFile,
  writeBackupSyncPref,
  type BackupSyncPref,
  type LinkedSyncFileInfo,
  type SyncReminder,
} from '../lib/backupSync'
import { COACH_CHOICE_OPTIONS } from '../lib/coachOptions'
import { cleanFirstName, MAX_NAME } from '../lib/encourage'
import { isNativeApp } from '../lib/native/bridge'
import { isScopeLocked, markScopeUnlocked, readAppLockConfig } from '../lib/appLock'
import { canStore, formatMb, readStorageHealth, type StorageHealth } from '../lib/storageHealth'
import { THEME_KEY } from '../lib/theme'
import { clearUsageCounterProgress } from '../lib/usageCounter'
import notices from '../../THIRD_PARTY_NOTICES.md?raw'
import { Button } from './Button'
import { SettingsKitLink } from './CoachKitCredit'
import { InstallGuide } from './InstallGuide'
import { LegalLinks } from './Legal'
import { Segmented } from './Segmented'
import { Sheet } from './Sheet'
import { Toggle } from './Toggle'
import { AppLockSettingsCard, InlineLockPrompt, PhotoLockGuard } from './UpdateBanner'

const ImportSheet = lazy(() => import('../screens/import/ImportSheet').then((m) => ({ default: m.ImportSheet })))
const StarSheet = lazy(() => import('./PostWorkout').then((m) => ({ default: m.StarSheet })))
const NotesPanel = lazy(() => import('./NotesPanel').then((m) => ({ default: m.NotesPanel })))
const NativeHealthMultimodalSettings = __NATIVE_SHELL__
  ? lazy(() => import('./native/NativeHealthMultimodalSettings').then((m) => ({ default: m.NativeHealthMultimodalSettings })))
  : null

function Section({ title, children, danger = false }: { title: string; children: ReactNode; danger?: boolean }) {
  return (
    <section className={`mt-6 border-t pt-4 ${danger ? 'border-plate-red/45' : 'border-line'}`}>
      <h3 className={`t-title${danger ? ' text-plate-red' : ''}`}>{title}</h3>
      {children}
    </section>
  )
}

// The licence block of the notice file, so the app shows the same text the repo ships.
const BODY_ART_LICENSE = notices.split('```')[1].trim()

const today = () => new Date().toISOString().slice(0, 10)
const shortSyncDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const MUTED = 'mt-1 t-small text-muted'
const ABOUT_P = 'mt-2 t-body wrap-break-word text-muted'
const ROW = 'mt-2 flex min-h-12 items-center justify-between gap-3'
const SEC = 'secondary' as const
const REMINDER_OPTIONS: readonly [SyncReminder, string][] = [
  ['after_workout', 'Every'],
  ['every_4', '4th'],
  ['weekly', 'Weekly'],
  ['off', 'Off'],
]

export function SettingsSheet({
  open,
  onClose,
  settings,
  onChange,
  requireLegal,
}: {
  open: boolean
  onClose: () => void
  settings: Settings
  onChange: (patch: Partial<Settings>) => void
  /** Runs `action` now if the clickwrap is accepted, otherwise after the user accepts it. */
  requireLegal: (action: () => void) => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [installOpen, setInstallOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState<boolean | null>(null) // null until first opened, so PostWorkout stays lazy
  const [csvOpen, setCsvOpen] = useState<boolean | null>(null) // null until first opened, so the chunk loads on demand
  const [deleting, setDeleting] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const [storageHealth, setStorageHealth] = useState<StorageHealth | null>(null)
  const [syncPref, setSyncPref] = useState<BackupSyncPref>(() => readBackupSyncPref())
  const [linkedFile, setLinkedFile] = useState<LinkedSyncFileInfo | null>(null)
  const [syncBusy, setSyncBusy] = useState(false)
  const [syncStatus, setSyncStatus] = useState<string | null>(null)
  const [pendingPull, setPendingPull] = useState<{ file: File; meta: BackupMeta; fileName: string } | null>(null)
  // Destructive or privacy-revealing actions ask for the lock's own factor before running.
  const [unlockFor, setUnlockFor] = useState<{ title: string; run: () => void } | null>(null)
  const [pendingImport, setPendingImport] = useState<{ file: File; meta: BackupMeta | null } | null>(null)
  const fsSyncSupported = supportsFileSystemSync()
  const photoCount = useLive(countProgressPhotos) ?? 0

  useEffect(() => {
    if (!open) return
    void readStorageHealth().then((h) => {
      setStorageHealth(h)
      setSyncPref(readBackupSyncPref())
    }).catch(() => {})
    if (fsSyncSupported) void getLinkedSyncFile().then(setLinkedFile).catch(() => {})
  }, [open, fsSyncSupported])

  const patchSyncPref = (patch: Partial<BackupSyncPref>) => setSyncPref(writeBackupSyncPref(patch))

  async function run(task: () => Promise<void>) {
    setMessage(null)
    try {
      await task()
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Something went wrong. Nothing was changed.')
    }
  }

  const doExportBackup = () =>
    void run(async () => {
      const { file, photoCount: n, exportedAt } = await buildBackupFile(syncPref.includePhotos)
      if ((await deliverBackupFile(file)) === 'cancelled') return
      onChange({ lastBackupAt: exportedAt })
      setMessage(syncPref.includePhotos ? `ZIP backup saved${n ? ` (${n} ${n === 1 ? 'photo' : 'photos'})` : ''}.` : 'JSON backup saved.')
    })

  const exportSets = () =>
    run(async () => {
      triggerFileDownload(await exportCsv(), `clifts-sets-${today()}.csv`)
      setMessage('CSV saved.')
    })

  const onFile = (file: File | undefined) => {
    if (!file) return
    setMessage(null)
    setPendingImport({ file, meta: null })
    // Read-only peek so the confirmation can say what is about to be replaced.
    void peekBackupMeta(file)
      .then((meta) => setPendingImport((p) => (p && p.file === file ? { ...p, meta } : p)))
      .catch(() => {})
  }

  const restoreImport = (file: File) => {
    setPendingImport(null)
    void run(async () => {
      try {
        if (!(await canStore(file.size * 2))) {
          throw new Error('This phone is too low on storage space to restore that backup. Free up space and try again.')
        }
        await importBackupFile(file)
      } finally {
        if (fileRef.current) fileRef.current.value = ''
      }
      location.reload()
    })
  }

  /** Exporting, restoring or erasing exposes everything the lock hides, so it needs the lock's own factor. */
  const requireUnlock = (title: string, action: () => void) => {
    const cfg = readAppLockConfig()
    if (cfg.scope === 'off' || !isScopeLocked(cfg.scope)) {
      action()
      return
    }
    setUnlockFor({ title, run: action })
  }

  const doSyncWrite = (fn: () => ReturnType<typeof linkSyncFile>) => {
    setSyncBusy(true)
    setSyncStatus(null)
    void fn()
      .then(async (res) => {
        setSyncPref(readBackupSyncPref())
        setLinkedFile(await getLinkedSyncFile())
        if (res.ok) {
          onChange({ lastBackupAt: res.exportedAt })
          setSyncStatus(`Synced to ${res.fileName}${res.photoCount ? ` (${res.photoCount} ${res.photoCount === 1 ? 'photo' : 'photos'})` : ''}.`)
        } else if (!res.cancelled) setSyncStatus(res.message)
      })
      .finally(() => setSyncBusy(false))
  }

  const onInspectPull = () =>
    requireLegal(() => {
      setSyncBusy(true)
      setSyncStatus(null)
      void inspectLinkedSyncFile()
        .then(setPendingPull)
        .catch((e) => setSyncStatus(e instanceof Error ? e.message : 'Could not read linked file.'))
        .finally(() => setSyncBusy(false))
    })

  const onUnlink = () =>
    void unlinkSyncFile().then(() => {
      setLinkedFile(null)
      setPendingPull(null)
      setSyncPref(readBackupSyncPref())
      setSyncStatus('Folder unlinked.')
    })

  const wipe = () =>
    run(async () => {
      await wipeAllData()
      localStorage.removeItem(THEME_KEY)
      clearUsageCounterProgress()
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
          <Toggle labelledBy="settings-show-coach-label" checked={settings.showCoach !== false} onChange={() => onChange({ showCoach: settings.showCoach === false })} />
        </div>
        {settings.showCoach !== false && <SettingsKitLink choice={settings.coachChoice ?? 'both'} />}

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

        <Section title="Privacy lock">
          <AppLockSettingsCard onLocked={onClose} />
        </Section>

        {NativeHealthMultimodalSettings && isNativeApp() && (
          <Suspense fallback={null}>
            <NativeHealthMultimodalSettings open={open} />
          </Suspense>
        )}

        <Section title="Your data">
          {unlockFor && unlockFor.title !== 'Unlock to erase your data' && (
            <InlineLockPrompt
              title={unlockFor.title}
              subtitle="Your log, photos and backups are all behind the lock."
              onVerified={() => {
                const { run: after } = unlockFor
                const cfg = readAppLockConfig()
                if (cfg.scope !== 'off') markScopeUnlocked(cfg.scope)
                setUnlockFor(null)
                after()
              }}
              onCancel={() => setUnlockFor(null)}
            />
          )}
          <PhotoLockGuard open={open}>
            {(guardPhotos, photoLockPrompt) => (
              <>
                <p className={MUTED}>Everything stays on this device. ZIP backups include your log and compressed progress photos. Backup files are not encrypted, so keep them in a private folder only you can open.</p>
                {photoLockPrompt}
                <div className={ROW}>
                  <span id="settings-backup-photos-label" className="t-strong">
                    Include progress photos{photoCount > 0 ? ` (${photoCount})` : ''}
                  </span>
                  <Toggle
                    labelledBy="settings-backup-photos-label"
                    checked={syncPref.includePhotos}
                    onChange={() => patchSyncPref({ includePhotos: !syncPref.includePhotos })}
                  />
                </div>
                <div className="mt-2 flex flex-col gap-2">
                  <Button variant={SEC} onClick={() => requireUnlock('Unlock to export a backup', () => guardPhotos(syncPref.includePhotos, doExportBackup))}>
                    {syncPref.includePhotos ? 'Export backup (ZIP)' : 'Export backup (JSON)'}
                  </Button>
                  <Button variant={SEC} onClick={() => requireLegal(() => requireUnlock('Unlock to restore a backup', () => fileRef.current?.click()))}>
                    Import backup
                  </Button>
                  <input ref={fileRef} type="file" accept=".zip,application/zip,.json,application/json" hidden data-testid="import-file" onChange={(e) => onFile(e.target.files?.[0])} />
                  {pendingImport && (
                    <div className="rounded-xl border-[1.5px] border-line-strong bg-canvas p-3" data-testid="import-confirm">
                      <p className="t-small">
                        Restore <strong className="text-ink">{pendingImport.file.name}</strong>? It holds
                        {pendingImport.meta
                          ? ` ${pendingImport.meta.sessionsCount} workout${pendingImport.meta.sessionsCount === 1 ? '' : 's'}${pendingImport.meta.photoCount ? ` and ${pendingImport.meta.photoCount} photo${pendingImport.meta.photoCount === 1 ? '' : 's'}` : ''}`
                          : ' its own copy of your log'}
                        , and it replaces everything currently on this phone.
                      </p>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <Button variant={SEC} onClick={() => restoreImport(pendingImport.file)}>
                          Replace everything
                        </Button>
                        <Button variant="quiet" onClick={() => setPendingImport(null)}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}
                  <Button variant={SEC} onClick={() => requireLegal(() => setCsvOpen(true))}>
                    Import Strong or Hevy CSV
                  </Button>
                  <Button variant={SEC} onClick={() => requireUnlock('Unlock to export your log', () => void exportSets())}>
                    Export CSV
                  </Button>
                </div>
                {message && (
                  <p role="status" className="mt-3 t-body">
                    {message}
                  </p>
                )}

                <div className="satin-card mt-4 rounded-2xl border border-line bg-surface p-3.5" data-testid="backup-sync-card">
                  <div className="flex items-baseline justify-between gap-2">
                    <h4 className="t-strong">iCloud / Drive sync</h4>
                    <span className="t-small text-muted">{linkedFile ? (syncPref.autoSync ? 'Auto' : 'Linked') : fsSyncSupported ? 'Optional' : 'Share'}</span>
                  </div>
                  {fsSyncSupported ? (
                    linkedFile ? (
                      <>
                        <p className={MUTED}>
                          <strong className="text-ink">{linkedFile.fileName}</strong>
                          {syncPref.lastSyncAt && ` · ${shortSyncDate(syncPref.lastSyncAt)}`}
                          {linkedFile.permission !== 'granted' && ' · Tap Sync now'}
                        </p>
                        <div className={ROW}>
                          <span id="settings-auto-sync-label" className="t-small font-semibold">Sync after workout</span>
                          <Toggle labelledBy="settings-auto-sync-label" checked={syncPref.autoSync} onChange={() => patchSyncPref({ autoSync: !syncPref.autoSync })} />
                        </div>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <Button
                            variant={SEC}
                            disabled={syncBusy}
                            onClick={() => requireUnlock('Unlock to sync a backup', () => guardPhotos(syncPref.includePhotos, () => doSyncWrite(() => syncNowToLinkedFile({ includePhotos: syncPref.includePhotos, requestPermission: true }))))}
                          >
                            Sync now
                          </Button>
                          <Button variant={SEC} disabled={syncBusy} onClick={() => requireUnlock('Unlock to restore a backup', onInspectPull)}>
                            Restore file
                          </Button>
                        </div>
                        {pendingPull && (
                          <div className="mt-3 rounded-xl border border-line-strong bg-canvas p-3">
                            <p className="t-small">
                              Restore {pendingPull.fileName}? {pendingPull.meta.sessionsCount} workouts{pendingPull.meta.photoCount ? `, ${pendingPull.meta.photoCount} photos` : ''}
                              {pendingPull.meta.exportedAt ? ` · ${shortSyncDate(pendingPull.meta.exportedAt)}` : ''}.
                            </p>
                            <div className="mt-2 grid grid-cols-2 gap-2">
                              <Button variant={SEC} onClick={() => onFile(pendingPull.file)}>Restore</Button>
                              <Button variant="quiet" onClick={() => setPendingPull(null)}>Cancel</Button>
                            </div>
                          </div>
                        )}
                        <button type="button" onClick={onUnlink} className="press hover-dim mt-2 min-h-12 t-small text-muted underline">Unlink folder</button>
                      </>
                    ) : (
                      <>
                        <p className={MUTED}>Link a file in iCloud Drive, Google Drive, or OneDrive to auto sync after workouts. The file is not encrypted, so pick a private folder.</p>
                        <Button
                          variant={SEC}
                          className="mt-3"
                          disabled={syncBusy}
                          onClick={() => requireUnlock('Unlock to link a backup file', () => guardPhotos(syncPref.includePhotos, () => doSyncWrite(() => linkSyncFile({ includePhotos: syncPref.includePhotos }))))}
                        >
                          Link iCloud / Drive folder
                        </Button>
                      </>
                    )
                  ) : (
                    <>
                      <p className={MUTED}>Save a ZIP straight to iCloud Drive, Files, or Google Drive. The file is not encrypted, so pick a private folder.</p>
                      <Segmented label="Backup reminder" value={syncPref.reminder} options={REMINDER_OPTIONS} onChange={(reminder) => patchSyncPref({ reminder })} className="mt-3" />
                      <Button variant={SEC} className="mt-3" onClick={() => requireUnlock('Unlock to save a backup', () => guardPhotos(syncPref.includePhotos, doExportBackup))}>Save to iCloud / Drive</Button>
                    </>
                  )}
                  {syncStatus && <p role="status" className="mt-2 t-small text-muted">{syncStatus}</p>}
                </div>
              </>
            )}
          </PhotoLockGuard>

          <div className="mt-4 border-t border-line pt-3" data-testid="anonymous-count-row">
            <div className={ROW}>
              <span id="settings-anonymous-count-label" className="t-strong">
                Anonymous user count
              </span>
              <Toggle
                labelledBy="settings-anonymous-count-label"
                describedBy="settings-anonymous-count-desc"
                checked={settings.anonymousCountEnabled !== false}
                onChange={() => onChange({ anonymousCountEnabled: settings.anonymousCountEnabled === false })}
              />
            </div>
            <p id="settings-anonymous-count-desc" className={MUTED}>
              Sends one anonymous daily count (no user ID, no cookies, no IP stored, no workout data) so the developer can plan server capacity.
            </p>
          </div>
        </Section>

        <Section title="Danger zone" danger>
          {unlockFor && unlockFor.title === 'Unlock to erase your data' && (
            <InlineLockPrompt
              title={unlockFor.title}
              subtitle="Your log, photos and backups are all behind the lock."
              onVerified={() => {
                const { run: after } = unlockFor
                const cfg = readAppLockConfig()
                if (cfg.scope !== 'off') markScopeUnlocked(cfg.scope)
                setUnlockFor(null)
                after()
              }}
              onCancel={() => setUnlockFor(null)}
            />
          )}
          <p className={MUTED}>This permanently erases every workout, photo and setting on this device.</p>
          {!deleting ? (
            <Button variant="quiet" className="btn-destructive-muted mt-4 w-full rounded-full" onClick={() => requireUnlock('Unlock to erase your data', () => setDeleting(true))}>
              Delete all data
            </Button>
          ) : (
            <div className="mt-4 rounded-xl border-[1.5px] border-plate-red/50 p-3">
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
                <Button variant="quiet" className="btn-destructive-muted w-full rounded-full" disabled={confirmText !== 'DELETE'} onClick={() => void wipe()}>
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
            <Button variant={SEC} onClick={() => setFeedbackOpen(true)}>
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

        {!isNativeApp() && (
          <Section title="Install on your phone">
            <Button variant={SEC} className="mt-3" onClick={() => setInstallOpen(true)}>
              Show install steps
            </Button>
          </Section>
        )}

        <Section title="Legal">
          <div className="mt-3">
            <LegalLinks />
          </div>
        </Section>

        <Section title="About">
          <p className="mt-1 t-body text-muted">C' Lifts by KB. Free, open source, offline, no account.</p>
          <p className={ABOUT_P}>
            Licensed under the GNU Affero General Public License, version 3 (AGPL-3.0). You may study, share and change the source under that licence; there is no warranty.
          </p>
          {hasLink(GITHUB_URL) && (
            <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className="press hover-dim mt-2 flex min-h-12 items-center t-strong underline underline-offset-2">
              Source code
            </a>
          )}
          <p className={ABOUT_P}>Inspired by GymMane by InlitX.</p>
          {settings.showCoach !== false && (
            <p className={ABOUT_P}>
              Coach kits: {APPAREL_PARTNER.brand} (
              <a
                href={APPAREL_PARTNER.url}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="settings-about-kit-link"
                className="font-semibold text-ink underline underline-offset-2"
              >
                {APPAREL_PARTNER.domain}
              </a>
              ).
            </p>
          )}
          <p className={ABOUT_P}>Typeface: Archivo by Omnibus-Type, licensed under the SIL Open Font License 1.1.</p>
          <p className={ABOUT_P}>Body illustrations: react-native-body-highlighter by ELABBASSI Hicham, licensed under the MIT License.</p>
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
    </>
  )
}
