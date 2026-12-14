import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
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
const tmpDir = join(root, 'node_modules', '.tmp')

function listCoachArt(rootDir: string): string[] {
  const dir = join(rootDir, 'public', 'coach')
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => f.endsWith('.webp'))
    .map((f) => f.slice(0, -5))
    .sort()
}

function liftCatalogVersion(rootDir: string): string {
  const raw = readFileSync(join(rootDir, 'src', 'data', 'lifts.ts'))
  return createHash('sha256').update(raw).digest('hex').slice(0, 12)
}

const coachArt = listCoachArt(root)
const catalogVersion = liftCatalogVersion(root)
const isNativeBuild = process.env.CLIFTS_NATIVE === '1'

// Encodes approved Tone C form clips into git-ignored public/demos/ and injects build-time manifests.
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
        __LIFT_CATALOG_VERSION__: JSON.stringify(catalogVersion),
        __NATIVE_SHELL__: JSON.stringify(isNativeBuild),
      },
    }
  },
}

// Writes the real static entry chunk & module list outside dist/ so scripts/check-bundle.mjs never guesses filenames.
const entryGraph: Plugin = {
  name: 'entry-graph',
  apply: 'build',
  generateBundle(_o, bundle) {
    const entry = Object.values(bundle).find((c) => c.type === 'chunk' && c.isEntry)
    if (!entry || entry.type !== 'chunk') return this.error('entry-graph: no entry chunk found')
    const chunks = new Set<string>()
    const visit = (fileName: string) => {
      if (chunks.has(fileName)) return
      chunks.add(fileName)
      const chunk = bundle[fileName]
      if (chunk?.type === 'chunk') chunk.imports.forEach(visit)
    }
    visit(entry.fileName)
    const rel = (id: string) => {
      const cleanId = id.replace(/^\0/, '')
      if (cleanId.includes('node_modules')) return 'nm:' + cleanId.split(/node_modules[\\/]/).pop()!.replace(/\\/g, '/')
      if (cleanId.startsWith(root) || /^[a-zA-Z]:[\\/]/.test(cleanId) || cleanId.startsWith('/')) {
        return relative(root, cleanId).replace(/\\/g, '/')
      }
      return cleanId
    }
    const modules = [...chunks].flatMap((fileName) => {
      const chunk = bundle[fileName]
      return chunk?.type === 'chunk' ? chunk.moduleIds.map(rel) : []
    })
    mkdirSync(tmpDir, { recursive: true })
    writeFileSync(
      join(tmpDir, 'entry-graph.json'),
      JSON.stringify({ entry: entry.fileName, chunks: [...chunks], modules: [...new Set(modules)].sort() }, null, 2) + '\n',
    )
  },
}

const recordPrecache = async (entries: { url: string; size: number; revision: string | null }[]) => {
  mkdirSync(tmpDir, { recursive: true })
  writeFileSync(join(tmpDir, 'precache.json'), JSON.stringify(entries, null, 2) + '\n')
  return { manifest: entries, warnings: [] }
}

export default defineConfig({
  plugins: [
    liftDemos,
    entryGraph,
    react(),
    tailwindcss(),
    VitePWA({
      disable: isNativeBuild,
      strategies: 'generateSW',
      registerType: 'prompt',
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
        // Keep every JS chunk, CSS, Latin display font, and the 8 coach pose WebPs in install precache so offline
        // tab switches never fail. Move daily coach kit rotations and extra font subsets to bounded runtime caches.
        globPatterns: [
          '**/*.{js,css,html,svg}',
          'assets/archivo-latin-wdth-normal-*.woff2',
          'grain.png',
          ...(coachArt.length > 0 ? ['coach/*-{ready,rest,pr,form}.webp'] : []),
        ],
        globIgnores: ['assets/ai-*.js'],
        manifestTransforms: [recordPrecache],
        runtimeCaching: [
          {
            urlPattern: /\/demos\/.*\.(mp4|webp)$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'lift-demos',
              cacheableResponse: { statuses: [200] },
              rangeRequests: true,
              expiration: { maxEntries: 60, maxAgeSeconds: 60 * 86_400, purgeOnQuotaError: true },
            },
          },
          {
            urlPattern: /\/coach\/[fm]-kit\d+\.webp$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'coach-art',
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 40, maxAgeSeconds: 365 * 86_400, purgeOnQuotaError: true },
            },
          },
          {
            urlPattern: /\/assets\/archivo-.*\.woff2$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'fonts-extra',
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 6, purgeOnQuotaError: true },
            },
          },
          {
            urlPattern: /\/assets\/ai-.*\.js$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'ai-coach-runtime',
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 12, maxAgeSeconds: 365 * 86_400, purgeOnQuotaError: true },
            },
          },
        ],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        chunkFileNames(chunkInfo) {
          const ids = chunkInfo.moduleIds ?? []
          if (
            chunkInfo.name === 'AskCoachSheet' ||
            ids.some((id) => /[\\/]@mlc-ai[\\/]/.test(id))
          ) {
            return 'assets/ai-[name]-[hash].js'
          }
          return 'assets/[name]-[hash].js'
        },
      },
    },
  },
  worker: {
    format: 'es',
    rollupOptions: {
      output: {
        entryFileNames: 'assets/ai-worker-[hash].js',
        chunkFileNames: 'assets/ai-worker-[name]-[hash].js',
      },
    },
  },
  preview: { headers: pagesHeaders },
})
