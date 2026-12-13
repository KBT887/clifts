/** The one switch style in Settings: a pill with a moving knob, labelled by the text next to it. */
export function Toggle({ id, checked, onChange }: { id: string; checked: boolean; onChange: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={id}
      onClick={onChange}
      className={`press relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors ${checked ? 'border-ink bg-ink' : 'border-line-strong bg-surface-2'}`}
    >
      <span
        aria-hidden="true"
        className={`block size-5 rounded-full transition-transform duration-200 ease-[var(--ease-out)] ${checked ? 'translate-x-[23px] bg-on-ink' : 'translate-x-[3px] bg-muted'}`}
      />
    </button>
  )
}
