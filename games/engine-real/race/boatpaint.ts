import * as THREE from 'three'
import { shared } from '../../engine/materials'
import { hint } from '../../engine/plain'
import { evening } from '../sky'
import { MIRROR_READ, mirrorUniforms } from './mirror'

// Skins of the race boat: gold lacquer, wet black gelcoat, carbon, glass, lamps, and one
// for all small parts. Ordinary materials of three.js with parts of their shader
// swapped, like those of the cars in paint.ts, but a boat lives over water: what it
// mirrors below the horizon is a moving sea with foam beside the hull, its lower part
// is wet, and drops run over everything above. Lengths are metres.

/** Joints: hull, steering wheel, drives, propellers, trim tabs, two heads, antenna. Left before right. */
export const BOAT_JOINTS = 11
/** What moves and changes on one boat, shared by all its materials. */
export interface BoatRig {
  joints: { value: THREE.Matrix4[] }
  /** Propellers: 0 blades can be seen, 1 they are a dish. */ spin: { value: number }
  /** Where the wet part ends: height at the middle of the boat, rise for every metre to the bow, how far runs reach above it, how fast they are driven aft. */ line: { value: THREE.Vector4 }
  /** Drops on it: 0 dry to 1 after a wave. */ wet: { value: number }
  /** White water beside the hull, 0 to 1. */ wash: { value: number }
  /** Lamps outside, light in the cabin. */ lamps: { value: THREE.Vector2 }
  /** 1 while the camera is in the cabin: there it is dry. */ inside: { value: number }
}
/** 1 in the evening, 0 at noon. */
const late = { get value() { return Math.min(1, Math.max(0, (1 - evening.day) * 2.5)) }, set value(_: number) { /* belongs to the sky */ } }
export const boatRig = (): BoatRig => ({ joints: { value: Array.from({ length: BOAT_JOINTS }, () => new THREE.Matrix4()) }, spin: { value: 0 }, line: { value: new THREE.Vector4(0.1, 0, 0.4, 0) }, wet: { value: 0.5 }, wash: { value: 0 }, lamps: { value: new THREE.Vector2(1, 1) }, inside: { value: 0 } })

const VERT_PARS = /* glsl */ `
#include <common>
attribute vec4 aRig; uniform mat4 uJoint[${BOAT_JOINTS}]; uniform float uSpin;
varying vec3 vObj, vObjN; varying float vShade, vGlow, vFade; flat varying mat3 vTurn; flat varying int vKind;`
const VERT_NORMAL = /* glsl */ `
#include <beginnormal_vertex>
float role = floor(aRig.x / 16.); mat4 J = uJoint[int(aRig.x - role * 16. + .5)]; objectNormal = mat3(J) * normal; vTurn = normalMatrix * mat3(J);`
const VERT_MAIN = /* glsl */ `
#include <begin_vertex>
vObj = position; vObjN = normal; vKind = int(aRig.y + .5); vGlow = aRig.z / 255.; vGlow *= vGlow; vShade = aRig.w / 255.; transformed = (J * vec4(position, 1.)).xyz;
vFade = role > 1.5 ? 0. : role > .5 ? 1. - uSpin * .92 : 1.; if (vFade < .01) transformed = J[3].xyz;`
const NOISE = /* glsl */ `
vec3 pHash(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float pNoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  vec4 a = vec4(pHash(i).x, pHash(i + vec3(1,0,0)).x, pHash(i + vec3(0,1,0)).x, pHash(i + vec3(1,1,0)).x), b = vec4(pHash(i + vec3(0,0,1)).x, pHash(i + vec3(1,0,1)).x, pHash(i + vec3(0,1,1)).x, pHash(i + vec3(1,1,1)).x);
  a = mix(a, b, f.z); return mix(mix(a.x, a.y, f.x), mix(a.z, a.w, f.x), f.y); }
vec3 pHash2(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yxx) * q.zyx); }
// Height and slope of a soft field.
vec3 pField(vec2 p){ vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f), d = 6. * f * (1. - f); float a = pHash2(i).x, b = pHash2(i + vec2(1, 0)).x, c = pHash2(i + vec2(0, 1)).x, e = pHash2(i + 1.).x, k = a - b - c + e; return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, d * (vec2(b - a, c - a) + k * u.yx)); }`
const FRAG_PARS = /* glsl */ `
#include <common>
${NOISE}
varying vec3 vObj, vObjN; varying float vShade, vGlow, vFade; flat varying mat3 vTurn; flat varying int vKind;
uniform float uSpin, uWet, uWash, uSeaTime, uLate, uInside; uniform vec4 uLine; uniform vec2 uLamps;
float gRough = .5, gMetal = 0., gCoat = 0., gCoatRough = .04, gF0 = .04, gMean = 1., gPx = 0., gWetness = 0., gSpeck = 0.; vec3 gGlow = vec3(0.), gTilt = vec3(0.);
vec3 grey(vec3 c){ float l = dot(c, vec3(.3, .6, .1)); return mix(c, l * vec3(1.05, 1., .94), clamp((c.b - l) / max(l, 1e-5) * 6., 0., 1.)); }
/** The plane drops lie on: along the hull and up its side, or the deck from above. */
void plane(out vec2 q, out vec3 T, out vec3 B){ vec3 a = abs(vObjN); if (a.y > max(a.x, a.z) * 1.1) { q = vObj.zx; T = vec3(0., 0., 1.); B = vec3(1., 0., 0.); } else if (a.x > a.z) { q = vObj.zy; T = vec3(0., 0., 1.); B = vec3(0., 1., 0.); } else { q = vObj.xy; T = vec3(1., 0., 0.); B = vec3(0., 1., 0.); } }
/** A film of water below the line, runs above it, drops on the rest. */
void water(){
  gPx = max(length(dFdx(vObj)), length(dFdy(vObj))); if (uInside > .5) return; float line = uLine.x + uLine.y * vObj.z, up = vObj.y - line; vec2 q; vec3 T, B; plane(q, T, B);
  // The edge is torn into tongues that the wind lays back.
  float tongue = pField(vec2(q.x * 3.1 + up * .8, up * .7)).x * .6 + pField(vec2(q.x * 11. + up * 2.2, up * 1.3)).x * .4, film = smoothstep(uLine.z * tongue + .05, uLine.z * tongue - .05, up);
  gWetness = max(film, uWet * .25);
  if (abs(vObjN.y) < .8) { // Runs: narrow, long, slanting aft; the film itself has slow ripples.
    vec2 r = vec2(q.x * 26. + up * 11. + uSeaTime * uLine.w * .8, up * 1.6 + uSeaTime * .22); vec3 f = pField(r), g = pField(vec2(q.x * 5. + up * 3. + uSeaTime * uLine.w * 2.3, up * 4. + uSeaTime * 1.1)); float seen1 = 1. - smoothstep(.004, .016, gPx), seen2 = 1. - smoothstep(.03, .2, gPx), far = smoothstep(1.3, .0, up) * max(uWet, film);
    float ridge = smoothstep(.62, .8, f.x) * far; gTilt += T * f.y * (.05 * film + .10 * ridge) * seen1 + (T * g.y + B * g.z) * .035 * film * seen2; gWetness = max(gWetness, ridge); }
  // Drops: three sizes, each fades before it gets finer than the picture.
  float many = uWet * mix(.55, .25, film); if (many > .01) for (int i = 0; i < 3; i++) {
    float s = i == 0 ? .034 : i == 1 ? .015 : .0065, seen = 1. - smoothstep(.07, .26, gPx / s); if (seen <= 0.) continue;
    vec2 g = q / s + float(i) * 7.3, c = floor(g); vec3 h = pHash2(c + float(i) * 31.); if (h.z > many * (i == 0 ? .35 : 1.)) continue;
    vec2 d = g - c - .5 - (h.xy - .5) * .45; d.y *= .8; float r = .12 + .17 * fract(h.z * 91.7), l = dot(d, d) / (r * r); if (l < 1.) gTilt += (T * d.x + B * d.y / .8) / r * .75 * seen * (1. - l * l * .5); }
  // Farther away a drop is a speck of light now and then.
  { float s = exp2(ceil(log2(max(gPx * 1.2, .006)))); vec3 h = pHash2(floor(q / s) + 13.); vec2 e = fract(q / s) - .5; gSpeck = step(1. - .009 * uWet, h.x) * h.y * smoothstep(.5, .1, length(e)) * smoothstep(.004, .010, gPx) * smoothstep(.05, .02, gPx); }
}
vec3 mirrorLook(vec3 p, vec3 r, float rough);
/** What comes from direction r to place p. Below the horizon it is not the flat sea of the cube but one with waves, and with foam where the boat throws it. */
vec3 seen(vec3 p, vec3 r, float rough){
  float t = r.y < -.003 ? clamp((p.y - uMirror.z) / -r.y, .0, 400.) : 400., below = smoothstep(-.003, -.03, r.y); vec2 q = p.xz + r.xz * t; float foot = t * (rough * rough * 1.5 + gPx * .4 + .004);
  vec3 a = pField(q * .55 + uSeaTime * vec2(.35, .2)), b = pField(q * vec2(1.9, 1.7) - uSeaTime * vec2(.5, .8) + 9.), c = pField(q * 6.1 + uSeaTime * vec2(1.4, -.9)); float calm = 1. - .6 * smoothstep(.1, .4, rough); vec2 s = a.yz * calm * .16 * (1. - smoothstep(.8, 3., foot)) + b.yz * calm * .15 * (1. - smoothstep(.25, 1., foot)) + c.yz * .10 * (1. - smoothstep(.08, .3, foot));
  vec3 n = normalize(vec3(-s.x, 1., -s.y)), up = reflect(r, n); up.y = abs(up.y) + .03; float f = .03 + .97 * pow(1. - saturate(dot(-r, n)), 5.); f = max(f, .4 * (1. - calm)); // a soft mirror sees many waves at once
  vec3 look = mirrorLook(p, normalize(mix(r, up, step(-.0, -r.y))), mix(rough, max(rough, .22), below)), deep = textureLod(tMirror, vec3(0., -1., 0.), max(log2(uMirror.y) - 2., 0.)).rgb;
  vec3 sea = mix(deep, look, min(f * 1.15, 1.)); float white = uWash * smoothstep(4.5, .3, t * length(r.xz)) * mix(smoothstep(.30, .62, a.x * .5 + b.x * .35 + c.x * .25 + uWash * .1), .55, (1. - calm) / .6);
  sea = mix(sea, vec3(gMean) * .5, white * .55); return mix(look, sea, below);
}`

/** Light from around, from the live cube. */
const AROUND = /* glsl */ `
#if defined( RE_IndirectDiffuse ) && defined( RE_IndirectSpecular )
{
  vec3 wP = ((vec4(geometryPosition, 1.) - viewMatrix[3]) * viewMatrix).xyz, wV = transformDirectionByInverseViewMatrix(geometryViewDir, viewMatrix), wN = normalize(transformDirectionByInverseViewMatrix(geometryNormal, viewMatrix));
  float open = clamp(vShade, 0., 1.), nv = saturate(dot(nonPerturbedNormal, geometryViewDir)), soft = mix(.1, 1., open), sharp = mix(.05, 1., smoothstep(.0, .6, open + nv * .1));
  if (uMirror.x > .5) {
    gMean = max(dot(mirrorAround(vec3(0., 1., 0.)), vec3(.3, .6, .1)), 1e-5);
    irradiance = mirrorAround(wN) * PI * open; irradiance += vec3(gMean) * uWash * .28 * saturate(.35 - wN.y) * smoothstep(1.6, .2, wP.y - uMirror.z) * PI * open;
    radiance = seen(wP, reflect(-wV, wN), material.roughness) * mix(sharp, soft, saturate(material.roughness * 2.));
    #ifdef USE_CLEARCOAT
    clearcoatRadiance = seen(wP, reflect(-wV, normalize(transformDirectionByInverseViewMatrix(geometryClearcoatNormal, viewMatrix))), gCoatRough) * sharp;
    #endif
  }
  #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
  else {
    irradiance = getIBLIrradiance(geometryNormal) * open * uMirror.w; radiance = getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * soft * uMirror.w; gMean = max(dot(getIBLIrradiance(vec3(0., 1., 0.)), vec3(.3, .6, .1)) / PI, 1e-5);
    #ifdef USE_CLEARCOAT
    clearcoatRadiance = getIBLRadiance(geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness) * sharp * uMirror.w;
    #endif
  }
  #endif
}
#endif`
/** An edge that is thinner than a dot would sparkle; where the sky hardly comes in, the sun does not either. */
const THIN = /* glsl */ `
{ float curl = length(fwidth(nonPerturbedNormal)), calm = 1. / (1. + curl * curl * 14.), leak = smoothstep(.04, .3, vShade); reflectedLight.directDiffuse *= leak; reflectedLight.directSpecular *= calm * leak; reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(gMean * mix(4., 40., calm)));
#ifdef USE_CLEARCOAT
clearcoatSpecularDirect = min(clearcoatSpecularDirect * mix(.3, 1., calm) * leak, vec3(gMean * mix(12., 160., calm)));
#endif
#ifndef SEE_THROUGH
{ // The low sun again, thrown up by the waves: bright bands that wander over the side which looks at it.
  vec3 up = (viewMatrix * vec4(0., 1., 0., 0.)).xyz; float high = dot(sunTo, up), low = uLine.x + uLine.y * vObj.z; vec3 from = sunTo - 2. * high * up; float nl = max(dot(nonPerturbedNormal, from), 0.);
  if (nl > .01 && high > 0.) { vec2 q = vec2(vObj.z * .75 + vObj.x * .6, (vObj.y - low) * 2.6); vec3 a = pField(q + uSeaTime * vec2(.9, .5)), b = pField(q * 1.9 + a.yz * .55 - uSeaTime * vec2(.7, 1.1) + 5.); float band = pow(1. - abs(a.x * .55 + b.x * .45 - .5) * 2., 5.), mirrored = .02 + .98 * pow(1. - high, 5.);
    reflectedLight.directSpecular += sunIn * nl * mirrored * (band * .42 + .06) * smoothstep(3., .2, vObj.y - low) * diffuseColor.rgb * mix(.32, .75, gMetal); } }
reflectedLight.indirectSpecular += (vec3(gMean) * .5 + sunIn * .10 * max(dot(nonPerturbedNormal, sunTo), .15)) * gSpeck * smoothstep(.2, .6, vShade);
#endif
}`

type Shader = { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }
interface Parts { key: string; uniforms?: Record<string, THREE.IUniform>; head?: string; /** Sets diffuseColor.rgb, gRough, gMetal, gCoat, gF0, gGlow, gTilt. */ color: string; /** Changes `normal`. */ relief?: string; /** Changes `irradiance` and `radiance`, the light from around under the lacquer. */ around?: string; coat?: string; last?: string; plain?: string }
function build<M extends THREE.MeshStandardMaterial>(m: M, j: BoatRig, p: Parts): M {
  m.onBeforeCompile = (s: Shader) => {
    Object.assign(s.uniforms, mirrorUniforms, { uJoint: j.joints, uSpin: j.spin, uLine: j.line, uWet: j.wet, uWash: j.wash, uLamps: j.lamps, uInside: j.inside, uSeaTime: shared.time, uLate: late }, p.uniforms)
    s.vertexShader = s.vertexShader.replace('#include <common>', VERT_PARS).replace('#include <beginnormal_vertex>', VERT_NORMAL).replace('#include <begin_vertex>', VERT_MAIN)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `${FRAG_PARS.replace('vec3 mirrorLook(vec3 p, vec3 r, float rough);', MIRROR_READ)}\n${p.head ?? ''}`)
      .replace('#include <color_fragment>', `if (vFade < .999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) > vFade) discard;\nwater();\n${p.color}\ngGlow += vec3(1., .56, .25) * vGlow * (diffuseColor.rgb + .012) * uLamps.y;\n${hint(p.plain ?? '')}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gMetal;')
      .replace('#include <normal_fragment_maps>', p.relief ?? 'normal = normalize(normal + vTurn * gTilt);').replace('#include <clearcoat_normal_fragment_maps>', `#ifdef USE_CLEARCOAT\nclearcoatNormal = normalize(clearcoatNormal + vTurn * gTilt);\n${p.coat ?? ''}\n#endif`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gGlow;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat = clamp(gCoat, 0., 1.); material.clearcoatF0 = vec3(gF0); material.clearcoatF90 = 1.; material.clearcoatRoughness = clamp(gCoatRough + geometryRoughness, .03, 1.);\n#else\nif (gMetal < .5) material.specularColor = mix(vec3(gF0), diffuseColor.rgb, gMetal);\n#endif')
      .replace('#include <lights_fragment_begin>', `vec3 sunIn = vec3(0.), sunTo = vec3(0., 1., 0.);\n${THREE.ShaderChunk.lights_fragment_begin.replace('rlSun = reflectedLight', 'sunIn = directLight.color; sunTo = directLight.direction; rlSun = reflectedLight')}`)
      .replace('#include <lights_fragment_maps>', AROUND + '\n' + (p.around ?? '')).replace('#include <aomap_fragment>', THIN + (p.last ?? ''))
      // Alpha tells the lens how much is direct light. A boat brings its own darkness; the lens would lay a trembling one over it.
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n#ifdef OPAQUE\ngl_FragColor.a = 1.;\n#endif')
  }
  m.customProgramCacheKey = () => `race-boat-${p.key}`
  return m
}

// ---- Lacquer ----------------------------------------------------------------

/** Gold of the boat, as light. */
export const BOAT_GOLD = new THREE.Color(0.95, 0.60, 0.29)
export interface BoatCoat extends THREE.MeshPhysicalMaterial { /** base: linear light. metal: 1 gold, 0 a plain colour. mark: null for the sign of Ploot, a texture for the badge of a coin, false for none. */ dress(o: { base: THREE.Color; metal: number; mark: THREE.Texture | null | false }): void }
/** Middle of the emblem on the side: z, y, and the size of its picture in metres. */
export const BOAT_MARK = new THREE.Vector3(-4.44, 1.075, 2.06)
const SIGN = /* glsl */ `
uniform vec3 uBase, uMarkAt; uniform vec2 uCoat; uniform sampler2D tMark;
/** The P with the two eyes, drawn from its own numbers (refs/ploot-mark.svg): sharp from any distance. rgb pigment, a cover. */
vec4 sign1(vec2 q, float px){
  float w = max(px, .02) * .75, body = min(length(q - vec2(34., 27.)) - 23., length(vec2(q.x - 18., q.y - clamp(q.y, 27., 54.))) - 7.); vec4 c = vec4(vec3(.0055, .0045, .0035), smoothstep(1.2 + w, 1.2 - w, body)); if (c.a <= 0.) return c;
  c.rgb = mix(c.rgb, vec3(1., .6239604, .0684782), smoothstep(w, -w, body));
  for (int i = 0; i < 2; i++) { vec2 e = q - vec2(31. + 16. * float(i), 25.5), k = e / vec2(7., 8.4); float d = (length(k) - 1.) * 7.5; c.rgb = mix(c.rgb, vec3(.86), smoothstep(w, -w, d)); c.rgb = mix(c.rgb, vec3(.0273209, .0159963, .0), smoothstep(w, -w, length(e - vec2(2.4, .6)) - 4.5)); }
  return c;
}
vec3 grain(vec3 p, float px){
  float l = max(log2(max(px * 1.5, 1e-6) / .0006), 0.), k = floor(l); p = mat3(.36, .48, -.8, -.8, .6, 0., .48, .64, .6) * p; vec3 a = pHash(floor(p / (.0006 * exp2(k))) + k * 7.), b = pHash(floor(p / (.0006 * exp2(k + 1.))) + k * 7. + 7.);
  return (mix(a, b, l - k) - .5) * mix(1., .035, smoothstep(.0, 3.4, l));
}
/** Flakes as light and dark: each cell is one flake, or from afar a handful of them, never finer than the picture. x: this one from 0 to 1, y: how much of it is left at this distance. */
vec2 flakes(vec3 p, float px){
  float l = max(log2(max(px * 1.45, 1e-6) / .0007), 0.), k = floor(l), f = smoothstep(.25, .75, l - k); p = mat3(.36, .48, -.8, -.8, .6, 0., .48, .64, .6) * p; float a = pHash(floor(p / (.0007 * exp2(k))) + k * 7.).x, b = pHash(floor(p / (.0007 * exp2(k + 1.))) + k * 7. + 7.).x;
  return vec2(mix(a, b, f), mix(1., .34, smoothstep(.0, 4.5, l)) * smoothstep(.10, .02, px));
}`
/** Metal flakes under a clear coat, the emblem between them. */
export function boatPaint(j: BoatRig): BoatCoat {
  const u = { uBase: { value: BOAT_GOLD.clone() }, uMarkAt: { value: BOAT_MARK.clone() }, uCoat: { value: new THREE.Vector2(1, 1) }, tMark: { value: null as THREE.Texture | null } }
  const m = build(new THREE.MeshPhysicalMaterial({ clearcoat: 1 }) as unknown as BoatCoat, j, {
    key: 'gold', uniforms: u, head: SIGN,
    color: /* glsl */ `
      float metal = uCoat.x, flat1 = 0., facing = saturate(dot(normalize(vNormal), normalize(vViewPosition)) * (gl_FrontFacing ? 1. : -1.)); vec3 pig = uBase; vec2 flake = flakes(vObj, gPx);
      if (abs(vObjN.x) > .75 && uCoat.y > .5) {
        vec2 d = vec2(vObjN.x > 0. ? uMarkAt.x - vObj.z : vObj.z - uMarkAt.x, uMarkAt.y - vObj.y) / uMarkAt.z; 
        if (max(abs(d.x), abs(d.y)) < .56) {
          vec4 c; if (uCoat.y < 1.5) c = sign1(d * 64. + 32., gPx / uMarkAt.z * 64.); else { float r = length(d) / .47, w = gPx / uMarkAt.z / .47; c = vec4(texture2D(tMark, vec2(d.x, -d.y) / .94 + .5).rgb, smoothstep(1. + w, 1. - w, r)); }
          pig = mix(pig, c.rgb, c.a); metal *= 1. - c.a; flat1 = c.a; }
      }
      diffuseColor.rgb = pig; gMetal = metal; float lost = smoothstep(.0012, .008, gPx); gRough = mix(.5, mix(.25, .33, lost), metal); gCoat = 1.; gF0 = .045;
      // At a flat angle the flakes hide each other and every wave would be drawn out into a scratch: there it is satin.
      gCoatRough = mix(.02 + .05 * lost * uWet, .125, metal); gCoatRough += metal * .20 * smoothstep(.70, .28, facing); gTilt *= mix(1., mix(.10, .55, smoothstep(.3, .8, facing)), metal); gSpeck *= mix(1., .35, metal);`,
    relief: 'normal = normalize(normal + vTurn * (grain(vObj, gPx) * .19 * metal + gTilt * .15));',
    // Gold keeps its own colour under a blue sky. Pure sums would make it olive; no camera that is set for the evening shows that.
    // Light and dark of what it mirrors lie a little farther apart than they are, and the white water throws soft light on the flank.
    around: `if (metal > 0.) { vec3 warm = mix(vec3(1.10, .955, .80), vec3(1.31, .885, .62), uLate) * 2.3; float low = uLine.x + uLine.y * vObj.z, up = vObj.y - low;
      // Two mirrors in one: the flakes lie almost flat and show sky, sea and rocks as shapes, the ones that lie askew blur them. Dark stays dark: that is what tells metal from paint.
      float a = mix(dot(radiance, vec3(.3, .6, .1)), dot(clearcoatRadiance, vec3(.3, .6, .1)), .48), g = a / gMean; a = gMean * pow(max(g, 1e-3), 1.32) * 1.02;
      // Away from the sun a flank lives on what lies around it: the bright sky low over the sea, white water and haze, in large soft shapes that drift past. The cube has them too dark and too even.
      float shy = 1. - smoothstep(.0, .35, dot(nonPerturbedNormal, sunTo)), soft1 = pField(vec2(vObj.z * .36 - uSeaTime * .35, up * .8 + 3.)).x * .75 + pField(vec2(vObj.z * .8 - uSeaTime * .8 + up * .7, up * 1.1)).x * .25;
      // Streaks of light stand on the flank, slanting, as the crests beside it throw them.
      float s1 = pField(vec2(vObj.z * .62 + up * .45 - uSeaTime * .45, up * .30 + 5.)).x, face1 = smoothstep(.45, .85, saturate(dot(nonPerturbedNormal, geometryViewDir))), streak = mix(.18, smoothstep(.42, .95, s1), face1);
      // The stern quarter looks out over the bright white water behind the boat.
      float quarter = smoothstep(-2.2, -4.6, vObj.z) * smoothstep(.55, .85, abs(vObjN.x)) * shy;
      a *= 1. + shy * (.10 + 2.0 * smoothstep(.42, .80, soft1) * (1. - abs(nonPerturbedNormal.y) * .5)); a += gMean * shy * (.12 + .85 * streak); a = a * (1. + .08 * shy + .30 * quarter) + gMean * shy * .22 * quarter;
      // A flake is a small mirror of its own: most are a little darker than the coat, a few flash.
      { float f1 = flake.x, h1 = f1 * f1; a *= 1. + flake.y * (.62 * (f1 - .5) + 1.3 * smoothstep(.92, 1., f1)); }
      // Every crease is a narrow round, and somewhere on it the brightest of the sky lies.
      { float curl = length(fwidth(nonPerturbedNormal)), rim = smoothstep(.05, .34, curl) * smoothstep(.25, .7, vShade); a += gMean * rim * (.9 + 1.6 * smoothstep(.2, 1.4, g)); }
      float foam = uWash * smoothstep(1.7, .3, up) * (1. - abs(nonPerturbedNormal.y) * .3) * smoothstep(.35, .95, pField(vec2(vObj.z * .8 + up * .9 + uSeaTime * 2.6, up * .8 + uSeaTime * .4)).x); a += gMean * foam * .55;
      irradiance = mix(irradiance, dot(irradiance, vec3(.3, .6, .1)) * warm, .9 * metal); radiance = mix(radiance, a * warm, .9 * metal); }`,
    // Lacquer dries with faint waves, and a hull of this length is never quite even.
    coat: '{ float near = 1. - smoothstep(.0006, .002, gPx); if (near > .01) { vec3 q = vObj * 330.; clearcoatNormal = normalize(clearcoatNormal + vTurn * (vec3(pNoise(q), pNoise(q + 31.), pNoise(q + 67.)) - .5) * .0025 * near); } }',
    // A painted sign keeps its colour: in a red evening it would turn orange.
    last: 'if (metal > 0.) { // The low sun: a wide warm glow, and only its very core goes white.\n vec3 g1 = reflectedLight.directSpecular; float l2 = dot(g1, vec3(.3, .6, .1)), t2 = gMean * 7.; reflectedLight.directSpecular = mix(g1, g1 * t2 * (1. - exp(-l2 / t2)) / max(l2, 1e-6), metal);\n#ifdef USE_CLEARCOAT\n vec3 g2 = clearcoatSpecularDirect; float l3 = dot(g2, vec3(.3, .6, .1)), t3 = gMean * 14.; clearcoatSpecularDirect = mix(g2, g2 * mix(vec3(1.22, .92, .52), vec3(1.), smoothstep(30., 110., l3 / gMean)) * (t3 * (1. - exp(-l3 / t3)) + .25 * max(l3 - gMean * 45., 0.)) / max(l3, 1e-6), metal);\n#endif\n}\nif (flat1 > 0.) { float l1 = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(.3, .6, .1)) / max(dot(pig, vec3(.3, .6, .1)), 1e-3) * 3., top = gMean * mix(6.5, 3.5, smoothstep(.0, .35, dot(nonPerturbedNormal, sunTo))); l1 *= mix(4., 1., smoothstep(.0, .35, dot(nonPerturbedNormal, sunTo))); l1 = top * (1. - exp(-l1 / top)); reflectedLight.directDiffuse *= 1. - flat1; reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, pig * 1.17 * mix(vec3(1.), vec3(1.10, .80 - .13 * smoothstep(1.8, 3.3, l1 / gMean), .06), saturate(1. - pig.b / max(pig.r, .01))) * l1, flat1);\n#ifdef USE_CLEARCOAT\nclearcoatSpecularDirect *= 1. - .6 * flat1; clearcoatSpecularIndirect *= 1. - .82 * flat1;\n#endif\n}',
    plain: 'diffuseColor.rgb = pig * 1.2;',
  })
  m.dress = (o) => { u.uBase.value.copy(o.base); u.uCoat.value.set(o.metal, o.mark === false ? 0 : o.mark ? 2 : 1); u.tMark.value = o.mark || null; m.userData.albedo = u.uBase.value }
  m.userData.albedo = u.uBase.value; return m
}
/** Black gelcoat of the bottom: satin where it is dry, a black mirror where it is wet. */
export const boatGel = (j: BoatRig) => build(new THREE.MeshPhysicalMaterial({ clearcoat: 1 }), j, {
  key: 'gel', color: 'diffuseColor.rgb = mix(vec3(.0075), vec3(.004, .0042, .0045), gWetness); gRough = .42; gMetal = 0.; gCoat = 1.; gF0 = .04; gCoatRough = mix(.13, .015, gWetness); gSpeck *= .10;', last: 'reflectedLight.indirectSpecular *= .25; reflectedLight.directSpecular *= .15; clearcoatSpecularIndirect *= .62; // it lies under its own overhang', plain: 'diffuseColor.rgb = vec3(.02);',
})

// ---- Carbon -----------------------------------------------------------------

/** Woven carbon under lacquer. The weave is seen where something bright lies in it and nowhere else. */
export const boatCarbon = (j: BoatRig) => build(new THREE.MeshPhysicalMaterial({ clearcoat: 1 }), j, {
  key: 'carbon', head: 'float gWarp = .5, gHair = 1.; vec3 oT, oB; vec2 gBow = vec2(0.);',
  color: /* glsl */ `
    { const float TOW = .0055; vec3 n0 = normalize(vObjN); vec2 q; plane(q, oT, oB); oT = normalize(oT - n0 * dot(oT, n0)); oB = normalize(oB - n0 * dot(oB, n0)); q = mat2(.7071, .7071, -.7071, .7071) * q; { vec3 t = oT; oT = normalize(t + oB); oB = normalize(oB - t); }
      vec2 g = q / TOW, w = fwidth(g), c = floor(g), f = fract(g); float px = max(w.x, w.y), near = 1. - smoothstep(.3, 1.1, px), k = mod(c.x + c.y, 4.), warp = k < 2. ? 1. : 0., across = warp > .5 ? f.x : f.y, run = warp > .5 ? (mod(c.y + c.x, 2.) + f.y) * .5 : (mod(c.x + c.y, 2.) + f.x) * .5;
      gWarp = mix(.5, warp, near); vec2 bow = vec2((across - .5) * .7, (run - .5) * .5); gBow = (warp > .5 ? bow : bow.yx) * near; gHair = mix(.8, .7 + .5 * pNoise(vec3(across * 9., run + c.x * 3.1, c.y * 1.7)), near);
      diffuseColor.rgb = vec3(.0058, .0060, .0062); gMetal = 0.; gRough = .45; gCoat = 1.; gCoatRough = .035; gF0 = .042; }`,
  relief: 'normal = normalize(normal + vTurn * (oT * gBow.x + oB * gBow.y) * .5);', coat: 'clearcoatNormal = normalize(clearcoatNormal + vTurn * (oT * gBow.x + oB * gBow.y) * .045);',
  last: /* glsl */ `
    { vec3 T = normalize(vTurn * oT), B = normalize(vTurn * oB), H = normalize(sunTo + geometryViewDir); float th = dot(T, H) + gBow.y * .5, bh = dot(B, H) + gBow.x * .5, nl = max(dot(nonPerturbedNormal, sunTo), 0.);
      // Every tow shines like a brush, across its hairs and never along.
      float a = exp(-bh * bh / .02) * exp(-th * th / .25), b = exp(-th * th / .02) * exp(-bh * bh / .25); reflectedLight.directSpecular *= .05; reflectedLight.directSpecular += min(sunIn * nl * mix(b, a, gWarp) * .012 * gHair * smoothstep(.1, .5, vShade), vec3(gMean * 1.2));
      float l = dot(radiance, vec3(.3, .6, .1)) / gMean; reflectedLight.indirectSpecular = grey(radiance) * mix(.010, .034, smoothstep(.6, 2.5, l)) * mix(.55, 1.45, gWarp) * gHair; }`,
  plain: 'diffuseColor.rgb = vec3(.02);',
})

// ---- Glass, lamps, small parts ----------------------------------------------

/** Kind 0 the panes of the cabin, 1 the long band in the side: nearly black, with a dark room behind it. */
export const boatGlass = (j: BoatRig) => {
  const m = build(new THREE.MeshStandardMaterial({ transparent: true, premultipliedAlpha: true }), j, { key: 'glass', head: '#define SEE_THROUGH', color: 'diffuseColor.rgb = vec3(.0); gRough = .012; gMetal = 0.; gF0 = vKind == 1 ? .046 : .05;', relief: 'normal = normalize(normal + vTurn * gTilt * .8);', plain: 'diffuseColor.rgb = vec3(.02, .023, .026);' }), own = m.onBeforeCompile
  m.onBeforeCompile = (s, r) => {
    own.call(m, s, r)
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
      { float nv = saturate(dot(nonPerturbedNormal, geometryViewDir)), f = pow(1. - nv, 5.), tint = vKind == 1 ? .90 : .74; vec3 spark = vKind == 1 ? vec3(0.) : vec3(gMean) * .35 * gSpeck; gl_FragColor = vec4(totalSpecular + spark + vec3(.0010, .0011, .0011) * irradiance, clamp(mix(tint, 1., f), 0., 1.)); }`)
      .replace('#include <fog_fragment>', '#ifdef USE_FOG\n{ float f = rlFog(vRlRay); gl_FragColor.rgb = mix(gl_FragColor.rgb, rlHaze(normalize(vRlRay)) * gl_FragColor.a, f); }\n#endif').replace('#include <premultiplied_alpha_fragment>', '')
  }
  return m
}
const day = { get value() { return 0.35 + 0.65 * evening.day }, set value(_: number) { /* belongs to the sky */ } }
/** Bars of light in bow and stern. */
export const boatLamp = (j: BoatRig) => build(new THREE.MeshPhysicalMaterial({ clearcoat: 1 }), j, {
  key: 'lamp', uniforms: { uDay: day }, head: 'uniform float uDay;', plain: 'diffuseColor.rgb = vec3(1., .95, .85);',
  color: 'float into = saturate(dot(normalize(vNormal), normalize(vViewPosition))); diffuseColor.rgb = vec3(.5); gRough = .3; gCoat = 1.; gCoatRough = .03; gGlow = (vObj.z > 0. ? vec3(1., .93, .80) * 9. : vec3(1., .80, .55) * 3.2) * uLamps.x * uDay * mix(.45, 1., into) * mix(.85, 1., .5 + .5 * cos(vObj.z * 90.));',
})

/** Name, colour, roughness, metal, bumps, grain (1/m). The order is that of KINDS in assets-source/boat/pack.ts. */
const KINDS: readonly (readonly [string, readonly [number, number, number], number, number, number, number])[] = [
  ['black', [0.0055, 0.0056, 0.006], 0.05, 0, 0, 400], ['dark', [0.010, 0.010, 0.0105], 0.62, 0, 0.12, 700], ['rubber', [0.0065, 0.0066, 0.007], 0.75, 0, 0.14, 900], ['steel', [0.56, 0.55, 0.53], 0.17, 1, 0, 400], ['bright', [0.86, 0.60, 0.29], 0.13, 1, 0, 400],
  ['leather', [0.075, 0.034, 0.017], 0.5, 0, 0.3, 650], ['suit', [0.020, 0.021, 0.024], 0.85, 0, 0.35, 500], ['vest', [0.55, 0.105, 0.012], 0.75, 0, 0.3, 420], ['helmet', [0.62, 0.60, 0.56], 0.12, 0, 0, 400], ['visor', [0.006, 0.006, 0.007], 0.03, 0, 0, 400],
  ['screen', [0.004, 0.0045, 0.005], 0.06, 0, 0, 400], ['grip', [0.022, 0.020, 0.018], 0.9, 0, 0.7, 260], ['goldtrim', [0.70, 0.44, 0.18], 0.28, 1, 0, 400], ['goldmesh', [0.60, 0.37, 0.15], 0.34, 1, 0, 400], ['bronze', [0.52, 0.42, 0.30], 0.22, 1, 0.05, 900], ['soot', [0.004, 0.004, 0.004], 0.95, 0, 0, 400],
  ['zinc', [0.36, 0.36, 0.35], 0.55, 1, 0.2, 800], ['carbonseat', [0.010, 0.010, 0.011], 0.32, 0, 0, 400], ['glow', [0.8, 0.6, 0.4], 0.4, 0, 0, 400],
]
export interface BoatTrim extends THREE.MeshStandardMaterial { /** Colour of the bead, the grilles and the lines in the seats. */ accent(c: THREE.Color): void }
export function boatTrim(j: BoatRig): BoatTrim {
  const a = KINDS.map((k) => new THREE.Vector4(...k[1], k[2])), b = KINDS.map((k) => new THREE.Vector3(k[3], k[4], k[5])), n = KINDS.length
  const m = build(new THREE.MeshStandardMaterial() as unknown as BoatTrim, j, {
    key: 'trim', around: 'if (gMetal > .5) { float k = saturate((diffuseColor.r - diffuseColor.b) / max(diffuseColor.r, .01)); vec3 warm = mix(vec3(1.10, .955, .84), vec3(1.30, .90, .74), uLate) * 1.7; irradiance = mix(irradiance, dot(irradiance, vec3(.3, .6, .1)) * warm, k); radiance = mix(radiance, dot(radiance, vec3(.3, .6, .1)) * warm, k); }', uniforms: { uKindA: { value: a }, uKindB: { value: b } }, head: `uniform vec4 uKindA[${n}]; uniform vec3 uKindB[${n}];`,
    color: /* glsl */ `
      vec4 kA = uKindA[vKind]; vec3 kB = uKindB[vKind]; diffuseColor.rgb = kA.rgb; gRough = kA.a; gMetal = kB.x;
      if (vKind == 13) { vec2 g = fract(vObj.zy / .016 + vec2(0., .5 * mod(floor(vObj.z / .016), 2.))) - .5; float w = gPx / .016; diffuseColor.rgb *= mix(mix(.04, 1., smoothstep(.30 - w, .30 + w, max(abs(g.x), abs(g.y)))), .45, smoothstep(.4, 1., w)); }
      if (vKind == 11) { float g = abs(fract(vObj.x / .055) - .5) * 2., w = gPx / .0275; diffuseColor.rgb *= mix(.3, 1., smoothstep(.10 - w, .10 + w, g)); }
      if (vKind == 18) gGlow = vec3(1., .60, .30) * uLamps.y * 1.6; if (vKind == 10) gGlow = vec3(.10, .13, .14) * uLamps.y * .15;
      if (vKind > 4 && vKind < 11) gTilt = vec3(0.); // under the roof it is dry
      if (vKind < 3 || vKind == 11) gRough = mix(gRough, .06, gWetness * .7);`,
    relief: 'normal = normalize(normal + vTurn * gTilt); if (kB.y > 0.) { float near = 1. - smoothstep(.2, .7, gPx * kB.z); if (near > 0.) { vec3 q = vObj * kB.z; normal = normalize(normal + vTurn * (vec3(pNoise(q), pNoise(q + 31.), pNoise(q + 67.)) - .5) * kB.y * near); } }',
    last: 'if (vKind == 2 || vKind == 6 || vKind == 7 || vKind == 11) { reflectedLight.indirectSpecular *= .4; reflectedLight.directSpecular *= .3; }', plain: 'diffuseColor.rgb = kA.rgb;',
  })
  const at = ['bright', 'goldtrim', 'goldmesh'].map((k) => KINDS.findIndex((q) => q[0] === k)), own = at.map((i) => a[i]!.clone())
  m.accent = (c) => at.forEach((i, k) => { const o = own[k]!, l = k === 0 ? 1.15 : 1; if (c === BOAT_GOLD) a[i]!.copy(o); else a[i]!.set(Math.min(0.9, c.r * l), Math.min(0.9, c.g * l), Math.min(0.9, c.b * l), o.w) }); return m
}
export interface BoatSkins extends Record<string, THREE.Material> { paint: BoatCoat; trim: BoatTrim }
/** One material for each draw call, by the names in boat.bin. */
export const boatSkins = (j: BoatRig): BoatSkins => ({ paint: boatPaint(j), gel: boatGel(j), carbon: boatCarbon(j), trim: boatTrim(j), lamp: boatLamp(j), glass: boatGlass(j) })
