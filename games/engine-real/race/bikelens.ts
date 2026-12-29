import * as THREE from 'three'
import type { RealRenderer } from '../lens'

// The own bike and its rider stay sharp while the road flies past, dot by dot: they are drawn once more, flat and
// white, into a small picture of their own, and the blur of the lens leaves out every dot that is white there. A box
// around the bike (post.boxes) cannot do that: it takes road along, or cuts through the wheels.

interface Pass { fragmentShader: string; uniforms: Record<string, THREE.IUniform>; needsUpdate: boolean }
/** The parts of the lens that are needed here. */
interface Lens { main: THREE.WebGLRenderTarget; three: THREE.WebGLRenderer; streaks: { move: Pass } | null; streak(lit: THREE.WebGLRenderTarget, camera: THREE.PerspectiveCamera, shutter: number): THREE.WebGLRenderTarget }
/** A mesh to leave out, and what bends its corners. skip: groups of the shape that the lens may smear (glass, veil of the spokes). */
export interface Sharp { mesh: THREE.Mesh; material: THREE.Material; skip?: (group: number) => boolean; copy?: THREE.Mesh }

const ASK = 'float raw = textureLod(tDepth, vUv, 0.).r;'
const TOLD = `uniform sampler2D tOwn; uniform float uOwnOn;
/** White within one and a half dots: the outline is half bike and must not be drawn out. */
bool mine(vec2 uv){ vec2 p = 1.5 / vec2(textureSize(tOwn, 0)); return uOwnOn > .5 && max(max(texture(tOwn, uv).r, max(texture(tOwn, uv + p).r, texture(tOwn, uv - p).r)), max(texture(tOwn, uv + vec2(p.x, -p.y)).r, texture(tOwn, uv + vec2(-p.x, p.y)).r)) > .5; }
void main(){`
const NONE = new THREE.MeshBasicMaterial({ visible: false })

/** Fragment half of the materials: only what really is in front. */
export const SHARP_FRAG = /* glsl */ `
uniform sampler2D tDepth; uniform vec2 uNF;
float far1(float d){ return uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x)); }
void main(){ float z = far1(gl_FragCoord.z), was = far1(texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).r); if (z > was + .012 + z * .004) discard; gl_FragColor = vec4(1.); }`
export const sharpUniforms = { tDepth: { value: null as THREE.Texture | null }, uNF: { value: new THREE.Vector2(0.05, 900) } }

export class BikeLens {
  private static readonly all = new WeakMap<object, BikeLens>()
  /** One for each renderer. */
  static of(renderer: RealRenderer) { let l = this.all.get(renderer); if (!l) this.all.set(renderer, (l = new BikeLens(renderer as unknown as Lens))); return l }
  readonly list: Sharp[] = []
  private readonly scene = new THREE.Scene(); private map: THREE.WebGLRenderTarget | null = null; private ready = false; private readonly on = { tOwn: { value: null as THREE.Texture | null }, uOwnOn: { value: 0 } }
  private constructor(private readonly lens: Lens) {
    this.scene.background = new THREE.Color(0); this.scene.matrixWorldAutoUpdate = false
    const old = lens.streak; lens.streak = (lit, camera, shutter) => { if (!lens.streaks) old.call(lens, lit, camera, 0); this.teach(); this.draw(camera, shutter); return old.call(lens, lit, camera, shutter) }
  }
  add(s: Sharp) { const c = (s.copy = new THREE.Mesh(s.mesh.geometry, s.material)); c.frustumCulled = false; c.matrixAutoUpdate = c.matrixWorldAutoUpdate = false; this.scene.add(c); this.list.push(s) }
  drop(mesh: THREE.Mesh) { const i = this.list.findIndex((s) => s.mesh === mesh); if (i < 0) return; const s = this.list[i]!; s.copy?.removeFromParent(); s.material.dispose(); this.list.splice(i, 1) }
  private teach() {
    const m = this.lens.streaks?.move; if (!m || this.ready) return; this.ready = true
    if (!m.fragmentShader.includes(ASK)) return // The lens was rewritten: then the bike is smeared, but nothing breaks.
    Object.assign(m.uniforms, this.on); m.fragmentShader = m.fragmentShader.replace('void main(){', TOLD).replace(ASK, `${ASK} if (mine(vUv)) { o = vec4(0., 0., linZ(raw), 1.); return; }`); m.needsUpdate = true
  }
  private draw(camera: THREE.PerspectiveCamera, shutter: number) {
    const { three: r, main } = this.lens; let any = false
    for (const s of this.list) {
      const c = s.copy!, g = s.mesh.geometry; let shown = s.mesh.visible; for (let p = s.mesh.parent; p && shown; p = p.parent) shown = p.visible
      c.visible = shown && shutter > 0; if (!c.visible) continue; any = true; c.matrixWorld.copy(s.mesh.matrixWorld)
      if (c.geometry !== g || Array.isArray(c.material) === !g.groups.length) { c.geometry = g; c.material = g.groups.length ? g.groups.map((_, i) => (s.skip?.(i) ? NONE : s.material)) : s.material }
    }
    this.on.uOwnOn.value = any ? 1 : 0; if (!any) return
    if (!this.map || this.map.width !== main.width || this.map.height !== main.height) { this.map?.dispose(); this.map = new THREE.WebGLRenderTarget(main.width, main.height, { format: THREE.RedFormat, type: THREE.UnsignedByteType, depthBuffer: false, stencilBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.on.tOwn.value = this.map.texture }
    sharpUniforms.tDepth.value = main.depthTexture; sharpUniforms.uNF.value.set(camera.near, camera.far)
    r.setRenderTarget(this.map); r.render(this.scene, camera)
  }
}
