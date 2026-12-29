import * as THREE from 'three'
import { clamp, damp, lerp, smooth, toColor, type ColorLike, type Vec3 } from '../engine/math'
import type { Weapon } from '../engine/models'
import type { Ctx } from '../engine/types'
import { Field, Forge, gunMaterial, gunUniforms, paint } from './gunparts'
import { DESIGNS, GUN_KINDS, gunParts, SHELL, type GunKind, type PartMesh } from './guns'
import { Arm, grasp, handTurn, POSES, press, skinArms, type HandLook } from './hands'
import { finish, Later } from './later'
import { NOTHING } from './soldier'
import { casing, muzzle, type GunKind as Barrel } from './muzzle'
import { GUN_STATS, HOLDS, Motion, MOVES, sample, type Clip, type Grip, type GunState, type GunStats, type Hold } from './recoil'
import { gunSound, sound } from './sounds'

// The gun in the player's own hands. It has its own lens, its own shadow and
// its own contact shading, and two gloved arms that hold and work it.
// Inside the view +X is left, +Y is up, +Z is ahead, in metres from the eye.

const fields = new Map<GunKind, Field>()
export const fieldOf = (kind: GunKind, parts: PartMesh[]) => { let f = fields.get(kind); if (!f) { f = finish(Field.of(parts)); fields.set(kind, f) } return f }
const P = new THREE.Vector3(), P2 = new THREE.Vector3(), P3 = new THREE.Vector3(), M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), QA = new THREE.Quaternion(), QB = new THREE.Quaternion(), EU = new THREE.Euler(), ONE = new THREE.Vector3(1, 1, 1), BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)

/** Own light of the gun: a shadow map just for it, and the materials that read it. */
export class Stage {
  readonly u = gunUniforms()
  readonly gunMat = gunMaterial(this.u, { view: true }); readonly markMat = gunMaterial(this.u, { view: true, marks: true }); readonly skinMat = gunMaterial(this.u, { view: true, rest: true })
  private map: THREE.WebGLRenderTarget; private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2); private booth = new THREE.Scene(); private flat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide })
  readonly box = new THREE.Box3()
  constructor(size = 1024) {
    const d = new THREE.DepthTexture(size, size, THREE.UnsignedIntType); d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter
    this.map = new THREE.WebGLRenderTarget(size, size, { depthTexture: d, stencilBuffer: false }); this.u.tSun.value = d
    this.booth.matrixWorldAutoUpdate = false
  }
  clear() { this.booth.clear() }
  /** Lets a mesh throw a shadow on the gun and the hands. */
  cast(m: THREE.Mesh) {
    const s = m as THREE.SkinnedMesh, g = (m.geometry.userData.shade as THREE.BufferGeometry | undefined) ?? m.geometry, p = s.isSkinnedMesh ? new THREE.SkinnedMesh(g, this.flat) : new THREE.Mesh(g, this.flat)
    if (s.isSkinnedMesh) (p as unknown as THREE.SkinnedMesh).bind(s.skeleton, s.bindMatrix)
    p.matrixAutoUpdate = p.matrixWorldAutoUpdate = false; p.matrixWorld = m.matrixWorld; p.frustumCulled = false; p.userData.of = m
    this.booth.add(p)
  }
  /** Draws the shadow map. sun points toward the light in world space. */
  shade(r: THREE.WebGLRenderer, gun: THREE.Object3D, sun: THREE.Vector3 | null) {
    this.u.uSunOn.value = sun ? 1 : 0
    if (!sun) return
    const c = this.cam, b = this.box
    c.position.copy(sun).multiplyScalar(2).add(P.setFromMatrixPosition(gun.matrixWorld)); c.up.set(0, 1, 0); if (Math.abs(sun.y) > 0.97) c.up.set(0, 0, 1)
    c.lookAt(P); c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert()
    let l = 9, rr = -9, t = -9, bo = 9, n = 99, f = -99
    M.multiplyMatrices(c.matrixWorldInverse, gun.matrixWorld)
    for (let i = 0; i < 8; i++) { P.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(M); l = Math.min(l, P.x); rr = Math.max(rr, P.x); bo = Math.min(bo, P.y); t = Math.max(t, P.y); n = Math.min(n, -P.z); f = Math.max(f, -P.z) }
    c.left = l; c.right = rr; c.bottom = bo; c.top = t; c.near = n - 0.3; c.far = f + 0.1; c.updateProjectionMatrix()
    this.u.uSunMatrix.value.copy(BIAS).multiply(c.projectionMatrix).multiply(M)
    for (const p of this.booth.children) p.visible = (p.userData.of as THREE.Object3D).visible
    const target = r.getRenderTarget(), auto = r.shadowMap.autoUpdate, needs = r.shadowMap.needsUpdate, clear = r.autoClear
    r.shadowMap.autoUpdate = r.shadowMap.needsUpdate = false; r.autoClear = true; r.setRenderTarget(this.map); r.render(this.booth, c); r.setRenderTarget(target); r.shadowMap.autoUpdate = auto; r.shadowMap.needsUpdate = needs; r.autoClear = clear
  }
  dispose() { this.map.dispose(); this.map.depthTexture?.dispose(); this.flat.dispose(); for (const m of [this.gunMat, this.markMat, this.skinMat]) m.dispose() }
}

// ---- Glass --------------------------------------------------------------------

/** Glass of a sight: a dot that stays on the target wherever the eye is, or the magnified picture of a scope. */
function lensMaterial(kind: 'dot' | 'ring' | 'scope', u: ReturnType<typeof gunUniforms>) {
  const scope = kind === 'scope'
  const own = { tView: { value: null as THREE.Texture | null }, uOn: { value: 0 }, uTanView: { value: 0.1 }, uAt: { value: new THREE.Vector3() }, uR: { value: 0.01 }, uEye: { value: new THREE.Vector3() }, uLit: { value: 1 }, uAmbient: { value: new THREE.Color(0.3, 0.33, 0.37) }, uZoomed: { value: 0 }, uPxl: { value: 0.001 }, uPush: { value: 0 } }
  const m = new THREE.ShaderMaterial({
    uniforms: { ...own, uToGun: u.uToGun, uProj: u.uProj, tColor: u.tColor }, transparent: true, depthWrite: scope, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, defines: kind === 'dot' ? {} : { [kind.toUpperCase()]: '' },
    // The picture in a scope counts as far away, so that only the tube around it goes out of focus.
    vertexShader: 'uniform mat4 uProj, uToGun; uniform float uPush; varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vP = (uToGun * w).xyz; gl_Position = uProj * viewMatrix * w; if (uPush > 0.) { vec4 q = uProj * vec4(0., 0., -.7, 1.); gl_Position.z = q.z / q.w * gl_Position.w; } }',
    fragmentShader: /* glsl */ `
precision highp sampler2DArray;
uniform sampler2D tView; uniform sampler2DArray tColor; uniform float uOn, uTanView, uR, uLit, uZoomed, uPxl; uniform vec3 uAt, uEye, uAmbient; varying vec3 vP;
float line(float d, float w){ return 1. - smoothstep(w - uPxl * .7, w + uPxl * .7, abs(d)); }
void main(){
  vec3 d = normalize(vP - uEye); vec2 a = d.xy / max(d.z, .001) * vec2(-1., 1.), q = (vP.xy - uAt.xy) / uR; float rr = length(q), smudge = dot(texture(tColor, vec3(q * .17 + .3, 9.)).rgb, vec3(.33));
#ifdef SCOPE
  // The eye sees the picture through a small round hole; off the axis its edge goes black.
  vec2 off = (uEye.xy - uAt.xy) / uR * vec2(1.) * .55; float edge = 1. - smoothstep(.88, .985, length(q + off)); edge *= 1. - smoothstep(.955, .995, rr);
  vec2 uv = q * vec2(-1., 1.) * .5; float swell = 1. + .05 * rr * rr;
  vec3 c = vec3(texture2D(tView, uv * swell * 1.004 + .5).r, texture2D(tView, uv * swell + .5).g, texture2D(tView, uv * swell * .996 + .5).b);
  c *= mix(1., .55, smoothstep(.5, 1., rr));
  // Cross with ranging ticks, thin in the middle and heavy outside.
  vec2 g = q; float px = uPxl, k = 0.; vec2 b = abs(g);
  k = max(line(g.x, .0022) * step(.02, b.y), line(g.y, .0022) * step(.02, b.x));
  k = max(k, max(line(g.x, .011) * step(.52, b.y), line(g.y, .011) * step(.52, b.x)));
  for (int i = 1; i < 6; i++) { float s = float(i) * .088; k = max(k, max(line(b.x - s, .0018) * step(b.y, i == 5 ? .03 : .016), line(g.y + s, .0018) * step(b.x, i == 5 ? .05 : .03 - .002 * float(i)))); }
  float dotR = 1. - smoothstep(.006 - px, .006 + px, rr);
  vec3 pic = c * (1. - k * .96); pic = mix(pic, vec3(1., .07, .03) * uLit * 1.6, dotR);
  pic *= edge;
  vec3 dead = uAmbient * (.012 + .05 * smudge) * (1. - rr * .6) + uAmbient * mix(vec3(.13, .2, .19), vec3(.17, .13, .24), rr) * smoothstep(.16, 0., abs(length(q - vec2(-.35, -.5)) - 1.12)) * smoothstep(1., .55, rr) * .3;
  vec3 res = mix(dead, pic + uAmbient * smudge * .012, uOn);
  gl_FragColor = vec4(res, 1.);
#else
  float w = max(uPxl, .0003), far = length(a), lit = 1. - smoothstep(.0018 - w * .55, .0018 + w * .55, far);
#ifdef RING
  // Ring with four ticks, to judge how far a rocket drops.
  vec2 t = abs(a); lit = max(lit, .8 * max(1. - smoothstep(.0002, .0002 + w, abs(far - .0125)), (1. - smoothstep(.0002, .0002 + w, min(t.x, t.y))) * step(.0125, far) * step(far, .0165)));
#endif
  // Coated glass: takes a little light, gives a breath of blue back, violet along the edge.
  float rim = smoothstep(.8, 1., max(abs(q.x) * .848, abs(q.y))), sheen = smoothstep(.5, 0., abs(q.x * .5 + q.y - .75)) * .5 + .5, dirt = smudge * (.006 + .04 * rim);
  vec3 col = uAmbient * (mix(vec3(.16, .34, .44), vec3(.34, .27, .5), rim) * (.016 * sheen + .04 * rim) + dirt * .4);
  // The lamp burns the middle of its dot nearly white, so that it also shows on a red roof and before the sky.
  float core = 1. - smoothstep(.0004, .0004 + max(w, .0009), far);
  gl_FragColor = vec4(col + mix(vec3(1., .045, .02) * 3.4, vec3(6.4, 3.1, 2.3), core * core) * uLit * lit + vec3(1., .045, .02) * uLit * exp(-far * 420.) * .13, clamp(.035 + dirt + rim * .12 + lit, 0., 1.));
#endif
}` })
  return { m, own }
}

// ---- One player's rig: arms, light and pictures, kept while the game is open ----

interface Rig { warm: THREE.Group | null; stage: Stage; arms: Later<[Arm, Arm]>; look: string; now: ViewGun | null; dot: ReturnType<typeof lensMaterial>; ring: ReturnType<typeof lensMaterial>; scope: ReturnType<typeof lensMaterial>; view: THREE.WebGLRenderTarget | null; eye: THREE.PerspectiveCamera; poses: Map<string, number[]>; shell: THREE.Mesh; inside: number; probe: number }
const rigs = new WeakMap<object, Rig>()
function rigOf(ctx: Ctx, look: HandLook): Rig {
  let r = rigs.get(ctx); const key = JSON.stringify([look.glove, look.palm, look.guard, look.sleeve, look.sleeveColor])
  const arms = (m: THREE.Material) => new Later<[Arm, Arm]>(function* () { yield* skinArms(); yield; const left = new Arm(1, m, look); yield; return [left, new Arm(-1, m, look)] })
  if (r && r.look !== key) { for (const a of r.arms.done ?? []) a.dispose(); r.arms = arms(r.stage.skinMat); r.look = key }
  if (r) return r
  const stage = new Stage(ctx.renderer.touch ? 512 : 1024), f = new Forge(true)
  // One shotgun shell, for the hand that loads it.
  f.use('plastic', { color: SHELL, rough: 0.5 }).turn([[-0.022, 0], [-0.022, 0.0101], [0.034, 0.0101], [0.0365, 0.0088], [0.0355, 0.004], [0.0345, 0]], { seg: 28 }); f.use('brass').turn([[-0.0345, 0], [-0.0345, 0.0112], [-0.0325, 0.0112], [-0.0318, 0.0103], [-0.019, 0.0103], [-0.0185, 0.0101]], { seg: 28 })
  const shell = new THREE.Mesh(f.build().geometry, stage.gunMat); shell.visible = false
  r = { warm: null, stage, arms: arms(stage.skinMat), look: key, now: null, dot: lensMaterial('dot', stage.u), ring: lensMaterial('ring', stage.u), scope: lensMaterial('scope', stage.u), view: null, eye: new THREE.PerspectiveCamera(), poses: new Map(), shell, inside: 0, probe: 0 }
  rigs.set(ctx, r)
  return r
}

export interface ViewGunLook extends HandLook {
  /** Paint over the gun, and how much of it covers. main is the same, for looks made for the plain engine. */
  coat?: ColorLike; coatAmount?: number; main?: ColorLike
  /** 0 new, 1 used, 2 worn out. */ wear?: number
  /** 0 clean, 1 dusty. */ dust?: number
  /** 0 dry, 1 rain. */ wet?: number
  /** Plays reload, bolt and empty click by itself. Off, because older games play their own. */ sounds?: boolean
}
export interface ViewGun {
  readonly kind: GunKind; readonly stats: GunStats
  /** Added to the camera already. */
  object: THREE.Group; weapon: Weapon; left: THREE.Group
  /** What the hands are doing: reload, cycle, melee, throw, inspect, raise, lower, or null. */
  readonly busy: string | null
  /** Recoil of one shot, works the action too. 1 is a normal shot. last leaves the bolt open. */
  kick(strength?: number, last?: boolean): void
  /** kick, climb of the view, flash, smoke, empty case and sound in one call. */
  fire(o?: { strength?: number; last?: boolean; quiet?: boolean }): void
  /** The trigger falls on nothing. */
  dry(): void
  /** seconds is the whole reload. empty works the bolt as well. shells is for guns that load one at a time. */
  reload(seconds?: number, o?: { empty?: boolean; shells?: number }): number
  /** Stops a reload, so a shell-by-shell gun can fire in between. */
  cancel(): void
  /** Same as in the plain engine: a gun fires, a knife cuts, a grenade is thrown. onHit runs when it lands or leaves the hand. */
  attack(o?: { seconds?: number; onHit?: () => void }): number
  /** Strikes with the gun. */
  melee(o?: { seconds?: number; onHit?: () => void }): number
  inspect(seconds?: number): number
  /** The hands come up from below, as with a new gun. Only the picture: whether he can fire is not asked here. */
  raise?(): number
  /** Lowers the gun and calls then at the bottom. Make the next gun there: it comes up by itself. */
  holster(then?: () => void, seconds?: number): number
  draw(t: number): void
  /** Call every update. Without a state it reads ctx.player. */
  update(dt: number, state?: Partial<GunState>): void
  dispose(): void
}

interface Spot { at: THREE.Vector3; turn: THREE.Quaternion; pose: number[]; axis: THREE.Vector3; view: boolean }
const spotOf = (g: Grip, pose: number[]): Spot => ({ at: new THREE.Vector3(...g.at), turn: handTurn(g.z, g.y), pose, axis: new THREE.Vector3(...(g.axis ?? [0, -1, 0])), view: !!g.view })
/** Works out how the fingers lie on a gun. Kept, because it takes a few milliseconds. */
function poseOf(rig: Rig, kind: GunKind, name: string, g: Grip): number[] {
  const key = `${kind}:${name}`; let p = rig.poses.get(key)
  if (p) return p
  const at = new THREE.Vector3(...g.at), turn = handTurn(g.z, g.y), side = g.right ? -1 : 1
  p = g.pose && !g.wrap ? [...POSES[g.pose]] : grasp(fieldOf(kind, gunParts(kind)), side, at, turn, POSES[g.pose ?? 'open'], { first: g.press ? 2 : 1, max: g.max, thumb: g.thumb })
  if (g.press) press(side, at, turn, p, 1, new THREE.Vector3(...g.press))
  rig.poses.set(key, p)
  return p
}

/** Builds the shaders of guns in setup, and hands and guns themselves while the menu is open, the first of the list first. Without it, the first change of weapon would stutter. */
export function prepareGuns(ctx: Ctx, kinds: readonly GunKind[] = GUN_KINDS, look: ViewGunLook = {}) {
  const rig = rigOf(ctx, look), poses = (k: GunKind) => { for (const [n, g] of Object.entries(HOLDS[k].spots)) poseOf(rig, k, n, g) }
  rig.arms.ask(1)
  kinds.forEach((k, i) => {
    new Later(function* () { const parts = gunParts(k); yield; if (!fields.has(k)) fields.set(k, yield* Field.of(parts)); poses(k); return true }).ask(i ? 2 : 1)
  })
  if (rig.now || rig.warm) return
  // Never drawn, only there when the engine builds the shaders of the level at the end of setup.
  const { stage } = rig, part = gunParts('rifle').find((p) => p.marks)!, pane = new THREE.PlaneGeometry(0.01, 0.01), warm = rig.warm = new THREE.Group(), arm = new THREE.SkinnedMesh(NOTHING, stage.skinMat)
  arm.bind(new THREE.Skeleton([new THREE.Bone()]), new THREE.Matrix4()); warm.add(arm, new THREE.Mesh(part.geometry, stage.gunMat), new THREE.Mesh(part.marks!, stage.markMat), new THREE.Mesh(pane, rig.dot.m), new THREE.Mesh(pane, rig.scope.m))
  if (kinds.includes('launcher')) warm.add(new THREE.Mesh(pane, rig.ring.m))
  for (const m of warm.children) { m.receiveShadow = true; m.userData.sharedGeometry = m.userData.sharedMaterial = true }
  // The shadow of the gun has its own shaders. Drawing it once builds them.
  stage.box.min.set(-0.2, -0.3, -0.3); stage.box.max.set(0.2, 0.2, 0.6); stage.cast(arm); stage.cast(warm.children[1] as THREE.Mesh)
  stage.shade(ctx.renderer.three, warm, new THREE.Vector3(0.3, 0.9, 0.3).normalize()); stage.clear()
  warm.visible = false; ctx.scene.add(warm)
}

/** The gun in the hands of the player. Same calls as ctx.viewModel(kind, look), with more to do. Replaces the one before. */
export function viewGun(ctx: Ctx, kind: GunKind, look: ViewGunLook = {}): ViewGun {
  if (!DESIGNS[kind]) throw new Error(`Unknown gun "${kind}". Kinds: ${GUN_KINDS.join(', ')}`)
  const rig = rigOf(ctx, look), { stage } = rig, u = stage.u, d = DESIGNS[kind], hold: Hold = HOLDS[kind], stats = GUN_STATS[kind], parts = gunParts(kind), field = fieldOf(kind, parts), camera = ctx.camera as THREE.PerspectiveCamera, renderer = ctx.renderer
  rig.now?.dispose(); if (rig.warm) { rig.warm.removeFromParent(); rig.warm = null }
  const object = new THREE.Group(), pivot = new THREE.Group(), gunNode = new THREE.Group(), left = new THREE.Group(), tip = new THREE.Object3D(), port = new THREE.Object3D(), root = new THREE.Object3D()
  pivot.rotation.y = Math.PI; object.add(pivot, tip, port); pivot.add(gunNode, left); gunNode.add(root)
  const [armL, armR] = rig.arms.now()
  pivot.add(armR.mesh); left.add(armL.mesh)

  // ---- Parts and light
  stage.clear()
  const nodes: Record<string, THREE.Object3D> = {}, home: Record<string, THREE.Vector3> = {}, all: THREE.Mesh[] = []
  const show = (m: THREE.Mesh, order: number) => {
    m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true; m.renderOrder = order; m.userData.sharedGeometry = true
    m.onBeforeRender = (r) => { r.getContext().depthRange(0, 0.03) }; m.onAfterRender = (r) => { r.getContext().depthRange(0, 1) }
    all.push(m); return m
  }
  for (const p of parts) {
    const n = p.name === 'body' ? gunNode : new THREE.Group(), m = show(new THREE.Mesh(p.geometry, stage.gunMat), all.length ? -100 : -101)
    if (n !== gunNode) { n.position.copy(p.at); gunNode.add(n) }
    n.add(m); stage.cast(m); nodes[p.name] = n; home[p.name] = p.at
    if (p.marks) n.add(show(new THREE.Mesh(p.marks, stage.markMat), 1))
  }
  for (const a of [armL, armR]) { show(a.mesh, -99); stage.cast(a.mesh) }
  gunNode.add(rig.shell); show(rig.shell, -98); stage.cast(rig.shell); rig.shell.visible = false
  u.tField.value = field.texture; u.uFieldMin.value.copy(field.min); u.uFieldSize.value.copy(field.size)
  stage.box.min.set(-0.22, -0.3, -0.32); stage.box.max.set(0.24, 0.17, Math.max(0.3, d.tip[2]) + 0.05)
  u.uWear.value = look.wear ?? 1; u.uDust.value = look.dust ?? 0.35; u.uWet.value = look.wet ?? 0
  const coat = look.coat ?? look.main; if (coat) { const c = paint(coat); u.uCoat.value.set(c.r, c.g, c.b, look.coatAmount ?? 0.8) } else u.uCoat.value.w = 0

  // ---- Sight
  const lens = d.sight.lens, scope = d.sight.kind === 'scope', glass = lens ? (scope ? rig.scope : kind === 'launcher' ? rig.ring : rig.dot) : null
  let lensMesh: THREE.Mesh | null = null
  if (lens && glass) {
    const g = lens.shape === 'square' ? new THREE.PlaneGeometry(lens.r * 2.36, lens.r * 2.02) : new THREE.CircleGeometry(lens.r, 48)
    lensMesh = new THREE.Mesh(g, glass.m); lensMesh.position.set(...lens.at); lensMesh.rotation.y = Math.PI
    show(lensMesh, 1000); lensMesh.userData.sharedGeometry = false
    glass.own.uAt.value.set(...lens.at); glass.own.uR.value = lens.r; gunNode.add(lensMesh)
  }

  // ---- State
  const move = new Motion(stats.kick), spots: Record<string, Spot> = {}, climb = { up: 0, side: 0 }, own = new Float64Array(8), work = new Float64Array(6), st: GunState = { speed: 0, grounded: true, aim: 0, lookX: 0, lookY: 0 }
  for (const [n, g] of Object.entries(hold.spots)) spots[n] = spotOf(g, poseOf(rig, kind, n, g))
  let clip: Clip | null = null, name: string | null = null, t = 0, length = 1, next = 0, onHit: (() => void) | undefined, onEnd: (() => void) | undefined, open = false, slam = 0, slamV = 0, pull = 0, clock = 0, combo = 0, aimed = 0, gunFov = hold.fov, wait = 0, later: (() => void) | null = null, dead = false, seated = true
  const play = (n: string, c: Clip, seconds: number, end?: () => void) => { if (dead) return seconds; clip = c; name = n; t = 0; length = Math.max(0.05, seconds); next = 0; onEnd = end; later = null; return length }
  const noise = (n: string, volume = 1, pitch = 1) => { if (look.sounds) sound(ctx, n, { volume, pitch }) }
  const hearing: Record<string, () => void> = {
    out: () => { noise('mag-out'); move.push(0, -0.05, 0, -0.25, 0, 0.3) }, in: () => { seated = true; noise('mag-in'); move.push(0, 0.2, 0, 0.9, 0, -0.5) }, bolt: () => noise(hold.pump ? 'pump' : 'bolt', 0.9), home: () => { open = false; move.push(0, 0, 0.18, 0.5, 0, -0.4) }, cloth: () => noise('cloth', 0.8), shell: () => { noise('shell-in'); move.push(0, 0.06, -0.05, 0.35, 0, 0.2) }, hit: () => { onHit?.(); onHit = undefined }, eject: () => eject(), swish: () => noise('cloth', 1.3, 1.25), pin: () => { if (kind === 'grenade') noise('grenade-pin'); else noise('mag-out', 0.6, 1.8) },
  }
  const eject = () => { if (!d.port || kind === 'knife' || kind === 'grenade') return; port.getWorldPosition(P2); camera.getWorldDirection(P3); casing(ctx, P2, P3, { gun: kind as Barrel }) }

  /** Where a hand belongs: name of a spot and how far it has slid along its axis. */
  const placeOf = (s: Spot, slide: number, at: THREE.Vector3, q: THREE.Quaternion) => { at.copy(s.axis).multiplyScalar(slide).add(s.at); q.copy(s.turn); if (!s.view) { at.applyMatrix4(gunNode.matrix); q.premultiply(gunNode.quaternion) } }
  const at = new THREE.Vector3(), turn = new THREE.Quaternion(), pose = new Float32Array(21), shoulder = new THREE.Vector3(), pole = new THREE.Vector3(), held = { at: new THREE.Vector3(), turn: new THREE.Quaternion() }
  const drive = (arm: Arm, keys: Clip['left'], rest: Spot, side: 1 | -1) => {
    let a = rest, b = rest, s0 = 0, s1 = 0, f = 0
    if (keys && clip) { const k = t / length; let i = 0; while (i < keys.length - 2 && k > keys[i + 1]![0]) i++; const x = keys[i]!, y = keys[i + 1]!; a = spots[x[1]] ?? rest; b = spots[y[1]] ?? rest; s0 = x[2] ?? 0; s1 = y[2] ?? 0; f = smooth(clamp((k - x[0]) / Math.max(1e-4, y[0] - x[0]))) }
    placeOf(a, s0, at, turn)
    if (f > 0) { placeOf(b, s1, P2, QB); at.lerp(P2, f); turn.slerp(QB, f) }
    for (let i = 0; i < 21; i++) pose[i] = lerp(a.pose[i]!, b.pose[i]!, f)
    if (side < 0) { const g = pull * (1 - f); pose[6]! += g * 0.05; pose[7]! += g * 0.22; pose[8]! += g * 0.1 }
    arm.setPose(pose)
    if (side > 0) { held.at.copy(at); held.turn.copy(turn) }
    shoulder.set(...(side > 0 ? hold.shoulderL : hold.shoulderR)); pole.set(side * 0.55, -1, side > 0 ? 0.1 : -0.1)
    // Behind a raised pistol the elbows point outwards, so the arms come in from the corners.
    if (hold.small) { const out = smooth(aimed); shoulder.x += side * 0.3 * out; shoulder.y += 0.07 * out; pole.x += side * 1.4 * out }
    arm.reach(at, turn, shoulder, pole, hold.follow)
  }

  /** Runs just before the gun is drawn: lens, shadow, hands, scope picture. */
  const first = all[0]!, sun = new THREE.Vector3(), size = new THREE.Vector2()
  first.onBeforeRender = (r, scene, cam) => {
    const gl = r.getContext(), q = renderer.quality, c = cam as THREE.PerspectiveCamera
    if (cam === rig.eye) { gl.depthRange(0, 0.03); return }
    const wide = clamp(c.aspect / 1.5, 0.55, 1), k = object.parent !== c ? 1 : (Math.tan((c.fov * Math.PI) / 360) / Math.tan((gunFov * Math.PI) / 360)) * wide, e = u.uProj.value.copy(c.projectionMatrix).elements
    e[0]! *= k; e[5]! *= k
    // The camera blurs what is close to the eye. While aiming the gun counts as further away than it is, so that the sight stays sharp and only the rear of the gun goes soft.
    if (object.parent === c) e[14]! /= lerp(1, Math.max(1, (scope ? 0.32 : 0.37) / hold.eye), smooth(aimed))
    u.uToGun.value.copy(gunNode.matrixWorld).invert()
    armL.bodies(u.uHands.value, 0, u.uToGun.value); armR.bodies(u.uHands.value, 3, u.uToGun.value)
    const lit = q > 0 && ctx.sky.sun.visible && ctx.sky.sun.intensity > 0.05
    stage.shade(r, gunNode, lit ? sun.copy(ctx.sky.sunDirection) : null)
    if (glass && lens) {
      const o = glass.own; o.uEye.value.copy(P.setFromMatrixPosition(c.matrixWorld)).applyMatrix4(u.uToGun.value)
      const hemi = ctx.sky.hemi as THREE.HemisphereLight | undefined, bright = 0.25 + (ctx.sky.sun.intensity * 0.22 + (hemi?.intensity ?? 0.6) * 0.35)
      o.uLit.value = bright; o.uAmbient.value.copy(hemi?.color ?? WHITE).multiplyScalar(bright * 0.6)
      r.getDrawingBufferSize(size); const high = Math.max(240, r.getRenderTarget()?.height ?? size.y), dist = Math.max(0.03, Math.abs(o.uEye.value.z - lens.at[2]))
      o.uPxl.value = scope ? (dist * Math.tan((gunFov * Math.PI) / 360) * 2) / wide / high / lens.r : (Math.tan((gunFov * Math.PI) / 360) * 2) / wide / high
      if (scope) { const on = q > 0 ? smooth((aimed - 0.45) / 0.45) : 0; o.uOn.value = on; const far = on > 0.6; o.uPush.value = far ? 1 : 0; glass.m.depthFunc = far ? THREE.AlwaysDepth : THREE.LessEqualDepth; lensMesh!.visible = q > 0 || aimed < 0.5; if (on > 0) magnify(r, scene as THREE.Scene, c, o, (lens.r / dist) * Math.tan((c.fov * Math.PI) / 360) / Math.tan((gunFov * Math.PI) / 360) * wide, q) }
    }
    gl.depthRange(0, 0.03)
  }
  /** The magnified picture: the level once more through a narrow lens. */
  const magnify = (r: THREE.WebGLRenderer, scene: THREE.Scene, c: THREE.PerspectiveCamera, o: (typeof rig.scope)['own'], tan: number, q: number) => {
    const side = q === 2 ? 768 : 448
    if (!rig.view || rig.view.width !== side) { rig.view?.dispose(); rig.view = new THREE.WebGLRenderTarget(side, side, { type: THREE.HalfFloatType, samples: q === 2 ? 4 : 0, stencilBuffer: false }) }
    const e = rig.eye; o.tView.value = rig.view.texture
    e.fov = (Math.atan(tan / (d.sight.zoom ?? 4)) * 360) / Math.PI; e.aspect = 1
    // For a moment after a shot it leaves out what is close, or the flash would fill the glass.
    e.near = pull > 0 ? 1.6 : 0.4; e.far = c.far; e.updateProjectionMatrix()
    e.matrixAutoUpdate = e.matrixWorldAutoUpdate = false
    // It looks where the barrel points, so sway and breathing are felt through the glass.
    M.multiplyMatrices(gunNode.matrixWorld, FLIP); QA.setFromRotationMatrix(M); e.matrixWorld.compose(P.setFromMatrixPosition(c.matrixWorld), QA, ONE); e.matrixWorldInverse.copy(e.matrixWorld).invert()
    const target = r.getRenderTarget(), auto = r.shadowMap.autoUpdate, needs = r.shadowMap.needsUpdate, clear = r.autoClear, was = scene.matrixWorldAutoUpdate
    object.visible = false; scene.matrixWorldAutoUpdate = false; r.shadowMap.autoUpdate = r.shadowMap.needsUpdate = false; r.autoClear = true
    r.setRenderTarget(rig.view); r.render(scene, e); r.setRenderTarget(target)
    object.visible = true; scene.matrixWorldAutoUpdate = was; r.shadowMap.autoUpdate = auto; r.shadowMap.needsUpdate = needs; r.autoClear = clear
  }

  const slide = (n: string, x: number, y: number, z: number) => { const o = nodes[n]; if (o) { const h = home[n]!; o.position.set(h.x + x, h.y + y, h.z + z) } }
  const vm: ViewGun = {
    kind, stats, object, left, weapon: { kind, object: gunNode, tip, root, fore: new THREE.Vector3(...d.fore), stance: d.stance, clips: ['shoot'] },
    get busy() { return name },
    kick(strength = 1, last = false) {
      if (strength <= 0) { move.push(0, -strength * 0.35, 0, strength * 0.4); return }
      if (name === 'inspect' || name === 'raise' || (name === 'reload' && hold.shells)) { clip = null; name = null }
      move.fire(strength, aimed, climb); pull = 1; if (hold.prop === 'round') seated = false; open = last && !!hold.locks; slamV = 95
      if (hold.cycle) { wait = hold.cycle.wait; later = () => { play('cycle', MOVES[hold.cycle!.clip]!, hold.cycle!.seconds) } }
    },
    fire(o = {}) {
      const s = o.strength ?? 1, p = ctx.player as unknown as { recoil?(up: number, side: number): void } | null
      vm.kick(s, o.last); if (kind === 'knife' || kind === 'grenade') return
      p?.recoil?.(climb.up, climb.side)
      aimPoints(); object.updateWorldMatrix(true, true)
      tip.getWorldPosition(P2); camera.getWorldDirection(P3); muzzle(ctx, { at: P2, dir: P3, gun: kind as Barrel, own: true, quiet: o.quiet })
      if (!hold.cycle) eject()
      gunSound(ctx, kind, undefined, { quiet: o.quiet }); ctx.fx.shake(0.02 + stats.kick.back * 1.6)
    },
    dry() { pull = 1; move.push(0, 0, 0.02, -0.12); noise('dry-fire') },
    reload(seconds, o = {}) {
      const shells = hold.shells ? Math.max(1, o.shells ?? (seconds ? Math.round(seconds / stats.reload) : 1)) : 0, s = seconds ?? (hold.shells ? stats.reload * shells + 0.5 : o.empty ? stats.emptyReload : stats.reload)
      if (shells) {
        const loop = (n: number) => { play('reload', n ? MOVES.shell! : MOVES.shellsEnd!, n ? (s - 0.45) / shells : 0.45, n ? () => loop(n - 1) : () => { if (o.empty) play('cycle', MOVES.pump!, 0.5) }) }
        play('reload', MOVES.shellsStart!, 0.25, () => loop(shells)); return s
      }
      const c = o.empty && hold.emptyReload ? hold.emptyReload : hold.reload
      if (c && o.empty && hold.cycle) { const w = hold.cycle; play('reload', MOVES[c]!, s - w.seconds, () => { play('reload', MOVES[w.clip]!, w.seconds) }); return s }
      return c ? play('reload', MOVES[c]!, s) : s
    },
    cancel() { if (name === 'reload' || name === 'inspect') { clip = null; name = null; onEnd = undefined; rig.shell.visible = false } },
    draw() {},
    attack(o = {}) {
      if (kind === 'knife') { const c = [MOVES.slash!, MOVES.back!, MOVES.stab!][combo++ % 3]!; onHit = o.onHit; return play('melee', c, o.seconds ?? c.seconds ?? 0.5) }
      if (kind === 'grenade') { onHit = o.onHit; return play('throw', MOVES.throw!, o.seconds ?? 1.5) }
      vm.kick(1); o.onHit?.(); return o.seconds ?? 1 / stats.rate
    },
    melee(o = {}) { onHit = o.onHit; if (kind === 'knife') return vm.attack(o); return play('melee', MOVES[hold.small ? 'whip' : 'butt']!, o.seconds ?? 0.62) },
    inspect(seconds = 3.6) { return play('inspect', MOVES[hold.small ? 'lookSmall' : scope ? 'lookLong' : 'look']!, seconds) },
    raise() { return name ? 0 : play('raise', MOVES.raise!, 0.42) },
    holster(then, seconds = 0.26) { return play('lower', MOVES.lower!, seconds, () => { object.visible = false; then?.() }) },
    update(dt, s) {
      if (dead) return
      const p = ctx.player as unknown as { speed?: number; grounded?: boolean; aim?: number; turned?: THREE.Vector2; sliding?: boolean; sprinting?: boolean; crouching?: boolean; velocity?: THREE.Vector3; yaw?: number; stride?: number } | null, v = p?.velocity
      st.speed = s?.speed ?? p?.speed ?? 0; st.grounded = s?.grounded ?? p?.grounded ?? true; st.aim = s?.aim ?? p?.aim ?? 0; st.lookX = s?.lookX ?? p?.turned?.x ?? 0; st.lookY = s?.lookY ?? p?.turned?.y ?? 0; st.sliding = s?.sliding ?? p?.sliding; st.sprinting = (s?.sprinting ?? p?.sprinting) && (!name || name === 'raise'); st.crouching = s?.crouching ?? p?.crouching
      st.side = s?.side ?? (v && p?.yaw !== undefined ? -(v.x * Math.cos(p.yaw) - v.z * Math.sin(p.yaw)) : 0); st.rise = s?.rise ?? v?.y ?? 0; st.stride = s?.stride ?? p?.stride
      clock += dt; pull = Math.max(0, pull - dt * 9)
      // Games may push the whole thing out of the picture, as with the plain gun: it comes back by itself.
      if (object.position.lengthSq() > 1e-8) object.position.multiplyScalar(Math.exp(-16 * dt)); else object.position.set(0, 0, 0)
      if (name === 'reload' || name === 'inspect' || name === 'throw' || hold.noAim) st.aim *= name === 'reload' && hold.cycle ? 0.4 : 0
      move.update(dt, st); aimed = st.aim
      if (wait > 0 && (wait -= dt) <= 0) { const f = later; later = null; f?.() }
      // Bolt: slams back, returns on its spring, or stays open when empty.
      if (dt > 0) { slamV += (-2600 * (slam - (open ? 1 : 0)) - 62 * slamV) * dt; slam += slamV * dt; if (slam > 1) { slam = 1; slamV = Math.min(0, slamV) } if (slam < 0) { slam = 0; slamV = 0 } }
      if (clip) {
        const was = t; t += dt
        for (; next < clip.at.length && t / length >= clip.at[next]![0]; next++) { hearing[clip.at[next]![1]]?.() }
        if (t >= length && was < length) { const f = onEnd; clip = null; name = null; onEnd = undefined; rig.shell.visible = false; f?.() }
        // The next gun is out already and has posed the hands.
        if (dead) return
      }
      own.fill(0); work.fill(0)
      const c = clip as Clip | null, k = c ? t / length : 0
      if (c) { sample(c.gun, k, own, 6); if (c.part) sample(c.part, k, work, 3) }

      // Stance: from the hip to the eye, or lowered for running.
      const a = aimed * aimed * (3 - 2 * aimed), away = Math.sin(a * Math.PI), run = move.sprint * (1 - a), wide = clamp(innerWidth / innerHeight / 1.5, 0.45, 1), w = hold.sprint
      const hx = hold.hip[0] * wide, ax = -d.sight.y, az = hold.eye - d.sight.z
      gunFov = lerp(hold.fov, hold.aimFov, a)
      const m = move.at, r = move.turn
      gunNode.position.set(lerp(hx, 0, a) - m.x + own[0]! + run * w[0]!, lerp(hold.hip[1], ax, a) + m.y - away * 0.012 + own[1]! + run * w[1]!, lerp(hold.hip[2], az, a) - m.z + own[2]! + run * w[2]!)
      EU.set(lerp(hold.lean[0], 0, a) - r.x + own[3]! + run * w[3]!, lerp(hold.lean[1], 0, a) + r.y + own[4]! + run * w[4]!, lerp(hold.lean[2], 0, a) + r.z + away * 0.05 + own[5]! + run * w[5]!, 'YXZ')
      // Aiming turns the gun around the sight, from the hip around the grip.
      gunNode.quaternion.setFromEuler(EU); if (a > 0) gunNode.position.add(P.set(0, d.sight.y, d.sight.z * 0.4).multiplyScalar(a)).sub(P.applyQuaternion(gunNode.quaternion))
      gunNode.updateMatrix()

      drive(armR, c?.right, spots.grip!, -1); drive(armL, c?.left, spots.fore ?? spots.off!, 1)
      armL.mesh.visible = !!(spots.fore || c?.left); armR.mesh.visible = true

      // Moving parts.
      const hand = !!c?.left && !!c.mag && k >= c.mag[0] && k < c.mag[1], prop = hold.prop && nodes[hold.prop]
      if (prop) {
        prop.visible = (seated || hand) && !(c?.gone && k >= c.gone[0] && k < c.gone[1])
        if (hand) { const s2 = spots[c!.carry ?? 'mag']!; M.compose(held.at, held.turn, ONE).multiply(M2.compose(s2.at, s2.turn, ONE).invert()); M.premultiply(M2.copy(gunNode.matrix).invert()); M.decompose(P, QA, P2); prop.position.copy(home[hold.prop!]!).applyQuaternion(QA).add(P); prop.quaternion.copy(QA) }
        else if (c?.falls && k >= c.falls[0] && k < c.falls[1]) { const s = (k - c.falls[0]) * length; prop.position.copy(home[hold.prop!]!).addScaledVector(spots.mag!.axis, 0.35 * s + 4.9 * s * s); prop.quaternion.setFromEuler(EU.set(s * 1.4, 0, s * 0.8)) }
        else { prop.position.copy(home[hold.prop!]!); prop.quaternion.identity() }
      }
      rig.shell.visible = !!c?.shell && k >= c.shell[0] && k < c.shell[1]
      if (rig.shell.visible) { M.compose(held.at, held.turn, ONE).multiply(M2.compose(spots.port!.at, spots.port!.turn, ONE).invert()); M.premultiply(M2.copy(gunNode.matrix).invert()); M.decompose(P, QA, P2); rig.shell.position.set(...hold.shells!).applyQuaternion(QA).add(P); rig.shell.quaternion.copy(QA) }
      const tr = hold.travel, back = Math.max(slam, c?.part ? work[0]! : 0)
      if (tr) for (const n of tr.parts) { slide(n, tr.by[0] * back, tr.by[1] * back, tr.by[2] * back); if (tr.turn && nodes[n]) nodes[n]!.rotation.z = tr.turn * work[1]! }
      if (nodes.charge && hold.charge) slide('charge', hold.charge[0] * work[1]!, hold.charge[1] * work[1]!, hold.charge[2] * work[1]!)
      if (nodes.pump && hold.pump) slide('pump', 0, 0, hold.pump * work[0]!)
      if (nodes.cover) nodes.cover.rotation.x = work[2]! * 0.95
      if (nodes.trigger) nodes.trigger.rotation.x = pull * 0.2
      if (nodes.pin && c?.left && name === 'throw') { nodes.pin.visible = k < 0.32; slide('pin', 0.09 * work[0]!, 0.01 * work[0]!, 0) } else if (nodes.pin) nodes.pin.visible = true
      if (kind === 'grenade') gunNode.visible = !(name === 'throw' && k > 0.58 && k < 0.82)
      aimPoints()

      // Under a roof less sky reaches the gun. The realistic light knows that by itself.
      if ((rig.probe -= dt) <= 0) { rig.probe = 0.3; const lit = THREE.ShaderChunk.lights_fragment_begin.includes('RL_LIT'); rig.inside = lit ? 0 : ctx.physics.raycast(P.setFromMatrixPosition(camera.matrixWorld), UP, 14, ROOF) ? 1 : 0 }
      const sky = lerp(1, 0.42, rig.inside); u.uSky.value.x = damp(u.uSky.value.x, sky, 5, dt); u.uSky.value.y = damp(u.uSky.value.y, sky * 0.85, 5, dt)
    },
    dispose() { if (dead) return; dead = true; armL.mesh.removeFromParent(); armR.mesh.removeFromParent(); rig.shell.removeFromParent(); object.removeFromParent(); lensMesh?.geometry.dispose(); if (rig.now === vm) rig.now = null },
  }
  /** Muzzle and ejection port, moved so that they lie on the same spot of the picture although the gun has its own lens. */
  const muzzleAt = new THREE.Vector3(...d.tip), portAt = new THREE.Vector3(...(d.port ?? d.tip))
  const aimPoints = () => {
    const k = Math.tan((camera.fov * Math.PI) / 360) / Math.tan((gunFov * Math.PI) / 360) * clamp(camera.aspect / 1.5, 0.55, 1)
    P.copy(muzzleAt).applyMatrix4(gunNode.matrix); tip.position.set(-P.x * k, P.y * k, -P.z)
    P.copy(portAt).applyMatrix4(gunNode.matrix); port.position.set(-P.x * k, P.y * k, -P.z)
  }
  rig.now = vm
  camera.add(object)
  vm.update(0)
  play('raise', MOVES.raise!, 0.34); vm.update(1e-4)
  for (const o of [gunNode, tip, port, rig.shell, ...Object.values(nodes), ...armL.bones, ...armR.bones]) ctx.smooth(o)
  ctx.run.own(vm)
  return vm
}
const FLIP = new THREE.Matrix4().makeRotationY(Math.PI), WHITE = new THREE.Color(1, 1, 1), UP = new THREE.Vector3(0, 1, 0), ROOF: { layers: ['world'] } = { layers: ['world'] }
