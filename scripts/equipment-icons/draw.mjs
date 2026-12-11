import {
  bar,
  chamfer,
  circle,
  edgeArc,
  edgeBar,
  edgeTop,
  ellipse,
  knurl,
  mergeLayers,
  poly,
  rr,
  seg,
  weightStack,
} from './shapes.mjs'

const FLOOR_Y = 39.2
const SHADOW_Y = 42.6

/** Standard left-side machine weight tower shell + embedded pin-loaded cast-iron stack. */
function sideTower({ x, topY, w, stackY, count = 4, engaged = 2, pinSide = 'right', pinLen = 2.0 }) {
  const towerH = FLOOR_Y - topY + 0.4
  const postW = 2.0
  const innerX = x + postW + 0.35
  const stackW = w - postW * 2 - 0.7
  const ws = weightStack({
    x: innerX,
    y: stackY,
    w: stackW,
    count,
    plateH: 2.35,
    gap: 0.68,
    engaged,
    guideTop: topY + 2.2,
    pinSide,
    pinLen,
  })
  return mergeLayers(ws, {
    shroud: [rr(x + 0.8, topY + 1.2, w - 1.6, towerH - 1.2, 1.3)],
    steelH: [
      rr(x, topY, postW, towerH, 0.65),
      rr(x + w - postW, topY, postW, towerH, 0.65),
    ],
    steelV: [rr(x - 0.5, topY - 0.4, w + 1, 2.4, 0.75)],
    edge: edgeTop(x - 0.5, topY - 0.4, w + 1, 1.0),
  })
}

export const ICONS = {
  // --- Free Weights ---
  barbell: {
    shadow: ellipse(11.6, 39.6, 6.2, 1.4) + ellipse(36.4, 39.6, 6.2, 1.4),
    steelV: [
      // Full-length chrome sleeves extending cleanly past outer collars
      rr(1.6, 22.1, 14.4, 3.8, 1.0),
      rr(32.0, 22.1, 14.4, 3.8, 1.0),
      // 28 mm center shaft
      rr(15.2, 22.7, 17.6, 2.6, 0.6),
    ],
    plateBlue: [
      rr(9.8, 11.0, 4.7, 26.0, 1.05),
      rr(33.5, 11.0, 4.7, 26.0, 1.05),
    ],
    plateGreen: [
      rr(6.0, 14.2, 3.3, 19.6, 0.9),
      rr(38.7, 14.2, 3.3, 19.6, 0.9),
    ],
    steelFront: [
      // Sleeve stop flanges
      rr(14.8, 19.4, 2.0, 9.2, 0.6),
      rr(31.2, 19.4, 2.0, 9.2, 0.6),
      // Aluminum lockjaw collars + lever tabs (leaving chrome sleeve tips visible outside)
      rr(3.3, 19.5, 2.4, 9.0, 0.7),
      rr(3.8, 18.0, 1.4, 1.6, 0.4),
      rr(42.3, 19.5, 2.4, 9.0, 0.7),
      rr(42.8, 18.0, 1.4, 1.6, 0.4),
    ],
    groove:
      knurl(17.8, 22.0, 22.9, 25.1, 1.35) +
      knurl(26.0, 30.2, 22.9, 25.1, 1.35) +
      seg(4.5, 20.1, 4.5, 27.9) +
      seg(43.5, 20.1, 43.5, 27.9),
    edge:
      edgeTop(9.8, 11.0, 4.7, 0.85) +
      edgeTop(33.5, 11.0, 4.7, 0.85) +
      edgeTop(6.0, 14.2, 3.3, 0.7) +
      edgeTop(38.7, 14.2, 3.3, 0.7) +
      seg(10.6, 12.2, 10.6, 35.8) +
      seg(34.3, 12.2, 34.3, 35.8),
  },

  dumbbells: {
    shadow: ellipse(11.0, 38.6, 7.2, 1.55) + ellipse(37.0, 38.6, 7.2, 1.55),
    steelV: ['M17.2 21.9Q24 20.8 30.8 21.9V26.1Q24 27.2 17.2 26.1Z'],
    pad: [
      chamfer(3.0, 15.0, 3.4, 18.0, 1.3),
      chamfer(41.6, 15.0, 3.4, 18.0, 1.3),
      chamfer(6.0, 11.0, 9.8, 26.0, 2.4),
      chamfer(32.2, 11.0, 9.8, 26.0, 2.4),
    ],
    steelFront: [
      rr(15.6, 19.2, 2.4, 9.6, 0.7),
      rr(30.0, 19.2, 2.4, 9.6, 0.7),
    ],
    groove:
      knurl(18.8, 29.2, 21.9, 26.1, 1.45) +
      seg(7.4, 13.8, 7.4, 34.2) +
      seg(40.6, 13.8, 40.6, 34.2),
    edge:
      edgeTop(6.0, 11.0, 9.8, 2.4) +
      edgeTop(32.2, 11.0, 9.8, 2.4) +
      edgeTop(3.0, 15.0, 3.4, 1.1) +
      edgeTop(41.6, 15.0, 3.4, 1.1) +
      seg(14.8, 13.6, 14.8, 34.4) +
      seg(33.2, 13.6, 33.2, 34.4),
  },

  ez_bar: {
    shadow: ellipse(9.0, 37.0, 4.8, 1.3) + ellipse(39.0, 37.0, 4.8, 1.3),
    steelV: [
      // Outer chrome sleeves
      rr(2.0, 22.3, 11.5, 3.4, 0.9),
      rr(34.5, 22.3, 11.5, 3.4, 0.9),
      // Single continuous smooth W-cambered chrome shaft (zero overlapping seams)
      'M12.6 22.5H13.5Q14.4 22.5 15.1 23.2L17.4 25.8Q17.8 26.3 18.3 25.7L22.6 20.1Q24 18.4 25.4 20.1L29.7 25.7Q30.2 26.3 30.6 25.8L32.9 23.2Q33.6 22.5 34.5 22.5H35.4V25.5H34.7Q34.0 25.5 33.4 26.2L31.4 28.5Q30.2 29.8 29.0 28.4L24.5 22.8Q24 22.2 23.5 22.8L19.0 28.4Q17.8 29.8 16.6 28.5L14.6 26.2Q14.0 25.5 13.3 25.5H12.6Z',
    ],
    plateGreen: [
      rr(6.4, 14.0, 4.4, 20.0, 1.0),
      rr(37.2, 14.0, 4.4, 20.0, 1.0),
    ],
    steelFront: [
      rr(11.1, 20.0, 2.0, 8.0, 0.55),
      rr(34.9, 20.0, 2.0, 8.0, 0.55),
      rr(3.8, 20.2, 2.2, 7.6, 0.6),
      rr(42.0, 20.2, 2.2, 7.6, 0.6),
    ],
    groove:
      seg(19.0, 25.6, 20.3, 26.7) +
      seg(20.1, 24.1, 21.4, 25.2) +
      seg(21.2, 22.6, 22.5, 23.7) +
      seg(26.8, 22.6, 25.5, 23.7) +
      seg(27.9, 24.1, 26.6, 25.2) +
      seg(29.0, 25.6, 27.7, 26.7),
    edge:
      edgeTop(6.4, 14.0, 4.4, 0.85) +
      edgeTop(37.2, 14.0, 4.4, 0.85) +
      seg(19.2, 24.8, 23.2, 20.0) +
      seg(24.8, 20.0, 28.8, 24.8),
  },

  // --- Benches & Racks ---
  flat_bench: {
    shadow: ellipse(24.0, SHADOW_Y, 19.2, 1.7),
    steelH: [
      rr(9.5, 23.2, 3.4, 16.4, 0.7),
      rr(35.1, 23.2, 3.4, 16.4, 0.7),
    ],
    steelV: [
      rr(7.5, 22.4, 33.0, 2.4, 0.6),
      rr(10.8, 28.6, 26.4, 3.1, 0.7),
      rr(6.0, 39.2, 10.4, 2.5, 0.75),
      rr(31.6, 39.2, 10.4, 2.5, 0.75),
    ],
    pad: [
      rr(4.2, 14.8, 39.6, 7.8, 2.5),
      // Flush rubber foot end-caps
      rr(5.4, 39.1, 2.4, 2.7, 0.75),
      rr(14.6, 39.1, 2.4, 2.7, 0.75),
      rr(31.0, 39.1, 2.4, 2.7, 0.75),
      rr(40.2, 39.1, 2.4, 2.7, 0.75),
    ],
    steelFront: [
      circle(11.2, 30.15, 1.1),
      circle(36.8, 30.15, 1.1),
    ],
    groove: seg(6.6, 20.3, 41.4, 20.3),
    edge:
      edgeTop(4.2, 14.8, 39.6, 2.4) +
      edgeTop(10.8, 28.6, 26.4, 1.4),
  },

  adjustable_bench: {
    shadow: ellipse(24.0, SHADOW_Y, 19.2, 1.7),
    steelH: [
      rr(10.2, 34.4, 3.2, 5.8, 0.65),
      rr(35.6, 34.4, 3.2, 6.2, 0.65),
      rr(26.8, 29.4, 3.0, 5.6, 0.6),
    ],
    steelV: [
      rr(9.8, 34.0, 29.0, 3.0, 0.8),
      rr(32.5, 39.4, 9.4, 2.4, 0.8),
    ],
    steelD: [
      bar(12.2, 14.2, 21.8, 32.8, 2.4, 0.8),
      bar(17.2, 23.8, 24.4, 34.6, 2.4, 0.8),
    ],
    pad: [
      // Rear transport wheel mounted tightly on rear leg axle
      circle(9.2, 39.6, 2.4),
      // Incline backrest cushion
      bar(9.8, 7.8, 20.6, 27.6, 7.0, 2.3),
      // Contoured seat cushion
      bar(25.2, 30.2, 41.8, 27.4, 6.4, 2.1),
    ],
    steelFront: [
      circle(9.2, 39.6, 1.0),
      circle(21.8, 32.8, 1.5),
      circle(17.2, 23.8, 1.15),
    ],
    bore:
      circle(26.2, 35.5, 0.55) +
      circle(29.0, 35.5, 0.55) +
      circle(31.8, 35.5, 0.55),
    edge:
      edgeBar(9.8, 7.8, 20.6, 27.6, 7.0, 2.2) +
      edgeBar(25.2, 30.2, 41.8, 27.4, 6.4, 2.0) +
      edgeTop(9.8, 34.0, 29.0, 1.2),
  },

  squat_rack: {
    shadow: ellipse(24.0, SHADOW_Y, 20.5, 1.65),
    steelH: [
      rr(7.8, 6.2, 3.4, 33.6, 0.7),
      rr(24.8, 6.2, 3.4, 33.6, 0.7),
      rr(40.2, 26.2, 2.4, 4.8, 0.65),
      // J-cup vertical lip sitting cleanly behind the bumper plate
      rr(31.2, 19.8, 2.0, 4.2, 0.55),
    ],
    steelV: [
      rr(4.5, FLOOR_Y, 39.5, 2.7, 0.8),
      rr(7.4, 5.2, 21.2, 2.8, 0.75),
      rr(8.8, 28.6, 33.6, 2.6, 0.7),
      // J-cup catch arm emerging from front upright cleanly under plate
      rr(27.6, 21.8, 5.4, 2.4, 0.65),
    ],
    pad: [
      rr(12.2, 27.4, 27.4, 1.5, 0.5),
    ],
    plateBlue: [
      // Clean unobstructed face-on 45 lb competition bumper plate resting on J-cup bar
      circle(31.8, 14.4, 8.2),
    ],
    steelFront: [
      // Machined Olympic steel plate hub + barbell end cap
      circle(31.8, 14.4, 3.2),
    ],
    bore:
      circle(31.8, 14.4, 1.25) +
      circle(9.5, 11.5, 0.55) +
      circle(9.5, 15.5, 0.55) +
      circle(9.5, 19.5, 0.55) +
      circle(9.5, 23.5, 0.55) +
      circle(26.5, 11.5, 0.55) +
      circle(26.5, 15.5, 0.55) +
      circle(26.5, 25.5, 0.55),
    groove: circle(31.8, 14.4, 5.7),
    edge:
      edgeArc(31.8, 14.4, 8.2) +
      edgeTop(7.4, 5.2, 21.2, 1.2) +
      edgeTop(12.2, 27.4, 27.4, 1.0),
  },

  pull_up_bar: {
    shadow: ellipse(12.0, SHADOW_Y, 6.8, 1.5) + ellipse(36.0, SHADOW_Y, 6.8, 1.5),
    steelH: [
      rr(10.2, 7.2, 3.6, 32.4, 0.75),
      rr(34.2, 7.2, 3.6, 32.4, 0.75),
    ],
    steelD: [
      bar(13.0, 14.6, 18.8, 8.4, 2.1, 0.6),
      bar(35.0, 14.6, 29.2, 8.4, 2.1, 0.6),
      bar(4.4, 11.6, 11.4, 7.8, 2.8, 1.1),
      bar(43.6, 11.6, 36.6, 7.8, 2.8, 1.1),
    ],
    steelV: [
      rr(10.2, 6.2, 27.6, 3.0, 1.1),
      rr(5.8, FLOOR_Y, 12.4, 2.7, 0.85),
      rr(29.8, FLOOR_Y, 12.4, 2.7, 0.85),
    ],
    pad: [
      bar(4.2, 11.7, 9.2, 9.0, 4.1, 1.4),
      bar(43.8, 11.7, 38.8, 9.0, 4.1, 1.4),
      rr(16.0, 5.7, 4.8, 4.0, 1.25),
      rr(27.2, 5.7, 4.8, 4.0, 1.25),
    ],
    steelFront: [
      circle(12.0, 7.7, 1.1),
      circle(36.0, 7.7, 1.1),
    ],
    groove: knurl(21.6, 26.4, 6.5, 8.9, 1.4),
    edge:
      edgeBar(4.2, 11.7, 9.2, 9.0, 4.1, 1.2) +
      edgeBar(43.8, 11.7, 38.8, 9.0, 4.1, 1.2) +
      edgeTop(16.0, 5.7, 4.8, 1.0) +
      edgeTop(27.2, 5.7, 4.8, 1.0),
  },

  dip_bars: {
    shadow: ellipse(18.0, SHADOW_Y, 13.2, 1.5) + ellipse(30.4, 38.0, 11.6, 1.3),
    // Solid darker rear parallel steel frame (crisp contrast in both dark and light modes)
    stackActive: [
      rr(18.5, 35.2, 23.5, 2.5, 0.85),
      rr(21.0, 12.8, 3.0, 23.0, 0.7),
      rr(36.4, 12.8, 3.0, 23.0, 0.7),
      rr(18.6, 11.2, 24.4, 3.2, 1.3),
    ],
    steelD: [
      bar(11.4, 40.4, 21.8, 36.4, 2.1, 0.65),
      bar(26.4, 40.4, 37.0, 36.4, 2.1, 0.65),
    ],
    steelH: [
      rr(8.8, 18.8, 3.3, 21.0, 0.7),
      rr(24.2, 18.8, 3.3, 21.0, 0.7),
    ],
    steelV: [
      rr(5.4, FLOOR_Y, 24.8, 2.7, 0.85),
      rr(6.4, 17.4, 25.4, 3.3, 1.35),
    ],
    pad: [
      rr(23.6, 10.4, 14.4, 4.6, 1.6),
      rr(11.4, 16.4, 15.4, 5.2, 1.8),
      rr(4.4, 38.9, 3.0, 3.2, 0.9),
      rr(27.8, 38.9, 3.0, 3.2, 0.9),
      rr(40.2, 34.9, 2.6, 3.1, 0.85),
    ],
    groove:
      seg(15.2, 16.9, 15.2, 21.1) +
      seg(23.0, 16.9, 23.0, 21.1),
    edge:
      edgeTop(23.6, 10.4, 14.4, 1.6) +
      edgeTop(11.4, 16.4, 15.4, 1.6) +
      edgeTop(18.6, 11.2, 24.4, 1.4),
  },

  back_extension_bench: {
    shadow: ellipse(24.0, SHADOW_Y, 20.0, 1.65),
    steelH: [
      rr(12.2, 20.6, 3.2, 19.2, 0.7),
      rr(27.6, 25.0, 2.5, 5.8, 0.6),
      rr(35.2, 25.4, 2.5, 5.4, 0.6),
    ],
    steelD: [
      bar(13.6, 19.6, 36.4, 40.0, 3.2, 0.9),
      bar(25.2, 29.6, 28.8, 31.2, 2.4, 0.7),
    ],
    steelV: [
      rr(5.5, FLOOR_Y, 37.5, 2.7, 0.8),
      rr(27.2, 29.8, 10.8, 2.5, 0.7),
    ],
    pad: [
      bar(6.2, 10.0, 19.8, 23.6, 7.2, 2.3),
      circle(28.9, 24.8, 3.4),
      circle(36.5, 25.4, 3.4),
      bar(42.8, 32.4, 36.2, 40.0, 4.4, 1.15),
    ],
    steelFront: [
      circle(28.9, 24.8, 1.15),
      circle(36.5, 25.4, 1.15),
      circle(13.8, 29.2, 1.1),
    ],
    groove:
      seg(37.6, 36.8, 39.4, 38.4) +
      seg(39.4, 34.8, 41.2, 36.4),
    edge:
      edgeBar(6.2, 10.0, 19.8, 23.6, 7.2, 2.2) +
      edgeArc(28.9, 24.8, 3.4) +
      edgeArc(36.5, 25.4, 3.4) +
      edgeBar(42.8, 32.4, 36.2, 40.0, 4.4, 1.2),
  },

  // --- Cables ---
  cable_station: mergeLayers(
    sideTower({ x: 7.4, topY: 5.0, w: 14.8, stackY: 20.6, count: 5, engaged: 2, pinSide: 'right', pinLen: 3.1 }),
    {
      shadow: ellipse(22.0, SHADOW_Y, 17.5, 1.65),
      steelV: [
        rr(4.8, FLOOR_Y, 32.6, 2.7, 0.8),
        rr(22.2, 13.8, 8.4, 2.4, 0.7),
      ],
      steelD: [
        circle(31.8, 15.0, 3.2),
        bar(33.2, 25.2, 28.4, 32.4, 2.0, 0.9),
        bar(33.2, 25.2, 38.0, 32.4, 2.0, 0.9),
      ],
      cable: seg(14.8, 7.2, 14.8, 18.8) + seg(33.2, 16.4, 33.2, 25.2),
      pad: [
        rr(27.5, 31.4, 11.4, 3.6, 1.4),
      ],
      steelFront: [
        rr(20.6, 12.2, 4.0, 5.6, 0.85),
        circle(31.8, 15.0, 1.15),
        circle(33.2, 25.2, 1.1),
      ],
      groove: circle(31.8, 15.0, 2.1),
      edge:
        edgeArc(31.8, 15.0, 3.2) +
        edgeTop(27.5, 31.4, 11.4, 1.3),
    },
  ),

  lat_pulldown: mergeLayers(
    sideTower({ x: 4.6, topY: 5.4, w: 12.2, stackY: 23.4, count: 4, engaged: 2, pinSide: 'right', pinLen: 2.8 }),
    {
      shadow: ellipse(23.5, SHADOW_Y, 19.6, 1.65),
      steelH: [
        rr(23.2, 32.4, 3.0, 7.4, 0.65),
        rr(36.3, 25.2, 2.8, 14.6, 0.65),
      ],
      steelV: [
        rr(4.4, FLOOR_Y, 37.8, 2.6, 0.8),
        rr(4.6, 4.8, 30.0, 2.7, 0.8),
        rr(24.4, 35.0, 14.2, 2.3, 0.6),
        // Horizontal crossbar physically mounting both thigh rollers to the post
        rr(34.2, 24.2, 7.2, 2.0, 0.6),
        rr(27.8, 14.8, 13.6, 2.3, 0.85),
      ],
      steelD: [
        circle(34.6, 6.4, 2.5),
      ],
      cable: seg(34.6, 8.9, 34.6, 15.4),
      pad: [
        bar(23.8, 18.8, 28.4, 16.0, 3.1, 1.15),
        bar(45.4, 18.8, 40.8, 16.0, 3.1, 1.15),
        rr(18.8, 30.0, 13.8, 5.4, 1.8),
        circle(34.2, 25.2, 2.8),
        circle(41.2, 25.2, 2.8),
      ],
      steelFront: [
        circle(34.6, 6.4, 0.95),
        rr(33.4, 13.8, 2.4, 2.2, 0.55),
        circle(34.2, 25.2, 0.95),
        circle(41.2, 25.2, 0.95),
      ],
      edge:
        edgeTop(18.8, 30.0, 13.8, 1.6) +
        edgeBar(23.8, 18.8, 28.4, 16.0, 3.1, 0.9) +
        edgeBar(45.4, 18.8, 40.8, 16.0, 3.1, 0.9) +
        edgeArc(34.2, 25.2, 2.8) +
        edgeArc(41.2, 25.2, 2.8),
    },
  ),

  cable_row: mergeLayers(
    sideTower({ x: 4.8, topY: 8.6, w: 12.2, stackY: 23.4, count: 4, engaged: 2, pinSide: 'right', pinLen: 2.7 }),
    {
      shadow: ellipse(24.0, SHADOW_Y, 20.4, 1.65),
      steelH: [
        rr(29.8, 34.4, 2.8, 5.4, 0.6),
        rr(40.4, 34.4, 2.8, 5.4, 0.6),
      ],
      steelV: [
        rr(4.4, FLOOR_Y, 39.6, 2.6, 0.8),
        rr(16.4, 20.6, 3.4, 2.4, 0.6),
      ],
      steelD: [
        circle(19.8, 21.8, 2.7),
        // Footplate support brace grounded to floor rail
        bar(23.2, 33.4, 26.8, 39.6, 2.2, 0.65),
        // Chrome V-grip row handle
        bar(32.0, 21.8, 38.2, 17.6, 2.0, 0.85),
        bar(32.0, 21.8, 38.2, 26.0, 2.0, 0.85),
      ],
      cable: seg(22.4, 21.8, 32.0, 21.8),
      pad: [
        // Angled footplate grounded cleanly onto the floor rail
        bar(21.2, 28.6, 24.8, 39.6, 4.0, 1.2),
        rr(27.2, 29.8, 17.4, 5.6, 1.8),
        rr(37.2, 16.5, 2.6, 3.4, 0.95),
        rr(37.2, 23.7, 2.6, 3.4, 0.95),
      ],
      steelFront: [
        circle(19.8, 21.8, 1.0),
        circle(32.0, 21.8, 1.0),
      ],
      edge:
        edgeTop(27.2, 29.8, 17.4, 1.6) +
        edgeBar(21.2, 28.6, 24.8, 39.6, 4.0, 1.2),
    },
  ),

  // --- Machines ---
  leg_press: {
    shadow: ellipse(24.0, SHADOW_Y, 19.4, 1.65),
    steelH: [
      rr(9.6, 26.6, 3.0, 13.2, 0.65),
      rr(18.4, 34.4, 3.0, 5.4, 0.65),
      rr(38.0, 16.8, 3.4, 23.0, 0.7),
    ],
    steelV: [
      rr(5.4, FLOOR_Y, 37.2, 2.7, 0.8),
    ],
    steelD: [
      bar(18.4, 39.6, 39.2, 18.8, 3.2, 0.85),
      bar(30.2, 16.0, 35.8, 10.6, 2.4, 0.8),
      // Machined sled carriage collar riding the 45-degree linear rail
      bar(28.2, 27.6, 33.4, 22.4, 4.4, 1.0),
    ],
    pad: [
      bar(22.2, 13.6, 31.2, 22.6, 5.2, 1.7),
      bar(6.8, 17.6, 13.2, 31.6, 6.2, 2.1),
      rr(14.0, 32.0, 10.4, 5.6, 1.8),
    ],
    plateBlue: [
      circle(36.4, 11.0, 6.4),
    ],
    steelFront: [
      circle(36.4, 11.0, 2.4),
    ],
    bore: circle(36.4, 11.0, 0.95),
    groove: circle(36.4, 11.0, 4.4),
    edge:
      edgeArc(36.4, 11.0, 6.4) +
      edgeBar(22.2, 13.6, 31.2, 22.6, 5.2, 1.6) +
      edgeBar(6.8, 17.6, 13.2, 31.6, 6.2, 1.8) +
      edgeTop(14.0, 32.0, 10.4, 1.4),
  },

  leg_extension: mergeLayers(
    sideTower({ x: 3.6, topY: 11.4, w: 11.6, stackY: 23.4, count: 4, engaged: 2, pinSide: 'none' }),
    {
      shadow: ellipse(22.0, SHADOW_Y, 18.4, 1.65),
      steelH: [
        rr(25.8, 29.8, 3.0, 10.0, 0.65),
      ],
      steelV: [
        rr(3.6, FLOOR_Y, 29.0, 2.6, 0.8),
        rr(14.6, 33.8, 13.2, 2.5, 0.65),
        // Structural arm linking the seat frame directly to the knee rotary cam hub
        rr(26.2, 28.0, 9.6, 2.5, 0.7),
      ],
      steelD: [
        bar(19.4, 21.8, 21.6, 34.8, 2.5, 0.7),
        bar(35.6, 29.2, 41.8, 37.0, 2.6, 1.0),
      ],
      pad: [
        bar(18.6, 12.2, 20.8, 24.8, 6.2, 2.0),
        rr(23.0, 25.2, 11.2, 5.6, 1.8),
        circle(41.8, 37.0, 3.8),
      ],
      steelFront: [
        circle(35.6, 29.2, 2.7),
        circle(41.8, 37.0, 1.2),
      ],
      bore: circle(35.6, 29.2, 0.9),
      edge:
        edgeBar(18.6, 12.2, 20.8, 24.8, 6.2, 1.8) +
        edgeTop(23.0, 25.2, 11.2, 1.5) +
        edgeArc(41.8, 37.0, 3.8),
    },
  ),

  leg_curl: mergeLayers(
    sideTower({ x: 3.6, topY: 14.4, w: 11.4, stackY: 23.4, count: 4, engaged: 2, pinSide: 'none' }),
    {
      shadow: ellipse(23.0, SHADOW_Y, 19.4, 1.65),
      steelH: [
        rr(18.4, 29.8, 3.0, 10.0, 0.65),
        rr(34.2, 29.6, 3.0, 10.2, 0.65),
      ],
      steelV: [
        rr(3.8, FLOOR_Y, 37.0, 2.6, 0.8),
        rr(18.6, 29.2, 18.4, 2.6, 0.7),
      ],
      steelD: [
        bar(36.4, 29.4, 42.2, 19.0, 2.5, 1.0),
      ],
      pad: [
        // Seamless arched prone hip-peak cushions
        bar(17.2, 28.5, 25.8, 25.6, 5.6, 2.0),
        bar(25.8, 25.6, 36.4, 28.6, 5.6, 2.0),
        circle(42.4, 18.8, 3.8),
      ],
      steelFront: [
        circle(36.2, 29.4, 2.5),
        circle(42.4, 18.8, 1.2),
      ],
      bore: circle(36.2, 29.4, 0.85),
      edge:
        edgeBar(17.2, 28.5, 25.8, 25.6, 5.6, 1.4) +
        edgeBar(25.8, 25.6, 36.4, 28.6, 5.6, 1.4) +
        edgeArc(42.4, 18.8, 3.8),
    },
  ),

  chest_press_machine: mergeLayers(
    sideTower({ x: 3.8, topY: 7.4, w: 11.6, stackY: 23.4, count: 4, engaged: 2, pinSide: 'none' }),
    {
      shadow: ellipse(22.0, SHADOW_Y, 17.6, 1.65),
      steelH: [
        rr(24.8, 34.0, 3.0, 5.8, 0.65),
      ],
      steelV: [
        rr(3.8, FLOOR_Y, 33.8, 2.6, 0.8),
        rr(14.4, 8.6, 11.0, 2.7, 0.8),
        rr(31.0, 19.6, 10.6, 2.6, 0.8),
        rr(14.8, 34.4, 12.6, 2.4, 0.65),
      ],
      steelD: [
        bar(24.6, 10.0, 31.8, 20.8, 2.7, 0.9),
        bar(18.0, 21.0, 20.4, 35.0, 2.5, 0.7),
      ],
      pad: [
        bar(18.0, 17.0, 20.0, 29.4, 6.0, 2.0),
        rr(22.6, 29.8, 13.8, 5.4, 1.8),
        rr(40.2, 16.2, 3.6, 9.4, 1.4),
      ],
      steelFront: [
        circle(24.6, 10.0, 2.2),
        rr(40.6, 15.2, 2.8, 1.6, 0.5),
        rr(40.6, 24.8, 2.8, 1.6, 0.5),
      ],
      edge:
        edgeBar(18.0, 17.0, 20.0, 29.4, 6.0, 1.8) +
        edgeTop(22.6, 29.8, 13.8, 1.6) +
        seg(41.2, 17.4, 41.2, 24.2),
    },
  ),

  shoulder_press_machine: mergeLayers(
    sideTower({ x: 3.8, topY: 9.8, w: 11.6, stackY: 23.4, count: 4, engaged: 2, pinSide: 'none' }),
    {
      shadow: ellipse(22.0, SHADOW_Y, 17.6, 1.65),
      steelH: [
        rr(24.8, 34.0, 3.0, 5.8, 0.65),
      ],
      steelV: [
        rr(3.8, FLOOR_Y, 33.8, 2.6, 0.8),
        rr(14.4, 14.0, 13.0, 2.6, 0.8),
        rr(33.6, 4.8, 10.2, 2.5, 0.85),
        rr(14.8, 34.4, 12.6, 2.4, 0.65),
      ],
      steelD: [
        bar(26.8, 15.2, 34.4, 6.0, 2.7, 0.9),
        bar(18.0, 21.0, 20.4, 35.0, 2.5, 0.7),
      ],
      pad: [
        bar(18.0, 17.0, 20.0, 29.4, 6.0, 2.0),
        rr(22.6, 29.8, 13.8, 5.4, 1.8),
        rr(36.2, 4.0, 7.8, 4.1, 1.5),
      ],
      steelFront: [
        circle(26.8, 15.2, 2.2),
      ],
      edge:
        edgeTop(36.2, 4.0, 7.8, 1.3) +
        edgeBar(18.0, 17.0, 20.0, 29.4, 6.0, 1.8) +
        edgeTop(22.6, 29.8, 13.8, 1.6),
    },
  ),

  pec_deck: mergeLayers(
    weightStack({ x: 19.2, y: 9.2, w: 9.6, count: 4, plateH: 2.2, gap: 0.62, engaged: 2, guideTop: 7.4, pinSide: 'none' }),
    {
      shadow: ellipse(24.0, SHADOW_Y, 14.8, 1.65),
      shroud: [rr(17.2, 7.2, 13.6, 32.2, 1.5)],
      steelH: [
        rr(22.6, 36.2, 2.8, 3.6, 0.6),
        rr(6.0, 11.4, 2.4, 16.8, 0.8),
        rr(39.6, 11.4, 2.4, 16.8, 0.8),
      ],
      steelV: [
        rr(12.2, FLOOR_Y, 23.6, 2.6, 0.8),
        rr(11.4, 4.8, 25.2, 2.8, 0.9),
      ],
      steelD: [
        bar(14.4, 6.4, 7.2, 12.2, 2.4, 0.9),
        bar(33.6, 6.4, 40.8, 12.2, 2.4, 0.9),
        bar(7.2, 27.6, 11.6, 30.8, 2.2, 0.85),
        bar(40.8, 27.6, 36.4, 30.8, 2.2, 0.85),
      ],
      pad: [
        rr(3.4, 13.6, 5.6, 13.6, 1.9),
        rr(39.0, 13.6, 5.6, 13.6, 1.9),
        // Upright backrest sitting cleanly below the upper visible stack plates
        rr(19.6, 16.6, 8.8, 13.2, 2.1),
        rr(16.2, 31.8, 15.6, 5.6, 1.8),
      ],
      steelFront: [
        circle(14.4, 6.2, 2.2),
        circle(33.6, 6.2, 2.2),
      ],
      edge:
        edgeTop(3.4, 13.6, 5.6, 1.1) +
        edgeTop(39.0, 13.6, 5.6, 1.1) +
        edgeTop(19.6, 16.6, 8.8, 1.4) +
        edgeTop(16.2, 31.8, 15.6, 1.6),
    },
  ),

  smith_machine: {
    shadow: ellipse(24.0, SHADOW_Y, 19.6, 1.65),
    steelH: [
      rr(9.2, 6.8, 3.2, 33.0, 0.7),
      rr(35.6, 6.8, 3.2, 33.0, 0.7),
      rr(14.6, 7.8, 1.8, 31.8, 0.5),
      rr(31.6, 7.8, 1.8, 31.8, 0.5),
    ],
    steelV: [
      rr(5.4, FLOOR_Y, 37.2, 2.7, 0.8),
      rr(8.8, 5.2, 30.4, 2.9, 0.8),
      rr(2.4, 19.4, 43.2, 2.8, 0.85),
    ],
    plateBlue: [
      rr(4.2, 12.2, 4.4, 17.2, 0.95),
      rr(39.4, 12.2, 4.4, 17.2, 0.95),
    ],
    steelFront: [
      rr(13.3, 16.6, 4.4, 8.4, 1.05),
      rr(30.3, 16.6, 4.4, 8.4, 1.05),
      rr(2.2, 17.6, 1.8, 6.4, 0.55),
      rr(44.0, 17.6, 1.8, 6.4, 0.55),
    ],
    bore:
      circle(10.8, 12.0, 0.55) +
      circle(10.8, 16.0, 0.55) +
      circle(10.8, 25.0, 0.55) +
      circle(10.8, 30.0, 0.55) +
      circle(37.2, 12.0, 0.55) +
      circle(37.2, 16.0, 0.55) +
      circle(37.2, 25.0, 0.55) +
      circle(37.2, 30.0, 0.55),
    groove: knurl(20.0, 28.0, 19.6, 22.0, 1.5),
    edge:
      edgeTop(4.2, 12.2, 4.4, 0.85) +
      edgeTop(39.4, 12.2, 4.4, 0.85) +
      edgeTop(8.8, 5.2, 30.4, 1.4),
  },

  calf_raise_machine: mergeLayers(
    sideTower({ x: 4.4, topY: 7.2, w: 11.6, stackY: 23.4, count: 4, engaged: 2, pinSide: 'right', pinLen: 2.7 }),
    {
      shadow: ellipse(23.5, SHADOW_Y, 19.6, 1.65),
      steelH: [
        rr(22.8, 6.8, 2.6, 6.0, 0.6),
        rr(33.8, 6.8, 2.6, 5.0, 0.6),
        rr(41.2, 6.6, 2.6, 12.2, 0.8),
      ],
      steelD: [
        bar(15.0, 9.8, 23.4, 6.6, 2.7, 0.85),
      ],
      steelV: [
        rr(4.2, FLOOR_Y, 18.2, 2.6, 0.8),
        rr(22.2, 5.2, 20.6, 2.8, 0.85),
        rr(24.0, 33.8, 15.2, 2.2, 0.7),
      ],
      pad: [
        rr(19.4, 11.2, 9.4, 6.0, 2.0),
        rr(30.6, 10.2, 9.0, 6.0, 2.0),
        rr(40.6, 12.6, 3.8, 6.2, 1.35),
        poly(24.4, 35.4, 38.8, 35.4, 42.2, 41.8, 21.0, 41.8),
      ],
      groove: seg(25.2, 38.6, 38.0, 38.6),
      edge:
        edgeTop(19.4, 11.2, 9.4, 1.4) +
        edgeTop(30.6, 10.2, 9.0, 1.4) +
        edgeTop(24.0, 33.8, 15.2, 1.0),
    },
  ),

  assisted_machine: mergeLayers(
    weightStack({ x: 19.6, y: 12.4, w: 8.8, count: 4, plateH: 2.2, gap: 0.65, engaged: 2, guideTop: 8.6, pinSide: 'none' }),
    {
      shadow: ellipse(24.0, SHADOW_Y, 19.8, 1.65),
      shroud: [rr(17.8, 8.2, 12.4, 22.8, 1.4)],
      steelH: [
        rr(8.8, 6.8, 3.3, 33.0, 0.7),
        rr(35.9, 6.8, 3.3, 33.0, 0.7),
        rr(22.6, 34.4, 2.8, 3.6, 0.6),
      ],
      steelD: [
        bar(4.4, 10.8, 10.0, 7.2, 2.6, 1.0),
        bar(43.6, 10.8, 38.0, 7.2, 2.6, 1.0),
      ],
      steelV: [
        rr(4.8, FLOOR_Y, 11.4, 2.6, 0.8),
        rr(31.8, FLOOR_Y, 11.4, 2.6, 0.8),
        rr(9.2, 5.6, 29.6, 2.7, 0.95),
        rr(10.6, 35.4, 14.8, 2.4, 0.7),
      ],
      pad: [
        bar(4.0, 11.0, 8.6, 8.2, 3.8, 1.35),
        bar(44.0, 11.0, 39.4, 8.2, 3.8, 1.35),
        rr(11.4, 18.6, 6.0, 3.6, 1.2),
        rr(30.6, 18.6, 6.0, 3.6, 1.2),
        rr(15.4, 29.4, 17.2, 5.8, 1.9),
      ],
      steelFront: [
        rr(10.4, 18.2, 1.8, 4.4, 0.5),
        rr(35.8, 18.2, 1.8, 4.4, 0.5),
        circle(24.0, 36.6, 1.05),
      ],
      edge:
        edgeTop(15.4, 29.4, 17.2, 1.6) +
        edgeTop(11.4, 18.6, 6.0, 0.9) +
        edgeTop(30.6, 18.6, 6.0, 0.9),
    },
  ),
}
