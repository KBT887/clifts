// Path helpers for the equipment pictograms. Every helper returns an SVG path `d` fragment; join fragments with ''.
const n = (v) => String(Math.round(v * 100) / 100)

/** Axis-aligned rounded rectangle. */
export function rr(x, y, w, h, r = 2) {
  r = Math.min(r, w / 2, h / 2)
  return `M${n(x + r)} ${n(y)}h${n(w - 2 * r)}a${n(r)} ${n(r)} 0 0 1 ${n(r)} ${n(r)}v${n(h - 2 * r)}a${n(r)} ${n(r)} 0 0 1 ${n(-r)} ${n(r)}h${n(-(w - 2 * r))}a${n(r)} ${n(r)} 0 0 1 ${n(-r)} ${n(-r)}v${n(-(h - 2 * r))}a${n(r)} ${n(r)} 0 0 1 ${n(r)} ${n(-r)}z`
}

/** Full circle (use in `mass` for rollers and plates seen face-on, in `frame` for pulleys and pivots). */
export function circle(cx, cy, r) {
  return `M${n(cx - r)} ${n(cy)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0z`
}

/** Straight stroke through the given points: seg(x1, y1, x2, y2, x3, y3, ...). */
export function seg(...p) {
  let d = `M${n(p[0])} ${n(p[1])}`
  for (let i = 2; i < p.length; i += 2) d += `L${n(p[i])} ${n(p[i + 1])}`
  return d
}

/** Rounded bar of thickness `t` whose centre line runs from (x1, y1) to (x2, y2): a pad or plate at any angle. */
export function bar(x1, y1, x2, y2, t, r = 2) {
  const len = Math.hypot(x2 - x1, y2 - y1)
  const a = Math.atan2(y2 - y1, x2 - x1)
  r = Math.min(r, t / 2, len / 2)
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  const pt = (lx, ly) => `${n(x1 + lx * cos - ly * sin)} ${n(y1 + lx * sin + ly * cos)}`
  const h = t / 2
  const arc = (lx, ly) => `A${n(r)} ${n(r)} 0 0 1 ${pt(lx, ly)}`
  return `M${pt(r, -h)}L${pt(len - r, -h)}${arc(len, -h + r)}L${pt(len, h - r)}${arc(len - r, h)}L${pt(r, h)}${arc(0, h - r)}L${pt(0, -h + r)}${arc(r, -h)}z`
}

/** Closed polygon for odd solid shapes (a footplate wedge, a step). */
export function poly(...p) {
  return seg(...p) + 'z'
}

/** The 21 ids, in the order the app lists them. */
export const IDS = [
  'barbell', 'dumbbells', 'ez_bar',
  'flat_bench', 'adjustable_bench', 'squat_rack', 'pull_up_bar', 'dip_bars', 'back_extension_bench',
  'cable_station', 'lat_pulldown', 'cable_row',
  'leg_press', 'leg_extension', 'leg_curl', 'chest_press_machine', 'shoulder_press_machine', 'pec_deck', 'smith_machine', 'calf_raise_machine', 'assisted_machine',
]

export const NAMES = {
  barbell: 'Barbell', dumbbells: 'Dumbbells', ez_bar: 'EZ curl bar', flat_bench: 'Flat bench', adjustable_bench: 'Adjustable bench', squat_rack: 'Squat rack',
  pull_up_bar: 'Pull-up bar', dip_bars: 'Dip bars', back_extension_bench: 'Back extension bench', cable_station: 'Cable station', lat_pulldown: 'Lat pulldown',
  cable_row: 'Seated cable row', leg_press: 'Leg press', leg_extension: 'Leg extension', leg_curl: 'Leg curl', chest_press_machine: 'Chest press machine',
  shoulder_press_machine: 'Shoulder press machine', pec_deck: 'Pec deck', smith_machine: 'Smith machine', calf_raise_machine: 'Calf raise machine',
  assisted_machine: 'Assisted pull-up and dip machine',
}
