import type { ThemePref } from '../db'

// Synchronous mirror of settings.theme, read by public/theme-boot.js before the app loads.
export const THEME_KEY = 'casper-theme'

const lightQuery = () => matchMedia('(prefers-color-scheme: light)')

export function applyTheme(pref: ThemePref): void {
  const theme = pref === 'system' ? (lightQuery().matches ? 'light' : 'dark') : pref
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#E3E4E1' : '#1C1D1F')
  try {
    localStorage.setItem(THEME_KEY, pref)
  } catch {
    // Private mode or storage blocked: the theme still applies for this visit.
  }
}

/** Re-applies 'system' when the OS switches. Returns an unsubscribe. */
export function followSystemTheme(pref: ThemePref): () => void {
  if (pref !== 'system') return () => {}
  const q = lightQuery()
  const onChange = () => applyTheme('system')
  q.addEventListener('change', onChange)
  return () => q.removeEventListener('change', onChange)
}
