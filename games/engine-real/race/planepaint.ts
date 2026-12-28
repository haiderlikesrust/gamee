import * as THREE from 'three'
import { hint } from '../../engine/plain'
import { shared } from '../../engine/materials'
import { evening } from '../sky'
import { MIRROR_READ, mirrorUniforms } from './mirror'

// Skins of the race plane: lacquer and carbon in one material, one for all small parts,
// the canopy, the dish of the propeller. Ordinary materials of three.js with parts of
// their shader swapped, like those of the cars in paint.ts. The paint job is no picture:
// flash, stripe, sign, panel lines and rivets are shapes in the shader, sharp from any
// distance. Lengths are metres.

/** Joints: plane, propeller, ailerons, elevators, rudder, stick, head. Left before right. */
export const PLANE_JOINTS = 9
export const PLANE_DIALS = 6
/** What moves and changes on one plane, shared by all its materials. */
export interface PlaneRig {
  joints: { value: THREE.Matrix4[] }
  /** Propeller: 0 blades can be seen, 1 it is a dish. */ spin: { value: number }
  /** How far the propeller turns while the shutter is open, rad. */ smear: { value: number }
  /** Metres the wing tips stand above their place. */ flex: { value: number }
  /** Exhausts: 0 cold to 1 at full power. */ heat: { value: number }
  /** Lamps at the wing tips, flash of the white ones. */ lamps: { value: THREE.Vector2 }
  /** Dials on the panel: middle, radius, place of the needle 0 to 1. */ dials: { value: THREE.Vector4[] }
}
export const planeRig = (): PlaneRig => ({ joints: { value: Array.from({ length: PLANE_JOINTS }, () => new THREE.Matrix4()) }, spin: { value: 0 }, smear: { value: 0 }, flex: { value: 0 }, heat: { value: 0 }, lamps: { value: new THREE.Vector2(1, 0) }, dials: { value: Array.from({ length: PLANE_DIALS }, () => new THREE.Vector4()) } })

const VERT_PARS = /* glsl */ `
#include <common>
attribute vec4 aRig; uniform mat4 uJoint[${PLANE_JOINTS}]; uniform float uSpin, uFlex;
varying vec3 vObj, vObjN; varying float vShade, vHeat, vFade; flat varying mat3 vTurn; flat varying int vKind;`
/** The right arm hangs between shoulder and stick: the third number of the rig says how much it goes with the stick. */
const VERT_NORMAL = /* glsl */ `
#include <beginnormal_vertex>
float role = floor(aRig.x / 16.); int joint = int(aRig.x - role * 16. + .5); mat4 J = uJoint[joint]; if (joint == 7) J = uJoint[0] * (1. - aRig.z / 255.) + J * (aRig.z / 255.); objectNormal = mat3(J) * normal; vTurn = normalMatrix * mat3(J);`
const VERT_MAIN = /* glsl */ `
#include <begin_vertex>
vObj = position; vObjN = normal; vKind = int(aRig.y + .5); vHeat = aRig.z / 255.; vShade = aRig.w / 255.; transformed = (J * vec4(position, 1.)).xyz; { float out1 = max(abs(transformed.x) - .45, 0.); transformed.y += uFlex * out1 * out1 * .085 * smoothstep(-2.4, -1.9, transformed.z); }
vFade = role > 1.5 ? uSpin : role > .5 ? 1. - uSpin : 1.; if (vFade < .01) transformed = J[3].xyz;`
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
varying vec3 vObj, vObjN; varying float vShade, vHeat, vFade; flat varying mat3 vTurn; flat varying int vKind;
uniform float uSpin, uSeaTime, uHeat; uniform vec2 uLamps;
float gRough = .5, gMetal = 0., gCoat = 0., gCoatRough = .03, gF0 = .04, gMean = 1., gPx = 0., gFlat = 0.; vec3 gGlow = vec3(0.), gTilt = vec3(0.), gPig = vec3(0.);
vec3 grey(vec3 c){ float l = dot(c, vec3(.3, .6, .1)); return mix(c, l * vec3(1.05, 1., .94), clamp((c.b - l) / max(l, 1e-5) * 6., 0., 1.)); }
/** Length along the plane, to the right of the pilot, up: the axes of build.py. */
vec3 own(){ return vec3(vObj.z + .1615, -vObj.x, vObj.y + .004174); }
/** The plane a pattern lies on: from above, or from the side. */
void lie(out vec2 q, out vec3 T, out vec3 B){ vec3 a = abs(vObjN); T = vec3(0., 0., 1.); if (a.y > a.x * 1.1) { q = vObj.zx; B = vec3(1., 0., 0.); } else { q = vObj.zy; B = vec3(0., 1., 0.); } }
vec3 mirrorLook(vec3 p, vec3 r, float rough);
/** What comes from direction r to place p. The sea in the cube is flat: far below, its waves break the picture up a little. */
vec3 seen(vec3 p, vec3 r, float rough){
  if (r.y < -.02) { float t = min((p.y - uMirror.z) / -r.y, 500.); vec2 q = p.xz + r.xz * t; float foot = t * (rough * rough * 1.5 + gPx * .5 + .003), k = smoothstep(-.02, -.12, r.y); vec3 a = pField(q * .5 + uSeaTime * vec2(.3, .2)), b = pField(q * 1.7 - uSeaTime * vec2(.5, .7) + 9.); vec2 s = a.yz * .030 * (1. - smoothstep(.8, 3.5, foot)) + b.yz * .024 * (1. - smoothstep(.25, 1.2, foot)); r = normalize(r + vec3(s.x, 0., s.y) * k); }
  vec3 c = mirrorLook(p, r, rough); float f = 1. + r.y; if (r.y < 0. && f > .45) { f *= f; f *= f; vec3 sky = mirrorLook(p, normalize(vec3(r.x, .06 - r.y, r.z)), max(rough, .12)); float l = dot(c, vec3(.3, .6, .1)), k = dot(sky, vec3(.3, .6, .1)); c = mix(c, sky, .62 * f * smoothstep(.75, .30, l / max(k, 1e-5))); }
  return c;
}`

/** Light from around, from the live cube. */
const AROUND = /* glsl */ `
#if defined( RE_IndirectDiffuse ) && defined( RE_IndirectSpecular )
{
  vec3 wP = ((vec4(geometryPosition, 1.) - viewMatrix[3]) * viewMatrix).xyz, wV = transformDirectionByInverseViewMatrix(geometryViewDir, viewMatrix), wN = normalize(transformDirectionByInverseViewMatrix(geometryNormal, viewMatrix));
  float open = clamp(vShade, 0., 1.), nv = saturate(dot(nonPerturbedNormal, geometryViewDir)), soft = mix(.1, 1., open), sharp = mix(.05, 1., smoothstep(.0, .6, open + nv * .1));
  if (uMirror.x > .5) {
    gMean = max(dot(mirrorAround(vec3(0., 1., 0.)), vec3(.3, .6, .1)), 1e-5);
    irradiance = (mirrorAround(wN) + gMean * .26 * vec3(1.05, 1., .94) * saturate(.15 - wN.y)) * PI * open;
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
}`

type Shader = { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }
interface Parts { key: string; uniforms?: Record<string, THREE.IUniform>; head?: string; /** Sets diffuseColor.rgb, gRough, gMetal, gCoat, gF0, gGlow, gTilt. */ color: string; /** Changes `normal`. */ relief?: string; /** Changes `irradiance` and `radiance`, the light from around under the lacquer. */ around?: string; coat?: string; last?: string; plain?: string; /** Can be seen through: no holes for fading. */ see?: boolean }
function build<M extends THREE.MeshStandardMaterial>(m: M, j: PlaneRig, p: Parts): M {
  m.onBeforeCompile = (s: Shader) => {
    Object.assign(s.uniforms, mirrorUniforms, { uJoint: j.joints, uSpin: j.spin, uFlex: j.flex, uLamps: j.lamps, uHeat: j.heat, uSeaTime: shared.time }, p.uniforms)
    s.vertexShader = s.vertexShader.replace('#include <common>', VERT_PARS).replace('#include <beginnormal_vertex>', VERT_NORMAL).replace('#include <begin_vertex>', VERT_MAIN)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `${FRAG_PARS.replace('vec3 mirrorLook(vec3 p, vec3 r, float rough);', MIRROR_READ)}\n${p.head ?? ''}`)
      .replace('#include <color_fragment>', `if (${p.see ? 'false && ' : ''}vFade < .999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) > vFade) discard;\ngPx = max(length(dFdx(vObj)), length(dFdy(vObj)));\n${p.color}\n${hint(p.plain ?? '')}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gMetal;')
      .replace('#include <normal_fragment_maps>', p.relief ?? 'normal = normalize(normal + vTurn * gTilt);').replace('#include <clearcoat_normal_fragment_maps>', `#ifdef USE_CLEARCOAT\nclearcoatNormal = normalize(clearcoatNormal + vTurn * gTilt);\n${p.coat ?? ''}\n#endif`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gGlow;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat = clamp(gCoat, 0., 1.); material.clearcoatF0 = vec3(gF0); material.clearcoatF90 = 1.; material.clearcoatRoughness = clamp(gCoatRough + geometryRoughness, .03, 1.);\n#else\nif (gMetal < .5) material.specularColor = mix(vec3(gF0), diffuseColor.rgb, gMetal);\n#endif')
      .replace('#include <lights_fragment_begin>', `vec3 sunIn = vec3(0.), sunTo = vec3(0., 1., 0.);\n${THREE.ShaderChunk.lights_fragment_begin.replace('rlSun = reflectedLight', 'sunIn = directLight.color; sunTo = directLight.direction; rlSun = reflectedLight')}`)
      .replace('#include <lights_fragment_maps>', AROUND + '\n' + (p.around ?? '')).replace('#include <aomap_fragment>', THIN + (p.last ?? ''))
      // Alpha tells the lens how much is direct light. A plane brings its own darkness; the lens would lay a trembling one over it.
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n#ifdef OPAQUE\ngl_FragColor.a = 1.;\n#endif')
  }
  m.customProgramCacheKey = () => `race-plane-${p.key}`
  return m
}

// ---- Lacquer and carbon ------------------------------------------------------

export interface PlaneCoat extends THREE.MeshPhysicalMaterial { /** base: body, tail, tips. second: flash and fin. mark: null for the sign of Ploot, a texture for the badge of a coin, false for none. */ dress(o: { base: THREE.Color; second: THREE.Color; mark: THREE.Texture | null | false }): void }
const JOB = /* glsl */ `
uniform vec3 uBase, uSecond; uniform vec2 uMark; uniform sampler2D tMark;
float gCarbon = 0., gLine = 0.;
/** The P with the two eyes, drawn from its own numbers (refs/ploot-mark.svg): sharp from any distance. rgb pigment, a cover. */
vec4 sign1(vec2 q, float px){
  float w = max(px, .02) * .75, body = min(length(q - vec2(34., 27.)) - 23., length(vec2(q.x - 18., q.y - clamp(q.y, 27., 54.))) - 7.); vec4 c = vec4(vec3(.0055, .0045, .0035), smoothstep(1.2 + w, 1.2 - w, body)); if (c.a <= 0.) return c;
  c.rgb = mix(c.rgb, vec3(1., .6239604, .0684782), smoothstep(w, -w, body));
  for (int i = 0; i < 2; i++) { vec2 e = q - vec2(31. + 16. * float(i), 25.5), k = e / vec2(7., 8.4); float d = (length(k) - 1.) * 7.5; c.rgb = mix(c.rgb, vec3(.86), smoothstep(w, -w, d)); c.rgb = mix(c.rgb, vec3(.0273209, .0159963, .0), smoothstep(w, -w, length(e - vec2(2.4, .6)) - 4.5)); }
  return c;
}
/** Sign or badge. d: metres from its middle to the right and down, s: metres for 64 parts. */
vec4 mark(vec2 d, float s){
  if (uMark.x < .5 || max(abs(d.x), abs(d.y)) > s * .62) return vec4(0.);
  if (uMark.x < 1.5) { vec4 c = sign1(d / s * 64. + vec2(34., 27.), gPx / s * 64.); return c; }
  float r = length(d) / (s * .42), w = gPx / (s * .42); return vec4(texture2D(tMark, vec2(d.x, -d.y) / (s * .84) + .5).rgb, smoothstep(1. + w, 1. - w, r));
}
float inkIn(float d){ float w = max(gPx * .8, 2e-5); return smoothstep(w, -w, d); }
/** Second colour on the body, metres to its edge: the flash from the tail, the stripe over the wing with the belly, the keel under the nose, the dull patch before the canopy, the vent behind it. */
float flash(vec3 c){
  float a = (c.x + 2.440 - 1.22 * (c.z - .359)) / 1.577, b = max(c.z - .359 - .0516 * (c.x + 2.44), (c.x + 1.142 - 1.115 * (c.z - .426)) / 1.498), m = max(c.x - .42, 0.), n = max(.2 - c.x, 0.), h = sqrt(n * n + .25), s = (c.z - .25 + .195 * (h - .5) + 2.2 * m * m * m) / sqrt(1. + pow(.195 * n / h - 6.6 * m * m, 2.)), u = max(c.x - .7, 0.), k = c.z + .364 - .169 * u * u + .0458 * u * u * u - .045;
  float d = min(min(a, b), min(s, k)); if (c.z > .3) { vec2 e = vec2(c.x - .70, c.y) / vec2(.235, .215); d = min(d, (length(e) - 1.) * .2);
 }
  return d;
}
/** The slot behind the canopy that lets the warm air out: metres to its edge. Dark and deep, a wedge with round corners. */
float vent(vec3 c){ if (c.z < .6 || c.x > -1.3 || c.x < -1.7) return 1.; vec2 q = vec2(c.x + 1.375, abs(c.y) - .108 - .06 * (c.x + 1.375)), k = vec2(-.235, .0); float f = clamp(q.x / k.x, 0., 1.); return length(q - k * f) - mix(.036, .006, f); }
/** A gap w metres wide, d metres away. Seen flat it is thinner than a dot and would break into dashes that crawl: then it is drawn a dot and a half wide, and weaker in the same measure. */
void seam(float d, float w){ float px = clamp(fwidth(d), 1e-5, .5), wide = max(w, px * 1.6); gLine = max(gLine, clamp((wide * .5 + px * .5 - abs(d)) / px, 0., 1.) * min(1., w / wide * 1.15)); }
/** Rivets along a line: d across it, t along it. They bend the shine and carry a fine rim, no more. */
void rivets(float d, float t, vec3 T, vec3 B, float every){ float near = 1. - smoothstep(.0011, .0042, gPx); if (near <= 0. || abs(d) > .006) return; vec2 q = vec2((fract(t / every) - .5) * every, d); float r = length(q), R = .0026; if (r > R + gPx) return; gTilt += (T * q.x + B * q.y) / R * .055 * near * smoothstep(R + gPx, R * .5, r); gLine = max(gLine, .35 * near * (1. - smoothstep(0., .0006 + gPx, abs(r - R)))); }`
/** One material for all lacquer. Kinds: 0 body, 1 base colour, 2 carbon of the wings, 3 fin, 4 second colour. */
export function planePaint(j: PlaneRig): PlaneCoat {
  const u = { uBase: { value: new THREE.Color() }, uSecond: { value: new THREE.Color() }, uMark: { value: new THREE.Vector2(1, 0) }, tMark: { value: null as THREE.Texture | null } }
  const m = build(new THREE.MeshPhysicalMaterial({ clearcoat: 1 }) as unknown as PlaneCoat, j, {
    key: 'paint', uniforms: u, head: JOB + '\nfloat gWarp = .5, gHair = 1., hole = 0.; vec3 oT, oB; vec2 gBow = vec2(0.); float gDark = 0., gWide = 0.;',
    color: /* glsl */ `
      vec3 c = own(); vec3 nO = normalize(vObjN); vec2 lq; lie(lq, oT, oB); oT = normalize(oT - nO * dot(oT, nO)); oB = normalize(oB - nO * dot(oB, nO));
      float dark = 0.; vec4 sg = vec4(0.);
      if (vKind == 0) {
        dark = inkIn(flash(c)); float side1 = abs(c.y); { float v = vent(c); hole = inkIn(v); seam(v - .004, .0022); }
        seam(c.x + 1.034 + .10 * (c.z - .5), .0022); seam(c.x - .955, .0026); rivets(c.x - .943, c.z + side1 * .3, oB, oT, .034); rivets(c.x - .967, c.z + side1 * .3, oB, oT, .034); rivets(c.x + 1.022 + .10 * (c.z - .5), c.z, oB, oT, .034);
        if (c.x > .955) { seam(c.z - .035 - .05 * (c.x - .955), .0022); seam(c.x - 2.300, .0018); }
        if (c.x < -1.034 && c.x > -2.6) { seam(c.z - .50 + .06 * (c.x + 1.03), .0020); rivets(c.z - .488 + .06 * (c.x + 1.03), c.x, oT, oB, .034); }
        if (nO.y < -.4) { // Doors of the wheels, and of the engine's oil.
          vec2 q = abs(vec2(c.x - .02, side1 - .155)) - vec2(.36, .125); seam(length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .02, .0026); }
        { vec2 q = abs(vec2(c.x + 2.05, c.z - .17)) - vec2(.12, .075); seam(length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .015, .0020); }
      } else if (vKind == 1) {
        float s = abs(c.y); if (s < 2.) { float le = -2.615 - .4615 * s, te = -3.812 + .0908 * s; seam(c.x - mix(le, te, .12), .0015); rivets(c.x - mix(le, te, .14), s, oB, oT, .03); rivets(c.x - mix(le, te, .55), s, oB, oT, .03); rivets(s - .72, c.x, oT, oB, .03); if (s > .16 && s < 1.27) seam(c.x - mix(le, te, .6), .0070); }
      } else if (vKind == 2) {
        gCarbon = 1.; float s = abs(c.y), le = .692 - .13617 * s, te = -1.474 + .29043 * s, ch = le - te, t = (le - c.x) / ch;
        if (s > 1.0) { seam((t - .16) * ch, .0017); rivets((t - .172) * ch, s, oB, oT, .032); rivets((t - .42) * ch, s, oB, oT, .032); rivets((t - .74) * ch, s, oB, oT, .032);
          float rib = (fract((s - 1.30) / .61) - .5) * .61; if (s > 1.2 && t < .775) { rivets(rib, c.x, oT, oB, .032); if (abs(s - 2.825) < .4) seam(s - 2.825, .0016); } if (s < 1.46) seam((t - .785) * ch, .0030); else if (s < 3.7) seam((t - .785) * ch, .0070);
          if (nO.y < 0. && t < .6) { vec2 q = abs(vec2(c.x - .02, s - 1.62)) - vec2(.17, .12); seam(length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .03, .0022); } }
        // The sign: on top of the right wing and under the left one, so that it is never written backwards.
        if (nO.y * c.y > 0.) { vec2 d = vec2(c.x + .015, s - 1.95); float a = -.06; d = mat2(cos(a), sin(a), -sin(a), cos(a)) * d; sg = mark(d, 1.2); }
      } else if (vKind == 3) {
        dark = 1.; gCarbon = uMark.y; seam(c.z - 1.500, .0020); rivets(c.z - 1.488, c.x, oT, oB, .03); { float h = -3.242 - .155 * c.z; rivets(c.x - h - .06, c.z, oB, oT, .03); if (c.z > .424 && c.z < 1.49) seam(c.x - h, .0070); } sg = mark(vec2((c.x + 3.212) * sign(c.y), 1.010 - c.z), .915);
      } else dark = 1.;
      if (vKind == 0) gCarbon = dark * uMark.y * smoothstep(-1.0, -1.35, c.x);
      gPig = mix(uBase, uSecond, dark); if (vKind == 2) gPig = vec3(.0062, .0063, .0066);
      { float s = abs(c.y), le = .692 - .13617 * s; if (vKind == 2 && s > .7) gPig = mix(gPig, vec3(.034, .033, .032), smoothstep(.016, .006, le - c.x) * .8); } // Front edge: worn by the air, a little lighter.
      gPig = mix(gPig, sg.rgb, sg.a); gCarbon *= 1. - sg.a; gDark = 1. - smoothstep(.02, .09, dot(gPig, vec3(.3, .6, .1)));
      // Carbon: tows of 4 mm, over two and under two. From farther away the eye still finds the pattern as a soft change of light and dark.
      if (gCarbon > .01) { const float TOW = .0042, FAR = .0115; vec2 q = mat2(.7071, .7071, -.7071, .7071) * lq; vec3 t0 = oT; oT = normalize(t0 + oB); oB = normalize(oB - t0);
        vec2 g = q / TOW, w = fwidth(g), k0 = floor(g), f = fract(g); float px = max(w.x, w.y), near = (1. - smoothstep(.35, 1.2, px)) * gCarbon, k = mod(k0.x + k0.y, 4.), warp = k < 2. ? 1. : 0., across = warp > .5 ? f.x : f.y, run = warp > .5 ? (mod(k0.y + k0.x, 2.) + f.y) * .5 : (mod(k0.x + k0.y, 2.) + f.x) * .5;
        gWarp = mix(.5, warp, near); vec2 bow = vec2((across - .5) * .7, (run - .5) * .5); gBow = (warp > .5 ? bow : bow.yx) * near; gHair = mix(.85, .7 + .5 * pNoise(vec3(across * 9., run + k0.x * 3.1, k0.y * 1.7)), near); gPig = mix(gPig, vec3(.0060, .0061, .0064), gCarbon);
        { vec2 h = q / FAR, hw = fwidth(h), hk = floor(h), hf = fract(h); float hp = max(hw.x, hw.y), m = mod(hk.x + hk.y, 4.); gWide = (m < 2. ? 1. : -1.) * smoothstep(0., .22, .5 - abs((m < 2. ? hf.x : hf.y) - .5)) * (1. - near) * (1. - smoothstep(.45, 1.3, hp)) * gCarbon; } }
      diffuseColor.rgb = mix(gPig * (1. - gLine * .82), vec3(.0025), hole); gCarbon *= 1. - hole; gFlat = 1. - gCarbon; gMetal = 0.; gRough = mix(.55, .45, gCarbon); gCoat = (1. - gLine * .75) * (1. - hole * .96); gCoat *= 1. - .95 * smoothstep(-.62, -.86, normalize(vObjN).z); gCoatRough = .022; gF0 = mix(.058, .045, gCarbon);`,
    relief: 'normal = normalize(normal + vTurn * ((oT * gBow.x + oB * gBow.y) * .5 + gTilt));',
    // Lacquer dries with faint waves, and light skins between ribs are never quite even.
    coat: '{ clearcoatNormal = normalize(clearcoatNormal + vTurn * (oT * gBow.x + oB * gBow.y) * .03); float near = 1. - smoothstep(.0006, .002, gPx); if (near > .01) { vec3 q = vObj * 330.; clearcoatNormal = normalize(clearcoatNormal + vTurn * (vec3(pNoise(q), pNoise(q + 31.), pNoise(q + 67.)) - .5) * .0022 * near); } }',
    // Black stays black under a blue sky, as a camera set for the evening shows it.
    around: 'if (uMirror.x > .5) clearcoatRadiance = mix(clearcoatRadiance, dot(clearcoatRadiance, vec3(.3, .6, .1)) * vec3(1.06, 1., .93), mix(.35, .68, gDark)) * mix(.80, .72, gDark); { float l = max(dot(clearcoatRadiance, vec3(.3, .6, .1)), 1e-6), cap = gMean * mix(3.5, mix(.13, 1.5, smoothstep(.10, .62, saturate(dot(nonPerturbedNormal, geometryViewDir)))), gDark); clearcoatRadiance *= cap * (1. - exp(-l / cap)) / l; } // Black that is seen flat would be a mirror of the sky and lose itself before the sea.',
    last: /* glsl */ `
      { // Paint keeps its own hue: in a red evening yellow would turn orange, in blue shade green.
        float lum = max(dot(gPig, vec3(.3, .6, .1)), 1e-4), l1 = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(.3, .6, .1)) / lum, top = gMean * TOP1; l1 = top * (1. - exp(-l1 / top)); vec3 keep = diffuseColor.rgb * l1;
        // Yellow lives from its light. Its shade is lifted, as film for bright colours does it, and leans to amber: dark yellow is olive to the eye. Where it is bright the film would bleach it to lemon.
        if (gPig.r > gPig.b * 3. && gPig.g > gPig.r * .35) { float r1 = l1 / (gMean * 1.9), up1 = r1 < 1. ? pow(max(r1, 1e-3), .58) : r1; keep = diffuseColor.rgb * gMean * 1.9 * up1 * mix(vec3(1.12, .79, .10), vec3(1.09, .85, .12), smoothstep(.25, .9, up1)); }
        float k = gFlat * HOLD;
        reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, keep, k); reflectedLight.directDiffuse *= 1. - k; reflectedLight.indirectSpecular *= mix(1., .3, gFlat); reflectedLight.directSpecular *= mix(1., .25, gFlat); }
      { // Light that comes back from sea and land, so that a black belly keeps its shape.
        float below = saturate(.35 - inverseTransformDirection(normal, viewMatrix).y), face = .45 + .75 * pow(saturate(dot(normal, geometryViewDir)), 1.5); reflectedLight.indirectDiffuse += gDark * gMean * vec3(1.05, 1., .96) * (.0035 + .058 * below) * face * (1. + gWide * .28 + (gWarp - .5) * .5) * (1. - gLine * .8) * smoothstep(.05, .5, vShade) * (1. - hole); }
      if (gCarbon > .01) { vec3 T = normalize(vTurn * oT), B = normalize(vTurn * oB), H = normalize(sunTo + geometryViewDir); float th = dot(T, H) + gBow.y * .5, bh = dot(B, H) + gBow.x * .5, nl = max(dot(nonPerturbedNormal, sunTo), 0.);
        // Every tow shines like a brush, across its hairs and never along.
        float a = exp(-bh * bh / .03) * exp(-th * th / .3), b = exp(-th * th / .03) * exp(-bh * bh / .3); vec3 sp = min(sunIn * nl * mix(b, a, clamp(gWarp + gWide * .28, 0., 1.)) * .015 * gHair * smoothstep(.1, .5, vShade), vec3(gMean * 1.2)); float l = dot(radiance, vec3(.3, .6, .1)) / gMean;
        reflectedLight.directSpecular = mix(reflectedLight.directSpecular, sp, gCarbon); reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, grey(radiance) * mix(.008, .030, smoothstep(.6, 2.5, l)) * mix(.5, 1.5, gWarp) * (1. + gWide * .32) * gHair, gCarbon); }`.replace('TOP1', '2.3').replace('HOLD', '.92'),
    plain: 'diffuseColor.rgb = gPig * 1.1;',
  })
  m.dress = (o) => { u.uBase.value.copy(o.base); u.uSecond.value.copy(o.second); const dark = o.second.r * 0.3 + o.second.g * 0.6 + o.second.b * 0.1; if (dark < 0.012) u.uSecond.value.setRGB(0.0052, 0.0053, 0.0058); u.uMark.value.set(o.mark === false ? 0 : o.mark ? 2 : 1, dark < 0.012 ? 1 : 0); u.tMark.value = o.mark || null }
  m.userData.albedo = u.uBase.value; return m
}

// ---- Canopy, dish of the propeller, small parts -------------------------------

export const planeGlass = (j: PlaneRig) => {
  const m = build(new THREE.MeshStandardMaterial({ transparent: true, premultipliedAlpha: true, depthWrite: false }), j, { key: 'glass', see: true, head: '#define SEE_THROUGH', color: 'diffuseColor.rgb = vec3(0.); gRough = .012; gMetal = 0.; gF0 = .066;', plain: 'diffuseColor.rgb = vec3(.02, .023, .026);' }), own = m.onBeforeCompile
  m.onBeforeCompile = (s, r) => {
    own.call(m, s, r)
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', '{ float nv = saturate(dot(nonPerturbedNormal, geometryViewDir)), f = pow(1. - nv, 5.); gl_FragColor = vec4(totalSpecular + vec3(.0008, .0009, .0009) * irradiance, clamp(mix(.10, 1., f), 0., 1.)); }')
      .replace('#include <fog_fragment>', '#ifdef USE_FOG\n{ float f = rlFog(vRlRay); gl_FragColor.rgb = mix(gl_FragColor.rgb, rlHaze(normalize(vRlRay)) * gl_FragColor.a, f); }\n#endif').replace('#include <premultiplied_alpha_fragment>', '')
  }
  return m
}
/**
 * What a camera sees of four fast blades. While the shutter is open each blade sweeps over a part of the circle: a place on the
 * dish is dark for as long as a blade was before it. So the same few lines give blades with soft edges at idle and a veil with
 * four shadows at full speed, denser where the blades are wide. Each place shows the light of a blade that points there: one side
 * of the dish catches the sun. Seen at an angle, the twist makes one side denser than the other. The edge is soft: no ring.
 */
/** deep: only tells the lens how near the dark parts of the blades are, or their speed would be taken for that of the land behind them.
 * Where a blade was only for a part of the time, only a part of the dots says so: its soft edge stays soft. */
export const planeDisc = (j: PlaneRig, deep = false) => {
  const m = build(new THREE.MeshStandardMaterial({ transparent: true, premultipliedAlpha: true, depthWrite: deep, colorWrite: !deep, side: THREE.DoubleSide, forceSinglePass: true }), j, { key: deep ? 'disc-deep' : 'disc', see: true, uniforms: { uSmear: j.smear, uTip: { value: new THREE.Color(1, 0.62, 0.07) } }, head: '#define SEE_THROUGH\nuniform float uSmear; uniform vec3 uTip;\nfloat swept(float x, float w){ const float P = 1.5707963; float n = floor(x / P); return n * 2. * w + clamp(x - n * P - (P * .5 - w), 0., 2. * w); }', color: 'diffuseColor.rgb = vec3(.02); gRough = .6; gMetal = 0.;', plain: 'diffuseColor.rgb = vec3(.03);' }), own = m.onBeforeCompile
  m.onBeforeCompile = (s, r) => {
    own.call(m, s, r)
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
      { vec2 q = vObj.xy - vec2(0., .127826); float r = length(q), a = atan(q.x, q.y); vec2 ro = q / max(r, 1e-3), ta = vec2(ro.y, -ro.x);
        // The blade at this radius: half its width as an angle, its twist, its middle line. Measured on the shape in plane.bin.
        float arc = mix(.100, .146, smoothstep(.2, .48, r)) * mix(1., .72, smoothstep(.5, .97, r)) * sqrt(max(0., 1. - pow(max(r - .93, 0.) / .165, 2.))), tw = mix(.72, .24, smoothstep(.3, 1.02, r)), mid = -.275 - .10 * max(r - .45, 0.);
        vec3 eye = normalize(geometryViewDir * vTurn); float vz = abs(eye.z) < .06 ? (eye.z < 0. ? -.06 : .06) : eye.z, wide = clamp(abs(1. + tw * dot(eye.xy, ta) / vz), .12, 3.5) + .10, half1 = min(arc * wide * .5 / max(r, .12), .7), sm = max(uSmear, .02), x = a - mid - sm * .5 + .7853982 + 6.2831853;
        float seen1 = clamp((swept(x + sm * .5, half1) - swept(x - sm * .5, half1)) / sm, 0., 1.), end = smoothstep(1.096, 1.0, r) * smoothstep(.15, .21, r), al = clamp(seen1 * end, 0., .97) * uSpin * smoothstep(.015, .06, abs(eye.z)); if (al < ${deep ? 'mix(.40, .64, fract(sin(dot(gl_FragCoord.xy + mod(uSeaTime, 7.) * vec2(37., 17.), vec2(12.9898, 78.233))) * 43758.5453))' : '.002'}) discard;
        float cb = 1. / sqrt(1. + tw * tw); vec3 n1 = normalize(vTurn * vec3(ta * tw * cb, cb)); if (dot(n1, geometryViewDir) < 0.) n1 = -n1;
        vec3 h1 = normalize(sunTo + geometryViewDir); float nl = max(dot(n1, sunTo), 0.), nh = max(dot(n1, h1), 0.), k = nh * nh * (.0225 - 1.) + 1., shine = .0225 / (3.1416 * k * k) * nl * .012, gold = smoothstep(.945, 1.005, r), f = pow(1. - max(dot(n1, geometryViewDir), 0.), 5.);
        vec3 lit = irradiance / PI + sunIn * nl / PI, c = mix(vec3(.012, .0128, .0145), uTip * .62, gold) * lit + sunIn * shine * 1.8 + irradiance / PI * vec3(.92, .99, 1.08) * (.030 + .5 * f); gl_FragColor = vec4(c * al, al); }`)
      .replace('#include <fog_fragment>', '').replace('#include <premultiplied_alpha_fragment>', '')
  }
  return m
}

/** Name, colour, roughness, metal, bumps, grain (1/m). The order is that of KINDS in assets-source/plane/pack.ts. */
const KINDS: readonly (readonly [string, readonly [number, number, number], number, number, number, number])[] = [
  ['black', [0.0065, 0.0066, 0.007], 0.28, 0, 0.03, 700], ['dark', [0.021, 0.0212, 0.022], 0.7, 0, 0.12, 700], ['rubber', [0.0075, 0.0076, 0.008], 0.62, 0, 0.1, 900], ['seal', [0.004, 0.004, 0.0042], 0.75, 0, 0, 400], ['steel', [0.52, 0.51, 0.49], 0.24, 1, 0.03, 900], ['soot', [0.0035, 0.0034, 0.0033], 0.95, 0, 0, 400], ['pipe', [0.30, 0.27, 0.24], 0.36, 1, 0.16, 420],
  ['blade', [0.010, 0.0102, 0.011], 0.34, 0, 0.03, 700], ['grille', [0.05, 0.05, 0.052], 0.45, 1, 0, 400], ['leather', [0.028, 0.026, 0.025], 0.5, 0, 0.3, 650], ['suit', [0.026, 0.028, 0.033], 0.85, 0, 0.45, 420], ['glove', [0.055, 0.050, 0.044], 0.7, 0, 0.35, 700], ['strap', [0.075, 0.074, 0.070], 0.75, 0, 0.5, 520], ['helmet', [1, 0.62, 0.07], 0.12, 0, 0, 400], ['visor', [0.005, 0.005, 0.0055], 0.03, 0, 0, 400],
  ['hood', [0.0065, 0.0065, 0.007], 0.85, 0, 0.35, 900], ['panel', [0.028, 0.0285, 0.030], 0.5, 0, 0.12, 1100], ['dial', [0.004, 0.004, 0.0043], 0.10, 0, 0, 400], ['lampL', [0.55, 0.02, 0.012], 0.06, 0, 0, 400], ['lampR', [0.012, 0.42, 0.09], 0.06, 0, 0, 400], ['lampW', [0.7, 0.7, 0.68], 0.08, 0, 0, 400],
]
const K = (n: string) => KINDS.findIndex((k) => k[0] === n)
const day = { get value() { return 0.35 + 0.65 * evening.day }, set value(_: number) { /* belongs to the sky */ } }
export interface PlaneTrim extends THREE.MeshStandardMaterial { /** Colours of helmet and blade tips. */ accent(base: THREE.Color, second: THREE.Color): void }
export function planeTrim(j: PlaneRig): PlaneTrim {
  const a = KINDS.map((k) => new THREE.Vector4(...k[1], k[2])), b = KINDS.map((k) => new THREE.Vector3(k[3], k[4], k[5])), n = KINDS.length, two = { value: new THREE.Color() }
  const m = build(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }) as unknown as PlaneTrim, j, {
    key: 'trim', uniforms: { uKindA: { value: a }, uKindB: { value: b }, uDial: j.dials, uTwo: two, uDay: day }, head: `uniform vec4 uKindA[${n}], uDial[${PLANE_DIALS}]; uniform vec3 uKindB[${n}], uTwo; uniform float uDay;\nfloat hold = 0.;`,
    color: /* glsl */ `
      vec4 kA = uKindA[vKind]; vec3 kB = uKindB[vKind]; diffuseColor.rgb = kA.rgb; gRough = kA.a; gMetal = kB.x; vec3 c = own();
      if (vKind == ${K('pipe')}) { // Steel that was red many times: straw, bronze, violet, blue toward the engine, grey dust at the mouth.
        float h = clamp(vHeat + (pNoise(vObj * 60.) - .5) * .16, 0., 1.); vec3 t = mix(vec3(.10, .11, .17), vec3(.16, .085, .12), smoothstep(.05, .3, h)); t = mix(t, vec3(.30, .17, .075), smoothstep(.28, .5, h)); t = mix(t, vec3(.36, .29, .21), smoothstep(.5, .74, h)); t = mix(t, vec3(.10, .092, .085), smoothstep(.80, 1., h)); diffuseColor.rgb = mix(t, vec3(dot(t, vec3(.3, .6, .1))), .35) * .11; gMetal = .75; gRough = mix(.55, .75, smoothstep(.7, 1., h)); gGlow = vec3(1., .16, .02) * .02 * uHeat * uHeat * smoothstep(.75, .2, h) * uDay * .25; }
      if (vKind == ${K('soot')} && vHeat < .01) gGlow = vec3(0.);
      if (vKind == ${K('blade')}) { float r = length(vObj.xy - vec2(0., .127826)), w = gPx; diffuseColor.rgb = mix(diffuseColor.rgb, uKindA[${K('helmet')}].rgb, smoothstep(.985 - w, .985 + w, r)); hold = smoothstep(.98, .99, r); }
      if (vKind == ${K('helmet')}) { // Two dark stripes over the crown and a flash at each side.
        float w = gPx, s1 = abs(c.y) - .034, st = max(abs(s1) - .012, -(c.z - .80)), e = max(abs(c.z - .735 - .32 * (c.x + .60)) - .017 - .10 * (c.x + .60), c.x + .425); float d = min(st, e); diffuseColor.rgb = mix(diffuseColor.rgb, uTwo, smoothstep(w, -w, d)); hold = smoothstep(-w, w, d); gF0 = .05; }
      if (vKind == ${K('grille')}) { vec2 g = fract(vObj.xy / .011 + vec2(.5 * mod(floor(vObj.y / .011), 2.), 0.)) - .5; float w = gPx / .011; diffuseColor.rgb *= mix(smoothstep(.40 + w, .40 - w, length(g)) < .5 ? 1. : .05, .4, smoothstep(.4, 1., w)); }
      if (vKind == ${K('strap')}) { float w = smoothstep(.0015, .0005, gPx); diffuseColor.rgb *= 1. + .35 * w * (step(.5, fract((vObj.y + vObj.z * .3) / .0032)) - .5); }
      if (vKind == ${K('dial')}) for (int i = 0; i < ${PLANE_DIALS}; i++) { vec4 q = uDial[i]; vec2 d = vec2(q.x - vObj.x, vObj.y - q.y) / q.z; if (dot(d, d) > 1.1) continue; d.x = vObj.x < 9. ? -d.x : d.x; d.x = -d.x;
        float w = gPx / q.z, r = length(d), a = atan(d.x, d.y), u1 = a / 5.0 + .5, big = abs(fract(u1 * 8.) - .5) , fine = abs(fract(u1 * 40.) - .5), on = step(abs(a), 2.52);
        float ink = on * (smoothstep(.62 - w, .62 + w, r) * smoothstep(.92 + w, .92 - w, r) * smoothstep(.455 - w, .455 + w, big) + .7 * smoothstep(.76 - w, .76 + w, r) * smoothstep(.92 + w, .92 - w, r) * smoothstep(.40 - w * 4., .40 + w * 4., fine)); vec3 k = vec3(.62) * ink; if (on > .5 && u1 > .82) k = mix(k, vec3(.55, .02, .01), smoothstep(.93 - w, .93 + w, r) * smoothstep(.99 + w, .99 - w, r));
        float n0 = (q.w - .5) * 5., al = d.x * sin(n0) + d.y * cos(n0), ac = abs(d.x * cos(n0) - d.y * sin(n0)); k = mix(k, uKindA[${K('helmet')}].rgb * .9, smoothstep(.035 + w, .035 - w, ac + al * .02) * step(-.16, al) * step(al, .80)); k = mix(k, vec3(.02), smoothstep(.10 + w, .10 - w, r)); diffuseColor.rgb += k; gGlow = k * .012 * uDay; }
      if (vKind >= ${K('lampL')}) { float into = saturate(dot(normalize(vNormal), normalize(vViewPosition))); gGlow = (vKind == ${K('lampL')} ? vec3(1., .035, .015) : vKind == ${K('lampR')} ? vec3(.02, 1., .16) : vec3(1., .96, .88) * (.10 + 6. * uLamps.y)) * 2.2 * uLamps.x * uDay * mix(.35, 1., into * into); if (c.x < -3. ) gGlow = vec3(1., .95, .85) * 1.5 * uDay; if (abs(c.y) < 1. && c.x > -3.) gGlow = vec3(0.); }`,
    relief: 'normal = normalize(normal + vTurn * gTilt); if (kB.y > 0.) { float near = 1. - smoothstep(.2, .7, gPx * kB.z); if (near > 0.) { vec3 q = vObj * kB.z; normal = normalize(normal + vTurn * (vec3(pNoise(q), pNoise(q + 31.), pNoise(q + 67.)) - .5) * kB.y * near); } if (vKind == KSUIT) { vec3 q = vObj * vec3(24., 34., 24.); float n2 = 1. - smoothstep(.004, .02, gPx); normal = normalize(normal + vTurn * (vec3(pNoise(q), pNoise(q + 31.), pNoise(q + 67.)) - .5) * .55 * n2); } }'.replace('KSUIT', String(K('suit'))),
    last: `if (vKind == ${K('rubber')} || (vKind >= ${K('suit')} && vKind <= ${K('strap')}) || vKind == ${K('hood')} || vKind == ${K('seal')} || vKind == ${K('dark')}) { reflectedLight.indirectSpecular *= .35; reflectedLight.directSpecular *= .3; }
      if (hold > 0.) { vec3 pg = diffuseColor.rgb; float lum = max(dot(pg, vec3(.3, .6, .1)), 1e-4), l1 = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(.3, .6, .1)) / lum, top = gMean * 2.3; l1 = top * (1. - exp(-l1 / top)); reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, pg * l1, .92 * hold); reflectedLight.directDiffuse *= 1. - .92 * hold; }`, plain: 'diffuseColor.rgb = kA.rgb;',
  })
  m.accent = (base, second) => { const h = a[K('helmet')]!; h.set(base.r, base.g, base.b, h.w); two.value.copy(second) }; return m
}
export interface PlaneSkins extends Record<string, THREE.Material> { paint: PlaneCoat; trim: PlaneTrim }
/** One material for each draw call, by the names in plane.bin. */
export const planeSkins = (j: PlaneRig): PlaneSkins => ({ paint: planePaint(j), trim: planeTrim(j), glass: planeGlass(j), disc: planeDisc(j) })
