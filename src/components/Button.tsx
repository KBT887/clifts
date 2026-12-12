import type { ButtonHTMLAttributes } from 'react'

type Variant = 'primary' | 'secondary' | 'small' | 'quiet'

// Figma Button: Primary is the one main action (56px, One sweep fill with #1A1B1D dark ink). Secondary is outlined. Small is a 48px inline action.
const VARIANTS: Record<Variant, string> = {
  primary: 'h-14 w-full px-5 bg-sweep t-button disabled:opacity-40',
  secondary: 'min-h-12 w-full px-4 border-[1.5px] border-line-strong t-strong hover-surface disabled:opacity-40',
  small: 'min-h-12 px-4 border-[1.5px] border-line-strong t-strong hover-surface disabled:opacity-40',
  // Borderless way out next to a primary action (Not now, Cancel).
  quiet: 'min-h-12 w-full px-4 t-strong text-muted hover-surface',
}

export function Button({ variant = 'primary', className = '', type = 'button', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type={type} className={`press inline-flex items-center justify-center rounded-xl ${VARIANTS[variant]} ${className}`} {...rest} />
}
