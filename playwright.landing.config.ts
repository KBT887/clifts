import { defineConfig } from '@playwright/test'

// The landing page (landing/), separate from the app's e2e so neither build nor suite touches the other.
const PORT = 4320

export default defineConfig({
  testDir: 'e2e-landing',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    // Installed Chrome; no browser downloads.
    channel: 'chrome',
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 390, height: 844 },
  },
  webServer: {
    // preview, not dev: the dev server injects /@vite/client, and the page must ship with no script at all.
    command: `npx vite preview landing --outDir . --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/logo.svg`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
