// Cross-platform native Capacitor build: sets CLIFTS_NATIVE=1 so Vite bundles native plugin
// bridges into dist/ and disables Workbox SW registration (native shells serve local dist/).
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { findMovekitHits } from './check-no-movekit.mjs'

const cwd = process.cwd()
const env = { ...process.env, CLIFTS_NATIVE: '1' }

const runNodeBin = (relBin, args) => {
  execFileSync(process.execPath, [join(cwd, relBin), ...args], { cwd, env, stdio: 'inherit' })
}

runNodeBin('node_modules/typescript/bin/tsc', ['-b'])
runNodeBin('node_modules/vite/bin/vite.js', ['build'])

const dist = join(cwd, 'dist')
const hits = findMovekitHits(dist)
if (hits.length > 0) {
  console.error(`MoveKit check FAILED: forbidden reference found in:\n${hits.join('\n')}`)
  process.exit(1)
}

const swPath = join(dist, 'sw.js')
if (existsSync(swPath)) {
  console.error('Native build check FAILED: dist/sw.js should not be emitted in native shell builds.')
  process.exit(1)
}
console.log('Native build OK: dist/ compiled with __NATIVE_SHELL__=true, zero MoveKit refs, and zero Service Worker.')
