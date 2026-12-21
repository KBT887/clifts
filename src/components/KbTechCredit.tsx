import { useId } from 'react'

export interface KbTechCreditProps {
  /** Enable delayed launch-splash entrance animation (respects prefers-reduced-motion). */
  animated?: boolean
}

const RING_D =
  'M-573 0a573 184 0 1 0 1146 0a573 184 0 1 0 -1146 0ZM-543 -14a551 152 0 1 0 1102 0a551 152 0 1 0 -1102 0Z'
const RING_XFORM = 'translate(965 967) rotate(-22.8)'

const WRAP_STYLE = {
  position: 'fixed',
  left: 0,
  right: 0,
  bottom: 'max(24px, env(safe-area-inset-bottom))',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: '6px',
  pointerEvents: 'none',
  userSelect: 'none',
} as const

const KICKER_STYLE = {
  fontSize: '9.5px',
  lineHeight: 1,
  fontWeight: 600,
  letterSpacing: '0.12em',
  textTransform: 'uppercase',
  color: 'var(--text-muted)',
  opacity: 0.8,
} as const

const ROW_STYLE = { display: 'inline-flex', alignItems: 'center', gap: '7px' } as const
const NAME_STYLE = { fontSize: '13px', lineHeight: 1, fontWeight: 700, letterSpacing: '-0.02em', color: 'var(--text-ink)' } as const
const SUB_STYLE = { fontWeight: 500, color: 'var(--text-muted)' } as const

/**
 * Option 1 · Studio signature attribution anchored at the bottom safe-area of launch/loading screens.
 * Uses inline styles so entry CSS stays at +0 B, and per-instance SVG IDs so concurrent mounts never collide.
 */
export function KbTechCredit({ animated = false }: KbTechCreditProps) {
  const uid = useId().replace(/:/g, '')
  const cf = `kf${uid}`
  const cb = `kb${uid}`
  const ml = `kl${uid}`
  const mr = `kr${uid}`
  const rp = `kp${uid}`
  const light = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'light'

  return (
    <div data-testid="kbtech-credit" style={WRAP_STYLE} className={animated ? 'kb-credit-in' : undefined}>
      <span style={KICKER_STYLE}>Powered by</span>
      <span style={ROW_STYLE}>
        <svg viewBox="420 668 1090 594" style={{ height: '16px', width: 'auto', display: 'block' }} aria-hidden="true">
          <defs>
            <path id={rp} transform={RING_XFORM} d={RING_D} />
            <clipPath id={cf}>
              <rect transform={RING_XFORM} x="-3000" y="0" width="6000" height="3000" />
            </clipPath>
            <clipPath id={cb}>
              <rect transform={RING_XFORM} x="-3000" y="-3000" width="6000" height="3000" />
            </clipPath>
            <mask id={ml} maskUnits="userSpaceOnUse" x="-5000" y="-5000" width="10000" height="10000">
              <rect x="-5000" y="-5000" width="10000" height="10000" fill="#fff" />
              <g clipPath={`url(#${cf})`}>
                <use href={`#${rp}`} fill="#000" fillRule="evenodd" stroke="#000" strokeWidth="30" strokeLinejoin="round" />
              </g>
            </mask>
            <mask id={mr} maskUnits="userSpaceOnUse" x="-5000" y="-5000" width="10000" height="10000">
              <rect x="-5000" y="-5000" width="10000" height="10000" fill="#fff" />
              <rect x="610" y="665" width="730" height="600" fill="#000" />
            </mask>
          </defs>
          <g fill="var(--text-ink)" mask={`url(#${ml})`}>
            <path d="M625 680H735V935L930 680H1065L848 965L1060 1250H922L735 995V1250H625Z" />
            <path
              fillRule="evenodd"
              d="M1090 680H1135C1235 680 1305 740 1305 830C1305 885 1278 925 1232 948C1290 975 1325 1030 1325 1095C1325 1185 1250 1250 1150 1250H1108L922 1000V930ZM1030 785V905H1130C1166 905 1190 880 1190 845C1190 810 1166 785 1130 785ZM1030 992V1162H1148C1192 1162 1220 1130 1220 1078C1220 1025 1192 992 1148 992Z"
            />
          </g>
          <g fill={light ? '#1649d8' : '#22e8ff'} fillRule="evenodd">
            <g mask={`url(#${mr})`}>
              <g clipPath={`url(#${cb})`}>
                <use href={`#${rp}`} />
              </g>
            </g>
            <g clipPath={`url(#${cf})`}>
              <use href={`#${rp}`} />
            </g>
          </g>
        </svg>
        <span style={NAME_STYLE}>
          KBTech <span style={SUB_STYLE}>Global</span>
        </span>
      </span>
    </div>
  )
}
