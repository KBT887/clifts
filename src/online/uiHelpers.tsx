// Shared monochrome Studio Glass icon and avatar components for M6a Online UI (lazy online-* chunk only).

export function LockIcon({ size = 14, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  )
}

export function SearchIcon({ size = 16, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20L16.2 16.2" />
    </svg>
  )
}

export function UsersIcon({ size = 15, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  )
}

export function Monogram({ label, locked = false, size = 'md' }: { label: string; locked?: boolean; size?: 'sm' | 'md' | 'lg' }) {
  const dim = size === 'lg' ? 'size-14 text-[20px]' : size === 'sm' ? 'size-9 text-[13px]' : 'size-10 text-[14px]'
  const initial = (label.replace(/^@/, '').trim()[0] ?? '?').toUpperCase()
  return (
    <span
      aria-hidden="true"
      className={`stat-well grid shrink-0 place-items-center rounded-full font-extrabold text-ink ${dim}`}
    >
      {locked ? <LockIcon size={size === 'lg' ? 22 : 16} className="text-muted" /> : initial}
    </span>
  )
}
