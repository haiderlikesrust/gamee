import * as THREE from 'three'
import { hint } from '../../engine/plain'
import { SHARP_FRAG, sharpUniforms } from './bikelens'
import { warmYellow } from './bikepaint'
import { MIRROR_READ, mirrorUniforms } from './mirror'

// Skins of the rider: leather with everything sewn to it, and the helmet with its visor.
// Shape of the folds, colours and wear come from the pictures in rider.bin; their normals
// are those of the body itself, so they turn with the bones and need no seams. The fine
// grain is made here. Lengths are metres.

/** hips, spine, chest, neck, head, then nine for the left side and nine for the right. */
export const RIDER_BONES = 24
export interface RiderRig {
  bones: { value: THREE.Matrix4[] }
  /** nx, ny, nz, distance to the edge of the yellow. */ shape: { value: THREE.Texture | null }
  /** roughness, tone, grain. */ look: { value: THREE.Texture | null }
  /** Metres for one unit of the pictures, half the reach of the yellow distance. */ size: { value: THREE.Vector2 }
  /** dirt, wet */ wear: { value: THREE.Vector2 }
  /** How far the air has run along him, how hard it pulls. */ wind: { value: THREE.Vector2 }
}
export const riderRig = (): RiderRig => ({ bones: { value: Array.from({ length: RIDER_BONES }, () => new THREE.Matrix4()) }, shape: { value: null }, look: { value: null }, size: { value: new THREE.Vector2(1.9, 0.008) }, wear: { value: new THREE.Vector2() }, wind: { value: new THREE.Vector2() } })

const VERT_PARS = /* glsl */ `
#include <common>
attribute vec4 aBone, aWeight; attribute vec4 aMore; uniform mat4 uBone[${RIDER_BONES}]; uniform vec2 uWind;
varying vec3 vObj, vObjN; varying vec2 vPic; varying float vShade, vSide; varying mat3 vTurn; flat varying int vKind;`
const VERT_NORMAL = /* glsl */ `
#include <beginnormal_vertex>
mat4 J = uBone[int(aBone.x + .5)] * aWeight.x + uBone[int(aBone.y + .5)] * aWeight.y + uBone[int(aBone.z + .5)] * aWeight.z; // Loose leather trembles in the wind: small waves that run to the back, on arms, back and thighs.
float gFlap = 0.; vec3 gN = normal; if (uWind.y > 0. && aMore.z < .002) { float a = uWind.y * (.35 + .65 * sin(position.y * 23. + position.x * 14.)) * smoothstep(.55, .75, position.y), p = position.z * 41. + position.x * 19. + uWind.x; a = max(a, 0.); gFlap = a * .0017 * (sin(p) + .5 * sin(p * 2.3 + 1.7)); gN = normalize(normal - vec3(0., 0., a * .0017 * 41. * (cos(p) + 1.15 * cos(p * 2.3 + 1.7)))); }
objectNormal = mat3(J) * gN; vTurn = normalMatrix * mat3(J);`
const VERT_MAIN = /* glsl */ `
#include <begin_vertex>
vObj = position; vObjN = normal; vPic = uv; vSide = aMore.x > .5 ? -1. : 1.; vShade = aMore.y; vKind = int(aMore.z * 255. + .5); transformed = (J * vec4(position + normal * gFlap, 1.)).xyz;`
const FRAG_PARS = /* glsl */ `
#include <common>
varying vec3 vObj, vObjN; varying vec2 vPic; varying float vShade, vSide; varying mat3 vTurn; flat varying int vKind;
uniform sampler2D tShape, tLook, tGrain; uniform vec2 uSize, uWear; uniform vec3 uBase, uSecond;
float gRough = .5, gCoat = 0., gCoatRough = .04, gF0 = .04, gMean = 1., gPx = 0., gGrain = 0., gOpen = 1.; vec4 gShape; vec3 gLook;
vec3 rHash(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float rNoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  vec4 a = vec4(rHash(i).x, rHash(i + vec3(1,0,0)).x, rHash(i + vec3(0,1,0)).x, rHash(i + vec3(1,1,0)).x), b = vec4(rHash(i + vec3(0,0,1)).x, rHash(i + vec3(1,0,1)).x, rHash(i + vec3(0,1,1)).x, rHash(i + vec3(1,1,1)).x);
  a = mix(a, b, f.z); return mix(mix(a.x, a.y, f.x), mix(a.z, a.w, f.x), f.y); }
${MIRROR_READ}`

const AROUND = /* glsl */ `
#if defined( RE_IndirectDiffuse ) && defined( RE_IndirectSpecular )
{
  vec3 wP = ((vec4(geometryPosition, 1.) - viewMatrix[3]) * viewMatrix).xyz, wV = transformDirectionByInverseViewMatrix(geometryViewDir, viewMatrix), wN = normalize(transformDirectionByInverseViewMatrix(geometryNormal, viewMatrix));
  float open = clamp(vShade, 0., 1.) * gOpen, nv = saturate(dot(nonPerturbedNormal, geometryViewDir)), soft = mix(.06, 1., open), sharp = mix(.05, 1., smoothstep(.0, .6, open + nv * .1));
  if (uMirror.x > .5) {
    gMean = max(dot(mirrorAround(vec3(0., 1., 0.)), vec3(.3, .6, .1)), 1e-5);
    irradiance = (mirrorAround(wN) + gMean * .16 * vec3(1.05, 1., .94) * saturate(.15 - wN.y)) * PI * open;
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
const THIN = /* glsl */ `
{ float curl = length(fwidth(nonPerturbedNormal)), calm = 1. / (1. + curl * curl * 14.), leak = smoothstep(.03, .22, vShade); reflectedLight.directDiffuse *= leak; reflectedLight.directSpecular *= calm * leak; reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(gMean * mix(4., 40., calm)));
#ifdef USE_CLEARCOAT
clearcoatSpecularDirect = min(clearcoatSpecularDirect * mix(.3, 1., calm) * leak, vec3(gMean * mix(12., 160., calm)));
#endif
}`

type Shader = { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }
interface Colours { uBase: { value: THREE.Color }; uSecond: { value: THREE.Color } }
function build<M extends THREE.MeshStandardMaterial>(m: M, j: RiderRig, u: Colours, p: { key: string; color: string; relief: string; coat?: string; last?: string; plain: string }): M {
  m.onBeforeCompile = (s: Shader) => {
    Object.assign(s.uniforms, mirrorUniforms, { uBone: j.bones, tShape: j.shape, tLook: j.look, uSize: j.size, uWear: j.wear, uWind: j.wind, tGrain: { value: grainMap() } }, u)
    s.vertexShader = s.vertexShader.replace('#include <common>', VERT_PARS).replace('#include <beginnormal_vertex>', VERT_NORMAL).replace('#include <begin_vertex>', VERT_MAIN)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', FRAG_PARS)
      .replace('#include <color_fragment>', `gPx = max(length(dFdx(vObj)), length(dFdy(vObj))); gShape = texture2D(tShape, vPic); gLook = texture2D(tLook, vPic).rgb;\n${p.color}\n${hint(p.plain)}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.;')
      .replace('#include <normal_fragment_maps>', p.relief).replace('#include <clearcoat_normal_fragment_maps>', `#ifdef USE_CLEARCOAT\n${p.coat ?? ''}\n#endif`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat = clamp(gCoat, 0., 1.); material.clearcoatF0 = vec3(gF0); material.clearcoatF90 = 1.; material.clearcoatRoughness = clamp(gCoatRough + geometryRoughness, .03, 1.);\n#else\nmaterial.specularColor = vec3(gF0);\n#endif')
      .replace('#include <lights_fragment_begin>', `vec3 sunIn = vec3(0.), sunTo = vec3(0., 1., 0.);\n${THREE.ShaderChunk.lights_fragment_begin.replace('rlSun = reflectedLight', 'sunIn = directLight.color; sunTo = directLight.direction; rlSun = reflectedLight')}`)
      .replace('#include <lights_fragment_maps>', AROUND).replace('#include <aomap_fragment>', THIN + (p.last ?? ''))
      // Alpha tells the lens how much is direct light. He brings his own darkness.
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n#ifdef OPAQUE\ngl_FragColor.a = 1.;\n#endif')
  }
  m.customProgramCacheKey = () => `race-rider-${p.key}`
  return m
}

let grain: THREE.DataTexture | null = null
/** Pores and pebbles of leather, 24 mm wide: slope in r and g, height in b. Cells of 0.8 to 1.6 mm that lean on each other. */
function grainMap(): THREE.DataTexture {
  if (grain) return grain
  const n = 256, c = 19, h = new Float32Array(n * n), rnd = (x: number, y: number, k: number) => { const s = Math.sin((((x % c) + c) % c) * 127.1 + (((y % c) + c) % c) * 311.7 + k * 74.7) * 43758.5453; return s - Math.floor(s) }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i / n) * c, y = (j / n) * c, cx = Math.floor(x), cy = Math.floor(y); let a = 9, b = 9
    for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) { const u = cx + p, v = cy + q, dx = u + 0.12 + rnd(u, v, 1) * 0.76 - x, dy = v + 0.12 + rnd(u, v, 2) * 0.76 - y, d = Math.hypot(dx, dy) * (0.85 + rnd(u, v, 3) * 0.3); if (d < a) { b = a; a = d } else if (d < b) b = d }
    const e = Math.min(1, (b - a) / 0.34); h[j * n + i] = e * (2 - e) * (0.75 + 0.25 * (1 - a))
  }
  const data = new Uint8Array(n * n * 4), at = (i: number, j: number) => h[((j + n) % n) * n + ((i + n) % n)]!
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const o = (j * n + i) * 4; data[o] = 127.5 + (at(i + 1, j) - at(i - 1, j)) * 150; data[o + 1] = 127.5 + (at(i, j + 1) - at(i, j - 1)) * 150; data[o + 2] = at(i, j) * 255; data[o + 3] = 255 }
  grain = new THREE.DataTexture(data, n, n, THREE.RGBAFormat); grain.wrapS = grain.wrapT = THREE.RepeatWrapping; grain.generateMipmaps = true; grain.minFilter = THREE.LinearMipmapLinearFilter; grain.magFilter = THREE.LinearFilter; grain.anisotropy = 8; grain.needsUpdate = true; return grain
}

/** The normal of the picture, turned with the bones; on the right side of him it is the mirrored one. */
const TURN = 'vec3 nPic = gShape.xyz * 2. - 1.; nPic.x *= vSide;'
/** Leather, stretch cloth, hard plates and soles in one: matt to half gloss, never like plastic. */
export function riderSuit(j: RiderRig, u: Colours) {
  return build(new THREE.MeshStandardMaterial(), j, u, {
    key: 'suit',
    color: /* glsl */ `
      float gold = (gShape.a - .5) * 2. * uSize.y, w = max(gPx * .75, 1.5e-4), y = smoothstep(-w, w, gold), tone = gLook.y * 2., hide = smoothstep(.62, .95, gLook.z), knit = smoothstep(.2, .4, gLook.z) * (1. - hide);
      vec2 q = vPic * uSize.x / .0165; float near = 1. - smoothstep(.00025, .0011, gPx); vec4 g = texture2D(tGrain, q); gGrain = near * hide;
      vec3 black = uSecond * mix(1.25, 1., knit) * tone; black = mix(black, vec3(.058, .054, .050), clamp((tone - 1.10) * .34, 0., .26)); // rubbed leather turns grey
      vec3 yellow = uBase * .84 * min(mix(tone, 1., .35), 1.12); yellow = mix(yellow * mix(vec3(1.), vec3(.93, .80, .62), saturate((1. - tone) * 1.6)), uBase * .06, smoothstep(.42, .16, tone));
      diffuseColor.rgb = mix(black, yellow, y); diffuseColor.rgb *= mix(1., mix(.80, 1.05, g.b), gGrain * mix(1., .55, y));
      if (knit > .01) { float t = vPic.x * uSize.x / .0011, k = vPic.y * uSize.x / .0011, far = 1. - smoothstep(.0002, .0007, gPx); diffuseColor.rgb *= 1. - knit * far * (.35 + .35 * sin(t * 6.2832) * sin(k * 6.2832)); }
      vec2 dust = uWear; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.17, .145, .115), dust.x * .5 * rNoise(vObj * 21.));
      gRough = clamp(mix(gLook.x + .03 + .08 * hide, gLook.x + .02, y) + (1. - near) * .05 * hide + (.5 - g.b) * .16 * gGrain, .16, .95); gRough = mix(gRough, .22, dust.y * .7); gF0 = mix(.040, .026, knit); float metal = smoothstep(.065, .10, gLook.z) * smoothstep(.17, .135, gLook.z); if (metal > .01) { diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.014, .012, .010) * (.4 + tone), metal); gF0 = mix(gF0, .19 * (.35 + .65 * tone), metal); } gOpen = mix(.34, 1., smoothstep(.10, .48, gLook.y));`,
    relief: /* glsl */ `
      ${TURN}
      { vec3 px = dFdx(vObj), py = dFdy(vObj); vec2 tx = dFdx(vPic), ty = dFdy(vPic); float d = tx.x * ty.y - tx.y * ty.x; 
        if (gGrain > .01 && abs(d) > 1e-14) { vec3 T = normalize((px * ty.y - py * tx.y) * sign(d)), B = normalize((py * tx.x - px * ty.x) * sign(d)); vec2 k = (g.rg * 2. - 1.) * gGrain * .13; nPic = normalize(nPic) - T * k.x - B * k.y; } }
      normal = normalize(vTurn * nPic); if (dot(normal, normalize(vViewPosition)) < .02) normal = normalize(normal + normalize(vViewPosition) * (.02 - dot(normal, normalize(vViewPosition))));`,
    // The sun goes a little way into cloth and rubbed hide, and a tight fold lies in its own shade.
    // Dark hide under a blue sky must stay black, not navy.
    last: 'reflectedLight.indirectSpecular = mix(vec3(dot(reflectedLight.indirectSpecular, vec3(.3, .6, .1))) * vec3(1.03, 1., .95), reflectedLight.indirectSpecular, mix(.35, 1., y)); reflectedLight.indirectDiffuse = mix(vec3(dot(reflectedLight.indirectDiffuse, vec3(.3, .6, .1))) * vec3(1.04, 1., .93), reflectedLight.indirectDiffuse, mix(.3, 1., y)); reflectedLight.directDiffuse *= mix(.35, 1., gOpen); reflectedLight.directSpecular *= gOpen * mix(1., .35, knit); reflectedLight.indirectSpecular *= mix(1., .5, knit) * mix(.5, 1., gOpen);',
    plain: 'diffuseColor.rgb = mix(uSecond * 1.6, uBase, y);',
  })
}
/** Lacquer of the helmet in two colours, and the dark visor (kind 2). */
export function riderShell(j: RiderRig, u: Colours) {
  return build(new THREE.MeshPhysicalMaterial({ clearcoat: 1 }), j, u, {
    key: 'shell',
    color: /* glsl */ `
      float gold = (gShape.a - .5) * 2. * uSize.y, w = max(gPx * .75, 1e-4), y = smoothstep(-w, w, gold), tone = gLook.y * 2., dull = smoothstep(.2, .5, gLook.x); bool glass = vKind == 2;
      diffuseColor.rgb = glass ? vec3(.0025, .0026, .0030) : mix(uSecond * .75, uBase, y) * mix(1., tone, step(.02, abs(tone - 1.)));
      gRough = glass ? .05 : mix(.38, .7, dull); gCoat = glass ? 1. : 1. - dull; gCoatRough = glass ? .012 : .028; gF0 = glass ? .058 : .045; gOpen = glass ? 1. : smoothstep(.0, .35, gLook.y);`,
    relief: 'normal = normalize(vNormal);', coat: 'clearcoatNormal = normal;',
    // Paint keeps its colour in a red evening; the visor has a breath of gold in its mirror.
    last: 'if (vKind == 2) { reflectedLight.indirectSpecular *= .2; clearcoatSpecularIndirect *= vec3(1.12, 1.02, .90); } reflectedLight.directDiffuse *= gOpen; clearcoatSpecularDirect *= gOpen;',
    plain: 'diffuseColor.rgb = glass ? vec3(.02) : mix(uSecond, uBase, y);',
  })
}
/** Him in plain white, for the lens (bikelens.ts). */
export const riderSharp = (j: RiderRig) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthTest: false, depthWrite: false, uniforms: { ...sharpUniforms, uBone: j.bones, uWind: j.wind }, vertexShader: `${VERT_PARS}\nvoid main(){\n${VERT_NORMAL.replace('vTurn = normalMatrix * mat3(J);', 'vTurn = mat3(1.);')}\n${VERT_MAIN}\ngl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.); }`, fragmentShader: SHARP_FRAG })
export interface RiderSkins { suit: THREE.MeshStandardMaterial; shell: THREE.MeshPhysicalMaterial; dress(base: THREE.Color, second: THREE.Color): void }
export function riderSkins(j: RiderRig): RiderSkins {
  const u: Colours = { uBase: { value: new THREE.Color(1, 0.62, 0.068) }, uSecond: { value: new THREE.Color(0.0086, 0.0097, 0.0137) } }, suit = riderSuit(j, u), shell = riderShell(j, u)
  suit.userData.albedo = shell.userData.albedo = u.uSecond.value
  return { suit, shell, dress(base, second) { warmYellow(u.uBase.value.copy(base)); u.uSecond.value.copy(second); const l = Math.max(second.r * 0.3 + second.g * 0.6 + second.b * 0.1, 1e-4), k = Math.max(1, 0.0105 / l); u.uSecond.value.multiplyScalar(k); const c = u.uSecond.value, m = c.r * 0.3 + c.g * 0.6 + c.b * 0.1, dark = Math.max(0, 1 - m / 0.05); c.lerp(new THREE.Color(m * 1.08, m, m * 0.90), dark) } }
}
