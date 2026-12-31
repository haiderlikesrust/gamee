import * as THREE from 'three'
import { clamp, lerp, noise3, Rng, smooth, TAU } from '../../engine/math'
import { shared } from '../../engine/materials'
import { plain } from '../../engine/plain'
import type { Ctx } from '../../engine/types'
import { share } from '../light'
import { drawInto, onBake, sharedUniforms } from '../surface'
import { DICE, TICK } from '../steady'
import { Hook } from '../terrain'
import { LEAF_LIGHT } from '../trees'
import { floorTiles, glOf, LAND_AT, later, lay, LEAF, many, photograph, press, shotMaterial, slip, type GL, type Lies, type Thing } from './floor'
import { FALLEN, LOG, SIZES, type Growing, type Grows, type Wood } from './land'

// The trees of the wood, their roots, stumps, boulders and what has fallen. Trunk, roots and
// limbs are one skin: every tube is pulled onto the smooth surface around all of them, so a branch
// grows out of its trunk instead of being stuck into it. Bark and sprays of leaves are pictures the
// graphics card makes while the game loads. Moss is laid on by the shader: on top of things, on the
// side away from the sun, near the ground.

type V3 = THREE.Vector3
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)

// ---- Bark -------------------------------------------------------------------

/** Rows of the picture. Each says how many metres it covers, round and up. */
export const BARK = { spruce: 0, beech: 1, oak: 2, birch: 3, wood: 4, soil: 5, rock: 6, end: 7 } as const
const COVERS: [number, number][] = [[0.55, 1.1], [0.9, 1.8], [0.9, 1.8], [0.55, 1.1], [0.5, 1.5], [0.8, 0.8], [1.2, 1.2], [1, 1]], BARKS = COVERS.length
const BARK_SHOT = /* glsl */ `
uniform float uKind; vec2 W;
/** Distance to the edge of a cell, and a number for the cell. */
vec3 cells(vec2 uv, ivec2 f, int n, float loose){ vec2 p = uv * vec2(f); ivec2 i = ivec2(floor(p)); vec2 q = p - vec2(i); float a = 9., b = 9., id = 0.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 c = i + ivec2(x, y), m = ((c % f) + f) % f; vec2 o = vec2(x, y) + .5 + (vec2(rnd(m, n), rnd(m, n + 1)) - .5) * loose - q; float d = dot(o, o); if (d < a) { b = a; a = d; id = rnd(m, n + 2); } else if (d < b) b = d; } return vec3(sqrt(b) - sqrt(a), id, sqrt(a)); }
float H(vec2 u, out vec4 more){
  more = vec4(0.); vec2 w = vec2(fb(u, ivec2(4, 3), 4, .5, 3), fb(u, ivec2(4, 3), 4, .5, 9)) - .5; float fine = fb(u, ivec2(40, 60), 4, .6, 17);
  if (uKind < .5) { // Spruce: small round scales, some lifted, some gone.
    float t = fb(u + w * .03, ivec2(15, 19), 5, .6, 21) * 5., q = fb(u + w * .02, ivec2(38, 30), 4, .6, 27) * 4., k = floor(t), s = fract(t), g = fract(q), split = smoothstep(.0, .10, abs(fb(u + w * .05, ivec2(12, 4), 4, .55, 31) - .5)); split *= mix(.45, 1., smoothstep(0., .07, abs(fb(u + w * .06, ivec2(9, 7), 4, .5, 33) - .5))); float h = (smoothstep(0., .16, s) + (1. - s) * .35) * .42 + (smoothstep(0., .2, g) + (1. - g) * .4) * .2 + (rnd(ivec2(int(k), 3), 5) - .5) * .12 + (fine - .5) * .3; more = vec4(rnd(ivec2(int(k), 1), 9), rnd(ivec2(int(floor(q)), 2), 9), smoothstep(0., .2, s), fine); return h * mix(.45, 1., split) + .1; }
  if (uKind < 1.5) { // Beech: smooth, with fine wrinkles across and a few scars.
    float wr = fb(u + w * .05, ivec2(5, 60), 4, .55, 41), big = fb(u + w * .16, ivec2(9, 11), 5, .6, 43), dots = pow(ns(u, ivec2(70, 130), 45), 9.); vec3 s = cells(u, ivec2(3, 4), 47, .9); vec2 q = vec2(s.z); float scar = s.y > .72 ? smoothstep(.18, .10, abs(s.z - .16)) * .6 : 0.; more = vec4(big, wr, scar, fine); return .5 + (wr - .5) * .14 + (big - .5) * .3 + dots * .16 - scar * .1 + (fine - .5) * .22; }
  if (uKind < 2.5) { // Old oak: long ridges that run together, deep between them.
    float a = abs(fb(u + w * vec2(.05, .03), ivec2(12, 2), 4, .5, 51) - .5), b = abs(fb(u + w * vec2(.04, .03), ivec2(23, 5), 4, .5, 61) - .5), c = abs(fb(u + w * .04, ivec2(9, 16), 4, .55, 66) - .5), r = smoothstep(.0, .085, a) * mix(.5, 1., smoothstep(.0, .08, b)), x = mix(.88, 1., smoothstep(.0, .05, c)); float h = pow(r, .8) * .72 * x + (fine - .5) * .3 + (fb(u + w * .05, ivec2(80, 12), 4, .6, 71) - .5) * .5 * r + .06; more = vec4(fb(u, ivec2(12, 5), 2, .5, 75), x, r, fine); return h; }
  if (uKind < 3.5) { // Birch: white skin, dark lines across, black cracks.
    float l = fb(u + w * .02, ivec2(5, 70), 3, .5, 81), line = smoothstep(.63, .72, l) * smoothstep(.35, .6, fb(u, ivec2(8, 20), 2, .5, 85)); vec3 a = cells(u + w * .2, ivec2(4, 5), 87, 1.); float crack = smoothstep(.12, .0, a.x) * smoothstep(.52, .62, fb(u, ivec2(3, 3), 3, .5, 89)); more = vec4(line, crack, l, fine); return .62 - line * .16 - crack * .5 + (fine - .5) * .1; }
  if (uKind < 4.5) { // Wood without its bark: threads and cracks.
    float t = fb(u + w * vec2(.03, .0), ivec2(46, 3), 5, .6, 91), k = smoothstep(.62, .75, fb(u + w * vec2(.05, 0.), ivec2(15, 2), 4, .55, 95)); more = vec4(t, k, fb(u, ivec2(4, 5), 4, .55, 97), fine); return .55 + (t - .5) * .5 - k * .4 + (fine - .5) * .08; }
  if (uKind < 5.5) { // Soil in a torn-up root plate.
    vec3 a = cells(u + w * .1, ivec2(9), 101, 1.), b = cells(u + w * .05, ivec2(28), 111, 1.); more = vec4(a.y, b.y, fb(u, ivec2(6), 4, .5, 113), fine); return smoothstep(0., .5, a.x) * .4 * a.y + smoothstep(0., .5, b.x) * .3 * b.y + (fine - .5) * .4 + .2; }
  if (uKind > 6.5) { // The end of a sawn or broken trunk, one whole disc: rings, cracks from the heart, bark around, rot inside.
    vec2 q = (u - .5) * 2.2; float d = length(q) * (1. + (fb(u, ivec2(3), 4, .5, 151) - .5) * .32), a = atan(q.y, q.x) / 6.2832 + .5, ring = d * 26. + (fb(u, ivec2(7), 4, .5, 153) - .5) * 1.6, s = fract(ring), late = smoothstep(.35, .95, s) * (1. - smoothstep(.95, 1., s)), crack = 0.;
    for (int i = 0; i < 9; i++) { float k = float(i), b = rnd(ivec2(i, 2), 155), len = .35 + .65 * rnd(ivec2(i, 4), 155), e = abs(fract(a - b + .5 + (fb(u, ivec2(9), 3, .5, 157) - .5) * .05) - .5) * 6.2832 * d; crack = max(crack, smoothstep(.026 * (.4 + d), .004, e) * smoothstep(len + .1, len, i < 5 ? d : 1.25 - d) * smoothstep(.0, .1, d)); }
    float rot = smoothstep(.45, .1, d + (fb(u, ivec2(8), 4, .55, 159) - .5) * .5), saw = fb(u, ivec2(3, 70), 3, .55, 161); more = vec4(late * (1. - rot), max(crack, rot * .75), smoothstep(.90, .95, d), fine);
    return .5 + late * .10 * (1. - rot) - crack * .42 - rot * (.18 + fine * .3) + (saw - .5) * .12 + (fine - .5) * .16 + smoothstep(.90, .95, d) * (fine - .4) * .3; }
  float r = fb(u + w * .1, ivec2(5), 7, .55, 121), k = abs(fb(u + w * .1, ivec2(4), 5, .5, 131) - .5); float crack = smoothstep(.02, .0, k); more = vec4(r, crack, fb(u, ivec2(7), 4, .55, 141), fine); return .3 + r * .6 - crack * .25 + (fine - .5) * .12;
}
void main(){ vec4 m; float h = H(vUv, m); o = vec4(h, m.xyz); }`
/** Colour and slopes from the heights. Two steps, because one shader that asks for the height in thirteen places takes half a minute to build. */
const BARK_SKIN = /* glsl */ `
uniform float uKind; uniform sampler2D t; float H(vec2 u){ return textureLod(t, u, 0.).r; }
void main(){
  vec2 W = uKind < .5 ? vec2(.55, 1.1) : uKind < 1.5 ? vec2(.9, 1.8) : uKind < 2.5 ? vec2(.9, 1.8) : uKind < 3.5 ? vec2(.55, 1.1) : uKind < 4.5 ? vec2(.5, 1.5) : uKind < 5.5 ? vec2(.8) : uKind < 6.5 ? vec2(1.2) : vec2(.7);
  float deep = uKind < .5 ? .009 : uKind < 1.5 ? .006 : uKind < 2.5 ? .034 : uKind < 3.5 ? .008 : uKind < 4.5 ? .012 : uKind < 5.5 ? .02 : uKind < 6.5 ? .05 : .014;
  vec4 all = textureLod(t, vUv, 0.), m = vec4(all.gba, fb(vUv, ivec2(40, 60), 4, .6, 17)); float e = 1. / 1024., h = all.r; vec2 s = vec2(H(vUv + vec2(e, 0.)) - H(vUv - vec2(e, 0.)), H(vUv + vec2(0., e)) - H(vUv - vec2(0., e))) * deep / (2. * e * W);
  float around = 0.; for (int i = 0; i < 8; i++) { float a = float(i) * .7854; around += H(vUv + vec2(cos(a), sin(a)) * .012 / W); } float ao = clamp(1. + (h - around * .125) * 1.6, .35, 1.);
#ifdef COLOR
  float stain = fb(vUv + (fb(vUv, ivec2(7, 9), 4, .55, 203) - .5) * .18, ivec2(6, 5), 5, .6, 201), spot = fb(vUv + stain * .04, ivec2(9, 14), 5, .6, 211); vec3 c;
  if (uKind < .5) { c = mix(vec3(.026, .020, .016), vec3(.112, .090, .073), clamp(h * 1.25, 0., 1.)); c = mix(c, vec3(.115, .068, .046), smoothstep(.6, .95, m.y) * .45 * m.z); c *= .8 + m.x * .22; c = mix(c, vec3(.135, .145, .112), smoothstep(.5, .75, spot) * .5); }
  else if (uKind < 1.5) { c = mix(vec3(.13, .13, .112), vec3(.23, .23, .205), smoothstep(.3, .7, stain * .7 + m.y * .3)); c = mix(c, vec3(.115, .118, .09), smoothstep(.5, .75, fb(vUv + (vec2(stain, spot) - .5) * .14, ivec2(13, 6), 5, .62, 221)) * .6); c = mix(c, vec3(.29, .305, .265), smoothstep(.55, .75, spot) * .5); c = mix(c, vec3(.09, .08, .07), m.z * .5); c = mix(c, vec3(.12, .15, .085), smoothstep(.45, .75, m.x) * .55); c *= .66 + m.w * .68; }
  else if (uKind < 2.5) { c = mix(vec3(.026, .021, .017), vec3(.122, .105, .085), smoothstep(.05, .85, h)); c = mix(c, vec3(.18, .182, .148), smoothstep(.5, .75, spot) * .5 * m.z); c *= .85 + m.w * .3; }
  else if (uKind < 3.5) { c = mix(vec3(.5, .48, .44), vec3(.66, .645, .61), stain); c = mix(c, vec3(.42, .3, .23), smoothstep(.6, .8, spot) * .4); c = mix(c, vec3(.06, .05, .045), max(m.x * .85, m.y)); }
  else if (uKind < 4.5) { c = mix(vec3(.055, .035, .023), vec3(.19, .14, .098), m.x); c = mix(c, vec3(.14, .135, .12), smoothstep(.35, .7, m.z) * .75); c = mix(c, vec3(.02, .014, .01), m.y * .85); }
  else if (uKind < 5.5) c = mix(vec3(.022, .018, .013), vec3(.095, .077, .056), clamp(h * 1.2 + stain * .6 - .4, 0., 1.));
  else if (uKind > 6.5) { float d = length(vUv - .5) * 2.2; c = mix(vec3(.21, .155, .098), vec3(.125, .082, .048), m.x); c = mix(c, c * vec3(.72, .62, .55), smoothstep(.62, .5, d + (stain - .5) * .3) * .7); c = mix(c, vec3(.150, .148, .130), smoothstep(.4, .7, spot) * .6); c = mix(c, vec3(.045, .036, .026), smoothstep(.5, .8, stain) * .45); c = mix(c, vec3(.016, .011, .008), m.y * .92); c = mix(c, vec3(.045, .034, .026) * (.6 + m.w), m.z); }
  else { c = mix(vec3(.13, .128, .12), vec3(.27, .265, .245), m.x); c = mix(c, vec3(.33, .34, .30), smoothstep(.55, .72, spot) * .5); c = mix(c, vec3(.075, .08, .06), smoothstep(.42, .75, m.z) * .6 + m.y * .25); c *= .7 + m.w * .5; }
  o = vec4(c, clamp(h, 0., 1.));
#else
  o = vec4(clamp(-s * .6, -1., 1.) * .5 + .5, uKind > .5 && uKind < 1.5 ? .72 : .88, ao);
#endif
}`
export const barkTiles = { tBC: { value: null as THREE.Texture | null }, tBM: { value: null as THREE.Texture | null } }

// ---- Sprays -----------------------------------------------------------------

/** Cells of the picture of sprays, two wide and one high each, two beside each other. Stalk on the left. */
export const SPRAY = { roof: 0, curtain: 1, beech: 2, oak: 3, dead: 4, birch: 5, tip: 6, copper: 7 } as const
const ROWS = 4
/** Twig with needles on both sides. paint: light, needles along it, seed, tone. */
const NEEDLES = /* glsl */ `float e = pow(sin(3.1416 * clamp(vP.y * .86 + .1, 0., 1.)), .35), x = abs(vP.x), t = vP.y * vPaint.y - x * 1.5, q = lfH(vec2(floor(t) + vPaint.z * 91., step(0., vP.x))), s = abs(fract(t) - .5) * 2.; a = max(step(x, e * (.62 + q * .38)) * step(s, .74 - x * .45), step(x, .09));
c = x < .09 ? vec3(.075, .048, .028) : mix(vec3(.010, .021, .009), vec3(.050, .082, .028), clamp(vPaint.x * .7 + q * .35 + (vP.y - .5) * .3, 0., 1.)); c *= vPaint.w; rough = .55; n = normalize(n + vec3(vP.x * .55, .1, 0.));`
const TWIG = /* glsl */ `float g = lfN(vP * vec2(2., 40.) + vPaint.z * 50.), w = 1. - vP.y * .55; a = step(abs(vP.x), w); c = mix(vec3(.055, .038, .026), vec3(.19, .165, .135), vPaint.x) * (.6 + g * .8) * vPaint.w; c = mix(c, vec3(.17, .19, .13), smoothstep(.6, .75, lfN(vP * vec2(2., 22.) + vPaint.z * 9.)) * vPaint.x); n = normalize(vec3(vP.x / w, 0., 1.)); rough = .9;`
const LEAF_SHOT = /* glsl */ `float rib; vec4 l = leaf(vP, vPaint.y, vPaint.z, vPaint.x, rib); c = l.rgb * vPaint.w; a = l.a; if (!gl_FrontFacing) c = mix(c, vec3(dot(c, vec3(.33))) * vec3(1.3, 1.25, .95), .3); n = normalize(n + vec3(vP.x * rib * .25, 0., 0.)); rough = .5;`
let sprays: THREE.WebGLRenderTarget | null = null, barkC: THREE.WebGLArrayRenderTarget | null = null, barkM: THREE.WebGLArrayRenderTarget | null = null
export const sprayTiles = { tSC: { value: null as THREE.Texture | null }, tSM: { value: null as THREE.Texture | null } }
function shootSprays(gl: GL, px: number) {
  const r = new Rng(77), needles: Thing[] = [], twigs: Thing[] = [], leaves: Thing[] = []; let ox = 0, oy = 0, z = 0
  const cell = (i: number) => { ox = (i % 2) * 2; oy = ROWS - 1 - Math.floor(i / 2); z = 0 }
  const up = () => (z += 0.0002), dir = (a: number) => a - Math.PI / 2
  /** From x, y in the cell, a: angle, 0 is right. */
  const twig = (x: number, y: number, l: number, a: number, w: number, tone = 1, old = r.next()) => twigs.push({ at: lay(ox + x, oy + y, up(), dir(a), [w, l, 1]), paint: [old, 0, r.next(), tone] })
  const comb = (x: number, y: number, l: number, a: number, half: number, step: number, light: number, tone = 1) => { twig(x, y, l, a, half * 0.12, 0.8, 0.2); needles.push({ at: lay(ox + x, oy + y, up() + 0.004, dir(a), [half * 2, l * 1.02, 1], 0, r.range(-0.5, 0.5)), paint: [light, l / step, r.next(), tone * r.range(0.75, 1.15)] }) }
  // 0: a limb of a spruce from above.
  cell(0); twig(0, 0.5, 1.9, 0, 0.016, 0.8, 0.3); for (let i = 0; i < 46; i++) { const t = (i + r.next()) / 46, side = i % 2 ? 1 : -1, l = 0.5 * Math.min(1, 0.45 + t * 3) * (1.06 - t) ** 0.75 * r.range(0.7, 1.05) + 0.05, a = side * lerp(1.15, 0.45, t) * r.range(0.85, 1.12), x = 0.03 + t * 1.86; comb(x, 0.5, l, a, 0.019, 0.0075, 0.3 + t * 0.3); for (let k = 0; k < 7; k++) { const q = 0.22 + k * 0.115, s = (k % 2 ? 1 : -1) * 0.75, ll = l * 0.42 * (1.1 - q) * r.range(0.7, 1.2); if (ll > 0.03) comb(x + Math.cos(a) * l * q, 0.5 + Math.sin(a) * l * q, ll, a + s, 0.018, 0.0075, 0.35 + q * 0.5) } }
  // 1: what hangs down from it.
  cell(1); for (let i = 0; i < 52; i++) { const t = (i + r.next()) / 52, x = 0.03 + t * 1.9, l = (0.14 + 0.8 * r.next() ** 1.9 * (0.45 + 0.55 * Math.abs(Math.sin(t * 17 + 0.6)))) * (0.55 + 0.45 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.8 + 0.4)); const a = -Math.PI / 2 + r.range(-0.1, 0.42); comb(x, 0.985, l, a, 0.018, 0.0075, 0.18); for (let k = 0; k < 6; k++) { const q = r.range(0.12, 0.85), ll = l * r.range(0.12, 0.4) * (1.1 - q); if (ll > 0.03) comb(x + Math.cos(a) * l * q, 0.985 + Math.sin(a) * l * q, ll, a + (k % 2 ? 1 : -1) * r.range(0.25, 0.6), 0.017, 0.0075, 0.22 + q * 0.3) } }
  // Broad leaves: flat layers, each leaf turned its own way.
  const spray = (i: number, kind: number, size: number, n: number, reach: number, age: () => number, droop = 0, hold = 1) => {
    cell(i); twig(0, 0.5, 1.7, 0, 0.012, 0.8, 0.5)
    for (let k = 0; k < n; k++) {
      const t = 0.06 + (0.94 * (k + r.next() * 0.6)) / n, x = t * 1.72, side = k % 2 ? 1 : -1, l = reach * Math.min(1, 0.4 + t * 2.2) * (1.12 - t) ** 0.6 * r.range(0.65, 1.1), a = side * r.range(0.6, 1.05) - droop; twig(x, 0.5, l, a, 0.0065, 0.8, 0.5)
      const m = Math.max(2, Math.round(l / (size * 0.42))), old = age(); for (let e = 0; e <= m; e++) { if (r.next() > hold) continue; const q = e / m, s = e === m ? 0 : (e % 2 ? 1 : -1) * r.range(0.6, 1.1); leaves.push({ at: lay(ox + x + Math.cos(a) * l * q, oy + 0.5 + Math.sin(a) * l * q, up() + r.range(0, 0.02), dir(a + s), size * r.range(0.72, 1.12), r.range(-0.55, 0.4), r.range(-0.6, 0.6)), paint: [clamp(lerp(old, age(), 0.35)), kind, r.next(), r.range(0.72, 1.12)] }) }
    }
  }
  spray(2, 0, 0.098, 26, 0.44, () => clamp(0.3 + r.range(-0.16, 0.15) + (r.chance(0.12) ? 0.2 : 0))); spray(3, 1, 0.125, 20, 0.4, () => clamp(0.24 + r.range(-0.2, 0.26) + (r.chance(0.2) ? 0.2 : 0)))
  // 4: dead twigs with lichen.
  cell(4); const dead = (x: number, y: number, l: number, a: number, w: number, d: number) => { twig(x, y, l, a, w, 0.75, r.range(0.2, 1)); if (!d) return; const n = d === 3 ? 13 : 4; for (let k = 0; k < n; k++) { const q = 0.12 + (0.86 * (k + r.next() * 0.7)) / n; dead(x + Math.cos(a) * l * q, y + Math.sin(a) * l * q, l * r.range(0.2, 0.42) * (1.15 - q * 0.6), a + (r.chance(0.5) ? 1 : -1) * r.range(0.5, 1.2), w * 0.5, d - 1) } }; dead(0, 0.5, 1.85, 0, 0.018, 3)
  spray(5, 2, 0.066, 30, 0.42, () => clamp(0.4 + r.range(-0.16, 0.1)), 0.35)
  // 6: young spruce, near enough to see its needles.
  cell(6); comb(0, 0.5, 1.9, 0, 0.055, 0.02, 0.6, 1.1); for (let i = 0; i < 40; i++) { const t = (i + r.next() * 0.5) / 40, side = i % 2 ? 1 : -1, l = 0.45 * (1.08 - t) * r.range(0.75, 1.05) + 0.04, a = side * r.range(0.7, 0.95), x = 0.05 + t * 1.72; comb(x, 0.5, l, a, 0.05, 0.019, 0.5 + t * 0.2, 1.15); if (l > 0.16) for (let k = 0; k < 3; k++) { const q = 0.25 + k * 0.22; comb(x + Math.cos(a) * l * q, 0.5 + Math.sin(a) * l * q, l * 0.35, a + (k % 2 ? 1 : -1) * 0.7, 0.046, 0.019, 0.65, 1.15) } }
  // 7: a young beech keeps its dry leaves.
  spray(7, 0, 0.115, 19, 0.42, () => clamp(0.6 + r.range(-0.2, 0.14)), 0.1, 0.86)
  const g = () => slip(1, 1), shot = photograph(gl, [many(g(), shotMaterial(TWIG, 0.6), twigs), many(g(), shotMaterial(NEEDLES, 0.6), needles), many(slip(3, 4), shotMaterial(LEAF_SHOT, 0.6, [1.1, 0.7, 0.9]), leaves)], px, px, [0, 4, 0, 4])
  sprays?.dispose(); sprays = shot; for (const t of shot.textures) { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 4 } sprayTiles.tSC.value = shot.textures[0]!; sprayTiles.tSM.value = shot.textures[1]!
}

// ---- Shapes -----------------------------------------------------------------

/** One tube of a tree, before it gets its skin. */
interface Limb { path: V3[]; radii: number[]; sides: number; layer: number; moss: number; /** How softly it joins the others, in metres. 0: it does not. */ blend: number; cap: boolean; /** The foot end is broken off too. */ both?: boolean; /** Its ends are flat discs, not splinters. */ flat?: boolean; shade: number; /** Only swells the others, has no skin of its own. */ inner: boolean }
/** Four numbers a corner. Wood: row of the bark, love of moss, height that sways, shade. Leaves: light that shines through, flutter, phase, shade. */
export class Shape {
  readonly pos: number[] = []; readonly nor: number[] = []; readonly uv: number[] = []; readonly more: number[] = []; readonly idx: number[] = []
  get tris() { return this.idx.length / 3 }
  vert(p: V3, n: V3, u: number, v: number, a: number, b: number, c: number, d: number) { this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.uv.push(u, v); this.more.push(a, b, c, d); return this.pos.length / 3 - 1 }
  quad(a: number, b: number, c: number, d: number) { this.idx.push(a, b, c, a, c, d) }
  geometry(young = false) { const g = new THREE.BufferGeometry(); if (young) g.setAttribute('aYoung', new THREE.Float32BufferAttribute(new Float32Array(this.pos.length / 3).fill(1), 1)); g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('aMore', new THREE.Float32BufferAttribute(this.more, 4)); g.setIndex(this.idx); return g }
}
const A = v3(), B = v3(), C = v3(), D = v3(), F = v3()
class Timber {
  readonly limbs: Limb[] = []; private segs: Float32Array = new Float32Array(0)
  constructor(readonly shape: Shape, /** 1 near, 0.4 further away. */ readonly fine: number) {}
  limb(path: V3[], radii: number[], o: Partial<Limb> = {}) { const l: Limb = { path, radii, sides: Math.max(3, Math.round(clamp(radii[0]! * 34, 3, 26) * this.fine)), layer: 0, moss: 0, blend: 0, cap: false, shade: 1, inner: false, ...o }; this.limbs.push(l); return l }
  /** Distance to the smooth surface around all limbs, and the way out of it in F. */
  private field(p: V3) {
    const s = this.segs; let d = 1e9, gx = 0, gy = 1, gz = 0
    for (let i = 0; i < s.length; i += 12) {
      const k = s[i + 8]!, ex = p.x - s[i]!, ey = p.y - s[i + 1]!, ez = p.z - s[i + 2]!, bx = s[i + 3]!, by = s[i + 4]!, bz = s[i + 5]!, t = Math.min(1, Math.max(0, (ex * bx + ey * by + ez * bz) * s[i + 9]!)), qx = ex - bx * t, qy = ey - by * t, qz = ez - bz * t, l = Math.sqrt(qx * qx + qy * qy + qz * qz) || 1e-6, e = l - (s[i + 6]! + s[i + 7]! * t)
      if (e > d + k) continue
      const h = Math.min(1, Math.max(0, 0.5 + (0.5 * (d - e)) / k)); d = d + (e - d) * h - k * h * (1 - h); gx += (qx / l - gx) * h; gy += (qy / l - gy) * h; gz += (qz / l - gz) * h
    }
    F.set(gx, gy, gz).normalize(); return d
  }
  build(rough = 0, seed = 1) {
    const list: number[] = []; for (const l of this.limbs) if (l.blend) for (let i = 0; i < l.path.length - 1; i++) { const a = l.path[i]!, b = l.path[i + 1]!, ex = b.x - a.x, ey = b.y - a.y, ez = b.z - a.z; list.push(a.x, a.y, a.z, ex, ey, ez, l.radii[i]!, l.radii[i + 1]! - l.radii[i]!, l.blend, 1 / Math.max(1e-6, ex * ex + ey * ey + ez * ez), 0, 0) }
    this.segs = Float32Array.from(list); const S = this.shape
    for (const l of this.limbs) {
      if (l.inner) continue
      const n = l.path.length, up = v3(Math.abs(D.copy(l.path[1]!).sub(l.path[0]!).normalize().y) > 0.9 ? 1 : 0, Math.abs(D.y) > 0.9 ? 0 : 1, 0), [W, H] = COVERS[l.layer]!, mean = l.radii[0]! * 0.7 + l.radii[n - 1]! * 0.3, around = Math.max(1, Math.round((TAU * mean) / W)), base = S.pos.length / 3; let long = (this.limbs.indexOf(l) * 0.37) % 1
      for (let i = 0; i < n; i++) {
        const p = l.path[i]!, R = l.radii[i]!; D.copy(l.path[Math.min(n - 1, i + 1)]!).sub(l.path[Math.max(0, i - 1)]!).normalize(); if (i) long += p.distanceTo(l.path[i - 1]!) / H
        A.crossVectors(up, D).normalize(); B.crossVectors(D, A).normalize(); up.copy(B); const slope = i && i < n - 1 ? (l.radii[i - 1]! - l.radii[i + 1]!) / Math.max(1e-4, l.path[i - 1]!.distanceTo(l.path[i + 1]!)) : 0
        for (let k = 0; k <= l.sides; k++) {
          const a = (k / l.sides) * TAU, q = v3().copy(p).addScaledVector(A, Math.cos(a) * R).addScaledVector(B, Math.sin(a) * R), m = v3().copy(q).sub(p).addScaledVector(D, slope * R).normalize()
          if (l.blend) { const deep = l.blend * 0.3 + 0.004, sink = l === this.limbs[0] ? 0 : Math.min(0, this.field(q) + deep); for (let e = 0; e < 4; e++) { const d = this.field(q) - sink; if (Math.abs(d) < 0.002) break; q.addScaledVector(F, -d * 0.95) } this.field(q); m.copy(F) }
          if (rough && R > 0.05) { const f = (x: V3) => noise3(x.x * 2.3, x.y * 1.1, x.z * 2.3, seed) * 0.6 + noise3(x.x * 6, x.y * 3, x.z * 6, seed + 5) * 0.4, h = f(q), e = 0.06; q.addScaledVector(m, h * rough * Math.min(1, R * 3)); const g = rough * Math.min(1, R * 3); C.set(f(F.copy(q).setX(q.x + e)) - h, f(F.copy(q).setY(q.y + e)) - h, f(F.copy(q).setZ(q.z + e)) - h).multiplyScalar(g / e); m.sub(C.addScaledVector(m, -C.dot(m))).normalize() }
          S.vert(q, m, (k / l.sides) * around, long, l.layer, l.moss > 0 && l.blend && l !== this.limbs[0] ? l.moss * Math.min(1, (i / (n - 1)) * 2.6) : l.moss, Math.max(0, q.y), l.shade)
        }
      }
      const s = l.sides + 1; for (let i = 0; i < n - 1; i++) for (let k = 0; k < l.sides; k++) S.quad(base + i * s + k, base + i * s + k + 1, base + (i + 1) * s + k + 1, base + (i + 1) * s + k)
      if (l.cap) this.cap(l, base + (n - 1) * s); if (l.both) this.cap(l, base, true)
    }
  }
  /** The end of a trunk. Sawn or long broken: a flat disc with its rings and cracks, a little worn at the rim. Fresh or thin: splinters of bare wood. */
  private cap(l: Limb, ring: number, foot = false) {
    if (l.flat) {
      const S = this.shape, n = l.path.length, end = l.path[foot ? 0 : n - 1]!, R = l.radii[foot ? 0 : n - 1]!, dir = D.copy(end).sub(l.path[foot ? 1 : n - 2]!).normalize().clone(), rows = 5, first = S.pos.length / 3, tilt = v3(Math.sin(ring * 3.1), Math.sin(ring * 1.7) * 0.4, Math.cos(ring * 2.3)); tilt.addScaledVector(dir, -tilt.dot(dir)).normalize()
      for (let j = 0; j <= rows; j++) for (let k = 0; k <= l.sides; k++) { const i = (ring + (k % l.sides)) * 3, t = [1, 0.965, 0.86, 0.58, 0.28, 0][j]!, a = (k / l.sides) * TAU; A.set(S.pos[i]!, S.pos[i + 1]!, S.pos[i + 2]!); C.copy(A).sub(end); C.addScaledVector(dir, -C.dot(dir)); const far = A.sub(end).dot(dir), up = j ? 0.018 * R + (noise3(C.x * t * 6, C.y * t * 6, C.z * t * 6, ring) * 0.10 + 0.13 * t * C.dot(tilt) / R) * R - 0.05 * R * (1 - t) : far, p = v3().copy(end).addScaledVector(C, t).addScaledVector(dir, j === 1 ? lerp(far, up, 0.6) : up), m = B.copy(dir).addScaledVector(C.normalize(), j < 2 ? [1.1, 0.5][j]! : 0).addScaledVector(tilt, -0.13).normalize(); S.vert(p, m, 0.5 + Math.cos(a) * t * 0.4545, 0.5 + Math.sin(a) * t * 0.4545, BARK.end, Math.min(l.moss, 0) - 0.12, Math.max(0, p.y), lerp(0.62, 1, Math.min(1, t * 1.6))) }
      const s = l.sides + 1; for (let j = 0; j < rows; j++) for (let k = 0; k < l.sides; k++) { const a = first + j * s + k, b = a + s; if (foot) S.quad(a + 1, a, b, b + 1); else S.quad(a, a + 1, b + 1, b) }
      return
    }
    const S = this.shape, n = l.path.length, end = l.path[foot ? 0 : n - 1]!, R = l.radii[foot ? 0 : n - 1]!, r = new Rng(ring + 3), mid = v3(); D.copy(end).sub(l.path[foot ? 1 : n - 2]!).normalize(); const dir = D.clone(), rows = 3, first = S.pos.length / 3
    for (let j = 0; j <= rows; j++) for (let k = 0; k <= l.sides; k++) { const i = (ring + (k % l.sides)) * 3; A.set(S.pos[i]!, S.pos[i + 1]!, S.pos[i + 2]!); const t = 1 - j / rows, jag = !j ? 0 : l.shade < 0.99 ? (j === 1 ? r.next() ** 3 * 0.3 + 0.35 * Math.max(0, Math.sin((k / l.sides) * TAU + ring)) : -0.25 * j - r.next() * 0.25) * R : ((r.next() ** 2 * 0.55 + 0.5 * Math.max(0, Math.sin((k / l.sides) * TAU + ring)) ** 2) * (foot ? 0.3 : 0.9) + (foot ? 0.03 : 0.1) * j) * R * (j === rows ? 0.7 : 1); mid.copy(end).lerp(A, t).addScaledVector(dir, jag); S.vert(mid, B.copy(dir).addScaledVector(C.copy(A).sub(end).normalize(), (r.next() - 0.5) * 1.6).normalize(), (k / l.sides) * 2, t * R * 2, BARK.wood, 0.12, Math.max(0, mid.y), l.shade * (0.30 + 0.35 * t + 0.2 * r.next()) ) }
    const s = l.sides + 1; for (let j = 0; j < rows; j++) for (let k = 0; k < l.sides; k++) { const a = first + j * s + k, b = a + s; if (foot) S.quad(a + 1, a, b, b + 1); else S.quad(a, a + 1, b + 1, b) }
  }
}

/** A card with a spray on it, along a way. across: metres to each side; fold: how far the sides hang down. */
function card(S: Shape, path: readonly V3[], half: number, cell: number, o: { fold?: number; out: V3; glow?: number; flutter?: number; phase: number; shade: number; soft?: number; hang?: boolean; end?: number }) {
  const n = path.length, cx = (cell % 2) * 0.5, cy = 1 - (Math.floor(cell / 2) + 1) / ROWS, e = 0.004, base = S.pos.length / 3, cols = o.hang ? 1 : o.fold ? 2 : 1, stretch = o.end ?? 1
  for (let i = 0; i < n; i++) {
    const p = path[i]!, t = i / (n - 1); D.copy(path[Math.min(n - 1, i + 1)]!).sub(path[Math.max(0, i - 1)]!).normalize(); A.set(-D.z, 0, D.x).normalize(); if (!Number.isFinite(A.x) || A.lengthSq() < 0.1) A.set(1, 0, 0); B.crossVectors(A, D).normalize(); if (B.y < 0) B.negate()
    for (let k = 0; k <= cols; k++) {
      const s = o.hang ? k : (k / cols) * 2 - 1, q = o.hang ? C.copy(p).addScaledVector(F.set(0, -1, 0), s * half) : C.copy(p).addScaledVector(A, s * half).addScaledVector(B, -Math.abs(s) * half * (o.fold ?? 0))
      const m = o.hang ? F.copy(A).multiplyScalar(A.dot(o.out) < 0 ? -1 : 1) : F.copy(B).addScaledVector(A, s * (o.fold ?? 0)); m.normalize().lerp(o.out, o.soft ?? 0.5).normalize()
      S.vert(q, m, cx + lerp(e, 0.5 - e, t * stretch), cy + (o.hang ? lerp(1 / ROWS - e, e, k) : lerp(e, 1 / ROWS - e, k / cols)), o.glow ?? 0.6, (o.flutter ?? 1) * (0.25 + 0.75 * t), o.phase, o.shade * (o.hang ? 1 - 0.3 * k : 1))
    }
  }
  const s = cols + 1; for (let i = 0; i < n - 1; i++) for (let k = 0; k < cols; k++) S.quad(base + i * s + k, base + i * s + k + 1, base + (i + 1) * s + k + 1, base + (i + 1) * s + k)
}

// ---- Trees ------------------------------------------------------------------

interface Model { near: Shape; mid: Shape; leaf: Shape; /** The crown from further away. Empty: the same as near. */ lite: Shape; /** Trunk and crown for the shadow. */ cast: Shape; castLeaf: Shape }
const empty = (): Model => ({ near: new Shape(), mid: new Shape(), leaf: new Shape(), lite: new Shape(), cast: new Shape(), castLeaf: new Shape() })
/** A way from a point: angle to all sides, rise, how much it wanders. */
function wander(r: Rng, from: V3, yaw: number, rise: number, long: number, n: number, o: { bend?: number; curl?: number } = {}) {
  const out = [from.clone()], p = from.clone(); let a = yaw, b = rise
  for (let i = 1; i <= n; i++) { a += r.range(-1, 1) * (o.curl ?? 0.2); b += (o.bend ?? 0) / n + r.range(-1, 1) * (o.curl ?? 0.2) * 0.5; const l = long / n; p.add(A.set(Math.sin(a) * Math.cos(b) * l, Math.sin(b) * l, Math.cos(a) * Math.cos(b) * l)); out.push(p.clone()) }
  return out
}
const taper = (n: number, a: number, b: number, k = 1) => Array.from({ length: n }, (_, i) => a + (b - a) * (i / (n - 1)) ** k)
/** Point and radius of a way at t, 0 to 1. */
const along = (path: V3[], t: number) => { const f = clamp(t) * (path.length - 1), i = Math.min(path.length - 2, Math.floor(f)); return v3().copy(path[i]!).lerp(path[i + 1]!, f - i) }
const radiusAt = (radii: number[], t: number) => { const f = clamp(t) * (radii.length - 1), i = Math.min(radii.length - 2, Math.floor(f)); return lerp(radii[i]!, radii[i + 1]!, f - i) }

/** What a long life leaves on a trunk: swellings over old wounds and the stubs of limbs that broke off. */
function wounds(k: { near: Timber; mid: Timber }, r: Rng, path: V3[], R: number, layer: number, n: number, top: number) {
  for (let i = 0; i < n; i++) {
    const h = r.range(0.7, top), at = path.findIndex((p) => p.y > h), a0 = path[Math.max(0, at - 1)]!, a1 = path[at]!, q = v3().copy(a0).lerp(a1, (h - a0.y) / (a1.y - a0.y)), a = r.next() * TAU, out = v3(Math.sin(a), 0, Math.cos(a)), b = R * r.range(0.28, 0.5), c = q.clone().addScaledVector(out, R * 0.74)
    for (const T of [k.near, k.mid]) T.limb([c.clone().add(v3(0, -b, 0)), c, c.clone().add(v3(0, b * 1.1, 0))], [b * 0.55, b, b * 0.5], { inner: true, blend: R * 0.45 })
    if (i % 3 === 2) continue
    const w = r.range(0.022, 0.05), way = wander(r, q.clone().addScaledVector(out, R * 0.5), a, r.range(0.1, 0.8), R * 0.6 + r.range(0.08, i % 2 ? 0.2 : 0.75), 5, { curl: 0.25 }); for (const T of [k.near, k.mid]) T.limb(way, taper(6, w, w * 0.6), { layer, blend: 0.05, cap: true, moss: -0.2, sides: T === k.near ? 9 : 5 })
  }
}
/** The trunk, with its foot spread out, and roots that go into the ground. */
function stem(T: Timber[], r: Rng, o: { high: number; R: number; top: number; layer: number; wave: number; roots: number; reach: number; flare?: number; cap?: boolean; k?: number }) {
  const hs = [-0.5, -0.1, 0.05, 0.18, 0.35, 0.6, 0.95, 1.5, 2.4, 3.6, 5.2, 7.2, 9.5, 12.5, 16, 20, 24.5, 30].filter((h) => h < o.high - 0.3), sx = r.range(0, 9), path = [...hs, o.high].map((h) => v3(Math.sin(h * 0.33 + sx) * o.wave * Math.min(1, Math.max(0, h) / 4), h, Math.cos(h * 0.27 + sx * 2) * o.wave * Math.min(1, Math.max(0, h) / 4) + Math.sin(h * 0.83 + sx * 5) * o.wave * 0.17 * clamp(h / 3))), x0 = path[1]!.x, z0 = path[1]!.z; for (const p of path) { p.x -= x0; p.z -= z0 }
  const radii = path.map((p) => (o.R + (o.top - o.R) * clamp((p.y - 1.3) / (o.high - 1.3)) ** (o.k ?? 0.9)) * (1 + (o.flare ?? 0.4) * Math.exp(-Math.max(0, p.y) / (o.R * 1.6))) * (1 + (0.055 * Math.sin(p.y * 1.9 + sx * 3) + 0.04 * Math.sin(p.y * 3.7 + sx)) * clamp(p.y / 1.2)))
  const roots = Array.from({ length: o.roots }, (_, i) => {
    const a = (i / o.roots) * TAU + r.range(-0.35, 0.35), l = o.reach * r.range(0.65, 1.25), h = o.R * r.range(0.75, 1.6), w = o.R * r.range(0.24, 0.42), n = 9, turn = r.range(-0.5, 0.5), rise = r.range(0.0, 0.035)
    return { path: Array.from({ length: n }, (_, j) => { const t = j / (n - 1), d = o.R * 0.45 + l * t, b = a + turn * t * t + Math.sin(t * 7 + i) * 0.07, y = h * Math.max(0, 1 - t * (l / o.R) * 0.42) ** 2.1 + rise * (1 - t) - (0.12 + 1.3 * w) * Math.max(0, t - 0.28) ** 1.6 + Math.sin(t * 11 + i * 2) * 0.012; return v3(Math.sin(b) * d, y - w * 0.25, Math.cos(b) * d) }), radii: Array.from({ length: n }, (_, j) => w * (1 - (j / (n - 1)) * 0.96) ** 1.1) }
  })
  for (const t of T) {
    const keep = t.fine < 0.3 ? path.map((_, i) => i).filter((i) => i === 0 || i === 3 || i === path.length - 1 || i % 4 === 2) : t.fine < 0.7 ? path.map((_, i) => i).filter((i) => i % 2 === 0 || i === path.length - 1 || i < 6) : path.map((_, i) => i)
    let P = keep.map((i) => path[i]!), Q = keep.map((i) => radii[i]!)
    if (t.fine > 0.9) { const p2: V3[] = [], q2: number[] = []; P.forEach((p, i) => { p2.push(p); q2.push(Q[i]!); const nx = P[i + 1]; if (nx && nx.y - p.y > 0.25 && p.y < 9) { p2.push(p.clone().lerp(nx, 0.5)); q2.push((Q[i]! + Q[i + 1]!) / 2) } }); P = p2; Q = q2 }
    t.limb(P, Q, { layer: o.layer, blend: t.fine < 0.3 ? 0 : o.R * 0.4, cap: !!o.cap && t.fine > 0.3, ...(t.fine > 0.9 && o.R > 0.5 ? { sides: 40 } : {}) })
    if (t.fine > 0.3) for (const q of roots) { const every = t.fine < 0.7 ? 2 : 1, f = (_: unknown, i: number) => i % every === 0; t.limb(q.path.filter(f), q.radii.filter(f), { layer: o.layer, moss: 0.4, blend: o.R * 0.26, sides: t.fine < 0.7 ? 5 : 9 }) }
  }
  return { path, radii }
}
const OUT = v3()
function spruce(m: Model, r: Rng, k: { near: Timber; mid: Timber; cast: Timber }) {
  const s = SIZES.spruce, t = stem([k.near, k.mid, k.cast], r, { high: s.height, R: s.trunk, top: 0.02, layer: BARK.spruce, wave: 0.12, roots: 7, reach: 1.25, flare: 0.35, k: 0.95 })
  const trunkAt = (h: number) => { let i = 0; while (i < t.path.length - 2 && t.path[i + 1]!.y < h) i++; const a = t.path[i]!, b = t.path[i + 1]!, f = clamp((h - a.y) / (b.y - a.y)); return { p: v3().copy(a).lerp(b, f), R: lerp(t.radii[i]!, t.radii[i + 1]!, f) } }
  // Dead twigs below the crown. Every old spruce has them.
  for (let i = 0; i < 34; i++) {
    const h = 1.7 + (i / 34) ** 0.8 * 7.5, { p, R } = trunkAt(h), a = r.next() * TAU, l = r.range(0.35, 1.7) * (0.6 + h * 0.06), stub = i % 3 === 2, way = wander(r, p.addScaledVector(A.set(Math.sin(a), 0, Math.cos(a)), R * 0.6), a, r.range(-0.35, 0.15), stub ? l * 0.45 : l, 5, { curl: 0.42, bend: -0.25 })
    k.near.limb(way, taper(6, stub ? 0.017 : 0.013, stub ? 0.009 : 0.0025), { layer: BARK.spruce, sides: 5, blend: 0.03, cap: stub })
    if (!stub) for (let e = 0; e < 4; e++) k.near.limb(wander(r, along(way, 0.3 + e * 0.18), a + (e % 2 ? 1 : -1) * r.range(0.5, 1.2), r.range(-0.7, 0.3), l * r.range(0.16, 0.42), 3, { curl: 0.5 }), taper(4, 0.0055, 0.0015), { layer: BARK.spruce, sides: 3 })
    if (i % 3) card(m.leaf, [way[1]!, way[3]!, way[5]!], l * 0.3, SPRAY.dead, { out: OUT.set(Math.sin(a), 0.6, Math.cos(a)).normalize(), glow: 0, flutter: 0.3, phase: r.next(), shade: 0.8 })
    else k.mid.limb([way[0]!, way[2]!, way[5]!], [0.016, 0.01, 0.004], { layer: BARK.spruce, sides: 3 })
  }
  let h = s.low - 1.2, turn = 0
  while (h < s.height - 0.5) {
    const f = clamp((h - s.low + 1.2) / (s.height - s.low + 1.2)), full = Math.min(1, 0.55 + f * 5), n = f > 0.85 ? 4 : 5
    for (let i = 0; i < n; i++) {
      turn += TAU / n + r.range(-0.3, 0.3); const l = s.crown * (1 - f) ** 0.72 * full * r.range(0.72, 1.12) + 0.28, hh = h + r.range(-0.22, 0.22), { p, R } = trunkAt(hh), dir = v3(Math.sin(turn), 0, Math.cos(turn)), rise = lerp(-0.38, 0.55, f ** 1.2), steps = 3
      // Down, then up again at the tip, as heavy limbs of a spruce go.
      const way = Array.from({ length: steps }, (_, j) => { const q = j / (steps - 1); return v3().copy(p).addScaledVector(dir, R * 0.5 + l * q).add(A.set(0, l * (rise * q - 0.42 * q * (1 - f) + 0.5 * q * q * (1 - f * 0.6)), 0)) })
      const shade = lerp(0.62, 1, f) * r.range(0.82, 1.1), phase = r.next(); OUT.copy(dir).setY(0.75).normalize()
      card(m.leaf, way, l * 0.2 + 0.07, SPRAY.roof, { fold: 0.5, out: OUT, glow: 0.22, flutter: 0.6, phase, shade }); card(m.leaf, way, (l * 0.3 + 0.12) * (1 - f * 0.6), SPRAY.curtain, { hang: true, out: OUT, glow: 0.2, flutter: 0.8, phase, shade: shade * 0.8, soft: 0.35 })
      card(m.lite, [way[0]!, way[1]!, way[2]!], l * 0.36 + 0.07, SPRAY.roof, { fold: 0.5, out: OUT, glow: 0.22, flutter: 0.6, phase, shade }); card(m.lite, [way[0]!, way[2]!], (l * 0.34 + 0.12) * (1 - f * 0.6), SPRAY.curtain, { hang: true, out: OUT, glow: 0.2, flutter: 0.8, phase, shade: shade * 0.8, soft: 0.35 })
      if (l > 0.9) for (const e of [-1, 1]) { const s0 = along(way, r.range(0.28, 0.5)), a2 = turn + e * r.range(0.45, 0.85), l2 = l * r.range(0.42, 0.62), end = v3().copy(s0).add(A.set(Math.sin(a2) * l2, -l2 * r.range(0.12, 0.42) * (1.2 - f), Math.cos(a2) * l2)); card(m.leaf, [s0, v3().copy(s0).lerp(end, 0.55).add(A.set(0, -l2 * 0.07, 0)), end], l2 * 0.26 + 0.05, SPRAY.roof, { fold: 0.45, out: OUT, glow: 0.22, flutter: 0.8, phase, shade: shade * r.range(0.8, 1.05) }) }
      if (i % 2 === 0) { const c = [way[0]!, way[2]!.clone().addScaledVector(dir, l * 0.05)]; card(m.castLeaf, c, l * 0.45 + 0.1, SPRAY.roof, { out: OUT, phase, shade: 1 }) }
      if (i % 2) k.mid.limb([way[0]!, way[1]!], [0.03 * (1 - f) + 0.006, 0.004], { layer: BARK.spruce, sides: 3 })
    }
    h += lerp(0.62, 0.36, f) * r.range(0.85, 1.15)
  }
}
/** Trees with broad leaves: limbs, branches on them, sprays on those. */
function broad(m: Model, r: Rng, k: { near: Timber; mid: Timber; cast: Timber }, t: { path: V3[]; radii: number[] }, o: { limbs: number; from: number; to: number; long: number; rise: [number, number]; layer: number; cell: number; size: number; curl: number; width: number; branches: number; glow: number; centre: number; radius: number; fork?: number }) {
  const cards: { way: V3[]; half: number; shade: number; phase: number; out: V3 }[] = []
  const leafy = (p: V3, yaw: number, size: number) => { const way = wander(r, p, yaw, r.range(-0.25, 0.25), size, 2, { curl: 0.12, bend: -0.35 }), out = v3().copy(way[1]!).setY((way[1]!.y - o.centre) * 0.8 + o.centre).sub(A.set(0, o.centre, 0)), far = clamp(out.length() / o.radius); cards.push({ way, half: size * 0.27, shade: lerp(0.45, 1.05, far ** 1.4) * r.range(0.85, 1.1), phase: r.next(), out: out.normalize().add(A.set(0, 0.35, 0)).normalize() }) }
  for (let i = 0; i < o.limbs; i++) {
    const q = i / Math.max(1, o.limbs - 1), h = lerp(o.from, o.to, q ** 0.9), T = clamp((t.path.findIndex((p) => p.y > h) - 1) / (t.path.length - 1)), lo = t.path[Math.round(T * (t.path.length - 1))]!, hi = t.path[Math.min(t.path.length - 1, Math.round(T * (t.path.length - 1)) + 1)]!, f = clamp((h - lo.y) / Math.max(0.01, hi.y - lo.y)), at = v3().copy(lo).lerp(hi, f), R = lerp(radiusAt(t.radii, T), radiusAt(t.radii, T + 1 / (t.radii.length - 1)), f), yaw = i * 2.4 + r.range(-0.4, 0.4), l = o.long * lerp(1, 0.5, q) * r.range(0.8, 1.15), rise = lerp(o.rise[0], o.rise[1], q) + r.range(-0.12, 0.12)
    const way = wander(r, at.addScaledVector(A.set(Math.sin(yaw), 0, Math.cos(yaw)), R * 0.35), yaw, rise, l, 8, { curl: o.curl, bend: -0.35 }), w = Math.min(R * 0.62, o.width * l * r.range(0.85, 1.15)), radii = way.map((_, j) => lerp(w, 0.014, (j / 8) ** 0.8) * (j === 0 ? 1.15 : 1))
    k.near.limb(way, radii, { layer: o.layer, blend: w * 0.9, sides: Math.max(6, Math.round(w * 60)) }); k.mid.limb(way.filter((_, j) => j % 2 === 0), radii.filter((_, j) => j % 2 === 0), { layer: o.layer, blend: w * 0.8, sides: w > 0.1 ? 6 : 4 }); if (w > 0.05) k.cast.limb([way[0]!, way[3]!, way[8]!], [w, w * 0.7, 0.02], { sides: 3 })
    for (let b = 0; b < o.branches; b++) {
      const u = 0.28 + (0.7 * (b + r.next() * 0.5)) / o.branches, p = along(way, u), side = b % 2 ? 1 : -1, y2 = yaw + side * r.range(0.5, 1.15), l2 = l * (1.12 - u) * r.range(0.45, 0.75) + 0.5, sub = wander(r, p, y2, r.range(-0.1, 0.5), l2, 4, { curl: o.curl, bend: -0.3 }), w2 = radiusAt(radii, u) * 0.6
      k.near.limb(sub, taper(5, w2, 0.007), { layer: o.layer, blend: w2, sides: 5 }); if (b % 2 === 0 || w2 > 0.03) k.mid.limb([sub[0]!, sub[2]!, sub[4]!], [w2, w2 * 0.55, 0.008], { layer: o.layer, sides: 3 })
      const n = Math.max(2, Math.round(l2 * 1.5)); for (let e = 0; e < n; e++) leafy(along(sub, 0.3 + (0.7 * (e + 1)) / n), y2 + (e % 2 ? 1 : -1) * r.range(0.2, 0.9), o.size * r.range(0.75, 1.2))
    }
    leafy(along(way, 0.92), yaw, o.size); leafy(along(way, 1), yaw + r.range(-0.6, 0.6), o.size)
  }
  cards.forEach((c, i) => {
    card(m.lite, c.way, c.half, o.cell, { ...c, glow: o.glow, soft: 0.55 })
    // Close by every spray is three smaller ones, each turned its own way, so that a leaf has the size of a leaf.
    const [a, , e] = c.way as [V3, V3, V3], dir = v3().copy(e).sub(a), side = v3(-dir.z, 0, dir.x)
    for (let j = 0; j < 3; j++) { const t0 = [0, 0.3, 0.52][j]!, w = [0, 1, -1][j]! * r.range(0.25, 0.5), from = along(c.way, t0), l = r.range(0.5, 0.64), to = v3().copy(from).addScaledVector(dir, l).addScaledVector(side, w * l).add(A.set(0, r.range(-0.12, 0.08) * c.half * 3, 0)); card(m.leaf, [from, v3().copy(from).lerp(to, 0.5).add(A.set(0, c.half * 0.08, 0)), to], c.half * 0.58, o.cell, { ...c, phase: r.next(), shade: c.shade * r.range(0.85, 1.12), glow: o.glow, soft: 0.5 }) }
    if (i % 2 === 0) card(m.castLeaf, [c.way[0]!, v3().copy(c.way[2]!).addScaledVector(A.copy(c.way[2]!).sub(c.way[0]!), 0.35)], c.half * 1.7, o.cell, { ...c, out: c.out }) })
}
const timbers = (m: Model) => ({ near: new Timber(m.near, 1), mid: new Timber(m.mid, 0.45), cast: new Timber(m.cast, 0.2) })
const GROW: Record<Exclude<Grows, 'fern'>, (m: Model, r: Rng, v: number) => void> = {
  spruce(m, r) { const k = timbers(m); spruce(m, r, k); k.near.build(0.03, 1); k.mid.build(0.03, 1); k.cast.build() },
  beech(m, r, v) { const k = timbers(m), t = stem([k.near, k.mid, k.cast], r, { high: 21, R: SIZES.beech.trunk, top: 0.05, layer: BARK.beech, wave: 0.28, roots: 7, reach: 1.6, flare: 0.45, k: 1.05 }); broad(m, r, k, t, { limbs: 13, from: v ? 7 : 8.5, to: 20.6, long: 5.6, rise: [0.55, 1.15], layer: BARK.beech, cell: SPRAY.beech, size: 1.75, curl: 0.16, width: 0.019, branches: 5, glow: 0.85, centre: 15, radius: 7 }); wounds(k, r, t.path, SIZES.beech.trunk, BARK.beech, 7, 6.5); k.near.build(0.05, 2); k.mid.build(0.05, 2); k.cast.build() },
  birch(m, r) { const k = timbers(m), t = stem([k.near, k.mid, k.cast], r, { high: 18, R: SIZES.birch.trunk, top: 0.02, layer: BARK.birch, wave: 0.2, roots: 5, reach: 0.7 }); broad(m, r, k, t, { limbs: 14, from: 6.5, to: 17.4, long: 2.9, rise: [0.7, 1.1], layer: BARK.birch, cell: SPRAY.birch, size: 1.3, curl: 0.16, width: 0.012, branches: 3, glow: 0.85, centre: 12, radius: 5 }); wounds(k, r, t.path, SIZES.birch.trunk, BARK.birch, 5, 6); k.near.build(0.03, 3); k.mid.build(0.03, 3); k.cast.build() },
  // Hundreds of years old: a thick trunk full of burrs, a few huge limbs that go far out.
  oak(m, r, v) {
    const k = timbers(m), R = SIZES.oak.trunk, t = stem([k.near, k.mid, k.cast], r, { high: 14.5, R, top: 0.16, layer: BARK.oak, wave: 0.5, roots: 10, reach: 3.1, flare: 0.5, k: 0.8 })
    for (let i = 0; i < 7; i++) { const a = r.next() * TAU, h = r.range(0.7, 4.6), q = v3(Math.sin(a) * R * 0.72, h, Math.cos(a) * R * 0.72), b = r.range(0.14, 0.3); for (const T of [k.near, k.mid]) T.limb([q.clone().add(v3(0, -b * 0.6, 0)), q, q.clone().add(v3(0, b * 0.7, 0))], [b * 0.5, b, b * 0.5], { inner: true, blend: 0.3 }) }
    broad(m, r, k, t, { limbs: 12, from: v ? 4.4 : 5.2, to: 14, long: 9.4, rise: [0.3, 1.15], layer: BARK.oak, cell: SPRAY.oak, size: 1.7, curl: 0.34, width: 0.032, branches: 6, glow: 0.7, centre: 12, radius: 9.5 })
    // Old dead stubs.
    for (let i = 0; i < 4; i++) { const a = r.next() * TAU, h = r.range(3, 7), q = t.path.find((p) => p.y > h)!, way = wander(r, v3(q.x + Math.sin(a) * 0.2, q.y, q.z + Math.cos(a) * 0.2), a, r.range(0.1, 0.7), r.range(1.3, 2.4), 7, { curl: 0.4 }); for (const T of [k.near, k.mid]) T.limb(way, taper(8, 0.14, 0.018, 0.8), { layer: BARK.oak, blend: 0.14, sides: T === k.near ? 10 : 6 }) }
    k.near.build(0.075, 4); k.mid.build(); k.cast.build()
  },
  youngSpruce(m, r) {
    const k = timbers(m), H = SIZES.youngSpruce.height; for (const T of [k.near, k.mid]) T.limb([v3(0, -0.1, 0), v3(0.01, H * 0.4, 0), v3(0, H, 0.01)], [0.03, 0.02, 0.004], { layer: BARK.spruce, sides: T === k.near ? 7 : 4 }); let h = 0.12
    while (h < H - 0.12) { const f = h / H, n = 8, a0 = r.next() * TAU; for (let i = 0; i < n; i++) { const a = a0 + (i / n) * TAU + r.range(-0.2, 0.2), l = SIZES.youngSpruce.crown * (1 - f) ** 0.85 * r.range(0.6, 1.15) + 0.1, dir = v3(Math.sin(a), 0, Math.cos(a)), h2 = h + r.range(-0.09, 0.09), way = [0, 0.5, 1].map((q) => v3(0, h2, 0).addScaledVector(dir, l * q).add(A.set(0, l * ((0.32 + ((i * 0.37) % 0.3)) * q + 0.3 * f * q - 0.42 * q * q), 0))); card(m.leaf, way, l * 0.27, SPRAY.tip, { fold: 0.3, out: OUT.copy(dir).setY(0.8).normalize(), glow: 0.35, flutter: 0.35, phase: r.next(), shade: lerp(0.6, 1.05, f) }); card(m.leaf, way.map((p, j) => v3().copy(p).add(A.set(0, -l * 0.05 * j, 0))), l * 0.24, SPRAY.roof, { fold: 1.5, out: OUT, glow: 0.3, flutter: 0.35, phase: r.next(), shade: lerp(0.55, 0.95, f) }); if (i % 2) card(m.castLeaf, [way[0]!, way[2]!], l * 0.4, SPRAY.tip, { out: OUT, phase: 0, shade: 1 }) } h += lerp(0.19, 0.13, f) }
    k.near.build(); k.mid.build()
  },
  youngBeech(m, r, v) {
    const k = timbers(m), H = SIZES.youngBeech.height, main = wander(r, v3(0, -0.1, 0), r.next() * TAU, 1.45, H, 6, { curl: 0.12 }), rad = taper(7, 0.026, 0.005), cell = v ? SPRAY.copper : SPRAY.beech; k.near.limb(main, rad, { layer: BARK.beech, sides: 8 }); k.mid.limb([main[0]!, main[3]!, main[6]!], [0.026, 0.016, 0.005], { layer: BARK.beech, sides: 3 })
    for (let i = 0; i < 15; i++) { const u = 0.22 + (i / 15) * 0.76, p = along(main, u), a = i * 2.4 + r.range(-0.3, 0.3), l = SIZES.youngBeech.crown * (1.25 - u) * r.range(0.6, 1.1) + 0.2, way = wander(r, p, a, r.range(0.05, 0.5), l, 3, { curl: 0.12, bend: -0.3 }); k.near.limb(way, taper(4, 0.009, 0.002), { layer: BARK.beech, sides: 4 }); const c = [way[0]!, way[2]!, way[3]!.clone().addScaledVector(A.copy(way[3]!).sub(way[2]!), 0.6)]; card(m.leaf, c, l * 0.36, cell, { out: OUT.set(Math.sin(a) * 0.4, 1, Math.cos(a) * 0.4).normalize(), glow: 0.8, flutter: 0.7, phase: r.next(), shade: lerp(0.8, 1.05, u) }); card(m.leaf, [way[1]!, along(way, 0.7), v3().copy(way[1]!).add(A.set(Math.sin(a + 0.9) * l * 0.7, -0.05, Math.cos(a + 0.9) * l * 0.7))], l * 0.26, cell, { out: OUT, glow: 0.8, flutter: 0.7, phase: r.next(), shade: 0.85 }); if (i % 2) card(m.castLeaf, [way[0]!, way[3]!], l * 0.42, cell, { out: OUT, phase: 0, shade: 1 }) }
    k.near.build(); k.mid.build()
  },
  stump(m, r, v) { const k = { ...timbers(m), mid: new Timber(m.mid, 0.69) }; stem([k.near, k.mid, k.cast], r, { high: v ? 0.62 : 0.4, R: SIZES.stump.trunk, top: SIZES.stump.trunk * 0.86, layer: v ? BARK.oak : BARK.spruce, wave: 0.12, roots: 7, reach: 0.9, flare: 0.3, cap: true }); for (const l of [...k.near.limbs, ...k.mid.limbs]) { l.moss = Math.max(l.moss, 0.12); l.flat = true } k.near.build(0.1, 6); k.mid.build(0.1, 6); k.cast.build() },
  fallen(m, r) {
    const k = timbers(m), R = SIZES.fallen.trunk, n = 26, path = Array.from({ length: n }, (_, i) => { const t = i / (n - 1); return v3(Math.sin(t * 3) * 0.14, lerp(0.62, 0.2, t ** 0.8), t * FALLEN) }), radii = path.map((_, i) => lerp(R, R * 0.58, i / (n - 1)) * (1 + 0.35 * Math.exp(-i * 0.7)))
    for (const T of [k.near, k.mid, k.cast]) { const e = T === k.near ? 1 : T === k.mid ? 2 : 6, f = (_: unknown, i: number) => i % e === 0 || i === n - 1; T.limb(path.filter(f), radii.map((x, i) => x * (1 + 0.05 * Math.sin(i * 1.7) + 0.03 * Math.sin(i * 3.9)) * (i > n - 4 ? 1 - 0.13 * (i - n + 4) : 1)).filter(f), { layer: BARK.oak, moss: 0.12, blend: 0.3, cap: true, sides: T === k.near ? 24 : T === k.mid ? 15 : 6 }) }
    for (let i = 0; i < 6; i++) { const z = 3.2 + i * 1.55 + r.range(-0.4, 0.4), a = (i % 2 ? 1 : -1) * r.range(0.6, 1.4), t = z / FALLEN, w = r.range(0.07, 0.15), way = wander(r, v3(Math.sin(a) * R * 0.3, path[Math.round(t * (n - 1))]!.y + 0.12, z), a * 0.8, r.range(0.2, 0.9), r.range(0.7, 2.8), 7, { curl: 0.42, bend: 0.2 }); for (const T of [k.near, k.mid]) T.limb(way, taper(8, w * 0.8, 0.012, 0.8), { layer: BARK.oak, moss: -0.05, blend: 0.1, sides: T === k.near ? 9 : 5 }) }
    // The plate: roots to all sides and the soil that hangs between them.
    for (let i = 0; i < 19; i++) { const a = r.next() * TAU, l = r.range(0.5, 1.9), w = 0.03 + 0.12 * r.next() ** 2.2, P = Array.from({ length: 7 }, (_, j) => { const t = j / 6, d = 0.15 + l * t; return v3(Math.sin(a + t * t * Math.sin(i * 5) * 0.5) * d, 0.62 + Math.cos(a + t * t * Math.sin(i * 5) * 0.5) * d, -0.12 - t * t * 0.25 * Math.sin(i * 7) - 0.16 * Math.sin(t * 3) + Math.sin(t * 9 + i) * 0.05) }); if (Math.cos(a) * l < -1) continue; k.near.limb(P, taper(7, w, 0.008), { layer: BARK.spruce, moss: -0.1, shade: 0.6, blend: 0.1, sides: 8 }); k.mid.limb([P[0]!, P[3]!, P[6]!], [w, w * 0.6, 0.015], { layer: BARK.oak, shade: 0.7, sides: 4 }) }
    for (let i = 0; i < 130; i++) { const a = r.next() * TAU, d = r.range(0.3, 1.55), P = wander(r, v3(Math.sin(a) * d, 0.62 + Math.cos(a) * d * 0.95, -0.18), a, r.range(-1.2, 0.8), r.range(0.15, 0.5), 3, { curl: 0.5 }); for (const p of P) p.z -= r.range(0, 0.2); k.near.limb(P, taper(4, 0.009, 0.002), { layer: BARK.oak, sides: 3, shade: 0.6 }) }
    for (let i = 0; i < 84; i++) { const a = (i / 84) * TAU + r.range(-0.1, 0.1), d = i % 2 ? r.range(0.9, 1.35) : r.range(0.2, 0.9), y = 0.62 + Math.cos(a) * d; if (y < 0.05) continue; const l = r.range(0.4, 0.95), p = v3(Math.sin(a) * d, y, -0.12), q = v3(Math.sin(a) * l * 0.55, Math.cos(a) * l * 0.4 - l * 0.35, -r.range(0.1, 0.5)); card(m.leaf, [p, v3().copy(p).addScaledVector(q, 0.55).add(A.set(0, 0.04, 0)), v3().copy(p).add(q).add(A.set(0, -0.08, 0))], l * 0.32, SPRAY.dead, { out: OUT.set(0, 0.4, -1).normalize(), glow: 0, flutter: 0.15, phase: r.next(), shade: r.range(0.35, 0.75) }) }
    k.near.build(0.11, 8); k.mid.build(0.11, 8); k.cast.build()
    for (const [S, rings, sides] of [[m.near, 18, 72], [m.mid, 9, 40], [m.cast, 1, 9]] as const) for (const face of [-1, 1]) {
      const base = S.pos.length / 3, at = (d: number, a: number, to = v3()) => { const edge = 1.32 + noise3(Math.sin(a) * 1.6, Math.cos(a) * 1.6, 3, 5) * 0.45 + noise3(Math.sin(a) * 4, Math.cos(a) * 4, 3, 6) * 0.2 + noise3(Math.sin(a) * 13, Math.cos(a) * 13, 3, 8) * 0.16, D2 = d * edge, y = 0.62 + Math.cos(a) * D2; return to.set(Math.sin(a) * D2, Math.max(-0.25, y), (face < 0 ? -0.16 : 0.12) + (noise3(Math.sin(a) * d * 3, Math.cos(a) * d * 3, 1 + face, 7) * 0.26 + noise3(Math.sin(a) * d * 8, Math.cos(a) * d * 8, 1 + face, 9) * 0.13 + noise3(Math.sin(a) * d * 19, Math.cos(a) * d * 19, 1 + face, 12) * 0.07) * (1 - d ** 4) - face * -0.1 * (1 - d * d) * (face < 0 ? 1 : 1.6)) }
      for (let j = 0; j <= rings; j++) for (let i = 0; i <= sides; i++) { const d = j / rings, a = (i / sides) * TAU, p = at(d, a), e = 0.05, q1 = at(Math.min(1, d + e), a).sub(at(Math.max(0, d - e), a)), q2 = at(Math.max(d, 0.05), a + e).sub(at(Math.max(d, 0.05), a - e)), nn = q1.cross(q2).normalize(); if (nn.z * face < 0) nn.negate(); if (!Number.isFinite(nn.x) || nn.lengthSq() < 0.5) nn.set(0, 0, face); S.vert(p, nn, p.x / 0.8, p.y / 0.8, BARK.soil, face > 0 ? 0.4 : lerp(-0.6, 0.45, clamp((d - 0.72) / 0.25)), Math.max(0, p.y), (0.6 + 0.4 * d) * (0.8 + 0.4 * r.next())) }
      const s = sides + 1; for (let j = 0; j < rings; j++) for (let i = 0; i < sides; i++) if (face < 0) S.quad(base + j * s + i, base + j * s + i + 1, base + (j + 1) * s + i + 1, base + (j + 1) * s + i); else S.quad(base + j * s + i, base + (j + 1) * s + i, base + (j + 1) * s + i + 1, base + j * s + i + 1)
    }
  },
  log(m, r, v) { const k = timbers(m), R = SIZES.log.trunk, n = 17, path = Array.from({ length: n }, (_, i) => v3(Math.sin(i * 0.35 + v) * 0.08, R * 0.55, (i / (n - 1) - 0.5) * LOG)); /* old bark with holes in it */ for (const T of [k.near, k.mid, k.cast]) { const f = (_: unknown, i: number) => T === k.near || i % 4 === 0; T.limb(path.filter(f), taper(n, R, R * 0.62).map((x, i) => x * (1 + 0.05 * Math.sin(i * 1.9 + v) + 0.035 * Math.sin(i * 4.3))).filter(f), { layer: v ? BARK.spruce : BARK.oak, moss: -0.2, blend: 0.08, cap: true, both: true, flat: true, sides: T === k.near ? 22 : T === k.mid ? 14 : 7 }) } for (let i = 0; i < 5; i++) { const z = r.range(-1.6, 2), a = r.range(-1.3, 1.3), l = i % 3 ? r.range(0.06, 0.2) : r.range(0.5, 1), w = r.range(0.016, 0.03), way = wander(r, v3(Math.sin(a) * R * 0.4, R * 0.8, z), a, r.range(0.3, 1), l + 0.1, 7, { curl: 0.45 }), o = { layer: v ? BARK.spruce : BARK.oak, moss: -0.2, blend: 0.03, sides: 8 }
    k.near.limb(way, taper(8, w, i % 3 ? w * 0.75 : 0.005), { ...o, cap: i % 3 > 0 }); if (i % 3 === 0) for (let e = 0; e < 4; e++) k.near.limb(wander(r, along(way, 0.35 + e * 0.17), a + (e % 2 ? 1 : -1) * r.range(0.5, 1), r.range(-0.2, 0.7), l * r.range(0.2, 0.45), 4, { curl: 0.5 }), taper(5, w * 0.4, 0.002), { ...o, blend: 0, sides: 4 }) } k.near.build(0.075, 11); k.mid.build(0.075, 11); k.cast.build() },
  boulder(m, r, v) {
    const cuts = Array.from({ length: 9 }, () => ({ n: v3(r.range(-1, 1), r.range(-0.35, 1), r.range(-1, 1)).normalize(), d: r.range(0.62, 0.95) })), W = v3(r.range(0.85, 1.35), r.range(0.62, 0.9), r.range(0.8, 1.1)), R = SIZES.boulder.trunk
    const surface = (d: V3) => { let k = 1.05; for (const c of cuts) { const q = c.n.dot(d); if (q > 0) { const e = c.d / q, h = clamp(0.5 + (0.5 * (k - e)) / 0.14); k = lerp(k, e, h) - 0.14 * h * (1 - h) } } k += noise3(d.x * 1.7, d.y * 1.7, d.z * 1.7, v + 3) * 0.12 + noise3(d.x * 4.5, d.y * 4.5, d.z * 4.5, v + 4) * 0.055 + noise3(d.x * 11, d.y * 11, d.z * 11, v + 9) * 0.02; return v3().copy(d).multiplyScalar(k * R).multiply(W).add(A.set(0, R * 0.22, 0)) }
    for (const [S, n] of [[m.near, 26], [m.mid, 10], [m.cast, 6]] as const) { const base = S.pos.length / 3, rows = Math.round(n * 0.6); for (let j = 0; j <= rows; j++) for (let i = 0; i <= n; i++) { const b = (j / rows) * Math.PI, a = (i / n) * TAU, at = (b1: number, a1: number) => surface(v3(Math.sin(b1) * Math.sin(a1), Math.cos(b1), Math.sin(b1) * Math.cos(a1))), p = at(b, a), e = 0.03, bb = clamp(b, 0.04, Math.PI - 0.04), nn = at(bb + e, a).sub(at(bb - e, a)).cross(at(bb, a + e).sub(at(bb, a - e))).normalize(); if (nn.dot(C.set(Math.sin(b) * Math.sin(a), Math.cos(b), Math.sin(b) * Math.cos(a))) < 0) nn.negate(); S.vert(p, nn, i / n * 3, j / rows * 1.4, BARK.rock, 0.28, Math.max(0, p.y), 1) } const s = n + 1; for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) S.quad(base + j * s + i, base + (j + 1) * s + i, base + (j + 1) * s + i + 1, base + j * s + i + 1) }
  },
  snag(m, r) { const k = timbers(m), t = stem([k.near, k.mid, k.cast], r, { high: SIZES.snag.height, R: SIZES.snag.trunk, top: 0.13, layer: BARK.wood, wave: 0.25, roots: 6, reach: 1, cap: true }); for (let i = 0; i < 12; i++) { const h = r.range(2, 8.4), p = t.path.find((q) => q.y > h)!, a = r.next() * TAU, way = wander(r, v3(p.x, h, p.z), a, r.range(-0.2, 0.5), r.range(0.4, 1.7), 4, { curl: 0.2 }); k.near.limb(way, taper(5, 0.045, 0.008), { layer: BARK.wood, blend: 0.05, sides: 6 }); if (i % 2) k.mid.limb([way[0]!, way[4]!], [0.04, 0.01], { layer: BARK.wood, sides: 3 }) } k.near.build(0.03, 12); k.mid.build(); k.cast.build() },
}
/** Different ones of each kind. */
const MANY: Record<keyof typeof GROW, number> = { spruce: 2, beech: 2, birch: 1, oak: 2, youngSpruce: 1, youngBeech: 2, stump: 2, fallen: 1, log: 2, boulder: 3, snag: 1 }
const models = new Map<string, Model>()
export const modelOf = (kind: keyof typeof GROW, v: number) => { const key = kind + v; let m = models.get(key); if (!m) { m = empty(); GROW[kind](m, new Rng(v * 977 + kind.length * 131 + 23), v); models.set(key, m) } return m }

// ---- Shaders ----------------------------------------------------------------

export { press }
const PART = /* glsl */ `
  #ifdef LOW
  if (distance(root.xz, uPressAt.xy) < uPressAt.z) for (int i = 0; i < 12; i++) {
    vec4 q = uPress[i]; if (q.w < .01) continue; vec2 r0 = root.xz - q.xy, e = r0 + p.xz; float d0 = length(r0), d = length(e), up = smoothstep(0., .3, high);
    float lean = q.w * (1. - smoothstep(q.z * .3, q.z * 2.4, d0)), hit = q.w * (1. - smoothstep(q.z * .35, q.z * 1.25, d));
    p.xz += r0 / max(d0, .08) * lean * high * .75 + e / max(d, .04) * hit * q.z * .7 * up; p.y -= high * (lean * .34 + hit * .22);
  }
  #endif`
const DITHER = `fract(52.9829189 * fract(dot(gl_FragCoord.xy + ${TICK}, vec2(.06711056, .00583715))))`
/** No tree stands like a post: each leans up to four degrees its own way and its trunk is a little bent. */
const LEAN = /* glsl */ `
vec2 leanOf(vec3 root, float y){ vec3 h = fract(sin(vec3(dot(root.xz, vec2(12.99, 78.23)), dot(root.xz, vec2(39.35, 11.13)), dot(root.xz, vec2(73.16, 52.24)))) * 43758.5453); float a = h.x * 6.2832, b = h.z * 6.2832, on = smoothstep(.5, 4., y); return vec2(sin(a), cos(a)) * y * .070 * h.y * h.y + vec2(sin(b), cos(b)) * (.05 + .16 * h.x) * sin(y * (.24 + .16 * h.y) + h.z * 9.) * on; }`
export const VERT = /* glsl */ `
#include <common>
attribute vec4 aMore; attribute vec3 iMore; attribute float aYoung; varying float vGone; uniform highp sampler2D tHeight; uniform vec4 uGrid; uniform vec3 uEye, uWind; uniform float uTime, uHug;
#ifdef LOW
uniform vec4 uPress[12], uPressAt;
#endif
varying vec4 vMore; varying vec3 vMine, vWorld, vWorldN; varying float vFar, vHigh; varying vec2 vU;
${LEAN}
${LAND_AT}`
/** Fine leaves far away: how much of a dot they cover, shared out over the pictures that a steady lens lays over each other. */
const COVER = (a: string, lod: string) => `{ float thin = smoothstep(.6, 1.4, ${lod}) * step(1e-9, abs(projectionMatrix[2].x) + abs(projectionMatrix[2].y)); if (thin > 0.) { float die = fract(52.9829189 * fract(dot(gl_FragCoord.yx + 47. + ${TICK}.yx, vec2(.06711056, .00583715)))); ${a} = mix(${a}, step(die * .94 + .03, ${a}), thin); } }`
/** Leaves and wood move by the same rule, so sprays stay on their twigs. */
export const POS = (leaf: boolean) => /* glsl */ `
vec3 transformed;
{
  mat3 im = mat3(instanceMatrix); vec3 root = instanceMatrix[3].xyz, p = im * position; float k2 = dot(im[0], im[0]), high = max(p.y, 0.); vFar = distance(root, uEye); vMine = iMore; vMore = aMore; vHigh = p.y; vU = uv;
  #ifndef LOW
  p.xz += leanOf(root, high);
  #endif
  if (uHug > 0.) { vec3 N; p.y += (groundAt(root.xz + p.xz, N) - root.y) * smoothstep(uHug, uHug * .15, position.y); }
  float gust = uWind.z * (.55 + .45 * sin(uTime * .6 + dot(root.xz, vec2(.05, .037)))), out1 = length(p.xz); vec2 d = normalize(uWind.xy + 1e-4);
  p.xz += d * high * high * .00042 * gust * (1. + .5 * sin(uTime * 1.35 + root.x * .7 + root.z)); p.y += sin(uTime * 1.5 + root.x + p.x * .3 + p.z * .27 + high * .4) * out1 * .0062 * gust;
  ${leaf ? 'float a = uTime * (1.8 + aMore.z) + aMore.z * 40.; p += vec3(sin(a), cos(a * 1.31) * .8, sin(a * .87)) * aMore.y * .018 * gust + vec3(sin(uTime * 6.3 + p.y * 7. + aMore.z * 90.), sin(uTime * 7.7 + p.x * 9.), sin(uTime * 6.9 + p.z * 8.)) * aMore.y * .005 * gust;' : ''}
  ${leaf ? PART : ''}
  if (uHug > 0.) { vec3 N; vHigh = root.y + p.y - groundAt(root.xz + p.xz, N); } vWorld = root + p; transformed = p * im / k2;
  // A young tree beside the camera is gone before its twigs brush through the picture. aYoung is 0 where a shape has none.
  vGone = aYoung > .5 ? smoothstep(1.5, 3.1, distance(root.xz, uEye.xz)) * smoothstep(.7, 1.9, distance(vWorld, uEye)) : 1.;
}`
const FADE = `{ float n = ${DITHER}; if (n > smoothstep(uFade.x, uFade.y, vFar) || n < smoothstep(uFade.z, uFade.w, vFar)) discard; }`, NEAR = `if (vGone < .995 && ${DITHER} >= vGone) discard;`
const VARY = DICE + 'varying vec4 vMore; varying vec3 vMine, vWorld, vWorldN; varying float vFar, vHigh, vGone; varying vec2 vU; uniform vec4 uFade; uniform vec3 uEye;'
/** Moss sits on what faces up, on the side that never sees the sun, and low down. up: the way the surface faces. */
export const MOSS = /* glsl */ `
uniform mediump sampler2DArray tFC, tFM; uniform sampler2D tMacro; uniform vec3 uShady;
float msH(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float msN(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(msH(i), msH(i + vec3(1., 0., 0.)), f.x), mix(msH(i + vec3(0., 1., 0.)), msH(i + vec3(1., 1., 0.)), f.x), f.y), mix(mix(msH(i + vec3(0., 0., 1.)), msH(i + vec3(1., 0., 1.)), f.x), mix(msH(i + vec3(0., 1., 1.)), msH(i + 1.), f.x), f.y), f.z); }
float mossAt(vec3 up, float bias, float high, float rise, vec3 p){
  float n = msN(p * vec3(1.9, 1.2, 1.9)) * .55 + msN(p * vec3(6.5, 4., 6.5)) * .3 + msN(p * 21.) * .15 - .5;
  return smoothstep(.34, .84, up.y * .55 + dot(up, uShady) * .3 + .52 * exp(-max(high, 0.) * .85) + bias + n * 1.05 - rise * .1 - .14);
}
/** Colour, and in s the slope as a push of the normal. */
vec4 mossSkin(vec3 p, vec3 n, float dist, out vec3 push){
  vec3 w = pow(abs(n), vec3(5.)); w /= w.x + w.y + w.z; vec4 c = vec4(0.); push = vec3(0.); vec3 dx = dFdx(p) * .85, dy = dFdy(p) * .85; vec3 q = p * .85;
  if (w.y > .1) { c += textureGrad(tFC, vec3(q.xz, 2.), dx.xz, dy.xz) * w.y; vec2 s = textureGrad(tFM, vec3(q.xz, 2.), dx.xz, dy.xz).xy * 2. - 1.; push += vec3(s.x, 0., s.y) * w.y; }
  if (w.x > .1) { c += textureGrad(tFC, vec3(q.zy, 2.), dx.zy, dy.zy) * w.x; vec2 s = textureGrad(tFM, vec3(q.zy, 2.), dx.zy, dy.zy).xy * 2. - 1.; push += vec3(0., s.y, s.x) * w.x; }
  if (w.z > .1) { c += textureGrad(tFC, vec3(q.xy, 2.), dx.xy, dy.xy) * w.z; vec2 s = textureGrad(tFM, vec3(q.xy, 2.), dx.xy, dy.xy).xy * 2. - 1.; push += vec3(s, 0.) * w.z; }
  if (dist < 5.) { vec3 f = q * 4.7, fx = dx * 4.7, fy = dy * 4.7; vec4 s = w.y > .45 ? textureGrad(tFC, vec3(f.xz, 2.), fx.xz, fy.xz) : w.x > w.z ? textureGrad(tFC, vec3(f.zy, 2.), fx.zy, fy.zy) : textureGrad(tFC, vec3(f.xy, 2.), fx.xy, fy.xy); float near = smoothstep(5., 1.5, dist), g = dot(s.rgb, vec3(.3, .6, .1)) / max(dot(c.rgb, vec3(.3, .6, .1)), .008); c.rgb *= mix(1., clamp(.35 + .65 * g, .3, 1.9), near); c.a *= mix(1., .55 + .5 * s.a, near); push *= 1. + .5 * near; }
  c.rgb *= (1.05 + .6 * texture2D(tMacro, p.xz / 3.1 + p.y * .2).r) * mix(vec3(1.05, 1., .8), vec3(1.75, 1.6, .85), smoothstep(-.1, .9, n.y)); return c;
}`
const WOOD = /* glsl */ `
vec3 wN = normalize(vWorldN); float wR = .9, wAo = 1., wShine = abs(vMore.x - 5.) < .5 ? 0. : 1.;
{
  float row = floor(vMore.x + .5), dist = distance(vWorld, uEye); vec3 at = vec3(vU + (row > 6.5 ? vec2(0.) : vMine.z * vec2(3.7, 1.3)), row); vec4 b = texture(tBC, at), m = texture(tBM, at); vec3 c = b.rgb;
  // The bark's own grid, from how its picture lies on the screen.
  vec3 px = dFdx(vWorld), py = dFdy(vWorld), rx = cross(py, wN), ry = cross(wN, px); vec2 ux = dFdx(vU), uy = dFdy(vU); vec3 T = rx * ux.x + ry * uy.x, Bt = rx * ux.y + ry * uy.y; float big = inversesqrt(max(max(dot(T, T), dot(Bt, Bt)), 1e-20)); vec2 s = (m.xy * 2. - 1.) * 1.5; vec3 bump = (T * s.x + Bt * s.y) * big;
  float rise = b.a, shady = dot(wN, uShady);
  c = mix(c, c * vec3(.62, .82, .42), clamp(shady * .4 + .35 + (texture2D(tMacro, vWorld.zy / 2.3 + vWorld.x * .1).r - .5) * 1.2 - vHigh * .03, 0., 1.) * .75 * step(row, 4.5));
  float moss = mossAt(wN, vMore.y * 1.1 + vMine.y * .24 - (row == 3. ? .28 : 0.) - (row == 1. ? .06 : 0.), vHigh, rise, vWorld); wR = m.z; wAo = m.w;
  if (moss > .01) { vec3 push; vec4 g = mossSkin(vWorld, wN, dist, push); c = mix(c, c * vec3(.7, .85, .42), min(1., moss * 2.5)); float k = smoothstep(.2, .62, moss * 1.3 + ((1. - rise) * .5 - .3 + (g.a - .7) * .5) * (1. - moss * .6)); c = mix(c, g.rgb * mix(vec3(.60, .54, .62), vec3(.50, .47, .46), step(.5, 1. - vMine.x)), k); bump = mix(bump, push * .9, k); wR = mix(wR, .95, k); wAo = mix(wAo, g.a, k); }
  wN = normalize(wN + bump * mix(1., .6, smoothstep(6., 40., dist)));
  c *= mix(.6, 1., smoothstep(-.02, .1, vHigh)); diffuseColor.rgb = c * vMore.w * mix(.75, 1., wAo) * (.86 + .28 * vMine.z); wAo *= mix(.65, 1., smoothstep(0., .3, vHigh)) * vMore.w;
}`
/** Every tree is a little further into autumn than its neighbour, or less. */
const TINT = 'c *= mix(vec3(1.), mix(vec3(.62, .9, .75), vec3(1.25, .82, .6), vMine.x), leaf * .75); c = mix(c, c * mix(vec3(.8, .92, 1.1), vec3(1.2, 1.1, .8), vMine.x), (1. - leaf) * .6);'
const LEAVES = (tint = TINT) => /* glsl */ `
float lod; vec4 lm;
{
  vec2 d = fwidth(vU) * uSize; lod = log2(max(max(d.x, d.y), 1.)); vec4 t = texture2D(tSC, vU); lm = texture2D(tSM, vU) / max(t.a, .04); float a = t.a * (1. + lod * .24); { float b = min(1., t.a * 1.12); ${COVER('b', 'lod')} a = mix(a, b, smoothstep(.6, 1.4, lod) * step(1e-9, abs(projectionMatrix[2].x) + abs(projectionMatrix[2].y))); } if (a < .2) discard;
  if (${DITHER} > smoothstep(.45, 1.7, distance(vWorld, uEye))) discard;
  vec3 c = t.rgb / max(t.a, .04); float g = dot(c, vec3(.3, .6, .1)), leaf = step(.3, vMore.x);
  ${tint}
  diffuseColor = vec4(c * (.35 + .65 * vMore.w) * (.88 + .24 * vMore.z), a);
}`
/** The sky shines through leaves as well. */
const THROUGH = /* glsl */ `
#if defined(ENVMAP_TYPE_PMREM) && defined(USE_ENVMAP)
reflectedLight.indirectDiffuse += rlLight(rlH, -rlN) * rlK * diffuseColor.rgb * vec3(.95, 1.05, .5) * uGlowOf * 1.1;
#endif
reflectedLight.indirectDiffuse *= .4 + .6 * min(1., vMore.w); reflectedLight.indirectSpecular *= .3 * vMore.w;`

// ---- Pictures for far away --------------------------------------------------

const VIEWS = 8, FAR: (keyof typeof GROW)[] = ['spruce', 'beech', 'oak', 'birch']
/** Half the width and height in metres of the picture of each kind. */
const FRAME: Record<string, [number, number]> = { spruce: [3.9, 15.3], beech: [6.6, 13.4], oak: [10.2, 12.2], birch: [4.6, 10.4] }
export const farTiles = { tPic: { value: null as THREE.Texture | null }, tNor: { value: null as THREE.Texture | null } }
let farC: THREE.WebGLArrayRenderTarget | null = null, farN: THREE.WebGLArrayRenderTarget | null = null
const PIC_VERT = /* glsl */ `in vec4 aMore; out vec2 vU; out vec3 vN, vAt; out vec4 vMore; void main(){ vU = uv; vN = normal; vMore = aMore; vAt = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`
function shootFar(gl: GL, w: number) {
  const h = w / 2, rt = new THREE.WebGLRenderTarget(w * 2, h * 2, { count: 2, samples: 0, minFilter: THREE.LinearFilter }); rt.textures[0]!.colorSpace = THREE.SRGBColorSpace
  const mk = (srgb: boolean) => new THREE.WebGLArrayRenderTarget(w, h, FAR.length, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace }); farC?.dispose(); farN?.dispose(); farC = mk(true); farN = mk(false)
  const mat = (leaf: boolean, R: number) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide, toneMapped: false, uniforms: { ...barkTiles, ...sprayTiles, uR: { value: R } }, vertexShader: PIC_VERT, fragmentShader: /* glsl */ `precision highp sampler2DArray; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; in vec2 vU; in vec3 vN, vAt; in vec4 vMore; uniform mediump sampler2DArray tBC; uniform sampler2D tSC; uniform float uR; ${LEAF}
    void main(){ vec3 c; ${leaf ? 'vec4 t = texture(tSC, vU); if (t.a < .06 + .7 * lfH(gl_FragCoord.xy + floor(vMore.z * 977.))) discard; c = t.rgb / max(t.a, .04) * (.35 + .65 * vMore.w) * (.88 + .24 * vMore.z);' : 'c = texture(tBC, vec3(vU, floor(vMore.x + .5))).rgb * vMore.w; c = mix(c, c * vec3(.62, .82, .42), .2);'} o0 = vec4(c, 1.); o1 = vec4(normalize(vN) * .5 + .5, 1.); }` })
  const before = gl.getRenderTarget(), auto = gl.autoClear, tone = gl.toneMapping, col = gl.getClearColor(new THREE.Color()), al = gl.getClearAlpha(); gl.autoClear = false; gl.toneMapping = THREE.NoToneMapping
  FAR.forEach((kind, i) => {
    const m = modelOf(kind, 0), s = new THREE.Scene(), g = [m.mid.geometry(), m.leaf.geometry()], ms = [mat(false, 1), mat(true, 1)], [fw, fh] = FRAME[kind]!, cam = new THREE.OrthographicCamera(-fw, fw, fh, -fh, 1, 80); g.forEach((q, j) => { const x = new THREE.Mesh(q, ms[j]); x.frustumCulled = false; s.add(x) })
    rt.scissorTest = false; rt.viewport.set(0, 0, w * 2, h * 2); gl.setRenderTarget(rt); gl.setClearColor('#000000', 0); gl.clear()
    for (let v = 0; v < VIEWS; v++) { const a = (v / VIEWS) * TAU, cy = fh - 0.6, W = (w * 2) / VIEWS; cam.position.set(Math.sin(a) * 40, cy, Math.cos(a) * 40); cam.lookAt(0, cy, 0); cam.updateMatrixWorld(); rt.viewport.set(v * W, 0, W, h * 2); gl.setRenderTarget(rt); gl.render(s, cam) }
    rt.viewport.set(0, 0, w * 2, h * 2); gl.setRenderTarget(before)
    drawInto(farC!, 'uniform sampler2D t; void main(){ o = texture(t, vUv); }', { t: { value: rt.textures[0]! } }, i); drawInto(farN!, 'uniform sampler2D t; void main(){ o = texture(t, vUv); }', { t: { value: rt.textures[1]! } }, i)
    for (const q of g) q.dispose(); for (const q of ms) later(q)
  })
  gl.setRenderTarget(before); gl.autoClear = auto; gl.toneMapping = tone; gl.setClearColor(col, al); rt.dispose(); farTiles.tPic.value = farC.texture; farTiles.tNor.value = farN.texture
}
const asked = new WeakSet<GL>()
export function grovePictures(ctx: Ctx) {
  const gl = glOf(ctx); if (plain.on || asked.has(gl)) return; asked.add(gl)
  onBake(() => {
    const q = ctx.renderer.quality, px = q === 2 ? 1024 : 512, make = (srgb: boolean) => new THREE.WebGLArrayRenderTarget(px, px, BARKS, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace, anisotropy: 8 })
    barkC?.dispose(); barkM?.dispose(); barkC = make(true); barkM = make(false); const kind = { value: 0 }, high = new THREE.WebGLRenderTarget(px, px, { depthBuffer: false, type: THREE.HalfFloatType, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping })
    for (let k = 0; k < BARKS; k++) { kind.value = k; drawInto(high, BARK_SHOT, { uKind: kind }); const u = { uKind: kind, t: { value: high.texture } }; drawInto(barkC, `#define COLOR\n${BARK_SKIN}`, u, k); drawInto(barkM, BARK_SKIN, u, k) }
    high.dispose()
    barkTiles.tBC.value = barkC.texture; barkTiles.tBM.value = barkM.texture; shootSprays(gl, q === 0 ? 1024 : 2048); shootFar(gl, q === 2 ? 2048 : 1024)
  })
}

// ---- Materials --------------------------------------------------------------


export interface Lit { shady: { value: THREE.Vector3 } }
export const shady = { value: v3(0, 0, -1) }
type Fade = THREE.Vector4
export function woodMaterial(lies: Lies, fade: Fade, hug: number, depth = false) {
  const m = depth ? new THREE.MeshDepthMaterial() : new THREE.MeshStandardMaterial({ roughness: 0.9 })
  // The low sun throws a tree's own boughs onto its trunk: wide and soft there, not a row of dark bands. As many looks into the shadow as before.
  if (!depth) m.defines = { ...m.defines, RL_WIDE: '3.5' }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, lies, barkTiles, floorTiles, { uFade: { value: fade }, uHug: { value: hug }, uShady: shady })
    s.vertexShader = s.vertexShader.replace('#include <common>', VERT).replace('#include <begin_vertex>', POS(false))
    if (depth) return
    s.vertexShader = s.vertexShader.replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\nvWorldN = normalize(mat3(instanceMatrix) * objectNormal);')
    if (plain.on) return
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${VARY} uniform mediump sampler2DArray tBC, tBM;\n${MOSS}`).replace('#include <map_fragment>', `${FADE}\n${NEAR}\n${WOOD}`).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = wR;').replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(wN, 0.)).xyz);').replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= wAo; reflectedLight.indirectSpecular *= wAo * .3 * wShine; reflectedLight.directSpecular *= .5 * wShine;')
  }
  m.customProgramCacheKey = () => `wildwood${depth}`; return m
}
export function leafMaterial(lies: Lies, fade: Fade, hug: number, depth = false, o: { tiles?: { tSC: { value: THREE.Texture | null }; tSM: { value: THREE.Texture | null } }; size?: number; /** GLSL that colours c by the plant's own numbers. */ tint?: string; key?: string; /** Gives way to legs. */ low?: boolean } = {}) {
  const m = depth ? new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }) : new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.62, alphaTest: 0.4, alphaToCoverage: true })
  if (o.low) m.defines = { ...m.defines, LOW: '' }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, press, lies, o.tiles ?? sprayTiles, { uFade: { value: fade }, uHug: { value: hug }, uSize: { value: o.size ?? 2048 }, uGlow: { value: 1 } })
    s.vertexShader = s.vertexShader.replace('#include <common>', VERT).replace('#include <begin_vertex>', POS(true))
    if (depth) { s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vU; uniform sampler2D tSC;').replace('#include <map_fragment>', 'if (texture2D(tSC, vU).a < .38) discard;'); return }
    s.vertexShader = s.vertexShader.replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\nvWorldN = normalize(mat3(instanceMatrix) * objectNormal);')
    if (plain.on) return
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${VARY} uniform sampler2D tSC, tSM; uniform float uSize;`).replace('#include <map_fragment>', `${FADE}\n${NEAR}\n${LEAVES(o.tint)}`)
      .replace('#include <normal_fragment_begin>', /* glsl */ `vec3 normal = normalize(vNormal); { vec3 e = normalize(vViewPosition); vec3 px = dFdx(vViewPosition), py = dFdy(vViewPosition); vec2 ux = dFdx(vU), uy = dFdy(vU); vec3 rx = cross(py, normal), ry = cross(normal, px), T = rx * ux.x + ry * uy.x, B = rx * ux.y + ry * uy.y; float k = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20)); vec2 s = clamp(lm.xy * 2. - 1., -1., 1.); normal = normalize(normal - (T * s.x + B * s.y) * k * .75 / (1. + lod * .5)); } vec3 nonPerturbedNormal = normalize(vNormal);`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${LEAF_LIGHT.replace('* uGlow *', '* vMore.x *')}`).replace('#include <aomap_fragment>', THROUGH.replace('uGlowOf', 'vMore.x'))
  }
  m.customProgramCacheKey = () => `wildleaf${depth}${o.key ?? ''}`; if (!depth) share(m); return m
}
const BULGE = 'vec3 rlCrown = vec3(0.);\n#define RL_LAND_AT(p) (p + rlCrown)'
function farMaterial(lies: Lies, fade: Fade) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, alphaTest: 0.4, alphaToCoverage: true })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, lies, farTiles, { uFade: { value: fade }, uFrame: { value: FAR.map((k) => new THREE.Vector4(...FRAME[k]!, k === 'spruce' ? 0.2 : 0.7, SIZES[k].crown)) }, uGlow: { value: 1 } })
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec3 iMore; attribute float iRow; uniform vec3 uEye; uniform vec4 uFrame[${FAR.length}]; varying float vFar, vMix, vRow, vGlow, vCrown; varying vec4 vPic; varying vec2 vTurn; varying vec3 vMine;\n${LEAN}`).replace('#include <begin_vertex>', /* glsl */ `
      vec3 root = instanceMatrix[3].xyz; float sx = length(instanceMatrix[0].xyz); int row = int(iRow + .5); vec4 f = uFrame[row]; vec2 to = normalize(uEye.xz - root.xz + 1e-3); vFar = distance(root, uEye); vMine = iMore; vRow = iRow; vGlow = f.z; vCrown = f.w * sx;
      vec2 ax = instanceMatrix[0].xz / sx, az = instanceMatrix[2].xz / sx, loc = vec2(dot(to, ax), dot(to, az)); float a = atan(loc.x, loc.y) / 6.2831853 * ${VIEWS}. + ${VIEWS}., i = floor(a); vMix = a - i;
      vec3 transformed = vec3(loc.y * position.x * f.x, f.y - .6 + position.y * f.y, -loc.x * position.x * f.x); { vec2 b = leanOf(root, max(transformed.y, 0.) * sx) / sx; transformed.xz += vec2(dot(b, ax), dot(b, az)); } vec2 q = position.xy * .5 + .5; q.x = clamp(q.x, .01, .99); vPic = vec4((mod(i, ${VIEWS}.) + q.x) / ${VIEWS}., q.y, (mod(i + 1., ${VIEWS}.) + q.x) / ${VIEWS}., 0.); vTurn = ax;`)
    if (plain.on) return
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${DICE}${BULGE}\nvarying float vFar, vMix, vRow, vGlow, vCrown; varying vec4 vPic; varying vec2 vTurn; varying vec3 vMine; uniform vec4 uFade; uniform mediump sampler2DArray tPic, tNor;`)
      .replace('#include <map_fragment>', `${FADE}\nfloat pickB = smoothstep(.15, .85, vMix); vec2 pu = vPic.xy, pd = fwidth(vPic.xy) * vec2(textureSize(tPic, 0).xy); float lod = clamp(log2(max(pd.x, pd.y)), 0., 3.); vec4 pic = mix(textureLod(tPic, vec3(pu, vRow), lod), textureLod(tPic, vec3(vPic.zy, vRow), lod), pickB); vec3 pc = pic.rgb / max(pic.a, .05); float broad = step(.4, vGlow) * smoothstep(.25, .45, pu.y); pc *= mix(mix(vec3(1.), mix(vec3(.8, .92, 1.1), vec3(1.2, 1.1, .8), vMine.x), .6 * step(vGlow, .4)), mix(vec3(.62, .9, .75), vec3(1.25, .82, .6), vMine.x), broad * .75); diffuseColor.rgb = pc * mix(vec3(.93), vec3(.8, .8, .88), step(vGlow, .4) * smoothstep(.22, .4, pu.y)); diffuseColor.a = pic.a * (1.05 + lod * .1); { float b = min(1., pic.a * 1.1), d1 = lod + .7; ${COVER('b', 'd1')} diffuseColor.a = mix(diffuseColor.a, b, smoothstep(.6, 1.4, d1) * step(1e-9, abs(projectionMatrix[2].x) + abs(projectionMatrix[2].y))); }`)
      .replace('#include <normal_fragment_begin>', 'vec4 pn = mix(textureLod(tNor, vec3(pu, vRow), lod), textureLod(tNor, vec3(vPic.zy, vRow), lod), pickB); vec3 ln = pn.xyz / max(pn.a, .05) * 2. - 1.; vec3 wn = vec3(ln.x * vTurn.x - ln.z * vTurn.y, ln.y, ln.x * vTurn.y + ln.z * vTurn.x); vec3 normal = normalize((viewMatrix * vec4(wn, 0.)).xyz); vec3 nonPerturbedNormal = normal; rlCrown = wn * vCrown * smoothstep(.2, .35, pu.y);')
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${LEAF_LIGHT.replace('* uGlow *', '* vGlow *')}`).replace('#include <aomap_fragment>', 'reflectedLight.indirectSpecular *= .1; reflectedLight.indirectDiffuse *= .8;')
  }
  m.customProgramCacheKey = () => 'wildfar'; share(m); return m
}

// ---- The wood ---------------------------------------------------------------

/** Metres where the finest and the middle version end. angle: of the view, a glass sees further. */
const RANGES = (q: number, angle: number): [number, number] => [[6, 9, 12][q]!, reach.mid || (angle < 20 ? 80 : [22, 34, 58][q]!)]
/** For tests: metres where trees become pictures, 0 for the normal distance. */
export const reach = { mid: 0 }
const EYE = v3(), FWD = v3(), SUN = v3()
/** One geometry for a list of plants that changes with the view. */
export class Batch {
  readonly mesh: THREE.InstancedMesh; readonly more: THREE.InstancedBufferAttribute; n = 0
  constructor(g: THREE.BufferGeometry, m: THREE.Material, readonly max: number, extra?: Record<string, THREE.InstancedBufferAttribute>) { g.setAttribute('iMore', (this.more = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3))); for (const k in extra) g.setAttribute(k, extra[k]!); this.mesh = new THREE.InstancedMesh(g, m, max); this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.userData.noBounce = true; this.more.setUsage(THREE.DynamicDrawUsage); this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage) }
  add(M: Float32Array, E: Float32Array, i: number) { const n = this.n; if (n >= this.max) return -1; (this.mesh.instanceMatrix.array as Float32Array).set(M.subarray(i * 16, i * 16 + 16), n * 16); (this.more.array as Float32Array).set(E.subarray(i * 3, i * 3 + 3), n * 3); return this.n++ }
  done(shown = true) { const { mesh, more, n } = this; if (shown) { mesh.count = n; mesh.visible = n > 0 } if (n) for (const [a, k] of [[mesh.instanceMatrix, 16], [more, 3]] as const) { a.clearUpdateRanges(); a.addUpdateRange(0, n * k); a.needsUpdate = true } }
}
/** Draws only into the shadow of the sun. */
export function onlyShadow(b: Batch, depth: THREE.Material) { const x = b.mesh; x.castShadow = true; x.receiveShadow = false; x.customDepthMaterial = depth; x.onBeforeShadow = () => { x.count = b.n }; x.onAfterShadow = () => { x.count = 0 }; return b }
interface Kindred { near?: Batch; mid?: Batch; leaf?: Batch; lite?: Batch; cast?: Batch; castLeaf?: Batch; small: boolean }
export const placed = (list: readonly Growing[], sink: (p: Growing) => number = () => 0) => {
  const M = new Float32Array(list.length * 16), E = new Float32Array(list.length * 3), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = v3(), p = v3(), up = v3(0, 1, 0)
  list.forEach((g, i) => { m.compose(p.set(g.x, g.y - sink(g), g.z), q.setFromAxisAngle(up, g.turn), s.setScalar(g.size)).toArray(M, i * 16); E[i * 3] = g.age; E[i * 3 + 1] = (g.variant / 7) * 2 - 0.6; E[i * 3 + 2] = (g.x * 7.13 + g.z * 3.77) % 1 }); return { M, E }
}
/** Who is in the picture, with room to spare, and who throws a shadow into it. */
export class Sight {
  readonly eye = EYE; angle = 60; /** Half the width of what is gathered, in radians. */ half = 1; private fx = 0; private fz = 1; private down = 0; private ch = 1; private sh = 0; private sx = 0; private sz = 0; private long = 0; private most = 1e9
  set(cam: THREE.PerspectiveCamera, sun: V3) { cam.updateMatrixWorld(); const P = cam.projectionMatrix.elements; this.eye.setFromMatrixPosition(cam.matrixWorld); FWD.set(0, 0, -1).transformDirection(cam.matrixWorld); const l = Math.hypot(FWD.x, FWD.z) || 1; this.fx = FWD.x / l; this.fz = FWD.z / l; this.down = Math.abs(FWD.y); this.angle = cam.fov; this.half = Math.min(3.2, /* The title shifts the picture to one side, so its edges need not be equally far away. */ Math.atan((1 + Math.abs(P[8]!)) / P[0]!) + 0.05 + this.down ** 3 * 2.5); this.ch = Math.cos(this.half); this.sh = Math.sin(this.half)
    // Looking down, the picture ends where its upper corners meet the ground.
    { const v = Math.tan((cam.fov * Math.PI) / 360), y = (FWD.y + v * l) / Math.sqrt(1 + v * v + (v * cam.aspect) ** 2); this.most = y < -0.02 ? (4 / -y) * Math.sqrt(1 - y * y) + 1 : 1e9 }
    const k = Math.hypot(sun.x, sun.z) || 1; this.sx = sun.x / k; this.sz = sun.z / k; this.long = clamp(k / Math.max(0.12, sun.y), 0, 3.4) }
  /** Asked thousands of times for one picture, so without angles: the way to it lies within half + asin(r / d) of the middle. */
  sees(x: number, z: number, r: number) { const dx = x - this.eye.x, dz = z - this.eye.z, d = Math.sqrt(dx * dx + dz * dz); if (d < r + 1.5) return true; if (d > this.most + r) return false; if (this.half >= Math.PI) return true; const s = r / d, k = Math.sqrt(1 - s * s); return this.sh * k + this.ch * s < 0 || (dx * this.fx + dz * this.fz) / d > this.ch * k - this.sh * s }
  /** Is any place its shadow falls on in the picture and near enough? */
  shades(x: number, z: number, r: number, high: number, reach: number) { const l = high * this.long; { const a = x - this.eye.x, b = z - this.eye.z, f = reach + l; if (a * a + b * b > f * f) return false } for (let s = 0; s <= l; s += 5) { const X = x - this.sx * s, Z = z - this.sz * s, a = X - this.eye.x, b = Z - this.eye.z; if (a * a + b * b < reach * reach && this.sees(X, Z, r)) return true } return false }
}
/** How far shadows of single trees are drawn. Beyond, a table of the crowns stands in. */
const SHADE = [30, 38, 46]
const TALL: Grows[] = ['spruce', 'beech', 'birch', 'oak', 'snag']
export class Trees {
  readonly object = new THREE.Group(); readonly sight = new Sight()
  private readonly list: Growing[]; private readonly M: Float32Array; private readonly E: Float32Array; private readonly of: Kindred[] = []; private readonly slot: Uint8Array; private readonly far: Batch; private readonly rows = new THREE.InstancedBufferAttribute(new Float32Array(0), 1)
  private readonly fine = new THREE.Vector4(-2, -1, 8, 12); private readonly middle = new THREE.Vector4(8, 12, 40, 45); private readonly crown = new THREE.Vector4(-2, -1, 40, 45); private readonly crown1 = new THREE.Vector4(-2, -1, 18, 22); private readonly crown2 = new THREE.Vector4(18, 22, 40, 45); private readonly pics = new THREE.Vector4(40, 45, 1e8, 2e8); private readonly low = new THREE.Vector4(-2, -1, 40, 45)
  private readonly trash: { dispose(): void }[] = []; private readonly last = v3(1e9, 0, 0); private lastWay = 0; private lastAngle = 0; private lastHalf = 0; private wait = 0
  near = 0; mid = 0
  constructor(readonly ctx: Ctx, readonly wood: Wood, lies: Lies, private readonly sun: V3, skip: readonly string[] = []) {
    grovePictures(ctx); this.list = wood.plants.filter((p) => p.kind !== 'fern' && !skip.includes(p.kind)); const n = this.list.length, { M, E } = placed(this.list, (p) => (p.kind === 'boulder' ? 0.12 * p.size : 0)); this.M = M; this.E = E; this.slot = new Uint8Array(n)
    const all = { ...sharedUniforms({ value: new THREE.Vector4() }), ...lies, uTime: shared.time, uWind: shared.wind } as unknown as Lies, keep = <T extends { dispose(): void }>(x: T) => { this.trash.push(x); return x }
    const wood1 = keep(woodMaterial(all, this.fine, 1.1)), wood2 = keep(woodMaterial(all, this.middle, 1.1)), wood3 = keep(woodMaterial(all, this.fine, 0.5)), wood4 = keep(woodMaterial(all, this.middle, 0.5)), leaf = keep(leafMaterial(all, this.crown, 0)), leaf1 = keep(leafMaterial(all, this.crown1, 0)), leaf2 = keep(leafMaterial(all, this.crown2, 0)), dw = keep(woodMaterial(all, this.low, 0, true)), dl = keep(leafMaterial(all, this.low, 0, true)), at = new Map<string, number>()
    const count: Record<string, number> = {}; for (const p of this.list) { const k = p.kind + (p.variant % MANY[p.kind as keyof typeof MANY]); count[k] = (count[k] ?? 0) + 1 }
    this.list.forEach((p, i) => {
      const kind = p.kind as keyof typeof MANY, v = p.variant % MANY[kind], key = kind + v; let k = at.get(key)
      if (k === undefined) {
        const m = modelOf(kind, v), c = Math.min(count[key]!, 420), lying = !TALL.includes(kind), b = (s: Shape, mat: THREE.Material) => { if (!s.tris) return undefined; const x = new Batch(keep(s.geometry(kind === 'youngBeech' || kind === 'youngSpruce')), mat, c); x.mesh.name = `${key}`; this.object.add(x.mesh); return x }
        const g: Kindred = { small: !TALL.includes(kind), near: b(m.near, lying ? wood3 : wood1), mid: b(m.mid, lying ? wood4 : wood2), leaf: b(m.leaf, m.lite.tris ? leaf1 : leaf), lite: b(m.lite, leaf2), cast: b(m.cast, wood2), castLeaf: b(m.castLeaf, leaf) }; if (g.cast) onlyShadow(g.cast, dw); if (g.castLeaf) onlyShadow(g.castLeaf, dl)
        at.set(key, (k = this.of.push(g) - 1))
      }
      this.slot[i] = k
    })
    const card = new THREE.BufferGeometry(); card.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); card.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); card.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); card.setIndex([0, 1, 2, 0, 2, 3])
    this.rows = new THREE.InstancedBufferAttribute(new Float32Array(n), 1); this.far = new Batch(keep(card), keep(farMaterial(all, this.pics)), n, { iRow: this.rows }); this.far.mesh.name = 'far'; this.object.add(this.far.mesh)
    this.object.name = 'trees'; ctx.scene.add(this.object)
  }
  frame() {
    const cam = this.ctx.camera as THREE.PerspectiveCamera, s = this.sight; SUN.copy(this.sun); s.set(cam, SUN); const way = Math.atan2(FWD.x, FWD.z)
    if (s.eye.distanceToSquared(this.last) < 0.16 && Math.abs(Math.atan2(Math.sin(way - this.lastWay), Math.cos(way - this.lastWay))) < 0.02 && Math.abs(cam.fov - this.lastAngle) < 0.3 && Math.abs(s.half - this.lastHalf) < 0.012 && --this.wait > 0) return
    this.last.copy(s.eye); this.lastWay = way; this.lastAngle = cam.fov; this.lastHalf = s.half; this.wait = 30; const q = this.ctx.renderer.quality, [near, mid] = RANGES(q, cam.fov); this.near = near; this.mid = mid
    this.fine.set(-2, -1, near * 0.88, near); this.middle.set(near * 0.88, near, mid * 0.9, mid); this.crown.set(-2, -1, mid * 0.9, mid); const lite = cam.fov < 20 ? 60 : [9, 14, 19][q]!; this.crown1.set(-2, -1, lite * 0.85, lite); this.crown2.set(lite * 0.85, lite, mid * 0.9, mid); this.pics.set(mid * 0.9, mid, 1e8, 2e8)
    for (const k of this.of) for (const b of [k.near, k.mid, k.leaf, k.lite, k.cast, k.castLeaf]) if (b) b.n = 0
    this.far.n = 0; const shadow = SHADE[q]!
    this.list.forEach((p, i) => {
      const k = this.of[this.slot[i]!]!, z = SIZES[p.kind], r = Math.max(z.crown, z.trunk, p.kind === 'fallen' ? FALLEN : p.kind === 'log' ? LOG / 2 : 0) * p.size + 0.3, d = Math.sqrt((p.x - s.eye.x) ** 2 + (p.z - s.eye.z) ** 2), end = k.small ? Math.min(mid, 60) : mid, seen = s.sees(p.x, p.z, r)
      if (seen) { if (d < near + 0.5) k.near?.add(this.M, this.E, i); if (d > near * 0.88 - 0.5 && d < end + 1) k.mid?.add(this.M, this.E, i); if (d < (k.lite ? lite : end) + 1) k.leaf?.add(this.M, this.E, i); if (d > lite * 0.85 - 1 && d < end + 1) k.lite?.add(this.M, this.E, i); if (d > mid * 0.9 - 1 && !k.small && p.kind !== 'snag') { const e = this.far.add(this.M, this.E, i); if (e >= 0) (this.rows.array as Float32Array)[e] = FAR.indexOf(p.kind as keyof typeof MANY) } }
      if (d < 95 && s.shades(p.x, p.z, z.crown * p.size + 0.8, z.height * p.size, shadow)) { k.cast?.add(this.M, this.E, i); k.castLeaf?.add(this.M, this.E, i) }
    })
    for (const k of this.of) { k.near?.done(); k.mid?.done(); k.leaf?.done(); k.lite?.done(); for (const b of [k.cast, k.castLeaf]) if (b) { b.done(false); b.mesh.count = 0; b.mesh.visible = b.n > 0 } }
    this.far.done(); this.rows.clearUpdateRanges(); this.rows.addUpdateRange(0, this.far.n); this.rows.needsUpdate = true
  }
  /** Heights of the ground with the crowns on it, for the shade far away. */
  crowns(n: number) {
    const { wood } = this, size = wood.side, cell = size / n, out = new Float32Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) out[j * n + i] = wood.height(i * cell - size / 2, j * cell - size / 2)
    for (const p of this.list) { if (!TALL.includes(p.kind) || p.kind === 'snag') continue; const t = SIZES[p.kind], R = (t.crown * p.size) / cell, H = t.height * p.size, x = (p.x + size / 2) / cell, z = (p.z + size / 2) / cell, cone = p.kind === 'spruce'; for (let j = Math.max(0, Math.ceil(z - R)); j <= Math.min(n - 1, z + R); j++) for (let i = Math.max(0, Math.ceil(x - R)); i <= Math.min(n - 1, x + R); i++) { const d = Math.hypot(i - x, j - z) / R; if (d > 1) continue; const h = p.y + H * (cone ? 1 - 0.6 * d : 0.55 + 0.42 * Math.sqrt(1 - d * d)); if (h > out[j * n + i]!) out[j * n + i] = h } }
    return out
  }
  dispose() { this.object.removeFromParent(); for (const x of this.trash) x.dispose() }
}
export { Hook, smooth }
