import { defineConfig } from '@playwright/test'

// Own port, so another worktree's preview is never reused by mistake.
// E2E_PORT lets two worktrees run their e2e at the same time.
const PORT = Number(process.env.E2E_PORT) || 4317
const BUILD_CMD = process.env.E2E_NATIVE === '1' ? 'npm run build:native' : 'npm run build'

export default defineConfig({
  testDir: 'e2e',
  // *.e2e.ts so Vitest's default *.test / *.spec glob never picks these up.
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    // Installed Chrome; no browser downloads.
    channel: 'chrome',
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'allow',
  },
  webServer: {
    command: `${BUILD_CMD} && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
})
