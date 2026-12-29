import { describe, expect, it } from 'vitest'
import { buildStatsSql, buildStatsSummary, formatStatsReport, scalabilityStage } from './stats.mjs'

const NOW = Date.UTC(2026, 11, 20, 15, 0, 0) // 2026-12-20T15:00:00Z (Sunday, 2026-W51)

describe('scripts/stats.mjs', () => {
  it('handles an empty database cleanly with zero counts and Stage 1 headroom', () => {
    const summary = buildStatsSummary([], NOW)
    expect(summary.periods).toEqual({
      today: '2026-12-20',
      thisWeek: '2026-W51',
      lastWeek: '2026-W50',
      thisMonth: '2026-12',
      lastMonth: '2026-11',
    })
    expect(summary.app.total.users).toBe(0)
    expect(summary.app.today.users).toBe(0)
    expect(summary.app.todayNew).toBe(0)
    expect(summary.app.daily14d).toHaveLength(14)
    expect(summary.app.daily14d[0].day).toBe('2026-12-07')
    expect(summary.app.daily14d[13].day).toBe('2026-12-20')
    expect(summary.app.peakHour7d).toEqual({ key: null, users: 0 })
    expect(summary.landing.total.users).toBe(0)
    expect(summary.scalability.stage).toBe('Stage 1 (<100 MAU)')
    expect(summary.scalability.estD1WritesToday).toBe(0)
    expect(summary.scalability.d1WriteWarn).toBe(false)

    const report = formatStatsReport(summary, { dbName: 'clifts-metrics', mode: 'remote' })
    expect(report).toContain('Total installs:      0')
    expect(report).toContain('Peak UTC hour (7d):  none yet')
    expect(report).toContain('Stage 1 (<100 MAU)')
  })

  it('aggregates platform splits, peak UTC hour, landing counts, and 80% warning flags', () => {
    const rows = [
      { surface: 'app', period_type: 'total', period_key: 'all', users: 1200, pwa_users: 700, browser_users: 350, native_ios_users: 100, native_android_users: 50 },
      { surface: 'app', period_type: 'day', period_key: '2026-12-20', users: 20_000, pwa_users: 12_000, browser_users: 8_000, native_ios_users: 0, native_android_users: 0 },
      { surface: 'app', period_type: 'new_day', period_key: '2026-12-20', users: 20_000, pwa_users: 12_000, browser_users: 8_000, native_ios_users: 0, native_android_users: 0 },
      { surface: 'app', period_type: 'week', period_key: '2026-W51', users: 450 },
      { surface: 'app', period_type: 'week', period_key: '2026-W50', users: 380 },
      { surface: 'app', period_type: 'month', period_key: '2026-12', users: 1200 },
      { surface: 'app', period_type: 'month', period_key: '2026-11', users: 800 },
      { surface: 'app', period_type: 'hour', period_key: '2026-12-19T18', users: 54 },
      { surface: 'app', period_type: 'hour', period_key: '2026-12-20T12', users: 89 },
      { surface: 'app', period_type: 'hour', period_key: '2026-12-10T12', users: 999 }, // outside 7d window
      { surface: 'landing', period_type: 'total', period_key: 'all', users: 3000 },
      { surface: 'landing', period_type: 'day', period_key: '2026-12-20', users: 50 },
      { surface: 'landing', period_type: 'new_day', period_key: '2026-12-20', users: 40 },
      { surface: 'landing', period_type: 'week', period_key: '2026-W51', users: 210 },
      { surface: 'landing', period_type: 'month', period_key: '2026-12', users: 900 },
    ]
    const summary = buildStatsSummary(rows, NOW)
    expect(summary.app.peakHour7d).toEqual({ key: '2026-12-20T12', users: 89 })
    expect(summary.scalability.stage).toBe('Stage 3 (1k-10k MAU)')
    expect(summary.scalability.estD1WritesToday).toBe(80_180)
    expect(summary.scalability.d1WriteWarn).toBe(true)
    expect(summary.scalability.functionCallWarn).toBe(false)

    const report = formatStatsReport(summary, { dbName: 'clifts-metrics', mode: 'remote' })
    expect(report).toContain('[WARN >=80%]')
    expect(report).toContain('2026-12-20T12:00Z (89 users)')
    expect(buildStatsSql(NOW)).toContain("BETWEEN '2026-12-07' AND '2026-12-20'")
  })

  it('classifies scalability stages cleanly at boundaries', () => {
    expect(scalabilityStage(99).label).toBe('Stage 1 (<100 MAU)')
    expect(scalabilityStage(100).label).toBe('Stage 2 (100-1k MAU)')
    expect(scalabilityStage(999).label).toBe('Stage 2 (100-1k MAU)')
    expect(scalabilityStage(1000).label).toBe('Stage 3 (1k-10k MAU)')
    expect(scalabilityStage(10_000).label).toBe('Stage 4 (10k+ MAU)')
  })
})
