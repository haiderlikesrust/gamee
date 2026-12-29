import * as THREE from 'three'
import { shared } from '../engine/materials'
import { hint, plain } from '../engine/plain'
import { floorLight, glow } from './life'

// How blocks are lit. A face is four numbers on the graphics card, its shape comes
// from a small table and its light from the bytes in light.ts, blended over the
// corners. Day and night only move the sun and the sky lamp of the engine, so
// nothing is ever rebuilt for them.

export interface ShadeUniforms { uLight: { value: THREE.Texture | null }; uQuads: { value: THREE.Texture | null }; uTiles: { value: THREE.Texture | null }; uSize: { value: THREE.Vector3 }; uSoft: { value: number }; uWater: { value: THREE.Color[] }; uLava: { value: THREE.Color[] }; /** Torch in the hand: place in the view, then its level. */ uHeld: { value: THREE.Vector4 } }

const CRISP = /* glsl */ `
uniform highp sampler2DArray uTiles;
// Pixels stay hard squares close up, with an edge one screen pixel wide, and turn into the small copies of the tile far away.
vec4 tileAt(vec2 px, float layer){
  vec2 dx = dFdx(px), dy = dFdy(px), w = clamp(abs(dx) + abs(dy), 1e-4, 1.), seam = floor(px + .5);
  return textureGrad(uTiles, vec3((seam + clamp((px - seam) / w, -.5, .5)) / 16., layer), dx / 16., dy / 16.);
}`

const DECODE = /* glsl */ `
attribute uvec2 aFace;
uniform highp sampler2D uQuads; uniform float uTime;
varying vec2 vPx;
flat varying vec3 vInfo;
ivec3 cell; int quadId; vec3 faceN, faceP; float lit;
float cellHash(ivec3 c){ uint h = uint(c.x) * 374761393u + uint(c.z) * 668265263u + uint(c.y) * 2246822519u; h = (h ^ (h >> 13)) * 1274126177u; return float((h ^ (h >> 16)) & 1023u) / 1023.; }
void readFace(){
  uint a = aFace.x, b = aFace.y;
  cell = ivec3(a & 255u, (a >> 8) & 255u, (a >> 16) & 255u); quadId = int(a >> 24);
  vec4 c = texelFetch(uQuads, ivec2(int(position.z), quadId), 0), n = texelFetch(uQuads, ivec2(4, quadId), 0);
  faceN = n.xyz; lit = n.w;
  vec2 px = vec2(mod(c.w, 32.), floor(c.w / 32.));
  if ((b & 1024u) != 0u) px = vec2(px.y, 16. - px.x);
  if ((b & 2048u) != 0u) px = 16. - px;
  vPx = px;
  faceP = vec3(cell) + c.xyz;
  float h = cellHash(cell);
#ifndef FLUID
  if ((b & 4096u) != 0u) {
    // Plants stand a little beside the middle and sway.
    faceP.xz += (vec2(h, fract(h * 37.)) - .5) * .4;
    if (px.y < 8.) faceP.xz += vec2(sin(uTime * 1.6 + faceP.x * .9 + faceP.z * .5), cos(uTime * 1.3 + faceP.x * .6)) * .045;
  }
#endif
  vInfo = vec3(float(b & 1023u), (b & 8192u) != 0u ? 1. : 0., (b & 32768u) != 0u ? .955 + .09 * h : 1.);
}`

const LIGHT = /* glsl */ `
uniform highp usampler3D uLight; uniform vec3 uSize; uniform float uSoft;
flat varying vec4 vSky, vBlock, vShut; varying vec2 vAt; flat varying float vDim;
const ivec3 NORM[6] = ivec3[6](ivec3(1,0,0), ivec3(-1,0,0), ivec3(0,1,0), ivec3(0,-1,0), ivec3(0,0,1), ivec3(0,0,-1));
const ivec3 RIGHT[6] = ivec3[6](ivec3(0,0,-1), ivec3(0,0,1), ivec3(1,0,0), ivec3(1,0,0), ivec3(1,0,0), ivec3(-1,0,0));
const ivec3 DOWN[6] = ivec3[6](ivec3(0,-1,0), ivec3(0,-1,0), ivec3(0,0,1), ivec3(0,0,-1), ivec3(0,-1,0), ivec3(0,-1,0));
uint cellLight(ivec3 p){ return any(lessThan(p, ivec3(0))) || any(greaterThanEqual(p, ivec3(uSize))) ? 240u : texelFetch(uLight, p.xzy, 0).r; }
vec3 corner(uint c, uint s, uint t, uint d){
  bool a = s == 255u, b = t == 255u, e = d == 255u || (a && b);
  float n = 1., sky = float(c >> 4), blk = float(c & 15u), shut = 0.;
  if (a) shut += 1.; else { n += 1.; sky += float(s >> 4); blk += float(s & 15u); }
  if (b) shut += 1.; else { n += 1.; sky += float(t >> 4); blk += float(t & 15u); }
  if (e) shut += 1.; else { n += 1.; sky += float(d >> 4); blk += float(d & 15u); }
  return vec3(sky / n / 15., blk / n / 15., shut);
}
void readLight(){
  vAt = position.xy; vDim = faceN.y > .5 ? 1. : faceN.y < -.5 ? .6 : abs(faceN.x) > .5 ? .74 : .88;
  if (lit < -.5) { uint o = cellLight(cell); if (o == 255u) o = 240u; vSky = vec4(float(o >> 4) / 15.); vBlock = vec4(float(o & 15u) / 15.); vShut = vec4(1.); return; }
  int f = int(lit + .5);
  ivec3 o = cell + NORM[f], r = RIGHT[f], d = DOWN[f];
  uint c = cellLight(o); if (c == 255u) c = 0u;
  if (uSoft < .5) { vSky = vec4(float(c >> 4) / 15.); vBlock = vec4(float(c & 15u) / 15.); vShut = vec4(1.); return; }
  uint t = cellLight(o - d), b = cellLight(o + d), l = cellLight(o - r), q = cellLight(o + r);
  vec3 k0 = corner(c, t, l, cellLight(o - d - r)), k1 = corner(c, b, l, cellLight(o + d - r)), k2 = corner(c, b, q, cellLight(o + d + r)), k3 = corner(c, t, q, cellLight(o - d + r));
  vSky = vec4(k0.x, k1.x, k2.x, k3.x); vBlock = vec4(k0.y, k1.y, k2.y, k3.y);
  vShut = 1. - vec4(k0.z, k1.z, k2.z, k3.z) * .19;
}`

const HEAD_FRAG = /* glsl */ `
uniform vec3 uTorch; uniform float uDay, uTime; uniform vec4 uHeld;
flat varying vec4 vSky, vBlock, vShut; varying vec2 vAt; flat varying float vDim;
varying vec2 vPx; flat varying vec3 vInfo;
float skyL, blockL, shutL, shine = 0.;
void blendCorners(){ vec4 w = vec4((1. - vAt.x) * (1. - vAt.y), (1. - vAt.x) * vAt.y, vAt.x * vAt.y, vAt.x * (1. - vAt.y)); skyL = dot(vSky, w); blockL = dot(vBlock, w); shutL = dot(vShut, w); }`

/** The engine's lamps first, then sun and sky by how open the place is, then torches. */
const LAMPS = THREE.ShaderChunk.lights_fragment_begin.replace('#if ( NUM_SUN_LIGHTS > 0 ) && defined( RE_Direct )', 'vec3 lamps = reflectedLight.directDiffuse; reflectedLight.directDiffuse = vec3(0.);\n#if ( NUM_SUN_LIGHTS > 0 ) && defined( RE_Direct )')
const FINISH = /* glsl */ `
#include <lights_fragment_end>
{
  // Light from the sky is blue, but shade should not be: half of the tint is taken out.
  vec3 sky = reflectedLight.indirectDiffuse; float grey = dot(sky / max(diffuseColor.rgb, vec3(.002)), vec3(.3, .55, .15)); reflectedLight.indirectDiffuse = mix(sky, diffuseColor.rgb * grey, .55) * 1.18;
  reflectedLight.directDiffuse *= .82;
  float open = skyL * skyL, held = uHeld.w - distance(-vViewPosition, uHeld.xyz) * .85;
  if (uHeld.w > .5) blockL = max(blockL, held / 15. * (.86 + .14 * max(dot(normal, normalize(uHeld.xyz + vViewPosition)), 0.)));
  reflectedLight.directDiffuse = reflectedLight.directDiffuse * smoothstep(.02, .5, skyL) * mix(1., shutL, .55) + lamps * shutL;
  // Amber pools recede into cooler shadow. The slow flicker changes only
  // the picture, never spawn light, mining or game time.
  float flame = 1. + .024 * sin(uTime * 5.3) + .014 * sin(uTime * 11.1);
  vec3 torch = mix(uTorch, vec3(1., .77, .48), smoothstep(.68, 1., blockL))
    * (blockL * blockL * 5.35 * flame * (1. - .72 * uDay * open));
  reflectedLight.indirectDiffuse = (reflectedLight.indirectDiffuse * mix(.03, 1., open) + BRDF_Lambert(diffuseColor.rgb) * (torch + ${floorLight('open')})) * shutL * vDim;
  totalEmissiveRadiance += diffuseColor.rgb * shine * 2.6;
}`

const NORMAL = 'vec3 normal = normalize(vNormal), nonPerturbedNormal = normal;'
const swap = (s: string, pairs: readonly (readonly [string, string])[]) => { for (const [a, b] of pairs) { if (!s.includes(a)) throw new Error(`Shader has no ${a}`); s = s.replace(a, () => b) } return s }
/** Without a graphics card: the nearest dot of the tile, one light for the whole face. */
const PLAIN = (alpha: string) => hint(`
vec4 texel = textureLod(uTiles, vec3((floor(vPx) + .5) / 16., vInfo.x), 0.); diffuseColor = vec4(texel.rgb * vInfo.z, ${alpha}); shine = ${alpha === '1.' ? '(1. - texel.a) * 1.1' : 'vInfo.y * step(vPx.y, 7.99)'};
${PLAIN_LIGHT}`)
const PLAIN_LIGHT = `skyL = vSky.x; blockL = vBlock.x; if (uHeld.w > .5) blockL = max(blockL, (uHeld.w - distance(-vViewPosition, uHeld.xyz) * .85) / 15.);
open = mix(.03, 1., skyL * skyL) * vDim * .8; sunny = .82 * smoothstep(.02, .5, skyL); more = (uTorch * (blockL * blockL * 4.2 * (1. - .72 * uDay * skyL * skyL)) + ${floorLight('(skyL * skyL)')}) * vDim; glow += diffuseColor.rgb * shine * 2.6;`
export type LooseMaterial = THREE.MeshLambertMaterial & { lit: { value: THREE.Vector2 } }

/** Materials of one world. They share their uniforms. */
export class Shades {
  readonly u: ShadeUniforms = { uLight: { value: null }, uQuads: { value: null }, uTiles: { value: null }, uSize: { value: new THREE.Vector3() }, uSoft: { value: plain.on ? 0 : 1 }, uWater: { value: [] }, uLava: { value: [] }, uHeld: { value: new THREE.Vector4() } }
  readonly solid = this.terrain(false); readonly cut = this.terrain(true); readonly fluid = this.liquid(false); readonly sea = this.liquid(true)
  readonly solidDepth = this.depth(false); readonly cutDepth = this.depth(true)
  dispose() { for (const m of [this.solid, this.cut, this.fluid, this.sea, this.solidDepth, this.cutDepth]) m.dispose() }
  private bind(s: THREE.WebGLProgramParametersWithUniforms) { Object.assign(s.uniforms, this.u, { uTime: shared.time, uTorch: glow.torch, uDay: glow.day }) }

  private terrain(cut: boolean) {
    const m = new THREE.MeshLambertMaterial(cut ? { side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: true } : { shadowSide: THREE.FrontSide })
    m.onBeforeCompile = (s) => {
      this.bind(s)
      s.vertexShader = swap(s.vertexShader, [['#include <common>', `#include <common>\n${DECODE}\n${LIGHT}`], ['#include <uv_vertex>', 'readFace(); readLight();'], ['#include <beginnormal_vertex>', 'vec3 objectNormal = faceN;'], ['#include <begin_vertex>', 'vec3 transformed = faceP;']])
      s.fragmentShader = swap(s.fragmentShader, [
        ['#include <common>', `#include <common>\n${HEAD_FRAG}\n${CRISP}`],
        ['#include <map_fragment>', `blendCorners(); vec4 texel = tileAt(vPx, vInfo.x); diffuseColor = vec4(texel.rgb * vInfo.z, ${cut ? 'texel.a' : '1.'}); shine = ${cut ? 'vInfo.y * step(vPx.y, 7.99)' : '(1. - texel.a) * 1.1'};${PLAIN(cut ? 'texel.a' : '1.')}`],
        ['#include <normal_fragment_begin>', NORMAL], ['#include <lights_fragment_begin>', LAMPS], ['#include <lights_fragment_end>', FINISH],
      ])
    }
    m.customProgramCacheKey = () => `blocky-${cut ? 'cut' : 'solid'}`
    return m
  }

  private depth(cut: boolean) {
    const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: cut ? THREE.DoubleSide : THREE.FrontSide })
    m.onBeforeCompile = (s) => {
      this.bind(s)
      s.vertexShader = swap(s.vertexShader, [['#include <common>', `#include <common>\n${DECODE}`], ['#include <uv_vertex>', 'readFace();'], ['#include <begin_vertex>', 'vec3 transformed = faceP;']])
      if (cut) s.fragmentShader = swap(s.fragmentShader, [['#include <common>', `#include <common>\nvarying vec2 vPx; flat varying vec3 vInfo;\n${CRISP}`], ['#include <map_fragment>', 'if (tileAt(vPx, vInfo.x).a < .5) discard;']])
    }
    m.customProgramCacheKey = () => `blocky-depth-${cut}`
    return m
  }

  /** Water and lava. The pattern lives in the world, in steps, on the same pixel grid as the blocks. */
  private liquid(sea: boolean) {
    const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, transparent: true, forceSinglePass: true })
    const own = sea ? 'vec3 faceN = vec3(0., 1., 0.), faceP = position; vSky = vShut = vec4(1.); vBlock = vec4(0.); vAt = vec2(0.); vDim = 1.; vInfo = vec3(0.); vPx = vec2(0.);' : `
      readFace(); lit = float(quadId); int corners = int(c0(faceP) + .5); if (faceP.y > float(cell.y) + .5) { float h = float((aFace.y >> uint(corners * 4)) & 15u); faceP.y = float(cell.y) + (h > 14.5 ? 1. : h / 16.); }
      vInfo = vec3((aFace.y & 65536u) != 0u ? 1. : 0., faceN.y, 0.); readLight(); vShut = vec4(1.);`
    m.onBeforeCompile = (s) => {
      this.bind(s)
      s.vertexShader = swap(s.vertexShader, [
        ['#include <common>', `#include <common>\nvarying vec3 vWorld;\n${sea ? 'varying vec2 vPx; flat varying vec3 vInfo; flat varying vec4 vSky, vBlock, vShut; varying vec2 vAt; flat varying float vDim;' : `#define FLUID // The word of a water face holds heights, not turns.
${DECODE}\n${LIGHT}\nfloat c0(vec3 p){ vec2 q = p.xz - vec2(cell.xz); return q.x < .5 ? (q.y < .5 ? 0. : 3.) : (q.y < .5 ? 1. : 2.); }`}`],
        ['#include <uv_vertex>', own], ['#include <beginnormal_vertex>', 'vec3 objectNormal = faceN;'], ['#include <begin_vertex>', 'vec3 transformed = faceP; vWorld = (modelMatrix * vec4(faceP, 1.)).xyz;'],
      ])
      s.fragmentShader = swap(s.fragmentShader, [
        ['#include <common>', `#include <common>\n${HEAD_FRAG}\nvarying vec3 vWorld; uniform vec3 uWater[5]; uniform vec3 uLava[5];
          float cellR(vec2 p){ p = fract(p * vec2(.1031, .1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 41.7); }
          float ease(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(cellR(i), cellR(i + vec2(1., 0.)), f.x), mix(cellR(i + vec2(0., 1.)), cellR(i + 1.), f.x), f.y); }`],
        ['#include <map_fragment>', `blendCorners();
          bool lava = vInfo.x > .5; float t = floor(uTime * 8.) / 8.;
          vec3 g = vWorld; vec2 flat2 = ${sea ? 'g.xz' : 'abs(vInfo.y) > .5 ? g.xz : vec2(g.x + g.z, g.y + t * (lava ? .5 : 2.6))'};
          vec2 grid = (floor(flat2 * 16. + .001) + .5) / 16.; float blur = smoothstep(.35, 1.6, length(fwidth(flat2)) * 16.);
          float slow = lava ? .1 : .32, n = ease(grid * vec2(.9, 1.7) + vec2(t * slow, t * slow * .6)) * .55 + ease(grid * vec2(2.6, 3.4) - vec2(t * slow * 1.4, -t * slow)) * .45;
          n = mix(n, .4 + (ease(flat2 * vec2(.21, .33) + t * .06) - .5) * .22, blur);
          int k = int(clamp(floor((n - .22) * 1.75 * 5.), 0., 4.));
          float edge = pow(1. - abs(dot(normalize(vViewPosition), normalize(vNormal))), 3.);
          // Crossed, pixel-stepped ripples. The troughs stay transparent
          // head-on. Grazing angles pick up the sky and broken silver crests.
          vec3 lake = uWater[k] * vec3(.70, 1.13, 1.08);
          float crest = 0.;
          if (!lava) {
            float wave = sin(grid.y * 6. + grid.x * 1.7 + t * 1.8 + n * 5.)
                       + sin(grid.x * 3.2 - grid.y * 4.2 - t * 1.3);
            crest = smoothstep(1.43, 1.7, wave) * (1. - blur) * skyL * uDay;
            lake = mix(lake, vec3(.028, .23, .36), .16 + .13 * wave);
            lake += vec3(.34, .59, .66) * crest;
          }
          diffuseColor = lava ? vec4(uLava[k], 1.) : vec4(lake, mix(.54 + .2 * crest, .95, edge));
          shine = lava ? 1. : crest * .28;${hint(`diffuseColor = vInfo.x > .5 ? vec4(uLava[2], 1.) : vec4(uWater[2], .8); shine = vInfo.x > .5 ? 1. : 0.;
${PLAIN_LIGHT}`)}`],
        ['#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal) * (gl_FrontFacing ? 1. : -1.), nonPerturbedNormal = normal;'], ['#include <lights_fragment_begin>', LAMPS], ['#include <lights_fragment_end>', FINISH],
        ['#include <opaque_fragment>', `#ifdef USE_FOG\n if (!lava) outgoingLight = mix(outgoingLight, fogColor * mix(.03, 1., skyL * skyL), edge * .55);\n#endif\n#include <opaque_fragment>`],
      ])
    }
    m.customProgramCacheKey = () => `blocky-fluid-${sea}`
    return m
  }
}

/**
 * Loose things: the block in the hand, falling sand, pieces that fly off. lit is
 * [sky, torch] like on the bodies. With bits it draws many small cubes at once.
 */
export function looseMaterial(tiles: { value: THREE.Texture | null }, bits = false): LooseMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: !bits, alphaTest: 0.5 }) as LooseMaterial
  m.lit = { value: new THREE.Vector2(1, 0) }
  m.onBeforeCompile = (s) => {
    s.uniforms.uTiles = tiles; s.uniforms.uTorch = glow.torch; s.uniforms.uLit = m.lit
    s.vertexShader = swap(s.vertexShader, [
      ['#include <common>', `#include <common>\nvarying vec2 vPx; flat varying vec3 vTile; ${bits ? 'attribute vec4 aBit; attribute vec2 aLit; flat varying vec2 vLit; attribute vec2 aPx;' : 'attribute vec2 aPx; attribute vec3 aTile;'}`],
      ['#include <uv_vertex>', bits ? 'vPx = aBit.yz + aPx * 3.; vTile = vec3(aBit.x, 0., aBit.w); vLit = aLit;' : 'vPx = aPx; vTile = aTile;'],
    ])
    s.fragmentShader = swap(s.fragmentShader, [
      ['#include <common>', `#include <common>\nuniform vec3 uTorch; varying vec2 vPx; flat varying vec3 vTile; ${bits ? 'flat varying vec2 vLit;' : 'uniform vec2 uLit;'}\n${CRISP}`],
      // x is the tile, below 0 for plain colour. y says how alpha is used: 0 shine, 1 cut out. z is shine.
      ['#include <map_fragment>', 'float shine = vTile.z; if (vTile.x > -.5) { vec4 t = tileAt(vPx, vTile.x); diffuseColor.rgb *= t.rgb; if (vTile.y > .5) diffuseColor.a = t.a; else shine = max(shine, (1. - t.a) * 1.1); }'],
      ['#include <lights_fragment_end>', `#include <lights_fragment_end>
        { vec2 l = ${bits ? 'vLit' : 'uLit'}; vec3 up = transformNormalByInverseViewMatrix(normal, viewMatrix);
        float dim = up.y > .5 ? 1. : up.y < -.5 ? .6 : .72 + .16 * abs(up.z);
        reflectedLight.directDiffuse *= smoothstep(.02, .5, l.x);
        reflectedLight.indirectDiffuse = (reflectedLight.indirectDiffuse * mix(.03, 1., l.x * l.x) + BRDF_Lambert(diffuseColor.rgb) * (uTorch * (l.y * l.y * 4.2) + ${floorLight('(l.x * l.x)')})) * dim;
        totalEmissiveRadiance += diffuseColor.rgb * shine * 2.6; }`],
    ])
  }
  m.customProgramCacheKey = () => `blocky-loose-${bits}`
  return m
}
