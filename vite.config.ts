import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { loadPreviews, syncDemos } from './scripts/make-demos.mjs'

// `vite preview` serves the same headers as Cloudflare Pages (public/_headers), so e2e runs under the real CSP.
const pagesHeaders = Object.fromEntries(
  readFileSync(new URL('./public/_headers', import.meta.url), 'utf8')
    .split('\n')
    .filter((line) => /^\s+\S+:/.test(line))
    .map((line) => {
      const i = line.indexOf(':')
      return [line.slice(0, i).trim(), line.slice(i + 1).trim()]
    }),
)

const root = fileURLToPath(new URL('.', import.meta.url))

function listCoachArt(rootDir: string): string[] {
  const dir = join(rootDir, 'public', 'coach')
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => f.endsWith('.webp'))
    .map((f) => f.slice(0, -5))
    .sort()
}

const coachArt = listCoachArt(root)

// Syncs public/demos from the local movekit/ import and tells the app which lifts have a clip.
// Remote preview URLs exist only for `vite --mode previews` (dev server), never in a build.
const liftDemos: Plugin = {
  name: 'lift-demos',
  config(_config, env) {
    const previewing = env.command === 'serve' && !env.isPreview && env.mode === 'previews'
    const previews = previewing ? loadPreviews(loadEnv('previews', root, 'CLIFTS_').CLIFTS_PREVIEW_COVERAGE) : {}
    return {
      define: {
        __LIFT_DEMOS__: JSON.stringify(syncDemos(root)),
        __LIFT_DEMO_PREVIEWS__: JSON.stringify(previews),
        __COACH_ART__: JSON.stringify(coachArt),
      },
    }
  },
}

export default defineConfig({
  plugins: [
    liftDemos,
    react(),
    tailwindcss(),
    VitePWA({
      strategies: 'generateSW',
      registerType: 'autoUpdate',
      // Writes registerSW.js and links it from index.html; no inline script, so the CSP holds.
      injectRegister: 'script',
      includeAssets: ['icons/apple-touch-icon-180.png'],
      manifest: {
        name: "C' Lifts by KB",
        short_name: "C' Lifts",
        description: 'Offline strength training log. No account, your data stays on your device.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: '#1C1D1F',
        background_color: '#1C1D1F',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Manifest and its icons are added by the plugin; listing png here would precache them twice.
        // Posters of the clips in use are precached; the videos are not.
        globPatterns: ['**/*.{js,css,html,svg,woff2}', 'grain.png', 'demos/*.webp', ...(coachArt.length > 0 ? ['coach/*.webp'] : [])],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  preview: { headers: pagesHeaders },
})
