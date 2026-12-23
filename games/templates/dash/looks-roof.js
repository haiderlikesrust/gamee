import { LAMP } from './colors.js'
import { DECK, EDGE } from './lanes.js'

// Models of the rooftops. A model stands on 0, its middle at x 0 and z 0, and the
// runner comes from -Z. Obstacles must keep the sizes in course.js.

export const RED = '#ff3a24', DARK = '#23272b', STEELY = '#7d858c', YELLOW = '#c9962a'

/** Black and yellow warning strip along X. */
export function stripes(s, wide, high, at, deep = 0.03) {
  const n = Math.round(wide / 0.24)
  for (let i = 0; i < n; i++) s.box([wide / n - 0.002, high, deep], { at: [at[0] - wide / 2 + (i + 0.5) * (wide / n), at[1], at[2]], color: i % 2 ? '#17181a' : YELLOW, glow: i % 2 ? 0 : 0.12, surface: 'painted', rough: 0.6, round: 0.004 })
}
/** A small lamp that says: this side is dangerous. */
export const lampDot = (s, at, color = RED, r = 0.05) => s.cylinder(r * 1.5, r * 1.3, 0.05, { at: [at[0], at[1], at[2] + 0.03], rot: [Math.PI / 2, 0, 0], color: DARK, metal: 0.6 }).ball(r, { at, color, glow: 6 })
/** A red bar of light along the top edge. It says: jump over me. */
export const jumpMark = (s, wide, at) => s.box([wide, 0.09, 0.05], { at, color: '#ff3414', glow: 5, round: 0.02 }).box([wide + 0.08, 0.14, 0.05], { at: [at[0], at[1], at[2] + 0.03], color: DARK, metal: 0.5, rough: 0.5, round: 0.01 })
/** A white gate of light down to the floor, with arrows that point down. It says: slide under me. z is the front of the obstacle. */
export function duckMark(s, z) {
  const light = { color: '#dcecff', round: 0.012 }
  s.box([2.24, 0.46, 0.04], { at: [0, 1.5, z + 0.02], color: '#14181c', rough: 0.4, metal: 0.4, round: 0.01 })
  s.box([2.2, 0.08, 0.05], { at: [0, 1.2, z], ...light, glow: 4 })
  s.mirror((k) => {
    s.box([0.055, 1.16, 0.05], { at: [k * 1.1, 0.6, z], ...light, glow: 2.6 })
    for (const x of [-0.62, 0, 0.62]) s.box([0.06, 0.26, 0.02], { at: [x + k * 0.085, 1.52, z - 0.01], rot: [0, 0, k * -0.72], ...light, glow: 3.4 })
  })
}
const bolt = (s, at) => s.cylinder(0.022, 0.022, 0.02, { at, rot: [Math.PI / 2, 0, 0], color: '#5c6166', metal: 0.8, rough: 0.4, seg: 8 })

export function roofLooks(stock) {
  // Edge of the roof, 4 m long, to the left (+X). Turn it half around for the right side.
  stock.model('parapet', 130, (s) => {
    s.box([0.34, 0.78, 4], { at: [0, 0.37, 0], surface: 'brick', color: '#5d4a40', round: 0.01 })
    s.box([0.5, 0.09, 4], { at: [0, 0.8, 0], surface: 'steel', color: '#6d747a', metal: 0.7, rough: 0.5, round: 0.015 })
    s.box([0.05, 0.34, 4], { at: [-0.2, 0.17, 0], surface: 'tar', color: '#2c2f32', round: 0.01 })
    s.tube([[-0.27, 0.42, -2], [-0.27, 0.42, 2]], 0.028, { color: '#4a4f54', metal: 0.7, rough: 0.45, steps: 1 })
    s.box([0.05, 0.1, 0.05], { at: [-0.22, 0.42, 0.7], color: DARK })
  })
  // The end of a roof, right across: a kerb with warning paint and a lamp on each side.
  stock.model('lip', 16, (s) => {
    s.box([EDGE * 2, 0.16, 0.3], { at: [0, 0.02, 0.1], surface: 'concrete', color: '#8a867d', round: 0.02 })
    stripes(s, EDGE * 2 - 0.2, 0.12, [0, 0.03, -0.06])
    for (const x of [-EDGE + 0.2, EDGE - 0.2]) { s.box([0.14, 0.5, 0.14], { at: [x, 0.3, 0.1], surface: 'painted', color: YELLOW, round: 0.02 }); s.ball(0.075, { at: [x, 0.62, 0.1], color: LAMP, glow: 6 }) }
  })

  // LOW: jump over it. A big air duct on feet.
  stock.model('duct', 26, (s) => {
    for (const x of [-0.85, 0.85]) s.box([0.09, 0.42, 0.6], { at: [x, 0.2, 0], color: '#4b5055', metal: 0.7, rough: 0.5, round: 0.01 }).box([0.3, 0.05, 0.75], { at: [x, 0.03, 0], surface: 'concrete', color: '#77746d', round: 0.01 })
    s.box([2.3, 0.52, 0.66], { at: [0, 0.6, 0], surface: 'sheet', color: '#8d9499', metal: 0.75, rough: 0.42, round: 0.03 })
    for (const x of [-1.13, -0.38, 0.38, 1.13]) s.box([0.05, 0.6, 0.74], { at: [x, 0.6, 0], color: '#6d747a', metal: 0.8, rough: 0.4, round: 0.01 })
    stripes(s, 2.2, 0.16, [0, 0.72, -0.35]); jumpMark(s, 2.1, [0, 0.89, -0.33])
    s.tube([[0.9, 0.3, 0.1], [0.95, 0.12, 0.1], [1.12, 0.06, 0.1]], 0.05, { color: DARK })
  })
  stock.model('condenser', 20, (s) => {
    s.box([2.2, 0.78, 0.86], { at: [0, 0.47, 0], surface: 'painted', color: '#9aa1a4', rough: 0.55, round: 0.03 })
    for (const x of [-0.95, 0.95]) s.box([0.12, 0.1, 0.8], { at: [x, 0.05, 0], color: DARK })
    for (const x of [-0.55, 0.55]) {
      s.cylinder(0.33, 0.33, 0.04, { at: [x, 0.47, -0.43], rot: [Math.PI / 2, 0, 0], color: '#15181b', rough: 0.9, seg: 20 })
      for (let i = 0; i < 5; i++) s.box([0.6, 0.055, 0.012], { at: [x, 0.47, -0.452], rot: [0, 0, (i / 5) * Math.PI], color: '#4c5257', metal: 0.7, rough: 0.4, round: 0.003 })
      s.torus(0.34, 0.018, { at: [x, 0.47, -0.455], rot: [Math.PI / 2, 0, 0], color: '#6d747a', metal: 0.8, seg: 20 })
    }
    for (let i = 0; i < 7; i++) s.box([0.13, 0.025, 0.02], { at: [0, 0.25 + i * 0.07, -0.435], color: '#3a3f44' })
    s.box([2.24, 0.04, 0.9], { at: [0, 0.87, 0], color: '#5f666b', metal: 0.6, rough: 0.45, round: 0.01 }); jumpMark(s, 2.1, [0, 0.89, -0.46])
    s.tube([[1, 0.3, 0.4], [1.15, 0.3, 0.6], [1.15, 0.02, 0.8]], 0.035, { color: '#a7673e', metal: 0.8, rough: 0.4 })
  })

  // HIGH: slide under it. A pipe bridge that crosses the lane.
  stock.model('bridge', 26, (s) => {
    for (const x of [-1.12, 1.12]) { s.box([0.11, 2.5, 0.11], { at: [x, 1.25, 0.2], surface: 'rust', color: '#6f6258', metal: 0.5, rough: 0.6, round: 0.01 }); s.box([0.3, 0.04, 0.34], { at: [x, 0.02, 0.2], color: '#4a4f54', metal: 0.7 }) }
    s.box([2.36, 0.62, 0.1], { at: [0, 1.5, -0.12], surface: 'painted', color: '#7d848a', metal: 0.3, rough: 0.55, round: 0.01 })
    for (const [y, r, z] of [[2.28, 0.17, 0.1], [2.02, 0.09, -0.02], [1.98, 0.07, 0.28]]) s.cylinder(r, r, 2.4, { at: [0, y, z], rot: [0, 0, Math.PI / 2], surface: 'steel', color: '#8a9197', metal: 0.8, rough: 0.35, seg: 14 })
    s.cylinder(0.22, 0.22, 0.09, { at: [0.55, 2.28, 0.1], rot: [0, 0, Math.PI / 2], color: '#5c6166', metal: 0.8, rough: 0.4, seg: 14 })
    duckMark(s, -0.2)
    for (const x of [-1.02, 1.02]) bolt(s, [x, 1.7, -0.18])
  })

  // FULL: go around it. The head of a staircase, and a big cooler.
  stock.model('stairhead', 16, (s) => {
    s.box([2.28, 2.56, 2.5], { at: [0, 1.28, 0], surface: 'brick', color: '#6b5347', round: 0.015 })
    s.box([2.5, 0.14, 2.74], { at: [0, 2.62, 0], surface: 'concrete', color: '#77746d', round: 0.02 }); s.box([2.52, 0.05, 2.76], { at: [0, 2.71, 0], surface: 'steel', color: '#5f666b', metal: 0.7, rough: 0.5, round: 0.01 })
    s.box([1.12, 2.1, 0.1], { at: [0, 1.06, -1.25], color: '#2d3236', metal: 0.5, rough: 0.5 }); s.box([0.96, 2, 0.06], { at: [0, 1.02, -1.29], surface: 'peeled', color: '#49616b', metal: 0.3, rough: 0.55, round: 0.01 })
    s.box([0.5, 0.42, 0.02], { at: [0, 1.62, -1.325], color: '#ffc98a', glow: 1.7, round: 0.005 }); s.box([0.04, 0.44, 0.03], { at: [0, 1.62, -1.33], color: DARK }); s.box([0.05, 0.16, 0.05], { at: [0.38, 1.02, -1.34], color: '#9aa1a6', metal: 0.9, rough: 0.3 })
    s.box([0.34, 0.1, 0.2], { at: [0, 2.32, -1.33], color: '#33393e', metal: 0.6, rough: 0.5 }); s.box([0.26, 0.03, 0.13], { at: [0, 2.265, -1.34], color: LAMP, glow: 7 })
    s.mirror((k) => lampDot(s, [k * 1.02, 2.4, -1.28])); s.box([1.3, 0.1, 0.5], { at: [0, 0.05, -1.5], surface: 'concrete', color: '#807c73' })
    s.box([0.4, 0.55, 0.16], { at: [-0.86, 1.35, -1.3], surface: 'painted', color: '#7a8288' }); s.tube([[-0.86, 1.1, -1.3], [-0.86, 0.1, -1.3]], 0.025, { color: '#565c61', steps: 1 })
  })
  stock.model('chiller', 16, (s) => {
    s.box([2.2, 2.2, 2.5], { at: [0, 1.35, 0], surface: 'painted', color: '#7f8a8c', rough: 0.5, metal: 0.2, round: 0.04 })
    for (const x of [-0.95, 0.95]) s.box([0.16, 0.26, 2.5], { at: [x, 0.13, 0], surface: 'rust', color: '#5a5550', metal: 0.5 })
    for (let i = 0; i < 13; i++) s.box([1.86, 0.045, 0.09], { at: [0, 0.55 + i * 0.105, -1.27], rot: [0.55, 0, 0], color: '#565f63', metal: 0.5, rough: 0.5, round: 0.006 })
    s.box([1.92, 1.5, 0.03], { at: [0, 1.17, -1.24], color: '#121517', rough: 1 }); stripes(s, 2.16, 0.18, [0, 2.2, -1.27])
    for (const z of [-0.6, 0.62]) { s.cylinder(0.5, 0.46, 0.2, { at: [0, 2.52, z], color: '#5f686c', metal: 0.5, rough: 0.5, seg: 22 }); s.cylinder(0.43, 0.43, 0.02, { at: [0, 2.6, z], color: '#101214', seg: 22 }) }
    s.mirror((k) => lampDot(s, [k * 0.98, 2.38, -1.27])); s.box([0.32, 0.24, 0.05], { at: [0.7, 1.98, -1.27], color: '#d8dcdd', rough: 0.5 })
  })

  // Upper route on roofs: a plant deck, 12.1 m long with a grating on top.
  stock.model('plant', 14, (s) => {
    s.box([2.26, 0.12, 12.4], { at: [0, DECK - 0.06, 0], surface: 'tread', color: '#80868a', metal: 0.6, rough: 0.5, round: 0.02 })
    s.box([2.1, 2.3, 12], { at: [0, 1.5, 0], surface: 'sheet', color: '#6f7a80', metal: 0.5, rough: 0.5, round: 0.03 }); s.box([2.2, 0.36, 12.1], { at: [0, 0.18, 0], surface: 'concrete', color: '#6f6c66' })
    for (let i = 0; i < 6; i++) s.mirror((k) => { s.box([0.1, 2.66, 0.14], { at: [k * 1.08, 1.4, -5.6 + i * 2.24], surface: 'rust', color: '#5b5048', metal: 0.5, rough: 0.6, round: 0.01 }); s.box([0.05, 0.9, 1.5], { at: [k * 1.07, 1.7, -4.5 + i * 2.24], color: '#171a1c', rough: 1 }) })
    s.mirror((k) => { s.box([0.05, 0.05, 12.3], { at: [k * 1.13, DECK - 0.02, 0], color: LAMP, glow: 1.6, round: 0.01 }); lampDot(s, [k * 0.98, 2.4, -6.05]) }); stripes(s, 2.2, 0.2, [0, 2.66, -6.22])
    s.box([1.7, 1.2, 0.05], { at: [0, 1.4, -6.03], surface: 'shutter', color: '#6b757b', metal: 0.4 })
  })
  stock.model('ramp', 6, (s) => {
    const long = 6.4, slope = Math.atan2(DECK, long), side = Math.hypot(DECK, long)
    s.box([2.2, 0.1, side], { at: [0, DECK / 2 - 0.05, 0], rot: [-slope, 0, 0], surface: 'tread', color: '#8a9094', metal: 0.65, rough: 0.45, round: 0.02 })
    s.mirror((k) => { s.box([0.09, 0.2, side], { at: [k * 1.12, DECK / 2 + 0.02, 0], rot: [-slope, 0, 0], surface: 'painted', color: YELLOW, round: 0.02 }); s.box([0.03, 0.03, side - 0.3], { at: [k * 1.06, DECK / 2 + 0.13, 0], rot: [-slope, 0, 0], color: LAMP, glow: 3.2 }) })
    for (let i = 1; i < 5; i++) { const z = -long / 2 + (i / 5) * long, h = (i / 5) * DECK - 0.1; s.mirror((k) => s.box([0.1, h, 0.1], { at: [k * 1.02, h / 2, z], surface: 'rust', color: '#5b5048', metal: 0.5 })) }
    for (let i = 0; i < 3; i++) for (const k of [-1, 1]) { const u = 0.24 + i * 0.26; s.box([0.62, 0.012, 0.16], { at: [k * 0.27, u * DECK + 0.012, -long / 2 + u * long], rot: [-slope, k * 0.6, 0], color: '#d9a13a', glow: 0.5, round: 0.003 }) }
  })

  // The wall to run on: a hoarding of steel, lit from above. 4 m long, it stands to the left.
  stock.model('hoarding', 40, (s) => {
    s.box([0.16, 4.6, 4], { at: [0, 1.7, 0], surface: 'peeled', color: '#8a5a35', metal: 0.25, rough: 0.55, round: 0.01 })
    s.box([0.24, 0.14, 4], { at: [-0.02, 4.02, 0], color: '#3c4146', metal: 0.6, rough: 0.5 }); s.box([0.24, 0.16, 4], { at: [-0.02, -0.52, 0], color: '#3c4146', metal: 0.6, rough: 0.5 })
    for (const z of [-1.94, 0]) s.box([0.2, 4.5, 0.1], { at: [-0.02, 1.7, z], surface: 'rust', color: '#4d443d', metal: 0.5, round: 0.01 })
    // Arrows along the way.
    for (const z of [-1, 1]) for (const k of [-1, 1]) s.box([0.03, 0.17, 0.92], { at: [-0.095, 1.62 + k * 0.29, z], rot: [k * 0.68, 0, 0], color: '#ffcf8f', glow: 0.75, round: 0.004 })
    s.box([0.05, 0.05, 3.8], { at: [-0.12, 0.62, 0], color: LAMP, glow: 2.4 })
    s.tube([[0, 4.05, 0.9], [-0.35, 4.4, 0.9], [-0.75, 4.42, 0.9]], 0.03, { color: '#4a4f54', metal: 0.7 }); s.box([0.16, 0.08, 0.7], { at: [-0.82, 4.38, 0.9], rot: [0, 0, 0.5], color: '#2c3135' }); s.box([0.12, 0.03, 0.62], { at: [-0.8, 4.335, 0.9], rot: [0, 0, 0.5], color: '#ffd6a0', glow: 6 })
    for (const z of [-1.6, 1.2]) s.box([1.6, 0.1, 0.1], { at: [0.7, 1.2, z], rot: [0, 0, -0.9], color: '#4d443d', metal: 0.4 })
  }, { fine: 0.6 })

  // Things that stand beside the way.
  stock.model('floodlight', 26, (s) => {
    s.cylinder(0.09, 0.055, 5.2, { at: [0, 2.6, 0], surface: 'steel', color: '#6b7278', metal: 0.7, rough: 0.45, seg: 10 }); s.box([0.36, 0.3, 0.36], { at: [0, 0.15, 0], surface: 'concrete', color: '#807c73' })
    s.tube([[0, 5.1, 0], [-0.35, 5.45, 0], [-1.05, 5.5, 0]], 0.04, { color: '#6b7278', metal: 0.7 }); s.box([0.7, 0.13, 0.3], { at: [-1.3, 5.48, 0], color: '#3b4146', metal: 0.5, rough: 0.5, round: 0.04 }); s.box([0.56, 0.03, 0.2], { at: [-1.3, 5.405, 0], color: LAMP, glow: 9 })
    s.box([0.2, 0.34, 0.14], { at: [0, 1.3, -0.1], color: '#7a8288' })
  })
  stock.model('mushroom', 30, (s) => { s.cylinder(0.24, 0.24, 0.8, { at: [0, 0.4, 0], surface: 'sheet', color: '#878d91', metal: 0.7, rough: 0.5 }); s.lathe([[0.1, 0.72], [0.42, 0.74], [0.46, 0.82], [0.3, 0.98], [0, 1.04]], { color: '#6d747a', metal: 0.75, rough: 0.45 }) })
  stock.model('skylight', 14, (s) => {
    s.box([1.3, 0.34, 2.6], { at: [0, 0.17, 0], surface: 'concrete', color: '#6f6c66' })
    for (const k of [-1, 1]) { s.box([0.86, 0.03, 2.5], { at: [k * 0.36, 0.56, 0], rot: [0, 0, -k * 0.56], color: LAMP, glow: 1.15, round: 0.005 }); for (let i = 0; i < 4; i++) s.box([0.88, 0.05, 0.05], { at: [k * 0.36, 0.58, -1.2 + i * 0.8], rot: [0, 0, -k * 0.56], color: '#33393d', metal: 0.5 }) }
    s.box([0.1, 0.07, 2.6], { at: [0, 0.8, 0], color: '#33393d', metal: 0.5 })
  })
  stock.model('mast', 14, (s) => {
    s.cylinder(0.06, 0.03, 6.4, { at: [0, 3.2, 0], color: '#6b7278', metal: 0.7, rough: 0.45, seg: 8 })
    for (const [y, w] of [[4.3, 1.3], [4.9, 1], [5.5, 0.7]]) s.box([w, 0.03, 0.03], { at: [0, y, 0], color: '#8a9197', metal: 0.8 })
    s.cylinder(0.34, 0.3, 0.1, { at: [0, 3.3, -0.16], rot: [1.35, 0, 0], color: '#b9bec0', rough: 0.5, seg: 18 }); s.ball(0.06, { at: [0, 6.45, 0], color: RED, glow: 7 })
    for (const a of [0.4, 2.5, 4.6]) s.tube([[0, 4, 0], [Math.sin(a) * 1.1, 0, Math.cos(a) * 1.1]], 0.008, { color: '#777', steps: 1, seg: 6 })
  })
  stock.model('watertank', 16, (s) => {
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) s.box([0.16, 2.6, 0.16], { at: [x, 1.3, z], surface: 'rust', color: '#4d443d', metal: 0.5 })
    s.cylinder(1.65, 1.65, 3, { at: [0, 4.1, 0], surface: 'planks', color: '#5d4b3d', seg: 22 }); for (const y of [2.9, 3.6, 4.4, 5.2]) s.torus(1.67, 0.025, { at: [0, y, 0], color: '#3d3a38', metal: 0.6, seg: 22 })
    s.lathe([[1.85, 5.55], [1.8, 5.62], [0.12, 6.7], [0, 6.72]], { surface: 'sheet', color: '#4d5458', metal: 0.5, seg: 22 })
  })
  stock.model('chimney', 12, (s) => { s.cylinder(1.5, 1, 26, { at: [0, 11, 0], surface: 'oldbrick', color: '#6a5448', seg: 20 }); s.torus(1.05, 0.12, { at: [0, 23.6, 0], surface: 'concrete', color: '#6a665e', seg: 20 }); for (const a of [0, 2.1, 4.2]) s.ball(0.12, { at: [Math.sin(a) * 1.1, 22.6, Math.cos(a) * 1.1], color: RED, glow: 7 }) })
}
