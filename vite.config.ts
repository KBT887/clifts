import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { syncDemos } from './scripts/make-demos.mjs'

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

// Encodes approved Tone C form clips into git-ignored public/demos/ and injects the hashed manifest.
const liftDemos: Plugin = {
  name: 'lift-demos',
  config() {
    const manifest = syncDemos(root)
    const ids = Object.keys(manifest)
    console.log(`Lift demos: ${ids.length} clips (${ids.length ? ids.join(', ') : 'none'})`)
    return {
      define: {
        __LIFT_DEMOS__: JSON.stringify(manifest),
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
        // Zero demo clips or posters in install precache; clips are cached on demand in 'lift-demos'.
        globPatterns: ['**/*.{js,css,html,svg,woff2}', 'grain.png', ...(coachArt.length > 0 ? ['coach/*.webp'] : [])],
        runtimeCaching: [
          {
            urlPattern: /\/demos\/.*\.(mp4|webp)$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'lift-demos',
              cacheableResponse: { statuses: [200] },
              rangeRequests: true,
            },
          },
        ],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  preview: { headers: pagesHeaders },
})
