import * as THREE from 'three'
import { damp } from './math'
import { surface, TEXTURES, type ClayMaterial, type SurfaceName } from './materials'
import type { Physics } from './physics'

// Opens a soft round window in whatever stands between the camera and the hero:
// walls, roofs and tree tops for a high camera, posts and thin trees for one that
// follows from behind. Shadows and physics stay as they are.

/** xyz: middle of the hero, w: radius of the window at the hero. */
const hole = { value: new THREE.Vector4(0, 0, 0, 0) }
/** x: height above which things may open. y: smallest radius for leaves. */
const rule = { value: new THREE.Vector2(0, 0) }
const done = new WeakSet<THREE.Material>()

const HEAD = /* glsl */ `
#include <common>
uniform vec4 uHole; uniform vec2 uHoleRule;
`
const BODY = /* glsl */ `
#include <clipping_planes_fragment>
{
  #ifdef CLAY_LEAF
  float holeR = max(uHole.w, uHoleRule.y);
  #else
  float holeR = uHole.w;
  #endif
  if (holeR > .02) {
    vec3 hp = -vViewPosition, hh = (viewMatrix * vec4(uHole.xyz, 1.)).xyz;
    float along = dot(hp, hh) / dot(hh, hh);
    if (along < .985) {
      float away = length(hp - hh * along) / max(along, .05);
      float high = dot(hp - viewMatrix[3].xyz, viewMatrix[1].xyz);
      float keep = max(smoothstep(holeR * .72, holeR, away), 1. - smoothstep(uHoleRule.x, uHoleRule.x + .25, high));
      keep = max(keep, smoothstep(.95, .985, along));
      float grain = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056, .00583715))));
      if (keep <= grain * .98 + .01) discard;
    }
  }
}
`

/** Lets a clay material open up in front of the hero. The world's own surfaces do it by themselves. */
export function cutaway(m: THREE.Material) {
  if (done.has(m)) return
  done.add(m)
  // Left alone, three.js takes the source of the hook as the key, and below that is the same for every material.
  const compile = m.onBeforeCompile, own = m.customProgramCacheKey, source = compile.toString(), key = own === THREE.Material.prototype.customProgramCacheKey ? () => source : own
  m.onBeforeCompile = function (s, r) {
    compile.call(this, s, r)
    s.uniforms.uHole = hole; s.uniforms.uHoleRule = rule
    s.fragmentShader = s.fragmentShader.replace('#include <common>', HEAD).replace('#include <clipping_planes_fragment>', BODY)
  }
  m.customProgramCacheKey = function () { return `${key.call(this)}cut` }
  m.needsUpdate = true
}

const NAMES: SurfaceName[] = [...TEXTURES, 'plain', 'leaf']
let open = false
const later: (() => void)[] = []
/** For a look with surfaces of its own: runs fn when the world may open up, at once if it already does. */
export const whenOpen = (fn: () => void) => { if (open) fn(); else later.push(fn) }
/** True once the world's surfaces can open up. */
export const canOpen = () => open
/** Prepares every surface of the world. It changes their shaders, so call it in setup and not in a run. */
export const openWorld = () => { open = true; for (const n of NAMES) cutaway(surface(n) as ClayMaterial); for (const fn of later.splice(0)) fn() }
/** Colliders narrower than this do not pull the camera behind the hero in. They open up instead. */
export const THIN = 0.75
const A = new THREE.Vector3(), D = new THREE.Vector3()
const LAYERS = ['world', 'prop'] as const

/** Decides how far the window is open. One per camera. */
export class Window {
  private want = 0; private wait = 0
  /** Largest radius in metres. 0 keeps everything solid. `behind` is for a camera at the hero's back: only what is thin opens, from the ground up. */
  constructor(private physics: Physics, readonly size: number, private behind = false) { if (size > 0 && !behind) openWorld() }
  frame(dt: number, hero: THREE.Vector3, height: number, camera: THREE.Vector3) {
    if (this.size <= 0) return
    if ((this.wait -= dt) <= 0) {
      this.wait = 0.08
      let hits = 0
      const side = this.behind ? 0.3 : 0.6
      for (let i = 0; i < 4; i++) {
        A.set(hero.x + (i === 2 ? side : i === 3 ? -side : 0), hero.y + height * (i === 0 ? 0.25 : 0.85), hero.z)
        D.subVectors(camera, A); const l = D.length(), h = this.physics.raycast(A, D, l, { layers: LAYERS, sight: true })
        if (h && !(this.behind && this.physics.raycast(A, D, l, { layers: LAYERS, sight: true, thicker: THIN }))) hits++
      }
      if (this.behind) this.want = hits ? this.size : 0
      else {
      // Under a roof the whole room should be readable, not only the hero.
      const roof = this.physics.ceilingAt(hero.x, hero.z, hero.y + height * 0.9, 0.2) < hero.y + 9
      this.want = roof ? this.size * 1.7 : hits ? this.size : 0
      }
    }
    hole.value.set(hero.x, hero.y + height * 0.55, hero.z, damp(hole.value.w, this.want, this.want > hole.value.w ? 9 : 4, dt))
    rule.value.set(hero.y + (this.behind ? 0.05 : height * 0.32), this.behind ? 0 : this.size * 0.75)
  }
  dispose() { hole.value.w = 0; rule.value.y = 0 }
}
