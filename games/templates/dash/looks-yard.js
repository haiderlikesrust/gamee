import { LAMP, STEEL } from './colors.js'
import { DECK, LANES, laneX } from './lanes.js'
import { DARK, duckMark, jumpMark, lampDot, RED, stripes } from './looks-roof.js'

// Models of the freight deck and of the loading hall.

/** Colours a container or a wagon may have. Faded, never bright. */
export const PAINTS = ['#8a4028', '#2f5a63', '#4d5a34', '#6b6f73', '#8a6a2c', '#34455e', '#6b3a34']

function wheels(s, z) {
  s.box([1.9, 0.26, 2.3], { at: [0, 0.62, z], surface: 'rust', color: '#3f3a37', metal: 0.5 })
  for (const q of [-0.78, 0.78]) { s.mirror((k) => s.cylinder(0.42, 0.42, 0.12, { at: [k * 0.72, 0.42, z + q], rot: [0, 0, Math.PI / 2], color: '#4a4543', metal: 0.8, rough: 0.45, seg: 18 })); s.cylinder(0.07, 0.07, 1.5, { at: [0, 0.42, z + q], rot: [0, 0, Math.PI / 2], color: '#3a3633', metal: 0.7 }) }
}

export function yardLooks(stock) {
  // Three tracks set into the slabs, 6 m long.
  stock.model('tracks', 44, (s) => {
    for (const l of LANES) for (const k of [-0.62, 0.62]) { s.box([0.075, 0.05, 6], { at: [laneX(l) + k, 0.02, 0], surface: 'steel', color: '#a3a9ad', metal: 0.95, rough: 0.24, round: 0.01 }); s.box([0.06, 0.012, 6], { at: [laneX(l) + k + 0.075 * Math.sign(-k), 0.004, 0], color: '#0e1012', rough: 0.9, round: 0.002 }) }
  }, { fine: 0.5, shadow: false, sharp: true })
  stock.model('railing', 60, (s) => {
    s.box([0.3, 0.3, 4], { at: [0, 0.12, 0], surface: 'concrete', color: '#7d796f', round: 0.02 })
    for (const z of [-1.4, 0.6]) s.box([0.07, 1.1, 0.07], { at: [0, 0.75, z], surface: 'rust', color: '#5b5048', metal: 0.5 })
    for (const y of [0.72, 1.28]) s.cylinder(0.03, 0.03, 4, { at: [0, y, 0], rot: [Math.PI / 2, 0, 0], color: '#6b7278', metal: 0.8, rough: 0.4, seg: 8 })
  }, { sharp: true })
  // LOW
  stock.model('barrier', 26, (s) => {
    s.loft([{ at: [0, 0.02, 0], w: 1.12, d: 0.36, n: 8 }, { at: [0, 0.24, 0], w: 1.12, d: 0.34, n: 8 }, { at: [0, 0.42, 0], w: 1.1, d: 0.18, n: 8 }, { at: [0, 0.84, 0], w: 1.08, d: 0.13, n: 8 }], { surface: 'concrete', color: '#8f8b81', seg: 24 })
    stripes(s, 2.1, 0.2, [0, 0.68, -0.165]); jumpMark(s, 2, [0, 0.89, -0.1])
    for (const x of [-0.7, 0.7]) s.torus(0.07, 0.014, { at: [x, 0.92, 0.04], rot: [Math.PI / 2, 0, 0], color: '#4a4543', metal: 0.8, arc: 0.5, seg: 12 })
  })
  stock.model('sleepers', 20, (s) => {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3 - (i > 1 ? 1 : 0); j++) s.box([2.25, 0.2, 0.25], { at: [((i * 7 + j * 3) % 5) * 0.012, 0.14 + i * 0.235, -0.3 + j * 0.3 + (i > 1 ? 0.15 : 0)], surface: 'planks', color: i % 2 ? '#5a4d40' : '#665747', round: 0.015 })
    for (const x of [-0.8, 0.8]) s.box([0.05, 0.74, 0.98], { at: [x, 0.38, 0], color: '#3c4146', metal: 0.6, round: 0.005 }); jumpMark(s, 2.1, [0, 0.84, -0.32])
  })
  // HIGH: the loading gauge every wagon has to fit under.
  stock.model('gauge', 26, (s) => {
    s.mirror((k) => { s.box([0.14, 3.1, 0.14], { at: [k * 1.12, 1.55, 0.1], surface: 'rust', color: '#6a5d52', metal: 0.5, round: 0.01 }); s.box([0.32, 0.16, 0.36], { at: [k * 1.12, 0.08, 0.1], surface: 'concrete', color: '#807c73' }); s.box([0.05, 0.62, 0.05], { at: [k * 0.7, 2.7, 0], color: '#3c4146', metal: 0.7 }) })
    s.box([2.5, 0.16, 0.2], { at: [0, 3.08, 0.1], surface: 'rust', color: '#6a5d52', metal: 0.5 })
    s.box([2.3, 1.18, 0.08], { at: [0, 1.78, -0.06], surface: 'peeled', color: '#8a8f92', metal: 0.3, rough: 0.55, round: 0.01 }); stripes(s, 2.26, 0.14, [0, 2.26, -0.115]); duckMark(s, -0.15)
    for (let i = 0; i < 3; i++) s.box([0.34, 0.34, 0.012], { at: [-0.7 + i * 0.7, 1.86, -0.11], rot: [0, 0, Math.PI / 4], color: '#c9962a', rough: 0.5, round: 0.004 })
  })
  // FULL
  const box = (long) => (s) => {
    s.box([2.28, 2.42, long - 0.06], { at: [0, 1.42, 0], surface: 'ribbed*', color: '#ffffff', metal: 0.15, rough: 0.5, round: 0.02 })
    s.mirror((k) => { for (const z of [-1, 1]) s.box([0.16, 2.62, 0.16], { at: [k * 1.1, 1.36, z * (long / 2 - 0.08)], surface: 'painted*', color: '#d8d8d8', rough: 0.5, round: 0.015 }); for (const y of [0.12, 2.62]) s.box([0.12, 0.15, long], { at: [k * 1.11, y, 0], surface: 'painted*', color: '#d0d0d0', rough: 0.5, round: 0.015 }); for (const z of [-1, 1]) for (const y of [0.1, 2.64]) s.box([0.2, 0.17, 0.2], { at: [k * 1.08, y, z * (long / 2 - 0.09)], color: '#3f4448', metal: 0.7, rough: 0.5, round: 0.02 }) })
    // Doors toward the runner.
    s.box([2.06, 2.3, 0.05], { at: [0, 1.38, -long / 2 + 0.01], surface: 'painted*', color: '#c8c8c8', rough: 0.5, round: 0.01 }); s.box([0.025, 2.3, 0.02], { at: [0, 1.38, -long / 2 - 0.02], color: '#0f1113' })
    for (const x of [-0.72, -0.28, 0.28, 0.72]) { s.cylinder(0.022, 0.022, 2.34, { at: [x, 1.38, -long / 2 - 0.045], color: '#8a9197', metal: 0.8, rough: 0.35, seg: 8 }); s.box([0.05, 0.04, 0.26], { at: [x + 0.09, 1.1, -long / 2 - 0.05], rot: [0, Math.PI / 2, 0], color: '#9aa1a6', metal: 0.8, rough: 0.35 }) }
    s.box([0.46, 0.3, 0.012], { at: [0.62, 2.12, -long / 2 - 0.022], color: '#c9ccca', rough: 0.6 }); s.box([0.3, 0.05, 0.012], { at: [0.62, 2.18, -long / 2 - 0.03], color: '#26292c' }); s.box([0.36, 0.03, 0.012], { at: [0.62, 2.08, -long / 2 - 0.03], color: '#26292c' })
    stripes(s, 2.04, 0.14, [0, 0.34, -long / 2 - 0.02]); s.mirror((k) => lampDot(s, [k * 0.98, 2.42, -long / 2 - 0.03]))
  }
  stock.model('container', 24, box(6.1)); stock.model('halfbox', 20, box(2.6))
  // The same box in few triangles, for the stacks beside the way.
  stock.model('stacked', 90, (s) => {
    s.box([2.28, 2.42, 6.04], { at: [0, 1.42, 0], surface: 'ribbed*', color: '#ffffff', metal: 0.15, rough: 0.5, round: 0 })
    s.mirror((k) => { for (const z of [-1, 1]) s.box([0.17, 2.64, 0.17], { at: [k * 1.09, 1.37, z * 2.97], surface: 'painted*', color: '#d8d8d8', rough: 0.5, round: 0 }); for (const y of [0.12, 2.62]) s.box([0.13, 0.15, 6.08], { at: [k * 1.1, y, 0], surface: 'painted*', color: '#d0d0d0', rough: 0.5, round: 0 }) })
    for (const z of [-1, 1]) for (const y of [0.12, 2.62]) s.box([2.2, 0.15, 0.13], { at: [0, y, z * 3], surface: 'painted*', color: '#d0d0d0', rough: 0.5, round: 0 })
  }, { sharp: true })
  // A shunter pushing its wagons toward the runner, lamps on.
  stock.model('loco', 5, (s) => {
    wheels(s, -5); wheels(s, -1.6); wheels(s, 1.8); wheels(s, 5); s.box([2.2, 0.3, 13.2], { at: [0, 0.95, 0], surface: 'rust', color: '#33373a', metal: 0.5 })
    s.box([1.7, 1.25, 3.2], { at: [0, 1.7, -4.8], surface: 'painted', color: STEEL, rough: 0.45, round: 0.09 }); s.box([2.2, 1.95, 1.9], { at: [0, 2.05, -2.2], surface: 'painted', color: STEEL, rough: 0.45, round: 0.07 }); s.box([2.36, 0.12, 2.2], { at: [0, 3.05, -2.2], color: '#33393d', metal: 0.4, rough: 0.5 })
    s.box([1.7, 0.6, 0.04], { at: [0, 2.6, -3.17], color: '#ffd9a6', glow: 0.55, rough: 0.1 }); s.box([0.06, 0.62, 0.05], { at: [0, 2.6, -3.18], color: DARK }); for (let i = 0; i < 5; i++) s.mirror((k) => s.box([0.03, 0.7, 0.36], { at: [k * 0.86, 1.7, -6 + i * 0.5], color: '#1a1d1f' }))
    s.box([1.5, 0.75, 0.04], { at: [0, 1.65, -6.42], color: '#17191b', rough: 0.9 }); for (let i = 0; i < 6; i++) s.box([1.5, 0.03, 0.05], { at: [0, 1.36 + i * 0.12, -6.44], color: '#4a4f54', metal: 0.7 })
    s.box([2.2, 0.42, 0.18], { at: [0, 0.98, -6.62], surface: 'painted', color: '#9c2c1c', rough: 0.5 }); stripes(s, 2.16, 0.3, [0, 0.98, -6.72])
    s.mirror((k) => { s.cylinder(0.19, 0.19, 0.22, { at: [k * 0.68, 2.05, -6.42], rot: [Math.PI / 2, 0, 0], color: '#2a2e31', metal: 0.6, seg: 18 }); s.cylinder(0.15, 0.15, 0.03, { at: [k * 0.68, 2.05, -6.55], rot: [Math.PI / 2, 0, 0], color: '#fff1d6', glow: 10, seg: 18 }); s.cylinder(0.17, 0.17, 0.35, { at: [k * 0.78, 0.98, -6.85], rot: [Math.PI / 2, 0, 0], color: '#4a4f54', metal: 0.8, rough: 0.4, seg: 14 }) })
    s.box([2.2, 2, 7], { at: [0, 2.1, 3], surface: 'ribbed', color: '#4c5356', metal: 0.2, rough: 0.5, round: 0.03 }); s.box([2.28, 0.1, 7.1], { at: [0, 3.12, 3], color: '#33393d', metal: 0.4 })
  })
  // The upper route on the freight deck: a box wagon with a walkway on its roof.
  stock.model('wagon', 14, (s) => {
    wheels(s, -4.2); wheels(s, 4.2); s.box([2.1, 0.24, 12], { at: [0, 0.9, 0], surface: 'rust', color: '#3f3a37', metal: 0.5 })
    s.box([2.2, 1.72, 11.9], { at: [0, 1.88, 0], surface: 'ribbed*', color: '#ffffff', metal: 0.15, rough: 0.5, round: 0.03 }); s.box([2.3, 0.16, 12.1], { at: [0, DECK - 0.09, 0], surface: 'tread', color: '#7b8185', metal: 0.6, rough: 0.5, round: 0.02 })
    s.mirror((k) => { s.box([0.06, 1.5, 2.6], { at: [k * 1.12, 1.86, 0], surface: 'painted*', color: '#b0b0b0', rough: 0.5 }); s.box([0.04, 0.05, 11.8], { at: [k * 1.13, 2.64, 0], color: '#4a4f54', metal: 0.7 }); s.box([0.05, 0.045, 12], { at: [k * 1.14, DECK - 0.01, 0], color: LAMP, glow: 1.6, round: 0.01 }); lampDot(s, [k * 0.98, 2.5, -5.98]) })
    stripes(s, 2.18, 0.2, [0, 1.1, -6]); s.cylinder(0.1, 0.1, 0.7, { at: [0, 0.86, 6.3], rot: [Math.PI / 2, 0, 0], color: '#3a3633', metal: 0.7 }); s.mirror((k) => s.cylinder(0.14, 0.14, 0.5, { at: [k * 0.72, 0.92, -6.1], rot: [Math.PI / 2, 0, 0], color: '#4a4f54', metal: 0.7, seg: 12 }))
    for (let i = 0; i < 5; i++) s.box([0.42, 0.025, 0.03], { at: [-0.86, 1.2 + i * 0.32, -5.99], color: '#8a9197', metal: 0.7 })
  })
  // Beside and above the deck.
  stock.model('gantry', 6, (s) => {
    s.mirror((k) => { for (const z of [-1.4, 1.4]) s.box([0.42, 9, 0.42], { at: [k * 7.4, 4.5, z], surface: 'painted', color: STEEL, rough: 0.5, round: 0.03 }); s.box([0.3, 0.3, 2.8], { at: [k * 7.4, 3, 0], surface: 'painted', color: STEEL }); s.box([0.6, 0.5, 4.2], { at: [k * 7.4, 0.25, 0], surface: 'rust', color: '#3f3a37', metal: 0.5 }); for (let i = 0; i < 2; i++) s.box([0.14, 6.2, 0.14], { at: [k * 7.4, 5.9, 0], rot: [(i ? 1 : -1) * 0.44, 0, 0], surface: 'rust', color: '#5b5048' }) })
    for (const z of [-1.2, 1.2]) s.box([17.4, 0.9, 0.36], { at: [0, 9.3, z], surface: 'painted', color: STEEL, rough: 0.5, round: 0.03 }); s.box([2.6, 1.2, 2], { at: [-5.1, 8.6, 0], surface: 'painted', color: '#5f666b', rough: 0.5 }); s.box([1.2, 0.5, 1.4], { at: [-5.1, 7.8, 0], color: '#33393d' })
    // The load hangs outside the lanes, a jet comes past at this height.
    for (const x of [-5.6, -4.6]) s.cylinder(0.02, 0.02, 1.6, { at: [x, 7, 0], color: '#222' }); s.box([2.2, 0.24, 0.8], { at: [-5.1, 6.2, 0], surface: 'painted', color: '#c9962a' })
    for (const x of [-4.4, 0, 4.4]) s.box([0.9, 0.12, 0.36], { at: [x, 8.78, -1.2], color: '#33393d' }).box([0.76, 0.04, 0.26], { at: [x, 8.7, -1.2], color: LAMP, glow: 9 })
    lampDot(s, [-8.4, 9.9, -1.3]); lampDot(s, [8.4, 9.9, -1.3])
  })
  stock.model('signal', 14, (s) => {
    s.cylinder(0.1, 0.07, 4.6, { at: [0, 2.3, 0], surface: 'steel', color: '#6b7278', metal: 0.6, seg: 10 }); s.box([0.46, 1.2, 0.26], { at: [0, 4.2, -0.1], color: '#17191b', rough: 0.6, round: 0.05 })
    for (const [y, c, g] of [[4.55, RED, 7], [4.2, '#332a14', 0], [3.85, '#122a1a', 0]]) { s.cylinder(0.12, 0.12, 0.03, { at: [0, y, -0.24], rot: [Math.PI / 2, 0, 0], color: c, glow: g, seg: 14 }); s.box([0.32, 0.03, 0.2], { at: [0, y + 0.14, -0.3], color: '#17191b' }) }
    s.box([0.3, 0.4, 0.2], { at: [0, 0.8, -0.1], surface: 'painted', color: '#7a8288' })
  }, { sharp: true })
}

export function hallLooks(stock) {
  // One bay of the hall, 8 m long: posts, roof truss, walls with windows and lamps.
  stock.model('bay', 28, (s) => {
    s.mirror((k) => {
      s.box([0.34, 9, 0.4], { at: [k * 6, 4.5, 0], surface: 'rust', color: '#4b4540', metal: 0.4, rough: 0.6, round: 0.02 }); s.box([0.6, 1, 0.66], { at: [k * 6, 0.5, 0], surface: 'concrete', color: '#7d796f' }); stripes(s, 0.56, 0.3, [k * 6, 1.1, -0.21])
      s.box([0.24, 3.6, 8], { at: [k * 6.6, 1.8, 4], surface: 'brick', color: '#5f4b41', round: 0.01 }); s.box([0.2, 1.9, 8], { at: [k * 6.6, 8.1, 4], surface: 'sheet', color: '#565d60', metal: 0.4, round: 0.01 }); s.box([0.36, 0.16, 8], { at: [k * 6.56, 3.62, 4], surface: 'concrete', color: '#6f6c66' })
      // Tall windows full of blue evening.
      for (let i = 0; i < 4; i++) { s.box([0.05, 3.3, 1.72], { at: [k * 6.62, 5.4, 1 + i * 2], color: '#35506b', glow: 0.32, rough: 0.2, round: 0.005 }); for (let j = 0; j < 3; j++) s.box([0.09, 0.05, 1.8], { at: [k * 6.59, 4.55 + j * 0.85, 1 + i * 2], color: '#1f2427' }); for (const q of [-0.9, 0]) s.box([0.09, 3.4, 0.07], { at: [k * 6.59, 5.4, 1 + i * 2 + q], color: '#1f2427' }) }
      s.box([0.2, 0.05, 5.4], { at: [k * 3.2, 9.95, 4], rot: [0, 0, 0], color: '#4a4f54' })
      s.box([6.7, 0.08, 8], { at: [k * 3.3, 9.72, 4], rot: [0, 0, -k * 0.2], surface: 'sheet', color: '#3f4649', metal: 0.4, round: 0.01 }); s.box([1.1, 0.03, 5], { at: [k * 2.4, 9.8, 4], rot: [0, 0, -k * 0.2], color: '#3a5672', glow: 0.5, round: 0.005 })
    })
    s.box([12.2, 0.2, 0.24], { at: [0, 8.4, 0], surface: 'rust', color: '#4b4540', metal: 0.4 }); s.mirror((k) => { s.box([6.3, 0.18, 0.22], { at: [k * 3.05, 9.5, 0], rot: [0, 0, -k * 0.2], surface: 'rust', color: '#4b4540', metal: 0.4 }); for (let i = 0; i < 4; i++) s.box([0.1, 1.5 - i * 0.1, 0.1], { at: [k * (0.6 + i * 1.4), 9.05 - i * 0.12, 0], rot: [0, 0, k * 0.55], color: '#3f3a36', metal: 0.4 }) })
    // Lamps hang over the gaps between the lanes, never in the way of a jet.
    s.mirror((k) => { s.cylinder(0.012, 0.012, 1.1, { at: [k * 4.5, 7.95, 4], color: '#222', seg: 6 }); s.lathe([[0.42, 0], [0.4, 0.06], [0.16, 0.26], [0.07, 0.42], [0, 0.43]], { at: [k * 4.5, 7.05, 4], color: '#3b4a44', metal: 0.4, rough: 0.45 }); s.cylinder(0.3, 0.3, 0.03, { at: [k * 4.5, 7.07, 4], color: LAMP, glow: 9, seg: 18 }) })
  }, { fine: 0.6, sharp: true })
  // The gate at both ends.
  stock.model('gate', 5, (s) => {
    s.mirror((k) => { s.box([5, 12, 0.6], { at: [k * 8.3, 5, 0], surface: 'brick', color: '#6b5347', round: 0.02 }); s.box([0.5, 8.6, 0.8], { at: [k * 5.75, 4.3, 0], surface: 'concrete', color: '#7d796f' }); stripes(s, 0.48, 0.9, [k * 5.75, 1, -0.42]); lampDot(s, [k * 5.75, 5, -0.4], RED, 0.09) })
    s.box([22, 3.2, 0.6], { at: [0, 10.2, 0], surface: 'brick', color: '#6b5347' }); s.box([11.8, 0.7, 0.9], { at: [0, 8.55, 0], surface: 'concrete', color: '#7d796f' }); s.box([10.6, 0.4, 0.3], { at: [0, 8, -0.3], surface: 'shutter', color: '#5f686c', metal: 0.4 })
    for (const x of [-3.6, 0, 3.6]) { s.box([0.8, 0.16, 0.5], { at: [x, 9.2, -0.6], color: '#2c3135' }); s.box([0.66, 0.04, 0.36], { at: [x, 9.1, -0.62], color: LAMP, glow: 9 }) }
  })
  stock.model('crates', 20, (s) => {
    s.box([2.2, 0.12, 0.84], { at: [0, 0.07, 0], surface: 'planks', color: '#6f5d49' }); for (const x of [-0.74, 0.02, 0.76]) { s.box([0.7, 0.66, 0.74], { at: [x, 0.47, 0], surface: 'planks', color: x > 0.5 ? '#7a6650' : '#6a5844', round: 0.015 }); for (const k of [-0.29, 0.29]) s.box([0.07, 0.7, 0.78], { at: [x + k, 0.47, 0], surface: 'planks', color: '#57493a', round: 0.01 }) }
    jumpMark(s, 2.1, [0, 0.88, -0.38])
  })
  stock.model('conveyor', 26, (s) => {
    s.mirror((k) => { s.box([0.12, 2.4, 0.12], { at: [k * 1.13, 1.2, 0.1], surface: 'painted', color: '#5f686c', round: 0.01 }); s.box([0.06, 0.06, 1], { at: [k * 1.13, 0.05, 0.1], color: '#3c4146', metal: 0.6 }) })
    s.box([2.44, 0.24, 1], { at: [0, 1.36, 0.2], surface: 'painted', color: STEEL, rough: 0.5, round: 0.02 }); s.box([2.4, 0.03, 0.86], { at: [0, 1.5, 0.2], color: '#17191b', rough: 0.8 }); for (const x of [-0.7, 0.36]) s.box([0.72, 0.56, 0.62], { at: [x, 1.8, 0.2], surface: 'planks', color: '#75614c', round: 0.02 })
    duckMark(s, -0.34)
  })
  stock.model('press', 16, (s) => {
    s.box([2.2, 0.5, 2.5], { at: [0, 0.25, 0], surface: 'concrete', color: '#6f6c66' }); s.box([2.1, 2.1, 2.3], { at: [0, 1.5, 0], surface: 'painted', color: '#3f5a55', rough: 0.45, metal: 0.2, round: 0.06 }); s.box([1.5, 0.9, 0.06], { at: [0, 1.75, -1.16], color: '#101315', rough: 0.8 })
    s.box([1.2, 0.1, 0.05], { at: [0, 1.75, -1.2], color: '#ff8a3a', glow: 2.6 }); for (const x of [-0.45, 0, 0.45]) s.cylinder(0.1, 0.1, 0.8, { at: [x, 1.8, -1.14], color: '#8a9197', metal: 0.85, rough: 0.3, seg: 12 }); s.cylinder(0.36, 0.36, 0.3, { at: [0.5, 2.62, 0.3], color: '#4a4f54', metal: 0.6 }); stripes(s, 2.08, 0.16, [0, 0.62, -1.17])
    s.box([0.4, 0.5, 0.1], { at: [-0.8, 1.2, -1.2], surface: 'painted', color: '#9aa1a4' }); s.ball(0.04, { at: [-0.88, 1.3, -1.26], color: '#5cff9a', glow: 4 }); s.ball(0.04, { at: [-0.72, 1.3, -1.26], color: RED, glow: 5 }); s.mirror((k) => lampDot(s, [k * 0.98, 2.4, -1.18]))
  })
}
