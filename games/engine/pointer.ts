import * as THREE from 'three'
import { clamp, damp, toColor, type ColorLike, type Vec3 } from './math'
import type { Hit, Layer } from './physics'
import type { Ctx } from './types'


// One pointer for mouse, finger and gamepad cursor. Presses are frozen once per
// update, like the actions in input.ts, so a game sees every tap exactly once.
// It never captures the mouse. While a controller has the mouse, it points at
// the middle of the screen.

export interface Point { x: number; y: number; z: number }

export interface TargetOptions {
  /** Pressed and let go without moving. */
  tap?: (t: Target) => void
  /** Held still for half a second. */
  hold?: (t: Target) => void
  hover?: (t: Target, on: boolean) => void
  /** true: the player can pick it up and it follows the pointer. A function gets the point on the ground instead and nothing moves by itself. */
  drag?: boolean | ((t: Target, point: THREE.Vector3) => void)
  /** Let go after a drag. over is another target below the pointer. Return false to send it back where it came from. */
  drop?: (t: Target, point: THREE.Vector3, over: Target | null) => boolean | void
  /** How far it rises while it is carried. */
  lift?: number
  /** Size of the box that can be hit, in the object's own space. Default: around its shapes. */
  size?: Vec3
  /** Outline while the pointer is over it. false for none. */
  outline?: ColorLike | false
  /** Yours. */
  data?: any
}

/** An object the pointer can hit. */
export class Target {
  enabled = true
  data: any
  readonly box: THREE.Box3 | null
  /** Where it was when it was picked up. */
  readonly home = new THREE.Vector3()
  constructor(private pointer: Pointer, readonly object: THREE.Object3D, readonly o: TargetOptions, /** Made in setup, so it stays for every run. */ readonly keep: boolean) {
    this.data = o.data
    this.box = o.size ? new THREE.Box3(new THREE.Vector3(-o.size[0] / 2, 0, -o.size[2] / 2), new THREE.Vector3(o.size[0] / 2, o.size[1], o.size[2] / 2)) : null
  }
  remove() { this.pointer.forget(this) }
}

interface CopyLike extends THREE.Object3D { isCopy?: boolean; box?: THREE.Box3; geometries?: THREE.BufferGeometry[] }

const boxes = new WeakMap<THREE.Object3D, THREE.Box3>()
const inv = new THREE.Matrix4(), mat = new THREE.Matrix4(), part = new THREE.Box3(), lo = new THREE.Vector3(), ld = new THREE.Vector3(), UNIT = new THREE.Box3(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5))
/** Box around an object in its own space. Measured once. */
export function pickBox(o: THREE.Object3D): THREE.Box3 {
  const own = (o as CopyLike).box
  if (own) return own
  const known = boxes.get(o)
  if (known) return known
  o.updateWorldMatrix(true, true)
  if (Math.abs(o.matrixWorld.determinant()) < 1e-9) return UNIT
  const b = new THREE.Box3(), back = new THREE.Matrix4().copy(o.matrixWorld).invert()
  o.traverse((c) => {
    const g = (c as THREE.Mesh).geometry
    if (!g || c.userData.outline) return
    if (!g.boundingBox) g.computeBoundingBox()
    b.union(part.copy(g.boundingBox!).applyMatrix4(mat.multiplyMatrices(back, c.matrixWorld)))
  })
  if (b.isEmpty()) b.copy(UNIT)
  boxes.set(o, b)
  return b
}

/** Distance along a ray to a box in the space of a matrix, or Infinity. pad widens the box, in metres. */
export function rayBox(ray: THREE.Ray, m: THREE.Matrix4, b: THREE.Box3, pad = 0): number {
  if (Math.abs(m.determinant()) < 1e-9) return Infinity
  inv.copy(m).invert()
  lo.copy(ray.origin).applyMatrix4(inv)
  ld.copy(ray.origin).add(ray.direction).applyMatrix4(inv).sub(lo)
  const p = pad * ld.length()
  let t0 = 0, t1 = Infinity
  for (const k of ['x', 'y', 'z'] as const) {
    const a = b.min[k] - p, c = b.max[k] + p, d = ld[k], s = lo[k]
    if (Math.abs(d) < 1e-9) { if (s < a || s > c) return Infinity; continue }
    const u = (a - s) / d, v = (c - s) / d
    t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v))
  }
  return t0 <= t1 ? t0 : Infinity
}

const OUTLINE_VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
uniform vec2 uRes; uniform float uPx;
void main(){
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 p = projectionMatrix * modelViewMatrix * vec4(transformed, 1.);
  vec2 n = (projectionMatrix * vec4(normalMatrix * objectNormal, 0.)).xy;
  p.xy += n / max(length(n), 1e-4) * uPx * 2. / uRes * p.w;
  gl_Position = p;
}`
const res = { value: new THREE.Vector2(1280, 720) }

type DomEvent = { down: boolean; x: number; y: number }
const HOLD = 0.5

export class Pointer {
  /** Position on the screen, -1 to 1. x is right, y is up. */
  readonly screen = new THREE.Vector2()
  /** The same in pixels from the top left corner. */
  readonly pixel = new THREE.Vector2()
  /** False when no mouse is over the game and no finger is down. */
  present = false
  /** Held down now. */
  down = false
  /** True for one update when it goes down. A quick tap can go down and up within one update: then pressed, released and tapped are all true at once. */
  pressed = false
  released = false
  /** True for one update after a short press that did not move. */
  tapped = false
  /** True for one update when it was held still for half a second. */
  held = false
  /** True while it is down and has moved. */
  dragging = false
  /** True for one update after a right click or a tap with two fingers. Use it to cancel. */
  alt = false
  /** Registered object under the pointer. */
  over: Target | null = null
  /** Object that is being carried. */
  grabbed: Target | null = null
  /** Set by claim(): the camera leaves this press alone. */
  claimed = false
  readonly ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0))
  /** Ground point where the current press began. */
  readonly start = new THREE.Vector3()
  /** Pixels moved since the press began. */
  readonly moved = new THREE.Vector2()
  /** With a gamepad the engine moves a free cursor: the left stick steers it, A presses. Set this to false when the game has a frame of its own that the cross moves. Then A does nothing by itself. */
  cursor = true
  /** Height used where the ray meets no collider. */
  plane = 0
  /** Give every touch to the pointer, even while a controller is active. By default touches steer the controller and only short taps count. */
  takeTouch = false
  /** 'mouse', 'touch', 'pad' or 'bot'. */
  kind: 'mouse' | 'touch' | 'pad' | 'bot' = 'mouse'

  // For the camera: movement since it last looked, in pixels.
  readonly live = new THREE.Vector2()
  wheel = 0; pinch = 1; twist = 0
  readonly slide = new THREE.Vector2()
  readonly turn = new THREE.Vector2()
  inside = false

  private queue: DomEvent[] = []; private at0 = new THREE.Vector2(); private time = 0; private longPress = false; private altAt = 0; private altMove = 0; private altWant = false; private lost = false
  private touches = new Map<number, { x: number; y: number }>(); private main = -1; private multi = false
  private targets: Target[] = []; private gliding: { t: Target; k: number; from: THREE.Vector3 }[] = []
  private tick = 0; private hitTick = -1; private hitNow: Hit | null = null; private groundNow = new THREE.Vector3(); private solid = false
  private pressed_: Target | null = null; private grip = new THREE.Vector3(); private ring: HTMLElement | null = null; private stick: HTMLElement | null = null; private css = ''
  private shells = new Map<THREE.Object3D, THREE.Mesh[]>(); private paints = new Map<string, THREE.ShaderMaterial>(); private hovered: Target | null = null
  private script: { at: number; to: Point; down: boolean }[] = []; private clock = 0

  constructor(private ctx: Ctx, private canvas: HTMLCanvasElement, private root: HTMLElement) {
    // Touches on empty screen belong to the pointer when there is no controller,
    // so they are taken before the movement stick sees them.
    root.addEventListener('pointerdown', (e) => this.onDown(e), true)
    addEventListener('pointermove', (e) => this.onMove(e))
    addEventListener('pointerup', (e) => this.onUp(e, false)); addEventListener('pointercancel', (e) => this.onUp(e, true))
    addEventListener('blur', () => this.letGo())
    canvas.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'mouse') return; this.inside = true; this.live.set(e.clientX, e.clientY) }); canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') this.inside = false })
    canvas.addEventListener('wheel', (e) => { if (ctx.input.enabled) this.wheel += clamp(e.deltaY * (e.deltaMode === 1 ? 33 : 1), -240, 240) }, { passive: true })
  }

  /** True when the mouse belongs to a controller, so the pointer is the middle of the screen. */
  get locked() { return !!this.ctx.player?.capture }
  private get owns() { return this.takeTouch || this.ctx.player === null }

  private onDown(e: PointerEvent) {
    if (e.target !== this.canvas || !this.ctx.input.enabled) return
    if (e.pointerType === 'mouse') {
      this.kind = 'mouse'
      if (e.button !== 0) { this.altAt = performance.now(); this.altMove = 0; return }
      this.queue.push({ down: true, x: e.clientX, y: e.clientY }); this.live.set(e.clientX, e.clientY); return
    }
    this.kind = 'touch'; this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (this.owns) { e.stopPropagation(); e.preventDefault(); this.ctx.input.device = 'touch'; this.canvas.setPointerCapture(e.pointerId) }
    if (this.touches.size === 1) { this.main = e.pointerId; this.multi = false; this.live.set(e.clientX, e.clientY); this.queue.push({ down: true, x: e.clientX, y: e.clientY }) }
    else if (this.owns && !this.multi) { this.multi = true; this.altAt = performance.now(); this.altMove = 0; this.letGo(true) }
  }
  private onMove(e: PointerEvent) {
    if (e.pointerType === 'mouse') {
      if (this.kind !== 'bot') this.kind = 'mouse'
      if (e.buttons & 6) { this.turn.x += e.movementX; this.turn.y += e.movementY; this.altMove += Math.abs(e.movementX) + Math.abs(e.movementY) }
      this.live.set(e.clientX, e.clientY); if (e.target === this.canvas) this.inside = true
      return
    }
    const t = this.touches.get(e.pointerId)
    if (!t) return
    if (this.touches.size >= 2 && this.multi) {
      let o: { x: number; y: number } | null = null
      for (const [id, p] of this.touches) if (id !== e.pointerId) { o = p; break }
      if (o) {
        const a = Math.hypot(t.x - o.x, t.y - o.y), b = Math.hypot(e.clientX - o.x, e.clientY - o.y)
        if (a > 20 && b > 20) { this.pinch *= b / a; let d = Math.atan2(e.clientY - o.y, e.clientX - o.x) - Math.atan2(t.y - o.y, t.x - o.x); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; this.twist += d }
        this.slide.x += (e.clientX - t.x) / 2; this.slide.y += (e.clientY - t.y) / 2; this.altMove += Math.abs(e.clientX - t.x) + Math.abs(e.clientY - t.y)
      }
    } else if (e.pointerId === this.main) this.live.set(e.clientX, e.clientY)
    t.x = e.clientX; t.y = e.clientY
  }
  private onUp(e: PointerEvent, cancel: boolean) {
    if (e.pointerType === 'mouse') {
      if (e.button === 0) this.queue.push({ down: false, x: e.clientX, y: e.clientY })
      else if (this.altAt && performance.now() - this.altAt < 400 && this.altMove < 8) { this.altWant = true; this.altAt = 0 }
      return
    }
    if (!this.touches.delete(e.pointerId)) return
    if (this.multi) { if (!this.touches.size && performance.now() - this.altAt < 350 && this.altMove < 24) this.altWant = true; return }
    if (e.pointerId === this.main) { if (cancel) this.letGo(); else this.queue.push({ down: false, x: e.clientX, y: e.clientY }) }
  }
  /** Ends a press without a tap. */
  private letGo(keep = false) {
    if (!keep) this.touches.clear()
    this.queue.length = 0
    if (this.down) { this.down = this.dragging = false; this.lost = true; if (this.grabbed) this.release(true) }
  }

  /** Keeps the camera from moving during this press. Call it when the game uses the drag itself, for example to aim. */
  claim() { this.claimed = true }

  // ---- What is under it -------------------------------------------------------

  private aim(x: number, y: number) {
    const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight)
    this.pixel.set(x, y); this.screen.set((x / w) * 2 - 1, 1 - (y / h) * 2)
    this.cast()
  }
  private cast() {
    const cam = this.ctx.camera
    this.ray.origin.setFromMatrixPosition(cam.matrixWorld)
    this.ray.direction.set(this.screen.x, this.screen.y, 0.5).unproject(cam).sub(this.ray.origin).normalize()
    this.hitTick = -1
  }
  /** Layers that `hit` and `ground` look at. */
  layers: Layer[] = ['world', 'prop']
  private find() {
    if (this.hitTick === this.tick) return
    this.hitTick = this.tick
    const { origin: o, direction: d } = this.ray, reach = d.y < -0.02 ? Math.min(400, (o.y + 80) / -d.y) : 400, h = (this.hitNow = this.ctx.physics.raycast(o, d, reach, { layers: this.layers })), g = this.groundNow
    this.solid = h !== null
    if (!h) { this.onPlane(this.plane, g); return }
    g.copy(h.point)
    // On a wall, take the floor in front of it.
    if (h.normal.y < 0.5) { const y = this.ctx.physics.groundAt(g.x + h.normal.x * 0.3, g.z + h.normal.z * 0.3, g.y + 0.1); if (y > -Infinity) g.set(g.x + h.normal.x * 0.3, y, g.z + h.normal.z * 0.3) }
  }
  /** First collider under the pointer, or null. */
  get hit(): Hit | null { this.find(); return this.hitNow }
  /** Point on the floor under the pointer. Where there is no floor, a point at height `plane`. */
  get ground(): THREE.Vector3 { this.find(); return this.groundNow }
  /** True when `ground` is a real floor. */
  get onGround() { this.find(); return this.solid }
  /** Where the pointer meets a level plane. */
  onPlane(y: number, out = new THREE.Vector3()) {
    const { origin: o, direction: d } = this.ray, t = Math.abs(d.y) > 1e-4 ? (y - o.y) / d.y : -1
    return out.copy(o).addScaledVector(d, t > 0 && t < 900 ? t : 900)
  }
  /** Metres one pixel covers at a distance, for forgiving hits. */
  metres(px: number, distance: number) { return (px * distance * 2 * Math.tan((this.ctx.camera.fov * Math.PI) / 360)) / Math.max(1, innerHeight) }

  private seek(except: Target | null = null): Target | null {
    let best: Target | null = null, near = Infinity, exact = false
    const px = this.kind === 'touch' ? 20 : 5
    for (const t of this.targets) {
      if (!t.enabled || t === except || !t.object.visible) continue
      if ((t.object as CopyLike).isCopy) { t.object.updateMatrix(); t.object.matrixWorld.copy(t.object.matrix) } else t.object.updateWorldMatrix(true, false)
      const b = t.box ?? pickBox(t.object), d = rayBox(this.ray, t.object.matrixWorld, b)
      if (d < Infinity) { if (!exact || d < near) { near = d; best = t; exact = true } continue }
      if (exact) continue
      const c = lo.setFromMatrixPosition(t.object.matrixWorld).distanceTo(this.ray.origin), e = rayBox(this.ray, t.object.matrixWorld, b, this.metres(px, c))
      if (e < near) { near = e; best = t }
    }
    return best
  }

  // ---- Objects ----------------------------------------------------------------

  /** Lets the pointer hit an object: tap, hold, hover, drag and drop. Takes a prop, a character or any object. */
  add(thing: THREE.Object3D | { object: THREE.Object3D }, o: TargetOptions = {}): Target {
    const object = (thing as THREE.Object3D).isObject3D ? (thing as THREE.Object3D) : (thing as { object: THREE.Object3D }).object, t = new Target(this, object, o, !this.ctx.run.active)
    this.targets.push(t)
    if (o.drag === true) this.ctx.smooth(object)
    return t
  }
  forget(t: Target) {
    const i = this.targets.indexOf(t)
    if (i >= 0) this.targets.splice(i, 1)
    if (this.over === t) this.over = null
    if (this.grabbed === t) this.grabbed = null
    if (this.hovered === t) { this.hovered = null; this.outline(t.object, null) }
  }
  /** Draws a line around an object. null takes it away. */
  outline(thing: THREE.Object3D | { object: THREE.Object3D }, color: ColorLike | null = this.ctx.theme.accent) {
    const object = (thing as THREE.Object3D).isObject3D ? (thing as THREE.Object3D) : (thing as { object: THREE.Object3D }).object, old = this.shells.get(object)
    if (old) { for (const m of old) m.removeFromParent(); this.shells.delete(object) }
    if (color === null) return
    const m = this.paint(color), list: THREE.Mesh[] = [], copy = object as CopyLike
    const shell = (s: THREE.Mesh, parent: THREE.Object3D) => { s.userData.outline = s.userData.sharedGeometry = true; s.renderOrder = 3; parent.add(s); list.push(s) }
    if (copy.isCopy) for (const g of copy.geometries!) { const s = new THREE.Mesh(g, m); s.matrixAutoUpdate = false; s.frustumCulled = false; shell(s, this.ctx.scene) }
    else {
      const found: THREE.Mesh[] = []
      object.traverse((c) => { const x = c as THREE.Mesh; if (x.isMesh && !(x as THREE.InstancedMesh).isInstancedMesh && !x.userData.outline && x.geometry.getAttribute('aMat')) found.push(x) })
      for (const x of found) { const k = x as THREE.SkinnedMesh; if (k.isSkinnedMesh) { const s = new THREE.SkinnedMesh(k.geometry, m); s.bind(k.skeleton, k.bindMatrix); s.frustumCulled = false; shell(s, x) } else shell(new THREE.Mesh(x.geometry, m), x) }
    }
    this.shells.set(object, list)
  }
  private paint(color: ColorLike) {
    const c = toColor(color), k = c.getHexString()
    let m = this.paints.get(k)
    if (!m) this.paints.set(k, (m = new THREE.ShaderMaterial({ uniforms: { uRes: res, uPx: { value: 3.2 }, uColor: { value: c.multiplyScalar(1.35) } }, vertexShader: OUTLINE_VERT, fragmentShader: 'uniform vec3 uColor; void main(){ gl_FragColor = vec4(uColor, 1.); }', side: THREE.BackSide })))
    return m
  }

  private trial: THREE.Mesh | null = null
  /** Draws an outline without a shape, so its shader is ready before the first hover. */
  warm(on: boolean) {
    if (this.trial) { this.trial.removeFromParent(); this.trial.geometry.dispose(); this.trial = null }
    if (on) { this.trial = new THREE.Mesh(new THREE.BufferGeometry(), this.paint('#ffffff')); this.trial.frustumCulled = false; this.ctx.scene.add(this.trial) }
  }

  // ---- Tests ------------------------------------------------------------------

  /** Taps a point in the world, for the bot. Cells of a board work too. */
  tapAt(p: Point) { if (!TESTER || this.script.length) return; this.script.push({ at: this.clock, to: p, down: true }, { at: this.clock + 0.05, to: p, down: false }) }
  /** Drags from one point to another, for the bot. */
  dragAt(from: Point, to: Point, seconds = 0.3) {
    if (!TESTER || this.script.length) return
    const n = Math.max(3, Math.round(seconds * 30))
    for (let i = 0; i <= n; i++) this.script.push({ at: this.clock + (i / n) * seconds, to: { x: from.x + ((to.x - from.x) * i) / n, y: from.y + ((to.y - from.y) * i) / n, z: from.z + ((to.z - from.z) * i) / n }, down: true })
    this.script.push({ at: this.clock + seconds + 0.05, to, down: false })
  }
  /** Points at a place without pressing, for the bot. */
  moveAt(p: Point) { if (!TESTER) return; this.toPixel(p); this.kind = 'bot'; this.present = true }
  private toPixel(p: Point) { lo.set(p.x, p.y, p.z).project(this.ctx.camera); this.live.set((lo.x * 0.5 + 0.5) * innerWidth, (0.5 - lo.y * 0.5) * innerHeight); return this.live }

  // ---- Per step ---------------------------------------------------------------

  /** Called by the engine at the start of each update. */
  step(dt: number) {
    const { input } = this.ctx
    this.tick++; this.clock += dt
    this.pressed = this.tapped = this.held = false
    this.released = this.lost; this.lost = false
    this.alt = this.altWant; this.altWant = false
    this.ctx.camera.updateMatrixWorld()
    if (TESTER) while (this.script.length && this.script[0]!.at <= this.clock) {
      const s = this.script.shift()!
      this.kind = 'bot'; this.toPixel(s.to)
      if (s.down !== this.down && s.down !== this.scriptDown) { this.scriptDown = s.down; this.queue.push({ down: s.down, x: this.live.x, y: this.live.y }) }
    }
    if (input.device === 'pad' && this.kind !== 'bot') this.kind = 'pad'
    if (this.kind === 'pad' && this.cursor) this.steerCursor(dt)
    if (this.locked) this.live.set(innerWidth / 2, innerHeight / 2)
    this.present = this.kind === 'touch' ? this.touches.size > 0 || this.queue.length > 0 : this.kind === 'mouse' ? this.inside || this.locked || this.down : this.kind !== 'pad' || this.cursor
    if (this.queue.length) { for (const e of this.queue) this.press(e); this.queue.length = 0 }
    this.aim(this.live.x, this.live.y)
    if (this.down) {
      this.time += dt; this.moved.set(this.live.x - this.at0.x, this.live.y - this.at0.y)
      if (!this.dragging && !this.longPress && this.moved.length() > (this.kind === 'touch' ? 12 : 6)) { this.dragging = true; const t = this.pressed_; if (t?.o.drag) this.grab(t) }
      if (!this.dragging && !this.longPress && this.time > HOLD) { this.longPress = true; this.held = true; if (this.pressed_?.o.hold) { this.pressed_.o.hold(this.pressed_); this.longPress = true } }
    }
    this.over = this.present && this.targets.length ? this.seek(this.grabbed) : null
    this.hoverOver()
    if (this.grabbed) this.carry(dt)
    for (let i = this.gliding.length - 1; i >= 0; i--) {
      const g = this.gliding[i]!
      g.k = Math.min(1, g.k + dt / 0.2)
      const e = 1 - (1 - g.k) ** 3
      g.t.object.position.lerpVectors(g.from, g.t.home, e)
      if (g.k >= 1) this.gliding.splice(i, 1)
    }
    if (input.touch) { this.stick ??= this.root.querySelector('.cg-stick'); if (this.stick) this.stick.style.visibility = this.owns ? 'hidden' : '' }
  }
  private scriptDown = false

  private press(e: DomEvent) {
    this.aim(e.x, e.y)
    if (e.down) {
      this.down = this.pressed = true; this.dragging = this.longPress = this.claimed = false; this.time = 0; this.at0.set(e.x, e.y); this.moved.set(0, 0)
      this.start.copy(this.ground); this.pressed_ = this.targets.length ? this.seek() : null
      if (this.pressed_) for (let i = this.gliding.length - 1; i >= 0; i--) if (this.gliding[i]!.t === this.pressed_) this.gliding.splice(i, 1)
      return
    }
    if (!this.down) return
    this.down = false; this.released = true
    if (this.grabbed) this.release(false)
    else if (!this.dragging && !this.longPress) { this.tapped = true; const t = this.pressed_; if (t?.o.tap && t.enabled) { t.o.tap(t); this.ctx.audio.play('click', { volume: 0.6 }) } }
    this.dragging = false; this.pressed_ = null
  }
  private grab(t: Target) {
    this.grabbed = t; this.claimed = true
    t.home.copy(t.object.position)
    if (t.o.drag === true) { this.onPlane(t.home.y + (t.o.lift ?? 0.4), this.grip); this.grip.sub(t.home); this.grip.y = 0; if (this.grip.length() > 1.5) this.grip.setLength(1.5); this.ctx.audio.play('swing', { volume: 0.35, pitch: 1.5 }) }
  }
  private carry(dt: number) {
    const t = this.grabbed!, p = t.object.position
    if (typeof t.o.drag === 'function') { t.o.drag(t, this.ground); return }
    this.onPlane(t.home.y + (t.o.lift ?? 0.4), ld).sub(this.grip)
    p.set(damp(p.x, ld.x, 28, dt), damp(p.y, t.home.y + (t.o.lift ?? 0.4), 16, dt), damp(p.z, ld.z, 28, dt))
  }
  private release(cancel: boolean) {
    const t = this.grabbed!, p = t.object.position, from = p.clone()
    this.grabbed = null
    const back = cancel || t.o.drop?.(t, this.ground, this.seek(t)) === false
    // A drop that put it somewhere has the last word. Otherwise it comes down where it is.
    if (t.o.drag !== true || (!back && !p.equals(from))) return
    if (!back) t.home.set(p.x, t.home.y, p.z)
    this.gliding.push({ t, k: 0, from })
  }
  private hoverOver() {
    const t = this.grabbed ?? this.over
    if (t !== this.hovered) {
      const old = this.hovered
      this.hovered = t
      if (old) { if (old.o.outline !== false) this.outline(old.object, null); old.o.hover?.(old, false) }
      if (t) { if (t.o.outline !== false && (t.o.tap || t.o.drag || t.o.outline)) this.outline(t.object, t.o.outline ?? this.ctx.theme.accent); t.o.hover?.(t, true) }
    }
    const css = this.locked ? '' : this.grabbed ? 'grabbing' : t?.o.drag ? 'grab' : t?.o.tap ? 'pointer' : ''
    if (css !== this.css) { this.css = css; this.canvas.style.cursor = css }
  }

  /** Moves the cursor with the left stick. A button presses. */
  private steerCursor(dt: number) {
    const { input, player } = this.ctx
    if (player) return
    if (!this.ring) {
      const c = (this.ring = document.createElement('div'))
      c.setAttribute('aria-hidden', 'true')
      c.style.cssText = 'position:absolute;left:0;top:0;width:30px;height:30px;margin:-15px 0 0 -15px;border-radius:50%;border:4px solid #fff;box-shadow:0 0 0 2.5px rgba(16,19,27,.65),inset 0 0 0 2px rgba(16,19,27,.5);pointer-events:none;z-index:8'
      this.root.appendChild(c); this.live.set(innerWidth / 2, innerHeight / 2)
    }
    const m = input.move, l = m.length(), v = innerHeight * 0.95 * l * l * dt
    if (l > 0.02) this.live.set(clamp(this.live.x + (m.x / l) * v, 0, innerWidth), clamp(this.live.y - (m.y / l) * v, 0, innerHeight))
    if (input.pressed('jump')) this.queue.push({ down: true, x: this.live.x, y: this.live.y })
    if (input.released('jump')) this.queue.push({ down: false, x: this.live.x, y: this.live.y })
    if (input.pressed('crouch')) this.alt = true
  }

  /** Called by the engine for every drawn frame. */
  frame() {
    res.value.set(innerWidth, innerHeight)
    if (this.ring) { const on = this.kind === 'pad' && this.cursor && !this.ctx.player && this.ctx.input.enabled; this.ring.style.display = on ? '' : 'none'; if (on) this.ring.style.transform = `translate(${this.live.x}px,${this.live.y}px)${this.down ? ' scale(.8)' : ''}` }
    for (const [o, list] of this.shells) if ((o as CopyLike).isCopy) for (const m of list) { m.matrix.copy(o.matrix); m.visible = o.visible; m.matrixWorldNeedsUpdate = true }
  }

  /** Forgets everything of the last run. */
  clear() {
    this.touches.clear(); this.multi = this.lost = this.altWant = this.longPress = false; this.main = -1; this.clock = this.time = this.altAt = this.altMove = this.tick = 0; this.hitTick = -1
    for (const o of [...this.shells.keys()]) this.outline(o, null)
    for (const t of [...this.targets]) if (!t.keep) this.forget(t)
    this.gliding.length = this.queue.length = this.script.length = 0
    this.over = this.grabbed = this.hovered = this.pressed_ = null
    this.down = this.dragging = this.claimed = this.scriptDown = this.takeTouch = false
    this.wheel = this.twist = 0; this.pinch = 1; this.slide.set(0, 0); this.turn.set(0, 0); this.plane = 0; this.css = ''; this.canvas.style.cursor = ''
  }
}
