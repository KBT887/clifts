// Writes deterministic multi-year Strong and Hevy CSV fixtures (2,000+ rows each) plus manifest.json with the
// counts a correct parser must report. Run: node scripts/make-import-fixtures.mjs
// Column layouts follow real exports: Strong `Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,
// Distance,Seconds,Notes,Workout Notes,RPE` (older builds: `Weight Unit`, `;` and decimal commas), Hevy
// `title,start_time,end_time,...,set_type,weight_lbs|weight_kg,...` with dates like `28 Mar 2025, 17:29`.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const outDir = `${root}src/lib/import/fixtures/`
const MIN_ROWS = 2050

// Every built-in alias, read from the catalog so the fixtures exercise the real matcher.
const liftsSrc = readFileSync(`${root}src/data/lifts.ts`, 'utf8')
const ALIASES = [...liftsSrc.matchAll(/^[ \t]*\[('(?:[^'\\]|\\.)*'(?:, *'(?:[^'\\]|\\.)*')*)\]\),?[ \t]*$/gm)]
  .map((m) => m[1].match(/'((?:[^'\\]|\\.)*)'/)[1])
  .filter((a) => !a.endsWith('.')) // a one-line cue array of a lift without aliases
const CUSTOM = ['Zercher Squat (Barbell)', 'Landmine Press', 'Kettlebell Swing']
const NAMES = [...ALIASES, ...CUSTOM]
const BODYWEIGHT = /push up|pull up|chin up|crunch|leg raise|glute bridge|dip/i
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const pad = (n) => String(n).padStart(2, '0')
const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)

/** One synthetic training history: workouts of { start, minutes, name, notes, exercises: [{ name, sets }] }. */
function history(seed, unit) {
  const r = rng(seed)
  const step = unit === 'kg' ? 2.5 : 5
  const workouts = []
  let rows = 0
  let cursor = 0
  for (let i = 0; rows < MIN_ROWS; i++) {
    const start = new Date(2022, 0, 3 + i * 11, 17 + Math.floor(r() * 3), Math.floor(r() * 60))
    const exercises = []
    for (let k = 0; k < 5; k++) {
      const name = NAMES[cursor++ % NAMES.length]
      const bw = BODYWEIGHT.test(name)
      const base = bw ? 0 : step * (4 + (hash(name) % 20)) + step * Math.floor(i / 8)
      const sets = []
      if (!bw) sets.push({ type: 'warmup', weight: Math.max(step, base / 2), reps: 8 })
      for (let s = 0; s < 3; s++) sets.push({ type: 'working', weight: base, reps: 5 + Math.floor(r() * 8) })
      if (r() < 0.25) sets[sets.length - 1].type = 'failure'
      if (!bw && r() < 0.2) sets.push({ type: 'drop', weight: base - step * 2, reps: 10 })
      if (r() < 0.04) sets.push({ type: 'working', weight: base, reps: 0 }) // logged with no reps
      const note = r() < 0.1 ? (r() < 0.5 ? 'Felt strong, "easy" today' : 'Left knee: careful\nwarm up longer') : ''
      exercises.push({ name, sets, note })
      rows += sets.length
    }
    const cardio = i % 4 === 0
    if (cardio) rows++
    workouts.push({ start, minutes: 45 + Math.floor(r() * 50), name: ['Push', 'Pull', 'Legs, heavy', 'Upper', 'Lower'][i % 5], notes: i % 7 === 0 ? 'Gym was busy,\nshort rests' : '', exercises, cardio })
  }
  return workouts
}

function quote(s, delim, always = false) {
  s = String(s)
  return always || s.includes(delim) || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s
}

const fmtNum = (n, decimalComma) => (decimalComma ? String(n).replace('.', ',') : String(n))
const strongDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`
const hevyDate = (d) => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`

function strong({ seed, unit, delim, unitColumn, decimalComma, crlf, bom }) {
  const counts = { rows: 0, workouts: 0, sets: 0, cardio: 0, noReps: 0, restTimer: 0, unreadable: 0, customSets: 0 }
  const header = unitColumn
    ? ['Date', 'Workout Name', 'Exercise Name', 'Set Order', 'Weight', 'Weight Unit', 'Reps', 'RPE', 'Distance', 'Distance Unit', 'Seconds', 'Notes', 'Workout Notes', 'Workout Duration']
    : ['Date', 'Workout Name', 'Duration', 'Exercise Name', 'Set Order', 'Weight', 'Reps', 'Distance', 'Seconds', 'Notes', 'Workout Notes', 'RPE']
  const lines = [header.join(delim)]
  const q = (s) => quote(s, delim, true)
  const n = (x) => quote(fmtNum(x, decimalComma), delim)
  const unitLabel = unit === 'kg' ? 'kg' : 'lbs'
  for (const w of history(seed, unit)) {
    counts.workouts++
    const date = strongDate(w.start)
    const dur = `${Math.floor(w.minutes / 60) ? `${Math.floor(w.minutes / 60)}h ` : ''}${w.minutes % 60}m`
    const row = (ex, order, weight, reps, distance, seconds, note) => {
      counts.rows++
      const f = unitColumn
        ? [date, q(w.name), q(ex), order, n(weight), unitLabel, reps, '', n(distance), distance ? 'km' : '', seconds, q(note), q(w.notes), dur]
        : [date, q(w.name), dur, q(ex), order, n(weight), reps, n(distance), seconds, q(note), q(w.notes), '']
      lines.push(f.join(delim))
    }
    for (const ex of w.exercises) {
      let order = 0
      for (const s of ex.sets) {
        const label = s.type === 'warmup' ? 'W' : s.type === 'drop' ? 'D' : s.type === 'failure' ? 'F' : String(++order)
        row(ex.name, label, s.weight, s.reps, 0, 0, ex.note)
        if (s.reps > 0) {
          counts.sets++
          if (CUSTOM.includes(ex.name)) counts.customSets++
        } else counts.noReps++
      }
      row(ex.name, 'Rest Timer', 0, 0, 0, 90, '')
      counts.restTimer++
    }
    if (w.cardio) {
      row('Running', '1', 0, 0, 5.2, 1680, '')
      counts.cardio++
    }
  }
  const eol = crlf ? '\r\n' : '\n'
  return { text: (bom ? '﻿' : '') + lines.join(eol) + eol, counts }
}

function hevy({ seed, unit }) {
  const counts = { rows: 0, workouts: 0, sets: 0, cardio: 0, noReps: 0, restTimer: 0, unreadable: 0, customSets: 0 }
  const kg = unit === 'kg'
  const header = ['title', 'start_time', 'end_time', 'description', 'exercise_title', 'superset_id', 'exercise_notes', 'set_index', 'set_type', kg ? 'weight_kg' : 'weight_lbs', 'reps', kg ? 'distance_km' : 'distance_miles', 'duration_seconds', 'rpe']
  const lines = [header.join(',')]
  const q = (s) => quote(s, ',', true)
  const TYPE = { warmup: 'warmup', working: 'normal', failure: 'failure', drop: 'drop_set' }
  for (const w of history(seed, unit)) {
    counts.workouts++
    const start = hevyDate(w.start)
    const end = hevyDate(new Date(w.start.getTime() + w.minutes * 60000))
    for (const ex of w.exercises) {
      ex.sets.forEach((s, i) => {
        counts.rows++
        lines.push([q(w.name), q(start), q(end), q(w.notes), q(ex.name), '', q(ex.note), i, q(TYPE[s.type]), s.weight || '', s.reps, '', '', i === 1 ? 8 : ''].join(','))
        if (s.reps > 0) {
          counts.sets++
          if (CUSTOM.includes(ex.name)) counts.customSets++
        } else counts.noReps++
      })
    }
    if (w.cardio) {
      counts.rows++
      counts.cardio++
      lines.push([q(w.name), q(start), q(end), q(w.notes), q('Treadmill'), '', q(''), 0, q('normal'), '', '', kg ? 5.2 : 3.2, 1680, ''].join(','))
    }
  }
  return { text: lines.join('\n') + '\n', counts }
}

const FIXTURES = {
  'strong-comma-lb.csv': () => strong({ seed: 1, unit: 'lb', delim: ',', unitColumn: true, decimalComma: false, crlf: true, bom: true }),
  'strong-semicolon-kg.csv': () => strong({ seed: 2, unit: 'kg', delim: ';', unitColumn: true, decimalComma: true, crlf: false, bom: false }),
  'strong-unitless.csv': () => strong({ seed: 3, unit: 'lb', delim: ',', unitColumn: false, decimalComma: false, crlf: false, bom: false }),
  'hevy-lbs.csv': () => hevy({ seed: 4, unit: 'lb' }),
  'hevy-kg.csv': () => hevy({ seed: 5, unit: 'kg' }),
}

mkdirSync(outDir, { recursive: true })
const manifest = {}
for (const [file, make] of Object.entries(FIXTURES)) {
  const { text, counts } = make()
  writeFileSync(outDir + file, text)
  manifest[file] = counts
}
writeFileSync(outDir + 'manifest.json', JSON.stringify({ custom: CUSTOM, files: manifest }, null, 2) + '\n')
console.log(manifest)
