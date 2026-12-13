import type { ButtonHTMLAttributes } from 'react'

type Variant = 'primary' | 'secondary' | 'small' | 'quiet'

// Studio Glass Button: Primary is the sculpted Liquid Chalk (dark) / Obsidian Glass (light) CTA (56px).
// Secondary and Small use smoked/light glass pills (48px). Quiet is borderless.
const VARIANTS: Record<Variant, string> = {
  primary: 'h-14 w-full px-5 rounded-full btn-primary t-button disabled:opacity-40',
  secondary: 'min-h-12 w-full px-5 rounded-full glass-pill t-strong disabled:opacity-40',
  small: 'min-h-12 px-4 rounded-full glass-pill t-strong disabled:opacity-40',
  // Borderless way out next to a primary action (Not now, Cancel).
  quiet: 'min-h-12 w-full px-4 rounded-xl t-strong text-muted hover-surface',
}

export function Button({ variant = 'primary', className = '', type = 'button', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type={type} className={`press inline-flex items-center justify-center ${VARIANTS[variant]} ${className}`} {...rest} />
}
