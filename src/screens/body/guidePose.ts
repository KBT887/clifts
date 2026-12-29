// Joint locations and movement ranges adapted to Gym Guide's body.bin.
// Each example illustrates one joint action, not a prescription for every lift in the list.
type Point = [number, number, number]
type Transform = (point: Point) => Point
type Pose = Partial<Record<'curl' | 'raise' | 'open' | 'fly' | 'shrug' | 'bend' | 'hip' | 'knee' | 'ankle' | 'spread' | 'turn' | 'wrist', number>>
interface Example {
  name: string
  angle: number
  pose: (rep: number) => Pose
}
const row = (rep: number) => ({ bend: 32, raise: 43 - 60 * rep, curl: 8 + 77 * rep, knee: 14, hip: 10, ankle: 4 })
const hinge = (rep: number) => ({ bend: 51 * rep, raise: 48 * rep, knee: 12, hip: 8, ankle: 4 })
const squat = (rep: number) => ({ bend: 20 * rep, raise: 30 + 42 * rep, knee: 84 * rep, hip: 62 * rep, ankle: 22 * rep })

export const examples: Record<number, Example> = {
  1: { name: 'Chest fly', angle: 12, pose: r => ({ raise: 65, fly: -20 + 48 * r, curl: 16 }) },
  2: { name: 'Lateral raise', angle: 0, pose: r => ({ open: 55 * r, curl: 12 }) },
  3: { name: 'Biceps curl', angle: 68, pose: r => ({ curl: 112 * r }) },
  4: { name: 'Triceps kickback', angle: 128, pose: r => ({ raise: -28, curl: 92 - 88 * r, bend: 30 }) },
  5: { name: 'Wrist curl', angle: 52, pose: r => ({ curl: 80, wrist: -20 + 50 * r }) },
  6: { name: 'Shrug', angle: 180, pose: r => ({ shrug: .042 * r }) },
  7: { name: 'Bent-over row', angle: 142, pose: row },
  8: { name: 'Wide row', angle: 155, pose: r => ({ ...row(r), open: 22 * r }) },
  9: { name: 'Hip hinge', angle: 128, pose: hinge },
  10: { name: 'Standing crunch', angle: 48, pose: r => ({ bend: 29 * r, raise: 20, curl: 85 }) },
  11: { name: 'Squat', angle: 132, pose: squat },
  12: { name: 'Side leg raise', angle: 0, pose: r => ({ spread: 23 * r, open: 20 }) },
  13: { name: 'Squat', angle: 47, pose: squat },
  14: { name: 'Wide squat', angle: 15, pose: r => ({ ...squat(r), spread: 9 }) },
  15: { name: 'Hip hinge', angle: 130, pose: hinge },
  16: { name: 'Calf raise', angle: 143, pose: r => ({ ankle: -28 * r }) },
  17: { name: 'Head turn', angle: 0, pose: r => ({ turn: 62 * r - 31 }) },
}

const shoulder: Point = [.185, .535, -.035]
const elbow: Point = [.262, .30, -.047]
const wrist: Point = [.365, .05, .015]
const hip: Point = [.095, .02, -.005]
const knee: Point = [.108, -.41, -.005]
const ankle: Point = [.122, -.80, -.045]
const toe: Point = [.125, -.885, .06]

// Compose the joint chain once per frame. The same transforms project label anchors.
function around(origin: Point, axis: number, degrees = 0): Transform {
  const a = degrees * Math.PI / 180
  const c = Math.cos(a), s = Math.sin(a)
  const i = (axis + 1) % 3, j = (axis + 2) % 3
  return point => {
    const x = point[i] - origin[i], y = point[j] - origin[j]
    const result: Point = [...point]
    result[i] = origin[i] + c * x - s * y
    result[j] = origin[j] + s * x + c * y
    return result
  }
}

export function skeleton(p: Pose) {
  const torso = around([0, .02, -.005], 0, p.bend)
  const turn = around([0, .67, -.02], 1, p.turn)
  const raise = around(shoulder, 0, -(p.raise ?? 0))
  const open = around(shoulder, 2, p.open)
  const fly = around(shoulder, 1, -(p.fly ?? 0))
  const curl = around(elbow, 0, -(p.curl ?? 0))
  const flex = around(wrist, 0, -(p.wrist ?? 0))
  const upper: Transform = v => {
    const point = fly(open(raise(v)))
    point[1] += p.shrug ?? 0
    return torso(point)
  }
  const thigh = around(hip, 0, -(p.hip ?? 0))
  const spread = around(hip, 2, p.spread)
  const shin = around(knee, 0, p.knee)
  const foot = around(ankle, 0, -(p.ankle ?? 0))
  const [, y, z] = thigh(shin(foot(toe)))
  const bones: Transform[] = [torso, upper, v => upper(curl(v)), v => upper(curl(flex(v))),
    v => spread(thigh(v)), v => spread(thigh(shin(v))), v => spread(thigh(shin(foot(v)))), v => torso(turn(v))]
  const matrices = new Float32Array(bones.length * 16)
  bones.forEach((bone, i) => {
    const base = bone([0, 0, 0])
    for (let j = 0; j < 3; j++) {
      const v: Point = [0, 0, 0]
      v[j] = 1
      const end = bone(v)
      matrices.set(end.map((x, k) => x - base[k]), i * 16 + j * 4)
    }
    matrices.set([...base, 1], i * 16 + 12)
  })
  return { matrices, bones, dy: toe[1] - y, dz: toe[2] - z }
}

// Surface landmarks on the right half of the mesh, in the same order as the region bytes.
const anchors: [number, Point][] = [
  [0, [0, 0, 0]], [0, [.09, .49, .134]], [1, [.232, .535, .026]],
  [1, [.237, .367, .064]], [1, [.25, .355, -.112]], [2, [.32, .17, .04]],
  [0, [.065, .56, -.134]], [0, [.122, .335, -.116]], [0, [.117, .46, -.133]],
  [0, [.045, .19, -.103]], [0, [.044, .26, .128]], [4, [.09, -.023, -.123]],
  [4, [.17, .028, -.012]], [4, [.128, -.177, .105]], [4, [.041, -.145, .075]],
  [4, [.087, -.229, -.085]], [5, [.121, -.513, -.114]], [7, [.01, .675, .059]],
]

export function frame(region: number, rep: number | null, breath: number, sway: number) {
  const pose = skeleton(rep === null ? {} : examples[region].pose(rep))
  const [bone, point] = anchors[region]
  const moved = pose.bones[bone](point)
  const blend = region === 11 ? .76 : region === 12 ? .47 : region === 17 ? .68 : 1
  const [x, y, z] = moved.map((v, i) => point[i] + blend * (v - point[i]))
  const rise = Math.min(1, Math.max(0, y * 2))
  const anchor: Point = [x, y + pose.dy + breath * rise, z + pose.dz]
  return { matrices: pose.matrices, offset: [sway, pose.dy, pose.dz, breath], anchor }
}
