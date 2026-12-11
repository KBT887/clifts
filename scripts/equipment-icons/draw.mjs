import { bar, circle, poly, rr, seg } from './shapes.mjs'

const FLOOR = 40.75

// Short quadratic corners keep the repeated solids within the path budget.
function box(x, y, w, h, r) {
  const straightW = w - 2 * r
  const straightH = h - 2 * r
  return `M${x + r} ${y}h${straightW}q${r} 0 ${r} ${r}v${straightH}q0 ${r}-${r} ${r}h-${straightW}q-${r} 0-${r}-${r}v-${straightH}q0-${r} ${r}-${r}z`
}

function tiltedPad(x1, y1, x2, y2, thickness, radius = 2) {
  const length = Math.hypot(x2 - x1, y2 - y1)
  const ux = (x2 - x1) / length
  const uy = (y2 - y1) / length
  const half = thickness / 2
  const end = length - radius
  const edge = half - radius
  const snap = (value) => Math.round(value * 2) / 2
  const point = (x, y) => `${snap(x1 + x * ux - y * uy)} ${snap(y1 + x * uy + y * ux)}`
  const turn = (x, y, a, b) => `Q${point(x, y)} ${point(a, b)}`
  return `M${point(radius, -half)}L${point(end, -half)}`
    + turn(length, -half, length, -edge) + `L${point(length, edge)}`
    + turn(length, half, end, half) + `L${point(radius, half)}`
    + turn(0, half, 0, edge) + `L${point(0, -edge)}`
    + turn(0, -half, radius, -half) + 'z'
}

const foot = (left, right) => seg(left, FLOOR, right, FLOOR)

function stack(x, y, width, height) {
  const gap = (top) => `M${x} ${top}h${width}v1h-${width}z`
  return box(x, y, width, height, 1.5) + gap(y + 3.5) + gap(y + 7.5)
}

// Face-on solid weight plate with hub cutout (even-odd)
const plateFace = (cx, cy, r) => circle(cx, cy, r) + circle(cx, cy, 1.6)

export const ICONS = {
  barbell: {
    frame: seg(3, 24, 45, 24),
    mass: rr(12, 12, 4.5, 24, 1.5) + rr(8, 17, 3, 14, 1.5) + rr(31.5, 12, 4.5, 24, 1.5) + rr(37, 17, 3, 14, 1.5),
  },
  dumbbells: {
    frame: seg(7, 24, 41, 24),
    mass: box(4, 16, 6, 16, 1.5) + box(11.5, 12.5, 9, 23, 2)
      + box(27.5, 12.5, 9, 23, 2) + box(38, 16, 6, 16, 1.5),
  },
  ez_bar: {
    frame: 'M3 24H13Q15 24 16.5 25.5L18 27Q19.5 28.5 21 26L22.5 23.5Q24 21 25.5 23.5L27 26Q28.5 28.5 30 27L31.5 25.5Q33 24 35 24H45',
    mass: rr(7.5, 16, 4, 16, 1.5) + box(36.5, 16, 4, 16, 1.5),
  },
  flat_bench: {
    mass: rr(4, 17, 40, 6.5, 2.5),
    frame: seg(11, 26, 11, FLOOR) + seg(37, 26, 37, FLOOR) + seg(11, 29.5, 37, 29.5) + seg(6, FLOOR, 16, FLOOR) + seg(32, FLOOR, 42, FLOOR),
  },
  adjustable_bench: {
    mass: bar(9.5, 6.5, 22, 28, 6.5, 2.5) + bar(25.5, 29.5, 42.5, 27, 6.5, 2.5),
    frame:
      seg(10, 34.5, 37, 34.5) +
      seg(11, 34.5, 11, FLOOR) +
      seg(36, 34.5, 36, FLOOR) +
      seg(6, FLOOR, 16, FLOOR) +
      seg(31, FLOOR, 41, FLOOR) +
      seg(12.5, 34.5, 16, 20) +
      seg(15.5, 27, 23, 34.5) +
      seg(24.5, 34.5, 24.5, 29.5),
  },
  squat_rack: {
    frame:
      foot(4.5, 44) +
      seg(8, 6, 8, FLOOR) +
      seg(26, 6, 26, FLOOR) +
      seg(8, 6, 26, 6) +
      seg(8, 29, 42, 29) +
      seg(42, 29, 42, 26.5) +
      seg(26, 23, 31, 23, 31, 21),
    mass: plateFace(30.5, 14.5, 7.2),
  },
  pull_up_bar: {
    frame: seg(3.5, 10, 9.5, 4.5, 38.5, 4.5, 44.5, 10)
      + seg(12, 4.5, 12, FLOOR) + seg(36, 4.5, 36, FLOOR)
      + foot(6.5, 17.5) + foot(30.5, 41.5),
  },
  dip_bars: {
    tint: 'M15 13.75H35.5Q36 12.75 37.5 12.75H43Q45.25 12.75 45.25 15T43 17.25H37.5Q36 17.25 35.5 16.25'
      + 'H34.75V29.5H37.5Q38.75 29.5 38.75 30.75T37.5 32H34L26.5 41.5L24.5 40L30.75 32'
      + 'H29.5Q28.25 32 28.25 30.75T29.5 29.5H32.25V16.25H20.25V29.5H23Q24.25 29.5 24.25 30.75T23 32'
      + 'H15Q13.75 32 13.75 30.75T15 29.5H17.75V16.25H15Q13.75 16.25 13.75 15T15 13.75Z',
    frame: seg(6, 25, 34.5, 25) + seg(10, 25, 10, FLOOR)
      + seg(24.5, 25, 24.5, FLOOR) + foot(6, 14) + foot(20.5, 28.5),
    mass: box(26.5, 22.75, 9.75, 4.5, 2),
  },
  back_extension_bench: {
    frame: foot(5, 44) + seg(13.5, FLOOR, 13.5, 17.5, 37, FLOOR)
      + seg(24.5, 28.5, 29, 31, 36.5, 31, 36.5, 26)
      + seg(29, 31, 29, 25.5),
    mass: tiltedPad(5, 9, 20, 24, 6.5, 2)
      + circle(29, 25.5, 3) + circle(36.5, 26, 3)
      + tiltedPad(43.5, 31.5, 36, 40, 4.5, 1.25),
  },
  cable_station: {
    tint: box(8, 4.5, 12.5, 35, 2),
    fine: seg(31.5, 15, 31.5, 24.5),
    frame: foot(4.5, 36.5) + seg(8.5, FLOOR, 8.5, 5, 20.5, 5, 20.5, FLOOR)
      + seg(20.5, 15, 27, 15) + circle(29.5, 15, 2.5)
      + 'M31.5 24.5Q34.5 24.5 36.5 29L38 32Q38.5 34.5 36 34.5H27Q24.5 34.5 25 32L26.5 29Q28.5 24.5 31.5 24.5Z',
    mass: stack(10.5, 24, 8, 13),
  },
  lat_pulldown: {
    tint: box(4, 5.5, 11, 34, 2),
    fine: seg(34.5, 5.5, 34.5, 15),
    frame: foot(4, 41.5) + seg(14, FLOOR, 14, 5.5, 30.5, 5.5) + circle(32.5, 5.5, 2)
      + seg(23.5, 19, 28, 15, 41, 15, 45.5, 19)
      + seg(24, FLOOR, 24, 33.5) + seg(24, 36, 41, 36, 41, 25.5)
      + seg(33.5, 25.5, 33.5, 29.5, 41, 29.5),
    mass: stack(5, 24, 7.5, 13.5) + box(17, 31, 14.5, 6.5, 2)
      + circle(33.5, 25.5, 2.5) + circle(41, 25.5, 2.5),
  },
  cable_row: {
    tint: box(5.5, 9, 11, 30.5, 2),
    fine: seg(22, 22, 31.5, 22),
    frame: foot(4, 44.5) + seg(5.5, FLOOR, 5.5, 9, 16.5, 9, 16.5, FLOOR)
      + seg(23.5, 36.5, 23.5, FLOOR) + seg(30, 36, 30, FLOOR)
      + seg(42, 36, 42, FLOOR) + seg(38, 17, 31.5, 22, 38, 27)
      + seg(16.5, 22, 17.5, 22) + circle(19.75, 22, 2.25),
    mass: stack(7.5, 24, 7.5, 13.5) + tiltedPad(20.5, 28, 24.5, 38.5, 4, 1.5)
      + box(27, 30.5, 18.5, 6.5, 2),
  },
  leg_press: {
    frame:
      seg(6, FLOOR, 42, FLOOR) +
      seg(19, FLOOR, 40, 19.75) +
      seg(40, 17, 40, FLOOR) +
      seg(10.5, 28, 10.5, FLOOR) +
      seg(19, 37.5, 19, FLOOR) +
      seg(30.5, 15, 33.5, 12),
    mass:
      'M21.16 14.84L30.16 23.84A2.6 2.6 0 0 0 33.84 20.16L24.84 11.16A2.6 2.6 0 0 0 21.16 14.84z' +
      plateFace(36.5, 10, 5.5) +
      bar(6.5, 17.5, 13.5, 32, 6, 2.5) +
      box(14.5, 32.5, 9.5, 6, 2),
  },
  leg_extension: {
    tint: box(3.5, 12, 11, 28, 2),
    frame: foot(4, 34) + seg(13.5, FLOOR, 13.5, 12) + seg(13.5, 35, 27, 35, 27, FLOOR)
      + seg(20, 22, 21.5, 34, 27, 34, 27, 30)
      + circle(36, 29.5, 2) + 'M36 31.5Q37 34 42 37',
    mass: stack(4.5, 24, 7.5, 13.5) + tiltedPad(19, 12, 21, 25, 6.5, 2)
      + box(24, 25.5, 9.5, 6.5, 2) + circle(42, 37, 3.75),
  },
  leg_curl: {
    tint: box(3, 16, 10, 23, 2),
    frame: foot(4, 42) + seg(12.5, FLOOR, 12.5, 16)
      + seg(19.5, FLOOR, 19.5, 30, 36, 29.5, 36, FLOOR)
      + 'M36 29.5L40 27Q41.5 26 42 24L43 19',
    mass: stack(4, 23, 7, 13.5)
      + 'M17.5 25.5H21L24.5 23.5Q25.5 23 27 23.5L36.5 25.5Q38.5 26 38.5 28V30Q38.5 32 36.5 32L26.5 30Q25.5 29.5 24 30.25L21 32H17.5Q15.5 32 15.5 30V27.5Q15.5 25.5 17.5 25.5Z'
      + circle(43, 19, 3.75),
  },
  chest_press_machine: {
    tint: box(3.5, 7.5, 11, 32, 2),
    frame: foot(4, 37.5) + seg(13.5, FLOOR, 13.5, 9.5)
      + seg(13.5, 9.5, 23, 9.5, 31.5, 20.5, 42, 20.5)
      + seg(42, 17, 42, 25)
      + seg(13.5, 35, 26, 35, 26, FLOOR) + seg(18, 23, 20, 35),
    mass: stack(4.5, 24, 7.5, 13.5) + tiltedPad(18, 17, 20, 29.5, 6.5, 2)
      + box(23, 30, 13.5, 6.5, 2),
  },
  shoulder_press_machine: {
    tint: box(3.5, 10, 11, 29.5, 2),
    frame: foot(4, 37.5) + seg(13.5, FLOOR, 13.5, 14.5)
      + seg(13.5, 15, 26, 15, 34.5, 5, 42, 5)
      + seg(13.5, 35, 26, 35, 26, FLOOR) + seg(18, 23, 20, 35),
    mass: stack(4.5, 24, 7.5, 13.5) + tiltedPad(18, 17, 20, 29.5, 6.5, 2)
      + box(23, 30, 13.5, 6.5, 2) + box(36.5, 3.25, 7, 3.5, 1.5),
  },
  pec_deck: {
    tint: stack(18, 8, 12, 28.5),
    frame: foot(13, 35) + seg(24, FLOOR, 24, 4.5) + seg(14, 4.5, 34, 4.5)
      + 'M16 4.5L9 9Q6.5 11 6.5 15V25Q6.5 29 10.5 31M32 4.5L39 9Q41.5 11 41.5 15V25Q41.5 29 37.5 31',
    mass: box(20, 11, 8, 18.5, 2.5) + box(16.5, 32, 15, 6.5, 2)
      + box(3.5, 13.5, 6, 14, 2) + box(38.5, 13.5, 6, 14, 2),
  },
  smith_machine: {
    frame:
      seg(10, 6, 38, 6) +
      seg(10, 6, 10, FLOOR) +
      seg(38, 6, 38, FLOOR) +
      seg(6, FLOOR, 42, FLOOR) +
      seg(2.5, 20, 45.5, 20),
    fine: seg(14.5, 6, 14.5, FLOOR) + seg(33.5, 6, 33.5, FLOOR),
    mass:
      rr(12.75, 17, 3.5, 6, 1.2) +
      rr(31.75, 17, 3.5, 6, 1.2) +
      rr(3.5, 12.5, 3.7, 15, 1.5) +
      rr(40.8, 12.5, 3.7, 15, 1.5),
  },
  calf_raise_machine: {
    tint: box(5, 7, 10.5, 32.5, 2),
    frame: foot(4.5, 19.5) + seg(15, FLOOR, 15, 9.5, 24, 6.5, 40.5, 6.5, 44, 10, 44, 17.5, 42, 17.5)
      + seg(24.5, 6.5, 24.5, 13) + seg(35.5, 6.5, 35.5, 11.5),
    mass: stack(6, 24, 7.5, 13.5) + box(20, 12, 9.5, 6.5, 2)
      + box(32, 10, 9, 6.5, 2) + poly(24.5, 34.5, 39, 34.5, 42, 42, 21.5, 42),
  },
  assisted_machine: {
    tint: box(18, 6, 12, 33, 2),
    frame: seg(3.5, 10, 9.5, 4.5, 38.5, 4.5, 44.5, 10)
      + seg(10, 4.5, 10, FLOOR) + seg(38, 4.5, 38, FLOOR)
      + foot(5, 16) + foot(32, 43)
      + seg(10, 21.5, 16, 21.5, 16, 18) + seg(38, 21.5, 32, 21.5, 32, 18)
      + seg(10, 35.5, 22, 35.5, 24, 32),
    mass: stack(20, 13.5, 8, 12) + box(16.5, 29, 15, 6.5, 2),
  },
}
