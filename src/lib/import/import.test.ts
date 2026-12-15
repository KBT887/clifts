import { describe, expect, it } from 'vitest'
import { LIFTS } from '../../data/lifts'
import { csvRows, detectDelimiter, parseNumber } from './csv'
import { makeMatcher, nameKey, searchLifts } from './match'
import { parseExportDate, parseImportCsv } from './parse'
import manifestText from './fixtures/manifest.json?raw'

const files = import.meta.glob<string>('./fixtures/*.csv', { query: '?raw', import: 'default', eager: true })
const manifest = JSON.parse(manifestText) as {
  custom: string[]
  files: Record<string, { rows: number; workouts: number; sets: number; cardio: number; noReps: number; restTimer: number; unreadable: number }>
}
const fixture = (f: string) => files[`./fixtures/${f}`]
const rows = (text: string, d: ',' | ';' = ',') => [...csvRows(text, d)]

describe('csv tokenizer', () => {
  it('handles quotes, escaped quotes, delimiters and newlines inside quotes', () => {
    expect(rows('a,"b,c","say ""hi""","line1\nline2"\n1,2,3,4')).toEqual([
      ['a', 'b,c', 'say "hi"', 'line1\nline2'],
      ['1', '2', '3', '4'],
    ])
  })
  it('drops a BOM, reads CRLF, keeps empty fields and a last line without newline', () => {
    expect(rows('﻿a,b\r\n,\r\nx,"y"')).toEqual([['a', 'b'], ['', ''], ['x', 'y']])
  })
  it('keeps CRLF inside quotes and tolerates an unclosed quote', () => {
    expect(rows('"a\r\nb",c\r\n')).toEqual([['a\r\nb', 'c']])
    expect(rows('"open,1\n2')).toEqual([['open,1\n2']])
  })
  it('splits on semicolons when asked', () => {
    expect(rows('a;"b;c";62,5', ';')).toEqual([['a', 'b;c', '62,5']])
  })
  it('detects the delimiter from the header line only', () => {
    expect(detectDelimiter('Date;Workout Name;Weight\n1,2,3,4,5')).toBe(';')
    expect(detectDelimiter('title,"a;b;c;d",x')).toBe(',')
  })
  it('reads decimal commas and thousands separators', () => {
    expect([parseNumber('62,5'), parseNumber('62.5'), parseNumber('1.234,5'), parseNumber('1,234.5'), parseNumber(' ')]).toEqual([62.5, 62.5, 1234.5, 1234.5, 0])
    expect(parseNumber('abc')).toBeNaN()
    expect(parseNumber('1e5')).toBeNaN()
  })
})

describe('dates', () => {
  it('reads Strong, older Strong and Hevy dates as local time', () => {
    expect(parseExportDate('2022-11-14 07:15:24')).toBe(new Date(2022, 10, 14, 7, 15, 24).toISOString())
    expect(parseExportDate('11/14/2022')).toBe(new Date(2022, 10, 14).toISOString())
    expect(parseExportDate('26 Nov 2024, 18:30')).toBe(new Date(2024, 10, 26, 18, 30).toISOString())
    expect(parseExportDate('31 Feb 2024, 18:30')).toBeNull()
    expect(parseExportDate('yesterday')).toBeNull()
  })
})

describe('format detection', () => {
  it('rejects files that are not Strong or Hevy exports', async () => {
    const r = await parseImportCsv('name,age\nAl,3\n')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(/not a Strong or Hevy export/)
    expect((await parseImportCsv('')).ok).toBe(false)
  })
  it('reads the current Strong header with W/D/F set orders and rest timer rows', async () => {
    const csv = [
      'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE',
      '2024-01-02 18:00:00,"Upper",1h 5m,"Bench Press (Barbell)",W,95,5,0,0,"","",',
      '2024-01-02 18:00:00,"Upper",1h 5m,"Bench Press (Barbell)",1,74.99999999999999,8,0,0,"","",8',
      '2024-01-02 18:00:00,"Upper",1h 5m,"Bench Press (Barbell)",F,185,6,0,0,"","",',
      '2024-01-02 18:00:00,"Upper",1h 5m,"Bench Press (Barbell)",D,135,10,0,0,"","",',
      '2024-01-02 18:00:00,"Upper",1h 5m,"Bench Press (Barbell)",Rest Timer,0,0,0,90,"","",',
      '2024-01-02 18:00:00,"Upper",1h 5m,"Running",1,0,0,5,1500,"","",',
    ].join('\n')
    const r = await parseImportCsv(csv)
    if (!r.ok) throw new Error(r.error)
    expect(r.format).toBe('strong')
    expect(r.unitUnknown).toBe(true)
    expect(r.workouts).toHaveLength(1)
    expect(r.workouts[0].completedAt).toBe(new Date(2024, 0, 2, 19, 5).toISOString())
    expect(r.workouts[0].sets.map((s) => [s.setType, s.weight])).toEqual([
      ['warmup', 95],
      ['working', 75],
      ['failure', 185],
      ['drop', 135],
    ])
    expect(r.skipped).toEqual({ cardio: 1, noReps: 0, restTimer: 1, unreadable: 0 })
  })
  it('reads Hevy set types and the unit from the weight column', async () => {
    const csv = [
      'title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe',
      '"Pull","23 Mar 2026, 13:54","23 Mar 2026, 14:42","","Lat Pulldown (Cable)",,"",0,"warmup",20,12,,,',
      '"Pull","23 Mar 2026, 13:54","23 Mar 2026, 14:42","","Lat Pulldown (Cable)",,"",1,"normal",27.2,12,,,',
      '"Pull","23 Mar 2026, 13:54","23 Mar 2026, 14:42","","Lat Pulldown (Cable)",,"",2,"drop_set",20,15,,,',
      '"Pull","23 Mar 2026, 13:54","23 Mar 2026, 14:42","","Pull Up",,"",0,"failure",,9,,,',
      '"Pull","23 Mar 2026, 13:54","23 Mar 2026, 14:42","","Plank",,"",0,"normal",,,,60,',
    ].join('\n')
    const r = await parseImportCsv(csv)
    if (!r.ok) throw new Error(r.error)
    expect(r.format).toBe('hevy')
    expect(r.unitUnknown).toBe(false)
    expect(r.workouts[0].completedAt).toBe(new Date(2026, 2, 23, 14, 42).toISOString())
    expect(r.workouts[0].sets.map((s) => [s.setType, s.weight, s.unit])).toEqual([
      ['warmup', 20, 'kg'],
      ['working', 27.2, 'kg'],
      ['drop', 20, 'kg'],
      ['failure', 0, 'kg'],
    ])
    expect(r.skipped.cardio).toBe(1)
  })

  it('parses Strong per-set notes, Hevy exercise_notes + superset_id, and stays backward-compatible when columns are absent', async () => {
    const strongCsv = [
      'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes',
      '2024-02-01 18:00:00,"Upper",45m,"Bench Press (Barbell)",1,185,8,0,0,"  Pin 4, wide grip  ",""',
    ].join('\n')
    const sr = await parseImportCsv(strongCsv)
    if (!sr.ok) throw new Error(sr.error)
    expect(sr.workouts[0].sets[0].note).toBe('Pin 4, wide grip')
    expect(sr.workouts[0].sets[0].supersetId).toBeUndefined()

    const hevyCsv = [
      'title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_lbs,reps',
      '"Upper","23 Mar 2026, 13:54","23 Mar 2026, 14:42","","Bench Press (Barbell)",0,"Pause on chest",0,"normal",185,8',
      '"Upper","23 Mar 2026, 13:54","23 Mar 2026, 14:42","","Bent Over Row (Barbell)",0,"",0,"normal",155,8',
    ].join('\n')
    const hr = await parseImportCsv(hevyCsv)
    if (!hr.ok) throw new Error(hr.error)
    expect(hr.workouts[0].sets[0]).toMatchObject({ note: 'Pause on chest', supersetId: '0' })
    expect(hr.workouts[0].sets[1].note).toBeUndefined()
    expect(hr.workouts[0].sets[1].supersetId).toBe('0')

    // Backward-compatible minimal headers without notes / exercise_notes / superset_id columns
    const minimalStrong = [
      'Date,Workout Name,Exercise Name,Set Order,Weight,Reps',
      '2024-02-01 18:00:00,"Upper","Bench Press (Barbell)",1,185,8',
    ].join('\n')
    const msr = await parseImportCsv(minimalStrong)
    if (!msr.ok) throw new Error(msr.error)
    expect(msr.workouts[0].sets[0].note).toBeUndefined()

    const minimalHevy = [
      'title,start_time,exercise_title,set_type,weight_lbs,reps',
      '"Upper","23 Mar 2026, 13:54","Bench Press (Barbell)","normal",185,8',
    ].join('\n')
    const mhr = await parseImportCsv(minimalHevy)
    if (!mhr.ok) throw new Error(mhr.error)
    expect(mhr.workouts[0].sets[0].note).toBeUndefined()
    expect(mhr.workouts[0].sets[0].supersetId).toBeUndefined()
  })

  it('maps Strong RPE column to repsLeft (10->0, 9->1, 8->2, 7->3, blank->undefined) and ignores warm-ups', async () => {
    const csv = [
      'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE',
      '2024-03-10 18:00:00,"Upper",50m,"Bench Press (Barbell)",W,95,5,0,0,"","",8',
      '2024-03-10 18:00:00,"Upper",50m,"Bench Press (Barbell)",1,185,8,0,0,"","",10',
      '2024-03-10 18:00:00,"Upper",50m,"Bench Press (Barbell)",2,185,8,0,0,"","",9',
      '2024-03-10 18:00:00,"Upper",50m,"Bench Press (Barbell)",3,185,8,0,0,"","",8',
      '2024-03-10 18:00:00,"Upper",50m,"Bench Press (Barbell)",4,185,8,0,0,"","",7',
      '2024-03-10 18:00:00,"Upper",50m,"Bench Press (Barbell)",5,185,8,0,0,"","",',
    ].join('\n')
    const r = await parseImportCsv(csv)
    if (!r.ok) throw new Error(r.error)
    expect(r.workouts[0].sets.map((s) => s.repsLeft)).toEqual([undefined, 0, 1, 2, 3, undefined])
  })
})

describe('fixtures', () => {
  for (const [file, want] of Object.entries(manifest.files)) {
    it(`${file}: parses with the generator's counts in under 1.5 s`, async () => {
      const text = fixture(file)
      const t0 = performance.now()
      const r = await parseImportCsv(text)
      const ms = performance.now() - t0
      if (!r.ok) throw new Error(r.error)
      expect(want.rows).toBeGreaterThanOrEqual(2000)
      expect(r.rows).toBe(want.rows)
      expect(r.workouts).toHaveLength(want.workouts)
      expect(r.workouts.reduce((n, w) => n + w.sets.length, 0)).toBe(want.sets)
      expect(r.skipped).toEqual({ cardio: want.cardio, noReps: want.noReps, restTimer: want.restTimer, unreadable: want.unreadable })
      expect(r.format).toBe(file.startsWith('hevy') ? 'hevy' : 'strong')
      expect(r.unitUnknown).toBe(file === 'strong-unitless.csv')
      expect(r.workouts.flatMap((w) => w.sets.map((s) => s.setType))).toEqual(expect.arrayContaining(['warmup', 'working', 'drop', 'failure']))
      expect(r.workouts.some((w) => w.notes.includes('\n'))).toBe(true)
      expect(ms).toBeLessThan(1500)
      console.log(`${file}: ${r.rows} rows, ${r.workouts.length} workouts in ${ms.toFixed(0)} ms`)
    })
  }
  it('decimal-comma kg weights keep their fraction', async () => {
    const r = await parseImportCsv(fixture('strong-semicolon-kg.csv'))
    if (!r.ok) throw new Error(r.error)
    expect(r.workouts.flatMap((w) => w.sets).some((s) => s.unit === 'kg' && s.weight % 1 === 0.5)).toBe(true)
  })
})

describe('exercise matching', () => {
  const match = makeMatcher(LIFTS)
  it('matches names and aliases blind to case, punctuation and word order', () => {
    expect(match('Bench Press (Barbell)')).toBe('barbell_bench_press')
    expect(match('  bench press - BARBELL ')).toBe('barbell_bench_press')
    expect(match('Barbell bench press')).toBe('barbell_bench_press')
    expect(match('Zercher Squat (Barbell)')).toBeUndefined()
    expect(nameKey('Café Curl')).toBe('cafe curl')
  })
  it('every fixture name is matched except the custom ones', async () => {
    const r = await parseImportCsv(fixture('hevy-lbs.csv'))
    if (!r.ok) throw new Error(r.error)
    const unmatched = new Set(r.workouts.flatMap((w) => w.sets.map((s) => s.exerciseName)).filter((n) => !match(n)))
    expect([...unmatched].sort()).toEqual([...manifest.custom].sort())
  })
  it('searches lifts by every typed word', () => {
    expect(searchLifts(LIFTS, 'bench barbell').map((l) => l.id)).toContain('barbell_bench_press')
    expect(searchLifts(LIFTS, '')).toEqual([])
  })
})

describe('hostile rows', () => {
  it('skips Hevy set types that name Object prototype members without dropping the good sets', async () => {
    const head = 'title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps'
    const row = (type: string, weight = '60', reps = '8') => `"Push","23 Mar 2026, 13:54","23 Mar 2026, 14:42","","Bench Press (Barbell)",,"",0,"${type}",${weight},${reps}`
    const csv = [head, row('normal'), row('constructor'), row('__proto__'), row('tostring'), row('valueof'), row('hasownproperty'), row('normal', '70', '6')].join('\n')
    const r = await parseImportCsv(csv)
    if (!r.ok) throw new Error(r.error)
    expect(r.workouts).toHaveLength(1)
    expect(r.workouts[0].sets.map((s) => [s.setType, s.weight, s.reps])).toEqual([
      ['working', 60, 8],
      ['working', 70, 6],
    ])
    expect(r.skipped.unreadable).toBe(5)
  })

  it('skips Strong set orders that name Object prototype members, and unknown Hevy months', async () => {
    const csv = [
      'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps',
      '2024-01-02 18:00:00,"Upper",45m,"Bench Press (Barbell)",1,100,5',
      '2024-01-02 18:00:00,"Upper",45m,"Bench Press (Barbell)",constructor,100,5',
      '2024-01-02 18:00:00,"Upper",45m,"Bench Press (Barbell)",toString,100,5',
      '2024-01-02 18:00:00,"Upper",45m,"Bench Press (Barbell)",__proto__,100,5',
      '2024-01-02 18:00:00,"Upper",45m,"Bench Press (Barbell)",2,100,5',
    ].join('\n')
    const r = await parseImportCsv(csv)
    if (!r.ok) throw new Error(r.error)
    expect(r.workouts[0].sets.map((s) => s.setType)).toEqual(['working', 'working'])
    expect(r.skipped.unreadable).toBe(3)
    expect(parseExportDate('26 Con 2024, 18:30')).toBeNull()
    expect(parseExportDate('26 Nov 2024, 18:30')).toBe(new Date(2024, 10, 26, 18, 30).toISOString())
  })

  it('skips absurd or infinite reps and weights as unreadable', async () => {
    const csv = [
      'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps',
      '2024-01-02 18:00:00,"Upper",45m,"Bench Press (Barbell)",1,100,5',
      '2024-01-02 18:00:00,"Upper",45m,"Bench Press (Barbell)",2,100,999999',
      '2024-01-02 18:00:00,"Upper",45m,"Bench Press (Barbell)",3,100,Infinity',
      `2024-01-02 18:00:00,"Upper",45m,"Bench Press (Barbell)",4,100,${'9'.repeat(400)}`,
      '2024-01-02 18:00:00,"Upper",45m,"Bench Press (Barbell)",5,10001,5',
      `2024-01-02 18:00:00,"Upper",45m,"Bench Press (Barbell)",6,${'9'.repeat(400)},5`,
      '2024-01-02 18:00:00,"Upper",45m,"Bench Press (Barbell)",7,10000,10000',
    ].join('\n')
    const r = await parseImportCsv(csv)
    if (!r.ok) throw new Error(r.error)
    expect(r.workouts[0].sets.map((s) => [s.weight, s.reps])).toEqual([
      [100, 5],
      [10000, 10000],
    ])
    expect(r.skipped.unreadable).toBe(5)
  })

  it('caps huge durations at one day instead of failing the whole file', async () => {
    const csv = [
      'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps',
      '2024-01-02 18:00:00,"Upper",99999999999999h,"Bench Press (Barbell)",1,100,5',
      `2024-01-03 18:00:00,"Lower",${'9'.repeat(400)}m,"Squat (Barbell)",1,140,5`,
      '2024-01-04 18:00:00,"Pull",99999999:00,"Deadlift (Barbell)",1,180,5',
      '2024-01-05 18:00:00,"Push",1h 5m,"Bench Press (Barbell)",1,100,5',
    ].join('\n')
    const r = await parseImportCsv(csv)
    if (!r.ok) throw new Error(r.error)
    const day = 86_400_000
    expect(r.workouts.map((w) => Date.parse(w.completedAt) - Date.parse(w.startedAt))).toEqual([day, day, day, 65 * 60_000])
  })
})

describe('fuzz', () => {
  it('1,000 seeded garbled inputs never throw', async () => {
    let seed = 42
    const rand = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      return seed / 0x7fffffff
    }
    const base = fixture('strong-semicolon-kg.csv').slice(0, 4000) + fixture('hevy-lbs.csv').slice(0, 4000)
    const alphabet = ',;"\n\r﻿ 0123456789.-abcWDF'
    for (let i = 0; i < 1000; i++) {
      let text: string
      if (i % 3 === 0) {
        text = Array.from({ length: Math.floor(rand() * 400) }, () => alphabet[Math.floor(rand() * alphabet.length)]).join('')
      } else {
        const chars = [...(i % 2 ? base.slice(0, 4000) : base.slice(4000))]
        for (let k = 0; k < 40; k++) chars[Math.floor(rand() * chars.length)] = alphabet[Math.floor(rand() * alphabet.length)]
        text = chars.slice(0, Math.floor(rand() * chars.length)).join('')
      }
      const r = await parseImportCsv(text)
      expect(typeof r.ok).toBe('boolean')
      if (!r.ok) expect(r.error).not.toMatch(/could not be read/) // the catch-all means an internal exception
      if (r.ok) for (const w of r.workouts) for (const s of w.sets) expect(Number.isFinite(s.weight) && s.reps >= 1).toBe(true)
    }
  })
})
