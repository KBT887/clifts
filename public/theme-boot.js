// Runs before the app so the first paint already has the right theme. External file: the CSP forbids inline scripts.
// Keep in step with src/lib/theme.ts.
(function () {
  var pref = 'dark'
  try {
    pref = localStorage.getItem('casper-theme') || 'dark'
  } catch {
    // Storage blocked: fall back to dark.
  }
  var theme = pref === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : pref === 'light' ? 'light' : 'dark'
  document.documentElement.setAttribute('data-theme', theme)
})()
