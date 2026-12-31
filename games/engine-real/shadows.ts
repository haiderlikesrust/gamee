import * as THREE from 'three'
import { DICE, TICK } from './steady'
import { SunLight } from 'three/addons/lights/SunLight.js'

// Sun shadows in three cascades. Each cascade is a ball of fixed size in front of
// the camera, moved in whole texels, so nothing crawls while you walk, turn or
// zoom. Edges are sharp where things touch the ground and widen with the distance
// to whatever casts the shadow, the way a real sun does it.
// The near one is drawn in every frame, the others in turns: they hold still in
// the world, so nobody sees it, and it saves more than half of the work.

export const CASCADES = 3
/** Column of each cascade in the map. The near one is in the middle, so that it touches both others. */
const COLUMN = [1, 0, 2], ALL = [0, 1, 2], TURNS = [[0, 1], [0, 2], [0, 1], [0]], SLOW = [[0, 1], [0], [0, 2], [0]]
export type Reach = [number, number, number]
/** Metres from the camera each cascade covers, from the weakest quality to the strongest. */
const REACH: readonly Reach[] = [[8, 30, 60], [8, 30, 85], [8, 30, 115]]
/** Lowest height, in metres, that sees the sun, for a square of land around the origin. map: one number per corner of the land, row by row, z then x, see sunMap(). size: metres a side. */
export interface SunMap {
  map: THREE.Texture; size: number
  /** Metres from the eye at which the table takes over. Default 0: everywhere. For a table with the crowns of a wood in it, which is far too coarse to look at from near. */ from?: number
  /** Share of the sun that still comes through where the table says shade. Default 0. Crowns let some through. */ through?: number
}

/**
 * Things that only some games ask for. Each adds a line in front of every shader and a letter to its key,
 * so a game that asks for nothing gets the very same shaders as before.
 */
export const extras = {
  head: '', key: '', /** Counts the changes. */ change: 0,
  uniforms: { tRlLand: { value: null as THREE.Texture | null }, /** Half a side, corners per metre, corners a side, half the soft edge in metres. */ uRlLand: { value: new THREE.Vector4(0, 1, 1, 0.45) }, uRlGlint: { value: 1e9 }, /** Where the table takes over in metres, and what comes through. */ uRlDeep: { value: new THREE.Vector2(0, 0) } },
  /** Whether a material has a place for them. A pass over the whole picture has no light, and is not built again for it. */
  in(m: THREE.Material) { const s = m as THREE.ShaderMaterial & THREE.RawShaderMaterial; return !s.isRawShaderMaterial && (!s.isShaderMaterial || /RL_|<lights|<shadow|getSunShadow/.test(s.fragmentShader)) },
  /** Asks for a part or gives it up. True when the shaders have to be built again. */
  ask(name: 'RL_SUNMAP' | 'RL_GLINT', on: boolean) {
    const line = `#define ${name}\n`
    if (this.head.includes(line) === on) return false
    this.head = on ? this.head + line : this.head.replace(line, ''); this.key = this.head.replace(/#define RL_|\n/g, ' ').trim().toLowerCase(); this.change++
    return true
  },
}
/** How far toward the sun things still cast into the picture. */
const BACK = 150

const M = new THREE.Matrix4(), RIGHT = new THREE.Vector3(), UP = new THREE.Vector3(), DIR = new THREE.Vector3(), C = new THREE.Vector3(), F = new THREE.Vector3(), ZERO = new THREE.Vector3(), Q = new THREE.Quaternion(), EYE = new THREE.Vector3()
/** One size of the middle map to the next while somebody looks through a glass. */
const STEP = 1.25

/** Column of a cascade in the shader. */
const GLSL_COLUMN = 'float rlColumn(int i){ return i == 0 ? 1. : i == 1 ? 0. : 2.; }'
interface Parts { _frameExtents: THREE.Vector2; _viewportCount: number; _viewports: THREE.Vector4[]; _updateMatrix(c: THREE.Camera, m: THREE.Matrix4, f: THREE.Frustum, v: THREE.Vector4): void }

/** What the widest map sees. Wheels, posts and guns are a few dots there and each would cost a call of its own, so they are left out. People stay. */
const BALL = new THREE.Sphere()
class Wide extends THREE.Frustum {
  override intersectsObject(o: THREE.Object3D) {
    const { geometry: g, isSkinnedMesh, isInstancedMesh } = o as THREE.SkinnedMesh & { isInstancedMesh?: boolean }
    if (g && !isSkinnedMesh && !isInstancedMesh) { if (!g.boundingSphere) g.computeBoundingSphere(); if (BALL.copy(g.boundingSphere!).applyMatrix4(o.matrixWorld).radius < 1.6) return false }
    return super.intersectsObject(o)
  }
}

/** Shadow settings of the real sun. three.js draws the maps, this places them. */
export class CascadeShadow extends THREE.LightShadow<THREE.OrthographicCamera> {
  readonly isSunLightShadow = true
  /** Half the angle of the light source, in radians. The real sun is 0.0047, haze and clouds make it wider. */
  softness = 0.011
  /** Half the diagonal of the view at one metre. It only grows, so aiming down sights and sprinting do not change the maps. */
  private wide = 0.9
  /** Reach of the cascades by quality, 0 to 2. For a game that wants to choose every number. */
  reaches: Reach[] = REACH.map((r) => [...r])
  /** Set by the sky, which knows when the quality changes. */ quality = 2
  /** Metres each cascade covers. Set it to the numbers for a strong machine: on the others the last one shrinks by as much as the usual one. */
  get reach(): Reach { return this.reaches[this.quality]! }
  set reach(r: Reach) { this.reaches = REACH.map((u) => [r[0], r[1], Math.max(r[1] * 1.2, (r[2] * u[2]) / REACH[2]![2])]); this.stale = true }
  /** Shade of the land itself, for everything beyond the last cascade and for hills outside of it. */
  get sunMap(): SunMap | null { return this.land }
  set sunMap(m: SunMap | null) {
    // Games with such a land ask for the limit too, but later, and then every shader would be built twice. Without a number it limits nothing.
    this.land = m; extras.ask('RL_SUNMAP', !!m); if (m) extras.ask('RL_GLINT', true)
    if (!m) return
    const n = (m.map.image as { width: number }).width, u = extras.uniforms; u.uRlDeep.value.set(m.from ?? 0, m.through ?? 0); u.tRlLand.value = m.map; u.uRlLand.value.set(m.size / 2, cornersOf(n) / m.size, n, 0.45)
  }
  private land: SunMap | null = null
  /**
   * Things that move fast: vehicles. They are drawn into every map in every picture, while the still world waits for its turn,
   * so that their shadow never trails behind. Give simple shapes with castShadow. One that is not visible itself shows only as a shadow;
   * to take it away, remove it from the list or hide what it hangs on. They do not cast a second time with the world.
   */
  readonly movers: THREE.Object3D[] = []
  /**
   * For somebody who looks through a glass: the finest map lies round this ball instead of in front of the eye, and the middle one
   * covers everything on the way to it. Move `at` with the animal, keep the radius. null, as always: at the camera. Up to 180 m away.
   */
  focus: { at: THREE.Vector3; radius: number } | null = null
  /** The maps hold something old: all of them are drawn again. */ stale = false
  /** Keeps the cascades where they are while the movers are drawn. */ hold = false
  private cams: THREE.OrthographicCamera[] = []
  readonly matrices: THREE.Matrix4[] = []
  private frusta: THREE.Frustum[] = []
  /** Read by three.js and the shader: depth per metre, map share per metre, softness, metres per texel. */
  readonly _cascadeData: THREE.Vector4[] = []

  private readonly sizes: number[] = []; private readonly centres: THREE.Vector3[] = []; private readonly sun = new THREE.Vector3(); private turn = 0; private size = 0
  /** Weak machines draw the wide cascades less often. */ slow = false
  private faces: readonly number[] = ALL; private planned = false
  /** Maps that were drawn last. */ get last() { return this.faces }
  /** Dots of a map that a ball can throw its shadow on: map, left, bottom, right, top. */
  place(i: number, b: THREE.Sphere): [number, number, number, number, number] | null {
    const w = this.mapSize.x, k = this._cascadeData[i]!, r = b.radius * k.y * w + 3, left = COLUMN[i]! * w
    C.copy(b.center).applyMatrix4(this.matrices[i]!); const x = C.x * CASCADES * w, y = C.y * w, x0 = Math.max(left, Math.floor(x - r)), x1 = Math.min(left + w, Math.ceil(x + r)), y0 = Math.max(0, Math.floor(y - r)), y1 = Math.min(w, Math.ceil(y + r))
    return x1 > x0 && y1 > y0 ? [i, x0, y0, x1, y1] : null
  }

  /** The fitting of a cascade: middle, reach and size. */
  private fit(i: number, near: number) { const far = this.reach[i]!, k = this.wide, mid = Math.min(far, ((near + far) / 2) * (1 + k * k)); return { far, mid, r: Math.max(Math.hypot(far - mid, far * k), Math.hypot(mid - near, near * k)) } }
  /** Puts the middle of a map into `to` and says how big it is. F is where the view goes. */
  private lay(i: number, near: number, view: THREE.Camera, to: THREE.Vector3) {
    const { far, mid, r } = this.fit(i, near), ball = i < 2 ? this.focus : null; to.setFromMatrixPosition(view.matrixWorld)
    if (!ball) { to.addScaledVector(F, mid); return { far, r } }
    if (!i) { to.copy(ball.at); return { far, r: ball.radius } }
    // From the eye to the far side of the ball, as wide as the glass shows it. Its size goes in steps, or its shadows would crawl while the glass comes up.
    const e = view.projectionMatrix.elements, k = Math.hypot(1 / e[0]!, 1 / e[5]!), end = EYE.copy(ball.at).sub(to).dot(F) + ball.radius, m = Math.min(end, (end / 2) * (1 + k * k)); to.addScaledVector(F, m)
    return { far, r: STEP ** Math.ceil(Math.log(Math.max(m, Math.hypot(end - m, end * k), to.distanceTo(ball.at) + ball.radius * 1.15 + 0.5)) / Math.log(STEP)) }
  }

  constructor() {
    super(new THREE.OrthographicCamera(-5, 5, 5, -5, 0.5, 500))
    const p = this as unknown as Parts
    p._frameExtents.set(CASCADES, 1); p._viewportCount = CASCADES; p._viewports.length = 0
    for (let i = 0; i < CASCADES; i++) {
      this.cams.push(new THREE.OrthographicCamera()); this.matrices.push(new THREE.Matrix4()); this.frusta.push(i === CASCADES - 1 ? new Wide() : new THREE.Frustum()); this._cascadeData.push(new THREE.Vector4())
      p._viewports.push(new THREE.Vector4(COLUMN[i]!, 0, 1, 1)); this.centres.push(new THREE.Vector3(1e9, 0, 0))
    }
    this.mapSize.set(1536, 1536)
  }

  // three.js asks for the number of maps once before it draws them, and again when it hands all of them to the materials.
  override getViewportCount() { return this.planned ? this.faces.length : CASCADES }
  override getViewport(face: number) { return (this as unknown as Parts)._viewports[this.faces[face]!]! }
  override getCamera(face = 0) { return this.cams[this.faces[face]!]! }
  override getFrustum(face = 0) { return this.frusta[this.faces[face]!]! }
  getMatrix(i = 0) { return this.matrices[i]! }
  /** Call it right before a frame that draws shadows: picks whose turn it is, and who cannot wait because the view has moved on. */
  plan(light: THREE.Light, view: THREE.Camera) {
    const e = view.projectionMatrix.elements, wide = Math.min(1.7, Math.hypot(1 / e[0]!, 1 / e[5]!)), grown = wide > this.wide * 1.001
    if (grown) this.wide = wide * 1.03
    this.planned = light.castShadow && light.visible; this.faces = (this.slow ? SLOW : TURNS)[(this.turn = (this.turn + 1) % 4)]!
    DIR.setFromMatrixPosition(light.matrixWorld).normalize(); F.set(0, 0, -1).transformDirection(view.matrixWorld)
    if (grown || this.stale || !this.map || this.size !== this.mapSize.x || DIR.distanceToSquared(this.sun) > 1e-8) { this.faces = ALL; return }
    // Only one of the wide ones is drawn in a picture, or that picture takes much longer than the others. The one the view has left furthest goes first.
    let near = 0, worst = 0.1, next = 0
    for (let i = 0; i < CASCADES; i++) { const { far, r } = this.lay(i, near, view, C); let off = C.distanceTo(this.centres[i]!) / r; if (i === 1 && r !== this.sizes[i]) off = Math.max(off, 0.5); if (i && off > worst) { worst = off; next = i } near = far * 0.9 }
    // Somewhere else altogether, or turned round at once: nothing of the old maps is of use.
    if (worst > 0.55) this.faces = ALL; else if (next && !this.faces.includes(next)) this.faces = [0, next]
  }

  override updateMatrices(light: THREE.Light, view?: THREE.Camera) {
    if (!view) return
    this.planned = false
    if (this.hold) { this.faces = ALL; return }
    this.stale = false
    DIR.setFromMatrixPosition(light.matrixWorld).normalize(); this.sun.copy(DIR); this.size = this.mapSize.x
    // Clearing keeps the maps that are not drawn this time.
    const map = this.map, w = this.mapSize.x, left = Math.min(...this.faces.map((i) => COLUMN[i]!))
    if (map) { map.scissorTest = this.faces.length < CASCADES; map.scissor.set(left * w, 0, this.faces.length * w, this.mapSize.y) }
    UP.set(0, 1, 0); if (Math.abs(DIR.y) > 0.99) UP.set(0, 0, 1)
    M.lookAt(DIR, ZERO, UP); Q.setFromRotationMatrix(M); M.extractBasis(RIGHT, UP, F)
    F.set(0, 0, -1).transformDirection(view.matrixWorld)
    let near = 0
    for (let i = 0; i < CASCADES; i++) {
      const { far, r } = this.lay(i, near, view, C); near = far * 0.9
      if (!this.faces.includes(i)) continue
      const texel = (2 * r) / this.mapSize.x, cam = this.cams[i]!
      this.centres[i]!.copy(C); this.sizes[i] = r
      const x = Math.round(C.dot(RIGHT) / texel) * texel, y = Math.round(C.dot(UP) / texel) * texel, z = C.dot(DIR) + BACK + r
      cam.position.set(0, 0, 0).addScaledVector(RIGHT, x).addScaledVector(UP, y).addScaledVector(DIR, z)
      cam.quaternion.copy(Q)
      cam.left = cam.bottom = -r; cam.right = cam.top = r; cam.near = 0.5; cam.far = BACK + r * 2.6
      cam.coordinateSystem = this.camera.coordinateSystem
      cam.updateProjectionMatrix(); cam.updateMatrixWorld()
      const p = this as unknown as Parts
      p._updateMatrix(cam, this.matrices[i]!, this.frusta[i]!, p._viewports[i]!)
      this._cascadeData[i]!.set(1 / (cam.far - cam.near), 1 / (2 * r), this.softness, texel)
    }
  }
}

/**
 * Shade of a whole land in one pass along the sun: per corner of the table the lowest height, in metres, that still sees the sun.
 * heights: n x n, row by row, z then x, size metres a side around the origin. to: the sun. out is used again when given.
 */
export function sunMap(heights: ArrayLike<number>, o: { n: number; size: number; unit?: number; to: THREE.Vector3; out?: Float32Array }): Float32Array {
  const { n, unit = 1 } = o, out = o.out ?? new Float32Array(n * n)
  const cell = o.size / cornersOf(n), len = Math.hypot(o.to.x, o.to.z), drop = o.to.y / Math.max(len, 1e-6)
  if (len < 1e-3) { for (let k = 0; k < n * n; k++) out[k] = heights[k]! * unit - UNDER; return out }
  // Walks away from the sun, a row at a time, along the axis the light follows more. Every corner asks the row before how high its shade still is.
  const dx = -o.to.x / len, dz = -o.to.z / len, alongX = Math.abs(dx) > Math.abs(dz), main = alongX ? dx : dz, side = (alongX ? dz : dx) / Math.abs(main), step = alongX ? 1 : n, cross = alongX ? n : 1
  const fall = (cell / Math.abs(main)) * drop, whole = Math.floor(-side), part = -side - whole
  for (let r = 0; r < n; r++) {
    const row = (main > 0 ? r : n - 1 - r) * step, before = row - Math.sign(main) * step
    for (let c = 0; c < n; c++) {
      const k = row + c * cross, own = heights[k]! * unit - UNDER
      if (!r) { out[k] = own; continue }
      const a = c + whole, p = a >= 0 && a < n ? before + a * cross : -1, q = a + 1 >= 0 && a + 1 < n ? before + (a + 1) * cross : -1
      const high = (i: number) => (i < 0 ? -1e4 : Math.max(out[i]!, heights[i]! * unit))
      const x = high(p), y = high(q), shade = (x < -9e3 ? y : y < -9e3 ? x : x + (y - x) * part) - fall
      out[k] = shade > own ? shade : own
    }
  }
  return out
}
/** Corners of a table along one side, without the last row that some tables have too many. */
const cornersOf = (n: number) => n - (n & 1)
/** The ground never shades itself, but everything this far below it lies in the dark: a tunnel, a cellar. */
const UNDER = 1.6

/** Shade of the land for a shader. 1 is sun. RL_EYE: where the eye is, RL_LAND_AT(p): the place to ask for the point p. */
export const LAND_SUN = /* glsl */ `
#ifndef RL_EYE
#define RL_EYE cameraPosition
#endif
#ifndef RL_LAND_AT
#define RL_LAND_AT(p) p
#endif
uniform highp sampler2D tRlLand; uniform vec4 uRlLand; uniform vec2 uRlDeep;
float rlLandSun(vec3 p){
  vec2 g = (p.xz + uRlLand.x) * uRlLand.y; float n = uRlLand.z - 1.; if (min(g.x, g.y) < 0. || max(g.x, g.y) > n) return 1.;
  ivec2 a = ivec2(g), b = min(a + 1, ivec2(n)); vec2 f = g - vec2(a);
  float low = mix(mix(texelFetch(tRlLand, a, 0).r, texelFetch(tRlLand, ivec2(b.x, a.y), 0).r, f.x), mix(texelFetch(tRlLand, ivec2(a.x, b.y), 0).r, texelFetch(tRlLand, b, 0).r, f.x), f.y);
  float sun = smoothstep(-uRlLand.w, uRlLand.w, p.y - low);
  return uRlDeep.x > 0. ? mix(1., max(sun, uRlDeep.y), smoothstep(uRlDeep.x * .8, uRlDeep.x, distance(p, RL_EYE))) : max(sun, uRlDeep.y);
}`

const RECTS = 64
/**
 * Draws the movers of the sun's shadow into every map in every picture. The still world goes into maps of its own, in turns as always.
 * From there only the places are copied that were drawn anew or where a mover stood in the last picture.
 */
export class MoverShadows {
  /** The eye of the player. Pictures for anything else, mirrors and rehearsals, leave the movers alone. */ eye: THREE.Camera | null = null
  private still: THREE.WebGLRenderTarget | null = null; private live: THREE.WebGLRenderTarget | null = null; private busy = false
  private readonly bag = new THREE.Object3D(); private readonly balls = new WeakMap<THREE.Object3D, THREE.Sphere>()
  /** Where movers were drawn in the last picture: map, then left, bottom, right, top in dots. */ private old: [number, number, number, number, number][] = []
  private readonly rects = new THREE.BufferAttribute(new Float32Array(RECTS * 18), 3); private readonly copy: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; private readonly stage = new THREE.Scene(); private readonly flat = new THREE.Camera()

  constructor(private readonly r: THREE.WebGLRenderer, private readonly sky: () => { sun: THREE.DirectionalLight; shadow: CascadeShadow } | null) {
    this.copy = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', this.rects.setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute), new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: { t: { value: null } }, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'uniform highp sampler2D t; void main(){ gl_FragDepth = texelFetch(t, ivec2(gl_FragCoord.xy), 0).r; }',
      depthFunc: THREE.AlwaysDepth, colorWrite: false, side: THREE.DoubleSide, toneMapped: false,
    }))
    this.copy.frustumCulled = false; this.stage.add(this.copy); this.stage.matrixWorldAutoUpdate = false
    type Draw = (lights: THREE.Light[], scene: THREE.Object3D, camera: THREE.Camera) => void
    const maps = r.shadowMap as unknown as { render: Draw; autoUpdate: boolean; needsUpdate: boolean }, draw = maps.render.bind(maps) as Draw
    maps.render = (lights, scene, camera) => {
      if (this.busy) return
      const s = this.sky(), shadow = s?.shadow, due = maps.autoUpdate || maps.needsUpdate
      if (!s || !shadow || camera !== this.eye || !lights.includes(s.sun) || (!this.still && !shadow.movers.length)) { if (due && this.still && shadow && lights.includes(s!.sun)) shadow.stale = true; draw(lights, scene, camera); return }
      this.busy = true
      const list = shadow.movers.filter(shown), seen = shadow.movers.map((o) => o.visible), auto = maps.autoUpdate
      try {
        const fresh = this.prepare(shadow), live = this.live!, still = this.still!
        for (const o of shadow.movers) o.visible = false
        if (fresh || due) {
          if (fresh) { shadow.stale = true; if (!due) shadow.plan(s.sun, camera) }
          maps.needsUpdate = true; shadow.map = still; draw(lights, scene, camera); shadow.map = live
        }
        // What was drawn anew, and where the movers were.
        const drawn = fresh ? ALL : due ? shadow.last : [], w = shadow.mapSize.x, now: typeof this.old = []
        const back = [...drawn.map((i): (typeof this.old)[0] => [i, COLUMN[i]! * w, 0, (COLUMN[i]! + 1) * w, w]), ...this.old.filter((q) => !drawn.includes(q[0]))]
        for (const o of list) { o.updateWorldMatrix(true, true); const b = this.ball(o); for (const i of ALL) { const q = shadow.place(i, b); if (q && now.length < RECTS - CASCADES) now.push(q) } }
        this.old = now
        this.restore(back, still, live)
        if (!list.length) return
        for (const o of list) o.visible = true
        this.bag.children = list; shadow.hold = true; maps.needsUpdate = true; live.scissorTest = false
        const clear = this.r.clear; this.r.clear = () => {}
        try { draw([s.sun], this.bag, camera) } finally { this.r.clear = clear; shadow.hold = false; this.bag.children = [] }
      } finally { shadow.movers.forEach((o, i) => { o.visible = seen[i]! }); maps.autoUpdate = auto; maps.needsUpdate = false; this.busy = false }
    }
  }
  /** Two sets of maps, one to draw the still world into and one that the shaders read. True when they are new. */
  private prepare(shadow: CascadeShadow) {
    const w = shadow.mapSize.x * CASCADES, h = shadow.mapSize.y
    if (this.still && shadow.map === this.live && this.still.width === w && this.still.height === h) return false
    this.still?.dispose(); shadow.map?.dispose()
    const make = (live: boolean) => {
      const t = new THREE.WebGLRenderTarget(w, h, { format: THREE.RedFormat, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) }), d = t.depthTexture!
      if (live) { d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter } else d.minFilter = d.magFilter = THREE.NearestFilter
      return t
    }
    this.still = make(false); shadow.map = this.live = make(true); this.old = []
    return true
  }
  private restore(list: typeof this.old, still: THREE.WebGLRenderTarget, live: THREE.WebGLRenderTarget) {
    if (!list.length) return
    const { r, copy } = this, a = this.rects.array as Float32Array, target = r.getRenderTarget(), auto = r.autoClear; let n = 0
    for (const [, x0, y0, x1, y1] of list) for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y0], [x1, y1], [x0, y1]] as const) { a[n++] = (x / live.width) * 2 - 1; a[n++] = (y / live.height) * 2 - 1; a[n++] = 0 }
    this.rects.clearUpdateRanges(); this.rects.addUpdateRange(0, n); this.rects.needsUpdate = true; copy.geometry.setDrawRange(0, n / 3); copy.material.uniforms.t!.value = still.depthTexture
    live.scissorTest = false; r.autoClear = false; r.setRenderTarget(live); r.render(this.stage, this.flat); r.setRenderTarget(target); r.autoClear = auto
  }
  /** Ball around a mover, in its own axes. */
  private ball(o: THREE.Object3D) {
    let b = this.balls.get(o)
    if (!b) {
      // An animal stretches far beyond the box it was built in, so it may bring its own: userData.ball, in its own axes.
      const own = o.userData.ball as THREE.Sphere | undefined; if (own) { this.balls.set(o, own); return SPOT.copy(own).applyMatrix4(o.matrixWorld) }
      const box = new THREE.Box3(), back = new THREE.Matrix4().copy(o.matrixWorld).invert(), m = new THREE.Matrix4(), one = new THREE.Box3()
      o.traverse((c) => { const g = (c as THREE.Mesh).geometry; if (!g || !c.castShadow) return; if (!g.boundingBox) g.computeBoundingBox(); box.union(one.copy(g.boundingBox!).applyMatrix4(m.multiplyMatrices(back, c.matrixWorld))) })
      if (box.isEmpty()) return new THREE.Sphere(new THREE.Vector3().setFromMatrixPosition(o.matrixWorld), 0)
      // Wheels turn and doors open.
      box.getBoundingSphere((b = new THREE.Sphere())); b.radius = b.radius * 1.08 + 0.1; this.balls.set(o, b)
    }
    return SPOT.copy(b).applyMatrix4(o.matrixWorld)
  }
  dispose() { this.still?.dispose(); this.copy.geometry.dispose(); this.copy.material.dispose() }
}
const SPOT = new THREE.Sphere()
/** Whatever it hangs on is there. */
const shown = (o: THREE.Object3D) => { for (let p = o.parent; p; p = p.parent) if (!p.visible) return false; return true }

/** The sun or the moon. Its position is the direction it shines from. */
export function realSun() {
  const s = new SunLight('#ffffff', 1) as unknown as THREE.DirectionalLight, shadow = new CascadeShadow()
  s.castShadow = true
  s.shadow = shadow as unknown as THREE.DirectionalLightShadow
  return { light: s, shadow }
}

/**
 * Shared by every lit material. `j` is the cascade to read, `last` the widest one of
 * the same light, uRlTaps is (search, filter).
 */
export const SHADOW_FUNCTIONS = /* glsl */ `
${GLSL_COLUMN}
${DICE}
#ifdef RL_DICE
float rlNoise(vec2 p){ return fract(52.9829189 * fract(dot(p + ${TICK}, vec2(.06711056, .00583715)))); }
#else
float rlNoise(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
#endif
vec2 rlDisc(int i, float n, float phi){ float a = float(i) * 2.399963 + phi; return vec2(cos(a), sin(a)) * sqrt((float(i) + .5) / n); }
// Place in the map, and how the depth of the surface changes per metre under a wide filter.
void rlPlace(mat4 m, vec4 k, vec3 p, vec3 n, out vec3 c, out vec2 slope){
  vec3 q = mat3(m) * n; c = (m * vec4(p + n * k.w * 1.6, 1.)).xyz;
  slope = clamp(vec2(q.x * ${CASCADES}., q.y) / k.y / max(-q.z / k.x, .12), -5., 5.) * k.x;
}
// How much wider than the real sun a material wants its soft edges: 1 for all but the bark of an old wood.
#ifndef RL_WIDE
#define RL_WIDE 1.
#endif
// Few samples cannot fill a wide soft edge, it would break into dots. A coarser map has texels that fill the space between them.
int rlMap(int j, int last, float r, float texels){ int w = j; for (int i = j + 1; i <= last; i++) if (r > sunShadowCascade[i].w * texels) w = i; return w; }
float rlCascade(sampler2DShadow map, int j, int last, vec3 p, vec3 n, float phi, vec2 taps){
  vec4 k = sunShadowCascade[j]; vec3 c; vec2 slope; rlPlace(sunShadowMatrix[j], k, p, n, c, slope);
  vec2 uv = vec2(k.y / ${CASCADES}., k.y);
  float far = .3, light = 1.; int count = int(taps.y);
  if (taps.x > 0.) {
    // Asks "is something at least this far above me?" at three distances.
    for (int h = 0; h < 3; h++) {
      float d = h == 0 ? .5 : h == 1 ? 2.4 : 9., r = max(d * k.z * RL_WIDE, k.w * 1.5), o = 0.;
      if (h > 0) { k = sunShadowCascade[rlMap(j, last, r, 2.)]; uv = vec2(k.y / ${CASCADES}., k.y); rlPlace(sunShadowMatrix[rlMap(j, last, r, 2.)], k, p, n, c, slope); }
      for (int i = 0; i < 4; i++) { vec2 t = rlDisc(i, 4., phi + float(h)) * r; o += texture(map, vec3(c.xy + t * uv, c.z + dot(slope, t) - d * k.x)); }
      light = o * .25; far = mix(h == 0 ? 1.2 : h == 1 ? 4.5 : 15., far, smoothstep(.25, 1., light));
    }
    // In plain light and deep in the shade a few samples do. The soft edges between get many, or leaves throw dots.
    count = far < .32 ? 5 : light == 0. ? 12 : 26;
  } else far = 2.5;
  float r = max(far * k.z * RL_WIDE, sunShadowCascade[j].w * 1.1), s = 0.;
  if (taps.x <= 0.) r = min(r, k.w * 2.2);
  else { int w = rlMap(j, last, r, 4.); k = sunShadowCascade[w]; uv = vec2(k.y / ${CASCADES}., k.y); rlPlace(sunShadowMatrix[w], k, p, n, c, slope); }
  for (int i = 0; i < count; i++) { vec2 t = rlDisc(i, float(count), phi) * r; s += texture(map, vec3(c.xy + t * uv, c.z + dot(slope, t) - k.w * k.x * .7)); }
  return s / float(count);
}
float rlEdge(vec3 c, int i){ float x = c.x * ${CASCADES}. - rlColumn(i); return min(min(x, 1. - x), min(c.y, 1. - c.y)); }
`

/** One quick sample for things in the air. Needs tSun, uSunM and uSunK. */
export const SHADOW_AIR = /* glsl */ `
uniform highp sampler2DShadow tSun; uniform mat4 uSunM[${CASCADES}]; uniform vec4 uSunK[${CASCADES}];
${GLSL_COLUMN}
float sunAt(vec3 p){
  for (int i = 0; i < ${CASCADES}; i++) {
    vec3 c = (uSunM[i] * vec4(p, 1.)).xyz; float x = c.x * ${CASCADES}. - rlColumn(i);
    if (min(min(x, 1. - x), min(c.y, 1. - c.y)) > .01) return texture(tSun, vec3(c.xy, c.z - .1 * uSunK[i].x));
  }
  return 1.;
}
`

/** Replaces the two-cascade sun shadow of three.js. */
export const SHADOW_SUN = /* glsl */ `
#ifdef RL_SUNMAP
${LAND_SUN}
#endif
float getSunShadow(sampler2DShadow shadowMap, SunLightShadow sunLightShadow, int shadowIndex){
#ifdef GUN_VIEW
  // Hands and gun cover a few centimetres of the map. The noise of the soft edge would lie on them like cloth, so they ask in fixed places.
  int g = shadowIndex * SUN_LIGHT_CASCADES; vec3 at = (sunShadowMatrix[g] * vec4(vSunShadowWorldPosition.xyz, 1.)).xyz; vec4 gk = sunShadowCascade[g]; float lit = 0.;
  for (int i = 0; i < 16; i++) lit += texture(shadowMap, vec3(at.xy + rlDisc(i, 16., 0.) * max(.08, gk.w * 2.5) * vec2(gk.y / ${CASCADES}., gk.y), at.z - .06 * gk.x));
  return mix(1., lit / 16., sunLightShadow.shadowIntensity);
#else
  vec3 p = vSunShadowWorldPosition.xyz, n = normalize(vSunShadowWorldNormal);
  // Every pixel reads one cascade. Where two meet, noise mixes them. Reading both made the shader three times as big.
  float edge = .02 + .05 * rlNoise(gl_FragCoord.yx + 31.7); int j = -1;
  for (int i = SUN_LIGHT_CASCADES - 1; i >= 0; i--) { int k = shadowIndex * SUN_LIGHT_CASCADES + i; if (rlEdge((sunShadowMatrix[k] * vec4(p, 1.)).xyz, i) > edge) j = k; }
#ifdef RL_SUNMAP
  float land = rlLandSun(RL_LAND_AT(p)); if (land <= 0. || j < 0) return mix(1., land, sunLightShadow.shadowIntensity);
  return mix(1., min(land, rlCascade(shadowMap, j, shadowIndex * SUN_LIGHT_CASCADES + SUN_LIGHT_CASCADES - 1, p, n, rlNoise(gl_FragCoord.xy) * 6.2831853, uRlTaps)), sunLightShadow.shadowIntensity);
#endif
  if (j < 0) return 1.;
  return mix(1., rlCascade(shadowMap, j, shadowIndex * SUN_LIGHT_CASCADES + SUN_LIGHT_CASCADES - 1, p, n, rlNoise(gl_FragCoord.xy) * 6.2831853, uRlTaps), sunLightShadow.shadowIntensity);
#endif
}
`
