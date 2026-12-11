import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const CAP_KB = 150
const assetsDir = join(process.cwd(), 'dist', 'assets')
const entry = readdirSync(assetsDir).find((f) => /^index-.*\.js$/.test(f))
if (!entry) {
  console.error('Bundle check failed: no dist/assets/index-*.js found.')
  process.exit(1)
}
const raw = readFileSync(join(assetsDir, entry))
const gzipBytes = gzipSync(raw).length
const gzipKb = gzipBytes / 1000
const headroomKb = CAP_KB - gzipKb

if (gzipKb > CAP_KB) {
  console.error(`Bundle check FAILED: ${entry} is ${gzipKb.toFixed(2)} kB gzip (cap ${CAP_KB} kB, over by ${(gzipKb - CAP_KB).toFixed(2)} kB).`)
  process.exit(1)
}
console.log(`Bundle check OK: ${entry} is ${gzipKb.toFixed(2)} kB gzip (${headroomKb.toFixed(2)} kB under ${CAP_KB} kB cap).`)
