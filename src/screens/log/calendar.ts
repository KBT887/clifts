import type { Session } from '../../db/schema'
import { dayIndex } from '../../lib/week'

export interface DayInfo {
  count: number
  /** True when every session that day was marked as an off day. */
  offOnly: boolean
}

/** Weeks of a month, Monday first; days outside the month are null. `month` is 0-11. */
export function monthGrid(year: number, month: number): (number | null)[][] {
  const lead = dayIndex(new Date(year, month, 1))
  const days = new Date(year, month + 1, 0).getDate()
  const cells: (number | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)]
  while (cells.length % 7) cells.push(null)
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7))
}

/** Day of month (local time) -> what was trained that day. A workout counts on the day it started. */
export function dayInfoByDate(sessions: Session[], year: number, month: number): Map<number, DayInfo> {
  const out = new Map<number, DayInfo>()
  for (const s of sessions) {
    const d = new Date(s.startedAt)
    if (d.getFullYear() !== year || d.getMonth() !== month) continue
    const cur = out.get(d.getDate()) ?? { count: 0, offOnly: true }
    out.set(d.getDate(), { count: cur.count + 1, offOnly: cur.offOnly && s.isOffDayFrozen })
  }
  return out
}
