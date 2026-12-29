import * as THREE from 'three'
import { loadTexture } from '../../engine/materials'

// The skin of the rock, one for the land, the cliffs and every loose stone: a tile of
// 14 x 14 m made by scripts/coast/rock.ts, v up through the beds. The colour comes
// from the bed, the tile brings cracks, broken faces, stains and lichen.

let maps: { c: { value: THREE.Texture }; m: { value: THREE.Texture } } | null = null
export function strata() {
  if (maps) return maps
  // Phones get half the dots: a third of the way to the first picture, and a quarter of the memory.
  const small = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches, get = (n: string, color: boolean) => { const t = loadTexture(`/game-assets/real/race/strata-${n}${small ? '-half' : ''}.webp`, { color }); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return { value: t } }
  return (maps = { c: get('c', true), m: get('m', false) })
}
/** Metres a tile covers, average colour (linear) of the picture. */
export const STRATA = 14
export const STRATA_GLSL = /* glsl */ `
uniform sampler2D tStrC, tStrM;
/** The tile without its repeat: patches of 40 m begin at other places of it. far: a wider look takes over with the distance. */
Ply strataPly(vec2 uv, vec2 ux, vec2 uy, float dist, float pick){
  Ply p; float i = floor(pick), f = smoothstep(.24, .76, fract(pick)); vec2 oa = vec2(fract(i * .371), fract(i * .213)), ob = vec2(fract((i + 1.) * .371), fract((i + 1.) * .213)); vec4 a, b;
  if (f <= 0.) { a = textureGrad(tStrC, uv + oa, ux, uy); b = textureGrad(tStrM, uv + oa, ux, uy); }
  else if (f >= 1.) { a = textureGrad(tStrC, uv + ob, ux, uy); b = textureGrad(tStrM, uv + ob, ux, uy); }
  else { a = mix(textureGrad(tStrC, uv + oa, ux, uy), textureGrad(tStrC, uv + ob, ux, uy), f); b = mix(textureGrad(tStrM, uv + oa, ux, uy), textureGrad(tStrM, uv + ob, ux, uy), f); }
  float w = smoothstep(60., 260., dist) * .55; if (w > 0.) { vec2 k = vec2(.23, .31); vec4 c = textureGrad(tStrC, uv * k + .3, ux * k, uy * k), d = textureGrad(tStrM, uv * k + .3, ux * k, uy * k); a = mix(a, c, w); b.xy = mix(b.xy, (d.xy - .5) * 1.3 + .5, w); }
  p.c = a.rgb; p.ao = a.a; p.s = (b.xy * 2. - 1.004) * 2.; p.r = b.z; p.h = b.w; return p;
}
/** Colour of the rock: what the bed is made of, lit up and stained by the picture. */
vec3 strataTone(vec3 c, vec3 want, float keep){ const vec3 mean = vec3(.115, .1, .083); float l = dot(c, vec3(.3, .6, .1)) / .1025; return mix(want * l, c * want / mean, keep); }`
