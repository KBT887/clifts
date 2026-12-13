import { useState, type ReactNode } from 'react'

export type Tab = 'workout' | 'body' | 'progress' | 'log'

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

// Icons from the Figma TabItem component (24 x 24).
const ICONS: Record<Tab, ReactNode> = {
  workout: (
    <g {...stroke}>
      <path d="M2 12H22" />
      <rect x="5" y="6" width="3" height="12" rx="1" />
      <rect x="16" y="6" width="3" height="12" rx="1" />
      <path d="M2.5 9V15M21.5 9V15" />
    </g>
  ),
  body: (
    <g fill="currentColor">
      <circle cx="12" cy="3.1" r="2.1" />
      <path d="M10.8 6.1C8.4 6.2 6.4 6.6 5.4 7.4C4.6 8 4.4 9 4.2 10L3.2 15.2C3.1 15.8 4 16 4.2 15.4L5.6 10.6L6.6 9.8C7.4 11 8.4 12 8.8 12.8C8.7 13.4 8.6 13.8 8.6 14.4L8.4 21.6C8.4 22.2 9.6 22.2 9.7 21.6L11.3 15.2L12 14.6L12.7 15.2L14.3 21.6C14.4 22.2 15.6 22.2 15.6 21.6L15.4 14.4C15.4 13.8 15.3 13.4 15.2 12.8C15.6 12 16.6 11 17.4 9.8L18.4 10.6L19.8 15.4C20 16 20.9 15.8 20.8 15.2L19.8 10C19.6 9 19.4 8 18.6 7.4C17.6 6.6 15.6 6.2 13.2 6.1Z" />
    </g>
  ),
  progress: (
    <g {...stroke}>
      <path d="M3 20H21" />
      <path d="M4 15L9 10L13 13L20 6" />
    </g>
  ),
  log: (
    <g {...stroke}>
      <path d="M5 6H19M5 12H19M5 18H14" />
    </g>
  ),
}

const FEED_ICON: ReactNode = (
  <g {...stroke}>
    <path d="M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20" />
    <circle cx="10" cy="8.5" r="3.5" />
    <path d="M21 20v-1.5a3.5 3.5 0 0 0-2.5-3.35" />
    <path d="M15.5 5.2a3.5 3.5 0 0 1 0 6.6" />
  </g>
)

export const TAB_LABELS: Record<Tab, string> = { workout: 'Workout', body: 'Body', progress: 'Progress', log: 'Log' }

export function TabBar({ tab, onChange, showFeedTab = false }: { tab: Tab; onChange: (t: Tab) => void; showFeedTab?: boolean }) {
  // The tab whose icon settles: set by a tap on an inactive tab, cleared when it ends or the tab changes any other way.
  const [settled, setSettled] = useState<Tab | null>(null)
  if (settled !== null && settled !== tab) setSettled(null)
  return (
    <div className="px-4 pt-1.5 pb-[max(12px,env(safe-area-inset-bottom))]">
      <nav aria-label="Main" className="glass-chrome rounded-full border p-1">
        <ul className="grid grid-cols-4 gap-0.5">
          {(Object.keys(TAB_LABELS) as Tab[]).map((t) => {
            const active = t === tab
            return (
              <li key={t}>
                <button
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    if (!active) setSettled(t)
                    onChange(t)
                  }}
                  className={`press hover-dim flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-full t-tab ${
                    active ? 'tab-pill-active font-bold text-ink' : 'text-muted'
                  }`}
                >
                  <svg
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                    className={settled === t ? 'tab-settle' : undefined}
                    onAnimationEnd={() => setSettled(null)}
                  >
                    {t === 'log' && showFeedTab ? FEED_ICON : ICONS[t]}
                  </svg>
                  {t === 'log' && showFeedTab ? 'Feed' : TAB_LABELS[t]}
                </button>
              </li>
            )
          })}
        </ul>
      </nav>
    </div>
  )
}
