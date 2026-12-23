import { mix, Sculpt, sculpt, shade, THREE, toColor } from '@coinop/engine'

// The cast and their hover karts. A kart is one mesh plus the driver's head, which
// looks into the corners. Add a racer by adding a line to CAST and a head to HEADS.

/** main, trim and coat are colours. fin is the shape at the tail. nerve is 0 (careful) to 1 (daring). */
export const CAST = [
  { id: 'pip', name: 'Pip', head: 'otter', main: 'primary', trim: 'secondary', coat: '#3f5f8f', skin: '#8d5f41', fin: 'sail', nerve: 0.6 },
  { id: 'marlo', name: 'Marlo', head: 'gull', main: '#4f8fe0', trim: '#ffffff', coat: '#2f4c7c', skin: '#fbf7ee', fin: 'twin', nerve: 0.95 },
  { id: 'brine', name: 'Brine', head: 'crab', main: '#ffb23e', trim: '#5a3550', coat: '#d8433f', skin: '#e8543f', fin: 'hoop', nerve: 0.8 },
  { id: 'nettle', name: 'Nettle', head: 'squid', main: '#8a63d6', trim: '#ffd9f2', coat: '#5b3aa0', skin: '#c08cf0', fin: 'sail', nerve: 0.7 },
  { id: 'dune', name: 'Dune', head: 'fennec', main: '#2fb58f', trim: '#fff0c9', coat: '#c9763f', skin: '#efc084', fin: 'twin', nerve: 0.6 },
  { id: 'juno', name: 'Juno', head: 'goat', main: '#f07fa8', trim: '#fff4ee', coat: '#4d6b57', skin: '#efe7da', fin: 'hoop', nerve: 0.45 },
  { id: 'beacon', name: 'Beacon', head: 'buoy', main: '#3c4358', trim: '#ffd23f', coat: '#59627c', skin: '#ff6a3d', fin: 'twin', nerve: 0.35 },
  { id: 'moss', name: 'Moss', head: 'turtle', main: '#b6cf4a', trim: '#5d4632', coat: '#6b7f3a', skin: '#8fb85e', fin: 'sail', nerve: 0.25 },
]
/** Shop skins 1 to 9 for the player's kart: main, trim, coat. */
export const SKINS = [null, ['#2f9fe8', '#f4fbff', '#1f3f7a'], ['#23c08a', '#fff2cf', '#14614c'], ['#8c5cf0', '#ffe2f6', '#3c2a80'], ['#ff8fb1', '#fff6f0', '#a03d6c'], ['#2b2f3d', '#ff5a4a', '#565d75'], ['#ffd13f', '#3a3350', '#a86a1c'], ['#f4f1ea', '#35b8c8', '#5f7488'], ['#ff7a2e', '#22304a', '#8f3216'], ['#16b7c4', '#ffcf5a', '#0f5560']]

/** Heads sit with the neck at the origin and look along +Z. c is the fur colour, t the trim. */
const HEADS = {
  otter(s, c, t) {
    // Flat and wide with low ears and pale cheeks: an otter, not a bear.
    const pale = mix(c, '#fff0dc', 0.82)
    s.ball([0.33, 0.24, 0.3], { at: [0, 0.28, 0], color: c }); s.ball([0.27, 0.15, 0.21], { at: [0, 0.17, 0.11], color: pale }); s.mirror((k) => s.ball([0.12, 0.095, 0.1], { at: [k * 0.085, 0.2, 0.28], color: pale })); s.ball([0.075, 0.045, 0.045], { at: [0, 0.27, 0.36], color: '#2a2024' })
    s.mirror((k) => { s.ball([0.05, 0.06, 0.035], { at: [k * 0.315, 0.32, -0.02], color: shade(c, -0.2) }); s.ball([0.045, 0.055, 0.03], { at: [k * 0.14, 0.32, 0.26], color: '#1f1a20', rough: 0.2 }); for (const a of [0.12, -0.12]) s.cylinder(0.006, 0.004, 0.2, { at: [k * 0.26, 0.2 + a * 0.2, 0.3], rot: [0, 0, Math.PI / 2 + k * a * 1.5], color: '#fff6ea', seg: 4 }) }); goggles(s, t, 0.42)
  },
  gull(s, c, t) {
    s.ball([0.25, 0.28, 0.27], { at: [0, 0.28, 0], color: c }); s.loft([{ at: [0, 0.27, 0.2], w: 0.1, d: 0.08 }, { at: [0, 0.27, 0.42], w: 0.07, d: 0.05 }, { at: [0, 0.22, 0.56], w: 0.025, d: 0.03 }], { color: '#ff9d2e', seg: 10 })
    s.mirror((k) => s.ball([0.03, 0.045, 0.045], { at: [k * 0.2, 0.33, 0.15], color: '#1f1a20', rough: 0.2 })); s.ball([0.27, 0.2, 0.28], { at: [0, 0.42, -0.04], color: t }); s.loft([{ at: [0, 0.4, 0.2], w: 0.2, d: 0.02 }, { at: [0, 0.37, 0.38], w: 0.15, d: 0.015 }], { color: t, seg: 10 }); s.ball(0.05, { at: [0, 0.62, -0.04], color: '#ff9d2e' })
  },
  crab(s, c) {
    s.ball([0.4, 0.22, 0.3], { at: [0, 0.2, 0], color: c }); for (let i = 0; i < 5; i++) s.ball(0.05, { at: [(i - 2) * 0.13, 0.36 - Math.abs(i - 2) * 0.03, -0.1], color: shade(c, 0.35) })
    s.mirror((k) => { s.cylinder(0.035, 0.03, 0.26, { at: [k * 0.16, 0.45, 0.1], color: c }); s.ball(0.09, { at: [k * 0.16, 0.6, 0.1], color: '#fffaf0' }); s.ball(0.045, { at: [k * 0.16, 0.61, 0.18], color: '#1f1a20', rough: 0.2 }) })
  },
  squid(s, c, t) {
    s.loft([{ at: [0, 0.08, 0.02], w: 0.24, d: 0.22 }, { at: [0, 0.32, 0], w: 0.31, d: 0.29 }, { at: [0, 0.62, -0.1], w: 0.24, d: 0.22 }, { at: [0, 0.88, -0.24], w: 0.06, d: 0.06 }], { color: c, seg: 16 }); s.mirror((k) => { s.loft([{ at: [k * 0.12, 0.66, -0.12], w: 0.05, d: 0.12 }, { at: [k * 0.38, 0.72, -0.22], w: 0.03, d: 0.05 }], { color: shade(c, 0.2), seg: 10 }); s.ball([0.08, 0.1, 0.06], { at: [k * 0.13, 0.3, 0.25], color: '#fffaf0' }); s.ball([0.04, 0.06, 0.04], { at: [k * 0.13, 0.29, 0.3], color: '#1f1a20', rough: 0.2 }) }); goggles(s, t, 0.5)
  },
  fennec(s, c, t) {
    s.ball([0.27, 0.24, 0.26], { at: [0, 0.25, 0], color: c }); s.loft([{ at: [0, 0.2, 0.16], w: 0.12, d: 0.1 }, { at: [0, 0.18, 0.38], w: 0.045, d: 0.04 }], { color: '#fff2dc', seg: 10 }); s.ball(0.04, { at: [0, 0.2, 0.42], color: '#2a2024' })
    s.mirror((k) => { s.loft([{ at: [k * 0.15, 0.38, -0.03], w: 0.12, d: 0.045 }, { at: [k * 0.3, 0.68, -0.08], w: 0.13, d: 0.04 }, { at: [k * 0.38, 0.95, -0.1], w: 0.02, d: 0.02 }], { color: c, seg: 10 }); s.loft([{ at: [k * 0.17, 0.42, 0.01], w: 0.07, d: 0.03 }, { at: [k * 0.3, 0.68, -0.03], w: 0.08, d: 0.03 }, { at: [k * 0.36, 0.86, -0.06], w: 0.015, d: 0.02 }], { color: '#ffd9c2', seg: 8 }); s.ball([0.04, 0.05, 0.03], { at: [k * 0.12, 0.29, 0.22], color: '#1f1a20', rough: 0.2 }) }); goggles(s, t, 0.38)
  },
  goat(s, c, t) {
    s.ball([0.24, 0.25, 0.27], { at: [0, 0.26, 0], color: c }); s.loft([{ at: [0, 0.22, 0.12], w: 0.15, d: 0.13 }, { at: [0, 0.14, 0.4], w: 0.1, d: 0.09 }], { color: shade(c, 0.2), seg: 12 }); s.loft([{ at: [0, 0.02, 0.36], w: 0.05, d: 0.04 }, { at: [0, -0.16, 0.4], w: 0.015, d: 0.02 }], { color: c, seg: 8 })
    s.mirror((k) => { s.tube([[k * 0.12, 0.46, -0.02], [k * 0.26, 0.66, -0.14], [k * 0.42, 0.56, -0.24], [k * 0.4, 0.36, -0.14], [k * 0.33, 0.33, 0]], (q) => 0.075 - q * 0.05, { color: '#8b7358', seg: 8 }); s.ball([0.035, 0.05, 0.03], { at: [k * 0.15, 0.3, 0.2], color: '#1f1a20', rough: 0.2 }) }); s.ball([0.255, 0.1, 0.28], { at: [0, 0.4, -0.04], color: t })
  },
  buoy(s, c, t, glow) {
    s.lathe([[0.18, 0], [0.32, 0.08], [0.33, 0.2], [0.24, 0.42], [0.17, 0.52], [0, 0.53]], { color: c, seg: 18 }); s.lathe([[0.297, 0.24], [0.276, 0.34]], { color: '#fffaf0', seg: 18 }); s.cylinder(0.13, 0.13, 0.17, { at: [0, 0.6, 0], color: glow, glow: 2.4, seg: 12 }); s.lathe([[0.17, 0.68], [0.16, 0.71], [0, 0.78]], { color: t, seg: 12 })
    s.box([0.36, 0.13, 0.1], { at: [0, 0.18, 0.28], color: '#20222c', round: 0.05 }); s.mirror((k) => s.ball(0.04, { at: [k * 0.08, 0.18, 0.33], color: glow, glow: 2.4 }))
  },
  turtle(s, c, t) {
    s.ball([0.23, 0.21, 0.27], { at: [0, 0.25, 0.06], color: c }); s.ball([0.18, 0.1, 0.14], { at: [0, 0.17, 0.24], color: shade(c, 0.25) }); s.mirror((k) => { s.ball(0.075, { at: [k * 0.13, 0.4, 0.17], color: c }); s.ball([0.045, 0.05, 0.03], { at: [k * 0.13, 0.41, 0.235], color: '#1f1a20', rough: 0.2 }) }); s.lathe([[0.29, 0.38], [0.27, 0.42], [0.24, 0.52], [0.12, 0.6], [0, 0.61]], { at: [0, -0.03, -0.02], color: t, seg: 14 })
  },
}
const goggles = (s, t, y) => { s.torus(0.285, 0.035, { at: [0, y - 0.03, -0.01], rot: [0.12, 0, 0], color: '#3a3038', seg: 18 }); s.mirror((k) => { s.cylinder(0.085, 0.085, 0.08, { at: [k * 0.1, y + 0.01, 0.24], rot: [1.25, 0, 0], color: t, seg: 12 }); s.cylinder(0.062, 0.062, 0.09, { at: [k * 0.1, y + 0.015, 0.25], rot: [1.25, 0, 0], color: '#8fd6e8', rough: 0.15, seg: 12 }) }) }

/** Forward is +Z, the origin is the ground under the kart. */
function hull(s, p, fin) {
  s.paint({ rough: 0.34, shade: 0.12 })
  // Pebble hull, a trim stripe over the nose, dark cushion below.
  const R = [[-1.12, 0.5, 0.34, 0.2], [-0.85, 0.5, 0.5, 0.27], [-0.3, 0.46, 0.56, 0.26], [0.35, 0.44, 0.5, 0.24], [0.9, 0.43, 0.38, 0.19], [1.25, 0.4, 0.22, 0.12], [1.42, 0.38, 0.08, 0.06]]
  s.loft(R.map(([z, y, w, d]) => ({ at: [0, y, z], w, d, n: 2.3 })), { color: p.main, seg: 22 })
  s.loft(R.filter((r) => r[0] > 0.3).map(([z, y, w, d]) => ({ at: [0, y + 0.012, z], w: w * 0.36, d: d + 0.012, n: 2.3 })), { color: p.trim, seg: 14 })
  s.loft([{ at: [0, 0.27, -1], w: 0.36, d: 0.1, n: 3 }, { at: [0, 0.26, 0], w: 0.5, d: 0.1, n: 3 }, { at: [0, 0.28, 1.05], w: 0.26, d: 0.08, n: 3 }], { color: p.dark, seg: 16 })
  s.loft([{ at: [0, 0.19, -0.8], w: 0.22, d: 0.03, n: 3 }, { at: [0, 0.18, 0.75], w: 0.2, d: 0.03, n: 3 }], { color: p.glow, glow: 2, seg: 10 })
  s.mirror((k) => {
    // Rear floats carry the glow you see from behind.
    s.loft([{ at: [k * 0.74, 0.34, -1.12], w: 0.13, d: 0.13, n: 2.4 }, { at: [k * 0.8, 0.34, -0.7], w: 0.19, d: 0.18, n: 2.4 }, { at: [k * 0.77, 0.33, -0.1], w: 0.14, d: 0.13, n: 2.4 }, { at: [k * 0.7, 0.33, 0.22], w: 0.05, d: 0.05 }], { color: p.trim, seg: 14 })
    s.loft([{ at: [k * 0.8, 0.44, -1.0], w: 0.07, d: 0.055 }, { at: [k * 0.83, 0.46, -0.6], w: 0.09, d: 0.07 }, { at: [k * 0.79, 0.41, -0.05], w: 0.05, d: 0.05 }], { color: p.main, seg: 10 })
    s.cylinder(0.075, 0.075, 0.03, { at: [k * 0.74, 0.34, -1.16], rot: [Math.PI / 2, 0, 0], color: p.glow, glow: 2.6, seg: 12 })
    s.loft([{ at: [k * 0.4, 0.42, -0.62], w: 0.14, d: 0.05 }, { at: [k * 0.72, 0.36, -0.62], w: 0.12, d: 0.045 }], { color: p.dark, seg: 10 })
    s.capsule(0.045, 0.14, { at: [k * 0.19, 0.42, 1.27], rot: [0, 0, Math.PI / 2 - k * 0.3], color: '#fff4d2', glow: 2.6, seg: 8 })
    s.capsule(0.035, 0.2, { at: [k * 0.27, 0.64, -1.08], rot: [0, 0, Math.PI / 2 - k * 0.25], color: '#ff4a3a', glow: 2.2, seg: 8 })
  })
  // Big round thruster.
  s.lathe([[0.14, 0], [0.24, 0.04], [0.27, 0.2], [0.25, 0.32], [0.2, 0.34], [0.19, 0.26], [0.17, 0.1]], { at: [0, 0.5, -1.06], rot: [-Math.PI / 2, 0, 0], color: p.dark, metal: 0.35, seg: 20 })
  s.cylinder(0.19, 0.19, 0.03, { at: [0, 0.5, -1.27], rot: [Math.PI / 2, 0, 0], color: p.glow, glow: 3, seg: 18 })
  s.torus(0.265, 0.03, { at: [0, 0.5, -1.3], rot: [Math.PI / 2, 0, 0], color: p.trim, seg: 18 })
  // Cockpit, seat back and wheel.
  s.ball([0.36, 0.16, 0.44], { at: [0, 0.66, -0.12], color: p.dark, seg: 18 })
  s.loft([{ at: [0, 0.62, -0.5], w: 0.31, d: 0.08, n: 3 }, { at: [0, 0.95, -0.6], w: 0.27, d: 0.07, n: 3 }], { color: p.trim, seg: 14 })
  s.group({ at: [0, 0.86, 0.3], rot: [1.05, 0, 0] }, () => { s.torus(0.15, 0.026, { color: p.dark, seg: 14 }); s.cylinder(0.024, 0.024, 0.24, { at: [0, -0.12, 0], color: p.dark, seg: 6 }) })
  if (fin === 'sail') s.loft([{ at: [0, 0.68, -0.9], w: 0.045, d: 0.26 }, { at: [0, 1.02, -1.08], w: 0.04, d: 0.2 }, { at: [0, 1.32, -1.28], w: 0.02, d: 0.07 }], { color: p.main, seg: 12 })
  else if (fin === 'twin') s.mirror((k) => s.loft([{ at: [k * 0.36, 0.62, -0.92], w: 0.035, d: 0.2 }, { at: [k * 0.5, 0.98, -1.12], w: 0.03, d: 0.13 }, { at: [k * 0.53, 1.12, -1.2], w: 0.015, d: 0.05 }], { color: p.main, seg: 10 }))
  else { s.torus(0.42, 0.05, { at: [0, 0.86, -1.02], rot: [Math.PI / 2 - 0.2, 0, 0], arc: 0.5, color: p.main, seg: 14 }) }
  if (fin === 'twin') s.loft([{ at: [-0.52, 1.06, -1.18], w: 0.1, d: 0.025, n: 3 }, { at: [0, 1.1, -1.2], w: 0.12, d: 0.025, n: 3 }, { at: [0.52, 1.06, -1.18], w: 0.1, d: 0.025, n: 3 }], { color: p.trim, seg: 10 })
}
/** Shoulders and arms. They never move, so they are part of the hull. */
function torso(s, r, p) {
  s.paint({ rough: 0.8 })
  s.loft([{ at: [0, 0.62, -0.26], w: 0.2, d: 0.16 }, { at: [0, 0.86, -0.27], w: 0.24, d: 0.17 }, { at: [0, 1.04, -0.25], w: 0.17, d: 0.13 }, { at: [0, 1.1, -0.24], w: 0.09, d: 0.08 }], { color: p.coat, seg: 14 })
  s.torus(0.13, 0.055, { at: [0, 1.09, -0.23], rot: [0.12, 0, 0], color: p.trim, seg: 14 })
  s.mirror((k) => {
    s.tube([[k * 0.2, 0.96, -0.24], [k * 0.33, 0.82, -0.04], [k * 0.15, 0.9, 0.24]], (t) => 0.075 - t * 0.02, { color: p.coat, seg: 8, steps: 6 })
    if (r.head === 'crab') s.loft([{ at: [k * 0.16, 0.9, 0.2], w: 0.09, d: 0.08 }, { at: [k * 0.22, 1.0, 0.36], w: 0.14, d: 0.09 }, { at: [k * 0.14, 1.08, 0.5], w: 0.03, d: 0.03 }], { color: p.skin, seg: 10 }); else s.ball(0.075, { at: [k * 0.15, 0.91, 0.25], color: p.skin, seg: 10 })
  })
  if (r.head === 'turtle') s.ball([0.36, 0.38, 0.2], { at: [0, 0.92, -0.44], color: p.trim, seg: 14 })
  if (r.head === 'otter') s.loft([{ at: [0.1, 1.08, -0.36], w: 0.075, d: 0.03, n: 3 }, { at: [0.2, 1.12, -0.66], w: 0.085, d: 0.025, n: 3 }, { at: [0.16, 1.04, -0.98], w: 0.07, d: 0.02, n: 3 }], { color: p.glow, seg: 8 })
  if (r.head === 'squid') s.mirror((k) => s.tube([[k * 0.1, 1.05, -0.3], [k * 0.38, 0.98, -0.42], [k * 0.46, 0.82, -0.2], [k * 0.56, 0.9, -0.1]], (t) => 0.06 - t * 0.04, { color: p.skin, seg: 7 }))
}

const pod = (p) => sculpt({ rough: 0.34, shade: 0.12 }).lathe([[0.12, -0.13], [0.23, -0.12], [0.27, 0], [0.23, 0.11], [0.1, 0.13], [0, 0.13]], { color: p.trim, seg: 18 }).torus(0.255, 0.03, { at: [0, -0.02, 0], color: p.main, seg: 18 }).cylinder(0.17, 0.17, 0.03, { at: [0, -0.13, 0], color: p.glow, glow: 2.4, seg: 14 })
const PODS = [[0.62, 0.3, 0.82], [-0.62, 0.3, 0.82]]

const cache = new Map()
/** Builds a racer. look: { main, trim, coat } replaces colours, gold swaps the trim for metal. */
export function buildKart(racer, theme, look = {}, gold = false, detail = false) {
  const pick = (c) => toColor(theme[c] ?? c), p = { main: pick(look.main ?? racer.main), trim: gold ? toColor('#ffc94a') : pick(look.trim ?? racer.trim), coat: pick(look.coat ?? racer.coat), skin: toColor(racer.skin), glow: toColor(theme.accent), dark: toColor('#2d2b38') }
  const key = `${racer.id}|${Object.values(p).map((c) => c.getHexString()).join()}|${gold}|${detail}`
  let parts = cache.get(key)
  if (!parts) {
    const s = new Sculpt(detail ? 1 : 0.72); hull(s, p, racer.fin); torso(s, racer, p)
    if (!detail) for (const at of PODS) s.append(pod(p), new THREE.Matrix4().makeTranslation(...at))
    if (gold) s.torus(0.6, 0.02, { at: [0, 0.38, 1.0], rot: [0.1, Math.PI, 0], arc: 0.5, color: '#ffc94a', metal: 0.8, rough: 0.25 })
    const h = new Sculpt(detail ? 1 : 0.72).paint({ rough: 0.75 }); HEADS[racer.head](h, p.skin, p.trim, p.glow)
    cache.set(key, (parts = { body: s.mesh(), head: h.mesh(), pod: detail ? pod(p).mesh() : null }))
    for (const m of [parts.body, parts.head, parts.pod]) m?.traverse((o) => { o.userData.sharedGeometry = true })
  }
  const object = new THREE.Group(), lean = new THREE.Group(), head = parts.head.clone(), pods = []
  head.position.set(0, 1.08, -0.22); head.scale.setScalar(1.12); if (!detail) head.traverse((o) => { o.castShadow = false })
  lean.add(parts.body.clone(), head); object.add(lean)
  if (parts.pod) for (const at of PODS) { const g = parts.pod.clone(); g.position.set(...at); lean.add(g); pods.push(g) }
  const flame = flameMesh(p.glow); flame.position.set(0, 0.5, -1.3); lean.add(flame)
  const exhausts = [0.74, -0.74].map((x) => { const e = new THREE.Object3D(); e.position.set(x, 0.3, -1.15); lean.add(e); return e })
  let t = racer.id.length * 1.7, roll = 0, pitch = 0, look2 = 0, heat = 0
  return {
    object, lean, head, exhausts, colors: p, body: lean, wheels: [], seat: head,
    /** o: speed 0 to 1, turn -1 to 1 (right is positive), drift -1, 0 or 1, boost 0 to 1, air, cheer. */
    update(dt, o) {
      t += dt
      const k = 1 - Math.exp(-9 * dt), bob = Math.sin(t * 3.1) * 0.022 + Math.sin(t * 34) * 0.005 * o.speed
      roll += ((o.turn ?? 0) * -0.1 * o.speed - (o.drift ?? 0) * 0.13 - roll) * k; pitch += ((o.pitch ?? 0) - pitch) * k; look2 += ((o.turn ?? 0) * -0.5 - look2) * k; heat += ((o.boost ?? 0) - heat) * (1 - Math.exp(-14 * dt))
      lean.position.y = 0.1 + bob; lean.rotation.z = -roll; lean.rotation.x = pitch
      head.rotation.set(-pitch * 0.6 + Math.sin(t * 5) * 0.02, look2, roll * 0.9); head.position.y = 1.08 + (o.cheer ? Math.abs(Math.sin(t * 9)) * 0.1 : 0)
      pods.forEach((g, i) => { g.rotation.set(0.16, (o.turn ?? 0) * -0.4, (i ? 1 : -1) * 0.12 - roll * 1.5) })
      flame.visible = heat > 0.04
      flame.scale.set(0.8 + heat * 0.5, 0.8 + heat * 0.5, heat * (1.5 + Math.sin(t * 61) * 0.22 + Math.sin(t * 37) * 0.15))
    },
  }
}

/** Gets colours for the boost: white at the core, then the glow colour. */
function flameMesh(color) {
  const g = new THREE.Group(), glow = toColor(color)
  for (const [r, l, c, a] of [[0.24, 1.45, glow.clone().multiplyScalar(1.5), 0.6], [0.13, 0.95, glow.clone().lerp(new THREE.Color('#ffffff'), 0.7).multiplyScalar(2.2), 0.9]]) {
    // Fat at the nozzle, fading to nothing: additive black is invisible.
    const cone = new THREE.LatheGeometry([[r * 0.75, 0], [r, 0.16], [r * 0.8, 0.45], [r * 0.4, 0.8], [0.01, 1]].map(([x, y]) => new THREE.Vector2(x, y * l)), 14), n = cone.attributes.position.count, tint = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) tint.fill(Math.max(0, 1 - cone.attributes.position.getY(i) / l) ** 1.5, i * 3, i * 3 + 3)
    cone.setAttribute('color', new THREE.BufferAttribute(tint, 3)); cone.rotateX(-Math.PI / 2)
    const m = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ color: c, vertexColors: true, transparent: true, opacity: a, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }))
    m.userData.ownMaterial = true; g.add(m)
  }
  g.visible = false
  return g
}

/** See-through copy of a kart for the best-lap ghost. */
export function buildGhost(racer, theme) {
  const model = buildKart(racer, theme), m = new THREE.MeshBasicMaterial({ color: toColor(theme.accent).multiplyScalar(0.9), transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false })
  model.object.traverse((o) => { if (o.isMesh) { o.material = m; o.castShadow = o.receiveShadow = false; o.renderOrder = 3 } })
  model.object.visible = false
  return model
}
