/** Shared Studio Glass selection indicators & info glyph for onboarding cards. */
export function SelectionIndicator({ selected, size = 'md' }: { selected: boolean; size?: 'sm' | 'md' }) {
  const dim = size === 'sm' ? 'size-[22px]' : 'size-[26px]'
  const iconDim = size === 'sm' ? 'size-3' : 'size-3.5'
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full ${dim} ${selected ? 'onb-radio-checked' : 'onb-radio'}`}
    >
      {selected && (
        <svg viewBox="0 0 16 16" fill="none" className={iconDim}>
          <path
            d="M3.5 8.5L6.5 11.5L12.5 4.75"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </span>
  )
}

export function InfoIcon({ className = 'mt-0.5 size-4 shrink-0 text-muted' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={className}>
      <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 9.2V13.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="10" cy="6.6" r="0.9" fill="currentColor" />
    </svg>
  )
}
