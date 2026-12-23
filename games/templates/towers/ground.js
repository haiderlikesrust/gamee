import { THREE, clamp, noise, smooth } from '@coinop/engine'
import { height, toRoad, toStream, slopeAt, STREAM, WATER } from './map.js'
import { picture } from './photo.js'
import { toned } from './tone.js'
import { LYING } from './weather.js'

// The land: grass, earth, gravel and rock photographs blended by what the map says.

const VERT = /* glsl */ `
#include <common>
attribute vec4 aLay; varying vec4 vLay; varying vec3 vAt; varying vec3 vUp;`
const FRAG = /* glsl */ `
#include <common>
varying vec4 vLay; varying vec3 vAt; varying vec3 vUp;
uniform sampler2D tGrass, tEarth, tRoad, tRock; uniform vec3 uGrass, uDry, uEarth, uRoad, uRock; uniform float uWet, uSnow;
float gLum = 0.;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float soft(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1.)), f.x), f.y); }
// A photograph divided by its own average, so the colour below decides.
vec3 mean(sampler2D t){ return max(textureLod(t, vec2(.5), 12.).rgb, vec3(.02)); }
vec3 even(sampler2D t, vec2 uv, vec3 m){ return min(texture2D(t, uv).rgb / m, vec3(1.8)); }
// Blurred, for the relief: sharp grain would sparkle like static.
float relief(sampler2D t, vec2 uv, vec3 m){ return dot(texture2D(t, uv, 2.6).rgb / m, vec3(.333)); }`
const COLOR = /* glsl */ `
#include <color_fragment>
{
  vec2 p = vAt.xz; float n = soft(p * .22) * .6 + soft(p * .7) * .3 + soft(p * 2.3) * .1;
  vec3 mg = mean(tGrass), me = mean(tEarth), mr = mean(tRoad), mk = mean(tRock);
  vec3 g = mix(even(tGrass, p * .23, mg), even(tGrass, p.yx * .083 + 3.7, mg), .42);
  vec3 grass = g * mix(uGrass, uDry, smoothstep(.34, .72, n));
  vec3 e = even(tEarth, p * .3, me), earth = e * uEarth;
  vec3 r = mix(even(tEarth, p * .21 + .4, me), even(tRoad, p * .34, mr), .38), road = r * uRoad * mix(.84, 1.1, soft(p * .5 + 9.));
  vec3 w = pow(abs(normalize(vUp)), vec3(4.)); w /= w.x + w.y + w.z;
  vec3 k = even(tRock, vAt.zy * .16, mk) * w.x + even(tRock, p * .16, mk) * w.y + even(tRock, vAt.xy * .16, mk) * w.z, rock = k * uRock * mix(.75, 1.15, soft(p * .16 + 2.));
  // The brighter grain wins at the border, so stones stick out of the grass instead of fading.
  float lg = dot(g, vec3(.333)), le = dot(e, vec3(.333)), lr = dot(r, vec3(.333)), lk = dot(k, vec3(.333));
  float ke = smoothstep(.35, .65, vLay.x + (le - lg) * .35 + (n - .5) * .5);
  float kk = smoothstep(.4, .6, vLay.y + (lk - lg) * .25 + (n - .5) * .35);
  float kr = smoothstep(.38, .62, vLay.z + (lr - le) * .22 + (n - .5) * .3);
  vec3 c = mix(mix(mix(grass, earth, ke), rock, kk), road, kr);
  c *= mix(1., .42, vLay.w);
  float hk = dot(vec3(relief(tRock, vAt.zy * .16, mk), relief(tRock, p * .16, mk), relief(tRock, vAt.xy * .16, mk)), w);
  gLum = mix(mix(mix(relief(tGrass, p * .23, mg), relief(tEarth, p * .3, me), ke), hk, kk), relief(tRoad, p * .34, mr), kr);
  // Rain makes it dark. Snow lies in patches, thin where the army has trodden it down.
  c *= 1. - .36 * uWet;
  float white = uSnow * smoothstep(.6, .92, normalize(vUp).y) * smoothstep(.22, .5, n + .2 * (lg - 1.)) * (1. - .8 * kr) * (1. - vLay.w);
  diffuseColor.rgb = mix(c, vec3(.46, .5, .57) * (.75 + .25 * gLum), white * .92);
}`
const NORMAL = /* glsl */ `
#include <normal_fragment_maps>
{
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1);
  normal = normalize(abs(det) * normal - sign(det) * (dFdx(gLum) * r1 + dFdy(gLum) * r2) * .035);
}`

function material(colors) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0 })
  const u = { tGrass: { value: picture('surface/grass-c') }, tEarth: { value: picture('surface/dirt-c') }, tRoad: { value: picture('surface-scan/dirt-stony-c') }, tRock: { value: picture('surface/rock-c') } }
  for (const [k, v] of Object.entries(colors)) u[k] = { value: new THREE.Color(v) }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, LYING)
    s.vertexShader = s.vertexShader.replace('#include <common>', VERT).replace('#include <begin_vertex>', '#include <begin_vertex>\nvLay = aLay; vAt = position; vUp = normal;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', FRAG).replace('#include <color_fragment>', COLOR).replace('#include <normal_fragment_maps>', NORMAL).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= 1. - .5 * uWet;')
  }
  return m
}

const flow = { value: 0 }
/** Moves the water. seconds is the clock of the run. */
export const runWater = (seconds) => { flow.value = seconds }
/** Dark, clear water with ripples that travel down the bed. */
function river() {
  const m = new THREE.MeshStandardMaterial({ color: '#24403c', roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.9 })
  m.onBeforeCompile = (s) => {
    s.uniforms.uFlow = flow
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', FRAG_NOISE).replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n{ vec2 p = vAt.xz; vec2 a = grad(vec2(p.x * 1.9, p.y * .8 - uFlow * 1.3)), b = grad(vec2(p.x * 4.1 + 7., p.y * 2.3 - uFlow * 2.1)); normal = normalize(normal + (viewMatrix * vec4(a.x * .16 + b.x * .08, 0., a.y * .1 + b.y * .06, 0.)).xyz); }')
  }
  return m
}
const FRAG_NOISE = /* glsl */ `
#include <common>
varying vec3 vAt; uniform float uFlow;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float soft(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1.)), f.x), f.y); }
vec2 grad(vec2 p){ float e = .08, c = soft(p); return vec2(soft(p + vec2(e, 0.)) - c, soft(p + vec2(0., e)) - c) / e; }`

/** Flat band along a line, for the water. */
function ribbon(points, half) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z))), pos = [], idx = [], n = 60, p = new THREE.Vector3(), t = new THREE.Vector3()
  for (let i = 0; i <= n; i++) { curve.getPoint(i / n, p); curve.getTangent(i / n, t); pos.push(p.x - t.z * half, 0, p.z + t.x * half, p.x + t.z * half, 0, p.z - t.x * half); if (i) { const a = i * 2; idx.push(a - 2, a - 1, a + 1, a - 2, a + 1, a) } }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals()
  if (g.getAttribute('normal').getY(0) < 0) { g.setIndex(idx.map((_, i) => idx[i - (i % 3) + [0, 2, 1][i % 3]])); g.computeVertexNormals() }
  return g
}

/** Builds the land and the stream. Returns height(x, z) of the drawn ground. */
export function makeGround(ctx) {
  const land = ctx.world.terrain({ size: 128, detail: 220, height, surface: 'dirt' }), mesh = land.mesh
  const p = mesh.geometry.getAttribute('position'), nor = mesh.geometry.getAttribute('normal'), lay = new Float32Array(p.count * 4)
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), road = toRoad(x, z), wet = toStream(x, z), steep = 1 - nor.getY(i)
    lay[i * 4] = Math.max(smooth(1 - (road - 1.2) / 1.5) * 0.85, smooth(1 - (wet - 2) / 1.6) * 0.9, smooth((noise(x * 0.12, z * 0.12, 21) - 0.6) * 5) * 0.75)
    lay[i * 4 + 1] = Math.max(smooth((steep - 0.16) * 6), smooth(1 - (wet - 1) / 1.2) * 0.8, clamp(slopeAt(x, z) - 1.1) * 0.8)
    lay[i * 4 + 2] = smooth(1 - (road - 0.62) / 0.95)
    lay[i * 4 + 3] = smooth(1 - (wet - 1) / 1.6)
  }
  mesh.geometry.setAttribute('aLay', new THREE.BufferAttribute(lay, 4))
  mesh.material = material({ uGrass: toned(ctx.theme, 'ground', '#5c6836'), uDry: toned(ctx.theme, 'ground', '#93874f'), uEarth: '#75604a', uRoad: '#a08c6e', uRock: '#858078' })
  mesh.userData.ownMaterial = true
  // The road stays in the light, and the shadow pass stays cheap.
  mesh.castShadow = false
  const water = new THREE.Mesh(ribbon(STREAM, 2.6), river()); water.position.y = WATER; water.receiveShadow = true; ctx.scene.add(water)
  return land.height
}
