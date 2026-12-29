import * as THREE from 'three'
import { toColor, type ColorLike } from '../../engine/math'
import { hint } from '../../engine/plain'
import { evening } from '../sky'
import { MIRROR_READ, mirrorUniforms } from './mirror'

// Skins of a hero car: lacquer over metal flakes, bare carbon, glass, bronze,
// rubber, brake discs and lamps. All of them are ordinary materials of three.js
// with parts of their shader swapped, so sun, shadows, haze and exposure stay
// those of the engine. What they reflect comes from the live cube of mirror.ts.
//
// Shapes bring `position`, `normal`, `uv` where a picture is used, and `shade`,
// one number per corner: how open the place is, 1 to 0. geometryOf() makes sure
// that it is there. Lengths are metres, or grain and weave get the wrong size.

/** What happens to a car on the way. One of it per car, shared by all its materials. */
export interface Wear {
  /** Road dust, 0 to 1. */ dirt: { value: number }
  /** Water on it, 0 to 1. */ wet: { value: number }
}
export const wear = (dirt = 0, wet = 0): Wear => ({ dirt: { value: dirt }, wet: { value: wet } })
/** Joints of a car: the body, steering wheel, head, then four that carry the brakes and four that turn. */
export const JOINTS = 11
/** Dents a car can carry. */
export const DENTS = 6
/**
 * What moves in a car that is one shape. Its corners have `aRig`: joint (+ 16 for spokes, + 32 for tyres), kind of plain skin, light of the lamps, darkness.
 * One of it per car, shared by all its materials. Wheels count from their own axle.
 */
export interface Rig {
  joints: { value: THREE.Matrix4[] }
  /** Middle of a dent in the axes of the car and its radius; way in, in metres. */ dentAt: { value: THREE.Vector4[] }; dentIn: { value: THREE.Vector3[] }; dents: { value: number }
  /** x: 0 the spokes can be seen, 1 they are a veil. y: how even it is. */ roll: { value: THREE.Vector2 }
  /** Brightness of the lamps on the parts around them: tail, head. */ lamps: { value: THREE.Vector2 }
  /** Discs, 0 cold to 1 glowing: front, rear. */ heat: { value: THREE.Vector2 }
  /** Radius of the wheels, metres that the tyre is pressed flat. */ tyre: { value: THREE.Vector2 }
  /** Light of the sky on the dark parts of the tail, for a camera that stands behind it all the time. 0 leaves them as they are. */ tail: { value: number }
}
export const rig = (radius = 0.36, flat = 0.006): Rig => ({ joints: { value: Array.from({ length: JOINTS }, () => new THREE.Matrix4()) }, dentAt: { value: Array.from({ length: DENTS }, () => new THREE.Vector4(0, 0, 0, 1)) }, dentIn: { value: Array.from({ length: DENTS }, () => new THREE.Vector3()) }, dents: { value: 0 }, roll: { value: new THREE.Vector2() }, lamps: { value: new THREE.Vector2() }, heat: { value: new THREE.Vector2() }, tyre: { value: new THREE.Vector2(radius, flat) }, tail: { value: 0 } })
interface Common { wear?: Wear; /** The car is one shape with joints. */ rig?: Rig; /** Both sides are drawn. */ double?: boolean }

const NOISE = /* glsl */ `
vec3 pHash(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float pNoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  vec4 a = vec4(pHash(i).x, pHash(i + vec3(1,0,0)).x, pHash(i + vec3(0,1,0)).x, pHash(i + vec3(1,1,0)).x), b = vec4(pHash(i + vec3(0,0,1)).x, pHash(i + vec3(1,0,1)).x, pHash(i + vec3(0,1,1)).x, pHash(i + vec3(1,1,1)).x);
  a = mix(a, b, f.z); return mix(mix(a.x, a.y, f.x), mix(a.z, a.w, f.x), f.y); }`
const VERT_PARS = /* glsl */ `
#include <common>
varying vec3 vObj, vObjN; varying float vShade, vUp, vLow; varying vec2 vPic;
#ifdef RIG
attribute vec4 aRig; uniform mat4 uJoint[${JOINTS}]; uniform vec4 uDentAt[${DENTS}]; uniform vec3 uDentIn[${DENTS}]; uniform int uDents; uniform vec2 uRoll, uTyre; flat varying mat3 vTurn; varying float vGlow, vFade, vWhich, vGap;
#else
attribute float shade;
#endif`
/** Joints, dents, the flat place of a tyre, and how dark it is in the arch above a wheel. */
const RIG_NORMAL = /* glsl */ `
#include <beginnormal_vertex>
#ifdef RIG
float role = floor(aRig.x / 16.); int joint = int(aRig.x - role * 16. + .5); mat4 J = uJoint[joint]; vec3 bent = vec3(0.); objectNormal = mat3(J) * normal; vTurn = normalMatrix * mat3(J);
if (joint == 0) for (int i = 0; i < uDents; i++) {
  vec3 d = position - uDentAt[i].xyz; float R = uDentAt[i].w, q = dot(d, d) / (R * R); if (q > 4.) continue;
  // Sheet metal does not give way evenly: folds of a hand's width.
  float w = exp(-1.6 * q), fold = .72 + .28 * sin(position.z * 31. + position.y * 17. + float(i) * 2.1) * sin(position.x * 23. - position.y * 29.); vec3 g = d * (-3.2 / (R * R)) * w * fold + w * .28 * vec3(9., -8., 12.) * cos(position.zxy * vec3(31., 23., 29.));
  bent += uDentIn[i] * w * fold; objectNormal = normalize(objectNormal - (g - objectNormal * dot(g, objectNormal)) * dot(uDentIn[i], objectNormal));
}
#endif`
const VERT_MAIN = /* glsl */ `
#include <begin_vertex>
vObj = position; vObjN = normal; vPic = uv; vLow = position.y;
#ifdef RIG
{
  vShade = aRig.w / 255.; vGlow = aRig.z / 255.; vGlow *= vGlow; vGap = (255. - aRig.y) * .001; vFade = 1.; vWhich = joint > 2 && mod(float(joint - 3), 4.) > 1.5 ? 1. : 0.; transformed = (J * vec4(position, 1.)).xyz + bent; vUp = normalize(mat3(modelMatrix) * objectNormal).y;
  if (joint > 2) {
    vec3 hub = J[3].xyz; float h = (transformed.y - hub.y) / uTyre.x, deep = smoothstep(-.02, .2, abs(hub.x) + .12 - abs(transformed.x)); vLow = .3;
    vShade *= mix(1., mix(.72, .3, deep), smoothstep(-.35, .9, h)) * mix(1., .6, smoothstep(-.55, -1., h));
    if (role > 1.5) { vShade *= mix(1., .2, smoothstep(-.8, -1., h)); // Four square hands of rubber carry the car.
      float low = hub.y - uTyre.x + uTyre.y, z = (transformed.z - hub.z) / .15, near = exp(-z * z) * smoothstep(low + .13, low + .02, transformed.y);
      transformed.x += sign(transformed.x - hub.x) * near * uTyre.y * .8 * smoothstep(.06, .12, abs(transformed.x - hub.x)); transformed.y = max(transformed.y, low);
    } else if (role > .5) { vFade = 1. - uRoll.x; if (vFade <= .002) transformed = hub; }
  }
}
#else
vShade = shade; vUp = normalize(mat3(modelMatrix) * normal).y;
#endif`
const FRAG_PARS = /* glsl */ `
#include <common>
${NOISE}
varying vec3 vObj, vObjN; varying float vShade, vUp, vLow; varying vec2 vPic;
#ifdef RIG
flat varying mat3 vTurn; varying float vGlow, vFade, vWhich, vGap; uniform vec2 uRoll, uLamps, uHeat; uniform float uTail;
#else
uniform mat3 normalMatrix;
#define vTurn normalMatrix
#endif
uniform float uDirt, uWet; const float uCoatF0 = .045;
// A blue evening sky must not turn a green car or black carbon blue. Warm light stays as it is.
vec3 calm(vec3 c, float k){ float over = max(c.b - dot(c, vec3(.3, .6, .1)), 0.); return c + vec3(.16, .2, -.75) * over * k; }
// Black things and glass have no colour of their own: a cold sky is grey in them.
vec3 grey(vec3 c){ float l = dot(c, vec3(.3, .6, .1)); return mix(c, l * vec3(1.06, 1., .92), clamp((c.b - l) / max(l, 1e-5) * 6., 0., 1.)); }
// Lacquer is black glass over a dark ground: what is dark around the car is darker in it, and only what is bright comes out whole. Counted against the mean of the sky, so it is the same at every hour.
#ifndef WET
#define WET .34
#endif
// A pane shows trees and clouds, but the even part of the sky only as a breath, or the seats lie in milk.
vec3 pane(vec3 c, float mean, float nv){ float l = dot(c, vec3(.3, .6, .1)) / max(mean, 1e-5); c *= mix(.16, 1., smoothstep(.5, 2.2, l)) * mix(1.1, .55, smoothstep(.25, .7, nv)) / (1. + max(l - 1.2, 0.) * .5 * smoothstep(.05, .4, nv)); return c * min(1., mix(1.5, .4, smoothstep(.25, .7, nv)) * mean / max(dot(c, vec3(.3, .6, .1)), 1e-5)); }
vec3 wet(vec3 c, float mean){ float l = dot(c, vec3(.3, .6, .1)) / max(mean, 1e-5); return c * mix(WET, 1.35, smoothstep(.35, 2.4, l)) / (1. + max(l - 3., 0.) * .1); }
#ifndef WET_BY
#define WET_BY(c) wet(c, mean)
#endif
#ifndef COAT_GREY
#define COAT_GREY .5
#endif
#ifndef CALM
#define CALM(c) calm(c, 1.)
#endif
float gLift = 0., gLow = 0., gRough = .5, gMetal = 0., gCoat = 0., gCoatRough = .05, gDust = 0., gMean = 1., gSeen = 1., lipIn = 0., gSlit = 0.; vec3 gGlow = vec3(0.), gRoad = vec3(0.);
float dust(){
  if (uDirt < .01) return 0.;
  const mat3 T = mat3(0., .8, .6, -.8, .36, -.48, -.6, -.48, .64); vec3 a = T * vObj, b = T * a;
  float n = pNoise(a * 3.1) * .5 + pNoise(b * 8.3) * .3 + pNoise(a * 23.) * .2, low = smoothstep(.8, .06, vLow + (n - .5) * .4), film = smoothstep(.3, 1., vUp) * .22;
  return clamp((low * (.35 + .75 * n) + film * n) * uDirt * (1. - uWet * .7), 0., .85);
}`

/** Light from around: the live cube instead of the map of the sky, and the baked darkness on everything that comes from it. */
const AROUND = /* glsl */ `
#if defined( RE_IndirectDiffuse ) && defined( RE_IndirectSpecular )
{
  vec3 wP = ((vec4(geometryPosition, 1.) - viewMatrix[3]) * viewMatrix).xyz, wV = transformDirectionByInverseViewMatrix(geometryViewDir, viewMatrix), wN = normalize(transformDirectionByInverseViewMatrix(geometryNormal, viewMatrix)), wF = normalize(transformDirectionByInverseViewMatrix(nonPerturbedNormal, viewMatrix));
  float open = clamp(max(vShade, gLift), 0., 1.), nv = saturate(dot(nonPerturbedNormal, geometryViewDir));
#ifdef RIG
  // The road a hand's width below throws its light up into the diffuser: nothing down there is black.
  float low = smoothstep(1., .2, vObj.y) * (smoothstep(-1.4, -1.8, vObj.z) + .8 * smoothstep(1.75, 2.05, vObj.z));
  float wing = smoothstep(-1.2, -1.5, vObj.z) * smoothstep(.8, .92, vObj.y) * smoothstep(.75, .1, vUp);
#else
  const float low = 0.;
#endif
  gLow = low; open = max(open, low * .2);
  #ifdef RIG
  open = max(open, .24 * smoothstep(1.4, 1.75, abs(vObj.z))); // The tail looks at open country, but its corners stay deep.
  #endif
  float soft = mix(.12, 1., open), sharp = mix(.06 + .06 * low, 1., smoothstep(.0, .62, open + nv * .12)), mean = 1.; vec3 lampSoft, lampB = vec3(0.);
  if (uMirror.x > .5) {
    vec3 r = reflect(-wV, wN); mean = gMean = max(dot(mirrorAround(vec3(0., 1., 0.)), vec3(.3, .6, .1)), 1e-5);
    irradiance = mirrorAround(wN) * PI * open; lampB = mirrorLamps(wP, r, wN, material.roughness, lampSoft); irradiance = calm(irradiance + lampSoft * PI * open, .7);
    #ifdef RIG
    if (low + wing > .01) { // The road four metres behind the car, not the dark one under it. It is brightest near the ground and fades upward and into the corners.
      vec3 back = normalize(transformDirectionByInverseViewMatrix(normalize(vTurn * vec3(0., -.16, vObj.z < 0. ? -.98 : .98)), viewMatrix)); gRoad = grey(textureLod(tMirror, back, max(log2(uMirror.y) - 4., 0.)).rgb) + mean * .06;
      gRoad = max(max(gRoad, vec3(.36, .33, .28) * mean), uMirrorRoad * 1.25); gRoad *= mix(1., 1.7, smoothstep(.35, .75, sunTo.y)) * (low * (.75 + 5. * exp(-max(vObj.y - .08, 0.) / .16)) * (.25 + .75 * vShade) + wing * .8) * saturate(dot(wN, back) * .6 + .4); irradiance += gRoad * PI * 2.; }
    if (uTail > 0.) { // Every edge that looks up or aside takes its share of the sky, the deep corners stay deep.
      float dark = smoothstep(.14, .03, dot(diffuseColor.rgb, vec3(.3, .6, .1))) * smoothstep(-1.2, -1.6, vObj.z), rim = max(wN.y, 0.) * .075 + pow(1. - abs(dot(wN, wV)), 2.) * .05 + .018;
      reflectedLight.indirectSpecular += vec3(1.03, 1., .95) * uTail * mean * dark * rim * smoothstep(.02, .55, vShade + .12); }
    #endif
    #ifdef GREY_SKY
    irradiance = grey(irradiance);
    #endif
    #ifdef WEAVE
    vec3 lt = mirrorLook(wP, normalize(reflect(-wV, normalize(mix(wF, wT * dot(wV, wT) * -1. + wV, .72)))), .42), lb = mirrorLook(wP, normalize(reflect(-wV, normalize(mix(wF, wV - wB * dot(wV, wB), .72)))), .42);
    radiance = mix(lb, lt, gWarp) * soft + lampB * soft; radiance = grey(radiance);
    #else
    radiance = mirrorLook(wP, r, material.roughness) * mix(sharp, soft, saturate(material.roughness * 2.)) + lampB * soft; radiance = CALM(radiance); if (material.roughness < .12) radiance = WET_BY(radiance);
    #endif
    #ifdef USE_CLEARCOAT
    vec3 rc = reflect(-wV, normalize(transformDirectionByInverseViewMatrix(geometryClearcoatNormal, viewMatrix)));
    #ifndef WEAVE
    // A door looks at the road three metres away, and that is an empty grey. Lifted by a few degrees it shows what makes a flank alive: the bank in the sun, the rail and the plants.
    rc = normalize(rc + vec3(0., .13 * smoothstep(.5, .2, abs(vUp)), 0.));
    #endif
    clearcoatRadiance = (mirrorLook(wP, rc, gCoatRough) + mirrorLamps(wP, rc, wN, material.clearcoatRoughness, lampSoft)) * sharp;
    #ifdef WEAVE
    clearcoatRadiance = grey(clearcoatRadiance); { float l = dot(clearcoatRadiance, vec3(.3, .6, .1)) / max(mean, 1e-5); clearcoatRadiance *= mix(.12, .3, smoothstep(.4, 2., l)) * mix(.45, 1., open) / (1. + max(l - 1.6, 0.) * 1.);
      // The tail is what the player looks at all the time: there the coat gives back all it gets.
      clearcoatRadiance *= mix(1., (4.6 - 3.5 * smoothstep(.1, .8, vUp)) * mix(.3, 1., smoothstep(.1, .6, vShade)), max(smoothstep(-1.4, -1.75, vObj.z), .7 * smoothstep(1.7, 2., vObj.z))); }
    #else
    { // Glass has no colour: what lies in the coat keeps its own. Only the blue of an evening sky is calmed, or a green car turns to petrol.
      vec3 c = clearcoatRadiance; float lum = dot(c, vec3(.3, .6, .1)), l = lum / max(mean, 1e-5), flat1 = smoothstep(.35, .85, vUp), side = smoothstep(.55, .15, abs(vUp));
      gSeen = l; c = mix(c, lum * vec3(.98, 1.02, .97), COAT_GREY); c.b = min(c.b, lum * 1.03);
      // It keeps the order of things: what is brighter outside is brighter in it. The curve only makes the steps between dark tree, road, cliff and sky larger, it must never fall.
      c *= mix(1.3, .66, smoothstep(.15, 1., l)) * mix(1., mix(2.1, 3.2, side), smoothstep(.8, 2.1, l)) * mix(vec3(1.), vec3(1.07, 1., .84), side) / (1. + max(l - 2.5, 0.) * .3);
      // Flanks look at the land beside the road. What lies flat under an empty sky would be milk: there the pigment has to win.
      c *= mix(.42, 1., smoothstep(.05, .5, nv)) * mix(1., mix(1.75, 1., smoothstep(.4, 1.8, l)), side) * mix(1., .72, smoothstep(.5, .95, vUp)); clearcoatRadiance = c;
      // The tail deck lies almost along the eye of the player: it takes the most sky of all.
      #ifdef RIG
      clearcoatRadiance *= mix(1., mix(.27, .95, smoothstep(1.1, 2.6, l)), smoothstep(-1.2, -1.5, vObj.z) * smoothstep(.75, .92, vUp));
      #endif
    }
    #endif
    #endif
  }
  #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
  else {
    irradiance = getIBLIrradiance(geometryNormal) * open * uMirror.w; radiance = getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * soft * uMirror.w;
    #ifdef USE_CLEARCOAT
    clearcoatRadiance = getIBLRadiance(geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness) * sharp * uMirror.w;
    #endif
  }
  #endif
}
#endif`
/** The rolled edge of a panel is a millimetre wide. Where it is thinner than a dot of the screen it would sparkle in dashes, so its shine fades. And where the sky hardly comes in, the sun does not either, whatever the coarse shadow copy says. */
const THIN = '\n#ifndef EDGE_LOW\n#define EDGE_LOW .12\n#endif\nfloat curl = length(fwidth(nonPerturbedNormal)), calmEdge = 1. / (1. + curl * curl * 26.), leak = smoothstep(.04, .34, vShade); reflectedLight.directDiffuse *= leak; reflectedLight.directSpecular *= calmEdge * leak; { float most = mix(.6, 40., calmEdge * calmEdge); reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(most)); }  reflectedLight.indirectSpecular *= mix(EDGE_LOW, 1., calmEdge);\n#ifdef USE_CLEARCOAT\nclearcoatSpecularDirect *= mix(.3 * smoothstep(1.6, .5, curl), 1., calmEdge) * leak; clearcoatSpecularDirect = min(clearcoatSpecularDirect, vec3(mix(gMean * 8., 200., calmEdge * calmEdge))); clearcoatSpecularIndirect *= mix(mix(.75, .2, smoothstep(.4, 1.4, curl)), 1., calmEdge);\n#endif\n#ifdef DOUBLE_SIDED\nif (!gl_FrontFacing) { reflectedLight.directDiffuse *= .0; reflectedLight.directSpecular *= .0; reflectedLight.indirectDiffuse *= .15; reflectedLight.indirectSpecular *= .15;\n#ifdef USE_CLEARCOAT\nclearcoatSpecularDirect *= .0; clearcoatSpecularIndirect *= .05;\n#endif\n}\n#endif\n'

/** Spokes that become a veil, and what the car's own lamps throw on the carbon beside them. */
const RIG_LIGHT = /* glsl */ `
if (vFade < .999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) > vFade) discard;
gGlow += (vObj.z < 0. ? vec3(1., .008, .004) * uLamps.x * 24. * vGlow : vec3(1., .97, .92) * uLamps.y) * vGlow * (diffuseColor.rgb + .05);`

type Shader = { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }
interface Parts {
  key: string; uniforms?: Record<string, THREE.IUniform>
  /** Names in front of everything. */ head?: string
  /** Sets diffuseColor.rgb, gRough, gMetal, gCoat, gGlow. */ color: string
  /** Changes `normal`, the one of the pigment; nonPerturbedNormal stays the face. */ relief?: string
  /** Changes clearcoatNormal. */ coat?: string
  /** After all light is there. */ last?: string
  /** For the vertex shader: names, and lines at its end. */ vertHead?: string; vert?: string
  /** One line for computers without a graphics card. */ plain?: string
}
/** Puts the parts into a material of three.js. */
function build<M extends THREE.MeshStandardMaterial>(m: M, o: Common, p: Parts): M {
  const w = o.wear ?? wear(); if (o.double) m.side = THREE.DoubleSide
  m.onBeforeCompile = (s: Shader) => {
    const j = o.rig; Object.assign(s.uniforms, mirrorUniforms, { uDirt: w.dirt, uWet: w.wet }, p.uniforms, j ? { uJoint: j.joints, uDentAt: j.dentAt, uDentIn: j.dentIn, uDents: j.dents, uRoll: j.roll, uLamps: j.lamps, uHeat: j.heat, uTyre: j.tyre, uTail: j.tail } : {})
    if (j) { s.vertexShader = `#define RIG\n${s.vertexShader}`; s.fragmentShader = `#define RIG\n${s.fragmentShader}` }
    s.vertexShader = s.vertexShader.replace('#include <common>', VERT_PARS + (p.vertHead ?? '')).replace('#include <beginnormal_vertex>', RIG_NORMAL).replace('#include <begin_vertex>', VERT_MAIN + (p.vert ?? ''))
    const begin = THREE.ShaderChunk.lights_fragment_begin.replace('rlSun = reflectedLight', 'sunIn = directLight.color; sunTo = directLight.direction; rlSun = reflectedLight')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `${FRAG_PARS}\n${p.head ?? ''}`)
      .replace('#include <envmap_physical_pars_fragment>', `#include <envmap_physical_pars_fragment>\n${MIRROR_READ}`)
      .replace('#include <color_fragment>', `${p.color}\n${o.rig ? RIG_LIGHT : ''}\n${hint(p.plain ?? '')}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gMetal;')
      .replace('#include <normal_fragment_maps>', p.relief ?? '').replace('#include <clearcoat_normal_fragment_maps>', p.coat ? `#ifdef USE_CLEARCOAT\n${p.coat}\n#endif` : '')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gGlow;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat = clamp(gCoat, 0., 1.); material.clearcoatF0 = vec3(uCoatF0); \n#ifdef WEAVE\nmaterial.clearcoatF90 = .14;\n#else\nmaterial.clearcoatF90 = .5;\n#endif\n material.clearcoatRoughness = clamp(gCoatRough + geometryRoughness, .03, 1.);\n#endif\n#ifdef UNDER_COAT\nmaterial.specularF90 = .06;\n#endif\n#ifdef TRIM\nif (vTrimB.x < .5) material.specularF90 = vTrimA.a < .1 ? .45 : .6;\n#endif')
      .replace('#include <lights_fragment_begin>', `vec3 sunIn = vec3(0.), sunTo = vec3(0., 1., 0.);\n${begin}`)
      .replace('#include <lights_fragment_maps>', AROUND)
      .replace('#include <aomap_fragment>', THIN + (p.last ?? ''))
      // Alpha tells the lens how much is direct light. A car brings its own darkness, exact and still; the lens would lay a trembling one over it, like cloth.
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n#ifdef OPAQUE\ngl_FragColor.a = 1.;\n#endif')
  }
  m.customProgramCacheKey = () => `race-${p.key}${o.rig ? '-rig' : ''}`
  return m
}

// ---- Lacquer ----------------------------------------------------------------

/** Deep green of the plain car, as light, not as a colour of a screen. */
export const GREEN = new THREE.Color(0.0024, 0.0285, 0.0074)

export interface PaintOptions extends Common {
  /** Colour of the pigment. A Color is taken as linear light. */ base?: ColorLike
  /** Metal in it, 0 is a plain colour, 1 a strong metallic. */ flake?: number
  /** Clear coat, 0 is matt. */ coat?: number
  /** The paint job, see livery.ts: a picture over the whole car. */ skin?: THREE.Texture | null
  /** An emblem, and where it lies in that picture: middle, radius, turn. */ mark?: THREE.Texture | null; marks?: readonly THREE.Vector4[]
}
export interface CarPaint extends THREE.MeshPhysicalMaterial { /** Changes colour, metal, coat or paint job of this car. */ dress(o: PaintOptions): void }

const PAINT_HEAD = /* glsl */ `
// Light bends into the coat, so nobody ever looks along the flakes: without this the pigment turns white toward the edges, and that is the milk on a bonnet.
#define UNDER_COAT
uniform vec3 uBase; uniform vec3 uCoat; uniform sampler2D tSkin, tMark; uniform vec4 uMark[4];
/** Flakes lie a little askew, each in its own way. A grain is never smaller than a dot of the screen, and the coarser it has to be the calmer it gets. */
vec3 grain(vec3 p, float px){
  float l = max(log2(max(px * 1.5, 1e-6) / .00055), 0.), k = floor(l); p = mat3(.36, .48, -.8, -.8, .6, 0., .48, .64, .6) * p; vec3 a = pHash(floor(p / (.00055 * exp2(k))) + k * 7.), b = pHash(floor(p / (.00055 * exp2(k + 1.))) + k * 7. + 7.);
  return (mix(a, b, l - k) - .5) * mix(1., .05, smoothstep(.0, 3.2, l));
}`
/** Lacquer with metal flakes under a clear coat. */
export function carPaint(o: PaintOptions = {}): CarPaint {
  const u = { uBase: { value: new THREE.Color().copy(GREEN) }, uCoat: { value: new THREE.Vector3(1, 1, 0) }, tSkin: { value: null as THREE.Texture | null }, tMark: { value: null as THREE.Texture | null }, uMark: { value: Array.from({ length: 4 }, () => new THREE.Vector4(-9, -9, 0, 0)) } }
  const m = build(new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.05 }) as unknown as CarPaint, o, {
    key: 'paint', uniforms: u, head: PAINT_HEAD,
    color: /* glsl */ `
      vec3 pig = uBase; vec2 gSkinX = dFdx(vPic), gSkinY = dFdy(vPic); if (uCoat.z > .5) pig = texture2D(tSkin, vPic).rgb;
      for (int i = 0; i < 4; i++) {
        vec4 k = uMark[i]; vec2 d = (vPic - k.xy) / max(k.z, 1e-5); if (k.z <= 0. || dot(d, d) > 1.1) continue;
        // The picture is read with the turn of the emblem, its edge is cut by the card, sharp at any distance.
        mat2 T = mat2(cos(k.w), -sin(k.w), sin(k.w), cos(k.w)); vec2 q = T * d, gx = T * gSkinX / k.z, gy = T * gSkinY / k.z; float r = length(q), soft = max(length(gx) + length(gy), .004) * .7;
        pig = mix(textureGrad(tMark, q * .5 + .5, gx * .5, gy * .5).rgb, pig, smoothstep(1. - soft, 1., r));
      }
      float px = max(length(dFdx(vObj)), length(dFdy(vObj))), bright = dot(pig, vec3(.25, .6, .15)), top = max(pig.r, max(pig.g, pig.b)), hue = 1. - min(pig.r, min(pig.g, pig.b)) / max(top, 1e-4), loud = smoothstep(.12, .4, max(bright, pig.r * .6)), ink = (1. - smoothstep(.012, .04, top)) * (1. - smoothstep(.3, .6, hue)), metal = uCoat.x * (1. - .72 * smoothstep(.12, .5, bright)) * (1. - ink);
      if (ink > 0.) pig = mix(pig, vec3(.0035), ink); // Black fields are piano black, not another carbon.
      // Seen from the side the light has a longer way through the pigment.
      float face = saturate(dot(normalize(vNormal), normalize(vViewPosition))), deep = mix(.3, 1.1, face);
      gMetal = .9 * metal; diffuseColor.rgb = min(pig * mix(1., 2.3, metal), vec3(.86)) * mix(1., deep, .35 + .65 * metal);
      gRough = mix(.5, .34, metal); gCoat = uCoat.y; gCoatRough = .03;
      gDust = dust(); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.2, .165, .12) * (.8 + .4 * pNoise(vObj * 40.)), gDust); gMetal *= 1. - gDust; gRough = mix(gRough, .95, gDust); gCoat *= 1. - smoothstep(.0, .55, gDust) * .95;
      { // The folded edge of an arch looks into the dark of the wheel house. The mirror does not know that: it would be a bright sickle beside the tyre.
        vec2 a = vObj.z > 0. ? vObj.zy - vec2(1.383, .352) : vObj.zy - vec2(-1.381, .362); float r = length(a); lipIn = smoothstep(.424, .408, r) * smoothstep(.35, .7, -dot(vObjN.zy, a / max(r, .01))) * step(.5, abs(vObj.x)); }
      #ifdef RIG
      if (vGap < .25) { // A gap of three millimetres is thinner than a dot from five metres on, and then it comes and goes from dot to dot. So it is drawn as an even line that gets paler instead of thinner.
        float per = max(length(vec2(dFdx(vGap), dFdy(vGap))), px * .6), far = vGap / per, wide = .0015 / per, half1 = max(wide, .75); gSlit = min(1., 2.3 * wide / half1) * smoothstep(half1 + .9, half1 - .4, far); gSlit = max(gSlit, .6 * smoothstep(.0045, .003, vGap)) * smoothstep(.0008, .0016, px); }
      #endif`,
    relief: 'normal = normalize(normal + vTurn * grain(vObj, px) * .1 * metal * (1. - gDust));',
    // Lacquer dries with the faint waves of an orange skin. Only close by.
    coat: /* glsl */ `
      { float near = 1. - smoothstep(.0006, .002, px); if (near > .01) { vec3 q = vObj * 330.; clearcoatNormal = normalize(clearcoatNormal + vTurn * (vec3(pNoise(q), pNoise(q + 31.), pNoise(q + 67.)) - .5) * .0028 * near); } }`,
    // White and yellow in a low sun would burn out: film gives way there, and so does this.
    last: '{ float graze = saturate(dot(nonPerturbedNormal, sunTo)); reflectedLight.directDiffuse *= mix(.35, 1., smoothstep(.08, .45, graze)); } // A low sun rakes over the bonnet, and there a shadow map has a grain.\n{ float dark1 = (1. - .9 * lipIn) * (1. - gSlit); reflectedLight.directDiffuse *= 1. - gSlit; clearcoatSpecularIndirect *= dark1; clearcoatSpecularDirect *= dark1; reflectedLight.indirectSpecular *= dark1; reflectedLight.indirectDiffuse *= dark1; reflectedLight.directSpecular *= dark1; }\n{ float lit = mix(.85, 1., smoothstep(.05, .5, gSeen)); reflectedLight.indirectSpecular *= lit; reflectedLight.indirectDiffuse *= mix(lit, 1., .4 + .6 * loud); } // Flakes lie under the same dark tree that the coat shows.\nreflectedLight.indirectSpecular *= mix(.7, 1., smoothstep(0., .3, bright)) * mix(1., .9, smoothstep(.35, .8, vUp)); { float deep1 = pow(clamp(vShade, 0., 1.), .5); vec3 dusk = mix(vec3(.72, .56, .36), vec3(1.), deep1); reflectedLight.indirectDiffuse *= mix(vec3(1.), .66 * (.78 + .3 * vUp) * mix(vec3(deep1), dusk, hue) * mix(vec3(1.), vec3(1.04, .93, .8), hue), loud); reflectedLight.indirectSpecular *= mix(.12, 1., saturate(gMetal * 2.)); reflectedLight.indirectDiffuse *= mix(vec3(1.), vec3(.93, 1., 1.09), loud * (1. - hue)); clearcoatSpecularIndirect *= 1. + .5 * loud; } { float give = smoothstep(.05, .4, max(bright, pig.r * .6)); reflectedLight.directSpecular *= mix(.34, .24, give); reflectedLight.directDiffuse *= mix(2.2, .45, give); } clearcoatSpecularDirect = min(clearcoatSpecularDirect * .3, vec3(5.));',
    plain: 'diffuseColor.rgb = uCoat.z > .5 ? texture2D(tSkin, vPic).rgb : uBase * 1.6;',
  })
  m.dress = (k) => {
    if (k.base !== undefined) u.uBase.value.copy(k.base instanceof THREE.Color ? k.base : toColor(k.base))
    if (k.flake !== undefined) u.uCoat.value.x = k.flake; if (k.coat !== undefined) u.uCoat.value.y = k.coat
    if (k.skin !== undefined) { u.tSkin.value = k.skin; u.uCoat.value.z = k.skin ? 1 : 0 }
    if (k.mark !== undefined) { u.tMark.value = k.mark; u.uMark.value.forEach((v, i) => { const x = k.mark ? k.marks?.[i] : null; if (x) v.copy(x); else v.set(-9, -9, 0, 0) }) }
    m.userData.albedo = u.uBase.value
  }
  m.dress(o); return m
}

// ---- Carbon -----------------------------------------------------------------

export interface CarbonOptions extends Common { /** 0 dry and satin, 1 under lacquer. */ gloss?: number; /** Width of a tow in metres. */ tow?: number; /** Weave along the uv of the shape, in metres. Without it, it lies on the shape from the nearest of three sides. */ uv?: boolean; /** Darker or brighter, 1 is bare carbon. */ tone?: number }
/** Woven carbon, two over and two under. Every tow shines like a brush: across its hairs, never along. So the weave turns with the eye. */
export function carbon(o: CarbonOptions = {}): THREE.MeshPhysicalMaterial {
  const u = { uGloss: { value: o.gloss ?? 0.35 }, uTow: { value: o.tow ?? 0.0032 }, uTone: { value: o.tone ?? 1 } }
  const m = build(new THREE.MeshPhysicalMaterial({ clearcoat: 1 }), o, {
    key: `carbon${o.uv ? 'uv' : ''}`, uniforms: u,
    head: /* glsl */ `
      float gTwill = 1.;
      #define WEAVE
      #define GREY_SKY
      uniform float uGloss, uTow, uTone; float gWarp = .5; vec3 wT = vec3(1., 0., 0.), wB = vec3(0., 1., 0.), oT, oB; vec2 gTilt = vec2(0.);`,
    color: /* glsl */ `
      {
        vec3 a = abs(vObjN), n0 = normalize(vObjN);
        ${o.uv ? `vec2 q = vPic; vec3 sx = dFdx(vObj), sy = dFdy(vObj); vec2 qx = dFdx(q), qy = dFdy(q); float det = qx.x * qy.y - qx.y * qy.x; oT = (sx * qy.y - sy * qx.y) * sign(det); oB = (sy * qx.x - sx * qy.x) * sign(det); if (dot(oT, oT) < 1e-20) { oT = vec3(1., 0., 0.); oB = vec3(0., 1., 0.); }`
      : `vec2 q; if (a.y > a.x && a.y > a.z) { q = vObj.xz; oT = vec3(1., 0., 0.); oB = vec3(0., 0., 1.); } else if (a.x > a.z) { q = vObj.zy; oT = vec3(0., 0., 1.); oB = vec3(0., 1., 0.); } else { q = vObj.xy; oT = vec3(1., 0., 0.); oB = vec3(0., 1., 0.); }`}
        oT -= n0 * dot(oT, n0); if (dot(oT, oT) < 1e-12 || !(dot(oT, oT) < 1e12)) oT = abs(n0.x) < .8 ? vec3(1., 0., 0.) - n0 * n0.x : vec3(0., 0., 1.) - n0 * n0.z; oT = normalize(oT); oB -= n0 * dot(oB, n0); oB = dot(oB, oB) < 1e-12 || !(dot(oB, oB) < 1e12) ? cross(n0, oT) : normalize(oB);
        vec2 g = q / uTow, w = fwidth(g), c = floor(g), f = fract(g); float px = max(w.x, w.y), near = 1. - smoothstep(.22, .65, px);
        // Two over, two under, one further in every row.
        float k = mod(c.x + c.y, 4.), warp = k < 2. ? 1. : 0.;
        // Edge of a tow: across it is round, along it dives under the next one.
        float across = warp > .5 ? f.x : f.y, run = warp > .5 ? (mod(c.y + c.x, 2.) + f.y) * .5 : (mod(c.x + c.y, 2.) + f.x) * .5;
        float gap = smoothstep(.0, .16 + px, across) * smoothstep(1., .84 - px, across), ends = smoothstep(0., .14, run) * smoothstep(1., .86, run), hair = pNoise(vec3(across * 9., run * .6 + c.x * 3.1, c.y * 1.7));
        gWarp = mix(.5, .22 + .56 * warp, near); vec2 bow = vec2((across - .5) * .5, (run - .5) * .34); gTilt = (warp > .5 ? bow : bow.yx) * near;
        diffuseColor.rgb = vec3(.0052, .0054, .0057) * uTone * mix(.95, .85 + .15 * gap * ends, near); gMetal = 0.; gRough = .5; gCoat = 1.; gCoatRough = mix(.17, .05, uGloss);
        gDust = dust(); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.19, .16, .12), gDust * .9); gCoat *= 1. - gDust * .9; gRough = mix(gRough, .95, gDust); gGlow = vec3(0.);
        // Where a tow is thinner than a dot the eye still sees the diagonal of the twill: ribs of four tows, weaker and weaker.
        vec2 g2 = q / (uTow * 2.6); float px2 = max(w.x, w.y) / 2.6, far1 = (1. - near) * (1. - smoothstep(.28, .85, px2)), rib = fract((g2.x + g2.y) * .5), lay = smoothstep(.0, .2 + px2, rib) * smoothstep(1., .55 - px2 * .5, rib), row = floor((g2.x + g2.y) * .5), step1 = (g2.x - g2.y) * .42 + row * .5; lay = mix(lay, lay * mix(.55, 1.25, pHash(vec3(row, floor(step1), 3.)).x) * smoothstep(.0, .3, min(fract(step1), 1. - fract(step1)) + px2 * .4), .8); gWarp = mix(gWarp, .4 + .2 * lay, far1); gTilt += (vec2(.5) * (rib - .45)) * .12 * far1; diffuseColor.rgb *= mix(1., .88 + .24 * lay, far1); float twill = mix(1., .8 + .4 * lay, far1); gTwill = mix(mix(1., .85 + .36 * lay, far1), .7 + .45 * gap * ends, near);
        gHair = twill * mix(.8, (.62 + .5 * hair) * (.8 + .2 * gap * ends), near) * uTone;
      }`,
    relief: /* glsl */ `
      normal = normalize(normal + vTurn * (oT * gTilt.x + oB * gTilt.y) * .6 * (1. - gDust));
      wT = normalize(transformDirectionByInverseViewMatrix(vTurn * oT, viewMatrix)); wB = normalize(transformDirectionByInverseViewMatrix(vTurn * oB, viewMatrix));`,
    // The coat follows the cloth a little: so the weave is seen where something bright lies in it, and nowhere else.
    coat: 'clearcoatNormal = normalize(clearcoatNormal + vTurn * (oT * gTilt.x + oB * gTilt.y) * .3 * (1. - gDust) + vTurn * vec3(vObj.x * .55, (vObj.y - .5) * .75, 0.) * smoothstep(-1.4, -1.75, vObj.z)); // No plate is flat to the hair: light runs across it instead of filling it.',
    // The hairs in the sun, and what they take from around.
    last: /* glsl */ `
      {
        vec3 H = normalize(sunTo + geometryViewDir), T = normalize(vTurn * oT), B = normalize(vTurn * oB); float th = dot(T, H) + gTilt.y * .5, bh = dot(B, H) + gTilt.x * .5, nl = max(dot(nonPerturbedNormal, sunTo), 0.);
        float alongB = exp(-bh * bh / .02) * exp(-th * th / .25), alongT = exp(-th * th / .02) * exp(-bh * bh / .25);
        clearcoatSpecularDirect = min(clearcoatSpecularDirect * mix(.03, 1., uGloss * uGloss), vec3(gMean * .06)); reflectedLight.directSpecular *= .07; reflectedLight.directDiffuse *= .15; clearcoatSpecularIndirect *= gTwill; reflectedLight.directSpecular += sunIn * nl * mix(alongT, alongB, gWarp) * .0002 * gHair * (1. - gDust); reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(gMean * .07));
        reflectedLight.indirectSpecular = radiance * (.02 + .05 * pow(1. - saturate(dot(nonPerturbedNormal, geometryViewDir)), 5.) + gLow * .03) * gHair * (1. - gDust); reflectedLight.indirectDiffuse *= .5; { float lipLow = mix(1., .5, smoothstep(.24, .18, vObj.y) * smoothstep(.3, .8, vObjN.y)); reflectedLight.indirectDiffuse *= lipLow; reflectedLight.indirectSpecular *= lipLow; clearcoatSpecularIndirect *= lipLow; } reflectedLight.indirectDiffuse += gRoad * mix(.085, .55, smoothstep(.6, .67, vObj.y) * smoothstep(.95, .85, vObj.y) * smoothstep(-1.8, -1.95, vObj.z));
        { const vec3 W = vec3(1.06, 1., .9); reflectedLight.indirectDiffuse *= W; reflectedLight.indirectSpecular *= W; clearcoatSpecularIndirect *= W; }
      }`,
    plain: 'diffuseColor.rgb = vec3(.02);',
  })
  const own = m.onBeforeCompile
  m.onBeforeCompile = (s, r) => { own.call(m, s, r); s.fragmentShader = s.fragmentShader.replace('float gWarp = .5;', 'float gWarp = .5, gHair = 1.;') }
  m.userData.albedo = new THREE.Color(0.013, 0.013, 0.014)
  return m
}

// ---- Glass ------------------------------------------------------------------

/** Dark glass: it shows the seats where the eye looks straight through it and the coast where it does not. */
export function glass(o: Common & { /** Share of light it swallows. */ tint?: number } = {}): THREE.MeshStandardMaterial {
  const m = build(new THREE.MeshStandardMaterial({ transparent: true, premultipliedAlpha: true, side: THREE.DoubleSide, // Colour is laid over what is behind; the sums of alpha only tell the lens that no contact shadow belongs behind a pane, where it would tear holes.
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor }), o, {
    key: 'glass', uniforms: { uTint: { value: o.tint ?? 0.68 } }, head: '#undef CALM\n#define CALM(c) grey(c)\n#undef WET_BY\n#define WET_BY(c) pane(c, mean, nv)\nuniform float uTint;',
    color: 'diffuseColor.rgb = vec3(.2, .165, .12); gRough = .012; gMetal = 0.; gDust = dust() * .55; gRough += gDust * .4;',
    plain: 'diffuseColor.rgb = vec3(.02, .023, .026);',
  }), own = m.onBeforeCompile
  m.onBeforeCompile = (s, r) => {
    own.call(m, s, r)
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
      { float nv = saturate(dot(geometryNormal, geometryViewDir)), f = pow(1. - nv, 5.), screen = smoothstep(.12, .35, abs(vObjN.z)), tint = mix(uTint * .74, .3, screen), a = clamp(max(mix(tint, 1., f), gDust), 0., 1.);
        // Light is thrown back at the outer and once more at the inner side.
        gl_FragColor = vec4(totalSpecular * 1.05 + totalDiffuse * gDust + vec3(.0005, .0006, .0005) * irradiance, a);
        // The far pane, seen from inside: only its tint.
        if (!gl_FrontFacing) gl_FragColor = vec4(vec3(.004) * irradiance, max(mix(.86, .07, screen), gDust)); }`)
      .replace('#include <fog_fragment>', '#ifdef USE_FOG\n{ float f = rlFog(vRlRay); gl_FragColor.rgb = mix(gl_FragColor.rgb, rlHaze(normalize(vRlRay)) * gl_FragColor.a, f); }\n#endif')
      .replace('#include <premultiplied_alpha_fragment>', '')
  }
  return m
}

// ---- The rest ---------------------------------------------------------------

type Look = { color: readonly [number, number, number]; rough: number; metal: number; coat?: number; coatRough?: number; bump?: number; grain?: number }
/** A plain skin without a picture. */
function skinOf(key: string, l: Look, o: Common = {}, extra: Partial<Parts> = {}) {
  const base = l.coat ? new THREE.MeshPhysicalMaterial({ clearcoat: l.coat }) : new THREE.MeshStandardMaterial(), u = { uTint: { value: new THREE.Color(...l.color) }, uLook: { value: new THREE.Vector4(l.rough, l.metal, l.coat ?? 0, l.coatRough ?? 0.1) }, uFine: { value: new THREE.Vector2(l.bump ?? 0, l.grain ?? 400) } }
  const m = build(base, o, {
    key: `skin${l.coat ? 'coat' : ''}${key}`, uniforms: { ...u, ...extra.uniforms }, head: `uniform vec3 uTint; uniform vec4 uLook; uniform vec2 uFine;\n${extra.head ?? ''}`,
    color: `diffuseColor.rgb = uTint; gRough = uLook.x; gMetal = uLook.y; gCoat = uLook.z; gCoatRough = uLook.w; float px = max(length(dFdx(vObj)), length(dFdy(vObj)));\n${extra.color ?? ''}
      gDust = dust(); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.19, .158, .115), gDust); gMetal *= 1. - gDust; gRough = mix(gRough, .95, gDust); gCoat *= 1. - gDust;`,
    relief: `if (uFine.x > 0.) { float near = 1. - smoothstep(.2, .7, px * uFine.y); if (near > 0.) { vec3 q = vObj * uFine.y; normal = normalize(normal + vTurn * (vec3(pNoise(q), pNoise(q + 31.), pNoise(q + 67.)) - .5) * uFine.x * near); } }\n${extra.relief ?? ''}`,
    last: extra.last, plain: 'diffuseColor.rgb = uTint;',
  })
  m.userData.albedo = u.uTint.value; return m
}
const picture = (t: THREE.Texture | null | undefined, repeat = true) => { if (t && repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true } return { value: t ?? null } }

const BRONZE = [0.094, 0.068, 0.045] as const
/** Forged wheels in satin bronze: fine shot blasting, a thin satin lacquer over it. */
export const forged = (o: Common & { color?: readonly [number, number, number]; /** Turned faces shine more than flanks. */ rough?: number } = {}) => skinOf('forged', { color: o.color ?? BRONZE, rough: o.rough ?? 0.28, metal: 1, coat: 0.25, coatRough: 0.12, bump: 0.1, grain: 1500 }, o, {
  // The bowl of a wheel bends each spoke: near the hub it looks inward, at the lip outward, so sky and road run along it.
  relief: '\n#define EDGE_LOW .7\n#ifdef RIG\n{ float r = length(vObj.yz), f = smoothstep(.7, .9, abs(vObjN.x)); normal = normalize(normal + vTurn * vec3(0., vObj.yz / max(r, .01)) * mix(-.3, .26, smoothstep(.07, .27, r)) * f); }\n#endif\n',
  last: '\n#ifdef RIG\n{ float in1 = smoothstep(-.1, -.7, dot(normalize(vObjN.yz + 1e-5), normalize(vObj.yz + 1e-5)) * step(.3, length(vObjN.yz))) * smoothstep(.15, .2, length(vObj.yz)), r = length(vObj.yz), ax = abs(vObjN.x), well = uRoll.x * mix(1., .75, smoothstep(.28, .29, r)), line = smoothstep(.2, .42, ax) * smoothstep(.94, .84, ax) * step(r, .286) * smoothstep(.05, .1, r) * mix(1., .35, smoothstep(.12, .6, fwidth(ax))), cone = 1. - .6 * uRoll.x * smoothstep(.13, .09, r), flank = 1. - smoothstep(.25, .6, ax); float k = mix(1., .3, max(well, in1 * .9)) * mix(.38, 1., smoothstep(.05, .25, r)) * mix(1., .3, flank * (1. - in1)) * cone; { float dish = smoothstep(.75, .95, abs(dot(normalize(vObjN.yz + 1e-5), normalize(vObj.yz + 1e-5)))) * smoothstep(.95, .87, ax) * smoothstep(.2, .24, r), kd; float d1 = fract(vObj.x / .042), groove = smoothstep(.0, .07, d1) * smoothstep(1., .93, d1); kd = mix(1., .62 * mix(.35, 1., groove) * (.7 + .6 * smoothstep(.2, .8, d1)), smoothstep(.45, .2, ax)) * mix(.62, 1., smoothstep(.285, .291, r)); k *= mix(mix(mix(2.3, 2.9, line), 1., smoothstep(.283, .289, r)), kd, dish); } { float l0 = dot(reflectedLight.indirectSpecular, vec3(.3, .6, .1)), l = l0 / gMean; reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, l0 * vec3(1.9, .84, .34), .75) * (1.6 + 13. * line) / (1. + l * mix(2.2, .9, line)); } clearcoatSpecularIndirect *= vec3(.5, .42, .33); reflectedLight.directSpecular *= k; reflectedLight.indirectSpecular *= k; reflectedLight.indirectDiffuse *= k;\n#ifdef USE_CLEARCOAT\nclearcoatSpecularDirect *= k; clearcoatSpecularIndirect *= k;\n#endif\n}\n#endif\n' })
/** Tyres. tread: normals in rgb, darkness of the cuts in a, over uv. */
export function rubber(o: Common & { tread?: THREE.Texture | null } = {}) {
  return skinOf(o.tread ? 'tyre' : 'rubber', { color: [0.0135, 0.0135, 0.0135], rough: 0.6, metal: 0, bump: 0.12, grain: 900 }, o, o.tread ? {
    uniforms: { tTread: picture(o.tread) }, head: 'uniform sampler2D tTread; float gCut = 1.;',
    color: '\n#ifdef RIG\nfloat still = 1. - uRoll.x;\n#else\nconst float still = 1.;\n#endif\nvec4 tread = texture2D(tTread, vPic); if (still < 1.) { vec4 run = vec4(0.); for (int i = 0; i < 6; i++) run += texture2D(tTread, vPic + vec2(float(i) / 6., 0.)) / 6.; tread = mix(run, tread, still); } gCut = tread.a; diffuseColor.rgb *= mix(.25, 1., gCut) * (.85 + .3 * pNoise(vObj * 60.)); gRough = mix(.95, .6, gCut);\n#ifdef RIG\n{ float v = max(vPic.y, 1. - vPic.y), u = mod(vPic.x, 18.); float in1 = step(v, .934) * step(.872, v) * step(2., u) * step(u, 8.6), in2 = step(v, .93) * step(.9, v) * step(11., u) * step(u, 15.8); if (in1 + in2 > 0.) { vec2 q = in1 > 0. ? vec2((u - 2.) * 1.2121, (v - .872) / .062) : vec2((u - 11.) * 2.5, (v - .9) / .03); float c = floor(q.x), h = fract(sin(c * 12.99 + in2 * 5.) * 43758.5), k = fract(sin(c * 78.23 + 3.) * 9631.7); vec2 f = vec2(fract(q.x), q.y), e = vec2(smoothstep(.10, .14, f.x) * smoothstep(.86, .82, f.x), 1.); float l = max(max(step(f.x, .3), h > .35 ? step(.66, f.x) : 0.), max(max(k > .3 ? step(.8, f.y) : 0., h < .7 ? step(f.y, .2) : 0.), k < .65 ? step(abs(f.y - .5), .1) : 0.)) * e.x; if (h > .93) l = 0.; float fine = 1. - smoothstep(.0012, .004, px); diffuseColor.rgb *= 1. + 1.5 * l * fine * still; gRough = mix(gRough, .42, l * fine * still); } }\n#endif\n',
    relief: /* glsl */ `{ vec2 t = tread.xy * 2. - 1.; vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition); vec2 qx = dFdx(vPic), qy = dFdy(vPic); vec3 a = cross(sy, normal), b = cross(normal, sx), T = a * qx.x + b * qy.x, B = a * qx.y + b * qy.y; float k = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20)); normal = normalize(normal + (T * t.x + B * t.y) * k * faceDirection); }`,
    last: 'reflectedLight.directSpecular *= .16 * gCut; reflectedLight.directDiffuse *= .4; reflectedLight.indirectDiffuse *= mix(.35, 1., gCut); reflectedLight.indirectSpecular *= .7 * mix(.2, 1., gCut);',
  } : { last: 'reflectedLight.directSpecular *= .1; reflectedLight.indirectSpecular *= .3;' })
}
/** The band that the pads touch glows from dull red to orange. */
const DISC_HEAT = `
#ifdef RIG
{ float hot = vWhich > .5 ? uHeat.y : uHeat.x, r = length(vObj.yz), band = smoothstep(.105, .135, r) * smoothstep(.212, .19, r); hot *= band * (.9 + .1 * pNoise(vObj * 40.)); gGlow += (vec3(1.3, .15, .012) * hot * hot * hot + vec3(.7, .28, .05) * pow(hot, 7.)) * mix(.35, 1., smoothstep(.13, .2, r)); }
#endif`
/** Carbon ceramic brake disc: grey, ground in circles, so that the light stands on it as two fans. fibres: a grey picture laid flat over the disc, or none. Axis along x. */
export function disc(o: Common & { fibres?: THREE.Texture | null } = {}) {
  return skinOf(`disc${o.fibres ? 'f' : ''}`, { color: [0.047, 0.05, 0.054], rough: 0.36, metal: 0.45 }, o, {
    uniforms: o.fibres ? { tFibre: picture(o.fibres) } : {}, head: o.fibres ? 'uniform sampler2D tFibre;' : '',
    color: (o.fibres ? 'float fib = texture2D(tFibre, vObj.zy * 6.).r; diffuseColor.rgb *= .45 + fib * .9; gRough = mix(.5, .32, fib);' : 'diffuseColor.rgb *= .85 + .3 * pNoise(vObj * vec3(1., 90., 90.));') + `
#ifdef RIG
float drill = uRoll.x * smoothstep(.97, .85, abs(vObjN.x)) * step(length(vObj.yz), .215) * step(.11, length(vObj.yz)); gLift = drill * .55; { // Holes that turn are rings.
  float r = length(vObj.yz) / (vWhich > .5 ? 1. : 1.), ring = cos((r - .1335) / .0145 * 6.2832) * .5 + .5; diffuseColor.rgb *= 1. - .22 * uRoll.x * ring * ring * smoothstep(.125, .135, r) * smoothstep(.2, .19, r); }
#endif` + DISC_HEAT,
    last: 'reflectedLight.directDiffuse *= .5; reflectedLight.directSpecular *= .35;\n#ifdef RIG\n{ float k = mix(1., .2, uRoll.x); reflectedLight.directDiffuse *= k; reflectedLight.directSpecular *= k; reflectedLight.indirectDiffuse *= k; reflectedLight.indirectSpecular *= k; }\n#endif\n',
    // Rings of the grinding stone.
    relief: '{ float r = length(vObj.yz), near = 1. - smoothstep(.0006, .002, px); normal = normalize(normal + vTurn * vec3(0., vObj.yz / max(r, .01)) * (pNoise(vec3(r * 1400., 1., 2.)) - .5) * .22 * near * smoothstep(.5, .9, abs(vObjN.x)));\n#ifdef RIG\nnormal = normalize(mix(normal, vTurn * vec3(vObjN.x < 0. ? -1. : 1., 0., 0.), drill));\n#endif\n}',
  })
}

export type LampKind = 'head' | 'tail'
export interface Lamp extends THREE.MeshPhysicalMaterial { /** Brightness: 0 off, 0.4 lit by day, 1 full beam or brakes. */ power: number }
/** A bar of light behind a clear cover. Off, it is milky white or dark red. */
export function lamp(o: Common & { kind?: LampKind; power?: number } = {}): Lamp {
  const tail = o.kind === 'tail', u = { uPower: { value: o.power ?? 0.4 }, uHue: { value: tail ? new THREE.Vector3(1, 0.004, 0.002) : new THREE.Vector3(1, 0.97, 0.92) }, uDay: { get value() { return 0.35 + 0.65 * evening.day }, set value(_: number) { /* belongs to the sky */ } } }
  const m = skinOf(tail ? 'lamp-red' : 'lamp', { color: tail ? [0.16, 0.004, 0.004] : [0.55, 0.56, 0.57], rough: 0.3, metal: 0, coat: 1, coatRough: 0.05 }, o, {
    uniforms: u, head: 'uniform float uPower, uDay; uniform vec3 uHue;',
    // The bar is brightest where it is looked into, its edges fall off.
    color: `float into = saturate(dot(normalize(vNormal), normalize(vViewPosition))), side = abs(vPic.y), bite = smoothstep(.55, 1., uPower), ribs = mix(.82, .7 + .3 * cos(vPic.x * 1047.), 1. - smoothstep(.15, .5, px * 166.)), glow = mix(1., ${tail ? '.1' : '.3'}, smoothstep(${tail ? '.3, .85' : '.1, 1.'}, side)) * mix(.5, 1., into) * ribs * (.72 + .28 * smoothstep(.0, .03, vPic.x))${tail ? '' : ' * smoothstep(.78, .62, side)'}, core = smoothstep(.5, .12, side) * ribs;
      gGlow = uHue * uPower * uDay * glow * ${tail ? '.8 * (1. + 2.4 * bite) + vec3(1., .085, .045) * core * uDay * uPower * (1.6 + 5. * bite)' : '8.'};`,
  }) as unknown as Lamp
  Object.defineProperty(m, 'power', { get: () => u.uPower.value, set: (v: number) => { u.uPower.value = v } })
  return m
}

// ---- Skins of a whole car ---------------------------------------------------

/**
 * Plain skins of small parts, all in one draw call. Order: KINDS of scripts/hero/make.ts.
 * Colour, roughness, metal, bumps, grain (1/m), share of the shine that is left; more than 1 are the cut edges of plates, which can be seen in the shade and do not glare in the sun.
 */
const TRIM: readonly (readonly [string, readonly [number, number, number], number, number, number, number, number])[] = [
  ['dark', [0.006, 0.006, 0.0063], 0.76, 0, 0.12, 700, 0.35], ['rubber', [0.0055, 0.0055, 0.0056], 0.8, 0, 0.16, 900, 0.22], ['steel', [0.2, 0.185, 0.165], 0.34, 0.85, 0, 400, 1], ['caliper', [0.012, 0.012, 0.0125], 0.4, 0.4, 0, 400, 1],
  ['leather', [0.052, 0.044, 0.036], 0.5, 0, 0.3, 650, 0.8], ['mesh', [0.01, 0.01, 0.0105], 0.6, 0.2, 0.3, 160, 0.8], ['exhaust', [0.1, 0.083, 0.066], 0.27, 1, 0, 400, 1], ['edge', [0.03, 0.028, 0.025], 0.3, 0, 0.1, 500, 1.3],
  ['mirror', [0.3, 0.31, 0.32], 0.04, 1, 0, 400, 0.6], ['suit', [0.05, 0.052, 0.056], 0.8, 0, 0.3, 500, 0.5], ['screen', [0.004, 0.0042, 0.0044], 0.05, 0, 0, 400, 1], ['bronze', [0.06, 0.038, 0.023], 0.4, 1, 0.08, 1200, 0.8], ['carbon', [0.012, 0.012, 0.0125], 0.45, 0, 0, 400, .5], ['helmet', [0.028, 0.027, 0.026], 0.22, 0, 0, 400, 1],
]
/** All of them as one material. Needs a rig, whose corners carry the kind. */
export function trim(o: Common = {}): THREE.MeshStandardMaterial {
  const a = { value: TRIM.map((t) => new THREE.Vector4(...t[1], t[2])) }, b = { value: TRIM.map((t) => new THREE.Vector4(...t.slice(3) as [number, number, number, number])) }, n = TRIM.length
  return build(new THREE.MeshStandardMaterial(), o, {
    key: 'trim', uniforms: { uTrimA: a, uTrimB: b }, vertHead: `\nuniform vec4 uTrimA[${n}], uTrimB[${n}]; flat varying vec4 vTrimA, vTrimB; flat varying float vKind;`, vert: '\n{ int kind = int(aRig.y + .5); vKind = float(kind); vTrimA = uTrimA[kind]; vTrimB = uTrimB[kind]; }', head: `#define GREY_SKY
#define TRIM
flat varying vec4 vTrimA, vTrimB; flat varying float vKind; float gWire = 1.;
// Gloss black slats lie almost flat under the sky: held back, or they are white bars.
vec3 slat(vec3 c, float mean){ if (vTrimB.x > .5) return c; float l = dot(c, vec3(.3, .6, .1)) / max(mean, 1e-5); return c * mix(.34, 1., smoothstep(.6, 2., l)) / (1. + max(l - 1.2, 0.) * .8); }
#undef CALM
#define CALM(c) grey(c)
#undef WET_BY
#define WET_BY(c) slat(c, mean)`,
    color: `diffuseColor.rgb = vTrimA.rgb; gRough = vTrimA.a; gMetal = vTrimB.x; float px = max(length(dFdx(vObj)), length(dFdy(vObj)));
      if (vKind == 5.) { // Honeycomb of 12 mm, with depth behind it.
        vec3 a = abs(vObjN); vec2 q = (a.z > .5 ? vObj.xy : a.x > .5 ? vObj.zy : vObj.xz) / .012, s = vec2(1., 1.7320508), h1 = mod(q, s) - s * .5, h2 = mod(q - s * .5, s) - s * .5, h = abs(dot(h1, h1) < dot(h2, h2) ? h1 : h2); float w = px / .012;
        gWire = mix(.25, smoothstep(.40 - w * .5, .44 + w * .5, max(dot(h, vec2(.5, .8660254)), h.x)), 1. - smoothstep(.3, .9, w)); diffuseColor.rgb *= mix(.05, 2.2, gWire); }
      if (vKind == 6. && vObj.z < -1.7) { // The last centimetres of the pipes are burnt: straw, brown, blue.
        float e = vObj.z - (vObj.y - .503) * .4, k = smoothstep(-1.88, -1.935, e), b = smoothstep(-1.915, -1.945, e); diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.10, .058, .03), vec3(.05, .052, .075), b), k * .75); }
      if (abs(vObj.z) < 1.2 && abs(vObj.x) < .8 && vObj.y > .3 && (vKind == 4. || vKind == 9. || vKind == 11. || vKind == 12. || vKind == 13.)) { gLift = .3 + .55 * smoothstep(.45, .95, vObj.y); // The panes swallow light on its way in and on its way out: what sits behind them gets some of it back.
        if (vKind == 13.) { float w = abs(vObj.x - .315); diffuseColor.rgb = mix(vec3(.016), vec3(.17, .16, .14), smoothstep(.034, .031, w) * smoothstep(.012, .015, w)); } }
      gDust = dust(); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.19, .158, .115), gDust); gMetal *= 1. - gDust; gRough = mix(gRough, .95, gDust);`,
    relief: 'if (vTrimB.y > 0.) { float near = 1. - smoothstep(.2, .7, px * vTrimB.z); if (near > 0.) { vec3 q = vObj * vTrimB.z; normal = normalize(normal + vTurn * (vec3(pNoise(q), pNoise(q + 31.), pNoise(q + 67.)) - .5) * vTrimB.y * near); } }',
    last: 'reflectedLight.indirectDiffuse *= gWire; reflectedLight.indirectSpecular *= gWire; reflectedLight.directSpecular *= gWire; reflectedLight.indirectDiffuse += gRoad * .02; if (gLift > .1) { reflectedLight.indirectDiffuse *= 1.7; reflectedLight.indirectSpecular *= 1.7; } { vec3 W = vec3(1.06, 1., .87) * (vKind == 0. ? mix(1., .4, smoothstep(-1.5, -1.65, vObj.z)) : 1.); reflectedLight.indirectDiffuse *= W; reflectedLight.indirectSpecular *= W; } reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(gMean * (vKind == 6. ? 2.2 : 6.))); if (vTrimB.w > 1.) { reflectedLight.indirectDiffuse += vec3(1.08, .88, .7) * gMean * .03 * mix(.5, 1., vShade); reflectedLight.indirectSpecular *= vec3(1.05, .86, .68); reflectedLight.directDiffuse *= .4; reflectedLight.directSpecular *= .5; } else { reflectedLight.directSpecular *= vTrimB.w * vTrimB.w * vTrimB.w; reflectedLight.indirectSpecular *= vTrimB.w; }', plain: 'diffuseColor.rgb = vTrimA.rgb;',
  })
}
/** Spokes that turn faster than a shutter: a dish with the share of time that metal is in front. map: tone and share at some speed, tone and share when it is an even veil. */
export function veil(map: THREE.Texture, o: Common = {}): THREE.MeshPhysicalMaterial {
  return build(new THREE.MeshPhysicalMaterial({ clearcoat: 0.55, transparent: true, depthWrite: false }), o, {
    key: 'veil', uniforms: { tVeil: { value: map } }, head: 'uniform sampler2D tVeil;',
    color: `{ vec4 v = texture2D(tVeil, vPic); float tone = mix(v.x, v.z, uRoll.y); diffuseColor = vec4(vec3(.042, .031, .022) * tone * tone, mix(v.y, v.w, uRoll.y) * uRoll.x * .42); if (diffuseColor.a < .004) discard; gRough = .45; gMetal = 1.; gCoat = .2 * tone; gCoatRough = .25;
      gDust = dust(); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.19, .158, .115), gDust); gMetal *= 1. - gDust; gRough = mix(gRough, .95, gDust); gCoat *= 1. - gDust; }`,
    plain: 'diffuseColor = vec4(.3, .2, .12, .5 * uRoll.x);',
  })
}
/** The skins of a car that is one shape, one draw call each, by the names in its file. */
export interface Outfit extends Record<string, THREE.Material> { paint: CarPaint; accent: CarPaint; 'lamp-head': Lamp; 'lamp-tail': Lamp }
export function outfit(o: { wear: Wear; rig: Rig; tread: THREE.Texture | null; fibres: THREE.Texture | null; veil: THREE.Texture }): Outfit {
  const k = { wear: o.wear, rig: o.rig }
  return {
    // Seen from behind it is black: where two panels meet at a hair's breadth, nobody looks through the car.
    paint: carPaint({ ...k, double: true }), accent: carPaint({ ...k, base: new THREE.Color(0.007, 0.095, 0.022), flake: 0.8 }), carbon: carbon({ ...k, uv: true, double: true }), trim: trim(k), tyre: rubber({ ...k, tread: o.tread }), bronze: forged(k), disc: disc({ ...k, fibres: o.fibres }),
    'lamp-head': lamp({ ...k, kind: 'head' }), 'lamp-tail': lamp({ ...k, kind: 'tail' }), blur: veil(o.veil, k), glass: glass(k),
  }
}

/** Names of the materials in the workshop of the hero cars. */
export type SkinName = 'paint' | 'carbon' | 'accent' | 'glass' | 'dark' | 'rubber' | 'bronze' | 'steel' | 'disc' | 'caliper' | 'leather' | 'mesh' | 'lamp-head' | 'lamp-tail' | 'exhaust'
export interface Wardrobe extends Record<SkinName, THREE.Material> { paint: CarPaint; accent: CarPaint; 'lamp-head': Lamp; 'lamp-tail': Lamp }
/** All skins of one car. The programs are shared between cars, only the values are their own. */
export function wardrobe(o: Common & { tread?: THREE.Texture | null; fibres?: THREE.Texture | null } = {}): Wardrobe {
  const w = o.wear ?? wear(), k = { wear: w }
  return {
    paint: carPaint(k), accent: carPaint({ ...k, base: new THREE.Color(0.012, 0.17, 0.035), flake: 0.8 }), carbon: carbon(k), glass: glass(k), rubber: rubber({ ...k, tread: o.tread }), bronze: forged(k), disc: disc({ ...k, fibres: o.fibres }),
    'lamp-head': lamp({ ...k, kind: 'head' }), 'lamp-tail': lamp({ ...k, kind: 'tail' }),
    dark: skinOf('', { color: [0.008, 0.008, 0.0085], rough: 0.72, metal: 0, bump: 0.12, grain: 700 }, k), steel: skinOf('', { color: [0.2, 0.185, 0.165], rough: 0.34, metal: 0.85 }, k),
    caliper: skinOf('', { color: [0.045, 0.045, 0.047], rough: 0.42, metal: 0.6 }, k), leather: skinOf('', { color: [0.021, 0.02, 0.0195], rough: 0.62, metal: 0, bump: 0.3, grain: 650 }, k),
    mesh: skinOf('', { color: [0.01, 0.01, 0.0105], rough: 0.6, metal: 0.2 }, { ...k, double: true }), exhaust: skinOf('', { color: [0.3, 0.25, 0.2], rough: 0.3, metal: 1 }, k),
  }
}
/** Gives a shape what these skins need: the darkness, and places for a picture. */
export function geometryOf(p: { positions: Float32Array; normals: Float32Array; uvs?: Float32Array; shade?: Float32Array; index: Uint32Array } | THREE.BufferGeometry): THREE.BufferGeometry {
  let g: THREE.BufferGeometry
  if (p instanceof THREE.BufferGeometry) g = p
  else { g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p.positions, 3)); g.setAttribute('normal', new THREE.BufferAttribute(p.normals, 3)); if (p.uvs) g.setAttribute('uv', new THREE.BufferAttribute(p.uvs, 2)); if (p.shade) g.setAttribute('shade', new THREE.BufferAttribute(p.shade, 1)); g.setIndex(new THREE.BufferAttribute(p.index, 1)) }
  const n = g.getAttribute('position').count
  if (!g.getAttribute('shade')) g.setAttribute('shade', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1))
  if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2))
  return g
}
