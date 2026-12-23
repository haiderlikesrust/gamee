import { creature, sculpt, TAU } from '@coinop/engine'
import { defineBeasts } from './beasts.js'
import { defineCrawlers } from './crawlers.js'
import { defineFlyers } from './flyers.js'

// Which shape a card shows and how it is coloured. Shapes are drawn in beasts.js (four legs),
// flyers.js (wings and fins), crawlers.js (close to the ground) and stills.js (spells).
// Kinds of the engine work too, for example { kind: 'spider', size: 0.5 }.

defineBeasts(); defineFlyers(); defineCrawlers()

/** size makes it fit its card, high is how far it hovers, show turns it for the picture on the card. */
const SHAPES = {
  fox: { size: 0.98 }, hound: { size: 0.98 }, wolf: { size: 0.98 }, cat: { size: 1.2 }, rat: { size: 1.35 }, hare: { size: 1.35 }, boar: { size: 1.08 }, bull: { size: 0.92 }, bison: { size: 0.92 },
  ram: { size: 1 }, stag: { size: 0.75 }, horse: { size: 0.77 }, bear: { size: 0.9 },
  raven: { size: 1.02, high: 0.62 }, lark: { size: 1.15, high: 0.55 }, owl: { size: 1.02, high: 0.62, show: [0.25, 0.35, 0.05] }, heron: { size: 0.94, high: 0.6 }, bat: { size: 1.2, high: 0.6 }, moth: { size: 1.35, high: 0.5 }, whale: { size: 0.98, high: 0.68 },
  adder: { size: 1.2 }, eel: { size: 1.08 }, beetle: { size: 1.1 }, snail: { size: 1.12 }, hedgehog: { size: 1.22 }, tortoise: { size: 1.02 }, oak: { size: 0.98 },
  spider: { kind: 'spider', size: 0.62 }, drake: { kind: 'dragon', size: 0.47, high: 0.2, show: [0.12, 0.95, 0] },
}

/** Metals and woods the figures seem to be made of, by temper. */
const COATS = {
  ember: { main: '#6a3b26', trim: '#a8693a', dark: '#1f1613', glow: '#ff7a2a' },
  root: { main: '#6d5a3a', trim: '#a8955e', dark: '#2a2316', glow: '#f0cf5a' },
  dusk: { main: '#46505f', trim: '#8b97a5', dark: '#161a22', glow: '#9fd0ff' },
}
/** Animals that need their own colours to be recognised. */
const OWN = {
  fox: { main: '#9a4c22', trim: '#cbb28c' }, raven: { main: '#262326', trim: '#3c3436' }, hound: { main: '#33292a', trim: '#5a4238' }, boar: { main: '#4a332a', trim: '#7a5744' }, bull: { main: '#5a2f22', trim: '#8a5a40' }, bat: {},
  hare: { main: '#7d6a4a', trim: '#b8a57c' }, hedgehog: { main: '#8a744c', trim: '#c4b083' }, lark: { main: '#7a6238', trim: '#c2aa72' }, snail: { main: '#8a6a3c', trim: '#9a8c62' }, tortoise: { main: '#5c5a30', trim: '#99895a' }, oak: { main: '#5a4430', trim: '#6b7a34' }, stag: { main: '#70502f', trim: '#a88c5c' }, ram: { main: '#a3977a', trim: '#5a4c3a' }, bison: { main: '#4f3b28', trim: '#6e5436' },
  owl: { main: '#4d5361', trim: '#a5a9ab' }, heron: { main: '#6a7888', trim: '#b3bcc2' }, horse: { main: '#8d95a0', trim: '#c9cfd4' }, whale: { main: '#35465c', trim: '#8fa0ae' }, wolf: { main: '#4c525c', trim: '#868d96' }, cat: { main: '#23252c', trim: '#6d727c' }, rat: { main: '#4c4a50', trim: '#7d7a80' }, adder: { main: '#3c4a4c', trim: '#8a9a8c' }, eel: { main: '#2c3a48', trim: '#7d93a4' },
}

export const isSpell = (c) => !!STILLS[c.figure]

/** Tool marks and wear: the figures look cut from wood and bronze, not poured from plastic. */
function carve(m) {
  const base = m.onBeforeCompile
  m.onBeforeCompile = (s, r) => {
    base(s, r)
    s.vertexShader = s.vertexShader.replace('void main() {', 'varying vec3 vRest;\nvoid main() {\n vRest = position;')
    s.fragmentShader = s.fragmentShader.replace('void main() {', `varying vec3 vRest;
float ch(vec3 p){ p = fract(p * .3183 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float cn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(mix(mix(ch(i), ch(i + vec3(1,0,0)), f.x), mix(ch(i + vec3(0,1,0)), ch(i + vec3(1,1,0)), f.x), f.y), mix(mix(ch(i + vec3(0,0,1)), ch(i + vec3(1,0,1)), f.x), mix(ch(i + vec3(0,1,1)), ch(i + vec3(1,1,1)), f.x), f.y), f.z); }
void main() {`).replace('float roughnessFactor = vMat.x;', `vec3 q = vRest + (cn(vRest * 7.) - .5) * .06;
        float cut = cn(q * vec3(62., 62., 13.)), worn = cn(vRest * 9.);
        diffuseColor.rgb *= (.66 + .56 * cut) * (.82 + .34 * worn);
        float roughnessFactor = clamp(vMat.x + (.5 - cut) * .5 + (worn - .5) * .2, .12, 1.);`)
  }
  m.customProgramCacheKey = () => 'carved'
}

/** Bigger numbers make a bigger figure. */
const bulk = (c) => 0.84 + Math.min(1, (c.attack + c.health) / 90) * 0.3

/** The figure of a creature card. `gold` gives it gilded trim. `scale` is the width of a card. */
export function figure(c, { gold = false, scale = 1 } = {}) {
  const s = SHAPES[c.figure]
  if (!s) throw new Error(`"${c.name}" wants the figure "${c.figure}", which figures.js does not know`)
  const colors = { ...COATS[c.temper], ...OWN[c.figure], ...c.look?.colors }
  if (gold) colors.trim = '#d8a648'
  const size = s.size * (c.look?.size ?? 1) * bulk(c), f = creature({ kind: s.kind ?? `card-${c.figure}`, size: size * scale, colors })
  f.high = (s.high ?? 0) * scale; f.show = s.show
  carve(f.material)
  return f
}

/** What the picture on the card shows: { object, dispose() }. */
export function model(c) {
  if (isSpell(c)) { const object = still(c.figure); return { object, high: 0, dispose() { object.removeFromParent() } } }
  const f = figure(c)
  f.update(0.4)
  return f
}

// The objects drawn on spell cards. They stand at y = 0, up to about 0.75 high, and are only seen as
// ink pictures (engraver.js) and for a moment on the table when the spell is cast.

const IRON = '#3a3634', WOOD = '#6b4a30', WAX = '#d9cda8', BRASS = '#b08a48', CLOTH = '#8a7a5c'
const flame = (s, at, size, k = 1) => s.group({ at, scale: size }, () => {
  s.paint({ glow: 3 * k, color: '#ffb45a' })
  s.loft([{ at: [0, -0.02, 0], w: 0.05 }, { at: [0.01, 0.1, 0], w: 0.1 }, { at: [-0.015, 0.24, 0], w: 0.07 }, { at: [0.02, 0.4, 0], w: 0.028 }, { at: [0, 0.5, 0], w: 0.002 }], { seg: 12 })
})
const candle = (s, x, z, h, r = 0.09) => {
  s.lathe([[0, 0], [r, 0], [r * 1.02, h * 0.6], [r, h - 0.02], [r * 0.7, h], [0, h - 0.03]], { at: [x, 0.04, z], color: WAX, rough: 0.5, seg: 18 })
  for (let i = 0; i < 5; i++) { const a = i * 1.7; s.capsule(0.016, h * (0.3 + (i % 3) * 0.15), { at: [x + Math.sin(a) * r, h * (0.86 - (i % 3) * 0.08), z + Math.cos(a) * r], color: WAX, rough: 0.5, seg: 7 }) }
}

export const STILLS = {
  torch(s) {
    s.group({ at: [0.02, 0.1, 0], rot: [0, 0, -0.42] }, () => {
      s.loft([{ at: [0, -0.1, 0], w: 0.035 }, { at: [0, 0.3, 0], w: 0.05 }, { at: [0, 0.52, 0], w: 0.06 }], { color: WOOD, seg: 10 })
      for (let i = 0; i < 4; i++) s.torus(0.075, 0.018, { at: [0, 0.46 + i * 0.045, 0], rot: [0.12, 0, 0.1 * (i % 2 ? 1 : -1)], color: CLOTH, seg: 16 })
    })
    flame(s, [0.3, 0.66, 0], 0.95); flame(s, [0.38, 0.62, 0.06], 0.6); flame(s, [0.2, 0.6, 0.05], 0.55)
  },
  bellows(s) {
    s.group({ at: [0, 0.36, 0], rot: [0.3, 0.5, 0.3] }, () => {
      for (const k of [1, -1]) s.loft([{ at: [-0.52, k * 0.17, 0], w: 0.05, d: 0.03 }, { at: [-0.4, k * 0.16, 0], w: 0.06, d: 0.03 }, { at: [-0.1, k * 0.15, 0], w: 0.27, d: 0.028 }, { at: [0.2, k * 0.09, 0], w: 0.2, d: 0.028 }, { at: [0.4, k * 0.03, 0], w: 0.07, d: 0.026 }], { color: WOOD, seg: 14 })
      for (let i = 0; i < 4; i++) s.loft([{ at: [-0.28 + i * 0.02, 0, 0], w: 0.2 - i * 0.02, d: 0.14 - i * 0.03 }, { at: [0.0, 0, 0], w: 0.24, d: 0.12 - i * 0.02 }, { at: [0.36, 0, 0], w: 0.06, d: 0.03 }], { color: i % 2 ? '#4a3022' : '#5c3c2a', seg: 14 })
      s.loft([{ at: [0.36, 0, 0], w: 0.05 }, { at: [0.62, 0, 0], w: 0.022 }], { color: BRASS, metal: 0.7, rough: 0.35, seg: 12 })
    })
    for (let i = 0; i < 16; i++) { const a = i * 2.4, r = 0.05 + i * 0.012; s.ball([0.07, 0.05, 0.06], { at: [0.62 + Math.cos(a) * r, 0.05 + (i % 3) * 0.03, 0.12 + Math.sin(a) * r], color: i % 3 ? '#2a2422' : '#ff8a3a', glow: i % 3 ? 0 : 2, seg: 8 }) }
    flame(s, [0.64, 0.12, 0.12], 0.6)
  },
  pyre(s) {
    for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU; s.loft([{ at: [Math.sin(a) * 0.42, 0.03, Math.cos(a) * 0.42], w: 0.05 }, { at: [Math.sin(a) * 0.05, 0.42, Math.cos(a) * 0.05], w: 0.035 }], { color: i % 2 ? WOOD : '#3a2a20', seg: 8 }) }
    for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 0.1 + (i % 3) * 0.1; flame(s, [Math.sin(a) * r, 0.2 + (i % 2) * 0.12, Math.cos(a) * r], 1.3 - r * 2.2) }
  },
  teapot(s) {
    s.paint({ rough: 0.35, metal: 0.1 })
    s.lathe([[0, 0], [0.17, 0], [0.19, 0.03], [0.29, 0.14], [0.31, 0.24], [0.25, 0.37], [0.15, 0.43], [0.15, 0.45], [0, 0.47]], { at: [-0.12, 0.02, 0], color: '#6d5a40', seg: 26 })
    s.ball([0.04, 0.045, 0.04], { at: [-0.12, 0.53, 0], color: BRASS, seg: 12 })
    s.loft([{ at: [0.12, 0.2, 0], w: 0.07 }, { at: [0.26, 0.28, 0], w: 0.045 }, { at: [0.34, 0.42, 0], w: 0.03 }, { at: [0.4, 0.45, 0], w: 0.032 }], { color: '#6d5a40', seg: 12 })
    s.torus(0.14, 0.02, { at: [-0.44, 0.27, 0], rot: [Math.PI / 2, 0, 0], color: '#4a3a28', seg: 20 })
    s.lathe([[0, 0.01], [0.09, 0], [0.13, 0.12], [0.15, 0.17], [0.135, 0.17], [0.1, 0.06], [0, 0.05]], { at: [0.42, 0.03, 0.24], color: '#a89a7c', seg: 22 })
    s.lathe([[0, 0], [0.2, 0.012], [0.21, 0.03], [0, 0.02]], { at: [0.42, 0, 0.24], color: '#a89a7c', seg: 22 })
    for (let i = 0; i < 3; i++) s.loft([{ at: [0.39 + i * 0.03, 0.22, 0.24], w: 0.01 }, { at: [0.42 + i * 0.04, 0.36, 0.24], w: 0.02 }, { at: [0.36 + i * 0.05, 0.5, 0.24], w: 0.014 }, { at: [0.41 + i * 0.05, 0.64, 0.24], w: 0.002 }], { color: '#e8e0cc', glow: 0.5, seg: 7 })
    for (let i = 0; i < 5; i++) { const a = i * 0.8 - 0.4; s.ball([0.075, 0.008, 0.04], { at: [-0.46 + Math.sin(a) * 0.18, 0.02, 0.34 + Math.cos(a) * 0.1], rot: [0, a, 0.1], color: '#6d7a34', seg: 9 }) }
  },
  stump(s) {
    s.lathe([[0.3, 0], [0.24, 0.12], [0.21, 0.3], [0.22, 0.4], [0, 0.4]], { at: [0, 0.18, 0], color: WOOD, seg: 18 })
    for (let i = 0; i < 4; i++) s.torus(0.045 + i * 0.045, 0.007, { at: [0, 0.585, 0], color: '#3a2618', seg: 20 })
    for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU + 0.2, w = Math.sin(i * 5) * 0.35, l = 0.5 + (i % 3) * 0.1; s.loft([{ at: [Math.sin(a) * 0.18, 0.3, Math.cos(a) * 0.18], w: 0.08 }, { at: [Math.sin(a + w * 0.4) * 0.34, 0.12, Math.cos(a + w * 0.4) * 0.34], w: 0.06 }, { at: [Math.sin(a + w) * l, 0.03, Math.cos(a + w) * l], w: 0.03 }, { at: [Math.sin(a + w * 1.7) * (l + 0.16), 0, Math.cos(a + w * 1.7) * (l + 0.16)], w: 0.005 }], { color: i % 2 ? WOOD : '#4a3222', seg: 9 }) }
    s.loft([{ at: [0.07, 0.56, 0.05], w: 0.018 }, { at: [0.1, 0.76, 0.04], w: 0.012 }, { at: [0.06, 0.94, 0.03], w: 0.006 }], { color: '#6d7a34', seg: 8 })
    for (const [x, y, k] of [[0.18, 0.78, 1], [-0.02, 0.84, -1], [0.14, 0.94, 1], [0.0, 1.0, -1]]) s.ball([0.075, 0.012, 0.04], { at: [x, y, 0.04], rot: [0.3, 0, k * 0.5], color: '#7d8c3c', seg: 10 })
  },
  sheaf(s) {
    for (let i = 0; i < 46; i++) { const a = i * 2.39996, r = Math.sqrt(i / 46), x = Math.cos(a) * r, z = Math.sin(a) * r, top = 0.86 + Math.sin(i * 3) * 0.06; s.loft([{ at: [x * 0.24, 0, z * 0.24], w: 0.01 }, { at: [x * 0.09, 0.36, z * 0.09], w: 0.01 }, { at: [x * 0.36, top, z * 0.36], w: 0.007 }], { color: '#a88a48', seg: 5 }); s.loft([{ at: [x * 0.36, top, z * 0.36], w: 0.02 }, { at: [x * 0.42, top + 0.09, z * 0.42], w: 0.024 }, { at: [x * 0.47, top + 0.18, z * 0.47], w: 0.003 }], { color: '#c79f50', seg: 6 }) }
    for (let i = 0; i < 3; i++) s.torus(0.115, 0.014, { at: [0, 0.33 + i * 0.03, 0], color: '#6b4a30', seg: 18 })
    s.ball([0.15, 0.12, 0.15], { at: [0.4, 0.12, 0.26], color: '#8c4a2a', rough: 0.4, seg: 16 }); s.ball([0.12, 0.11, 0.12], { at: [-0.4, 0.11, 0.24], color: '#6d7a34', rough: 0.4, seg: 16 })
  },
  snuffer(s) {
    candle(s, -0.06, 0, 0.5)
    s.lathe([[0, 0], [0.24, 0], [0.27, 0.05], [0.25, 0.06], [0.2, 0.03], [0, 0.03]], { at: [-0.06, 0, 0], color: BRASS, metal: 0.7, rough: 0.35, seg: 26 })
    s.group({ at: [-0.05, 0.62, 0], rot: [0, 0, -0.14] }, () => { s.lathe([[0.13, 0], [0.12, 0.06], [0.06, 0.17], [0.02, 0.22], [0, 0.22]], { color: BRASS, metal: 0.7, rough: 0.3, seg: 20 }); s.loft([{ at: [0.03, 0.18, 0], w: 0.016 }, { at: [0.3, 0.3, 0], w: 0.013 }, { at: [0.62, 0.25, 0], w: 0.014 }], { color: BRASS, metal: 0.7, rough: 0.3, seg: 8 }); s.torus(0.05, 0.012, { at: [0.67, 0.24, 0], rot: [Math.PI / 2, 0, 0], color: BRASS, metal: 0.7, rough: 0.3, seg: 16 }) })
    for (let i = 0; i < 2; i++) s.loft([{ at: [-0.16 + i * 0.2, 0.7, 0.05], w: 0.012 }, { at: [-0.22 + i * 0.24, 0.84, 0.05], w: 0.022 }, { at: [-0.13 + i * 0.2, 0.98, 0.05], w: 0.004 }], { color: '#cfc6ba', glow: 0.4, seg: 7 })
  },
  boat(s) {
    s.loft([{ at: [-0.62, 0.32, 0], w: 0.01, d: 0.02 }, { at: [-0.4, 0.17, 0], w: 0.12, d: 0.12 }, { at: [0, 0.12, 0], w: 0.17, d: 0.14 }, { at: [0.4, 0.17, 0], w: 0.12, d: 0.12 }, { at: [0.62, 0.32, 0], w: 0.01, d: 0.02 }], { color: WOOD, seg: 18 })
    s.box([0.72, 0.02, 0.2], { at: [0, 0.25, 0], color: '#2a1e16' }); s.box([0.08, 0.03, 0.28], { at: [-0.12, 0.27, 0], color: WOOD }); s.box([0.08, 0.03, 0.26], { at: [0.22, 0.27, 0], color: WOOD })
    s.loft([{ at: [0.5, 0.28, 0], w: 0.014 }, { at: [0.54, 0.82, 0], w: 0.012 }, { at: [0.42, 0.88, 0], w: 0.009 }], { color: IRON, seg: 8 }); s.box([0.1, 0.13, 0.1], { at: [0.41, 0.77, 0], color: '#ffd08a', glow: 2.4 }); s.cylinder(0.075, 0.02, 0.06, { at: [0.41, 0.87, 0], color: IRON })
    // The edge of the hull, an oar laid across it and the rings it leaves on the water.
    for (const k of [-1, 1]) s.loft([[-0.63, 0.35, 0.005], [-0.4, 0.27, 0.115], [0, 0.245, 0.165], [0.4, 0.27, 0.115], [0.63, 0.35, 0.005]].map(([x, y, z]) => ({ at: [x, y, z * k], w: 0.018 })), { color: '#a8875a', seg: 8 })
    s.loft([{ at: [-0.36, 0.3, 0.3], w: 0.012 }, { at: [-0.05, 0.3, -0.08], w: 0.012 }], { color: '#a8875a', seg: 8 }); s.loft([{ at: [-0.36, 0.3, 0.3], w: 0.014 }, { at: [-0.46, 0.27, 0.42], w: 0.05, d: 0.012 }, { at: [-0.52, 0.25, 0.49], w: 0.03, d: 0.01 }], { color: '#a8875a', seg: 8 })
    for (const [k, w] of [[1.1, 0.012], [1.45, 0.008]]) s.torus(0.52 * k, w, { at: [0, 0.02, 0], rot: [Math.PI / 2, 0, 0], scale: [1.3, 0.62, 1], color: '#b9c3cc', seg: 40 })
  },
  candle(s) {
    candle(s, 0, 0, 0.42, 0.13); candle(s, 0.3, 0.12, 0.2, 0.1); candle(s, -0.28, 0.1, 0.14, 0.11)
    s.capsule(0.01, 0.1, { at: [0, 0.48, 0], color: '#1a1412', seg: 6 }); flame(s, [0, 0.52, 0], 0.8)
    s.lathe([[0, 0], [0.5, 0], [0.54, 0.04], [0.5, 0.045], [0, 0.04]], { at: [0, 0, 0.04], color: IRON, metal: 0.5, seg: 28 })
  },
}

const made = new Map()
export function still(name) {
  let g = made.get(name)
  if (!g) { const s = sculpt(); STILLS[name](s); made.set(name, (g = s.mesh())) }
  return g
}
