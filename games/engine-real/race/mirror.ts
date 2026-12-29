import * as THREE from 'three'
import { plain } from '../../engine/plain'
import type { Ctx } from '../../engine/types'
import { realLight } from '../light'
import { HAZE, MOODS } from '../sky'
import type { Mirror } from './types'

// What a lacquered car sees of the coast. The real world is far too rich to be
// drawn six times in a picture, and it only stands where the player looks. So
// there is a second, small world: road, rails, walls, cliffs, tunnel and sea with
// finished light in every corner of their triangles, and boxes for the rivals.
// The plants are the real ones, as the flat pictures that trees.ts has of them,
// the sky is the real one, and the hills are read from the ground of the game.
// It is drawn into a live cube at the vehicle. Paint, glass and carbon read that
// cube, the sharper the smoother they are.

/** Dots along a face of the cube, by quality. A vehicle that stands or creeps gets the finer one: then people look at it from close by. */
const SIZE = [96, 256, 512] as const, FINE = 1024, CREEP = 6
/** Metres after which the old faces say nothing about the new place. */
const JUMP = 9
/** Where the weak machines look: around, seldom up or down. One face a picture. */
const TURNS = [0, 4, 1, 5, 2, 0, 4, 1, 5, 3]
/** And the middle ones: two faces a picture. */
const PAIRS = [[4, 0], [5, 1], [2, 3]]
const LAMPS = 4
/** Metres around the vehicle in which pines have limbs and needles in the mirror. */
const BUSHY = 48

/** Read by every material that shows the mirror. One vehicle per page is looked at from close up, so there is one cube. */
export const mirrorUniforms = {
  tMirror: { value: null as THREE.CubeTexture | null },
  /** 1 when there is a cube, dots along a face, height of the ground under it, share of the sky for places without a cube. */ uMirror: { value: new THREE.Vector4(0, 256, 0, 1) },
  /** Where each face was drawn from. */ uMirrorAt: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) },
  /** Where the vehicle is now. */ uMirrorNow: { value: new THREE.Vector3() },
  /** 0: one look. 1: four looks around the middle. 2: smooth looks where the picture is stretched. */ uMirrorFine: { value: 1 },
  /** Lamps in a tunnel: place, radius of the bulb. */ uMirrorLamp: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4(0, -1e4, 0, 0)) },
  uMirrorLampC: { value: new THREE.Color(0, 0, 0) },
  /** Light that a road in the sun sends up. */ uMirrorRoad: { value: new THREE.Color(0, 0, 0) },
}

/**
 * For the fragment shader of a material. p, r and n are in the world.
 * mirrorLook: light that comes from direction r to place p, blurred by the roughness. mirrorAround: light that falls on a matt surface, divided by pi.
 */
export const MIRROR_READ = /* glsl */ `
uniform samplerCube tMirror; uniform vec4 uMirror, uMirrorLamp[${LAMPS}]; uniform vec3 uMirrorAt[6], uMirrorNow, uMirrorLampC, uMirrorRoad; uniform float uMirrorFine;
int mirrorFace(vec3 r){ vec3 a = abs(r); return a.x > a.y && a.x > a.z ? (r.x > 0. ? 0 : 1) : a.y > a.z ? (r.y > 0. ? 2 : 3) : (r.z > 0. ? 4 : 5); }
/** The cube was drawn from the middle of the car. A door sees the road beside it from another place: the ray is followed to the ground, or 40 m far.
 * Faces of the smallest cube are a few pictures old. What stands beside the road is looked up where it stands; the road runs on alike, and the shade of the car on it travels with the car. */
vec3 mirrorWay(vec3 p, vec3 r){
  float t = r.y < -.02 ? clamp((uMirror.z - p.y) / r.y, .05, 40.) : 40.;
  return r * t + p - mix(uMirrorAt[mirrorFace(r)], uMirrorNow, smoothstep(-.01, -.08, r.y));
}
/** The finest picture, read with a curve through sixteen dots (Catmull and Rom, five looks). A panel shows a dot of the cube eight dots wide: read plainly, every outline in it is a staircase. */
vec3 mirrorSharp(vec3 d){
  float n = uMirror.y; vec3 a = abs(d), u, v; float m = max(a.x, max(a.y, a.z)); d /= m;
  if (a.x >= m) { u = vec3(0., 0., 1.); v = vec3(0., 1., 0.); } else if (a.y >= m) { u = vec3(1., 0., 0.); v = vec3(0., 0., 1.); } else { u = vec3(1., 0., 0.); v = vec3(0., 1., 0.); }
  vec2 s = vec2(dot(d, u), dot(d, v)), t = (s * .5 + .5) * n - .5, i = floor(t), f = t - i; vec3 o = d - u * s.x - v * s.y;
  // Half of it a softer curve (B-spline): the cube has no smoothing of its own, and a door would show the steps of its dots.
  vec2 e = 1. - f, w0 = mix(f * (-.5 + f * (1. - .5 * f)), e * e * e / 6., .55), w1 = mix(1. + f * f * (-2.5 + 1.5 * f), (4. + f * f * (3. * f - 6.)) / 6., .55), w3 = mix(f * f * (-.5 + .5 * f), f * f * f / 6., .55), w2 = 1. - w0 - w1 - w3, w = w1 + w2, k = 2. / vec2(n);
  vec2 p0 = (i - .5) * k - 1., p1 = (i + .5 + w2 / w) * k - 1., p3 = (i + 2.5) * k - 1.;
#define MIRROR_AT(X, Y) textureLod(tMirror, o + u * (X) + v * (Y), 0.).rgb
  vec3 mid = MIRROR_AT(p1.x, p1.y), c = mid * w.x * w.y + MIRROR_AT(p0.x, p1.y) * w0.x * w.y + MIRROR_AT(p3.x, p1.y) * w3.x * w.y + MIRROR_AT(p1.x, p0.y) * w.x * w0.y + MIRROR_AT(p1.x, p3.y) * w.x * w3.y;
  // Beside the glare of the sun on the sea the curve would swing below black.
  return max(c / (w.x * w.y + (w0.x + w3.x) * w.y + w.x * (w0.y + w3.y)), mid * .4);
}
/** Light from direction r. A bent panel squeezes the picture: there the smaller ones are read, or outlines would sparkle. */
vec3 mirrorLook(vec3 p, vec3 r, float rough){
  vec3 d = normalize(mirrorWay(p, r)), ex = dFdx(d), ey = dFdy(d); float top = log2(uMirror.y), foot = sqrt(length(ex) * length(ey)) * .6 + max(length(ex), length(ey)) * .25, lod = log2(max(max(1.5 * rough * rough, min(foot * .5, .06)) * uMirror.y, 1.));
  lod = min(lod, top - 1.);
  if (uMirrorFine < .5) return textureLod(tMirror, d, lod).rgb;
  if (uMirrorFine > 1.5 && lod < .7) return mirrorSharp(d);
  // Four looks around the middle hide the steps along edges and the coarse dots of the small pictures.
  vec3 a = normalize(cross(d, abs(d.y) > .8 ? vec3(1., 0., 0.) : vec3(0., 1., 0.))), b = cross(d, a); float s = exp2(lod) / uMirror.y * 1.25; lod = max(lod - .2, 0.);
  return (textureLod(tMirror, d + (a + b * .4) * s, lod).rgb + textureLod(tMirror, d - (a + b * .4) * s, lod).rgb + textureLod(tMirror, d + (b - a * .4) * s, lod).rgb + textureLod(tMirror, d - (b - a * .4) * s, lod).rgb) * .25;
}
vec3 mirrorAround(vec3 n){
  // The two smallest pictures have one and four dots a side: blended, that is close to the light on a matt ball.
  float top = log2(uMirror.y); return mix(textureLod(tMirror, n, top).rgb, textureLod(tMirror, n, top - 1.).rgb, .4);
}
/** Bulbs under the roof of a tunnel: sharp in the lacquer, soft in the pigment. */
vec3 mirrorLamps(vec3 p, vec3 r, vec3 n, float rough, out vec3 soft){
  vec3 c = vec3(0.); soft = vec3(0.);
  if (uMirrorLampC.r + uMirrorLampC.g + uMirrorLampC.b <= 0.) return c;
  for (int i = 0; i < ${LAMPS}; i++) {
    vec3 l = uMirrorLamp[i].xyz - p; float far = length(l), w = uMirrorLamp[i].w; if (w <= 0.) continue; l /= far;
    float size = w / far, blur = size + rough * rough * 1.6, miss = acos(clamp(dot(l, r), -1., 1.));
    c += uMirrorLampC * smoothstep(blur * 1.25, blur * .6, miss) * (size * size) / (blur * blur);
    soft += uMirrorLampC * max(dot(n, l), 0.) * size * size;
  }
  return c;
}`

// ---- The small world --------------------------------------------------------

const AIR = /* glsl */ `
${HAZE}
uniform vec4 uRlAir; uniform float uDense;
vec3 aired(vec3 c, vec3 ray){
  float h = ray.y / uRlAir.z, k = abs(h) < .001 ? 1. - h * .5 : (1. - exp(-h)) / h, f = uRlAir.w * (1. - exp(-uDense * exp(-max(cameraPosition.y - uRlAir.y, 0.) / uRlAir.z) * k * length(ray)));
  return mix(c, rlHaze(normalize(ray)), f);
}`
/** The vehicle itself is not drawn, but it stands on the road: its shade in the sun and the dark under it belong into the picture. */
const OWN = /* glsl */ `
uniform vec4 uOwn; uniform vec4 uOwnTurn; uniform vec3 uOwnHalf;
float ownShade(vec3 p){
  vec3 q = p - uOwn.xyz; if (uOwn.w < .5 || dot(q, q) > 220.) return 1.;
  vec2 s = uOwnTurn.xy; q = vec3(q.x * s.y - q.z * s.x, q.y, q.x * s.x + q.z * s.y); vec3 l = vec3(uRlSun.x * s.y - uRlSun.z * s.x, uRlSun.y, uRlSun.x * s.x + uRlSun.z * s.y);
  vec3 half1 = uOwnHalf, o = q - vec3(0., half1.y + .06, 0.), i = 1. / (l + vec3(1e-4)), a = (-half1 - o) * i, b = (half1 - o) * i, lo = min(a, b), hi = max(a, b);
  float in1 = max(max(lo.x, lo.y), lo.z), out1 = min(min(hi.x, hi.y), hi.z), sun = out1 > 0. ? smoothstep(.0, .5, out1 - max(in1, 0.)) : 0.; sun *= smoothstep(1.7, .25, length(max(abs(q.xz) - half1.xz, 0.))); // In truth it is five metres long in the evening, and then half of every door would be black.
  vec2 d = max(abs(q.xz) - half1.xz * vec2(.98, .96), 0.); float under = smoothstep(.42, .1, length(d)) * smoothstep(1.2, .2, q.y);
  return (1. - .62 * sun) * (1. - .86 * under * under);
}`
const WORLD_VERT = /* glsl */ `
varying vec3 vC, vP; uniform vec3 uSunC, uRlSun2, uSkyC, uGroundC;
void main(){
  vec4 w = vec4(position, 1.); vC = color.rgb;
#ifdef USE_INSTANCING
  w = instanceMatrix * w; vec3 n = normalize(mat3(instanceMatrix) * (normal / vec3(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz))));
  vC *= instanceColor * (uSunC * max(dot(n, uRlSun2), 0.) + mix(uGroundC, uSkyC, .5 + .5 * n.y));
#endif
  w = modelMatrix * w; vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
}`
const WORLD_FRAG = /* glsl */ `
varying vec3 vC, vP; uniform vec3 uSunC, uSkyC; ${AIR} ${OWN}

float mHash(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float mNoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(mHash(i), mHash(i + vec3(1,0,0)), f.x), mix(mHash(i + vec3(0,1,0)), mHash(i + vec3(1,1,0)), f.x), f.y), mix(mix(mHash(i + vec3(0,0,1)), mHash(i + vec3(1,0,1)), f.x), mix(mHash(i + vec3(0,1,1)), mHash(i + vec3(1,1,1)), f.x), f.y), f.z); }
void main(){
  float low = 1. - smoothstep(1.2, 1.7, vP.y - uOwn.y - length(vP.xz - uOwn.xz) * .035);
  // Walls and slopes have no pictures here. Cracks, ledges and dark shrubs are made up on the spot: without them polished metal shows clean stripes that no real coast has.
  vec3 px = fwidth(vP), n = cross(dFdx(vP), dFdy(vP)), c = vC; float dot1 = max(px.x, max(px.y, px.z)), steep = smoothstep(.12, .5, 1. - abs(n.y) / max(length(n), 1e-9)), near = 1. - smoothstep(.4, 2.5, dot1);
  if (steep * near > .01) {
    float a = mNoise(vP * vec3(.42, .8, .42)), b = mNoise(vP * vec3(1.7, 3.1, 1.7) + 7.), d = mix(.5, mNoise(vP * 6.3), 1. - smoothstep(.08, .3, dot1)), k = a * .5 + b * .32 + d * .18, bed = mNoise(vec3(vP.x * .12, vP.y * 1.9 + a * 1.5, vP.z * .12) + 11.);
    float rock = steep * near * (1. - low * .55);
    float beds = smoothstep(.36, .52, mNoise(vec3(vP.x * .035, vP.y * .52 + a * .9, vP.z * .035) + 23.)), foot = smoothstep(.3, 2.6, vP.y - uOwn.y + (b - .5) * 1.4);
    c *= mix(1., .42 + 1. * smoothstep(.25, .75, k), rock * .9) * mix(1., mix(.42, 1.1, smoothstep(.2, .48, bed)), rock * .85) * mix(1., mix(.5, 1.12, beds), rock) * mix(1., mix(.4, 1., foot), rock * (1. - low * .6));
    c *= mix(vec3(1.), vec3(.21, .25, .16), smoothstep(.5, .57, mNoise(vP * vec3(.23, .3, .23) + 3.) * .7 + b * .3) * steep * near * (1. - low));
  }
  // Flat ground: grain close by, and against the light every road shines.
  if (steep < .5) {
    vec3 v = normalize(cameraPosition - vP), h = normalize(v + uRlSun); float far = 1. - smoothstep(.03, .25, dot1), g = pow(1. - max(v.y, 0.), 4.);
    c *= (1. + (mNoise(vP * 9.) - .5) * .5 * far) * (1. + .55 * low);
    // Long shadows of trees and rail lie across the road, sunlit stripes between them. A door shows them as warm waves.
    { vec2 l = normalize(uRlSun.xz + 1e-4); float along = dot(vP.xz, l), over = dot(vP.xz, vec2(-l.y, l.x)), st = mNoise(vec3(over * .55 + mNoise(vP * .35) * .7, 3., along * .09)) * .75 + mNoise(vec3(over * 2.1, 9., along * .4)) * .25; c *= mix(vec3(1.), mix(vec3(.6, .64, .72), vec3(2.2, 1.85, 1.38), smoothstep(.4, .62, st)), low * (1. - smoothstep(.05, .4, uRlSun.y - .3))); } c += (uSkyC * .07 * g + uSunC * max(uRlSun.y, 0.) * .5 * pow(max(h.y, 0.), 7.) * g) * (1. - steep) * low * ownShade(vP);
  }
  gl_FragColor = vec4(aired(c * ownShade(vP), vP - cameraPosition), 1.);
}`
const BOX_FRAG = /* glsl */ `
varying vec3 vC, vP; ${AIR} ${OWN}
void main(){ gl_FragColor = vec4(aired(vC * ownShade(vP), vP - cameraPosition), 1.); }`
const SKY_VERT = 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position * 50., 1.); gl_Position = p.xyww; }'
const SKY_FRAG = 'varying vec3 vD; uniform samplerCube tSky; uniform float uSky; void main(){ gl_FragColor = vec4(textureLod(tSky, normalize(vD), .6).rgb * uSky, 1.); }'
/** The picture of a plant that trees.ts took of it from eight sides, turned to the vehicle. One quad per plant: thousands of them cost next to nothing, and their outline is that of the real one. */
const PLANT_VERT = /* glsl */ `
attribute float iRow; varying vec2 vK; uniform float uRows, uFarthest; uniform vec4 uFrame[8]; varying vec4 vPic; varying float vMix; varying vec2 vTurn; varying vec3 vP, vC;
const float TALL = 1.5; // Trees reach higher over the road here than they do: a bonnet mirrors the sky forty degrees up, and there the branches of the drawing hang.
void main(){
  vec3 root = instanceMatrix[3].xyz; float sx = length(instanceMatrix[0].xyz), sy = length(instanceMatrix[1].xyz); vec4 f = uFrame[int(iRow + .5)]; vec2 way = cameraPosition.xz - root.xz, to = normalize(way + 1e-3), ax = instanceMatrix[0].xz / sx, az = instanceMatrix[2].xz / sx, loc = vec2(dot(to, ax), dot(to, az));
  float a = atan(loc.x, loc.y) / 6.2831853 * 8. + 8., i = floor(a), far = length(way); vMix = a - i; vec2 q = position.xy * .5 + .5; vPic = vec4((mod(i, 8.) + q.x) / 8., (iRow + q.y) / uRows, (mod(i + 1., 8.) + q.x) / 8., 0.); vTurn = ax; vC = instanceColor; f.xy *= f.x > 2. ? TALL : 1.; vK = f.x > 2. ? vec2(position.x * f.x * sx + root.x, (f.y + position.y * f.x) * sy) : vec2(0.);
  vec4 w = instanceMatrix * vec4(loc.y * position.x * f.x, f.y + position.y * f.x, -loc.x * position.x * f.x, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
  if (far > uFarthest * (f.x > 2. ? 1. : .4) || far < f.x * sy * .4) gl_Position = vec4(2., 2., 2., 1.);
}`
const PLANT_FRAG = /* glsl */ `
varying vec2 vK; float pHash2(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float pNoise2(vec2 p){ vec2 i = floor(p), f = fract(p); return mix(mix(pHash2(i), pHash2(i + vec2(1., 0.)), f.x), mix(pHash2(i + vec2(0., 1.)), pHash2(i + 1.), f.x), f.y); }
uniform sampler2D tPic, tNor; varying vec4 vPic; varying float vMix; varying vec2 vTurn; varying vec3 vP, vC; uniform vec3 uSunC, uSkyC, uGroundC; ${AIR}
void main(){
  vec2 u = mix(vPic.xy, vPic.zy, step(.5, vMix)); vec4 pic = texture2D(tPic, u);
  // The picture is coarse for a tree right beside the car. Needles are made up at its edges, and light comes through the crown.
  vec2 k = vK * vec2(9., 14.); float leafy = pNoise2(k) * .5 + pNoise2(k * 2.3 + 7.) * .5; if (pic.a * mix(1., .3 + 1.25 * leafy, step(1.4, vK.y)) < .42) discard; pic.rgb *= .45 + 1.1 * leafy;
  // A crown that is wider than its picture ends in needles and not in a straight cut.
  vec2 rim = vPic.xy * vec2(8., 1.); float side = min(fract(rim.x), 1. - fract(rim.x)); if (side < .11 * fract(sin(floor(vP.y * 5.) * 12.99) * 437.5)) discard;
  vec3 ln = texture2D(tNor, u).xyz / max(pic.a, .05) * 2. - 1., n = normalize(vec3(ln.x * vTurn.x - ln.z * vTurn.y, ln.y, ln.x * vTurn.y + ln.z * vTurn.x)), v = normalize(cameraPosition - vP); float s = dot(n, uRlSun);
  vec3 c = pic.rgb / max(pic.a, .05) * vC; c *= uSunC * (max(s, 0.) + vec3(1.05, 1.1, .42) * (.08 * clamp(.4 - s * .6, 0., 1.) + .16 * pow(clamp(dot(-v, uRlSun), 0., 1.), 5.))) + mix(uGroundC, uSkyC, .5 + .5 * n.y) * .6 + uSunC * vec3(.030, .029, .010); c *= .72;
  gl_FragColor = vec4(aired(c, vP - cameraPosition), 1.);
}`
/** The shapes of scrub.ts, a row of a picture of numbers for each: stem, limbs and sprays of leaves with sky between them. */
const SCRUB_VERT = /* glsl */ `
attribute vec2 iPick; uniform highp sampler2D tShape; uniform vec2 uKeep; uniform float uGrow; varying vec3 vP, vC, vN, vTex; varying vec2 vLit;
void main(){
  ivec2 o = ivec2(int(position.x + .5) * 3, int(iPick.x + .5) * int(position.z + .5) + int(position.y + .5)); vec4 a = texelFetch(tShape, o, 0), b = texelFetch(tShape, o + ivec2(1, 0), 0), c = texelFetch(tShape, o + ivec2(2, 0), 0);
  float away = distance(instanceMatrix[3].xz, cameraPosition.xz), grow = mix(uGrow, 1., smoothstep(22., 60., away)) * (1. + .3 * smoothstep(10., 20., away) * smoothstep(60., 40., away)); vTex = vec3(c.xy, floor(b.w)); vLit = vec2(a.w, c.z); vC = instanceColor; vN = normalize(mat3(instanceMatrix) * b.xyz);
  vec4 w = instanceMatrix * vec4(a.xyz * vec3(grow, grow, grow), 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; if (away < uKeep.x || away > uKeep.y) gl_Position = vec4(2., 2., 2., 1.);
}`
const SCRUB_FRAG = /* glsl */ `
varying vec3 vP, vC, vN, vTex; varying vec2 vLit; uniform sampler2D tBroad, tNeedle, tBark; uniform vec3 uSunC, uSkyC, uGroundC; ${AIR}
float sHash(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float sNoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(sHash(i), sHash(i + vec3(1,0,0)), f.x), mix(sHash(i + vec3(0,1,0)), sHash(i + vec3(1,1,0)), f.x), f.y), mix(mix(sHash(i + vec3(0,0,1)), sHash(i + vec3(1,0,1)), f.x), mix(sHash(i + vec3(0,1,1)), sHash(i + vec3(1,1,1)), f.x), f.y), f.z); }
void main(){
  vec4 leaf; vec3 c; float glow = 0.;
  // Sky between the leaves: a crown that is one dark shape looks like a stain in the paint.
  if (vTex.z < 1.5 && sNoise(vP * 2.1) * .6 + sNoise(vP * 5.3 + 9.) * .4 > .56) discard; vec2 d = fwidth(vTex.xy) * 1024.;
  if (vTex.z > 1.5) { leaf = texture2D(tBark, vTex.xy); c = leaf.rgb * vLit.x * .8; }
  else {
    leaf = vTex.z < .5 ? texture2D(tBroad, vTex.xy) : texture2D(tNeedle, vTex.xy); if (leaf.a * (1. + max(0., log2(max(d.x, d.y))) * .13) < .4) discard; float g = dot(leaf.rgb, vec3(.3, .6, .1));
    c = vTex.z > .5 && vTex.x > .5 && vTex.y < .5 ? vec3(g) * vec3(1.05, .98, .88) * vLit.x : mix(vec3(g) * vec3(1.08, 1., .82), leaf.rgb, .3) * mix(.5, 1.5, smoothstep(.02, .2, g)) * vLit.x * (.84 + .32 * vLit.y); glow = .34 * vLit.x;
  }
  vec3 n = normalize(vN), v = normalize(cameraPosition - vP); float s = dot(n, uRlSun);
  c *= vC * (uSunC * (max(s, 0.) * mix(.35, 1., vLit.x) + vec3(1.04, 1., .62) * glow * (clamp(.4 - s * .6, 0., 1.) * .5 + pow(clamp(dot(-v, uRlSun), 0., 1.), 6.) * .55)) + mix(uGroundC, uSkyC, .5 + .5 * n.y) * (.35 + .4 * vLit.x));
  // The paint swallows most of what it shows: leaves that are as dark as in life would be black in it.
  if (vTex.z < 1.5) c *= mix(vec3(2.7, 2.7, 1.5), vec3(3., 2.6, 1.4), smoothstep(-.2, .6, s));
  gl_FragColor = vec4(aired(c, vP - cameraPosition), 1.);
}`
/** Water without waves of its own: the sky lies in it, and the glitter of the sun as the share of waves that stand right for it. */
const SEA_VERT = 'varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }'
const SEA_FRAG = /* glsl */ `
varying vec3 vP; uniform samplerCube tSky; uniform float uSky; uniform vec3 uSunC, uSkyC; ${AIR}
void main(){
  vec3 ray = vP - cameraPosition, v = normalize(-ray), r = reflect(-v, vec3(0., 1., 0.)); r.y = r.y * .8 + .12; r = normalize(r);
  float f = .02 + .75 * pow(1. - max(v.y, .0), 5.); vec3 c = mix(uSkyC * vec3(.012, .035, .042), textureLod(tSky, r, 2.).rgb * uSky, f);
  vec3 h = normalize(v + uRlSun); vec2 s = h.xz / h.y; float d = exp(-dot(s, s) / .044) / (.138 * h.y * h.y * h.y * h.y), g = .02 + .98 * pow(1. - max(dot(uRlSun, h), 0.), 5.);
  c += uSunC * 3.14159 * min(d * g / (4. * max(v.y, .06)), 2.5);
  gl_FragColor = vec4(aired(c, ray), 1.);
}`

// ---- Finished light ---------------------------------------------------------

const S = new THREE.Color(), K = new THREE.Color(), G = new THREE.Color()
/** Sun, sky from above and light from the ground of the present hour, as a white wall would show them. */
export function hourLight(ctx: Ctx) {
  const sky = realLight(ctx).sky, m = MOODS[sky.mood] ?? MOODS.dusk, lum = m.mean[0] * 0.3 + m.mean[1] * 0.6 + m.mean[2] * 0.1
  S.copy(sky.sunLight); K.setRGB(m.mean[0] * m.tint[0], m.mean[1] * m.tint[1], m.mean[2] * m.tint[2]).multiplyScalar(m.sky / lum); G.copy(sky.ground)
  return { sun: S, sky: K, ground: G, to: sky.sunDirection }
}
/**
 * Writes finished light into the colours of a shape for the mirror. albedo: linear, one colour or a function of the corner. open: how much of the sky a corner sees, 0 to 1.
 * sunny: whether the sun reaches a place, 0 to 1. at: where the shape will stand, when it is not made in the world.
 */
export function finish(ctx: Ctx, g: THREE.BufferGeometry, o: { albedo: readonly [number, number, number] | ((p: THREE.Vector3, n: THREE.Vector3) => readonly [number, number, number]); open?: number | ((p: THREE.Vector3) => number); sunny?: (p: THREE.Vector3) => number; at?: THREE.Matrix4 }) {
  const { sun, sky, ground, to } = hourLight(ctx), pos = g.getAttribute('position'); if (!g.getAttribute('normal')) g.computeVertexNormals()
  const nor = g.getAttribute('normal'), c = new Float32Array(pos.count * 3), p = new THREE.Vector3(), n = new THREE.Vector3(), turn = o.at ? new THREE.Matrix3().getNormalMatrix(o.at) : null
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i); n.fromBufferAttribute(nor, i); if (o.at) { p.applyMatrix4(o.at); n.applyMatrix3(turn!).normalize() }
    const a = typeof o.albedo === 'function' ? o.albedo(p, n) : o.albedo, face = Math.max(0, n.dot(to)), s = face > 0 ? face * (o.sunny ? o.sunny(p) : 1) : 0, w = typeof o.open === 'function' ? o.open(p) : o.open ?? 1, up = 0.5 + 0.5 * n.y
    c[i * 3] = a[0] * (sun.r * s + (ground.r + (sky.r - ground.r) * up) * w); c[i * 3 + 1] = a[1] * (sun.g * s + (ground.g + (sky.g - ground.g) * up) * w); c[i * 3 + 2] = a[2] * (sun.b * s + (ground.b + (sky.b - ground.b) * up) * w)
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3))
  return g
}

// ---- The live cube ----------------------------------------------------------

export interface MirrorBox { object: THREE.Object3D; half: THREE.Vector3; color: number; /** Middle of the box in the axes of the object. Default: it stands on the origin. */ middle?: THREE.Vector3 }

export class LiveMirror implements Mirror {
  readonly scene = new THREE.Scene()
  /** The vehicle in the mirror throws its shade on the mirror's road. Half its size, y is half its height. */
  readonly own = new THREE.Vector3(0.98, 0.5, 2.3)
  /** Faces drawn since the start, for tests. */ drawn = 0
  private target!: THREE.WebGLCubeRenderTarget; private readonly pool = new Map<number, THREE.WebGLCubeRenderTarget>(); private slow = true; private clock = 0; private speed = 0; private readonly seen = new THREE.Vector3(1e9, 0, 0); private cams: THREE.CubeCamera; private step = -1
  private readonly at = new THREE.Vector3(1e9, 0, 0); private turn = 0; private still = 0; private yaw = 0; private full = true
  private readonly u; private readonly mat: { world: THREE.ShaderMaterial; box: THREE.ShaderMaterial; sky: THREE.ShaderMaterial; sea: THREE.ShaderMaterial }
  private readonly pieces: { mesh: THREE.Mesh; at: THREE.Vector3; reach: number }[] = []
  private readonly dome: THREE.Mesh; private seaMesh: THREE.Mesh | null = null; private rivals: THREE.InstancedMesh | null = null; private list: readonly MirrorBox[] = []
  /** Pictures of plants: the mesh in the game and the one here. */ private readonly plants = new Map<THREE.InstancedMesh, THREE.InstancedMesh>(); private looked = 0; private readonly standIns: THREE.Object3D[] = []
  /** Pines and scrub of scrub.ts: the far shapes all at once, and the pines around the vehicle in their fine shapes. */ private readonly brush = new Map<THREE.Object3D, { far: THREE.InstancedMesh[]; near: THREE.InstancedMesh[]; pines: { m: Float32Array; c: THREE.Color; row: number }[]; at: THREE.Vector3; slow: boolean }>()
  private hills: THREE.Mesh | null = null; private readonly hillsAt = new THREE.Vector3(1e9, 0, 0)

  constructor(private readonly ctx: Ctx) {
    const sky = realLight(ctx).sky, v = <T>(value: T) => ({ value })
    this.u = { ...sky.haze, uDense: v(0), tSky: v(null as THREE.Texture | null), uSky: v(1), uSunC: v(new THREE.Color()), uSkyC: v(new THREE.Color()), uGroundC: v(new THREE.Color()), uRlSun2: v(sky.sunDirection), uOwn: v(new THREE.Vector4()), uOwnTurn: v(new THREE.Vector4(0, 1, 0, 0)), uOwnHalf: v(this.own), uFarthest: v(220) }
    const make = (vertexShader: string, fragmentShader: string, o: THREE.ShaderMaterialParameters = {}) => new THREE.ShaderMaterial({ uniforms: this.u, vertexShader, fragmentShader, fog: false, toneMapped: false, ...o })
    this.mat = { world: make(WORLD_VERT, WORLD_FRAG, { vertexColors: true, side: THREE.DoubleSide }), box: make(WORLD_VERT, BOX_FRAG, { vertexColors: true }), sky: make(SKY_VERT, SKY_FRAG, { side: THREE.BackSide, depthWrite: false }), sea: make(SEA_VERT, SEA_FRAG, { side: THREE.DoubleSide }) }
    // The sky itself, clouds with their edges; only its sun stays out, because every material has the sun as a lamp. The map of the sky that lights the level is far too soft for lacquer.
    const own = (sky as unknown as { dome?: { material?: THREE.ShaderMaterial } }).dome?.material
    if (own?.uniforms?.uLod && !plain.on) { this.mat.sky.dispose(); this.mat.sky = make('varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position * 50., 1.); gl_Position = p.xyww; }', own.fragmentShader.replace(/}\s*$/, `
  // Clouds count for more in lacquer than to the eye: lighter and darker around the middle of the sky, which stays as bright as it is.
  float l = dot(gl_FragColor.rgb, vec3(.3, .6, .1)) / max(dot(uSkyC, vec3(.3, .6, .1)), 1e-5); gl_FragColor.rgb *= clamp(pow(l, .8), .4, 1.7); }`).replace('void main()', 'uniform vec3 uSkyC; void main()'), { uniforms: { ...own.uniforms, uSkyC: this.u.uSkyC, uLod: v(0), uDisc: v(new THREE.Color(0, 0, 0)) }, side: THREE.BackSide, depthWrite: false }) }
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), this.mat.sky); this.dome.frustumCulled = false; this.dome.renderOrder = 100; this.scene.add(this.dome)
    this.scene.matrixWorldAutoUpdate = false
    this.cams = new THREE.CubeCamera(0.3, 9000, null as unknown as THREE.WebGLCubeRenderTarget)
    this.resize()
  }

  get cube(): THREE.CubeTexture { return this.target.texture }
  get size() { return this.target.width }

  private resize() {
    const r = realLight(this.ctx).renderer, q = Math.min(2, Math.max(0, r.quality)), n = q === 2 && this.slow ? FINE : SIZE[q as 0 | 1 | 2]; if (q === this.step && n === this.target.width) return
    this.step = q; this.full = true; for (const [k, x] of this.pool) if (q < 2 && k !== n) { x.dispose(); this.pool.delete(k) }
    const have = this.pool.get(n); if (have) this.target = have
    else this.pool.set(n, this.target = new THREE.WebGLCubeRenderTarget(n, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }))
    this.target.texture.name = 'mirror'; this.target.texture.userData.live = this
    mirrorUniforms.tMirror.value = this.target.texture; mirrorUniforms.uMirror.value.set(0, this.target.width, 0, 1); mirrorUniforms.uMirrorFine.value = q
  }

  /** Puts a shape into the mirror. Its colours are the light itself, see finish(). Long roads in pieces of 100 to 200 m, so that a face draws only what it sees. reach: farther away than this it is left out.
   * A shape with uv is a stand-in for plants: it rests as soon as the mirror sees the real ones. */
  add(g: THREE.BufferGeometry, place?: THREE.Object3D, reach = 0): THREE.Object3D {
    if (!g.getAttribute('color')) throw new Error('A shape for the mirror needs a colour attribute with finished light')
    const m = new THREE.Mesh(g, this.mat.world); if (place) { place.updateWorldMatrix(true, false); m.matrix.copy(place.matrixWorld) }
    m.matrixAutoUpdate = false; m.updateMatrixWorld(true); this.scene.add(m); if (g.getAttribute('uv')) this.standIns.push(m); if (reach) { g.computeBoundingSphere(); this.pieces.push({ mesh: m, at: g.boundingSphere!.center.clone().applyMatrix4(m.matrix), reach: reach + g.boundingSphere!.radius }) } return m
  }
  /** The sea to the horizon at this height. It moves along with the vehicle. */
  sea(level = 0) {
    if (!this.seaMesh) { this.seaMesh = new THREE.Mesh(new THREE.CircleGeometry(8500, 48).rotateX(-Math.PI / 2), this.mat.sea); this.seaMesh.frustumCulled = false; this.seaMesh.renderOrder = 50; this.scene.add(this.seaMesh) }
    this.seaMesh.position.y = level; return this.seaMesh
  }
  /** Looks for woods in the game and shows the flat pictures of their plants. Shapes and places are shared with the game, nothing is copied. */
  private findPlants() {
    for (const [a, b] of this.plants) if (!a.parent) { b.removeFromParent(); (b.material as THREE.Material).dispose(); this.plants.delete(a) }
    for (const woods of this.ctx.scene.children) if (woods.name === 'woods') for (const o of woods.children) {
      const a = o as THREE.InstancedMesh; if (!a.isInstancedMesh || !a.geometry.getAttribute('iRow') || !a.instanceColor || this.plants.has(a)) continue
      // The material tells which pictures it reads when it is asked to build its shader.
      const s = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '', fragmentShader: '' }; (a.material as THREE.Material).onBeforeCompile(s as never, undefined as never)
      const { tPic, tNor, uFrame, uRows } = s.uniforms; if (!tPic || !tNor || !uFrame || !uRows) continue
      const b = new THREE.InstancedMesh(a.geometry, new THREE.ShaderMaterial({ uniforms: { ...this.u, tPic, tNor, uFrame, uRows }, vertexShader: PLANT_VERT, fragmentShader: PLANT_FRAG, side: THREE.DoubleSide, fog: false, toneMapped: false }), a.count)
      b.instanceMatrix = a.instanceMatrix; b.instanceColor = a.instanceColor; b.boundingSphere = a.boundingSphere; b.matrixAutoUpdate = false; this.scene.add(b); this.plants.set(a, b)
    }
    for (const [a, b] of this.brush) if (!a.parent) { for (const x of [...b.far, ...b.near]) { x.removeFromParent(); (x.material as THREE.Material).dispose() } for (const x of b.near) x.geometry.dispose(); this.brush.delete(a) }
    for (const o of this.ctx.scene.children) if (o.name === 'scrub' && !this.brush.has(o)) this.findScrub(o)
    for (const o of this.standIns) if (this.plants.size || this.brush.size) o.removeFromParent(); else if (!o.parent) this.scene.add(o)
  }
  private findScrub(from: THREE.Object3D) {
    const far: THREE.InstancedMesh[] = [], near: THREE.InstancedMesh[] = [], pines: { m: Float32Array; c: THREE.Color; row: number }[] = [], looks = new Map<THREE.Material, { m: THREE.ShaderMaterial; pine: boolean }>()
    const look = (a: THREE.InstancedMesh, keep: THREE.Vector2) => {
      const s = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '', fragmentShader: '' }; (a.material as THREE.Material).onBeforeCompile(s as never, undefined as never); const { tShape, tBroad, tNeedle, tBark } = s.uniforms; if (!tShape || !tBroad || !tNeedle || !tBark) return null
      // Trees reach higher over the road here than they do: a bonnet mirrors the sky forty degrees up, and there the branches of the drawing hang.
      return new THREE.ShaderMaterial({ uniforms: { ...this.u, tShape, tBroad, tNeedle, tBark, uKeep: { value: keep }, uGrow: { value: 1.45 } }, vertexShader: SCRUB_VERT, fragmentShader: SCRUB_FRAG, side: THREE.DoubleSide, fog: false, toneMapped: false })
    }
    const hang = (x: THREE.InstancedMesh) => { x.matrixAutoUpdate = false; this.scene.add(x) }
    for (const o of from.children) {
      const a = o as THREE.InstancedMesh; if (!a.isInstancedMesh || a.name !== 'far plants' || !a.instanceColor) continue; const pick = a.geometry.getAttribute('iPick'); if (!pick) continue
      let l = looks.get(a.material as THREE.Material)
      if (!l) { const keep = new THREE.Vector2(0, 260), m = look(a, keep); if (!m) continue; const lines = a.geometry.getAttribute('position').getZ(0), pine = Math.round((m.uniforms.tShape!.value as THREE.DataTexture).image.height / lines) === 4; if (pine) keep.x = BUSHY; looks.set(a.material as THREE.Material, l = { m, pine }) }
      const b = new THREE.InstancedMesh(a.geometry, l.m, a.count); b.instanceMatrix = a.instanceMatrix; b.instanceColor = a.instanceColor; b.boundingSphere = a.boundingSphere; hang(b); far.push(b)
      if (l.pine) for (let i = 0; i < a.count; i++) {
        const m = (a.instanceMatrix.array as Float32Array).slice(i * 16, i * 16 + 16), c = new THREE.Color().fromArray(a.instanceColor.array, i * 3), row = pick.getX(i); pines.push({ m, c, row })
        // Around the car each pine stands for a small group: lacquer lives from the leaves in it, and behind the camera nobody counts them.
        for (let k = 1; k < 3; k++) { const w = i * 2.4 + k * 2.6 + m[12]!, t = m.slice(), z = 0.8 + 0.3 * Math.abs(Math.sin(w * 7)); for (const j of [0, 1, 2, 4, 5, 6, 8, 9, 10]) t[j]! *= z; t[12]! += Math.cos(w) * 4.6; t[14]! += Math.sin(w) * 4.6; t[13]! -= 0.3; pines.push({ m: t, c, row: (row + k) % 4 }) }
      }
    }
    for (const name of ['pines 0', 'pines 1']) {
      const a = from.children.find((x) => x.name === name) as THREE.InstancedMesh | undefined, m = a && look(a, new THREE.Vector2(0, BUSHY)); if (!a || !m) continue; const n = name === 'pines 0' ? 30 : 60
      const g = new THREE.BufferGeometry(); g.setAttribute('position', a.geometry.getAttribute('position')); g.setAttribute('normal', a.geometry.getAttribute('normal')); g.setAttribute('iPick', new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2)); const x = new THREE.InstancedMesh(g, m, n); x.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); x.frustumCulled = false; x.count = 0; hang(x); near.push(x)
    }
    this.brush.set(from, { far, near, pines, at: new THREE.Vector3(1e9, 0, 0), slow: false })
  }
  /** The pines around the vehicle, the nearest first. Standing still every spray of needles is there, on the way the middle shape does. */
  private pickPines(at: THREE.Vector3) {
    for (const b of this.brush.values()) {
      for (const x of b.far) x.visible = this.step > 0 || !x.boundingSphere || x.boundingSphere.center.distanceTo(at) < x.boundingSphere.radius + 80; if (b.slow === this.slow && b.at.distanceToSquared(at) < 25) continue; b.at.copy(at); b.slow = this.slow
      const d = (p: { m: Float32Array }) => Math.hypot(p.m[12]! - at.x, p.m[14]! - at.z), l = b.pines.filter((p) => d(p) < BUSHY + 6).sort((p, q) => d(p) - d(q)), fine = this.slow && this.step === 2 ? b.near[0]!.instanceMatrix.count : 0
      b.near.forEach((x, k) => { const list = k ? l.slice(fine, fine + x.instanceMatrix.count) : l.slice(0, fine), pick = x.geometry.getAttribute('iPick') as THREE.InstancedBufferAttribute; x.count = list.length; x.visible = !!list.length; list.forEach((p, i) => { x.instanceMatrix.array.set(p.m, i * 16); p.c.toArray(x.instanceColor!.array, i * 3); pick.setXY(i, p.row, 1) }); x.instanceMatrix.needsUpdate = x.instanceColor!.needsUpdate = pick.needsUpdate = true })
    }
  }
  /** Hills behind the rocks, from the ground of the game: rings around the vehicle, made anew after every hundred metres. */
  private raise(at: THREE.Vector3) {
    const ground = this.ctx.physics as unknown as { fieldAt?(x: number, z: number): number }; if (!ground.fieldAt || at.distanceToSquared(this.hillsAt) < 1e4) return
    this.hillsAt.copy(at); const A = 128, R = 26, n = A * R, h = new Float32Array(n), rs = Array.from({ length: R }, (_, i) => 34 * 1.165 ** i), X = Math.round(at.x), Z = Math.round(at.z); let any = false
    for (let i = 0; i < R; i++) for (let a = 0; a < A; a++) { const w = (a / A) * Math.PI * 2, y = ground.fieldAt(X + Math.sin(w) * rs[i]!, Z + Math.cos(w) * rs[i]!); h[i * A + a] = Number.isFinite(y) ? Math.max(y, -8) : -8; if (y > 0) any = true }
    if (!any && !this.hills) return
    let g = this.hills?.geometry
    if (!g) {
      const idx: number[] = []; for (let i = 0; i < R - 1; i++) for (let a = 0; a < A; a++) { const p = i * A + a, q = i * A + (a + 1) % A; idx.push(p, p + A, q + A, p, q + A, q) }
      g = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'color']) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setIndex(idx); this.hills = new THREE.Mesh(g, this.mat.world); this.hills.frustumCulled = false; this.hills.matrixAutoUpdate = false; this.scene.add(this.hills)
    }
    const pos = g.getAttribute('position') as THREE.BufferAttribute; for (let i = 0; i < n; i++) { const w = ((i % A) / A) * Math.PI * 2, r = rs[Math.floor(i / A)]!; pos.setXYZ(i, X + Math.sin(w) * r, h[i]! - (r < 90 ? 2.5 : 1), Z + Math.cos(w) * r) }
    g.computeVertexNormals(); const to = realLight(this.ctx).sky.sunDirection
    // Three looks toward the sun: a hill that stands in the shade of another is dark.
    finish(this.ctx, g, { albedo: (p, q) => { const rock = Math.min(1, Math.max(0, (0.86 - q.y) * 4)); return [0.105 + 0.075 * rock, 0.1 + 0.05 * rock, 0.055 + 0.05 * rock] }, open: 0.9, sunny: (p) => { let s = 1; for (const d of [30, 90, 220]) { const y = ground.fieldAt!(p.x + to.x * d, p.z + to.z * d) - p.y - to.y * d - 2; if (y > 0) s *= Math.max(0, 1 - y / 8) } return s } }); pos.needsUpdate = true; g.getAttribute('normal').needsUpdate = true
  }
  /** Other vehicles. They are followed by themselves, only a new list has to be told. */
  boxes(list: readonly MirrorBox[]) {
    this.list = list; const n = Math.max(1, list.length)
    if (!this.rivals || this.rivals.instanceMatrix.count < n) {
      this.rivals?.removeFromParent(); this.rivals?.dispose()
      this.rivals = new THREE.InstancedMesh(this.rivals?.geometry ?? carBox(), this.mat.box, Math.max(8, n)); this.rivals.frustumCulled = false; this.scene.add(this.rivals)
    }
    this.rivals.count = list.length; const c = new THREE.Color(); list.forEach((b, i) => this.rivals!.setColorAt(i, c.set(b.color))); if (this.rivals.instanceColor) this.rivals.instanceColor.needsUpdate = true
  }
  /** Lamps of a tunnel that run over the paint. Up to four, the nearest ones: place in the world, w is the radius of the bulb in metres. Colour: how bright the bulb is. */
  lamps(list: readonly THREE.Vector4[], color: THREE.Color | null) {
    mirrorUniforms.uMirrorLamp.value.forEach((l, i) => { const x = list[i]; if (x) l.copy(x); else l.set(0, -1e4, 0, 0) })
    if (color && list.length) mirrorUniforms.uMirrorLampC.value.copy(color); else mirrorUniforms.uMirrorLampC.value.setRGB(0, 0, 0)
  }
  /** The next picture draws all six faces: the world of the mirror has changed. */
  refresh() { this.full = true; this.hillsAt.setScalar(1e9) }

  /**
   * Once a picture, before it is drawn. at: middle of the vehicle, about 0.6 m above the road. dim: share of the sky, 1 in the open.
   * yaw: where it points; left out, the way it went. ground: height of the road under it.
   */
  follow(at: THREE.Vector3, dim: number, yaw?: number, ground = at.y - 0.6) {
    if (plain.on) return
    // Two sizes, with room between them so that it does not switch to and fro.
    const now = performance.now(), dt = Math.min(0.2, (now - this.clock) / 1000), far = at.distanceTo(this.seen); this.clock = now; this.seen.copy(at); if (dt > 0.001 && far < JUMP) this.speed += (far / dt - this.speed) * 0.2; this.slow = this.speed < (this.slow ? CREEP * 1.5 : CREEP)
    this.resize()
    const { ctx, u } = this, r = realLight(ctx).renderer, three = r.three, q = this.step, m = mirrorUniforms.uMirror.value, moved = at.distanceTo(this.at), first = this.full || moved > (q ? JUMP : 70)
    const env = ctx.scene.environment; if (!env) return
    if (u.tSky.value !== env) { u.tSky.value = env; this.full = true }
    if (yaw !== undefined) this.yaw = yaw; else if (moved > 0.02 && moved < JUMP) this.yaw = Math.atan2(at.x - this.at.x, at.z - this.at.z)
    m.w = dim; mirrorUniforms.uMirrorNow.value.copy(at)
    // Standing still, nothing changes but the rivals.
    if (!first && moved < 0.06 && ++this.still < (this.list.length && q ? 3 : 12)) return
    // The weakest machines draw one face every ten metres, and no matter how fast they are, never all at once.
    if (!first && !q && moved < 10 && this.still === 0) return
    this.still = 0
    const l = hourLight(ctx); u.uSunC.value.copy(l.sun); u.uSkyC.value.copy(l.sky); u.uGroundC.value.copy(l.ground); mirrorUniforms.uMirrorRoad.value.copy(l.sun).multiplyScalar(Math.max(0, l.to.y) * 0.1 * dim); u.uSky.value = ctx.scene.environmentIntensity; u.uDense.value = (ctx.scene.fog as THREE.FogExp2 | null)?.density ?? 0
    u.uOwn.value.set(at.x, ground, at.z, 1); u.uOwnTurn.value.set(Math.sin(this.yaw), Math.cos(this.yaw), 0, 0)
    if (this.seaMesh) { this.seaMesh.position.x = at.x; this.seaMesh.position.z = at.z }
    if (this.rivals) { const M = new THREE.Matrix4(), T = new THREE.Vector3(); this.list.forEach((b, i) => { b.object.updateWorldMatrix(true, false); T.copy(b.middle ?? T.set(0, b.half.y, 0)); M.copy(b.object.matrixWorld).multiply(new THREE.Matrix4().makeTranslation(T)).scale(b.half); if (!b.object.visible) M.makeScale(0, 0, 0); this.rivals!.setMatrixAt(i, M) }); this.rivals.instanceMatrix.needsUpdate = true }
    if (first || --this.looked < 0) { this.looked = 60; this.findPlants() } this.pickPines(at); this.raise(at); for (const m of [this.dome, ...this.plants.values()]) m.updateMatrixWorld()
    for (const p of this.pieces) p.mesh.visible = p.at.distanceToSquared(at) < p.reach * p.reach
    this.scene.updateMatrixWorld(true)

    const c = this.cams; if (c.coordinateSystem !== three.coordinateSystem) { c.coordinateSystem = three.coordinateSystem; c.updateCoordinateSystem() }
    c.position.copy(at); c.updateMatrixWorld(true)
    const faces = first || q > 1 ? [0, 1, 2, 3, 4, 5] : q ? PAIRS[(this.turn = (this.turn + 1) % PAIRS.length)]! : [TURNS[(this.turn = (this.turn + 1) % TURNS.length)]!], tex = this.target.texture
    const was = three.getRenderTarget(), side = three.getActiveCubeFace(), level = three.getActiveMipmapLevel(), auto = three.shadowMap.autoUpdate, clear = three.autoClear, needs = three.shadowMap.needsUpdate
    three.shadowMap.autoUpdate = false; three.shadowMap.needsUpdate = false; three.autoClear = true; const mips = tex.mipmapsAutoUpdate
    faces.forEach((f, i) => {
      // The small pictures are made once, after the last face.
      tex.mipmapsAutoUpdate = i === faces.length - 1; three.setRenderTarget(this.target, f); three.render(this.scene, c.children[f] as THREE.PerspectiveCamera); mirrorUniforms.uMirrorAt.value[f]!.copy(at); this.drawn++
    })
    tex.mipmapsAutoUpdate = mips; three.setRenderTarget(was, side, level); three.shadowMap.autoUpdate = auto; three.shadowMap.needsUpdate = needs; three.autoClear = clear
    this.at.copy(at); this.full = false; m.set(1, this.target.width, ground, dim)
  }

  dispose() {
    if (mirrorUniforms.tMirror.value === this.target.texture) { mirrorUniforms.tMirror.value = null; mirrorUniforms.uMirror.value.x = 0 }
    for (const x of this.pool.values()) x.dispose(); for (const b of this.plants.values()) { b.removeFromParent(); (b.material as THREE.Material).dispose() } for (const b of this.brush.values()) for (const x of [...b.far, ...b.near]) { x.removeFromParent(); (x.material as THREE.Material).dispose() } this.brush.clear(); this.rivals?.dispose(); this.scene.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); for (const k of Object.values(this.mat)) k.dispose()
  }
}

/**
 * A conifer for the mirror: ragged tiers around a stem, dark and with a clean outline, 200 triangles. Lacquer shows it bent and small, but its edge is sharp.
 * Adds corners to the lists, in the world: foot of the tree, height and half its width in metres.
 */
export function mirrorTree(to: { pos: number[]; nor: number[]; idx: number[] }, x: number, y: number, z: number, high: number, wide: number, seed = 1) {
  const rnd = (i: number) => { const v = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453; return v - Math.floor(v) }, at = (px: number, py: number, pz: number, nx: number, ny: number, nz: number) => { to.pos.push(px, py, pz); nor(nx, ny, nz); return to.pos.length / 3 - 1 }, nor = (a: number, b: number, c: number) => { const l = Math.hypot(a, b, c) || 1; to.nor.push(a / l, b / l, c / l) }
  for (let t = 0; t < 11; t++) {
    const u = 0.2 + 0.72 * (t / 10), r = wide * (1 - (u - 0.2) / 0.86) * (0.8 + 0.4 * rnd(t)), n = 9, top = at(x, y + high * Math.min(1, u + 0.13), z, 0, 1, 0), ring: number[] = []
    for (let k = 0; k < n * 2; k++) { const a = (k + rnd(t * 40 + k) * 0.8) / n * Math.PI + t, q = r * (k % 2 ? 0.45 : 0.75 + 0.5 * rnd(t * 40 + k + 20)); ring.push(at(x + Math.cos(a) * q, y + high * u - q * 0.18 + (rnd(t * 40 + k + 9) - 0.5) * 0.14, z + Math.sin(a) * q, Math.cos(a), 0.4, Math.sin(a))) }
    for (let k = 0; k < n * 2; k++) to.idx.push(top, ring[(k + 1) % (n * 2)]!, ring[k]!)
  }
  const w = Math.max(0.09, high * 0.018), foot: number[] = []; for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); foot.push(at(x + c * w, y - 0.2, z + s * w, c, 0, s), at(x + c * w * 0.7, y + high * 0.5, z + s * w * 0.7, c, 0, s)) } for (let k = 0; k < 5; k++) { const a = k * 2, b = (k + 1) % 5 * 2; to.idx.push(foot[a]!, foot[a + 1]!, foot[b + 1]!, foot[a]!, foot[b + 1]!, foot[b]!) }
}

/** A vehicle seen in a door panel from three metres: body, cabin, dark windows and wheels, red lamps behind. Every axis from -1 to 1. */
function carBox() {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = []
  const box = (x: number, y0: number, y1: number, z0: number, z1: number, c: readonly [number, number, number], lean = 0) => {
    const v = [[-x, y0, z0], [x, y0, z0], [x, y0, z1], [-x, y0, z1], [-x * (1 - lean), y1, z0 + lean], [x * (1 - lean), y1, z0 + lean], [x * (1 - lean), y1, z1 - lean * 1.6], [-x * (1 - lean), y1, z1 - lean * 1.6]] as const
    for (const f of [[0, 1, 2, 3], [7, 6, 5, 4], [1, 0, 4, 5], [2, 1, 5, 6], [3, 2, 6, 7], [0, 3, 7, 4]] as const) {
      const [a, b, d] = [v[f[0]]!, v[f[1]]!, v[f[2]]!], e = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new THREE.Vector3(d[0] - b[0], d[1] - b[1], d[2] - b[2])).normalize(), o = pos.length / 3
      for (const i of f) { pos.push(...v[i]!); nor.push(e.x, e.y, e.z); col.push(...c) } idx.push(o, o + 1, o + 2, o, o + 2, o + 3)
    }
  }
  box(1, -0.72, 0.15, -1, 1, [1, 1, 1], 0.06); box(0.8, 0.15, 0.82, -0.62, 0.42, [0.04, 0.045, 0.05], 0.2); box(0.62, 0.82, 0.96, -0.4, 0.06, [0.8, 0.8, 0.8], 0.04)
  for (const z of [-0.6, 0.6]) box(1.01, -1, -0.25, z - 0.15, z + 0.15, [0.03, 0.03, 0.03], 0.03)
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx)
  return g
}

/** The mirror of the vehicle the player looks at. Make it before the vehicles. */
export const mirror = (ctx: Ctx) => new LiveMirror(ctx)
