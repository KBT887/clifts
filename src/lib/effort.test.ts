import { describe, expect, it } from 'vitest'
import restTimerDockSrc from '../screens/live/RestTimerDock.tsx?raw'
import setTimelineSrc from '../screens/live/SetTimeline.tsx?raw'
import historySheetSrc from '../screens/live/HistorySheet.tsx?raw'
import setRowSrc from '../screens/log/SetRow.tsx?raw'
import { cleanRepsLeft, EFFORT_OPTIONS, formatRepsLeft, rpeToRepsLeft } from './effort'

describe('effort helper ("Reps left")', () => {
  it('exposes the 4 plain-language effort options in order', () => {
    expect(EFFORT_OPTIONS).toEqual([
      { value: 0, label: '0', long: '0 left' },
      { value: 1, label: '1', long: '1 left' },
      { value: 2, label: '2', long: '2 left' },
      { value: 3, label: '3+', long: '3+ left' },
    ])
  })

  it('validates and clamps reps-left integers cleanly', () => {
    expect(cleanRepsLeft(0)).toBe(0)
    expect(cleanRepsLeft(1)).toBe(1)
    expect(cleanRepsLeft(2)).toBe(2)
    expect(cleanRepsLeft(3)).toBe(3)
    expect(cleanRepsLeft(4)).toBe(3)
    expect(cleanRepsLeft(10)).toBe(3)

    expect(cleanRepsLeft(-1)).toBeNull()
    expect(cleanRepsLeft(11)).toBeNull()
    expect(cleanRepsLeft(1.5)).toBeNull()
    expect(cleanRepsLeft(Number.NaN)).toBeNull()
    expect(cleanRepsLeft(Number.POSITIVE_INFINITY)).toBeNull()
    expect(cleanRepsLeft('2')).toBeNull()
    expect(cleanRepsLeft(null)).toBeNull()
    expect(cleanRepsLeft(undefined)).toBeNull()
  })

  it('maps Strong numeric ratings (5..10) to RepsLeft (0..3) and ignores out-of-range or blank values', () => {
    expect(rpeToRepsLeft(10)).toBe(0)
    expect(rpeToRepsLeft(9.5)).toBe(0)
    expect(rpeToRepsLeft('10')).toBe(0)
    expect(rpeToRepsLeft('9,5')).toBe(0)

    expect(rpeToRepsLeft(9)).toBe(1)
    expect(rpeToRepsLeft(8.5)).toBe(1)
    expect(rpeToRepsLeft('9')).toBe(1)

    expect(rpeToRepsLeft(8)).toBe(2)
    expect(rpeToRepsLeft(7.5)).toBe(2)
    expect(rpeToRepsLeft('8')).toBe(2)

    expect(rpeToRepsLeft(7)).toBe(3)
    expect(rpeToRepsLeft(5)).toBe(3)
    expect(rpeToRepsLeft('6.5')).toBe(3)

    expect(rpeToRepsLeft(4.5)).toBeNull()
    expect(rpeToRepsLeft(0)).toBeNull()
    expect(rpeToRepsLeft(10.5)).toBeNull()
    expect(rpeToRepsLeft('')).toBeNull()
    expect(rpeToRepsLeft('   ')).toBeNull()
    expect(rpeToRepsLeft('abc')).toBeNull()
    expect(rpeToRepsLeft(null)).toBeNull()
    expect(rpeToRepsLeft(undefined)).toBeNull()
  })

  it('formats stored effort values into plain badges', () => {
    expect(formatRepsLeft(0)).toBe('0 left')
    expect(formatRepsLeft(1)).toBe('1 left')
    expect(formatRepsLeft(2)).toBe('2 left')
    expect(formatRepsLeft(3)).toBe('3+ left')

    expect(formatRepsLeft(null)).toBeNull()
    expect(formatRepsLeft(undefined)).toBeNull()
    expect(formatRepsLeft(-1)).toBeNull()
    expect(formatRepsLeft(4)).toBeNull()
    expect(formatRepsLeft(Number.NaN)).toBeNull()
  })

  it('keeps user-facing UI source files completely free of jargon labels', () => {
    const uiFiles: readonly [string, string][] = [
      ['src/screens/live/RestTimerDock.tsx', restTimerDockSrc],
      ['src/screens/live/SetTimeline.tsx', setTimelineSrc],
      ['src/screens/live/HistorySheet.tsx', historySheetSrc],
      ['src/screens/log/SetRow.tsx', setRowSrc],
    ]
    const banned = /\b(?:RPE|RIR)\b/i
    for (const [rel, content] of uiFiles) {
      expect(content, `${rel} must not contain RPE or RIR`).not.toMatch(banned)
      expect(content, `${rel} must not contain uppercase RPE`).not.toContain('RPE')
      expect(content, `${rel} must not contain uppercase RIR`).not.toContain('RIR')
    }
  })
})
