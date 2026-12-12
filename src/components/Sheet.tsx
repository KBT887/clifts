import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'

/**
 * Bottom sheet on the native <dialog>: focus trap, Escape and the inert background come free.
 * `full` makes it a full-screen page (legal documents). `instant` skips the open transition so
 * nothing underneath can bleed through on first open.
 */
export function Sheet({
  open,
  onClose,
  title,
  titleAside,
  children,
  full = false,
  instant = false,
  hideTitle = false,
}: {
  open: boolean
  onClose: () => void
  title: string
  titleAside?: ReactNode
  children: ReactNode
  full?: boolean
  instant?: boolean
  hideTitle?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useLayoutEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      d.showModal()
      // Start focus on the sheet, not its close button, so no ring shows after a tap. Tab still reaches everything.
      d.focus()
    }
    else if (!open && d.open) d.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      tabIndex={-1}
      className={`sheet outline-none ${full ? 'sheet-full' : ''} ${instant ? 'sheet-instant' : ''}`}
      // Escape closes natively; ignore the close event our own effect causes, or onClose runs twice.
      // React bubbles a nested sheet's close event up here, so only our own dialog's close counts.
      onClose={(e) => e.target === e.currentTarget && open && onClose()}
      // A tap on the backdrop lands on the dialog element itself.
      onClick={(e) => e.target === e.currentTarget && !full && onClose()}
    >
      <div className={`px-6 pb-[max(24px,env(safe-area-inset-bottom))] ${full ? 'mx-auto max-w-[520px] pt-[max(8px,env(safe-area-inset-top))]' : 'pt-2'}`}>
        {!full && <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-line-strong" aria-hidden="true" />}
        <div className="sheet-head flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <h2 id={titleId} className={hideTitle ? 'sr-only' : 't-title'}>
              {title}
            </h2>
            {!hideTitle && titleAside}
          </div>
          <button type="button" onClick={onClose} className="hover-dim -mr-3 grid size-12 shrink-0 place-items-center rounded-xl" aria-label="Close">
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M5 5L15 15M15 5L5 15" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
