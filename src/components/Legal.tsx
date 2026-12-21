import { useState } from 'react'
import { CLICKWRAP_SENTENCE, LEGAL_DOCS, LEGAL_IS_DRAFT, LEGAL_VERSION, MEDICAL_SUMMARY, type LegalSlug } from '../config/legal'
import { Button } from './Button'
import { Sheet } from './Sheet'

const LEGAL_LINKS: { slug: LegalSlug; label: string }[] = [
  { slug: 'terms', label: 'Terms of Use' },
  { slug: 'privacy', label: 'Privacy Policy' },
  { slug: 'medical', label: 'Medical Disclaimer' },
]

export function LegalLinks() {
  return (
    <ul className="grid grid-cols-3 gap-2">
      {LEGAL_LINKS.map((l) => (
        <li key={l.slug}>
          <a href={`#/${l.slug}`} className="press hover-surface flex h-full min-h-12 items-center justify-center rounded-xl border border-line px-2 py-1.5 text-center t-small font-semibold underline underline-offset-2">
            {l.label}
          </a>
        </li>
      ))}
    </ul>
  )
}

/** Clickwrap (spec section 8, items 3 and 4). Shown before the first workout or import. */
export function LegalGate({ open, onClose, onAccept }: { open: boolean; onClose: () => void; onAccept: () => void }) {
  const [checked, setChecked] = useState(false)
  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (!open) setChecked(false)
  }
  const handleClose = () => {
    setChecked(false)
    onClose()
  }
  return (
    <Sheet open={open} onClose={handleClose} title="Before your first workout">
      <div className="mt-2 flex flex-col gap-2 t-body text-muted">
        {MEDICAL_SUMMARY.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </div>
      <div className="mt-3">
        <LegalLinks />
      </div>
      <label className="mt-3 flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-line bg-canvas p-3 t-strong">
        <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-px size-[22px] shrink-0 accent-[var(--text-ink)]" />
        <span>{CLICKWRAP_SENTENCE}</span>
      </label>
      <div className="mt-4 flex flex-col gap-2">
        <Button disabled={!checked} onClick={onAccept}>
          Accept and continue
        </Button>
        <Button variant="quiet" onClick={handleClose}>
          Not now
        </Button>
      </div>
    </Sheet>
  )
}

/** Full-screen Terms, Privacy or Medical Disclaimer page. */
export function LegalPage({ slug, onClose }: { slug: LegalSlug | null; onClose: () => void }) {
  const doc = slug ? LEGAL_DOCS[slug] : null
  return (
    <Sheet full open={doc !== null} onClose={onClose} title={doc?.title ?? ''}>
      {doc && (
        <article className="pb-6">
          {LEGAL_IS_DRAFT && (
            <p className="mt-2 rounded-xl border-[1.5px] border-dashed border-line-strong p-3 t-strong">Draft pending owner review. Not yet in force.</p>
          )}
          <p className="mt-3 t-small text-muted">Version {LEGAL_VERSION}</p>
          {doc.sections.map((s) => (
            <section key={s.heading} className="mt-6">
              <h3 className="t-strong">{s.heading}</h3>
              {s.body.map((p) => (
                <p key={p} className="mt-2 t-body text-muted">
                  {p}
                </p>
              ))}
            </section>
          ))}
        </article>
      )}
    </Sheet>
  )
}

/** Runs `action` once the clickwrap is accepted (straight away when it already is). Every save of the user's own data goes through it. */
export type RequireLegal = (action: () => void) => void
