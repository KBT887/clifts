import { readFileSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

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

export default defineConfig({
  plugins: [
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
        globPatterns: ['**/*.{js,css,html,svg,woff2}'],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  preview: { headers: pagesHeaders },
})
