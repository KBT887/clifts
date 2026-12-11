import { describe, expect, it } from 'vitest'
import { buildCrashLog } from './crashLog'

describe('buildCrashLog', () => {
  it('has the error and environment, and caps long text', () => {
    const err = new TypeError('x'.repeat(1000))
    const log = buildCrashLog(err, '\n    at Foo', '1.2.3', 'UA/1', new Date('2026-12-11T00:00:00Z'))
    expect(log).toContain('Time: 2026-12-11T00:00:00.000Z')
    expect(log).toContain('App version: 1.2.3')
    expect(log).toContain('Browser: UA/1')
    expect(log).toContain('Error: TypeError: ')
    expect(log).toContain('at Foo')
    expect(log).not.toContain('x'.repeat(301))
  })

  it('accepts a thrown non-Error', () => {
    expect(buildCrashLog('boom', null, '0', 'UA')).toContain('Error: Error: boom')
  })
})
