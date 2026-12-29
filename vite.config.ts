import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { syncDemos, syncFormGuideMeta, syncFormGuides } from './scripts/make-demos.mjs'

// `vite preview` serves the same headers as Cloudflare Pages (public/_headers), so e2e runs under the real CSP.
// Only the global `/*` block is mirrored: per-path blocks (cache rules) would otherwise leak onto every response.
const headerLines = readFileSync(new URL('./public/_headers', import.meta.url), 'utf8').split(/\r?\n/)
const globalBlockEnd = headerLines.findIndex((line, i) => i > 0 && /^\S/.test(line) && !line.startsWith('#'))
const pagesHeaders = Object.fromEntries(
  headerLines
    .slice(0, globalBlockEnd === -1 ? undefined : globalBlockEnd)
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
    const formGuides = syncFormGuides(root)
    const fgMeta = syncFormGuideMeta(root, formGuides)
    const ids = Object.keys(manifest)
    const fgIds = Object.keys(fgMeta.compact)
    console.log(`Lift demos: ${ids.length} clips (${ids.length ? ids.join(', ') : 'none'})`)
    if (fgIds.length) console.log(`Form guides: ${fgIds.length} (${fgIds.join(', ')})`)
    const compactDemos = Object.fromEntries(
      Object.entries(manifest).map(([id, e]) => [id, `${e.coach === 'tess' ? 'f' : 'm'}${e.hash}`]),
    )
    return {
      define: {
        __LIFT_DEMOS__: JSON.stringify(compactDemos),
        __FORM_GUIDES__: JSON.stringify(fgMeta.compact),
        __FORM_GUIDE_URLS_FILE__: JSON.stringify(fgMeta.urlsFile),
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

// Local dev/preview stub matching functions/api/rest-push.ts when VAPID/DO bindings are absent.
const restPushLocalStub: Plugin = {
  name: 'rest-push-local-stub',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.method === 'GET' && req.url?.split('?', 1)[0] === '/api/rest-push') {
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        res.end('{"enabled":false,"publicKey":null}')
        return
      }
      next()
    })
  },
  configurePreviewServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.method === 'GET' && req.url?.split('?', 1)[0] === '/api/rest-push') {
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        res.end('{"enabled":false,"publicKey":null}')
        return
      }
      next()
    })
  },
}

export default defineConfig({
  plugins: [
    liftDemos,
    restPushLocalStub,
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
        description: 'Offline workout coach. No account, your data stays on your device.',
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
        // Load the Web Push handler into Workbox's generated sw.js so backgrounded/closed PWAs wake on rest alarms.
        importScripts: ['/sw-push.js'],
        // Keep every JS chunk, CSS, Latin display font, and the 8 coach pose WebPs in install precache so offline
        // tab switches never fail. Move daily coach kit rotations and extra font subsets to bounded runtime caches.
        globPatterns: [
          '**/*.{js,css,html,svg}',
          'assets/archivo-latin-wdth-normal-*.woff2',
          ...(coachArt.length > 0 ? ['coach/*-{ready,rest}.webp'] : []),
        ],
        // The static 404 page is served by Cloudflare Pages for missing paths only; never precache it.
        globIgnores: ['404.html', 'assets/MuscleGuide-*.js'],
        manifestTransforms: [recordPrecache],
        runtimeCaching: [
          {
            // Optional 3D guide. Cache on first use so the install stays small.
            urlPattern: /\/(gym-guide\/[^/]+|assets\/MuscleGuide-[\w-]+\.js)$/,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'muscle-guide', matchOptions: { ignoreVary: true }, cacheableResponse: { statuses: [200] } },
          },
          {
            urlPattern: /\/demos\/.*\.(mp4|webp)$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'lift-demos',
              cacheableResponse: { statuses: [200] },
              rangeRequests: true,
              expiration: { maxEntries: 1500, maxAgeSeconds: 60 * 86_400, purgeOnQuotaError: true },
            },
          },
          {
            urlPattern: /\/form-guides\/[a-z0-9_.-]+\.json$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'form-guides-meta',
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 120, maxAgeSeconds: 60 * 86_400, purgeOnQuotaError: true },
            },
          },
          {
            // Unhashed URLs: serve the cached copy for offline use, then refresh it in the background so
            // updated art actually reaches people who already opened the app once.
            urlPattern: /\/coach\/([fm]-kit\d+|[fm]-(pr|form))\.webp$/,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'coach-art-v2',
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 40, maxAgeSeconds: 365 * 86_400, purgeOnQuotaError: true },
            },
          },
          {
            // v3.2 studio barbell photos (Today hero, Welcome): kept out of install precache to stay
            // under the precache budget, cached on first view so they work offline after that.
            urlPattern: /\/v32\/[a-z0-9-]+\.webp$/,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'v32-art',
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 8, maxAgeSeconds: 365 * 86_400, purgeOnQuotaError: true },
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
        ],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/404\.html$/],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              // Consolidate tiny lazy-only leaf helpers into one small lazy chunk to keep precache entries <= 86.
              name: 'lazy-helpers',
              priority: 20,
              includeDependenciesRecursively: false,
              test: /[\\/]src[\\/](config[\\/]links|data[\\/]formGuides|lib[\\/](liftEquipment|effort|similarLifts|coachVoice|coachOptions|shareApp)|screens[\\/](body[\\/]guide|routine[\\/]days|live[\\/]hiddenSwaps|today[\\/]TodaySheets)|db[\\/]liftNotes|components[\\/](Segmented|miniLoadMath|KbTechCredit|ShareAppButton))\.tsx?$/,
            },
            {
              // Keep static entry modules in one chunk (matches default Vite entry packing).
              name: 'entry',
              priority: 10,
              tags: ['$initial'],
            },
          ],
        },
      },
    },
  },
  preview: { headers: pagesHeaders },
})
