// Studio Glass Competition Emerald Founding Member badge (#1-#10,000) and quiet member pill (>10,000).

export function FoundingBadge({
  memberNumber,
  compact = false,
  testId,
}: {
  memberNumber: number
  compact?: boolean
  testId?: string
}) {
  const isFounding = memberNumber >= 1 && memberNumber <= 10_000
  const formatted = memberNumber.toLocaleString('en-US')
  if (isFounding) {
    return (
      <span
        data-testid={testId}
        className={`inline-flex shrink-0 items-center gap-1 rounded-full bg-progress font-bold leading-none tabular-nums whitespace-nowrap ${
          compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'
        }`}
      >
        <svg width={compact ? 9 : 11} height={compact ? 9 : 11} viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="M6 1.2L7.4 4.1L10.6 4.5L8.2 6.7L8.8 9.9L6 8.3L3.2 9.9L3.8 6.7L1.4 4.5L4.6 4.1L6 1.2Z" fill="currentColor" />
        </svg>
        Founding #{formatted}
      </span>
    )
  }
  return (
    <span
      data-testid={testId}
      className={`inline-flex shrink-0 items-center rounded-full border border-line bg-surface-2 font-semibold leading-none tabular-nums text-muted whitespace-nowrap ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'
      }`}
    >
      Member #{formatted}
    </span>
  )
}
