import { useRef, useState, type ReactNode } from 'react'
import { exportBackupJson, exportCsv, importBackupJson, wipeAllData, type Settings } from '../db'
import { THEME_KEY } from '../lib/theme'
import { Button } from './Button'
import { InstallGuide } from './InstallGuide'
import { LegalLinks } from './Legal'
import { Sheet } from './Sheet'

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="mt-3">
      <p className="t-strong">{label}</p>
      <div role="group" aria-label={label} className="mt-2 grid auto-cols-fr grid-flow-col gap-1 rounded-xl bg-canvas p-1">
        {options.map(([v, text]) => (
          <button
            key={v}
            type="button"
            aria-pressed={v === value}
            onClick={() => onChange(v)}
            className={`press min-h-12 rounded-[9px] t-strong ${v === value ? 'bg-ink text-on-ink' : 'hover-dim text-muted'}`}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  )
}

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

const today = () => new Date().toISOString().slice(0, 10)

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
  const [deleting, setDeleting] = useState(false)
  const [confirmText, setConfirmText] = useState('')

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

        <Section title="Your data">
          <p className="mt-1 t-small text-muted">Everything lives on this device. Keep a backup somewhere safe.</p>
          <div className="mt-3 flex flex-col gap-2">
            <Button variant="secondary" onClick={() => void exportJson()}>
              Export backup
            </Button>
            <Button variant="secondary" onClick={() => requireLegal(() => fileRef.current?.click())}>
              Import backup
            </Button>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden data-testid="import-file" onChange={(e) => onFile(e.target.files?.[0])} />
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
          <p className="mt-2 t-body text-muted">Inspired by GymMane by InlitX.</p>
          <p className="mt-2 t-body text-muted">Typeface: Archivo by Omnibus-Type, licensed under the SIL Open Font License 1.1.</p>
        </Section>
      </Sheet>

      <Sheet open={installOpen} onClose={() => setInstallOpen(false)} title="Install on your phone">
        <InstallGuide variant="sheet" />
      </Sheet>
    </>
  )
}
