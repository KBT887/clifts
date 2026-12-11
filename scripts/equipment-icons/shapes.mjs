// Path helpers for studio-lit physical hardware equipment icons (48x48 viewBox).
// Filled gradient layers hold arrays of individual shapes so each physical part gets its own localized cylindrical gradient.
const n = (v) => String(Math.round(v * 10) / 10)

/** Axis-aligned rounded rectangle using compact quadratic corners. */
export function rr(x, y, w, h, r = 1.5) {
  r = Math.min(r, w / 2, h / 2)
  const sw = n(w - 2 * r)
  const sh = n(h - 2 * r)
  const nr = n(r)
  return `M${n(x + r)} ${n(y)}h${sw}q${nr} 0 ${nr} ${nr}v${sh}q0 ${nr} -${nr} ${nr}h-${sw}q-${nr} 0 -${nr} -${nr}v-${sh}q0 -${nr} ${nr} -${nr}z`
}

/** Chamfered octagonal urethane/rubber head (matches MiniLoad's dumbbell head geometry). */
export function chamfer(x, y, w, h, bev = 1.8) {
  const r = x + w
  const b = y + h
  return `M${n(x + bev)} ${n(y)}H${n(r - bev)}L${n(r)} ${n(y + bev)}V${n(b - bev)}L${n(r - bev)} ${n(b)}H${n(x + bev)}L${n(x)} ${n(b - bev)}V${n(y + bev)}Z`
}

/** Full circle (rollers, pulleys, pivot bolts, bore holes, face-on bumper plates). */
export function circle(cx, cy, r) {
  return `M${n(cx - r)} ${n(cy)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0z`
}

/** Even-odd ring (e.g. face-on bumper plate with steel hub opening or outer flange). */
export function ring(cx, cy, rOut, rIn) {
  return circle(cx, cy, rOut) + circle(cx, cy, rIn)
}

/** Soft studio floor contact shadow ellipse. */
export function ellipse(cx, cy, rx, ry) {
  return `M${n(cx - rx)} ${n(cy)}a${n(rx)} ${n(ry)} 0 1 0 ${n(2 * rx)} 0a${n(rx)} ${n(ry)} 0 1 0 ${n(-2 * rx)} 0z`
}

/** Open polyline stroke through the given points: seg(x1, y1, x2, y2, ...). */
export function seg(...p) {
  let d = `M${n(p[0])} ${n(p[1])}`
  for (let i = 2; i < p.length; i += 2) d += `L${n(p[i])} ${n(p[i + 1])}`
  return d
}

/** Rounded bar/pad/tube of thickness `t` whose centre line runs from (x1, y1) to (x2, y2). */
export function bar(x1, y1, x2, y2, t, r = 1.5) {
  const len = Math.hypot(x2 - x1, y2 - y1)
  const ux = (x2 - x1) / len
  const uy = (y2 - y1) / len
  r = Math.min(r, t / 2, len / 2)
  const pt = (lx, ly) => `${n(x1 + lx * ux - ly * uy)} ${n(y1 + lx * uy + ly * ux)}`
  const h = t / 2
  const q = (cx, cy, ex, ey) => `Q${pt(cx, cy)} ${pt(ex, ey)}`
  return `M${pt(r, -h)}L${pt(len - r, -h)}${q(len, -h, len, -h + r)}L${pt(len, h - r)}${q(len, h, len - r, h)}L${pt(r, h)}${q(0, h, 0, h - r)}L${pt(0, -h + r)}${q(0, -h, r, -h)}z`
}

/** Cylindrical rounded-end tube of diameter `t` from (x1, y1) to (x2, y2). */
export function tube(x1, y1, x2, y2, t) {
  return bar(x1, y1, x2, y2, t, t / 2)
}

/** Closed polygon for odd solid shapes (footplate wedge, gusset, collar). */
export function poly(...p) {
  return seg(...p) + 'z'
}

/** Crisp top bevel catch-light along an axis-aligned pad/plate. */
export function edgeTop(x, y, w, inset = 1.2) {
  return seg(x + inset, y + 0.65, x + w - inset, y + 0.65)
}

/** Crisp catch-light along the upper-left/top edge of an angled bar from (x1, y1) to (x2, y2). */
export function edgeBar(x1, y1, x2, y2, t, inset = 1.4) {
  const len = Math.hypot(x2 - x1, y2 - y1)
  const ux = (x2 - x1) / len
  const uy = (y2 - y1) / len
  // Pick the normal pointing upward (smaller y) so key light always hits the top bevel.
  let nx = -uy
  let ny = ux
  if (ny > 0) {
    nx = -nx
    ny = -ny
  }
  const off = t / 2 - 0.7
  return seg(
    x1 + ux * inset + nx * off,
    y1 + uy * inset + ny * off,
    x2 - ux * inset + nx * off,
    y2 - uy * inset + ny * off,
  )
}

/** Top curved specular rim highlight arc on a circle (rollers, pulleys, plates). */
export function edgeArc(cx, cy, r) {
  const ir = Math.max(0.5, r - 0.75)
  const a1 = -Math.PI * 0.78
  const a2 = -Math.PI * 0.22
  return `M${n(cx + Math.cos(a1) * ir)} ${n(cy + Math.sin(a1) * ir)}A${n(ir)} ${n(ir)} 0 0 1 ${n(cx + Math.cos(a2) * ir)} ${n(cy + Math.sin(a2) * ir)}`
}

/** Machined knurling tick marks across a horizontal bar segment. */
export function knurl(x1, x2, yTop, yBot, step = 1.5) {
  let d = ''
  for (let x = x1; x <= x2 + 0.01; x += step) d += seg(x, yTop, x, yBot)
  return d
}

/**
 * Generates a studio-lit pin-loaded cast-iron weight stack matching MiniLoad's cable stack language:
 * chrome guide rods, beveled cast-iron plates (engaged vs resting), pin bores, top edge highlights,
 * and a protruding chrome selector pin.
 */
export function weightStack({
  x,
  y,
  w,
  count = 4,
  plateH = 2.45,
  gap = 0.75,
  engaged = 2,
  guideTop = y - 8,
  pinSide = 'right',
  pinLen = 2.6,
}) {
  const step = plateH + gap
  const stackBottom = y + (count - 1) * step + plateH
  const baseY = stackBottom + 0.6
  const baseH = 1.5
  const rodW = 1.15
  const rodInset = Math.max(1.1, w * 0.14)
  const leftRodX = x + rodInset
  const rightRodX = x + w - rodInset - rodW
  const cx = x + w / 2

  const steelH = [
    rr(leftRodX, guideTop, rodW, baseY - guideTop + 0.4, 0.4),
    rr(rightRodX, guideTop, rodW, baseY - guideTop + 0.4, 0.4),
  ]
  const stackActive = []
  const stackRest = [rr(x - 0.5, baseY, w + 1, baseH, 0.6)]
  const steelFront = [rr(cx - 1.5, y - 1.9, 3, 1.8, 0.55)]
  let bore = ''
  let edge = ''

  for (let i = 0; i < count; i++) {
    const py = y + i * step
    const plate = rr(x, py, w, plateH, 0.65)
    if (i < engaged) stackActive.push(plate)
    else stackRest.push(plate)
    edge += edgeTop(x, py, w, 0.8)
    const isPin = i === engaged - 1
    if (isPin) {
      steelFront.push(circle(cx, py + plateH / 2, 0.75))
      if (pinSide !== 'none') {
        const pinY = py + plateH / 2
        if (pinSide === 'right') {
          steelFront.push(rr(x + w - 0.2, pinY - 0.55, pinLen * 0.55, 1.1, 0.3))
          steelFront.push(rr(x + w + pinLen * 0.4, pinY - 1.25, pinLen * 0.85, 2.5, 0.75))
        } else {
          steelFront.push(rr(x - pinLen * 0.55 + 0.2, pinY - 0.55, pinLen * 0.55, 1.1, 0.3))
          steelFront.push(rr(x - pinLen * 1.25, pinY - 1.25, pinLen * 0.85, 2.5, 0.75))
        }
      }
    } else {
      bore += circle(cx, py + plateH / 2, 0.62)
    }
  }

  return { steelH, stackActive, stackRest, steelFront, bore, edge }
}

/** Merges multiple layer objects returned by helpers (arrays concatenated, strings joined). */
export function mergeLayers(...parts) {
  const out = {}
  const ARRAY_KEYS = new Set(['shroud', 'steelH', 'steelV', 'steelD', 'stackRest', 'stackActive', 'pad', 'plateBlue', 'plateGreen', 'plateYellow', 'plateRed', 'steelFront'])
  for (const part of parts) {
    if (!part) continue
    for (const [k, v] of Object.entries(part)) {
      if (v === undefined || v === '' || (Array.isArray(v) && v.length === 0)) continue
      if (ARRAY_KEYS.has(k)) {
        const arr = Array.isArray(v) ? v : [v]
        out[k] = out[k] ? [...out[k], ...arr] : [...arr]
      } else {
        out[k] = out[k] ? out[k] + v : v
      }
    }
  }
  return out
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
