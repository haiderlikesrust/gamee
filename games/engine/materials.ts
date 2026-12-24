import * as THREE from 'three'
import { toColor, type ColorLike } from './math'
import { cut, OWN, plain } from './plain'
import { addEffect, effectOf, SURFACES, type MotionName, type NewTexture } from './surfaces2'

// One "clay" material covers almost everything. Colour, roughness, metalness and
// glow are stored per vertex, so props with different looks still share one draw
// call. Textures only add surface detail: they are divided by their own average
// colour, so the colour you ask for is the colour you get.

export const TEXTURES = ['concrete', 'grass', 'sand', 'rock', 'metal', 'wood', 'brick', 'cobble', 'snow', 'ice', 'lava', 'dirt', 'mud', 'leaves', 'bark', 'marble', 'tiles', 'asphalt', 'planks', 'roof', 'plaster', 'carpet', 'fabric', 'hay', 'moss', 'dungeon', 'panel', 'circuit', 'rust', 'turf'] as const
export type TextureName = (typeof TEXTURES)[number]
/** 'plain' has no texture. 'leaf' sways in the wind. 'glass' is see-through. */
export type SurfaceName = TextureName | 'plain' | 'leaf' | 'glass' | MotionName

const TILE: Partial<Record<TextureName, number>> = { concrete: 5, grass: 4.5, sand: 6, rock: 5.5, metal: 4, wood: 2.4 }
const DETAIL: Partial<Record<TextureName, number>> = { concrete: 0.75, grass: 0.8, sand: 0.8, rock: 0.62, metal: 0.55, wood: 0.7 }

export const shared = {
  time: { value: 0 },
  wind: { value: new THREE.Vector3(0.8, 0.3, 1) },
  rim: { value: new THREE.Color(0.3, 0.35, 0.4) },
}

const white = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1)
white.needsUpdate = true

const VERT_HEAD = /* glsl */ `
#include <common>
attribute vec3 aMat;
varying vec3 vMat;
#ifdef CLAY_UVW
attribute vec3 aUvw;
varying vec3 vUvw;
#endif
#ifdef CLAY_LEAF
uniform float uTime; uniform vec3 uWind;
#endif
`
const VERT_BODY = /* glsl */ `
#include <begin_vertex>
vMat = aMat;
#ifdef CLAY_UVW
vUvw = aUvw;
#endif
#ifdef CLAY_LEAF
{
  vec3 wp = transformed;
  #ifdef USE_INSTANCING
  wp = (instanceMatrix * vec4(transformed, 1.)).xyz;
  #endif
  float amount = aUvw.y * aUvw.y * .012 * uWind.z;
  float s = sin(uTime * 1.7 + wp.x * .35 + wp.z * .27) + .5 * sin(uTime * 3.9 + wp.x * 1.3 + wp.z);
  transformed.x += s * amount * uWind.x;
  transformed.z += s * amount * uWind.y;
}
#endif
`
const FRAG_HEAD = /* glsl */ `
#include <common>
varying vec3 vMat;
uniform vec4 uFlash;
uniform vec3 uRim;
#ifdef CLAY_UVW
varying vec3 vUvw;
#endif
#ifdef CLAY_TEX
uniform sampler2D tDetail; uniform float uTile; uniform float uDetail; uniform float uBump;
float gDetail = 1.;
#endif
`
const FRAG_COLOR = /* glsl */ `
#include <color_fragment>
#ifdef CLAY_TEX
{
  vec3 dn = normalize(cross(dFdx(vUvw), dFdy(vUvw)) + vec3(1e-9));
  vec3 w = pow(abs(dn), vec3(8.)); w /= (w.x + w.y + w.z);
  vec3 q = vUvw * uTile;
  vec3 t = texture2D(tDetail, q.zy).rgb * w.x + texture2D(tDetail, q.xz).rgb * w.y + texture2D(tDetail, q.xy).rgb * w.z;
  vec3 mean = textureLod(tDetail, vec2(.5), 12.).rgb;
  vec3 d = t / max(mean, vec3(.02));
  float broad = dot(texture2D(tDetail, q.xz * .137 + q.y * .11).rgb, vec3(.333)) / max(dot(mean, vec3(.333)), .02);
  gDetail = dot(d, vec3(.333));
  float lum = mix(1., gDetail, uDetail);
  diffuseColor.rgb *= mix(vec3(lum), mix(vec3(1.), d, uDetail), .4) * mix(1., broad, .3);
}
#endif
`
const FRAG_NORMAL = /* glsl */ `
#include <normal_fragment_maps>
#ifdef CLAY_TEX
{
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1);
  vec3 g = sign(det) * (dFdx(gDetail) * r1 + dFdy(gDetail) * r2);
  normal = normalize(abs(det) * normal - g * uBump);
}
#endif
`
const FRAG_EMISSIVE = /* glsl */ `
#include <emissivemap_fragment>
{
  float rim = pow(1. - saturate(dot(normalize(vViewPosition), normal)), 3.);
  totalEmissiveRadiance += diffuseColor.rgb * uRim * rim * (1. - metalnessFactor * .5);
  totalEmissiveRadiance += diffuseColor.rgb * vMat.z * 10.;
  totalEmissiveRadiance += uFlash.rgb * uFlash.a;
  diffuseColor.rgb *= 1. - uFlash.a * .7;
}
`

/** Without a graphics card: no light around the edges. */
const FRAG_SHINE = /* glsl */ `
#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * vMat.z * 10. + uFlash.rgb * uFlash.a;
diffuseColor.rgb *= 1. - uFlash.a * .7;
`

export type ClayMaterial = THREE.MeshStandardMaterial & { flash: { value: THREE.Vector4 } }

export interface ClayOptions { texture?: TextureName; leaf?: boolean; uvw?: boolean; glass?: boolean; doubleSided?: boolean; motion?: MotionName }

/** Tracks texture loads so the first frame does not pop. */
export const textureLoads = new Set<Promise<unknown>>()
const textures = new Map<string, THREE.Texture>()
let anisotropy = 4
export const setAnisotropy = (n: number) => { anisotropy = n }

export interface TextureOptions { /** false: the picture is there once and not tiled. */ repeat?: boolean; /** false for pictures that hold numbers, such as roughness. */ color?: boolean; /** How often it repeats: a number, or [across, up]. */ times?: number | readonly [number, number]; /** Turns it, in radians. */ turn?: number }
/** Loads an image once. Works for '/game-assets/...' and for the game's own 'assets/...' files. The same picture with other times or another turn is a texture of its own. */
export function loadTexture(path: string, opts: TextureOptions = {}): THREE.Texture {
  const [tx, ty] = typeof opts.times === 'number' ? [opts.times, opts.times] : opts.times ?? [1, 1], key = `${path}|${opts.repeat ?? true}|${opts.color ?? true}|${tx}|${ty}|${opts.turn ?? 0}`
  const known = textures.get(key)
  if (known) return known
  let done: () => void = () => {}
  const wait = new Promise<void>((r) => { done = r })
  textureLoads.add(wait)
  const finish = () => { textureLoads.delete(wait); done() }
  const t = new THREE.TextureLoader().load(path, finish, undefined, () => {
    console.warn(`Texture ${path} could not be loaded. The surface is drawn in plain colour.`)
    finish()
  })
  t.colorSpace = opts.color === false ? THREE.NoColorSpace : THREE.SRGBColorSpace
  if (opts.repeat !== false) t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = anisotropy
  t.repeat.set(tx, ty); if (opts.turn) { t.center.set(0.5, 0.5); t.rotation = opts.turn }
  textures.set(key, t)
  return t
}

export function clayMaterial(opts: ClayOptions = {}): ClayMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }) as ClayMaterial
  m.flash = { value: new THREE.Vector4(1, 1, 1, 0) }
  const defines: Record<string, string> = {}
  if (opts.texture || opts.uvw || opts.leaf) defines.CLAY_UVW = ''
  if (opts.texture) defines.CLAY_TEX = ''
  if (opts.leaf) defines.CLAY_LEAF = ''
  const effect = effectOf(opts.motion ?? opts.texture)
  if (opts.motion) defines.CLAY_UVW = ''
  if (effect) defines[`FX_${effect.toUpperCase()}`] = ''
  m.defines = { ...m.defines, ...defines }
  if (opts.leaf || opts.motion || opts.doubleSided) m.side = THREE.DoubleSide
  if (opts.glass) { m.transparent = true; m.opacity = 0.45; m.depthWrite = false }
  const detail = { value: white as THREE.Texture }
  if (opts.texture && !plain.on) {
    const t = loadTexture(`/game-assets/textures/${opts.texture}.png`)
    // Sample the real image only once it exists. Until then the surface is plain.
    const use = () => { if (t.image) detail.value = t; else setTimeout(use, 60) }
    use()
  }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      uFlash: m.flash, uRim: shared.rim, uTime: shared.time, uWind: shared.wind,
      tDetail: detail,
      uTile: { value: 1 / (opts.texture ? TILE[opts.texture] ?? SURFACES[opts.texture as NewTexture].tile : 1) },
      uDetail: { value: opts.texture ? DETAIL[opts.texture] ?? SURFACES[opts.texture as NewTexture].detail : 0 },
      uBump: { value: opts.texture ? 0.03 : 0 },
    })
    s.vertexShader = s.vertexShader.replace('#include <common>', VERT_HEAD).replace('#include <begin_vertex>', VERT_BODY)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', FRAG_HEAD)
      .replace('#include <color_fragment>', (plain.on ? OWN : '') + cut(FRAG_COLOR, '#include <color_fragment>'))
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vMat.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vMat.y;')
      .replace('#include <normal_fragment_maps>', cut(FRAG_NORMAL, ''))
      .replace('#include <emissivemap_fragment>', cut(FRAG_EMISSIVE, FRAG_SHINE))
    if (effect) addEffect(s, effect)
  }
  m.customProgramCacheKey = () => `clay${Object.keys(defines).join()}`
  return m
}

const cache = new Map<SurfaceName, ClayMaterial>()
/** The shared material for a surface. Never change its properties: everything in the world uses it. */
export function surface(name: SurfaceName): ClayMaterial {
  let m = cache.get(name)
  if (!m) {
    m = name === 'plain' ? clayMaterial() : name === 'leaf' ? clayMaterial({ leaf: true }) : name === 'glass' ? clayMaterial({ glass: true }) : (TEXTURES as readonly string[]).includes(name) ? clayMaterial({ texture: name as TextureName }) : clayMaterial({ motion: name as MotionName })
    if (name === 'far') m.fog = false
    cache.set(name, m)
  }
  return m
}

/** Unlit glowing material for energy, beams and screens. Values above 1 bloom. */
export function glowMaterial(color: ColorLike, strength = 2, opts: { transparent?: boolean; opacity?: number } = {}) {
  const c = toColor(color).multiplyScalar(strength)
  return new THREE.MeshBasicMaterial({ color: c, transparent: opts.transparent ?? false, opacity: opts.opacity ?? 1, fog: true, toneMapped: false })
}
