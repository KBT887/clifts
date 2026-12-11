import { useState } from 'react'
import type { Settings } from '../db'
import { Button } from '../components/Button'
import { Chip } from '../components/Chip'
import { InstallGuide } from '../components/InstallGuide'
import { LiftRow } from '../components/LiftRow'
import { MuscleRow } from '../components/VolumeBar'
import { SAMPLE_TODAY as T } from '../data/sample'

const dateLabel = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' })

/** Figma "01 Today", filled with static sample data until the progression engine lands. */
export function Today({ settings, onOpenSettings, onDismissInstall }: { settings: Settings; onOpenSettings: () => void; onDismissInstall: () => void }) {
  const [notice, setNotice] = useState<string | null>(null)
  const [date] = useState(() => dateLabel.format(new Date()))
  const unit = settings.unitSystem

  return (
    <div className="px-6 pt-3 pb-8">
      <header className="flex h-[22px] items-center justify-between">
        <button type="button" className="hover-dim -ml-2 flex min-h-12 items-center gap-1 px-2 t-strong" onClick={() => setNotice('Gym profiles arrive in a later update.')}>
          {T.gym}
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 6L8 10L12 6" />
          </svg>
        </button>
        <div className="flex items-center">
          <span className="t-body text-muted">{date}</span>
          <button type="button" aria-label="Settings" onClick={onOpenSettings} className="hover-dim -mr-3 grid size-12 place-items-center rounded-xl">
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 7H13M19 7H20M4 17H5M11 17H20" />
              <circle cx="16" cy="7" r="2.5" />
              <circle cx="8" cy="17" r="2.5" />
            </svg>
          </button>
        </div>
      </header>

      <section className="mt-6 flex flex-col gap-3" aria-labelledby="session-title">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <h1 id="session-title" className="t-display">
              {T.title}
            </h1>
            <p className="mt-0.5 t-body text-muted">{T.subtitle}</p>
          </div>
          <Button variant="small" className="shrink-0" onClick={() => setNotice('Routine swaps arrive in a later update.')}>
            Swap
          </Button>
        </div>
        <ul className="flex gap-2" aria-label="Session facts">
          {T.facts.map((f) => (
            <Chip key={f}>{f}</Chip>
          ))}
        </ul>
        <p role="status" className="t-small text-muted empty:hidden">
          {notice}
        </p>
      </section>

      <section className="mt-6" aria-labelledby="volume-title">
        <div className="flex h-[26px] items-baseline justify-between">
          <h2 id="volume-title" className="t-title">
            Working sets this week
          </h2>
          <span className="t-small text-muted">Sets / target</span>
        </div>
        <ul>
          {T.volume.map((v) => (
            <MuscleRow key={v.muscle} {...v} />
          ))}
        </ul>
      </section>

      <section className="mt-6" aria-labelledby="lifts-title">
        <div className="flex items-baseline justify-between">
          <h2 id="lifts-title" className="t-title">
            Lifts
          </h2>
          <span className="t-small text-muted">{T.lifts.length} planned</span>
        </div>
        <ol>
          {T.lifts.map((l) => (
            <LiftRow key={l.name} lift={l} unit={unit} />
          ))}
        </ol>
      </section>

      {!settings.installGuideDismissedAt && <InstallGuide variant="card" onDismiss={onDismissInstall} />}
    </div>
  )
}
