import * as THREE from 'three'
import { hint } from '../../engine/plain'
import { evening } from '../sky'
import { SHARP_FRAG, sharpUniforms } from './bikelens'
import { MIRROR_READ, mirrorUniforms } from './mirror'

// Skins of the race bike: lacquer and carbon in one material, one for everything else that can be touched,
// the screen, and the veil of fast spokes. Ordinary materials of three.js with parts of their shader swapped,
// like those of the cars in paint.ts and of the plane in planepaint.ts. No pictures: sign, carbon, holes of the
// discs, wear of the tyres and the numbers on the dash are shapes in the shader, sharp from any distance.
// Lengths are metres, axes those of the bike: x left, y up, z forward.

/** Joints: frame, steering, fork, front wheel, swinging arm, rear wheel, clutch, brake, throttle, gear lever, brake pedal, front sprocket. Number 12 is the chain, which has a path instead. */
export const BIKE_JOINTS = 12
/** What moves and changes on one bike, shared by all its materials. */
export interface BikeRig {
  joints: { value: THREE.Matrix4[] }
  /** Chain: middles of both sprockets (z, y of the front one, z, y of the rear one). */ path: { value: THREE.Vector4 }
  /** Radii of both sprockets, how far the chain has run in links, number of links. */ run: { value: THREE.Vector4 }
  /** How much the spokes have become a veil, front and rear, and the links of the chain. */ blur: { value: THREE.Vector3 }
  /** Discs, front and rear: 0 cold, 1 glowing; exhaust. */ heat: { value: THREE.Vector3 }
  /** Head lamps, brake light. */ lamps: { value: THREE.Vector2 }
  /** Dash: km/h, share of the red line, gear, on. */ dash: { value: THREE.Vector4 }; dashAt: { value: THREE.Vector3 }; dashUp: { value: THREE.Vector3 }
}
export const bikeRig = (): BikeRig => ({ joints: { value: Array.from({ length: BIKE_JOINTS }, () => new THREE.Matrix4()) }, path: { value: new THREE.Vector4() }, run: { value: new THREE.Vector4(0.06, 0.11, 0, 112) }, blur: { value: new THREE.Vector3() }, heat: { value: new THREE.Vector3() }, lamps: { value: new THREE.Vector2(1, 0) }, dash: { value: new THREE.Vector4(0, 0, 1, 1) }, dashAt: { value: new THREE.Vector3() }, dashUp: { value: new THREE.Vector3(0, 1, 0) } })

/** Name, colour, roughness, metal, bumps, grain (1/m). The order is that of KINDS in assets-source/bike/pack.ts. */
const KINDS: readonly (readonly [string, readonly [number, number, number], number, number, number, number])[] = [
  ['gloss', [0.0050, 0.0051, 0.0054], 0.16, 0, 0.012, 500], ['shell', [0.0125, 0.0123, 0.0122], 0.62, 0, 0.16, 900], ['black', [0.0105, 0.0104, 0.0104], 0.34, 0, 0.05, 1100], ['dark', [0.0175, 0.0171, 0.0169], 0.42, 0, 0.08, 1100], ['satin', [0.0145, 0.0142, 0.0140], 0.38, 0, 0.12, 1300], ['edge', [0.006, 0.0062, 0.0066], 0.2, 0, 0, 400], ['hole', [0.0015, 0.0015, 0.0015], 0.9, 0, 0, 400],
  ['rubber', [0.0085, 0.0086, 0.0088], 0.66, 0, 0.12, 900], ['tyre', [0.0240, 0.0236, 0.0230], 0.74, 0, 0.16, 1000], ['foam', [0.0100, 0.0101, 0.0106], 0.88, 0, 0.42, 620], ['pad', [0.0068, 0.0068, 0.007], 0.74, 0, 0.1, 900], ['grip', [0.0078, 0.0078, 0.008], 0.7, 0, 0.08, 1000], ['hose', [0.0072, 0.0073, 0.0076], 0.45, 0, 0.05, 700],
  ['bolt', [0.44, 0.435, 0.42], 0.3, 1, 0.04, 1600], ['steel', [0.47, 0.465, 0.45], 0.27, 1, 0.05, 1200], ['alu', [0.43, 0.432, 0.436], 0.34, 1, 0.10, 1300], ['frame', [0.56, 0.558, 0.550], 0.34, 1, 0.05, 1500], ['gun', [0.170, 0.161, 0.151], 0.36, 1, 0.15, 1900], ['lid', [0.128, 0.121, 0.114], 0.42, 1, 0.18, 2100], ['cast', [0.0300, 0.0298, 0.0298], 0.52, 0, 0.30, 750],
  ['gold', [0.96, 0.60, 0.175], 0.19, 1, 0.02, 1400], ['goldtin', [0.94, 0.70, 0.34], 0.12, 1, 0.012, 1400], ['rim', [0.0068, 0.0069, 0.0073], 0.4, 0, 0.04, 1200], ['spoke', [0.0068, 0.0069, 0.0073], 0.42, 0, 0.04, 1200], ['disc', [0.36, 0.35, 0.335], 0.3, 1, 0, 1000], ['caliper', [0.36, 0.352, 0.34], 0.36, 1, 0.14, 1100],
  ['sprocket', [0.27, 0.268, 0.26], 0.34, 1, 0.08, 1200], ['chain', [0.80, 0.60, 0.31], 0.27, 1, 0.05, 1200], ['chainroll', [0.12, 0.105, 0.09], 0.40, 1, 0, 800], ['grille', [0.040, 0.040, 0.042], 0.5, 0.6, 0, 400], ['pipe', [0.30, 0.27, 0.24], 0.36, 1, 0.12, 500], ['ti', [0.36, 0.335, 0.30], 0.33, 1, 0.07, 1000], ['soot', [0.0035, 0.0034, 0.0033], 0.95, 0, 0, 400],
  ['red', [0.42, 0.012, 0.008], 0.35, 0, 0, 400], ['amber', [0.36, 0.13, 0.022], 0.14, 0, 0, 400], ['dash', [0.002, 0.0021, 0.0024], 0.10, 0, 0, 400], ['led', [0.75, 0.75, 0.74], 0.15, 0, 0, 400], ['brakelamp', [0.16, 0.004, 0.003], 0.1, 0, 0, 400], ['rimlight', [0.055, 0.060, 0.062], 0.10, 0, 0, 400],
]
const K = (n: string) => { const i = KINDS.findIndex((k) => k[0] === n); if (i < 0) throw new Error(n); return i }

const VERT_PARS = /* glsl */ `
#include <common>
attribute vec4 aRig; uniform mat4 uJoint[${BIKE_JOINTS}]; uniform vec4 uPath, uRun; uniform vec3 uBlur;
varying vec3 vObj, vObjN; varying float vShade, vHeat, vFade; flat varying mat3 vTurn; flat varying int vKind;
/** A place on the way of the chain, s metres from the upper end of the straight run at the engine: z and y. Upper run, rear sprocket, lower run, front sprocket. */
vec2 chainAt(float s){
  vec2 F = uPath.xy, R = uPath.zw, e = R - F; float D = length(e), rf = uRun.x, rr = uRun.y; e /= D; vec2 up = vec2(e.y, -e.x); if (up.y < 0.) up = -up;
  float c = (rr - rf) / D, h = sqrt(1. - c * c), T = D * h, a = acos(-c); vec2 n1 = up * h - e * c, n2 = -up * h - e * c, t1 = e * h + up * c, t2 = -e * h + up * c;
  if (s < T) return F + n1 * rf + t1 * s; s -= T; float B = 2. * a * rr;
  if (s < B) { float q = a - s / rr; return R + (e * cos(q) + up * sin(q)) * rr; } s -= B;
  if (s < T) return R + n2 * rr + t2 * s - vec2(0., .007 * sin(3.14159 * s / T)); s -= T;
  float q = a + s / rf; return F + (e * cos(q) - up * sin(q)) * rf; }
float chainLong(){ float D = distance(uPath.xy, uPath.zw), c = (uRun.y - uRun.x) / D, a = acos(-c); return 2. * D * sqrt(1. - c * c) + 2. * a * uRun.y + (6.2831853 - 2. * a) * uRun.x; }`
const VERT_NORMAL = /* glsl */ `
#include <beginnormal_vertex>
int j2 = int(floor(aRig.x / 16.) + .01), j1 = int(aRig.x - float(j2) * 16. + .01); mat4 J;
if (j1 == 12) { float long1 = chainLong(), p1 = long1 / uRun.w, s = mod(aRig.z + uRun.z, uRun.w); vec2 a = chainAt(s * p1), b = chainAt(mod(s + 1., uRun.w) * p1), d = b - a; float l = length(d); d /= l; vec2 o = vec2(-d.y, d.x); // o: away from the way, outside
  { vec2 mid = (uPath.xy + uPath.zw) * .5, side1 = a - mid; if (dot(o, side1) < 0.) o = -o; }
  J = mat4(vec4(-1., 0., 0., 0.), vec4(0., o.y, o.x, 0.), vec4(0., d.y, d.x, 0.) * (l / .0159), vec4(CHAIN_X, a.y, a.x, 1.)); objectNormal = normalize(vec3(-normal.x, 0., 0.) + vec3(0., o.y, o.x) * normal.y + vec3(0., d.y, d.x) * normal.z); vTurn = normalMatrix; }
else { J = uJoint[j1]; if (j2 != j1) J = J * (1. - aRig.z / 255.) + uJoint[j2] * (aRig.z / 255.); objectNormal = mat3(J) * normal; vTurn = normalMatrix * mat3(J); }`
const VERT_MAIN = /* glsl */ `
#include <begin_vertex>
vObj = position; vObjN = normal; vKind = int(aRig.y + .5); vHeat = aRig.z / 255.; vShade = aRig.w / 255.; transformed = (J * vec4(position, 1.)).xyz;
vFade = 1.; if (vKind == ${K('spoke')} && (j1 == 3 || j1 == 5)) vFade = 1. - smoothstep(.55, .75, j1 == 3 ? uBlur.x : uBlur.y);
#ifdef VEIL
vFade = smoothstep(.0, .62, j1 == 3 ? uBlur.x : uBlur.y);
#endif
if (vFade < .01) transformed = J[3].xyz;`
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
uniform vec3 uBlur, uHeat; uniform vec2 uLamps;
float gRough = .5, gMetal = 0., gCoat = 0., gCoatRough = .03, gF0 = .04, gMean = 1., gPx = 0., gFlat = 0.; vec3 gGlow = vec3(0.), gTilt = vec3(0.), gPig = vec3(0.);
vec3 grey(vec3 c){ float l = dot(c, vec3(.3, .6, .1)); return mix(c, l * vec3(1.05, 1., .94), clamp((c.b - l) / max(l, 1e-5) * 6., 0., 1.)); }
/** The plane a pattern lies on: from above, from the side or from the front. */
void lie(out vec2 q, out vec3 T, out vec3 B){ vec3 a = abs(vObjN); T = vec3(0., 0., 1.); if (a.y > a.x * 1.1 && a.y > a.z) { q = vObj.zx; B = vec3(1., 0., 0.); } else if (a.z > a.x * 1.3) { q = vObj.xy; T = vec3(1., 0., 0.); B = vec3(0., 1., 0.); } else { q = vObj.zy; B = vec3(0., 1., 0.); } }
vec3 mirrorLook(vec3 p, vec3 r, float rough);`

/** Light from around, from the live cube. */
const AROUND = /* glsl */ `
#if defined( RE_IndirectDiffuse ) && defined( RE_IndirectSpecular )
{
  vec3 wP = ((vec4(geometryPosition, 1.) - viewMatrix[3]) * viewMatrix).xyz, wV = transformDirectionByInverseViewMatrix(geometryViewDir, viewMatrix), wN = normalize(transformDirectionByInverseViewMatrix(geometryNormal, viewMatrix));
  float open = clamp(vShade, 0., 1.), nv = saturate(dot(nonPerturbedNormal, geometryViewDir)), soft = mix(.1, 1., open), sharp = mix(.05, 1., smoothstep(.0, .6, open + nv * .1));
  if (uMirror.x > .5) {
    gMean = max(dot(mirrorAround(vec3(0., 1., 0.)), vec3(.3, .6, .1)), 1e-5);
    irradiance = (mirrorAround(wN) + gMean * mix(.34, .62 * smoothstep(-1.05, -.35, wN.y), smoothstep(.10, .03, dot(diffuseColor.rgb, vec3(.3, .6, .1)))) * vec3(1.05, 1., .93) * saturate(.42 - wN.y)) * PI * mix(open, sqrt(open), .5); // a sunlit road throws light up at the dark side
    radiance = mirrorLook(wP, reflect(-wV, wN), material.roughness) * mix(sharp, soft, saturate(material.roughness * 2.));
    #ifdef USE_CLEARCOAT
    clearcoatRadiance = mirrorLook(wP, reflect(-wV, normalize(transformDirectionByInverseViewMatrix(geometryClearcoatNormal, viewMatrix))), gCoatRough) * sharp;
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
{ float curl = length(fwidth(nonPerturbedNormal)), calm = 1. / (1. + curl * curl * 14.), leak = smoothstep(.04, .3, vShade); reflectedLight.directDiffuse *= leak; reflectedLight.directSpecular *= calm * leak; reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(gMean * mix(2., 40., calm)));
#ifdef USE_CLEARCOAT
clearcoatSpecularDirect = min(clearcoatSpecularDirect * mix(.3, 1., calm) * leak, vec3(gMean * mix(5., 160., calm)));
#endif
}`

type Shader = { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }
interface Parts { key: string; uniforms?: Record<string, THREE.IUniform>; head?: string; /** Sets diffuseColor.rgb, gRough, gMetal, gCoat, gF0, gGlow, gTilt. */ color: string; /** Changes `normal`. */ relief?: string; /** Changes `irradiance` and `radiance`, the light from around under the lacquer. */ around?: string; coat?: string; last?: string; plain?: string; /** Can be seen through: no holes for fading. */ see?: boolean; /** The veil of the spokes. */ veil?: boolean }
function build<M extends THREE.MeshStandardMaterial>(m: M, j: BikeRig, chainX: number, p: Parts): M {
  m.onBeforeCompile = (s: Shader) => {
    Object.assign(s.uniforms, mirrorUniforms, { uJoint: j.joints, uPath: j.path, uRun: j.run, uBlur: j.blur, uHeat: j.heat, uLamps: j.lamps }, p.uniforms)
    s.vertexShader = (p.veil ? '#define VEIL\n' : '') + s.vertexShader.replace('#include <common>', VERT_PARS).replace('#include <beginnormal_vertex>', VERT_NORMAL.replace('CHAIN_X', chainX.toFixed(5))).replace('#include <begin_vertex>', VERT_MAIN)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `${FRAG_PARS.replace('vec3 mirrorLook(vec3 p, vec3 r, float rough);', MIRROR_READ)}\n${p.head ?? ''}`)
      .replace('#include <color_fragment>', `if (${p.see ? 'false && ' : ''}vFade < .999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) > vFade) discard;\ngPx = max(length(dFdx(vObj)), length(dFdy(vObj)));\n${p.color}\n${hint(p.plain ?? '')}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gMetal;')
      .replace('#include <normal_fragment_maps>', p.relief ?? 'normal = normalize(normal + vTurn * gTilt);').replace('#include <clearcoat_normal_fragment_maps>', `#ifdef USE_CLEARCOAT\nclearcoatNormal = normalize(clearcoatNormal + vTurn * gTilt);\n${p.coat ?? ''}\n#endif`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gGlow;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat = clamp(gCoat, 0., 1.); material.clearcoatF0 = vec3(gF0); material.clearcoatF90 = 1.; material.clearcoatRoughness = clamp(gCoatRough + geometryRoughness, .03, 1.);\n#else\nif (gMetal < .5) material.specularColor = mix(vec3(gF0), diffuseColor.rgb, gMetal);\n#endif')
      .replace('#include <lights_fragment_begin>', `vec3 sunIn = vec3(0.), sunTo = vec3(0., 1., 0.);\n${THREE.ShaderChunk.lights_fragment_begin.replace('rlSun = reflectedLight', 'sunIn = directLight.color; sunTo = directLight.direction; rlSun = reflectedLight')}`)
      .replace('#include <lights_fragment_maps>', AROUND + '\n' + (p.around ?? '')).replace('#include <aomap_fragment>', THIN + (p.last ?? ''))
      // Alpha tells the lens how much is direct light. A bike brings its own darkness; the lens would lay a trembling one over it.
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n#ifdef OPAQUE\ngl_FragColor.a = 1.;\n#endif')
  }
  m.customProgramCacheKey = () => `race-bike-${p.key}`
  return m
}

// ---- Lacquer and carbon ------------------------------------------------------

export interface BikeCoat extends THREE.MeshPhysicalMaterial { /** base: nose, tank, tail. second: sides and undertray. mark: null for the sign of Ploot, a texture for the badge of a coin, false for none. */ dress(o: { base: THREE.Color; second: THREE.Color; mark: THREE.Texture | null | false }): void }
/** Middle of the sign on the side of the fairing: along, height; metres for its 64 parts. */
const SIGN = { z: 0.300, y: 0.530, size: 0.222 }
const JOB = /* glsl */ `
uniform vec3 uBase, uSecond; uniform vec2 uMark; uniform sampler2D tMark;
float gCarbon = 0.;
/** The P with the two eyes, drawn from its own numbers (refs/ploot-mark.svg): sharp from any distance. rgb pigment, a cover. */
vec4 sign1(vec2 q, float px){
  float w = max(px, .02) * .75, body = min(length(q - vec2(34., 27.)) - 23., length(vec2(q.x - 18., q.y - clamp(q.y, 27., 54.))) - 7.); vec4 c = vec4(vec3(.0055, .0045, .0035), smoothstep(1.2 + w, 1.2 - w, body)); if (c.a <= 0.) return c;
  c.rgb = mix(c.rgb, vec3(1., .500, .004), smoothstep(w, -w, body));
  for (int i = 0; i < 2; i++) { vec2 e = q - vec2(31. + 16. * float(i), 25.5), k = e / vec2(7., 8.4); float d = (length(k) - 1.) * 7.5; c.rgb = mix(c.rgb, vec3(.86), smoothstep(w, -w, d)); c.rgb = mix(c.rgb, vec3(.0273209, .0159963, .0), smoothstep(w, -w, length(e - vec2(2.4, .6)) - 4.5)); }
  return c;
}
/** Sign or badge. d: metres from its middle to the right and down, s: metres for 64 parts. */
vec4 mark(vec2 d, float s){
  if (uMark.x < .5 || max(abs(d.x), abs(d.y)) > s * .62) return vec4(0.);
  if (uMark.x < 1.5) { vec4 c = sign1(d / s * 64. + vec2(34., 32.5), gPx / s * 64.); return c; }
  float r = length(d) / (s * .42), w = gPx / (s * .42); return vec4(texture2D(tMark, vec2(d.x, -d.y) / (s * .84) + .5).rgb, smoothstep(1. + w, 1. - w, r));
}
`
/** One material for all lacquer. Kinds: 0 base, 1 second, 2 second with the sign, 3 carbon. */
export function bikePaint(j: BikeRig, chainX: number): BikeCoat {
  const u = { uBase: { value: new THREE.Color() }, uSecond: { value: new THREE.Color() }, uMark: { value: new THREE.Vector2(1, 0) }, tMark: { value: null as THREE.Texture | null } }
  const m = build(new THREE.MeshPhysicalMaterial({ clearcoat: 1 }) as unknown as BikeCoat, j, chainX, {
    key: 'paint', uniforms: u, head: JOB + '\nfloat gWarp = .5, gHair = 1., gMatt = 0.; vec3 oT, oB; vec2 gBow = vec2(0.);',
    color: /* glsl */ `
      vec3 nO = normalize(vObjN); vec2 lq; lie(lq, oT, oB); oT = normalize(oT - nO * dot(oT, nO)); oB = normalize(oB - nO * dot(oB, nO)); vec4 sg = vec4(0.);
      // The sign reads from left to right on both sides: to the right is backwards on the left flank and forwards on the right one.
      if (vKind == 2) sg = mark(vec2((${SIGN.z.toFixed(3)} - vObj.z) * sign(vObj.x), ${SIGN.y.toFixed(3)} - vObj.y), ${SIGN.size.toFixed(3)});
      if (vKind == 3) gCarbon = 1.;
      gPig = vKind == 0 ? uBase : uSecond; gPig = mix(gPig, sg.rgb, sg.a);
      // Carbon: tows of two millimetres, over two and under two.
      if (gCarbon > .01) { const float TOW = .0038; vec2 q = mat2(.9848, .1736, -.1736, .9848) * lq; vec3 t0 = oT; oT = normalize(t0 * .9848 + oB * .1736); oB = normalize(oB * .9848 - t0 * .1736); // tows lie nearly along the bike, so the weave climbs as a slanted line
        vec2 g = q / TOW, w = fwidth(g), k0 = floor(g), f = fract(g); float px = max(w.x, w.y), near = 1. - smoothstep(.45, 1.35, px), k = mod(k0.x + k0.y, 4.), warp = k < 2. ? 1. : 0., across = warp > .5 ? f.x : f.y, run = warp > .5 ? (mod(k0.y + k0.x, 2.) + f.y) * .5 : (mod(k0.x + k0.y, 2.) + f.x) * .5;
        gWarp = mix(.5, warp, near); vec2 bow = vec2((across - .5) * .42, (run - .5) * .34); gBow = (warp > .5 ? bow : bow.yx) * near; gHair = mix(.85, .75 + .4 * pNoise(vec3(across * 7., run + k0.x * 3.1, k0.y * 1.7)), near); gPig = vec3(.0235, .0225, .0215) * mix(1., .66 + .68 * warp, near); }
      diffuseColor.rgb = gPig; gFlat = 1. - gCarbon; gMetal = 0.; gRough = mix(.55, .45, gCarbon); // The sides are matt black: one wide, soft light on them, and dust in the grain.
      gMatt = (1. - gCarbon) * (1. - smoothstep(.05, .10, dot(uSecond, vec3(.3, .6, .1)))) * step(.5, float(vKind)); if (gMatt > .01) gPig *= mix(1., .90 + .20 * pNoise(vObj * 7.), gMatt * (1. - sg.a)); diffuseColor.rgb = gPig; gCoat = 1.; gCoatRough = mix(mix(.022, .06, gCarbon), .40, gMatt); gF0 = mix(mix(.058, .046, gCarbon), .044, gMatt);`,
    relief: 'normal = normalize(normal + vTurn * ((oT * gBow.x + oB * gBow.y) * .5 + gTilt));',
    // Lacquer dries with faint waves.
    coat: '{ clearcoatNormal = normalize(clearcoatNormal + vTurn * (oT * gBow.x + oB * gBow.y) * .02); float near = 1. - smoothstep(.0005, .0016, gPx); if (near > .01) { vec3 q = vObj * 420.; clearcoatNormal = normalize(clearcoatNormal + vTurn * (vec3(pNoise(q), pNoise(q + 31.), pNoise(q + 67.)) - .5) * .0020 * near); } }',
    // Black stays black under a blue sky, as a camera set for the evening shows it.
    around: 'if (uMirror.x > .5 && dot(gPig, vec3(1.)) < .1) { float up = transformDirectionByInverseViewMatrix(geometryNormal, viewMatrix).y; clearcoatRadiance += gMean * .15 * saturate(vShade) * vec3(1.05, 1., .93) * saturate(.75 - up) * smoothstep(-.95, -.3, up); } if (uMirror.x > .5) clearcoatRadiance = mix(clearcoatRadiance, dot(clearcoatRadiance, vec3(.3, .6, .1)) * vec3(1.06, 1., .93), dot(gPig, vec3(1.)) < .1 ? .78 : .3) * (dot(gPig, vec3(1.)) < .1 ? mix(.95, 1., gMatt) : 1.); { float gold = smoothstep(.3, .7, gPig.r) * smoothstep(.2, .05, gPig.b); float lr = dot(clearcoatRadiance, vec3(.3, .6, .1)) / gMean; clearcoatRadiance *= mix(vec3(1.), mix(vec3(1.05, .86, .42), vec3(1.02, .98, .9), smoothstep(1.2, 4., lr)), gold); }',
    last: /* glsl */ `
      { // Paint keeps its own hue: in a red evening yellow would turn orange, in blue shade green.
        float lum = max(dot(gPig, vec3(.3, .6, .1)), 1e-4), l1 = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(.3, .6, .1)) / lum, top = gMean * 1.6; l1 = top * (1. - exp(-l1 / top)); vec3 keep = diffuseColor.rgb * l1; if (gPig.r > gPig.b * 3. && gPig.g > gPig.r * .35) keep *= mix(vec3(1.), vec3(1.10, .86, .4), smoothstep(1.1, .30, l1 / gMean)) * mix(vec3(1.), vec3(1.05, .93, .6), smoothstep(.9, 1.5, l1 / gMean)); // and a film turns bright yellow to lemon // dark yellow is olive to the eye, amber is not
        float k = gFlat * .92;
        reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, keep, k); reflectedLight.directDiffuse *= 1. - k; reflectedLight.indirectSpecular *= mix(1., .3, gFlat); reflectedLight.directSpecular *= mix(1., .25, gFlat); }
      if (gCarbon > .01) { vec3 T = normalize(vTurn * oT), B = normalize(vTurn * oB), H = normalize(sunTo + geometryViewDir); float th = dot(T, H) + gBow.y * .5, bh = dot(B, H) + gBow.x * .5, nl = max(dot(nonPerturbedNormal, sunTo), 0.);
        // Every tow shines like a brush, across its hairs and never along. Away from the light the weave is not seen.
        float a = exp(-bh * bh / .03) * exp(-th * th / .3), b = exp(-th * th / .03) * exp(-bh * bh / .3); vec3 sp = min(sunIn * nl * mix(b, a, gWarp) * .034 * gHair * smoothstep(.1, .5, vShade), vec3(gMean * 1.6)); float l = dot(radiance, vec3(.3, .6, .1)) / gMean, hot = smoothstep(.7, 2.4, l);
        reflectedLight.directSpecular = mix(reflectedLight.directSpecular, sp, gCarbon); reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, grey(radiance) * mix(.030, .075, hot) * mix(1., mix(.45, 1.55, gWarp) * gHair, mix(.25, 1., hot)), gCarbon); }`,
    plain: 'diffuseColor.rgb = gPig * 1.1;',
  })
  m.dress = (o) => { u.uBase.value.copy(o.base); u.uSecond.value.copy(o.second); const dark = o.second.r * 0.3 + o.second.g * 0.6 + o.second.b * 0.1; if (dark < 0.012) u.uSecond.value.setRGB(0.0118, 0.0114, 0.0110); warmYellow(u.uBase.value); u.uMark.value.set(o.mark === false ? 0 : o.mark ? 2 : 1, 0); u.tMark.value = o.mark || null }
  m.userData.albedo = u.uBase.value; return m
}

// ---- Screen, veil of the spokes -------------------------------------------------

const thin = (m: THREE.MeshStandardMaterial, code: string) => {
  const own = m.onBeforeCompile
  m.onBeforeCompile = (s, r) => {
    own.call(m, s, r)
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', code).replace('#include <fog_fragment>', '#ifdef USE_FOG\n{ float f = rlFog(vRlRay); gl_FragColor.rgb = mix(gl_FragColor.rgb, rlHaze(normalize(vRlRay)) * gl_FragColor.a, f); }\n#endif').replace('#include <premultiplied_alpha_fragment>', '')
  }
  return m
}
/** Clear plastic, lightly smoked, seen from both sides. */
export const bikeGlass = (j: BikeRig, chainX: number) => thin(build(new THREE.MeshStandardMaterial({ transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }), j, chainX, { key: 'glass', see: true, head: '#define SEE_THROUGH', color: 'diffuseColor.rgb = vec3(0.); gRough = .014; gMetal = 0.; gF0 = .05;', plain: 'diffuseColor.rgb = vec3(.02, .023, .026);' }),
  '{ float nv = saturate(dot(nonPerturbedNormal, geometryViewDir)), f = pow(1. - nv, 5.); gl_FragColor = vec4(totalSpecular * mix(.8, 1., f) + vec3(.0042, .0044, .0045) * irradiance, clamp(mix(.30, 1., f), 0., 1.)); }')
/** While the shutter is open every spoke sweeps over a part of the circle: a dark, thin veil, denser toward the hub. */
export const bikeSmear = (j: BikeRig, chainX: number) => thin(build(new THREE.MeshStandardMaterial({ transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }), j, chainX, { key: 'smear', see: true, veil: true, head: '#define SEE_THROUGH', color: 'diffuseColor.rgb = vec3(.012); gRough = .5; gMetal = 0.;', plain: 'diffuseColor.rgb = vec3(.02);' }),
  '{ vec2 q = vObj.zy - (vObj.z > 0. ? vec2(.72, .30) : vec2(-.72, .33)); float r = length(q), wide = mix(.030, .021, smoothstep(.06, .12, r)) + .016 * smoothstep(.15, .19, r), al = clamp(7. * wide / (6.2832 * max(r, .03)), 0., .95) * vFade; gl_FragColor = vec4((irradiance / PI * .014 + sunIn * .0022) * al, al); }')

// ---- Everything else ------------------------------------------------------------

/** Yellow as it looks in lacquer and leather: the film of the lens washes the hue of a screen out, so the pigment is deeper than the number. Other colours stay as they are. */
export function warmYellow(c: THREE.Color) { if (c.r > c.b * 4 && c.g > c.r * 0.45 && c.g < c.r * 0.8) { c.g *= 0.78; c.b = Math.min(c.b, 0.004) } return c }
const day = { get value() { return 0.35 + 0.65 * evening.day }, set value(_: number) { /* belongs to the sky */ } }
export function bikeTrim(j: BikeRig, chainX: number): THREE.MeshStandardMaterial {
  const a = KINDS.map((k) => new THREE.Vector4(...k[1], k[2])), b = KINDS.map((k) => new THREE.Vector3(k[3], k[4], k[5])), n = KINDS.length
  return build(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }), j, chainX, {
    key: 'trim', uniforms: { uKindA: { value: a }, uKindB: { value: b }, uDay: day, uDash: j.dash, uDashAt: j.dashAt, uDashUp: j.dashUp }, head: /* glsl */ `uniform vec4 uKindA[${n}], uDash; uniform vec3 uKindB[${n}], uDashAt, uDashUp; uniform float uDay; float gRing = 0.; vec3 oRing = vec3(0.);
float inkIn(float d){ float w = max(gPx * .8, 2e-5); return smoothstep(w, -w, d); }
float bar1(vec2 p, vec2 a, vec2 b){ vec2 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0., 1.)); }
/** A figure of seven bars, 1 wide and 2 tall around the middle. */
float figure(vec2 p, int n){ int m = n == 0 ? 63 : n == 1 ? 6 : n == 2 ? 91 : n == 3 ? 79 : n == 4 ? 102 : n == 5 ? 109 : n == 6 ? 125 : n == 7 ? 7 : n == 8 ? 127 : n == 9 ? 111 : 84; float d = 9.; const vec2 A = vec2(-.42, .9), B = vec2(.42, .9), C = vec2(.42, 0.), D = vec2(.42, -.9), E = vec2(-.42, -.9), F = vec2(-.42, 0.);
  if ((m & 1) > 0) d = min(d, bar1(p, A, B)); if ((m & 2) > 0) d = min(d, bar1(p, B, C)); if ((m & 4) > 0) d = min(d, bar1(p, C, D)); if ((m & 8) > 0) d = min(d, bar1(p, D, E)); if ((m & 16) > 0) d = min(d, bar1(p, E, F)); if ((m & 32) > 0) d = min(d, bar1(p, F, A)); if ((m & 64) > 0) d = min(d, bar1(p, F, C)); return d - .13; }`,
    color: /* glsl */ `
      vec4 kA = uKindA[vKind]; vec3 kB = uKindB[vKind]; diffuseColor.rgb = kA.rgb; gRough = kA.a; gMetal = kB.x; bool front = vObj.z > 0.; vec2 hub = vObj.zy - (front ? vec2(.72, .30) : vec2(-.72, .33)); float rad = length(hub);
      if (vKind == ${K('tyre')}) { // Slick rubber: dull in the middle, scrubbed toward the edge, where it rolls up into little balls; the last finger's breadth has never touched the road.
        float R = front ? .30 : .33, w = front ? .06 : .10, t = atan(abs(vObj.x) / w, 1. - (R - rad) / (w * .97)), still = 1. - (front ? uBlur.x : uBlur.y), along1 = atan(hub.y, hub.x) * R, near = 1. - smoothstep(.0004, .0022, gPx);
        float worn = smoothstep(.10, .5, t) * (1. - smoothstep(1.16, 1.24, t)), never = smoothstep(1.20, 1.26, t), wall = smoothstep(1.40, 1.44, t);
        float cloud = pNoise(vec3(along1 * 16., vObj.x * 60., 3.)), drag = pNoise(vec3(along1 * 900., vObj.x * 70., 7.)), grain = pNoise(vObj * 1500.);
        diffuseColor.rgb = mix(vec3(.0165, .0162, .0158), vec3(.0268, .0261, .0252), worn) * (1. + ((cloud - .5) * .35 + (drag - .5) * .22 * near * worn) * still); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.0125, .0123, .0121), max(never, wall)); diffuseColor.rgb *= 1. + (smoothstep(.62, .80, pNoise(vec3(along1 * 55., vObj.x * 90., 11.))) * .55 - .10) * worn * still; gRough = mix(mix(.70, .92, worn), .50, max(never, wall));
        if (near * still > .01) { // Balls of rubber.
          vec2 g = vec2(along1, t * w) / .0042; vec2 c0 = floor(g); float h = 0.; vec2 dh = vec2(0.); for (int i = 0; i < 4; i++) { vec2 c = c0 + vec2(i & 1, i >> 1) - step(fract(g), vec2(.5)); vec3 r3 = pHash2(c); float dense = smoothstep(.95, 1.17, t) * (1. - smoothstep(1.21, 1.27, t)) * .85 + worn * .05; if (r3.z > dense) continue; vec2 q = g - c - .25 - r3.xy * .5; float rr = .16 + .16 * fract(r3.x * 7.3), l = length(q); if (l < rr) { h = 1.; dh = q / rr; } }
          if (h > 0.) { vec3 ta = normalize(vec3(0., -hub.x, hub.y)) , si = normalize(cross(normalize(vObjN), ta)); gTilt += (ta * -dh.x + si * dh.y) * .7 * near * still; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.036), near * still); }
          gTilt += (vec3(drag, grain, cloud) - .5) * .12 * worn * near * still; } }
      if (vKind == ${K('disc')}) { // Ground in circles, drilled, blue and straw where it was hot.
        float a = atan(hub.y, hub.x), hot = front ? uHeat.x : uHeat.y, still = 1. - (front ? uBlur.x : uBlur.y), lo = front ? .117 : .076, hi = front ? .160 : .110, x = (rad - lo) / (hi - lo); float rows = front ? 4. : 3., many = front ? 30. : 24.; oRing = normalize(vec3(0., hub.x, -hub.y)); gRing = 1.;
        if (abs(vObjN.x) > .5) { float d = 1.; for (int i = 0; i < 4; i++) { float fi = float(i); if (fi >= rows) break; float rr = mix(lo + .0075, hi - .0065, fi / (rows - 1.)), s = 6.2831853 / many, q = (fract((a + fi * s * .29) / s) - .5) * s * rr; d = min(d, length(vec2(q, rad - rr)) - .0029); }
          float open = 1. - smoothstep(.0009, .0030, gPx) * .999; if (still > .5 && gPx < .0016 && d < 0.) discard; diffuseColor.rgb *= mix(.80, 1. - .35 * smoothstep(.0009, 0., d), open * still); 
          float line1 = pNoise(vec3(rad * 2600., 1., 2.)) * .6 + pNoise(vec3(rad * 900., 5., 2.)) * .4; gTilt += normalize(vec3(0., hub.y, hub.x)) * (line1 - .5) * .10 * (1. - smoothstep(.0004, .002, gPx)); diffuseColor.rgb *= .86 + .28 * line1; }
        diffuseColor.rgb *= mix(vec3(1.), vec3(.80, .74, .78), smoothstep(.1, .55, x) * smoothstep(1., .6, x) * .55); { // Only after hard braking from high speed: a dark red that sits in patches where the pads run, never a ring of neon.
          float red = smoothstep(.36, 1., hot), patches = smoothstep(.25, .85, pNoise(vec3(cos(a) * 2.6, sin(a) * 2.6, hot * 3.)) * .75 + pNoise(vec3(a * 9., rad * 260., 5.)) * .45); gGlow = mix(vec3(1., .030, .001), vec3(1., .11, .008), red * red) * .17 * red * red * smoothstep(.10, .5, x) * smoothstep(1.0, .70, x) * mix(.25, 1.1, mix(patches, .55, 1. - still)) * uDay; diffuseColor.rgb *= 1. - .35 * red; } }
      if (vKind == ${K('pipe')}) { // Steel that was red many times: straw, bronze, violet, blue.
        float h = clamp(vHeat + (pNoise(vObj * 45.) - .5) * .2, 0., 1.); vec3 t = mix(vec3(.10, .11, .17), vec3(.16, .085, .12), smoothstep(.05, .3, h)); t = mix(t, vec3(.30, .17, .075), smoothstep(.28, .5, h)); t = mix(t, vec3(.36, .29, .21), smoothstep(.5, .74, h)); t = mix(t, vec3(.26, .23, .20), smoothstep(.80, 1., h)); diffuseColor.rgb = t * .8; gRough = .4; gGlow = vec3(1., .16, .02) * .02 * uHeat.z * uHeat.z * uDay; }
      if (vKind == ${K('ti')}) { float l = smoothstep(.06, 0., vObj.z + .30) ; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.24, .22, .30), .45 * smoothstep(-.245, -.20, vObj.z)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.36, .24, .12), .5 * smoothstep(-.235, -.265, vObj.z) * smoothstep(-.30, -.265, vObj.z)); }
      if (vKind == ${K('grille')}) { vec2 g = vec2(vObj.x / .0019, vObj.y / .0085); float w = fwidth(g.x), tube1 = smoothstep(.16, .12, abs(fract(g.y) - .5)), fin = mix(step(.35, fract(g.x + step(.5, fract(g.y * .5)) * .5)), .65, smoothstep(.25, .8, w)); diffuseColor.rgb = mix(vec3(.008) + vec3(.045) * fin, vec3(.075), tube1); }
      if (vKind == ${K('pad')} || vKind == ${K('grip')}) { // Little pyramids to hold on to.
        vec2 q; vec3 T, B; float s1 = .0046; if (vKind == ${K('pad')}) lie(q, T, B); else { float ax = abs(vObj.x) - .312; vec2 c = vObj.yz - vec2(.8494 - .13 * ax, .3817 - .48 * ax); q = vec2(ax * 1.11, atan(c.x, c.y) * .0195); T = normalize(vec3(sign(vObj.x), -.13, -.48)); B = normalize(cross(vObjN, T)); if (ax < -.060 || ax > .060) s1 = 0.; }
        if (s1 > 0.) { vec2 g = mat2(.7071, .7071, -.7071, .7071) * q / s1, f = fract(g) - .5, e = abs(f); float near = 1. - smoothstep(.25, .7, max(fwidth(g.x), fwidth(g.y))), cut = smoothstep(.36, .46, max(e.x, e.y)); vec2 d = e.x > e.y ? vec2(sign(f.x), 0.) : vec2(0., sign(f.y)); d = d * mat2(.7071, .7071, -.7071, .7071); gTilt += (T * d.x + B * d.y) * .42 * near * (1. - cut) * smoothstep(.10, .2, max(e.x, e.y)); diffuseColor.rgb *= 1. - .5 * cut * near; } }
      if (vKind == ${K('frame')} || vKind == ${K('alu')}) { // Brushed: fine hairs along the beam.
        float near = 1. - smoothstep(.0004, .0026, gPx); vec3 q = vec3(vObj.x * 300., vObj.y * 2100. + vObj.z * 260., vObj.z * 60.); float h = pNoise(q) * .65 + pNoise(q * vec3(1., .37, 1.) + 9.) * .35; gTilt += vec3(.1, 1., .25) * (h - .5) * .034 * near; diffuseColor.rgb *= 1. + (h - .5) * .10 * near; gRough += (h - .5) * .10 * near; }
      if (vKind == ${K('gold')} || vKind == ${K('goldtin')}) { float h = pNoise(vec3(vObj.x * 40., vObj.y * 900., vObj.z * 330.)); gTilt.y += (h - .5) * .02 * (1. - smoothstep(.0004, .002, gPx)); }
      if (vKind == ${K('chain')} || vKind == ${K('chainroll')}) { float oil = pNoise(vObj * 145.), wear = pNoise(vObj * 620. + 9.); diffuseColor.rgb *= mix(vec3(.34, .29, .24), vec3(1.12), smoothstep(.22, .62, oil * .65 + wear * .35)); gRough += .22 * (1. - oil) - .06; gTilt += (vec3(wear, oil, pNoise(vObj * 300.)) - .5) * .16; float k = uBlur.z; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.30, .20, .085), k * .8); gRough = mix(gRough, .5, k); }
      if (vKind == ${K('dash')}) { vec2 q = vec2(uDashAt.x - vObj.x, dot(vObj - uDashAt, uDashUp)); float px = gPx, on = 0.; vec3 c = vec3(0.); vec2 e = abs(q) - vec2(.0605, .0305);
        if (max(e.x, e.y) < 0.) { c = vec3(.0025, .003, .004);
          { float u1 = (q.x + .056) / .112, k = step(0., u1) * step(u1, 1.), lit = step(u1, uDash.y), cell = smoothstep(.36, .30, abs(fract(u1 * 28.) - .5)); cell = mix(cell, .7, smoothstep(.0008, .002, px)); float h = inkIn(abs(q.y - .0225) - .0045) * k * cell; c += h * mix(vec3(.02), u1 > .86 ? vec3(1.2, .05, .02) : u1 > .7 ? vec3(1.1, .55, .04) : vec3(.75, .85, .9), lit); }
          int v = int(uDash.x + .5); for (int i = 0; i < 3; i++) { int n = i == 0 ? v / 100 : i == 1 ? (v / 10) % 10 : v % 10; if ((i == 0 && v < 100) || (i == 1 && v < 10)) continue; c += inkIn(figure((q - vec2(.006 + float(i) * .017, -.005)) / .0082, n) * .0082) * vec3(.9, .95, 1.); }
          int gear = uDash.z < .5 ? 10 : int(uDash.z + .5); c += inkIn(figure((q - vec2(-.036, -.004)) / .0115, gear) * .0115) * vec3(1., .66, .08);
          c += inkIn(abs(q.y + .022) - .0009) * step(abs(q.x), .056) * vec3(.10); for (int i = 0; i < 4; i++) c += inkIn(length(q - vec2(-.045 + float(i) * .03, -.0265)) - .0016) * (i == 0 ? vec3(.05, .6, .12) : vec3(.08)); on = 1.; }
        diffuseColor.rgb += c * .03; gGlow = c * 1.1 * uDash.w * uDay; }
      if (vKind == ${K('led')}) { float into = saturate(dot(normalize(vNormal), normalize(vViewPosition))); gGlow = vec3(1., .97, .90) * 5.5 * uLamps.x * uDay * mix(.55, 1., into); }
      if (vKind == ${K('brakelamp')}) { vec2 q = vObj.xz / .0062; float dots = mix(smoothstep(.46, .2, length(fract(q) - .5)), .45, smoothstep(.25, .8, gPx / .0062)); diffuseColor.rgb *= .5 + dots; gGlow = vec3(1., .022, .012) * (.35 + 7. * uLamps.y) * mix(.25, 1.2, dots) * uDay; }
      if (vKind == ${K('amber')}) gGlow = vec3(.10, .035, .004) * .25 * uDay;`,
    relief: 'normal = normalize(normal + vTurn * gTilt); if (kB.y > 0.) { float near = 1. - smoothstep(.2, .7, gPx * kB.z); if (near > 0.) { vec3 q = vObj * kB.z; normal = normalize(normal + vTurn * (vec3(pNoise(q), pNoise(q + 31.), pNoise(q + 67.)) - .5) * kB.y * near); } }',
    around: `if (gRing > .5) { // The light stands on circles as two fans.
        vec3 T = normalize(vTurn * oRing); float across = dot(T, geometryViewDir); radiance *= mix(.55, 1.5, exp(-across * across / .10)); }
      bool golden = vKind == ${K('gold')} || vKind == ${K('goldtin')}; if (gMetal > .5) radiance = mix(radiance, dot(radiance, vec3(.3, .6, .1)) * vec3(1.05, 1., .94), golden ? .7 : .45); if (vKind == ${K('gold')} || vKind == ${K('goldtin')} || vKind == ${K('chain')}) { float l = dot(radiance, vec3(.3, .6, .1)) / gMean; radiance = mix(radiance, vec3(gMean) * vec3(1.05, 1., .94), golden ? .06 : .22) * mix(vKind == ${K('chain')} ? vec3(1.08, .93, .74) : vec3(1.16, .86, .58), vec3(1.04, .97, .88), smoothstep(.25, 1.6, l)); }`,
    last: `if (gRing > .5) { vec3 T = normalize(vTurn * oRing), H = normalize(sunTo + geometryViewDir); float th = dot(T, H), nl = max(dot(nonPerturbedNormal, sunTo), 0.); reflectedLight.directSpecular = min(diffuseColor.rgb * sunIn * nl * (exp(-th * th / .012) * .55 + .05) * smoothstep(.1, .5, vShade), vec3(gMean * 9.)); }
      if (vKind == ${K('tyre')} || vKind == ${K('foam')} || vKind == ${K('pad')} || vKind == ${K('rubber')} || vKind == ${K('grip')} || vKind == ${K('shell')} || vKind == ${K('hole')} || vKind == ${K('soot')}) { reflectedLight.indirectSpecular = grey(reflectedLight.indirectSpecular) * .4; reflectedLight.directSpecular *= .35; } else if (gMetal < .5) reflectedLight.indirectSpecular = grey(reflectedLight.indirectSpecular);
      if (vKind == ${K('rim')} || vKind == ${K('spoke')}) reflectedLight.directSpecular *= .4;`,
    plain: 'diffuseColor.rgb = kA.rgb;',
  })
}
export interface BikeSkins extends Record<string, THREE.Material> { paint: BikeCoat; trim: THREE.MeshStandardMaterial }
/** The bike in plain white, for the lens (bikelens.ts). */
export const bikeSharp = (j: BikeRig, chainX: number) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthTest: false, depthWrite: false, uniforms: { ...sharpUniforms, uJoint: j.joints, uPath: j.path, uRun: j.run, uBlur: j.blur }, vertexShader: `${VERT_PARS}\nvoid main(){\n${VERT_NORMAL.replace('CHAIN_X', chainX.toFixed(5)).replace(/vTurn = [^;]+;/g, 'vTurn = mat3(1.);')}\n${VERT_MAIN}\ngl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.); }`, fragmentShader: SHARP_FRAG.replace('void main(){', 'varying float vFade;\nvoid main(){ if (vFade < .5) discard;') })
/** One material for each draw call, by the names in bike.bin. */
export const bikeSkins = (j: BikeRig, chainX: number): BikeSkins => { const trim = bikeTrim(j, chainX); return { paint: bikePaint(j, chainX), trim, turning: trim, glass: bikeGlass(j, chainX), smear: bikeSmear(j, chainX) } }
