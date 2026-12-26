import * as THREE from 'three'
import { clamp, lerp, Rng, smooth, type Vec3 } from '../engine/math'
import { hint, plain } from '../engine/plain'
import { brick, frame, over, Shape, tube, type Field, type Slice, type Tube } from './body'
import { Footwork, type Move, type MoveOptions } from './footwork'
import { Later, type Slices } from './later'
import { garment, garmentLooks, join, photoMaterial, sew, thinBody, type Fit, type Garment, type Look, type Photo, type Piece } from './outfit'
import { FACES, headPieces } from './people'
import { RealBody, type Kit } from './soldier'

// People who play football: jersey, wide shorts, bare knees, socks and boots on the
// body of people.ts, with their faces. Cloth folds and skin come from its photograph,
// the colours, the number on the back and the badge on the chest from the kit.

export type Pattern = 'plain' | 'stripes' | 'hoops' | 'sash' | 'halves'
const PATTERNS: readonly Pattern[] = ['plain', 'stripes', 'hoops', 'sash', 'halves']
export interface FootballKit {
  shirt: THREE.ColorRepresentation; /** Second colour: pattern, cuffs, collar, hoops of the socks. */ trim?: THREE.ColorRepresentation
  shorts?: THREE.ColorRepresentation; socks?: THREE.ColorRepresentation; pattern?: Pattern
  /** Number and name of the digits. Left out: whatever can be read best on the shirt. */ digits?: THREE.ColorRepresentation
  /** A square picture for the chest, for example ctx.signs.picture('logo'). */ badge?: THREE.Texture | null
}
export interface FootballerOptions {
  kit: FootballKit
  /** On the back, 0 to 99. */ number?: number
  /** Long sleeves and gloves. */ keeper?: boolean
  boots?: THREE.ColorRepresentation
  /** 0 to 7, like person(). */ face?: number; height?: number
  /** Same seed, same person. */ seed?: number
}

const mm = (rows: readonly (readonly [number, number])[], at: number) => { let i = 0; while (i < rows.length - 2 && at > rows[i + 1]![0]) i++; const a = rows[i]!, b = rows[i + 1]!; return lerp(a[1], b[1], clamp((at - a[0]) / (b[0] - a[0]))) }
/** Half width of a bare leg with socks and pads, by height. */
const LEG = [[0.02, 50], [0.07, 44], [0.12, 38], [0.17, 40], [0.22, 46], [0.27, 53], [0.32, 58.5], [0.37, 59], [0.42, 56], [0.47, 53.5], [0.52, 56], [0.57, 61], [0.62, 67], [0.67, 73], [0.72, 79]] as const
const LEG_X = [[0.02, 158], [0.2, 150], [0.47, 138], [0.72, 116]] as const, LEG_Z = [[0.05, 0], [0.17, -4], [0.32, -12], [0.5, 5], [0.75, 19], [1, 22]] as const
const ARMS = [[273, 28, 264, 37, 256, 42, 246, 45, 236, 43, 223, 42, 213, 47, 202, 52, 191, 55, 180, 54], [272, 28, 260, 36, 248, 43, 237, 46, 226, 43, 211, 42, 203, 47, 194, 52, 184, 55, 174, 54]] as const
/** Trunk of a slim man: height, half width, middle, front, back. */
const TRUNK = [[0.8, 0.14, 0.023, 0.09, 0.11], [0.88, 0.163, 0.022, 0.096, 0.12], [0.95, 0.158, 0.021, 0.098, 0.118], [1.05, 0.152, 0.019, 0.1, 0.094], [1.12, 0.15, 0.014, 0.103, 0.096], [1.2, 0.157, 0.011, 0.111, 0.1], [1.3, 0.169, 0.002, 0.112, 0.107], [1.4, 0.163, -0.01, 0.093, 0.104], [1.46, 0.134, -0.018, 0.074, 0.088]] as const
/** The jersey hangs over the shorts. */
const SHIRT = [[0.885, 0.19], [0.92, 0.187], [0.98, 0.177], [1.04, 0.168], [1.1, 0.162], [1.13, 0.16]] as const
const SLEEVE = 1.235, COLLAR = 1.484, HEM = 0.885, SHORTS = 0.545

let wardrobe: { pieces: Piece[]; g: Garment } | null = null
function dress() {
  if (wardrobe) return wardrobe
  const photo: Photo = { url: 'civ3a', w: 664, h: 1024, front: [168, 962, 495.05], back: [494, 964, 496.7] }, legs: number[] = [], legZ: number[] = []
  for (let k = 0; k < 15; k++) { const y = 0.02 + k * 0.05, w = mm(LEG, y), x = mm(LEG_X, y), z = mm(LEG_Z, y), calf = Math.exp(-(((y - 0.33) / 0.1) ** 2)); legs.push(x, w, -x, w); legZ.push(z + w * (1.06 - calf * 0.1), z - w * (1.08 + calf * 0.16)) }
  const trunk = (y: number, k: number) => mm(TRUNK.map((r) => [r[0], r[k]!] as const), y), neck = [[1.46, 0.134, -0.018, 0.074, 0.088], [1.484, 0.1, -0.018, 0.068, 0.078]] as const
  const row = (r: readonly number[], more = 0): Slice => [0, r[0]!, r[2]!, r[1]! + more, r[3]! + more, r[4]! + more], cut = (y: number, w: number, more = 0): Slice => [0, y, trunk(y, 2), w + more, trunk(y, 3) + more, trunk(y, 4) + more]
  const fit: Fit = { photo, toes: 0.17, crotch: 0.82, shoulder: 0.178, legs, legZ, arms: ARMS, armZ: [-0.012, 0.045], torso: [...TRUNK.slice(0, -1).map((r) => row(r)), ...neck.map((r) => row(r))] }
  const g = garment(fit, { folds: 0.002, shoe: 'shoe', bunch: 0, wrist: 0.895 }), base = garmentLooks(fit, g, { rough: 0.9 })
  // Near the shoulder a photograph from the front shows what is behind it. Look a little further in.
  const inward = (t: Tube): Pick<Tube, 'wrap' | 'behind'> => ({ behind: t.behind, wrap: (x, y, z, out) => { t.wrap(x, y, z, out); const k = smooth((y - 1.33) / 0.12); out[0]! *= 1 - 0.07 * k; out[1]! -= 0.03 * k } })
  // Trousers hide the legs in the picture, so their skin is taken from the forearms, and the folds of the shorts from the shirt.
  const skin = (i: 0 | 1): Pick<Tube, 'wrap' | 'behind'> => ({ behind: g.legs[i].behind, wrap: (x, y, _z, out) => { const q = i ? -1 : 1, Y = 1 + clamp((y - 0.44) / 0.4) * 0.2, k = clamp((Y - 0.98) / 0.05, 0, 8.9), n = k | 0, a = ARMS[i], at = (c: number) => lerp(a[n * 2 + c]!, a[n * 2 + 2 + c]!, k - n) / 1000; out[0] = q * at(0) + clamp((x - (q * mm(LEG_X, y)) / 1000) / (mm(LEG, Math.min(y, 0.72)) / 1000), -1, 1) * at(1) * 0.8; out[1] = Y; out[2] = 0; out[3] = Y } })
  const folds: Pick<Tube, 'wrap' | 'behind'> = { behind: (p, a, b, c) => p[a * 3 + 2]! + p[b * 3 + 2]! + p[c * 3 + 2]! < 0.05, wrap: (x, y, _z, out) => { out[0] = clamp(x * 0.62, -0.14, 0.14); out[1] = 0.98 + (y - SHORTS) * 0.8; out[2] = 0; out[3] = out[1]! } }
  const looks = base.map((l, i): Look => i === 0 ? { ...l, hold: 'trunk', part: 1 } : i < 3 ? { ...l, hold: 'trunk', wrap: inward(g.arms[i - 1]!), part: 1 } : i < 5 ? { ...l, tint: 2, wrap: skin((i - 3) as 0 | 1), rough: 0.55, bump: 0.5, part: 4 } : { ...l, part: 5, rough: 0.5 })
  const shirt = new Shape(), hang = tube(SHIRT.map(([y, w]) => cut(y, w, 0.007 + 0.006 * smooth((1.0 - y) / 0.1))), { round: 0, fold: (t, a, b) => (0.004 * Math.sin(Math.atan2(b, a) * 7 + t * 9) + 0.0022 * Math.sin(Math.atan2(b, a) * 13 - t * 20)) * smooth(1 - t / 0.22) })
  shirt.join(hang, 0)
  const shorts = new Shape(), pipe = (i: number, less: number, top: number): Tube => { const q = i ? -1 : 1, all: Slice[] = [[q * 0.131, SHORTS, 0.012, 0.098, 0.103, 0.104], [q * 0.128, 0.62, 0.015, 0.1, 0.106, 0.108], [q * 0.12, 0.72, 0.018, 0.102, 0.108, 0.116], [q * 0.108, 0.82, 0.02, 0.096, 0.104, 0.12], [q * 0.09, 0.9, 0.02, 0.074, 0.088, 0.106]]; return tube(all.filter((r) => r[1] <= top).map((r): Slice => [r[0], less ? r[1] - (r[1] === SHORTS ? 0.03 : 0) : r[1], r[2], r[3] - less, r[4] - less, r[5]! - less]), { round: 0, fold: (t, a, b) => (0.0052 * Math.sin(Math.atan2(b, a) * 5 + i * 2) + 0.003 * Math.sin(Math.atan2(b, a) * 9)) * smooth(1 - (t - 0.08) / 0.24) }) }
  shorts.join(pipe(0, 0, 1), 0).join(pipe(1, 0, 1), 0, 0.012).join(tube([[0, 0.79, 0.022, 0.13, 0.095, 0.11], [0, 0.85, 0.022, 0.166, 0.099, 0.121], [0, 0.89, 0.021, 0.16, 0.094, 0.114], [0, 0.97, 0.02, 0.15, 0.09, 0.104]], { round: 0 }), 0, 0.03)
  for (const i of [0, 1]) shorts.cut(pipe(i, 0.0165, 0.63), 0.003)
  const under: Field = (_x, y) => ((y > 0.66 && y < 1.02) ? -1 : 1), pieces: Piece[] = [
    { shape: g.shape, looks, cell: 0.0145, near: [shorts], hide: under },
    ...g.sleeves.map((shape, i): Piece => ({ shape, cell: 0.0125, near: [g.shape], looks: [{ ...base[1 + i]!, wrap: inward(g.arms[i]!), hold: i ? 'sleeveR' : 'sleeveL', tint: 2, rough: 0.55, part: 2 }] })),
    { shape: shirt, cell: 0.0135, hide: (x, y, z) => (y > 1.03 ? g.torso.f(x, y, z) : 1), near: [g.shape], looks: [{ photo, layer: 0, hold: 'skirt', wrap: hang, rough: 0.9, part: 1 }] },
    { shape: shorts, cell: 0.0098, hide: (_x, y) => (y > 0.95 ? -1 : 1), near: [g.shape, shirt], looks: [{ photo, layer: 0, hold: 'body', wrap: folds, rough: 0.88, part: 3 }] },
  ]
  const cuff = new Shape()
  g.arms.forEach((arm, i) => { cuff.join(over(arm.f, brick([(i ? -1 : 1) * 0.2, SLEEVE + 0.085, 0], [0.25, 0.17, 0.4], 0.004), 0.0095, 0.004), i) })
  pieces.push({ shape: cuff, cell: 0.0125, hide: (_x, y) => (y > SLEEVE + 0.16 ? -1 : 1), looks: [0, 1].map((i): Look => ({ photo, layer: 0, hold: i ? 'sleeveR' : 'sleeveL', wrap: inward(g.arms[i]!), rough: 0.9, part: 6 })) })
  const rim = (y: number, more: number): Slice => { const w = mm([[1.42, 0.155], [1.46, 0.134], [1.484, 0.1], [1.52, 0.072]], y), k = mm([[1.42, 0.09], [1.46, 0.074], [1.484, 0.068], [1.52, 0.061]], y); return [0, y, -0.017, w + more, k + more, k * 1.15 + more] }, ringed = new Shape()
  ringed.join(tube([rim(COLLAR - 0.03, 0.005), rim(COLLAR - 0.012, 0.0075), rim(COLLAR + 0.009, 0.0065)], { round: 0 }), 0).cut(tube([rim(COLLAR - 0.05, -0.018), rim(COLLAR - 0.015, -0.007), rim(COLLAR + 0.04, -0.004)], { round: 0 }), 0.002)
  pieces.push({ shape: ringed, cell: 0.0065, dark: 0.9, looks: [{ photo, layer: 0, hold: 'torso', wrap: g.torso, rough: 0.9, part: 7 }] })
  return (wardrobe = { pieces, g })
}
let bones: Kit['frame'] | null = null
function frames() { if (!bones) { const f = frame({ ...dress().g.stand, neck: [0, 1.505, -0.012], head: [0, 1.592, 0.004] }, 1.8); f.rest.neck!.at.y -= 0.02; f.rest.neck!.at.z += 0.01; f.rest.head!.at.y -= 0.018; for (const n of ['armL', 'shoulderL', 'armR', 'shoulderR']) { f.rest[n]!.at.x *= 0.9; f.rest[n]!.at.y -= 0.018 } bones = f } return bones }
const made = new Map<string, Later<THREE.BufferGeometry>>(), COARSE = [1, 1.8, 3.2]
const once = (key: string, make: () => Slices<THREE.BufferGeometry>) => { let g = made.get(key); if (!g) made.set(key, (g = new Later(make))); return g }
function shapeOf(face: number, level: number): Later<THREE.BufferGeometry> {
  const whole = function* (level: number, shade: THREE.BufferGeometry | null): Slices<THREE.BufferGeometry> {
    const d = dress(), f = frames(), body = once(`body ${level}`, () => sew(d.pieces, f, d.g.mass, COARSE[level]!, { thick: 0.0006, tint: 2, bare: true })), head = once(`head ${face} ${level}`, function* () { return yield* sew(yield* headPieces(face, level).wait(), f, d.g.mass, 1, null) })
    return yield* join([yield* body.wait(), yield* head.wait()], shade)
  }
  return once(`${face} ${level}`, function* () { return level > 2 ? yield* thinBody(yield* whole(2, null)) : yield* whole(level, yield* shapeOf(face, level + 1).wait()) })
}

// ---- The kit, painted by the graphics card ----------------------------------

let digits: THREE.Texture | null = null
/** The ten digits side by side. */
function digitsPicture() {
  if (digits) return digits
  const c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = 1280; c.height = 192
  g.font = '900 176px "Arial Narrow", "Roboto Condensed", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'
  for (let i = 0; i < 10; i++) { g.save(); g.translate(i * 128 + 64, 104); g.scale(1.06, 1.04); g.fillText(String(i), 0, 0); g.restore() }
  digits = new THREE.CanvasTexture(c); digits.anisotropy = 4
  return digits
}
const DRAW_HEAD = /* glsl */ `
uniform vec3 uKitA; uniform vec3 uKitB; uniform vec3 uKitC; uniform vec3 uKitD; uniform vec3 uKitN; uniform vec3 uKitE; uniform vec4 uKit; uniform sampler2D uDigits; uniform sampler2D uBadge;
float digitAt(vec2 p, float d) { return p.x < 0. || p.x > 1. || p.y < 0. || p.y > 1. ? 0. : texture2D(uDigits, vec2((d + p.x) / 10., p.y)).r; }
`
/** uKit: pattern, number or -1, keeper, badge there. Parts: 1 jersey, 2 arm, 3 shorts, 4 leg, 5 boot, 6 sleeve, 7 collar. */
const DRAW = /* glsl */ `
{
  float part = vCode.w, x = vRest.x, y = vRest.y;
#ifdef KIT_PLAIN
  float fold = 1.;
#else
  float fold = clamp(pow(gLum / .29, 1.7), .4, 1.55);
#endif
  vec3 k = diffuseColor.rgb;
  bool cloth = part > .5 && (part < 1.5 || part > 5.5);
  if (cloth || (part > 1.5 && part < 2.5 && uKit.z > .5)) {
    float m = 0.;
    if (part < 1.5) {
      if (uKit.x > .5 && uKit.x < 1.5) m = smoothstep(.46, .54, abs(fract(x / .125) - .5) * 2.);
      else if (uKit.x > 1.5 && uKit.x < 2.5) m = smoothstep(.46, .54, abs(fract((y - .03) / .17) - .5) * 2.);
      else if (uKit.x > 2.5 && uKit.x < 3.5) m = 1. - smoothstep(.062, .07, abs((y - 1.2) - x * (vRest.z > 0. ? 1.05 : -1.05)));
      else if (uKit.x > 3.5) m = step(0., x);
      m = max(m, 1. - smoothstep(.897, .902, y));
    }
    if (part > 5.5 && part < 6.5) m = 1. - smoothstep(1.262, 1.267, y);
    if (part > 6.5) m = 1.;
    if (part > 1.5 && part < 2.5) m = 1. - smoothstep(.955, .96, y);
    k = mix(uKitA, uKitB, m);
    if (part < 1.5) {
      // A plain field under number and badge, so that they can be read on every pattern.
      if (vRest.z < -.02 && uKit.y > -.5) {
        float tens = floor(uKit.y / 10.), ones = uKit.y - tens * 10.; vec2 p = vec2(-x / .128, (y - 1.13) / .23);
        float d = tens > .5 ? max(digitAt(vec2(p.x + .96, p.y), tens), digitAt(vec2(p.x + .04, p.y), ones)) : digitAt(vec2(p.x + .5, p.y), ones);
        k = mix(k, uKitN, d);
      } else if (vRest.z > .02) {
        if (uKit.w > .5) { vec2 p = vec2(x / .165 + .5, (y - 1.2) / .165); float r = length(p - .5); if (r < .56) { vec4 b = texture2D(uBadge, (p - .5) * 1.04 + .5); k = mix(k, uKitN, 1. - smoothstep(.52, .56, r)); k = mix(k, b.rgb / max(b.a, .001), b.a * (1. - smoothstep(.46, .49, r))); } }
      }
    }
    k *= fold;
  } else if (part > 2.5 && part < 3.5) {
    k = uKitC * mix(1., fold, .8);
    k = mix(k, uKitB * fold, smoothstep(.196, .2, abs(x) + (.7 - y) * .03));
  } else if (part > 3.5 && part < 4.5) {
    if (y < .456) {
      float rib = .9 + .1 * soft3(vec3(x * 60., y * 260., vRest.z * 60.));
      k = mix(uKitD, uKitB, step(.402, y) * step(y, .424) + step(.436, y)) * rib;
    } else k *= mix(vec3(.82, .72, .68), vec3(1.), smoothstep(.0, .05, abs(y - .505)));
  } else if (part > 4.5) k = mix(uKitE * clamp(gLum * 2.4, .35, 1.5), vec3(.04), step(y, .012));
#ifdef KIT_PLAIN
  else if (vCode.x > 1.5 && uKit.z > .5) k = uKitB;
  if (part > 3.5 && part < 4.5 && y >= .456) k = vec3(.33, .2, .14) * uTint[2];
  if (part > 4.5 && part < 5.5) k = uKitE;
  diffuseColor.rgb = k * mix(.6, 1., vMix.y);
#else
  if (vCode.x > 1.5 && vCode.x < 2.5 && uKit.z > .5) k = uKitB * clamp(gLum * 1.9, .5, 1.3);
  diffuseColor.rgb = k;
#endif
}
`
const NONE = /*@__PURE__*/ new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)

function paint(o: FootballerOptions, face: number) {
  const m = photoMaterial('civ3a', `head${face + 1}`), k = o.kit, color = (c: THREE.ColorRepresentation | undefined, or: THREE.ColorRepresentation) => new THREE.Color(c ?? or), shirt = color(k.shirt, '#fff'), trim = color(k.trim, '#ffffff')
  const lum = (c: THREE.Color) => c.r * 0.3 + c.g * 0.55 + c.b * 0.15, busy = k.pattern === 'stripes' || k.pattern === 'hoops' || k.pattern === 'halves' ? lum(trim) * 0.5 + lum(shirt) * 0.5 : lum(shirt)
  const u = {
    uKitA: { value: shirt }, uKitB: { value: trim }, uKitC: { value: color(k.shorts, trim) }, uKitD: { value: color(k.socks, shirt) }, uKitN: { value: color(k.digits, busy > 0.32 ? '#10131a' : '#ffffff') }, uKitE: { value: color(o.boots, '#e9ecf0') },
    uKit: { value: new THREE.Vector4(Math.max(0, PATTERNS.indexOf(k.pattern ?? 'plain')), o.number ?? -1, o.keeper ? 1 : 0, k.badge ? 1 : 0) }, uDigits: { value: digitsPicture() }, uBadge: { value: k.badge ?? NONE },
  }
  const before = m.onBeforeCompile
  m.onBeforeCompile = (s, r) => { before.call(m, s, r); Object.assign(s.uniforms, u); s.fragmentShader = s.fragmentShader.replace('float gLum = .3;', `float gLum = .3;\n${DRAW_HEAD}`).replace('#include <alphamap_fragment>', `${DRAW}${plain.on ? hint(`#define KIT_PLAIN\n${DRAW}`) : ''}\n#include <alphamap_fragment>`) }
  m.customProgramCacheKey = () => 'real-footballer'
  m.tint.value[2]!.set(...(FACES[face]!.tone as Vec3))
  return { m, u }
}

export class Footballer extends RealBody {
  declare readonly motion: Footwork
  private readonly paint: ReturnType<typeof paint>['u']
  constructor(kit: Kit, u: ReturnType<typeof paint>['u']) { super(kit); this.paint = u; this.motion.scale = 1.8 / this.height; this.person = true }
  /** Kicks, dives, falls or cheers, see Move. The boot, head or gloves meet the ball that is given. Returns the seconds it takes. */
  perform(name: Move, o: MoveOptions = {}) {
    const p = this.object.position, y = this.object.rotation.y, b = o.ball, dx = b ? b.x - p.x : 0, dz = b ? b.z - p.z : 0
    this.motion.begin(name, o, b ? { x: dx * Math.cos(y) - dz * Math.sin(y), z: dx * Math.sin(y) + dz * Math.cos(y) } : undefined)
    return this.motion.lasts
  }
  /** Other boots. */
  boots(color: THREE.ColorRepresentation) { this.paint.uKitE.value.set(color); return this }
  /** Changes the shirt of somebody who is there already. */
  wear(kit: FootballKit, number?: number) {
    const u = this.paint, set = (k: 'uKitA' | 'uKitB' | 'uKitC' | 'uKitD' | 'uKitN', c: THREE.ColorRepresentation) => u[k].value.set(c)
    set('uKitA', kit.shirt); set('uKitB', kit.trim ?? '#ffffff'); set('uKitC', kit.shorts ?? kit.trim ?? '#ffffff'); set('uKitD', kit.socks ?? kit.shirt)
    const a = u.uKitA.value, b = u.uKitB.value, busy = kit.pattern && kit.pattern !== 'plain' && kit.pattern !== 'sash' ? 0.5 : 0, l = (a.r * 0.3 + a.g * 0.55 + a.b * 0.15) * (1 - busy) + (b.r * 0.3 + b.g * 0.55 + b.b * 0.15) * busy
    set('uKitN', kit.digits ?? (l > 0.32 ? '#10131a' : '#ffffff')); u.uKit.value.x = Math.max(0, PATTERNS.indexOf(kit.pattern ?? 'plain')); if (number !== undefined) u.uKit.value.y = number
    u.uKit.value.w = kit.badge ? 1 : 0; u.uBadge.value = kit.badge ?? NONE
    return this
  }
}
/** Somebody in shirt, shorts, socks and boots. Moves like every body, and with perform() like a footballer. */
export function footballer(o: FootballerOptions): Footballer {
  const r = new Rng((o.seed ?? Math.floor(Math.random() * 1e6)) * 7919 + 13), men = [0, 2, 4, 6], face = o.face === undefined ? men[Math.floor(r.next() * 4)]! : clamp(Math.round(o.face), 0, FACES.length - 1), { m, u } = paint(o, face)
  return new Footballer({ frame: frames(), levels: [0, 1, 2, 3].map((l) => shapeOf(face, l)), material: m, height: o.height ?? (o.keeper ? lerp(1.86, 1.94, r.next()) : lerp(1.72, 1.88, r.next())), wide: 0.085, motion: Footwork }, u)
}
