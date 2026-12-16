/** The one switch style in Settings: a pill with a moving knob, labelled by the text next to it. */
export function Toggle({ id, checked, onChange }: { id: string; checked: boolean; onChange: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={id}
      onClick={onChange}
      className="press grid h-12 shrink-0 place-items-center rounded-full"
    >
      <span
        aria-hidden="true"
        className={`flex h-7 w-12 items-center rounded-full border ${checked ? 'border-ink bg-ink' : 'border-line-strong bg-surface-2'}`}
      >
        <span className={`size-5 rounded-full motion-safe:transition-transform ${checked ? 'translate-x-[calc(1.5rem-1px)] bg-on-ink' : 'translate-x-[calc(.25rem-1px)] bg-muted'}`} />
      </span>
    </button>
  )
}
