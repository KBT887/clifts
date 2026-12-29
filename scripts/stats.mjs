import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const D1_FREE_WRITES_PER_DAY = 100_000
const FUNCTIONS_FREE_REQUESTS_PER_DAY = 100_000
const WARN_RATIO = 0.8

const EMPTY_COUNTS = () => ({
  users: 0,
  pwa_users: 0,
  browser_users: 0,
  native_ios_users: 0,
  native_android_users: 0,
})

function isoWeekKey(dateUtc) {
  const target = new Date(Date.UTC(dateUtc.getUTCFullYear(), dateUtc.getUTCMonth(), dateUtc.getUTCDate()))
  const dow = target.getUTCDay() || 7
  target.setUTCDate(target.getUTCDate() + 4 - dow)
  const isoYear = target.getUTCFullYear()
  const weekNum = Math.ceil(((target.getTime() - Date.UTC(isoYear, 0, 1)) / 86_400_000 + 1) / 7)
  return `${isoYear}-W${String(weekNum).padStart(2, '0')}`
}

export function shiftUtcDay(dayIso, deltaDays) {
  const [y, m, d] = dayIso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10)
}

export function previousUtcMonth(monthIso) {
  const [y, m] = monthIso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7)
}

export function utcStatsPeriods(nowMs = Date.now()) {
  const now = new Date(nowMs)
  const today = now.toISOString().slice(0, 10)
  const thisMonth = today.slice(0, 7)
  const lastMonth = previousUtcMonth(thisMonth)
  const thisWeek = isoWeekKey(now)
  const lastWeek = isoWeekKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 7)))
  const dayStart14d = shiftUtcDay(today, -13)
  const hourStart7d = `${shiftUtcDay(today, -6)}T00`
  const days14 = Array.from({ length: 14 }, (_, i) => shiftUtcDay(dayStart14d, i))
  return { today, thisWeek, lastWeek, thisMonth, lastMonth, dayStart14d, hourStart7d, days14 }
}

function toCounts(row) {
  if (!row) return EMPTY_COUNTS()
  return {
    users: Number(row.users) || 0,
    pwa_users: Number(row.pwa_users) || 0,
    browser_users: Number(row.browser_users) || 0,
    native_ios_users: Number(row.native_ios_users) || 0,
    native_android_users: Number(row.native_android_users) || 0,
  }
}

export function scalabilityStage(mau) {
  if (mau < 100) return { label: 'Stage 1 (<100 MAU)', note: 'Free tier plenty' }
  if (mau < 1_000) return { label: 'Stage 2 (100-1k MAU)', note: 'Free tier plenty' }
  if (mau < 10_000) return { label: 'Stage 3 (1k-10k MAU)', note: 'Watch 80% free-tier triggers' }
  return { label: 'Stage 4 (10k+ MAU)', note: 'Plan Workers Paid and run staging load tests' }
}

export function buildStatsSummary(rows = [], nowMs = Date.now()) {
  const periods = utcStatsPeriods(nowMs)
  const index = new Map()
  for (const row of rows) {
    index.set(`${row.surface}:${row.period_type}:${row.period_key}`, toCounts(row))
  }
  const get = (surface, type, key) => index.get(`${surface}:${type}:${key}`) ?? EMPTY_COUNTS()

  const peakHour = { key: null, users: 0 }
  for (const row of rows) {
    if (row.surface !== 'app' || row.period_type !== 'hour') continue
    if (row.period_key < periods.hourStart7d) continue
    const users = Number(row.users) || 0
    if (users > peakHour.users || (users === peakHour.users && users > 0 && (peakHour.key === null || row.period_key > peakHour.key))) {
      peakHour.key = row.period_key
      peakHour.users = users
    }
  }

  const app = {
    total: get('app', 'total', 'all'),
    today: get('app', 'day', periods.today),
    todayNew: get('app', 'new_day', periods.today).users,
    thisWeek: get('app', 'week', periods.thisWeek),
    lastWeek: get('app', 'week', periods.lastWeek),
    thisMonth: get('app', 'month', periods.thisMonth),
    lastMonth: get('app', 'month', periods.lastMonth),
    peakHour7d: peakHour,
    daily14d: periods.days14.map((day) => ({
      day,
      dau: get('app', 'day', day).users,
      newInstalls: get('app', 'new_day', day).users,
    })),
  }

  const landing = {
    total: get('landing', 'total', 'all'),
    today: get('landing', 'day', periods.today),
    todayNew: get('landing', 'new_day', periods.today).users,
    thisWeek: get('landing', 'week', periods.thisWeek),
    thisMonth: get('landing', 'month', periods.thisMonth),
  }

  const estD1WritesToday = app.today.users * 2 + app.todayNew * 2 + landing.today.users * 2 + landing.todayNew * 2
  const estFunctionCallsToday = app.today.users + landing.today.users
  const stage = scalabilityStage(app.thisMonth.users)

  return {
    generatedAt: new Date(nowMs).toISOString(),
    periods: {
      today: periods.today,
      thisWeek: periods.thisWeek,
      lastWeek: periods.lastWeek,
      thisMonth: periods.thisMonth,
      lastMonth: periods.lastMonth,
    },
    app,
    landing,
    scalability: {
      stage: stage.label,
      stageNote: stage.note,
      estD1WritesToday,
      d1WriteLimit: D1_FREE_WRITES_PER_DAY,
      d1WriteWarn: estD1WritesToday >= D1_FREE_WRITES_PER_DAY * WARN_RATIO,
      estFunctionCallsToday,
      functionCallLimit: FUNCTIONS_FREE_REQUESTS_PER_DAY,
      functionCallWarn: estFunctionCallsToday >= FUNCTIONS_FREE_REQUESTS_PER_DAY * WARN_RATIO,
    },
  }
}

const pct = (value, limit) => `${((value / limit) * 100).toFixed(2)}%`
const fmt = (n) => n.toLocaleString('en-US')

export function formatStatsReport(summary, { dbName, mode }) {
  const { app, landing, periods, scalability } = summary
  const lines = [
    `C' Lifts Anonymous Usage Stats (${dbName}, ${mode})`,
    `Generated: ${summary.generatedAt}`,
    '',
    'App (clifts.ghostaistudio.dev)',
    `  Total installs:      ${fmt(app.total.users)} (PWA: ${fmt(app.total.pwa_users)}, Browser: ${fmt(app.total.browser_users)}, iOS: ${fmt(app.total.native_ios_users)}, Android: ${fmt(app.total.native_android_users)})`,
    `  Today DAU (${periods.today}): ${fmt(app.today.users)} (${fmt(app.todayNew)} new)`,
    `  This week (${periods.thisWeek}): ${fmt(app.thisWeek.users)} WAU | Last week (${periods.lastWeek}): ${fmt(app.lastWeek.users)} WAU`,
    `  This month (${periods.thisMonth}):   ${fmt(app.thisMonth.users)} MAU | Last month (${periods.lastMonth}): ${fmt(app.lastMonth.users)} MAU`,
    `  Peak UTC hour (7d):  ${app.peakHour7d.key ? `${app.peakHour7d.key}:00Z (${fmt(app.peakHour7d.users)} users)` : 'none yet'}`,
    '',
    '  Last 14 days (UTC):',
    '    Date        DAU   New',
  ]

  for (const d of app.daily14d) {
    lines.push(`    ${d.day}  ${String(d.dau).padStart(4)}  ${String(d.newInstalls).padStart(4)}`)
  }

  lines.push(
    '',
    'Landing (get.clifts.ghostaistudio.dev)',
    `  All-time unique:     ${fmt(landing.total.users)}`,
    `  Today (${periods.today}):  ${fmt(landing.today.users)} | This week (${periods.thisWeek}): ${fmt(landing.thisWeek.users)} | This month (${periods.thisMonth}): ${fmt(landing.thisMonth.users)}`,
    '',
    'Scalability Headroom (Cloudflare Free Tier)',
    `  Current stage:       ${scalability.stage} - ${scalability.stageNote}`,
    `  Est. D1 writes/day:  ~${fmt(scalability.estD1WritesToday)} / ${fmt(scalability.d1WriteLimit)} (${pct(scalability.estD1WritesToday, scalability.d1WriteLimit)})${scalability.d1WriteWarn ? ' [WARN >=80%]' : ''}`,
    `  Est. Fn calls/day:   ~${fmt(scalability.estFunctionCallsToday)} / ${fmt(scalability.functionCallLimit)} (${pct(scalability.estFunctionCallsToday, scalability.functionCallLimit)})${scalability.functionCallWarn ? ' [WARN >=80%]' : ''}`,
  )
  return lines.join('\n')
}

export function buildStatsSql(nowMs = Date.now()) {
  const p = utcStatsPeriods(nowMs)
  return [
    'SELECT surface, period_type, period_key, users, pwa_users, browser_users, native_ios_users, native_android_users',
    'FROM usage_counters',
    `WHERE period_type = 'total'`,
    `   OR (period_type IN ('day', 'new_day') AND period_key BETWEEN '${p.dayStart14d}' AND '${p.today}')`,
    `   OR (period_type = 'week' AND period_key IN ('${p.thisWeek}', '${p.lastWeek}'))`,
    `   OR (period_type = 'month' AND period_key IN ('${p.thisMonth}', '${p.lastMonth}'))`,
    `   OR (period_type = 'hour' AND period_key >= '${p.hourStart7d}')`,
    'ORDER BY surface, period_type, period_key;',
  ].join(' ')
}

function runWranglerQuery(dbName, modeFlag, sql) {
  const args = ['wrangler', 'd1', 'execute', dbName, modeFlag, '--json', '--command', sql]
  let res
  if (process.platform === 'win32') {
    const npxCli = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js')
    if (existsSync(npxCli)) {
      res = spawnSync(process.execPath, [npxCli, ...args], {
        encoding: 'utf8',
        env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
      })
    } else {
      res = spawnSync('npx.cmd', args, {
        encoding: 'utf8',
        shell: true,
        env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
      })
    }
  } else {
    res = spawnSync('npx', args, {
      encoding: 'utf8',
      env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
    })
  }

  if (res.error) throw res.error
  if (res.status !== 0) {
    throw new Error((res.stderr || res.stdout || `wrangler exited with code ${res.status}`).trim())
  }
  const parsed = JSON.parse(res.stdout)
  return Array.isArray(parsed) ? (parsed[0]?.results ?? []) : (parsed.results ?? [])
}

function main() {
  const argv = new Set(process.argv.slice(2))
  const isLocal = argv.has('--local')
  const isPreview = argv.has('--preview')
  const asJson = argv.has('--json')

  const dbName = isPreview ? 'clifts-metrics-preview' : 'clifts-metrics'
  const modeFlag = isLocal ? '--local' : '--remote'
  const nowMs = Date.now()
  const rows = runWranglerQuery(dbName, modeFlag, buildStatsSql(nowMs))
  const summary = buildStatsSummary(rows, nowMs)

  if (asJson) {
    console.log(JSON.stringify(summary, null, 2))
  } else {
    console.log(formatStatsReport(summary, { dbName, mode: isLocal ? 'local' : 'remote' }))
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main()
  } catch (err) {
    console.error(`Failed to read stats: ${err instanceof Error ? err.message : String(err)}`)
    process.exit(1)
  }
}
