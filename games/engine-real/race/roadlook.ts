import * as THREE from 'three'
import { hint } from '../../engine/plain'
import { sharedUniforms, tileSet, useRenderer } from '../surface'
import { LITTER } from './coast'
import { PATCH_H, PATCH_W, type RoadCourse } from './course'
import type { ContactShade } from './types'

// The skin of the road. The camera looks at it from 1.35 m for the whole race,
// so it is built the way a real road ages: two photos of asphalt that never lie
// the same way twice, repairs, joints and tar on top, then what cars leave
// behind (rubber on the best line, brake marks, polished tracks), then paint
// that wears off the high stones first, then sand from the edge. The verge
// beside it borrows the skin of the land, so that nobody finds the seam.

/** Attributes of the strip: aRoad metres along, metres left, half the asphalt, best line; aWear rubber, brakes, concrete below, share of the sky; aWay heading. */
export const CARS = 8

// ---- The dark under vehicles ------------------------------------------------

/** Shared by everything a car can stand on. */
const contact = { uCar: { value: Array.from({ length: CARS }, () => new THREE.Matrix4()) }, uCarHalf: { value: Array.from({ length: CARS }, () => new THREE.Vector4()) }, uCarWheel: { value: Array.from({ length: CARS }, () => new THREE.Vector4()) }, uCars: { value: 0 } }
const CONTACT = /* glsl */ `
uniform mat4 uCar[${CARS}]; uniform vec4 uCarHalf[${CARS}], uCarWheel[${CARS}]; uniform int uCars;
/** x: share of the sky that is left under and beside vehicles. y: the same for the sun, only where rubber meets the road. */
vec2 carShade(vec3 p){
  vec2 o = vec2(1.);
  for (int i = 0; i < uCars; i++) {
    vec4 h = uCarHalf[i]; vec3 q = (uCar[i] * vec4(p, 1.)).xyz; if (abs(q.x) > h.x + 2.5 || abs(q.z) > h.z + 2.5 || abs(q.y) > 3.) continue;
    // The body as a dark ceiling: nearly black below it, gone a metre beside it.
    vec2 d = max(abs(q.xz) - h.xz * vec2(.9, .93), 0.); float in1 = smoothstep(0., .5, min(h.x - abs(q.x), h.z - abs(q.z))), far = length(d);
    float dark = h.w * mix(.62 * exp(-far * 2.1), .9, in1);
    // Four tyres: x half the track, y front, z rear, w half the width.
    vec4 w = uCarWheel[i]; float z = q.z > (w.y + w.z) * .5 ? w.y : w.z; vec2 t = vec2(abs(q.x) - w.x, q.z - z), b = max(abs(t) - vec2(w.w, .05), 0.); float e = length(b);
    float touch = h.w * exp(-e * 11.), wide = h.w * .5 * exp(-e * 4.);
    o.x *= (1. - dark) * (1. - wide) * (1. - .8 * touch); o.y *= 1. - .85 * h.w * smoothstep(.05, .0, e);
  }
  return o;
}`
/** Darkness where vehicles stand. One set for all roads. up: metres of air under the tyres. */
export function contactShade(): ContactShade {
  const inverse = new THREE.Matrix4()
  return {
    get count() { return contact.uCars.value }, set count(n: number) { contact.uCars.value = Math.min(CARS, Math.max(0, n)) },
    set(i, object, half, wheels, up) {
      if (i >= CARS) return
      object.updateWorldMatrix(true, false); contact.uCar.value[i]!.copy(inverse.copy(object.matrixWorld).invert())
      contact.uCarHalf.value[i]!.set(half.x, half.y, half.z, 1 / (1 + Math.max(0, up) * 5)); const f = wheels[0], b = wheels[wheels.length - 1]
      if (f && b) contact.uCarWheel.value[i]!.set(Math.abs(f.x), f.z, b.z, 0.13)
      if (contact.uCars.value <= i) contact.uCars.value = i + 1
    },
  }
}

// ---- Shader parts -----------------------------------------------------------

const VERT = /* glsl */ `
#include <common>
attribute vec4 aRoad, aWear; attribute vec2 aWay; varying highp vec4 vRoad; varying vec4 vWear; varying vec2 vWay; varying highp vec3 vLand;`
const VERT_POS = '#include <begin_vertex>\nvRoad = aRoad; vWear = aWear; vWay = aWay; vLand = position;'

/** Light in the tunnel: a bulb every 14 m on both sides under the roof. */
const LAMPS = /* glsl */ `
uniform vec4 uTunnel; uniform vec3 uLamp;
vec3 lampLight(float s, float side, float up, vec3 n, vec3 along, vec3 across){
  if (s < uTunnel.x - 30. || s > uTunnel.y + 30.) return vec3(0.);
  float sum = 0., k = floor((s - uTunnel.x) / 14.);
  for (float i = -1.; i < 2.; i++) { float at = uTunnel.x + (k + i + .5) * 14.; if (at < uTunnel.x || at > uTunnel.y) continue; vec3 l = across * -side + along * (at - s) + vec3(0., uTunnel.z - up, 0.); float d = dot(l, l); sum += max(dot(n, l) * inversesqrt(d), 0.) / (d + 1.) ; }
  return uLamp * sum;
}`

const ROAD_PARS = /* glsl */ `
#include <common>
varying highp vec4 vRoad; varying vec4 vWear; varying vec2 vWay; varying highp vec3 vLand;
uniform sampler2D tMacro, tDetail, tA0, tA1, tB0, tB1, tC0, tC1, tPatch; uniform float uSA, uSB, uSC; uniform vec3 uLap; uniform vec4 uReal; uniform vec4 uAges;
vec3 gN, gL; float gR, gA, gD; ${LITTER} ${CONTACT} ${LAMPS}
float hash1(float n){ return fract(sin(n * 12.9898 + 4.1) * 43758.5453); }
vec4 hash4(float n){ return fract(sin(vec4(n * 12.9898, n * 78.233 + 4.1, n * 39.425 + 1.7, n * 57.13 + 9.3)) * 43758.5453); }
float lum(vec3 c){ return dot(c, vec3(.3, .6, .1)); }
/** A drawn line of half width w: sharp from near, never thinner than a pixel, only paler. */
float stripe(float d, float w, float px){ float r = max(px * .75, .002); return clamp((w + r - abs(d)) / (2. * r), 0., 1.) * min(1., w / r + .0); }
/** Photo without a grid of repeats: every few metres another part of it, joined along its own high and low spots. */
void tile(sampler2D tc, sampler2D tm, vec2 uv, vec2 ux, vec2 uy, float pick, out vec4 c, out vec4 m){
  float i = floor(pick), f = pick - i; vec2 oa = fract(vec2(i * .371, i * .713)), ob = fract(vec2(i + 1.) * vec2(.371, .713));
  if (f < .3) { c = textureGrad(tc, uv + oa, ux, uy); m = textureGrad(tm, uv + oa, ux, uy); return; }
  if (f > .7) { c = textureGrad(tc, uv + ob, ux, uy); m = textureGrad(tm, uv + ob, ux, uy); return; }
  vec4 c2 = textureGrad(tc, uv + ob, ux, uy), m2 = textureGrad(tm, uv + ob, ux, uy); c = textureGrad(tc, uv + oa, ux, uy); m = textureGrad(tm, uv + oa, ux, uy);
  f = smoothstep(.36, .64, f + (m2.w - m.w) * .5); c = mix(c, c2, f); m = mix(m, m2, f);
}`

const ROAD_COLOR = /* glsl */ `
{
  highp float s = vRoad.x; float side = vRoad.y, half1 = vRoad.z, e = half1 - abs(side); vec2 q = vec2(side, s), dx = dFdx(q), dy = dFdy(q); float dist = length(vViewPosition), px = max(length(dx), length(dy)), pxS = length(vec2(dx.x, dy.x)), pxL = length(vec2(dx.y, dy.y)), deck = vWear.z;
  vec4 m1 = texture2D(tMacro, mat2(.94, .34, -.34, .94) * q / 47.), m2 = texture2D(tMacro, mat2(.79, -.61, .61, .79) * q / 8.3 + .3), m3 = texture2D(tMacro, q.yx / 173. + .6), m4 = texture2D(tMacro, mat2(.6, .8, -.8, .6) * q / 2.1 + .7);
  // Streaks along the road: one wide set, one fine set.
  vec4 k1 = texture2D(tMacro, vec2(side / 9., s / 230.)), k2 = texture2D(tMacro, vec2(side / 3.4 + .37, s / 71. + .2));
  float ragged = (m2.r - .5) * .26 + (m4.g - .5) * .12; if (e < -.03 + ragged * (1. - deck) - .1 * (1. - deck)) discard;

  // Two photos of asphalt, the second one cracked, in patches.
  vec4 a, b, c, d; float pick = (m1.r + m3.g) * 4.5; tile(tA0, tA1, q / 1.7, dx / 1.7, dy / 1.7, pick, a, b); vec3 meanA = textureLod(tA0, vec2(.5), 12.).rgb;
  vec3 col = a.rgb / lum(meanA); vec2 slope = (b.xy * 2. - 1.) * uSA * .4; float h = b.w, r = b.z, ao = a.a;
  float old = smoothstep(.47, .66, m1.g * .5 + m3.r * .3 + m2.r * .2 + smoothstep(1.4, .2, e) * .16) * uAges.x * (1. - deck);
  if (old > .01) { tile(tB0, tB1, q / 3.8, dx / 3.8, dy / 3.8, pick * .7 + 3., c, d); vec3 meanB = textureLod(tB0, vec2(.5), 12.).rgb; float w = smoothstep(.2, .8, old + (d.w - .7) * .7 * step(.02, old) ); col = mix(col, c.rgb / lum(meanB), w); slope = mix(slope, (d.xy * 2. - 1.) * uSB * .3, w); h = mix(h, d.w, w); r = mix(r, d.z, w); ao = mix(ao, c.a, w); }
  { // The same photo much bigger: no even grey from afar.
    vec2 z = mat2(.8, .6, -.6, .8) * q / 7.9; vec3 f = textureGrad(tB0, z, mat2(.8, .6, -.6, .8) * dx / 7.9 * 2., mat2(.8, .6, -.6, .8) * dy / 7.9 * 2.).rgb; col *= mix(1., lum(f) / max(lum(textureLod(tB0, vec2(.5), 12.).rgb), .01), .45);
  }
  float grey = lum(col); col = mix(vec3(grey), col, .55); col = max(col * mix(1., pow(max(grey, .05), .45), smoothstep(40., 4., dist)), 0.);
  vec4 fine = texture2D(tDetail, q * 2.3); float nose = smoothstep(7., 1.5, dist); slope += (fine.xy * 2. - 1.) * .16 * nose; col *= 1. + (fine.z - .5) * .3 * nose; col = mix(col, min(col, vec3(1.3)), .8); // No stone shines like a star.
  // Loose light stones in the tar, polished by tyres.
  float stone = smoothstep(.62, .9, h) * smoothstep(30., 6., dist);
  vec3 tar = vec3(.0595, .0575, .0545) * (.8 + m1.b * .26 + m3.a * .16) * mix(vec3(1.), vec3(1.06, 1., .9), m2.a * .8); col *= tar; r = mix(.66, .96, r); col *= mix(1., .86 + .14 * ao, 1.);

  // Repairs. Every 27 m there may be one: a square that was cut out and filled, with tar around it.
  float cell = floor(s / 27.); vec4 H = hash4(cell); float tarred = 0.;
  if (H.x < .42 * uAges.y && deck < .5) {
    vec2 mid1 = vec2((H.y - .5) * 2. * (half1 - 1.6), (cell + .25 + H.z * .5) * 27.), hw = vec2(mix(.5, 1.7, H.w), mix(.7, 6., H.z * H.z)); vec2 g = abs(q - mid1) - hw + (m4.r - .5) * .06; float in1 = max(g.x, g.y), on = clamp(.5 - in1 / max(px, .004), 0., 1.);
    float young = fract(H.y * 7.7); col = mix(col, col * mix(.62, .98, young) * (1. + (fine.z - .5) * .2), on); r = mix(r, r * .94, on); tarred = max(tarred, stripe(in1 + (m4.g - .5) * .03, .028, px) * step(.35, young)); slope = mix(slope, slope * .7, on);
    slope += vec2(g.x > g.y ? sign(q.x - mid1.x) : 0., g.x > g.y ? 0. : sign(q.y - mid1.y)) * stripe(in1 - .01, .02, px) * .22;
  }
  // Trenches across the road, once in a while.
  { float c1 = floor(s / 163.); vec4 T = hash4(c1 + 77.); float g = abs(s - (c1 + .3 + T.x * .4) * 163. - side * (T.y - .5) * .14) - .22 - T.z * .2 + (m4.r - .5) * .04, on = clamp(.5 - g / max(pxL, .004), 0., 1.) * step(T.w, .5) * (1. - deck); col = mix(col, col * .72, on); tarred = max(tarred, stripe(g, .022, pxL) * step(T.w, .5) * (1. - deck)); }
  // Joints: where the two lanes meet, and where one day of paving met the next.
  tarred = max(tarred, stripe(side - .16 - (m1.r - .5) * .22 - (m2.g - .5) * .05, .011 + m1.a * .012, pxS) * .75 * (1. - deck)); { float c1 = floor(s / 121.), at = (c1 + hash1(c1 + 31.)) * 121.; tarred = max(tarred, stripe(s - at - (m4.r - .5) * .05 - side * .012, .012, pxL) * .85 * (1. - deck)); }
  // Cracks that were filled with hot tar: thin shining snakes.
  { float zone = smoothstep(.56, .7, m3.b * .6 + m1.a * .4) * uAges.z * (1. - deck); if (zone > .01) { vec2 z = mat2(.35, .94, -.94, .35) * q / 21. + (m2.rg - .5) * .02; float v = texture2D(tMacro, z).r, g = max(fwidth(v), 1e-5), w = abs(v - .5) / g * px; tarred = max(tarred, stripe(w, .019 + .012 * m4.b, px) * zone * smoothstep(42., 12., dist)); } }
  col = mix(col, vec3(.0165, .0162, .016), tarred * .9); r = mix(r, .86, tarred); slope *= 1. - tarred * .75;

  // Traffic of many years: two smooth tracks in each lane, a dark drip of oil between them.
  float lane = abs(side) - half1 * .5, track = exp(-pow((abs(lane) - .76) / .27, 2.)); r -= .075 * track * (.5 + k1.b); col *= 1. + (stone * .1 - .05) * track; { float faint = track * smoothstep(.3, .75, k2.r * .6 + k1.b * .5) * (1. - deck * .5); col *= 1. - .3 * faint; r -= .05 * faint; } slope *= 1. - .22 * track; col *= 1. - .3 * exp(-lane * lane / .09) * (.3 + k2.b); col *= mix(1., .74 + .52 * smoothstep(.25, .75, k1.r * .55 + m1.r * .45), smoothstep(4., 30., dist) * .8 + .2);
  // Rubber of the race. Where the cars all turn in it is nearly black and shines like wet stone against the light.
  float off = side - vRoad.w, two = exp(-pow((abs(off) - .8) / .3, 2.)), all = exp(-off * off / 2.9), rub = clamp(vWear.x * (two * .62 + all * .72) * (.42 + .95 * k1.b * .6 + k2.b * .45) + (m2.r - .5) * .12 * vWear.x, 0., 1.);
  // Brake marks: long pairs before a bend, each from another car.
  float mark = vWear.y * exp(-off * off / 5.) * smoothstep(.56, .8, k2.b * .72 + k1.b * .34) * smoothstep(.2, .55, texture2D(tMacro, vec2(side / 5. + .1, s / 160. + .5)).a);
  rub = max(rub, mark * .95); col = mix(col, vec3(.0205, .0198, .0196) * (.8 + grey * .25), rub * .74); r = mix(r, .47 + .12 * (1. - h), rub * .8); slope *= 1. - .55 * rub;

  // What the seed laid on the road.
  vec4 P = texture2D(tPatch, vec2(s / uLap.x, (side + 8.) / 16.)); col *= 1. - .42 * smoothstep(.35, .6, P.b + (m4.g - .5) * .2); r = mix(r, .55, P.g * .6); col *= 1. - P.g * .12; slope *= 1. - P.g * .4;

  { float l = lum(col), top = .07; col = mix(vec3(l) * vec3(1.05, 1., .93), col, .6); if (l > top) col *= (top + (l - top) * .15) / l; }

  // Paint, thick between the stones, gone on top of them.
  float fresh = 0., worn = m2.g * .5 + m4.r * .3 + h * .34 + (rub + track * .35) * .55 + m1.a * .16, keep = smoothstep(.98, .62, worn), line = 0.;
  line = max(line, stripe(e - .3 - (m1.r - .5) * .02, .065, pxS));
  float start = min(s, uLap.x - s), period = mod(s, 12.); line = max(line, stripe(side, .055, pxS) * clamp((1.9 - abs(period - 6.)) / max(pxL, .02) + .5, 0., 1.) * step(64., start) * .9);
  if (start < 64. && s > 100.) { // Eight places on the grid.
    fresh = .4; float back = uLap.x - s; for (int i = 0; i < 8; i++) { float right = float(i & 1), z = back - 7. - float(i >> 1) * 8. - right * 3. + 2.75, x = side - (right > .5 ? -2.4 : 2.4); line = max(line, max(stripe(z, .07, pxL) * step(abs(x), 1.25), stripe(abs(x) - 1.18, .07, pxS) * step(0., z) * step(z, 1.1))); }
  }
  if (start < 1.2) { vec2 g = floor(vec2(side, s < 100. ? s : s - uLap.x) / .5); line = max(line, step(start, .999) * mod(g.x + g.y, 2.) * step(.12, e)); fresh = .72; }
  line *= mix(keep, 1., fresh); vec3 paint = vec3(.44, .42, .375) * (.72 + m4.b * .3) * (1. - .5 * rub) * mix(.6, 1., ao); col = mix(col, paint, line * .93); r = mix(r, .62, line); slope *= 1. - .45 * line;

  // Sand and dust from the edge, first into the low spots.
  float dusty = clamp(smoothstep(.95, -.05, e + (m2.r - .5) * 1.1 + (m1.g - .5) * .8 + (k2.b - .5) * .5) * .9 + smoothstep(2.4, .4, e) * .16, 0., 1.) * mix(1., .55, deck) * (1. - rub * .8), sand = clamp(P.r * 1.35 + (m2.g - .5) * .6 * step(.02, P.r) + (m4.r - .5) * .4 * step(.02, P.r), 0., 1.) * smoothstep(.02, .2, P.r);
  float lie = clamp(max(smoothstep(.25, .95, dusty + (.62 - h) * .5 * dusty), sand * .9), 0., 1.), stones = smoothstep(.4, .75, max(P.a * sand, smoothstep(.42, .02, e + (m2.r - .5) * .5) * (1. - deck) * .9) + (m4.g - .5) * .5);
  vec3 dust = mix(vec3(.2, .163, .117), vec3(.155, .142, .125), m1.b) * (.8 + m4.a * .35); col = mix(col, dust * (.55 + .45 * grey), lie * .82); r = mix(r, .97, lie); slope *= 1. - .5 * lie;
  if (stones > .02) { vec4 g0 = textureGrad(tC0, q / 1.15 + .4, dx / 1.15, dy / 1.15), g1 = textureGrad(tC1, q / 1.15 + .4, dx / 1.15, dy / 1.15); float on = smoothstep(.0, .18, stones - 1. + g1.w * .9 + .25); vec3 g = g0.rgb / lum(textureLod(tC0, vec2(.5), 12.).rgb) * dust * .92; col = mix(col, g, on); slope = mix(slope, (g1.xy * 2. - 1.) * uSC * 1.1, on); r = mix(r, .93, on); h = mix(h, g1.w, on); ao = mix(ao, g0.a, on); }
  col *= mix(1., .8, smoothstep(.1, -.06, e) * (1. - deck));
  if (dist < 22.) { vec4 l = litter(q, px, .3 * smoothstep(1.1, .05, e + (m2.r - .5)) + .006, .22 * smoothstep(1.3, .1, e + (m2.g - .5) * 1.2) * (.3 + m1.a) + .003); l.a *= smoothstep(22., 13., dist); col = mix(col, l.rgb * .8, l.a); r = mix(r, .95, l.a); }

  float wet = uReal.x; if (wet > .01) { col *= 1. - .45 * wet; r = mix(r, mix(.3, .06, smoothstep(.55, .35, m1.a * .6 + m2.r * .4 - wet * .2)), wet * (1. - .3 * h)); slope *= 1. - .7 * wet; }
  // Bumps that are smaller than a pixel make the surface duller, not noisier.
  float lost = smoothstep(5., 60., dist); r = clamp(r + lost * .05, .06, 1.); slope *= 1. - lost * .5;
  vec3 N = normalize((vec4(vNormal, 0.) * viewMatrix).xyz), along = vec3(vWay.x, 0., vWay.y), across = vec3(vWay.y, 0., -vWay.x); gN = normalize(N - (across * slope.x + along * slope.y)); gR = r;
  vec2 shade = carShade(vLand); gA = mix(1., ao, .6) * shade.x * vWear.w; gD = shade.y * smoothstep(.3, .9, vWear.w) * mix(1., smoothstep(.1, .55, h), .3 * smoothstep(14., 3., dist)); diffuseColor.rgb = col; gL = col * lampLight(s, side, 0., gN, along, across) * shade.x;
}`
const ROAD_PLAIN = /*@__PURE__*/ hint(`
  float e = vRoad.z - abs(vRoad.y), off = vRoad.y - vRoad.w; if (e < -.12) discard; diffuseColor.rgb = mix(vec3(.062, .06, .057), vec3(.024), clamp(vWear.x * exp(-off * off / 2.9), 0., .7));
  if (abs(e - .3) < .07) diffuseColor.rgb = vec3(.4, .38, .34); open = vWear.w;`)

// The sky alone paints the shade blue. Rock, dust and the lit side of the valley send warm light back into it.
const LIGHT_END = '#include <aomap_fragment>\n{ vec3 a = reflectedLight.indirectDiffuse, b = reflectedLight.indirectSpecular; reflectedLight.indirectDiffuse = mix(a, dot(a, vec3(.3, .6, .1)) * vec3(1.2, .972, .82), .92); reflectedLight.indirectSpecular = mix(b, dot(b, vec3(.3, .6, .1)) * vec3(1.15, .985, .84), .9); }\nreflectedLight.indirectDiffuse *= gA; reflectedLight.indirectSpecular *= gA * mix(1., gA, .5);'
const LIGHT_SUN = '#include <lights_fragment_begin>\nreflectedLight.directDiffuse *= gD; reflectedLight.directSpecular *= gD;'
const NORMAL = 'normal = normalize((viewMatrix * vec4(gN, 0.)).xyz);'

/** Values that belong to a course: its patches, its length, its tunnel. */
export interface RoadLook { road: THREE.MeshStandardMaterial; verge: THREE.Material; /** Lamps in the tunnel, 0 to 1. */ lamps: { value: THREE.Color }; tunnel: { value: THREE.Vector4 }; /** How old: cracks, repairs, tar, 0 to 1 each. */ ages: { value: THREE.Vector4 }; update(): void; dispose(): void }

/** land: the skin of the coast, so that the verge is the same ground. */
export function roadLook(course: RoadCourse, land: THREE.Material | null): RoadLook {
  const patch = new THREE.DataTexture(course.patchMap, PATCH_W, PATCH_H); patch.wrapS = THREE.RepeatWrapping; patch.wrapT = THREE.ClampToEdgeWrapping; patch.minFilter = patch.magFilter = THREE.LinearFilter; patch.needsUpdate = true
  let laid = course.laid
  const own = { tPatch: { value: patch }, uLap: { value: new THREE.Vector3(course.length, 0, 0) }, uTunnel: { value: new THREE.Vector4(-1e4, -1e4, 5, 0) }, uLamp: { value: new THREE.Color(0, 0, 0) }, uAges: { value: new THREE.Vector4(1, 1, 1, 0) }, ...contact }
  const road = new THREE.MeshStandardMaterial({ roughness: 0.9 }), A = tileSet('asphalt'), B = tileSet('asphalt-cracked'), C = tileSet('dirt-stony')
  road.onBeforeCompile = (s, r) => {
    useRenderer(r); Object.assign(s.uniforms, sharedUniforms({ value: new THREE.Vector4() }), own, { tA0: A.color, tA1: A.map, tB0: B.color, tB1: B.map, tC0: C.color, tC1: C.map, uSA: A.slope, uSB: B.slope, uSC: C.slope })
    s.vertexShader = s.vertexShader.replace('#include <common>', VERT).replace('#include <begin_vertex>', VERT_POS)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', ROAD_PARS).replace('#include <color_fragment>', ROAD_COLOR + ROAD_PLAIN).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;').replace('#include <normal_fragment_maps>', NORMAL).replace('#include <lights_fragment_begin>', LIGHT_SUN).replace('#include <aomap_fragment>', `${LIGHT_END}\nreflectedLight.indirectDiffuse += gL;`)
  }
  road.customProgramCacheKey = () => 'raceroad'
  const verge = land ? vergeOf(land, own) : plainVerge(own)
  return {
    road, verge, lamps: own.uLamp, tunnel: own.uTunnel, ages: own.uAges,
    update() { if (laid !== course.laid) { laid = course.laid; patch.needsUpdate = true } },
    dispose() { patch.dispose(); road.dispose(); verge.dispose() },
  }
}

// ---- The verge ---------------------------------------------------------------

const VERGE_VERT = /* glsl */ `
#include <common>
attribute vec4 aRoad, aWear; attribute vec2 aWay, aFar; varying highp vec4 vRoad; varying vec4 vWear; varying vec2 vWay; varying highp vec3 vLand; varying highp vec2 vFar;`
const VERGE_POS = '#include <begin_vertex>\nvRoad = aRoad; vWear = aWear; vWay = aWay; vLand = position; vFar = aFar;'
/** Lays gravel, dust and what the drains left over the ground of the land. vRoad.w is the face of the edge here, vWear.xy: metres to the rim, share of the kerb. */
const VERGE_TOP = /* glsl */ `
{
  float e = abs(vRoad.y) - vRoad.z, face = vRoad.w - abs(vRoad.y); vec2 q = vec2(vRoad.y, vRoad.x), dx = dFdx(q), dy = dFdy(q);
  vec4 m1 = texture2D(tMacro, mat2(.8, .6, -.6, .8) * q / 19.), m2 = texture2D(tMacro, mat2(.6, -.8, .8, .6) * q / 5.3 + .4); vec3 mean = textureLod(tC1, vec2(.5), 12.).rgb;
  float on = smoothstep(.7, .4, smoothstep(.4, 4.5, e) * .5 + (m1.g - .5) * .5 + (m2.r - .5) * .45 - smoothstep(.0, 1.2, face) * .3);
  on = max(on, smoothstep(.5, .1, e + (m2.g - .5) * .5)) * smoothstep(-1.4, .0, face + (m2.g - .5) * 1.2);
  if (on > .01) {
    float size = 1.5; vec4 a = textureGrad(tC1, q / size, dx / size, dy / size), b = textureGrad(tM1, q / size, dx / size, dy / size), a2 = textureGrad(tC1, q.yx / 4.7 + .3, dx.yx / 4.7, dy.yx / 4.7);
    float k = smoothstep(.1, .5, on + (b.w - .55) * .8 * step(.02, on) ), far = lum1(a2.rgb) / lum1(mean); vec3 c = a.rgb / lum1(mean) * mix(vec3(.2, .168, .125), vec3(.168, .156, .14), m1.b) * (.72 + .3 * far) * (.86 + m2.b * .28);
    // Sand lies between the stones in long drifts.
    float drift = smoothstep(.45, .7, texture2D(tMacro, vec2(q.x / 3.1, q.y / 14.)).g * .6 + m2.r * .4 + (.5 - b.w) * .3); c = mix(c, vec3(.225, .182, .13) * (.78 + .3 * m1.a), drift * .7);
    // Fine dust near the road, and what the wind left at the wall.
    float fine = max(smoothstep(.9, .1, e + (m2.a - .5) * .9), smoothstep(.5, .0, face + (m1.a - .5) * .5) * .8) * .7; c = mix(c, vec3(.215, .176, .128) * (.8 + m2.g * .3), fine);
    vec2 t = (b.xy * 2. - 1.) * uS1 * (1. - .6 * fine) * (1. - .6 * drift); vec3 N1 = normalize((vec4(vNormal, 0.) * viewMatrix).xyz);
    diffuseColor.rgb = mix(diffuseColor.rgb, c, k); gN = normalize(mix(gN, normalize(N1 - vec3(vWay.y, 0., -vWay.x) * t.x - vec3(vWay.x, 0., vWay.y) * t.y), k)); gR = mix(gR, .95, k); gA = mix(gA, mix(.6, 1., a.a), k);
  }
  // Trodden, dry growth: flatter and paler than the wild ground behind the edge.
  { float grown = (1. - on) * smoothstep(3., .0, face * -1.); gN = normalize(mix(gN, normalize((vec4(vNormal, 0.) * viewMatrix).xyz), .7 * grown)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.17, .138, .085) * (.7 + m2.b * .6), .55 * grown); }
  { float far = length(vViewPosition); if (far < 20.) { float px = max(length(dx), length(dy)), foot = smoothstep(.7, .0, abs(face)); vec4 l = litter(q, px, .22 + .5 * foot + .3 * (1. - on), .05 + .3 * foot + .1 * m2.a); l.a *= smoothstep(20., 12., far); diffuseColor.rgb = mix(diffuseColor.rgb, l.rgb, l.a); } }
  // The road ends in a broken edge that throws a line of shade.
  diffuseColor.rgb *= mix(1., .62, smoothstep(.1, .0, e) * (1. - vWear.y)); gA *= mix(1., .55, smoothstep(.14, -.02, e)) * mix(1., .7, smoothstep(.25, .0, abs(face)));
  vec2 shade = carShade(vLand); gA *= shade.x * vWear.w; gD = shade.y;
}`

function vergeOf(land: THREE.Material, own: Record<string, THREE.IUniform>): THREE.Material {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95 })
  m.onBeforeCompile = (s, r) => {
    const vert = s.vertexShader; land.onBeforeCompile(s, r)
    Object.assign(s.uniforms, own, { uCut: { value: 0 } }); if (s.uniforms.uHoleHalf) s.uniforms.uHoleHalf = { value: (s.uniforms.uHoleHalf.value as THREE.Vector3[]).map(() => new THREE.Vector3()) }
    s.vertexShader = vert.replace('#include <common>', VERGE_VERT).replace('#include <begin_vertex>', VERGE_POS)
    const put = (from: string | RegExp, to: string) => { const f = s.fragmentShader.replace(from, () => to); if (f === s.fragmentShader) console.warn('The verge of the road does not fit the skin of the coast any more:', String(from).slice(0, 60)); s.fragmentShader = f }
    put('varying highp vec3 vLand;', `varying highp vec3 vLand; varying highp vec4 vRoad; varying vec4 vWear; varying vec2 vWay; varying highp vec2 vFar; float gD; float lum1(vec3 c){ return dot(c, vec3(.3, .6, .1)); } ${CONTACT}`)
    // Inside the rim the table holds only a bed for the road. What grows there is read from the land beyond the rim, mirrored, and the lie of the ground from the strip itself.
    put(/vec4 lie = texture\(tLand, vec3\(at, 0\.\)\), on = texture\(tLand, vec3\(at, 1\.\)\);/, 'vec2 afar = (vFar - uGrid.xy) / (uGrid.z * uGrid.w) + .5 / uGrid.w; vec4 lie = texture(tLand, vec3(afar, 0.)), on = texture(tLand, vec3(afar, 1.)); lie.xy = mix(lie.xy, normalize((vec4(vNormal, 0.) * viewMatrix).xyz).xz * .5 + .502, smoothstep(.0, 1.5, vWear.x));')
    put('float roughnessFactor = gR;', `${VERGE_TOP}\nfloat roughnessFactor = gR;`)
    put('#include <lights_fragment_begin>', LIGHT_SUN)
  }
  m.customProgramCacheKey = () => `raceverge${land.customProgramCacheKey()}`
  return m
}
/** For tests without the coast: bare stony ground. */
function plainVerge(own: Record<string, THREE.IUniform>): THREE.Material {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, color: '#7a6c55' }), C = tileSet('dirt-stony')
  m.onBeforeCompile = (s, r) => {
    useRenderer(r); Object.assign(s.uniforms, sharedUniforms({ value: new THREE.Vector4() }), own, { tC1: C.color, tM1: C.map, uS1: C.slope }); s.vertexShader = s.vertexShader.replace('#include <common>', VERGE_VERT).replace('#include <begin_vertex>', VERGE_POS)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying highp vec3 vLand; varying highp vec4 vRoad; varying vec4 vWear; varying vec2 vWay; varying highp vec2 vFar; uniform sampler2D tMacro, tC1, tM1; uniform float uS1; ${LITTER} vec3 gN; float gR, gA, gD; float lum1(vec3 c){ return dot(c, vec3(.3, .6, .1)); } ${CONTACT}`).replace('#include <color_fragment>', `gN = normalize((vec4(vNormal, 0.) * viewMatrix).xyz); gR = .95; gA = 1.;\n${VERGE_TOP}`).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;').replace('#include <normal_fragment_maps>', NORMAL).replace('#include <lights_fragment_begin>', LIGHT_SUN).replace('#include <aomap_fragment>', LIGHT_END)
  }
  m.customProgramCacheKey = () => 'raceverge0'
  return m
}
