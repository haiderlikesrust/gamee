import * as THREE from 'three'
import { clamp, Rng, TAU, toColor, type ColorLike, type Vec3 } from '../engine/math'
import { shared } from '../engine/materials'
import { hint, plain } from '../engine/plain'
import type { Ctx } from '../engine/types'
import { measureLand, type Lie } from './grass'
import { Hook, type LandRoad, type Terrain, type XZ } from './terrain'
import { FIELD_GLSL, FIELD_STEEP, FIELD_TILES, seaPhases, seaWaves, surfaceAt, Wavefield } from './race/wakewaves'
import { WAKE_GLSL, type WaterWake } from './race/wake'
export type { WaterWake }

// Water: the sea rolls in and breaks into foam where the terrain rises, lakes lie
// still and mirror the wood behind them, rivers run down the beds terrain() cut.
// Depth comes from the height table of the land, so shallow water shows its bed.

export type WaterKind = 'sea' | 'lake'
export interface WaterOptions {
  terrain?: Terrain
  /** sea: rolling waves and surf. lake: ripples and mirror. Default lake. */ kind?: WaterKind
  /** Height of the surface. Default: the water level of the terrain, else 0. */ level?: number
  /** Without a terrain: middle and half side of the pool. */ at?: XZ; radius?: number
  /** 0 is glass, 1 a fresh breeze, 2 a storm. Default 1. */ waves?: number
  /** Colour of deep water, and of shallow water. */ deep?: ColorLike; shallow?: ColorLike
  /** How far one sees into it, in metres. Default 2.2. */ clear?: number
  /** Mirror of the scene. Default: lakes and rivers on fast machines. It draws the scene a second time. */ mirror?: boolean
  /** Also fill the rivers of the terrain. Default true. */ rivers?: boolean
  /** Seconds that move the waves. Default: the clock of the page. With others in a match give the match clock, or everybody has other waves. */ clock?: () => number
  /** Where the swell runs to, radians, 0 is +Z. Default: the wind of the level. */ wind?: number
  /** Open sea only: what boats leave behind, a WakeField of race/wake.ts. The sea gets a fine mesh around the first of them. */ wake?: WaterWake
  /** Where the swell breaks on rock that is not part of the terrain: red is 1 at the stone and 0 eight metres out, green how much sea gets there. A square of size metres around x, z. */ surf?: { map: THREE.Texture; area: { x: number; z: number; size: number } }
  /** Boats: no water is drawn inside them. The box of userData.hull ({ half, middle }), else the box around the object. At most 8. */ hulls?: THREE.Object3D[]
  /** Metres to the edge of the sea. Default 2800. */ reach?: number
  /** The sun on the water as a road of sparks, wide and soft far out. Default: for a sea with a reach of its own. */ glitter?: boolean
  /** Surroundings for reflections, for a sea without mirror. */ cube?: THREE.CubeTexture | null
  /** Open sea to look at from far and near: the sky lies in it and not the car's surroundings, land where it stands, waves go into roughness before they get finer than the picture, gusts darken it in patches, the horizon is soft. Default false. */ open?: boolean
  /** No sun shafts and no floating dust while the camera is over the water: made for woods and rooms, over a sea they lie as a grey veil. Fades in within some metres of the shore. Default false. */ clearAir?: boolean
}
/** The box of a boat in its own axes, for userData.hull. bow: how much of the width is gone at the front end, 0 a box, 1 a point. Default 0.9. */
export interface WaterHull { half: THREE.Vector3; middle: THREE.Vector3; bow?: number; /** Race boats: what lies in the water as their picture. Colour of the lacquer as light, and 1 if they carry the sign of Ploot. Read anew for every picture. */ skin?: THREE.Vector4 }
/** Half side and the ends, behind and before the boat, of the fine mesh around it, in metres. */
const PATCH = [21, -46, 15] as const

/** Length in metres, height, turn from the wind. */
const SWELL = [[41, 0.42, 0], [27, 0.26, 0.5], [17, 0.15, -0.42], [10.5, 0.085, 0.9], [6.3, 0.045, -0.8]] as const
const swell = (wx: number, wz: number, a0 = Math.atan2(wz, wx)) => { return SWELL.map(([len, amp, turn]) => { const k = TAU / len; return new THREE.Vector4(Math.cos(a0 + turn) * k, Math.sin(a0 + turn) * k, amp, Math.sqrt(9.8 * k)) }) }

let ripples: THREE.DataTexture | null = null
/** Tiling picture: slopes of many small waves, lace of foam, height. Made once per page. */
function rippleMap() {
  if (ripples) return ripples
  const n = 256, r = new Rng(5), d = new Uint8Array(n * n * 4), sx = new Float32Array(n * n), sz = new Float32Array(n * n), h = new Float32Array(n * n), P: XZ[][] = [], sin = new Float32Array(n), cos = new Float32Array(n)
  for (let w = 0; w < 44; w++) {
    const k = 2 + Math.round(20 * r.next() ** 1.6), a = r.range(-1.25, 1.25), kx = Math.round(Math.cos(a) * k), kz = Math.round(Math.sin(a) * k), q = Math.hypot(kx, kz) || 1, amp = q ** -1.25, ph = r.next() * TAU
    // Whole waves on the tile only ever have n different phases.
    for (let i = 0; i < n; i++) { sin[i] = Math.sin((i / n) * TAU + ph) * amp; cos[i] = Math.cos((i / n) * TAU + ph) * amp }
    for (let j = 0, i = 0; j < n; j++) for (let x = 0; x < n; x++, i++) { const t = (kx * x + kz * j) & (n - 1), c = cos[t]!; sx[i]! += c * kx; sz[i]! += c * kz; h[i]! += sin[t]! }
  }
  for (const cells of [9, 21]) P.push(Array.from({ length: cells * cells }, () => [r.next(), r.next()] as XZ))
  const lace = (u: number, v: number, o: number) => { const c = [9, 21][o]!, x = u * c, y = v * c, i = Math.floor(x), j = Math.floor(y); let a = 99, b = 99; for (let q = -1; q < 2; q++) for (let p = -1; p < 2; p++) { const f = P[o]![((j + q + c) % c) * c + ((i + p + c) % c)]!, ex = i + p + f[0] - x, ey = j + q + f[1] - y, e = ex * ex + ey * ey; if (e < a) { b = a; a = e } else if (e < b) b = e } return Math.sqrt(b) - Math.sqrt(a) }
  for (let i = 0; i < n * n; i++) { const u = (i % n) / n, v = Math.floor(i / n) / n, bend = h[i]! * 0.02, f = 1 - clamp(Math.min(lace((u + bend + 1) % 1, v, 0) * 1.5, lace(u, (v + bend + 1) % 1, 1) * 1.9 + 0.16)); d[i * 4] = clamp(sx[i]! * 0.062 + 0.5) * 255; d[i * 4 + 1] = clamp(sz[i]! * 0.062 + 0.5) * 255; d[i * 4 + 2] = f * 255; d[i * 4 + 3] = clamp(h[i]! * 0.22 + 0.5) * 255 }
  ripples = new THREE.DataTexture(d, n, n); ripples.wrapS = ripples.wrapT = THREE.RepeatWrapping; ripples.minFilter = THREE.LinearMipmapLinearFilter; ripples.magFilter = THREE.LinearFilter; ripples.generateMipmaps = true; ripples.anisotropy = 8; ripples.needsUpdate = true
  return ripples
}

const LAND = /* glsl */ `
uniform highp sampler2D tHeight; uniform vec4 uGrid;
float landT(ivec2 p){ return texelFetch(tHeight, clamp(p, ivec2(0), textureSize(tHeight, 0) - 1), 0).r; }
float landAt(vec2 q){ vec2 g = (q - uGrid.xy) / uGrid.z, i = floor(g), f = g - i; ivec2 p = ivec2(i); return mix(mix(landT(p), landT(p + ivec2(1, 0)), f.x), mix(landT(p + ivec2(0, 1)), landT(p + ivec2(1, 1)), f.x), f.y); }
float bedAt(vec2 q, float level){ vec2 e = abs(q - uGrid.xy - uGrid.z * uGrid.w * .5) - uGrid.z * uGrid.w * .5; return landAt(q) - max(0., max(e.x, e.y)) * .02; }`
const VERT = /* glsl */ `
#include <common>
varying highp vec3 vW; varying vec2 vFlow; varying float vCrest; varying vec3 vUp; uniform float uTime, uLevel, uWaves; uniform vec4 uSwell[SWELLS]; uniform float uPhase[SWELLS]; uniform vec3 uEye;
#ifdef FIELD
uniform vec3 uWindW;
${FIELD_GLSL}
#endif
#ifdef RIVER
attribute vec2 aFlow;
#endif
#ifdef WAKE
varying vec2 vRest; uniform vec4 uPatch; ${WAKE_GLSL}
#endif
${LAND}`
const VERT_POS = /* glsl */ `
vec3 transformed = position; vCrest = 0.; vFlow = vec2(0.); vUp = vec3(0., 1., 0.);
#ifdef RIVER
  vFlow = aFlow;
#elif defined(PUDDLE)
  vFlow = uv - .5;
#else
#ifdef PATCH
  float inner = smoothstep(0., 5., min(PATCH_X - abs(position.x), min(position.z - PATCH_A, PATCH_B - position.z))); transformed = vec3(uPatch.x + uPatch.w * position.x + uPatch.z * position.z, uLevel, uPatch.y - uPatch.z * position.x + uPatch.w * position.z);
#else
  float inner = 0.; transformed = vec3(position.x + uEye.x, uLevel, position.z + uEye.z);
#endif
  float away = distance(transformed.xz, uEye.xz), wide = smoothstep(70., 240., away), depth = uLevel - bedAt(transformed.xz, uLevel);
  // Far out this mesh has a corner every ten metres only. Waves would reach the beach in teeth, so the water lies flat there.
  #ifdef WAKE
  vRest = transformed.xz;
#endif
  float calm = smoothstep(.4 + 2.4 * wide, 7. + 4. * wide, depth) * uWaves * smoothstep(1500., 300., away); vec2 q = transformed.xz; float jac = 1.;
  for (int i = 0; i < SWELLS; i++) { vec4 w = uSwell[i]; float k = length(w.xy), t = dot(q, w.xy) - uTime * w.w + uPhase[i], a = w.z * calm;
#ifdef OPEN
    // A wave shorter than four corners of the mesh would come out as another one.
    a *= max(inner, smoothstep(1.9, .9, k * away * .1));
#endif
    transformed.y += sin(t) * a; transformed.xz += w.xy / k * cos(t) * a * .85; jac -= k * a * sin(t) * .85; vUp.xz -= w.xy * a * cos(t); }
  vCrest = smoothstep(.8, .55, jac);
#ifdef OPEN
  vFlow.x = calm;
#endif
  // Before it reaches the beach the water rises and runs up.
  transformed.y += sin(uTime * .75 + depth * 1.1 + q.x * .03) * .16 * uWaves * smoothstep(3.2, .2, depth) * (1. - wide);
#ifdef FIELD
  { vec2 wd = normalize(uWindW.xy + 1e-4); float fine = max(inner, smoothstep(34., 9., away)); if (fine > 0.) transformed.y += textureLod(tSeaA, seaTurn(vec2(wd.x * q.x + wd.y * q.y, -wd.y * q.x + wd.x * q.y), SEA_T0) / uSeaL.x, 0.).w * sqrt(.12 + .8 * uWaves) * fine * calm / max(uWaves, .01); }
#endif
#ifdef WAKE
  transformed.y += wakeH(transformed.xz) * max(inner, smoothstep(40., 12., away));
#endif
#endif
vW = (modelMatrix * vec4(transformed, 1.)).xyz;`
const FRAG_PARS = /* glsl */ `
#include <common>
varying highp vec3 vW; varying vec2 vFlow; varying float vCrest; varying vec3 vUp; uniform float uTime, uLevel, uWaves, uClear, uSurf, uMirror, uMirrorY; uniform vec3 uDeep, uShallow, uEye, uWindW; uniform sampler2D tRipple, tMirror; uniform mat4 uMirrorM;
#ifdef OPEN
uniform vec4 uSwell[SWELLS]; uniform float uPhase[SWELLS], uReach; float wSpread; vec3 wRoll;
#endif
#ifdef WAKE
uniform vec3 uRlSunL; float kFoam;
#endif
#ifdef FIELD
${FIELD_GLSL}
#endif
${LAND}
vec3 wN; float wFoam, wDepth, wRough;
#ifdef SURF
uniform sampler2D tSurf; uniform vec3 uSurfAt;
#endif
#ifdef WAKE
varying vec2 vRest; uniform vec4 uPatch; ${WAKE_GLSL}
#endif
#ifdef HULLS
uniform mat4 uHull[HULLS]; uniform float uBow[HULLS];
#ifdef SHIPS
uniform vec3 uShipHalf[HULLS], uShipMid[HULLS]; uniform vec4 uShipSkin[HULLS];
/** A race boat, roughly: how many metres a place lies inside of it, less than nothing outside. Without a step anywhere, so that its picture in the water can be soft. */
float shipAt(vec3 p){
  float z = clamp(p.z, -7., 7.), f = clamp((z + 1.) / 8., 0., 1.), n = clamp((z - 2.5) / 4.5, 0., 1.), keel = mix(-.9, 1.6, n * n * (1.55 - .55 * n)), wide = 1.9 * (1. - pow(f, 3.2)), top = 1.9 - .25 * f, x = abs(p.x);
  float hull = min(wide * smoothstep(-.25, 1., (p.y - keel) / (1.15 - .4 * n)) - x, min(top - p.y, p.y - keel)), c = (z + 2.2) / 3.4, roof = min(1.35 * sqrt(max(0., 1. - c * c - pow(max(p.y - top, 0.) / 1.05, 2.))) - x, min(p.y - top + .3, 1. - abs(c)));
  return min(max(hull, roof), 7. - abs(p.z)); }
#endif
#endif
#ifdef CUBE
uniform samplerCube tCube; uniform float uCube;
#endif
#ifdef GLITTER
// Far out a dot of the picture covers many waves. Each of them still throws the sun somewhere: read the waves finer than the dot is, and the road of light breaks into sparks by itself.
float wK, wAlpha; vec3 wSpark;
vec2 wavesAt(vec2 w, float s, float t){ vec2 a = textureLod(tRipple, w / s - vec2(t * .6 / sqrt(s), 0.), 0.).xy, b = textureLod(tRipple, mat2(.8, .6, -.6, .8) * w / s * 1.7 + vec2(.37, t * .4 / sqrt(s)), 0.).xy; return (a + b - 1.) * 5.2; }
float ggx(float nh, float a2){ float d = nh * nh * (a2 - 1.) + 1.; return a2 / (d * d); }
#endif`
const FRAG = /* glsl */ `
#if defined(WAKE) && !defined(PATCH)
{ vec2 l = vRest - uPatch.xy; l = vec2(uPatch.w * l.x - uPatch.z * l.y, uPatch.z * l.x + uPatch.w * l.y); if (abs(l.x) < PATCH_X - .03 && l.y > PATCH_A + .03 && l.y < PATCH_B - .03) discard; }
#endif
#ifdef HULLS
for (int i = 0; i < HULLS; i++) { vec3 l = (uHull[i] * vec4(vW, 1.)).xyz; if (abs(l.y) < 1. && abs(l.z) < 1. && abs(l.x) < 1. - uBow[i] * pow(max(l.z, 0.), 2.4)) discard; }
#endif
{
  float dist = distance(vW, uEye), t = uTime; vec2 q = vW.xz, wd = normalize(uWindW.xy + 1e-4); mat2 al = mat2(wd.x, -wd.y, wd.y, wd.x);
  vec4 a, b, c; float shape = 1.;
#ifdef RIVER
  // Along the river; the two halves of a cycle hide that the pattern is pulled apart.
  float speed = .9 * (1. - .55 * abs(vFlow.x)); vec2 f = vec2(vFlow.x * 2.2, vFlow.y);
  a = texture2D(tRipple, vec2(f.y - t * speed, f.x) / 5.3); b = texture2D(tRipple, vec2(f.y - t * speed * .72, f.x * 1.1 + 3.) / 2.1 + .37); c = texture2D(tRipple, vec2(f.y - t * speed * 1.2, f.x) / 13.);
#else
  vec2 w = al * q;
#ifdef OPEN
  w += (vec2(texture2D(tRipple, q / 283.).a, texture2D(tRipple, q.yx / 317. + .4).a) - .5) * 9. * smoothstep(60., 300., dist);
#endif
  a = texture2D(tRipple, w / 6.1 - vec2(t * .11, 0.)); b = texture2D(tRipple, mat2(.8, .6, -.6, .8) * w / 2.3 - vec2(t * .16, .02 * t)); c = texture2D(tRipple, mat2(.92, -.39, .39, .92) * w / 23. - vec2(t * .035, 0.));
#endif
  float far = smoothstep(20., 320., dist); vec2 s = ((a.xy - .5) * .85 + (b.xy - .5) * .6 * (1. - far) + (c.xy - .5) * .9) * (.16 + .5 * uWaves) * mix(1., .35, far); float gust = .5;
#if !defined(RIVER) && !defined(PUDDLE) && !defined(OPEN)
  // From afar one sees no single waves but patches of wind. The same waves again and again would lie on the sea as a grid.
  float wide = smoothstep(45., 200., dist), near = 1. - smoothstep(130., 420., dist); vec4 g = texture2D(tRipple, mat2(.87, .49, -.49, .87) * w / 683. - vec2(t * .0015, 0.)), p = texture2D(tRipple, mat2(.31, .95, -.95, .31) * w / 211. + g.xy * .5 - vec2(t * .004, 0.)), r = texture2D(tRipple, mat2(-.72, .69, -.69, -.72) * w / 79. + p.xy * .5 + vec2(0., t * .012));
  gust = smoothstep(.25, .75, g.a * .6 + p.a * .4); s = mix(s, ((r.xy - .5) * .34 * near + (p.xy - .5) * .24 * (1. - smoothstep(300., 900., dist)) + (g.xy - .5) * .1 + (c.xy - .5) * .16 * near) * (.16 + .5 * uWaves), wide) * mix(1., .45 + 1.1 * gust, max(wide, .35));
#endif
#if !defined(RIVER)
  s = s * al;
#endif
#ifdef PUDDLE
  float edge = (texture2D(tRipple, q / 3.7).a - .5) * .5 + (texture2D(tRipple, q / 1.1).a - .5) * .12; wDepth = (.36 - length(vFlow) + edge * .5) * .9; if (wDepth < -.012) discard; s *= .12;
#else
  wDepth = mix(vW.y, uLevel, smoothstep(70., 240., dist)) - bedAt(q, uLevel);
#endif
  vec3 up = normalize(mix(vUp, vec3(0., 1., 0.), .15 + .7 * far));
#ifdef OPEN
  {
    // Every train of waves leaves once it is finer than the dots of the picture. The slope it had stays behind as roughness, so the far sea keeps its light.
    vec2 px = dFdx(q), py = dFdy(q); float foot = max(length(px), length(py)), lost = 0., off = smoothstep(140., 700., dist), gust = smoothstep(.3, .7, texture2D(tRipple, q / 713. + .13).a * .5 + texture2D(tRipple, q.yx / 239. + vec2(t * .0011, .4)).a * .5), wave = (.16 + .5 * uWaves) * mix(.62, 1.25, gust);
    float bend = (texture2D(tRipple, q / 890. + .6).a - .5) * 14. * off; vec3 roll = vec3(0., 1., 0.);
    for (int i = 0; i < SWELLS; i++) { vec4 w1 = uSwell[i]; float k = length(w1.xy), keep = smoothstep(2.2, .6, max(abs(dot(w1.xy, px)), abs(dot(w1.xy, py)))), sl = k * w1.z * vFlow.x; roll.xz -= w1.xy * w1.z * vFlow.x * keep * mix(1., .15 + .4 * gust, off) * cos(dot(q, w1.xy) - t * w1.w + uPhase[i] + bend * (.4 + .06 * float(i))); lost += .5 * sl * sl * max(0., 1. - keep * keep); }
#ifdef FIELD
    {
      // Three pictures of waves that were worked out for this moment. What the dot is too big for goes into roughness.
      float dot1 = max(min(length(px), length(py)), foot / 8.) * 2.4, amp = sqrt(.12 + .8 * uWaves) * mix(.66, 1.16, gust); vec2 g = vec2(0.); vec3 tops = vec3(0.);
      vec4 v = seaOne(tSeaA, al * q, uSeaL.x, SEA_T0); g = v.xy; tops.x = v.z; v = seaOne(tSeaB, al * q, uSeaL.y, SEA_T1); g += v.xy; tops.y = v.z; v = seaOne(tSeaC, al * q, uSeaL.z, SEA_T2); g += v.xy; tops.z = v.z;
      // Crests are sharper than troughs.
      s = g * amp / clamp(1. - .9 * amp * (tops.x + tops.y + tops.z), .45, 1.8);
      s = s * al; vec3 gone = clamp(log(vec3(dot1) / SEA_LOW) / log(SEA_TOP / SEA_LOW), 0., 1.); lost += amp * amp * dot(gone, SEA_STEEP * log(SEA_TOP / SEA_LOW));
    }
#else
    vec4 d = texture2D(tRipple, mat2(.84, .54, -.54, .84) * w / 171. - vec2(t * .011, 0.)), e = texture2D(tRipple, mat2(.77, -.64, .64, .77) * w / 67. - vec2(t * .021, 0.));
    // What the finer steps of the picture have blurred away already is only counted here.
    float ka = smoothstep(2.2, .15, foot), kb = smoothstep(.8, .06, foot), kc = smoothstep(7., 1., foot), ke = smoothstep(20., 3., foot), kd = smoothstep(50., 8., foot);
    // Two sizes of the same picture against each other, or its tile would show as a weave.
    vec4 a2 = texture2D(tRipple, mat2(.62, .78, -.78, .62) * w / 9.7 + vec2(.3 - t * .08, t * .02)); a.xy = mix(a.xy, (a.xy + a2.xy - 1.) * .75 + .5, smoothstep(25., 120., dist));
    vec4 c2 = texture2D(tRipple, mat2(.34, -.94, .94, .34) * w / 37. + vec2(.7, t * .026)), e2 = texture2D(tRipple, mat2(.2, .98, -.98, .2) * w / 103. + vec2(t * .015, .2)); float two = smoothstep(80., 350., dist); c.xy = mix(c.xy, (c.xy + c2.xy - 1.) * .72 + .5, two); e.xy = mix(e.xy, (e.xy + e2.xy - 1.) * .72 + .5, two);
    s = ((a.xy - .5) * .95 + (b.xy - .5) * .7 + (c.xy - .5) * mix(.8, .4, off)) * wave + ((e.xy - .5) * .5 + (d.xy - .5) * .42) * wave * smoothstep(12., 80., dist);
    s = s * al; lost += wave * wave * (.021 * (1. - ka * ka) + .012 * (1. - kb * kb) + .02 * (1. - kc * kc) + .008 * (2. - ke * ke - kd * kd) * off);
#endif
    up = normalize(roll); wRoll = up; wSpread = sqrt(lost) * smoothstep(.0, .6, vW.y - bedAt(q, uLevel));
  }
#endif
#ifdef WAKE
  vec4 trail = wakeOf(q); kFoam = 0.; float kThick = 0., kGrain = 1.;
  if (trail.y + trail.w + abs(trail.x) > .002) {
    vec2 r0 = abs(q - uWakeAt[0].xy) * uWakeAt[0].z, r1 = abs(q - uWakeAt[1].xy) * uWakeAt[1].z; float m = max(max(r0.x, r0.y) < .45 ? uWakeAt[0].w : max(r1.x, r1.y) < .45 ? uWakeAt[1].w : uWakeAt[2].w, dist * .0012);
    vec2 lean = vec2(wakeH(q + vec2(m, 0.)) - wakeH(q - vec2(m, 0.)), wakeH(q + vec2(0., m)) - wakeH(q - vec2(0., m))) / (2. * m); up = normalize(up - vec3(lean.x, 0., lean.y));
    // Turned over water carries no ripples: it lies there smooth and darker than the sea around it.
    s *= 1. - .72 * clamp(trail.w, 0., 1.);
    #ifdef OPEN
    wSpread *= 1. - .6 * clamp(trail.w, 0., 1.);
    #endif
    // Even the freshest foam has holes: never a closed sheet.
    float cover = .90 * (1. - exp(-max(trail.y, 0.) / .72)), young = clamp(trail.z, 0., 1.); vec4 f1 = texture2D(tFoam, q / 8.7 + s * .02), f2 = texture2D(tFoam, mat2(.6, .8, -.8, .6) * q / 2.6 + s * .03); float near2 = 1. - smoothstep(14., 55., dist); vec4 f3 = texture2D(tFoam, mat2(.28, .96, -.96, .28) * q / .93 + s * .03); float field = mix(mix(f1.r, f2.r, .36), f3.r, .20 * near2), soft = mix(.085, .34, smoothstep(20., 260., dist)), edge = 1.04 - cover * 1.02;
    kFoam = smoothstep(edge - soft, edge + soft, field) * smoothstep(.02, .12, cover); kThick = clamp((field - edge) * 1.7 + .10 * young, 0., 1.); kGrain = mix(1., .62 + .55 * f3.g + .30 * f2.r, near2);
    vec2 bump = ((f1.ba - .5) * .8 + (f2.ba - .5) * mat2(.6, .8, -.8, .6) * .9 + (f3.ba - .5) * mat2(.28, .96, -.96, .28) * .8 * near2) * (1. - smoothstep(30., 160., dist)); up = normalize(up - vec3(bump.x, 0., bump.y) * (.35 + .9 * young) * kFoam); s *= 1. - .8 * kFoam;
  }
#endif
  float hush = smoothstep(-.02, .5, wDepth); wN = normalize(up - vec3(s.x, 0., s.y) * mix(.35, 1., hush));
  // Foam: lines that run up the beach, a lace behind them, white caps farther out.
  float lace = texture2D(tRipple, q / 3.4 + s * .5 - wd * t * .03).b, fine = texture2D(tRipple, q.yx / 1.3 + wd * t * .05).b,
#ifdef OPEN
    run = fract(wDepth * .62 + t * .12 + a.a * .35),
#else
    breath = texture2D(tRipple, q / 53. + t * .003).a, run = fract(wDepth * .62 + t * .12 + a.a * .35 + breath * 2.4),
#endif
    band = smoothstep(.0, .12, run) * smoothstep(.75, .12, run);
  // From far away the lace is one grey, and the surf would lie around an island like a white ribbon. There it comes in broken stretches, thin and soft.
  float air = smoothstep(50., 190., dist), torn = smoothstep(.36, .72, texture2D(tRipple, q / 61. + .2).a * .6 + texture2D(tRipple, q.yx / 17. - wd * t * .01).a * .4);
#ifdef OPEN
  float surf = uSurf * smoothstep(2.3, .15, wDepth) * band + uSurf * smoothstep(.32, .0, wDepth) * .8 * mix(1., .25 + .75 * torn, smoothstep(9., 34., dist));
  wFoam = smoothstep(1.28 - surf * .72, 1.62 - surf * .72, lace * .85 + fine * .4 + (a.a - .5) * .5) * .85 * (1. - air) + uSurf * air * torn * (.55 * smoothstep(.34, .04, wDepth) + .3 * band * smoothstep(1.9, .3, wDepth)); 
#else
  // Every stretch of a breaker is as strong as the wind there wants it, and the last water on the sand is a thin torn hem.
  float some = mix(1., smoothstep(.34, .7, breath * .55 + texture2D(tRipple, q.yx / 19. + t * .006).a * .45), .85);
  float surf = uSurf * smoothstep(2.3, .15, wDepth) * band * some + uSurf * smoothstep(.2, .0, wDepth) * .75 * mix(.25, 1., some) * mix(1., .25 + .75 * torn, smoothstep(9., 34., dist));
  wFoam = smoothstep(1.28 - surf * .72, 1.62 - surf * .72, lace * .85 + fine * .4 + (a.a - .5) * .5) * .85 * (1. - air) + uSurf * air * torn * (.55 * smoothstep(.34, .04, wDepth) + .3 * band * smoothstep(1.9, .3, wDepth));
#endif
  #ifdef OPEN
  { float reach = uSurf * smoothstep(3.4, 2.2, wDepth) * smoothstep(.02, .25, wDepth), p = wDepth * .95 + t * .16 + (texture2D(tRipple, q / 47.).a - .5) * 1.5, id = floor(p), run2 = p - id, part = texture2D(tRipple, q / 71. + id * .173).a * .6 + texture2D(tRipple, q / 19. - id * .31).a * .4, web = mix(lace * .75 + fine * .4, .55 + (texture2D(tRipple, q / 9.).a - .5) * .7, air);
    float lip = smoothstep(0., .07, run2) * smoothstep(.95, .1, run2), stretch = smoothstep(.44, .62, part); wFoam = max(wFoam, reach * stretch * smoothstep(1.02 - lip * .8, 1.24 - lip * .62, web + lip * .22) * .85); }
  #endif
  wFoam = max(wFoam, 
  #ifdef OPEN
    #ifdef WAKE
    smoothstep(-.10, .22, texture2D(tFoam, q / 6.3 + s * .05).r * .5 + texture2D(tFoam, q.yx / 1.9).r * .5 - 1.08 + .62 * vCrest) * .7 * uSurf * torn * (1. - air)
    #else
    smoothstep(.62, 1.3, vCrest * (.2 + lace * .75 + fine * .5)) * .55 * uSurf * torn
    #endif
  #else
    smoothstep(.55, 1.15, vCrest * (.35 + lace * .8 + fine * .25)) * .9 * uSurf
  #endif
  );
#ifdef SURF
  {
    // A wave comes in, climbs the stone and falls back. White close by, then a net of foam that drifts out and tears.
    vec2 ru = (q - uSurfAt.xy) / uSurfAt.z + .5; vec2 rk = texture2D(tSurf, ru).rg; float in1 = step(max(abs(ru.x - .5), abs(ru.y - .5)), .499), k = rk.r * in1;
    if (k > .01) {
      float ph = texture2D(tRipple, q / 83.).a * 9., beat = .5 + .5 * sin(t * .8 + ph), slow = .5 + .5 * sin(t * .31 + ph * 1.7), net = mix(lace * .72 + fine * .5, .5 + (a.a - .5) * .25, air), reach1 = mix(.24, .66, beat * rk.g) + .18 * slow;
      float churn = smoothstep(1. - reach1, 1.02 - reach1 * .45, k + (net - .55) * .34), lines = smoothstep(.72, 1.02, net + k * .5) * smoothstep(.02, .4, k) * (.35 + .65 * rk.g), ring = smoothstep(.1, .0, abs(k - .5 + .32 * (fract(t * .13 + ph * .2) * 2. - 1.) + (net - .5) * .14)) * .4 * (.3 + rk.g);
      wFoam = max(wFoam, clamp(churn * (.72 + .3 * net) + lines * .62 + ring * net, 0., .97) * mix(.55, 1., rk.g));
    }
  }
#endif
#ifdef WAKE
  // Fresh foam is a white sheet. Then holes open in it, and in the end only threads are left.
  wFoam = max(wFoam, kFoam * (.62 + .38 * kThick));
#endif
#ifdef RIVER
  wFoam = max(wFoam, smoothstep(.72, .98, lace * .6 + fine * .3 + smoothstep(.45, .05, wDepth) * .3) * .4);
#endif
  float murk = 1. - exp(-max(0., wDepth) / uClear * 1.35); vec3 body = mix(uShallow, uDeep, 1. - exp(-max(0., wDepth) / uClear * .55));
#ifdef WAKE
  // Air under the surface makes the water milky and green.
  body = mix(body, vec3(.10, .20, .20), clamp(trail.y * .8, 0., 1.) * .55);
  diffuseColor.rgb = mix(body, mix(vec3(.5, .53, .53), vec3(.70, .80, .88) * vec3(1.23, 1.09, .98) * mix(.58, 1., kThick) * kGrain, kFoam), wFoam);
#else
  diffuseColor.rgb = mix(body, vec3(.5, .53, .53), wFoam);
#endif
  wRough = mix(mix(.045, .2, far) + (gust - .5) * .12 * far, .75, wFoam);
#ifdef OPEN
  wRough = mix(clamp(pow(.0003 + 2. * wSpread * wSpread, .25), .07, .62), .75, wFoam);
#endif
#ifdef GLITTER
  {
    // Spread of the slopes on open water in this wind, after Cox and Munk.
    float slope = sqrt(.003 + .034 * uWaves), least = .0036; vec2 dx = dFdx(q), dy = dFdy(q); wK = smoothstep(30., 220., dist) * hush * (1. - wFoam); wAlpha = 2. * slope * slope + least;
    float s = max(3.5, min(length(dx), length(dy)) * 60.), o = log2(s), i = floor(o); vec2 g = mix(wavesAt(al * q, exp2(i), t), wavesAt(al * q, exp2(i + 1.), t), smoothstep(.25, .75, o - i)) * slope;
    #if !defined(RIVER)
    g = g * al;
    #endif
    wSpark = normalize(up - vec3(g.x, 0., g.y)); wRough = mix(wRough, sqrt(sqrt(wAlpha)), wK);
  }
#endif
  float nv = saturate(dot(normalize(uEye - vW), wN)), fres = .02 + .98 * pow(1. - nv, 5.);
#ifdef PUDDLE
  // The rim is only wet, the middle is a mirror.
  diffuseColor.a = mix(.38 * smoothstep(-.012, .004, wDepth), min(1., .6 + fres), smoothstep(.0, .012, wDepth)); if (false)
#endif
  diffuseColor.a = max(max(murk * smoothstep(-.01, .05, wDepth), fres * smoothstep(.0, .06, wDepth)), wFoam * smoothstep(-.02, .03, wDepth));
#ifdef OPEN
  diffuseColor.a *= smoothstep(uReach, uReach * .66, dist);
#endif
}`
/** Without a graphics card, see engine/plain.ts. */
const PLAIN = /*@__PURE__*/ hint(`
  #ifdef PUDDLE
  if (length(vFlow) > .34) discard;
  diffuseColor = vec4(mix(uShallow, uDeep, .5), .5);
  #else
  float deep = vW.y - bedAt(vW.xz, uLevel); if (deep < 0.) discard;
  diffuseColor = vec4(mix(uShallow, uDeep, 1. - exp(-deep / uClear * .55)), max(.35, 1. - exp(-deep / uClear * 1.35))); more = vec3(.06, .07, .08);
  #endif`)
const FRAG_END = /* glsl */ `
#ifdef WAKE
// White water is lit from inside as well: what the sun gives to its bright side comes out again in the shade of the boat.
reflectedLight.indirectDiffuse += diffuseColor.rgb * uRlSunL * vec3(1., .93, .84) * .3183 * .25 * kFoam;
#endif
#ifdef GLITTER
if (wK > 0.) { vec3 h = normalize(normalize(uEye - vW) + uRlSun); float even = ggx(saturate(dot(wN, h)), wAlpha), spark = ggx(saturate(dot(wSpark, h)), .0036); reflectedLight.directSpecular *= mix(1., min(spark / max(even, 1e-4), 24.), wK); }
#endif
#if defined(OPEN) && defined(ENVMAP_TYPE_PMREM)
{
  // The sky, blurred by the waves the picture cannot show. Of those the eye sees the sides that lean toward it, so a rough sea takes its light from higher up and is never a mirror at the horizon.
  // A slope that leans away hides behind the one in front of it: what is seen instead leans to the eye.
  vec3 v = normalize(uEye - vW), n = wN; float least = v.y * .5 + .035, nv = dot(v, n); if (nv < least) { n = normalize(n + v * (least - nv)); nv = least; } vec3 r = reflect(-v, n); r.y = abs(r.y) + wSpread * 1.1; r = normalize(r); float f = .02 + .98 * pow(1. - sqrt(min(1., nv * nv + wSpread * wSpread * .7)), 5.);
  vec3 sky = textureLod(envMap, r, roughnessToMip(max(.12, wRough))).rgb, seen = reflect(-v, wRoll); vec2 h = normalize(seen.xz + 1e-4); float top = 0.;
  // How high the land stands behind it. A cliff must not fall between two looks, or it is there in one column of the picture and gone in the next.
  float lit1 = 0.; if (distance(uEye, vW) < 2200.) { float d = 22. * (1. + .30 * (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5)); for (int i = 0; i < 15; i++) { vec2 g = (vW.xz + h * d - uGrid.xy) / uGrid.z; top = max(top, (landT(ivec2(g + .5)) - uLevel) / d * smoothstep(1500., 700., d)); d *= 1.31; } }
  // Land lies in it as one soft band, in the sun or in its own shade.
  vec3 land1 = textureLod(envMap, vec3(0., -1., 0.), ENVMAP_MAX_LOD).rgb * .62;
#ifdef WAKE
  land1 += vec3(.40, .31, .22) * .3183 * .62 * uRlSunL * max(0., dot(-h, uRlSun.xz));
#endif
  sky = mix(sky, land1, smoothstep(top + .10 + wSpread * .5, top * .5 - .06 - wSpread * .5, r.y) * smoothstep(.0, .14, top) * .9);
#if defined(SHIPS) && defined(HULLS)
  // Boats close by lie in it too: a simple body of each, looked up along the ray. The waves the picture cannot show draw it out and make its edge soft.
  for (int i = 0; i < HULLS; i++) {
    vec3 l = (uHull[i] * vec4(vW, 1.)).xyz * uShipHalf[i] + uShipMid[i]; float off = length(max(abs(l.xz) - vec2(1.8, 6.8), 0.)); if (off > 17.) continue;
    // Every dot looks along rays of its own, or their edges would lie in the water as lines inside each other. Far from the hull its picture is lost among the waves.
    float cover = 0., near1 = smoothstep(17., 5., off), loose = wSpread + .010 * off + .02; vec3 sum = vec3(0.);
    // What tears the picture is the water itself, not a die for each dot: that one was seen as a fine weave.
    vec4 torn1 = texture2D(tRipple, vW.xz / 1.3) * .6 + texture2D(tRipple, vW.zx / .47) * .4; float dice = clamp((torn1.a - .5) * 1.8 + .5, 0., 1.), aside = clamp((torn1.b - .5) * 1.8, -.5, .5);
    for (int k = 0; k < SHIP_RAYS; k++) {
      vec3 rn = reflect(-v, normalize(mix(wRoll, n, .40 + .75 * (float(k) + dice - .5) / float(max(SHIP_RAYS - 1, 1))))); rn.y = abs(rn.y) + .02 + loose * 1.05 * (float(k) + dice) / float(SHIP_RAYS); rn.xz += vec2(-rn.z, rn.x) * (aside + (fract(float(k) * .618) - .5) * .6) * loose * .9; vec3 d = normalize((uHull[i] * vec4(rn, 0.)).xyz * uShipHalf[i]); float along = -dot(l.xz, d.xz) / max(dot(d.xz, d.xz), .02), t0 = max(0., along - 8.); if (along < -8.) continue;
      float c = 0., s = .10, was = t0; vec3 at = l + d * t0;
      for (int j = 0; j < 15; j++) { float t1 = t0 + float(j) * 1.1; vec3 q1 = l + d * t1; float more1 = .02 + t1 * (.015 + loose * .20); float s1 = .10 + t1 * (.045 + wSpread * .55) + more1, in1 = shipAt(q1), c1 = smoothstep(-s1, s1, in1); if (c1 > c) { c = c1; at = q1; s = s1; was = t1; } if (in1 > s1) break; }
      if (c < .01) continue; for (float g = .55; g > .1; g *= .5) { vec3 b = l + d * (was - g); if (shipAt(b) > 0.) { was -= g; at = b; } }
      float w1 = .04 + s * .45, n2 = clamp((at.z - 2.5) / 4.5, 0., 1.), chine = .05 + 1.6 * n2 * n2 + .12 * max(0., (at.z + 1.) / 3.5) * (1. - n2), skin = smoothstep(-w1, w1, at.y - chine) * (1. - smoothstep(-w1, w1, at.y - 1.90)) * (1. - smoothstep(-w1, w1, at.y - chine - .60) * smoothstep(-3.8 - w1, -3. + w1, at.z) * smoothstep(w1, -w1, at.y - 1.45));
      vec3 pig = mix(uShipSkin[i].rgb, vec3(1., .52, .08), uShipSkin[i].a * smoothstep(w1, -w1, length(at.zy - vec2(-4.44, 1.15)) - .72)); mat3 back = mat3(uHull[i]); vec3 side = normalize((vec4(sign(at.x) * uShipHalf[i].x, (at.y < chine ? -.8 : .12) * uShipHalf[i].y, 0., 0.) * uHull[i]).xyz);
      // Lacquer throws on what lies on its own far side, and it shines where the sun meets it.
      vec3 e = mix(textureLod(envMap, reflect(rn, side), roughnessToMip(.42)).rgb, textureLod(envMap, side, roughnessToMip(.8)).rgb, .4), sun1 = .3183 * uRlSunL * max(0., dot(side, uRlSun));
      vec3 cc = mix(vec3(.022) * (e + sun1), pig * (e * 1.25 + sun1 * 1.15), skin); sum += cc * c; cover += c; }
    if (cover > 0.) sky = mix(sky, sum / cover, cover / float(SHIP_RAYS) * .94 * near1);
  }
#endif
  reflectedLight.indirectSpecular = sky * envMapIntensity * f * (1. - wFoam);
}
#elif defined(CUBE)
if (uCube > .5) { vec3 v = normalize(uEye - vW), r = reflect(-v, wN); r.y = abs(r.y); float f = .02 + .98 * pow(1. - saturate(dot(v, wN)), 5.); reflectedLight.indirectSpecular = textureLod(tCube, r, wRough * 5.).rgb * f * mix(1., .55, wRough) * (1. - wFoam); }
#endif
if (uMirror > .5 && abs(vW.y - uMirrorY) < 1.2) {
  vec4 mp = uMirrorM * vec4(vW.x, uMirrorY, vW.z, 1.); vec2 mu = mp.xy / mp.w + wN.xz * .07; vec3 seen = texture2D(tMirror, clamp(mu, .002, .998)).rgb;
  float nv = saturate(dot(normalize(uEye - vW), wN)), f = .02 + .98 * pow(1. - nv, 5.); reflectedLight.indirectSpecular = seen * f * (1. - wFoam);
}
#ifdef PUDDLE
reflectedLight.indirectSpecular *= 2.2 * smoothstep(-.002, .012, wDepth);
#endif
#include <aomap_fragment>`

/** Draws the scene upside down into a picture that the surface looks up. */
export class Mirror {
  readonly target: THREE.WebGLRenderTarget; readonly matrix = new THREE.Matrix4(); private readonly cam = new THREE.PerspectiveCamera(); busy = false; private wait = 3; private readonly hide: THREE.Object3D[] = []
  private readonly plane = new THREE.Plane(); private readonly clip = new THREE.Vector4(); private readonly q = new THREE.Vector4()
  constructor(private ctx: Ctx, private level: () => number, /** Size of its picture against the screen. */ private share = 0.42, mips = false) { this.target = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, generateMipmaps: mips, minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter }) }
  draw() {
    const { ctx, cam } = this, main = ctx.camera, r = ctx.renderer.three, y = this.level(), e = main.matrixWorld.elements; if (e[13]! < y + 0.05) return
    // The first pictures have to be drawn the usual way: shadows are made in them.
    if (this.wait-- > 0) return
    const W = Math.max(64, Math.round(ctx.renderer.width * ctx.renderer.scale * this.share)), H = Math.round(W / main.aspect); if (this.target.width !== W || this.target.height !== H) this.target.setSize(W, H)
    A.setFromMatrixPosition(main.matrixWorld); B.set(-e[8]!, -e[9]!, -e[10]!); cam.position.set(A.x, 2 * y - A.y, A.z); cam.up.set(-e[4]!, e[5]!, -e[6]!); cam.up.set(e[4]!, -e[5]!, e[6]!).negate(); C.set(A.x + B.x, 2 * y - A.y - B.y, A.z + B.z); cam.lookAt(C); cam.near = main.near; cam.far = main.far; cam.updateMatrixWorld(); cam.projectionMatrix.copy(main.projectionMatrix)
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse)
    // Nothing under the surface may show: the near plane is laid onto it.
    this.plane.setFromNormalAndCoplanarPoint(UP, C.set(0, y - 0.06, 0)).applyMatrix4(cam.matrixWorldInverse); const p = cam.projectionMatrix.elements, c = this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant), q = this.q
    q.x = (Math.sign(c.x) + p[8]!) / p[0]!; q.y = (Math.sign(c.y) + p[9]!) / p[5]!; q.z = -1; q.w = (1 + p[10]!) / p[14]!; c.multiplyScalar(2 / c.dot(q)); p[2] = c.x; p[6] = c.y; p[10] = c.z + 1; p[14] = c.w; cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert()
    const hide = this.hide; hide.length = 0; for (const o of ctx.scene.children) if (o.visible && (o.name === 'water' || o.name === 'foliage' || o.userData.noMirror)) hide.push(o)
    // The shadows of this picture belong to the main view, which is only about to draw them.
    const was = r.getRenderTarget(), auto = r.shadowMap.autoUpdate, due = r.shadowMap.needsUpdate, clear = r.autoClear; for (const o of hide) o.visible = false; r.shadowMap.autoUpdate = r.shadowMap.needsUpdate = false; r.autoClear = true; this.busy = true
    r.setRenderTarget(this.target); r.render(ctx.scene, cam); r.setRenderTarget(was); this.busy = false; r.shadowMap.autoUpdate = auto; r.shadowMap.needsUpdate = due; r.autoClear = clear; for (const o of hide) o.visible = true
  }
  dispose() { this.target.dispose() }
}
const FR = new THREE.Frustum(), PM = new THREE.Matrix4(), VM = new THREE.Matrix4(), BALL = new THREE.Sphere()
const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0)

/** Rings around the eye, fine near it and wide at the horizon. */
function disc(rings: number, seg: number, far: number) {
  const pos: number[] = [0, 0, 0], idx: number[] = []
  for (let r = 1; r <= rings; r++) { const d = 0.6 * ((far / 0.6) ** ((r - 1) / (rings - 1))); for (let s = 0; s < seg; s++) { const a = (s / seg) * TAU; pos.push(Math.cos(a) * d, 0, Math.sin(a) * d) } }
  const at = (r: number, s: number) => 1 + (r - 1) * seg + (s % seg)
  for (let s = 0; s < seg; s++) idx.push(0, at(1, s + 1), at(1, s))
  for (let r = 1; r < rings; r++) for (let s = 0; s < seg; s++) idx.push(at(r, s), at(r, s + 1), at(r + 1, s), at(r, s + 1), at(r + 1, s + 1), at(r + 1, s))
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(idx); return g
}
/** Fine water around a boat: a hand wide at the hull, coarser toward the edges. */
function patchMesh(q: number) {
  const [X, A1, B1] = PATCH, cells = q === 2 ? [96, 200] : q === 1 ? [64, 130] : [36, 72], pos: number[] = [], idx: number[] = [], bow = (u: number) => u * (0.42 + 0.58 * u * u); const [nx, nz] = cells as [number, number]
  for (let j = 0; j <= nz; j++) { const v = (j / nz) * 1.25 - 1, z = v < 0 ? A1 * bow(-v) : B1 * bow(v / 0.25); for (let i = 0; i <= nx; i++) { const u = (i / nx) * 2 - 1; pos.push(X * Math.sign(u) * bow(Math.abs(u)), 0, z); if (i < nx && j < nz) { const k = j * (nx + 1) + i; idx.push(k, k + nx + 1, k + 1, k + 1, k + nx + 1, k + nx + 2) } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(idx); return g
}
function ribbon(r: LandRoad) {
  const pos: number[] = [], nor: number[] = [], flow: number[] = [], idx: number[] = [], C = 6, hw = r.width / 2 + 2.4
  for (let i = 0; i < r.n; i++) { const u = i / (r.n - 1), h = r.heading(u); for (let c = 0; c <= C; c++) { const s = (c / C) * 2 - 1; pos.push(r.x[i]! + Math.cos(h) * s * hw, r.y[i]!, r.z[i]! - Math.sin(h) * s * hw); nor.push(0, 1, 0); flow.push(s, i * r.step); if (i < r.n - 1 && c < C) { const k = i * (C + 1) + c; idx.push(k, k + C + 1, k + 1, k + 1, k + C + 1, k + C + 2) } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 2)); g.setIndex(idx); g.computeBoundingSphere(); return g
}
function material(u: Record<string, { value: unknown }>, kind: 'open' | 'river' | 'puddle', parts: Record<string, string | number> = {}) {
  const m = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: kind !== 'puddle', roughness: 0.05, metalness: 0, side: kind === 'open' ? THREE.DoubleSide : THREE.FrontSide }); if (kind === 'river') m.defines!.RIVER = ''; if (kind === 'puddle') { m.defines!.PUDDLE = ''; m.polygonOffset = true; m.polygonOffsetFactor = m.polygonOffsetUnits = -2 }
  Object.assign(m.defines!, parts)
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace('#include <common>', VERT).replace('#include <begin_vertex>', VERT_POS)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', FRAG_PARS).replace('#include <map_fragment>', FRAG + PLAIN).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = wRough;').replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(wN, 0.)).xyz); vec3 nonPerturbedNormal = normal;').replace('#include <aomap_fragment>', FRAG_END)
  }
  m.customProgramCacheKey = () => `realwater${kind}`
  return m
}

export class Water {
  readonly object = new THREE.Group(); readonly level: number; waves: number
  private readonly trash: { dispose(): void }[] = []; private readonly eye = new THREE.Vector3(); private readonly wind = new THREE.Vector3(); private readonly swell: THREE.Vector4[]; private readonly phases: number[] | null; private readonly wv = { value: 1 }
  /** The short waves of an open sea. */ readonly field: Wavefield | null = null; private readonly far = new Float64Array(2)
  private readonly land: Lie | null; private readonly t: Terrain | null; private readonly mirror: Mirror | null = null; private readonly mirrorLevel = { value: 0 }; /** Places with open water: x, z, height, radius. */ private readonly wet: number[] = []
  /** The match clock instead of the one of the page, and a wind that stays. */ private readonly clock: (() => number) | null; private readonly turn: number | null; private readonly time: { value: number }
  /** What boats leave behind, and the boats themselves. */ private readonly wake: WaterWake | null = null; private readonly patch = { value: new THREE.Vector4(1e7, 1e7, 0, 1) }; private fine: THREE.Mesh | null = null; private readonly hulls: { of: THREE.Object3D; m: THREE.Matrix4; box: THREE.Matrix4 }[] = []
  /** Surroundings for reflections. Give it when it is ready; the option cube has to be there from the start, null is enough. */ cube: THREE.CubeTexture | null = null; private readonly cubeU = { tCube: { value: null as THREE.Texture | null }, uCube: { value: 0 } }
  private readonly clearAir: boolean
  constructor(readonly ctx: Ctx, o: WaterOptions = {}) {
    this.clearAir = !!o.clearAir; const t = (this.t = o.terrain ?? null), q = ctx.renderer.quality, kind = o.kind ?? 'lake', dry = t && !Number.isFinite(t.water) && o.level === undefined, sea = kind === 'sea'
    this.level = o.level ?? (t && !dry ? t.water : 0); this.waves = o.waves ?? 1; this.land = t ? null : measureLand(ctx, o.at ?? [0, 0], o.radius ?? 30)
    const f = t ? t.lieOfLand : this.land!, wind = shared.wind.value; this.clock = o.clock ?? null; this.turn = o.wind ?? null; this.time = this.clock ? { value: this.clock() } : shared.time
    this.phases = o.open ? seaPhases() : null; this.swell = o.open ? seaWaves(this.turn ?? Math.atan2(wind.x, wind.z === 0 ? 0 : wind.y)) : this.turn === null ? swell(wind.x, wind.z === 0 ? 0 : wind.y) : swell(1, 0, Math.PI / 2 - this.turn)
    const u = { tHeight: f.tHeight, uGrid: f.uGrid, uTime: this.time, uLevel: { value: this.level }, uMirrorY: this.mirrorLevel, uWaves: this.wv, uSwell: { value: this.swell }, uPhase: { value: this.phases ?? SWELL.map(() => 0) }, uEye: { value: this.eye }, uWindW: { value: this.wind }, uClear: { value: o.clear ?? (sea ? 3 : 2.2) }, uSurf: { value: sea ? 1 : 0.12 }, uDeep: { value: toColor(o.deep ?? (sea ? '#0f2024' : '#161f19')) }, uShallow: { value: toColor(o.shallow ?? (sea ? '#33453f' : '#3d3f2c')) }, tRipple: { value: rippleMap() }, tMirror: { value: null as THREE.Texture | null }, uMirror: { value: 0 }, uMirrorM: { value: new THREE.Matrix4() } }
    this.mirrorLevel.value = this.level; if (t && sea) t.sea = true
    const far = Math.log((o.reach ?? 2800) / 0.6) / Math.log(2800 / 0.6), parts: Record<string, string | number> = { SWELLS: this.swell.length }
    if (o.wake && o.open && !plain.on) { this.wake = o.wake; Object.assign(parts, { WAKE: '', PATCH_X: PATCH[0].toFixed(1), PATCH_A: PATCH[1].toFixed(1), PATCH_B: PATCH[2].toFixed(1) }); Object.assign(u, o.wake.uniforms, { uPatch: this.patch }) }
    if (o.surf) { const { x, z, size } = o.surf.area; parts.SURF = ''; Object.assign(u, { tSurf: { value: o.surf.map }, uSurfAt: { value: new THREE.Vector3(x, z, size) } }) }
    if (o.hulls?.length) {
      const one = new THREE.Vector3(1, 1, 1), bows: number[] = []
      for (const of of o.hulls.slice(0, 8)) {
        let h = of.userData.hull as WaterHull | undefined
        if (!h) { of.updateWorldMatrix(true, true); const b = new THREE.Box3(), back = new THREE.Matrix4().copy(of.matrixWorld).invert(), M = new THREE.Matrix4(); of.traverse((c) => { const g = (c as THREE.Mesh).geometry; if (g) { if (!g.boundingBox) g.computeBoundingBox(); b.union(g.boundingBox!.clone().applyMatrix4(M.multiplyMatrices(back, c.matrixWorld))) } }); h = { half: b.isEmpty() ? one : b.getSize(new THREE.Vector3()).multiplyScalar(0.5), middle: b.isEmpty() ? new THREE.Vector3() : b.getCenter(new THREE.Vector3()) } }
        this.hulls.push({ of, m: new THREE.Matrix4(), box: new THREE.Matrix4().makeScale(h.half.x, h.half.y, h.half.z).setPosition(h.middle) }); bows.push(h.bow ?? 0.9)
      }
      parts.HULLS = this.hulls.length; Object.assign(u, { uHull: { value: this.hulls.map((h) => h.m) }, uBow: { value: bows } }); if (o.wake && o.open && this.ctx.renderer.quality > 0) { parts.SHIPS = ''; parts.SHIP_RAYS = this.ctx.renderer.quality === 2 ? 5 : 1; Object.assign(u, { uShipSkin: { value: this.hulls.map((h) => (h.of.userData.hull as WaterHull | undefined)?.skin ?? new THREE.Vector4(0.4, 0.4, 0.4, 0)) }, uShipHalf: { value: this.hulls.map((h) => new THREE.Vector3().setFromMatrixScale(h.box)) }, uShipMid: { value: this.hulls.map((h) => new THREE.Vector3().setFromMatrixPosition(h.box)) } }) }
    }
    if (o.open && !plain.on) { parts.OPEN = ''; Object.assign(u, { uReach: { value: o.reach ?? 2800 } })
      if (q > 0 && !ctx.renderer.touch && Wavefield.able(ctx.renderer.three)) { const f1 = (this.field = new Wavefield()), v3 = (f: (i: number) => number) => `vec3(${[0, 1, 2].map((i) => f(i).toFixed(5)).join(', ')})`; this.trash.push(f1); Object.assign(u, { tSeaA: { value: f1.maps[0]!.texture }, tSeaB: { value: f1.maps[1]!.texture }, tSeaC: { value: f1.maps[2]!.texture }, uSeaL: { value: f1.sides } }); Object.assign(parts, { FIELD: '', SEA_TOP: v3((i) => FIELD_TILES[i]![1]), SEA_LOW: v3((i) => FIELD_TILES[i]![2]), SEA_STEEP: v3((i) => FIELD_STEEP[i]!), SEA_T0: FIELD_TILES[0][3].toFixed(3), SEA_T1: FIELD_TILES[1][3].toFixed(3), SEA_T2: FIELD_TILES[2][3].toFixed(3) }) } }
    if (o.cube !== undefined) { this.cube = o.cube; parts.CUBE = ''; Object.assign(u, this.cubeU) }
    if (sea && (o.glitter ?? o.reach !== undefined) && !plain.on) parts.GLITTER = ''
    const add = (g: THREE.BufferGeometry, m: THREE.Material, at = 6) => { const x = new THREE.Mesh(g, m); x.renderOrder = at; x.receiveShadow = true; x.userData.noBounce = true; this.object.add(x); this.trash.push(g, m); return x }
    if (t ? !dry : true) { const g = t ? disc(Math.round((q === 0 ? 40 : 84) * far), q === 0 ? 48 : 112, o.reach ?? 2800) : new THREE.PlaneGeometry((o.radius ?? 30) * 2, (o.radius ?? 30) * 2, 60, 60).rotateX(-Math.PI / 2), x = add(g, material(t ? u : { ...u, uEye: u.uEye }, 'open', parts)); x.frustumCulled = false }
    if (this.wake) { const x = (this.fine = add(patchMesh(q), material(u, 'open', { ...parts, PATCH: '' }))); x.frustumCulled = false; x.visible = false }
    if (t && (o.rivers ?? true)) for (const r of t.rivers) add(ribbon(r), material({ ...u, uWaves: { value: 0.75 }, uSurf: { value: 0 }, uClear: { value: (o.clear ?? 2.2) * 0.45 } }, 'river', { SWELLS: this.swell.length }))
    if (o.mirror ?? (q === 2 && !sea)) { this.mirror = new Mirror(ctx, () => this.mirrorLevel.value); u.tMirror.value = this.mirror.target.texture; u.uMirrorM.value = this.mirror.matrix; u.uMirror.value = 1; this.trash.push(this.mirror) }
    if (this.land) this.trash.push(...this.land.own)
    if (this.mirror) {
      if (!t) this.wet.push(o.at?.[0] ?? 0, o.at?.[1] ?? 0, this.level, o.radius ?? 30)
      else { const k = t.size / 40; if (!dry) for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) { const x = (i + 0.5) * k - t.size / 2, z = (j + 0.5) * k - t.size / 2; if (t.height(x, z) < this.level) this.wet.push(x, z, this.level, k) } for (const r of t.rivers) for (let i = 0; i < r.n; i += 5) this.wet.push(r.x[i]!, r.z[i]!, r.y[i]!, 11) }
    }
    this.object.add(new Hook(() => this.frame())); this.object.name = 'water'; ctx.scene.add(this.object)
  }
  private frame() {
    if (this.mirror?.busy) return
    this.eye.setFromMatrixPosition(this.ctx.camera.matrixWorld); this.wind.set(shared.wind.value.x, shared.wind.value.y, shared.wind.value.z); this.wv.value = this.waves
    if (this.clock) this.time.value = this.clock()
    if (this.clearAir) { let k = 0; for (const [x, z] of ROUND5) { const h = (this.t ? this.t.height(this.eye.x + x * 24, this.eye.z + z * 24) : this.level - 9) - this.level, s = clamp((4 - h) / 5); k += s * s * (3 - 2 * s) / 5 } const post = this.ctx.renderer.post as { clear?: number }; if (post.clear !== undefined) post.clear = k }
    if (this.turn !== null) this.wind.set(Math.sin(this.turn), Math.cos(this.turn), 1)
    if (this.wake) { this.wake.draw(this.ctx.renderer.three, this.time.value, this.eye); const h = this.wake.hero, on = h.on && Math.hypot(h.x - this.eye.x, h.z - this.eye.z, this.eye.y) < 700; this.fine!.visible = on; if (on) this.patch.value.set(h.x, h.z, Math.sin(h.yaw), Math.cos(h.yaw)); else this.patch.value.set(1e7, 1e7, 0, 1) }
    for (const h of this.hulls) if (!h.of.visible) h.m.makeScale(0, 0, 0).setPosition(9, 9, 9); else { h.of.updateWorldMatrix(true, false); h.m.multiplyMatrices(h.of.matrixWorld, h.box).invert() }
    this.field?.update(this.ctx.renderer.three, this.time.value)
    this.cubeU.tCube.value = this.cube; this.cubeU.uCube.value = this.cube ? 1 : 0
    if (!this.mirror || !this.inView()) return
    // One mirror serves the nearest water: the river beside you or the lake.
    let y = this.level, best = 90; const t = this.t; if (t) for (const r of t.rivers) { const n = r.nearest(this.eye.x, this.eye.z); if (n.distance < best) { best = n.distance; y = r.point(n.u)[1] } }
    this.mirrorLevel.value = y; this.mirror.draw()
  }
  private inView() {
    const cam = this.ctx.camera, w = this.wet; FR.setFromProjectionMatrix(PM.multiplyMatrices(cam.projectionMatrix, VM.copy(cam.matrixWorld).invert()))
    for (let i = 0; i < w.length; i += 4) { BALL.center.set(w[i]!, w[i + 2]!, w[i + 1]!); BALL.radius = w[i + 3]!; if (BALL.center.distanceToSquared(this.eye) < 160000 && FR.intersectsSphere(BALL)) return true }
    return false
  }
  /** Height of the surface, waves included. Use it to float boats and crates. t: seconds of the clock, for a moment that is not now. */
  height(x: number, z: number, t = this.clock ? this.clock() : shared.time.value) {
    const depth = this.level - (this.t ? this.t.height(x, z) : this.level - 9), k = clamp((depth - 0.4) / 6.6), calm = k * k * (3 - 2 * k) * this.waves; let y = this.level
    if (this.phases) { surfaceAt(this.swell, this.phases, x, z, t, calm, this.far); return y + this.far[0]! }
    for (const w of this.swell) y += Math.sin(x * w.x + z * w.y - t * w.w) * w.z * calm
    return y
  }
  /** The surface for one boat: height and how fast it rises. How deep the sea is there is only looked up again every few metres. */
  floater() {
    let cx = 1e9, cz = 1e9, calm = 0; const at = (x: number, z: number, t: number, out: Float64Array) => { if (Math.abs(x - cx) + Math.abs(z - cz) > 9) { cx = x; cz = z; const k = clamp((this.level - (this.t ? this.t.height(x, z) : this.level - 9) - 0.4) / 6.6); calm = k * k * (3 - 2 * k) } if (this.phases) surfaceAt(this.swell, this.phases, x, z, t, calm * this.waves, out); else { out[0] = this.height(x, z, t) - this.level; out[1] = (this.height(x, z, t + 0.02) - this.level - out[0]!) / 0.02 } out[0]! += this.level }, o = new Float64Array(2)
    return Object.assign((x: number, z: number, t: number) => { at(x, z, t, o); return o[0]! }, { both: at })
  }
  /** Metres of water over the ground, 0 on land. */
  depth(x: number, z: number) { return Math.max(0, this.level - (this.t ? this.t.height(x, z) : this.ctx.physics.groundAt(x, z, this.level + 1))) }
  dispose() { const post = this.ctx.renderer.post as { clear?: number }; if (this.clearAir && post.clear !== undefined) post.clear = 0; this.object.removeFromParent(); for (const x of this.trash) x.dispose() }
}
/** Sea or lake at the water level of a terrain, and its rivers. */
export const water = (ctx: Ctx, o?: WaterOptions) => new Water(ctx, o)

/** Places around the camera, for clearAir. */ const ROUND5 = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const
const pools = new WeakMap<Ctx, THREE.Material>()
/** A puddle with a ragged edge. Give it a flat place. */
export function puddle(ctx: Ctx, o: { at: Vec3; size?: number }): THREE.Mesh {
  let m = pools.get(ctx)
  if (!m) { const none = new THREE.DataTexture(new Float32Array([0]), 1, 1, THREE.RedFormat, THREE.FloatType); none.needsUpdate = true; m = material({ tHeight: { value: none }, uGrid: { value: new THREE.Vector4(0, 0, 1, 1) }, uTime: shared.time, uLevel: { value: 0 }, uWaves: { value: 0.3 }, uSwell: { value: swell(1, 0) }, uPhase: { value: SWELL.map(() => 0) }, uEye: { value: ctx.camera.position }, uWindW: { value: shared.wind.value }, uClear: { value: 0.1 }, uSurf: { value: 0 }, uDeep: { value: toColor('#1b1712') }, uShallow: { value: toColor('#2a241b') }, tRipple: { value: rippleMap() }, tMirror: { value: null }, uMirror: { value: 0 }, uMirrorY: { value: 0 }, uMirrorM: { value: new THREE.Matrix4() } }, 'puddle', { SWELLS: SWELL.length }); pools.set(ctx, m) }
  const s = o.size ?? 2, x = new THREE.Mesh(new THREE.PlaneGeometry(s, s).rotateX(-Math.PI / 2), m); x.position.set(o.at[0], o.at[1] + 0.012, o.at[2]); x.renderOrder = 4; x.receiveShadow = true; x.userData.noBounce = true; ctx.scene.add(x)
  return x
}
