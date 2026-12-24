/** The one switch style in Settings: a pill with a moving knob, labelled by the text next to it. */
export function Toggle({
  labelledBy,
  describedBy,
  checked,
  onChange,
}: {
  labelledBy: string
  describedBy?: string
  checked: boolean
  onChange: () => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onClick={onChange}
      className="press grid size-[48px] shrink-0 place-items-center rounded-full"
    >
      <span
        aria-hidden="true"
        className={`flex h-[28px] w-full items-center rounded-full border ${checked ? 'border-ink bg-ink' : 'border-line-strong bg-surface-2'}`}
      >
        <span className={`size-[20px] rounded-full motion-safe:transition-transform ${checked ? 'translate-x-[23px] bg-on-ink' : 'translate-x-[3px] bg-muted'}`} />
      </span>
    </button>
  )
}
