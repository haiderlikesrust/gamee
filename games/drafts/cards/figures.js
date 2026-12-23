import { creature } from '@coinop/engine'
import { defineBeasts } from './beasts.js'
import { defineCrawlers } from './crawlers.js'
import { defineFlyers } from './flyers.js'
import { still, STILLS } from './stills.js'

// Which shape a card shows and how it is coloured. Shapes are drawn in beasts.js (four legs),
// flyers.js (wings and fins), crawlers.js (close to the ground) and stills.js (spells).
// Kinds of the engine work too, for example { kind: 'spider', size: 0.5 }.

defineBeasts(); defineFlyers(); defineCrawlers()

/** size makes it fit its card, high is how far it hovers, show turns it for the picture on the card. */
const SHAPES = {
  fox: { size: 0.98 }, hound: { size: 0.98 }, wolf: { size: 0.98 }, cat: { size: 1.2 }, rat: { size: 1.35 }, hare: { size: 1.35 }, boar: { size: 1.08 }, bull: { size: 0.92 }, bison: { size: 0.92 },
  ram: { size: 1 }, stag: { size: 0.75 }, horse: { size: 0.77 }, bear: { size: 0.9 },
  raven: { size: 1.02, high: 0.62 }, lark: { size: 1.15, high: 0.55 }, owl: { size: 1.02, high: 0.62 }, heron: { size: 0.94, high: 0.6 }, bat: { size: 1.2, high: 0.6 }, moth: { size: 1.35, high: 0.5 }, whale: { size: 0.98, high: 0.68 },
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
