import * as THREE from 'three'
import { clamp, damp, dampAngle, toVec, type Vec3 } from './math'
import type { Point, Pointer } from './pointer'
import type { Ctx } from './types'

// Camera above the field: strategy, tactics, builders, cards and puzzles.
// It looks along -Z unless you turn it, so +X is right and larger Z is nearer.

export interface CommanderOptions {
  /** Point it looks at. Its height above the ground is kept. Default: the middle of `fit`, or the origin. */
  at?: Vec3 | Point
  /** Metres from that point. Default 26. Not needed with fit. */
  distance?: number
  /** How steeply it looks down, radians. 1.57 is straight down. Default 0.95. */
  pitch?: number
  /** Default PI: looks along -Z. */
  yaw?: number
  fov?: number
  /** Nearest and farthest distance. */
  zoom?: [number, number]
  /** Limits for the point it looks at: half size, or [xMin, zMin, xMax, zMax]. */
  bounds?: number | [number, number, number, number]
  /** Keeps this area in view on every screen, phones included: [width, depth] around `at`, or a board. */
  fit?: [number, number] | { width: number; depth: number; at: Point; rim?: number }
  /** Free border around `fit`, as a share of the screen. Default 0.05, plus room for the score and the bar. An object says it for each edge and nothing is added. */
  margin?: number | { top?: number; bottom?: number; side?: number }
  /** How far a fully shown `fit` can still be pushed, as a share of its size. Default 0: a view of the whole stays put. */
  slack?: number
  /** A table camera: no pan, zoom or turn. */
  fixed?: boolean
  /** Moves when the mouse touches the screen edge. Default true. */
  edge?: boolean
  /** Keys, stick and drag move it. Default true. */
  pan?: boolean
  /** What arrow keys, WASD and the left stick do. 'cells': they choose cells of a board and the view comes along. Default 'pan'. */
  keys?: 'pan' | 'cells'
  /** Right drag, Q, E and two fingers turn it. Default true. */
  rotate?: boolean
  /** What a drag on empty ground does. Default 'pan'. */
  drag?: 'pan' | 'turn' | false
  /** Keeps it at this height instead of following the ground. */
  level?: number
}

const f = new THREE.Vector3(), r = new THREE.Vector3(), u = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), ndc = new THREE.Vector3()

/**
 * Smallest distance at which a flat area is fully in view, and how far to move
 * the camera up its own axis so the area sits in the middle.
 */
export function fitArea(w: number, d: number, yaw: number, pitch: number, fov: number, aspect: number, margin: { top: number; bottom: number; side: number }) {
  const ty = Math.tan((fov * Math.PI) / 360), tx = ty * aspect * (1 - margin.side * 2), up = ty * (1 - margin.top * 2), down = ty * (1 - margin.bottom * 2)
  const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch)
  let dist = 0, off = 0
  for (let pass = 0; pass < 14; pass++) {
    let need = 0, hi = -Infinity, low = -Infinity
    for (const kx of [-0.5, 0.5]) for (const kz of [-0.5, 0.5]) {
      const x = kx * w, z = kz * d, along = x * sy + z * cy, side = -x * cy + z * sy, y = along * sp - off, deep = along * cp
      need = Math.max(need, Math.abs(side) / tx - deep, y / up - deep, -y / down - deep)
      if (dist) { hi = Math.max(hi, y - (dist + deep) * up); low = Math.max(low, -y - (dist + deep) * down) }
    }
    if (dist) off += (hi - low) / 2
    dist = need
  }
  return { distance: dist, offset: off }
}

export class Commander {
  /** Point it looks at right now. */
  readonly position = new THREE.Vector3()
  /** Where it is going. Change these freely, the camera glides there. */
  readonly goal = new THREE.Vector3()
  yaw: number
  pitch: number
  distance: number
  fov: number
  zoom: [number, number]
  bounds: [number, number, number, number] | null
  /** false hands the camera back to the controller. */
  enabled = true
  pan: boolean; rotate: boolean; edge: boolean; drag: 'pan' | 'turn' | false
  readonly fixed: boolean
  keys: 'pan' | 'cells'
  private fit: { width: number; depth: number } | null; private margin: number | { top?: number; bottom?: number; side?: number }; private slack: number; private level: number | undefined; private whole = Infinity
  private yawNow: number; private distNow: number; private pitchNow: number; private rise = 0; private riseNow = 0
  private last = new THREE.Vector2(); private wasDrag = false; private fling = new THREE.Vector3(); private dwell = 0; private target: { position: Point } | Point | null = null; private fresh = true; private yMove = 0; private above = 0; private thick = 0; private thin = -1

  constructor(private ctx: Ctx, private pointer: Pointer, o: CommanderOptions = {}) {
    const f0 = o.fit, area = !f0 ? null : Array.isArray(f0) ? { width: f0[0], depth: f0[1] } : { width: f0.width + 2 * (f0.rim ?? 0), depth: f0.depth + 2 * (f0.rim ?? 0) }, at = o.at ?? (f0 && !Array.isArray(f0) ? f0.at : [0, 0, 0])
    this.fit = area; this.margin = o.margin ?? 0.05; this.slack = clamp(o.slack ?? 0); this.level = o.level ?? (area ? toVec(at as Vec3).y : undefined)
    this.goal.copy(toVec(at as Vec3)); this.position.copy(this.goal)
    this.above = Math.max(0, this.goal.y - ctx.physics.fieldAt(this.goal.x, this.goal.z)); if (!Number.isFinite(this.above)) this.above = 0
    this.fixed = o.fixed ?? false; this.keys = o.keys ?? 'pan'
    this.yaw = this.yawNow = o.yaw ?? Math.PI; this.pitch = this.pitchNow = o.pitch ?? (this.fixed ? 1.1 : 0.95); this.distance = o.distance ?? (area ? Infinity : 26); this.fov = o.fov ?? 38; this.measure(); this.distNow = this.distance
    this.zoom = o.zoom ?? (area ? [6, Infinity] : [Math.min(9, this.distance), Math.max(55, this.distance)])
    const l = o.bounds
    this.bounds = l === undefined ? (area ? [this.goal.x - area.width / 2, this.goal.z - area.depth / 2, this.goal.x + area.width / 2, this.goal.z + area.depth / 2] : null) : typeof l === 'number' ? [this.goal.x - l, this.goal.z - l, this.goal.x + l, this.goal.z + l] : l
    this.pan = !this.fixed && (o.pan ?? true); this.rotate = !this.fixed && (o.rotate ?? true); this.edge = this.pan && (o.edge ?? true); this.drag = this.fixed ? false : o.drag ?? 'pan'
    if (this.rotate) ctx.input.bind('turnLeft', { keys: ['KeyQ'], pad: [4] }).bind('turnRight', { keys: ['KeyE'], pad: [5] })
    if (!this.fixed) ctx.input.bind('zoomIn', { keys: ['Equal', 'NumpadAdd'], pad: [7] }).bind('zoomOut', { keys: ['Minus', 'NumpadSubtract'], pad: [6] })
    if (!ctx.player) ctx.input.capture(false)
    pointer.wheel = pointer.twist = 0; pointer.pinch = 1; pointer.slide.set(0, 0); pointer.turn.set(0, 0)
  }

  /** Glides to a point. Stops following. */
  focus(p: Vec3 | Point, o: { distance?: number; yaw?: number; pitch?: number } = {}) {
    const y = this.goal.y
    this.goal.copy(toVec(p as Vec3)); if (this.level === undefined) this.goal.y = y
    this.target = null; this.fling.set(0, 0, 0)
    if (o.distance) this.distance = o.distance
    if (o.yaw !== undefined) this.yaw = o.yaw
    if (o.pitch !== undefined) this.pitch = o.pitch
    return this
  }
  /** Stays on something that moves: a ball, a unit, anything with a position. null lets go. */
  follow(thing: { position: Point } | Point | null) { this.target = thing; return this }
  /** Goes there only if the point is near the edge of the picture or outside it. */
  show(p: Vec3 | Point) {
    ndc.copy(toVec(p as Vec3)).project(this.ctx.camera)
    if (Math.abs(ndc.x) > 0.72 || ndc.y > 0.7 || ndc.y < -0.55) this.focus(p)
    return this
  }
  /** Turns by radians. */
  turn(by: number) { this.yaw += by; return this }
  /** Jumps to where it is going, without the glide. */
  snap() { this.fresh = true; return this }
  /** Direction away from the camera on the ground. */
  get forward() { return f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)) }

  /** Called by the engine each update. */
  step(dt: number) {
    if (!this.enabled) return
    const { input } = this.ctx
    if (this.rotate) { if (input.pressed('turnLeft')) this.yaw -= Math.PI / 4; if (input.pressed('turnRight')) this.yaw += Math.PI / 4 }
    if (!this.fixed) { const z = (input.down('zoomOut') ? 1 : 0) - (input.down('zoomIn') ? 1 : 0); if (z) this.scaleBy(Math.exp(z * 1.6 * dt), false) }
  }

  /** Finds the distance that shows all of the fitted area. A view of the whole stays one when the window changes. */
  private measure() {
    if (!this.fit) return
    const g = this.margin, m = typeof g === 'number' ? g : 0.05, phone = innerWidth < innerHeight, edge = typeof g === 'object' ? { top: g.top ?? m, bottom: g.bottom ?? m, side: g.side ?? m } : null, k = fitArea(this.fit.width, this.fit.depth, this.yaw, this.pitch, this.fov, innerWidth / innerHeight, edge ?? { top: m + (phone ? 0.13 : 0.07), bottom: m + (phone && this.ctx.input.touch ? 0.12 : 0), side: m })
    if (this.distance >= this.whole) this.distance = k.distance
    this.whole = k.distance; this.rise = k.offset; this.distance = Math.min(this.distance, this.whole)
  }

  private scaleBy(k: number, toward: boolean) {
    const far = Math.min(this.zoom[1], this.whole), was = this.distance, next = clamp(was * k, Math.min(this.zoom[0], far), far)
    // Zooming keeps the point under the cursor where it is.
    if (toward && was > 0 && !this.target) { this.pointer.onPlane(this.position.y, a); if (a.distanceTo(this.position) < was * 3) { const s = 1 - next / was; this.goal.x += (a.x - this.goal.x) * s; this.goal.z += (a.z - this.goal.z) * s } }
    this.distance = next >= this.whole * 0.999 ? this.whole : next
  }

  private ground(x: number, y: number, out: THREE.Vector3) {
    const cam = this.ctx.camera, o = b.setFromMatrixPosition(cam.matrixWorld)
    ndc.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2, 0.5).unproject(cam).sub(o)
    const t = ndc.y < -1e-3 ? (this.position.y - o.y) / ndc.y : 0
    return t > 0 ? out.copy(o).addScaledVector(ndc, t) : null
  }

  /** Reads drags, wheel, edges and the stick, then places the camera. Called for every drawn frame. */
  frame(dt: number) {
    if (!this.enabled) return
    const { camera: cam, input, physics, player } = this.ctx, p = this.pointer, wide = innerWidth, high = innerHeight, free = !p.claimed && !p.grabbed
    this.measure()
    const dist = this.distance
    if (!this.fixed && input.enabled) {
      if (p.wheel) this.scaleBy(Math.exp(p.wheel * 0.0014), true)
      if (p.pinch !== 1) this.scaleBy(1 / p.pinch, true)
      if (this.rotate) { if (p.twist) this.yaw += p.twist; if (p.turn.x || p.turn.y) { this.yaw -= p.turn.x * 0.006; this.yawNow -= p.turn.x * 0.006; this.pitch = clamp(this.pitch + p.turn.y * 0.004, 0.35, 1.5) } }
      this.dragging(p, dt, free)
      if (this.pan) {
        let x = 0, y = 0
        if (!player && p.kind !== 'pad' && this.keys === 'pan') { x = input.move.x; y = input.move.y }
        const e = p.kind === 'pad' ? 30 : 14, edge = this.edge && !p.down && (p.kind === 'pad' || (p.kind === 'mouse' && p.inside && !input.touch))
        const ex = edge ? (p.live.x < e ? -1 : p.live.x > wide - e ? 1 : 0) : 0, ey = edge ? (p.live.y < e ? 1 : p.live.y > high - e ? -1 : 0) : 0
        // A short stay at the edge first, so leaving the window does not move the view.
        this.dwell = ex || ey ? this.dwell + dt : 0
        if (this.dwell > 0.18) { x += ex; y += ey }
        if (x || y) {
          this.target = null; this.fling.set(0, 0, 0)
          const v = dist * 0.85 * dt, s = Math.sin(this.yaw), c = Math.cos(this.yaw)
          this.goal.x += (s * y - c * x) * v; this.goal.z += (c * y + s * x) * v
        }
        if (!this.wasDrag) { this.goal.addScaledVector(this.fling, dt); this.fling.multiplyScalar(Math.exp(-5 * dt)) }
      }
    }
    p.wheel = p.twist = 0; p.pinch = 1; p.slide.set(0, 0); p.turn.set(0, 0)
    if (this.target) { const t = 'position' in this.target ? this.target.position : this.target; this.goal.x = t.x; this.goal.z = t.z }
    if (this.bounds) {
      let [x0, z0, x1, z1] = this.bounds
      // The more of the area is in view, the less there is to pan.
      if (this.fit) { const k = Math.max(this.slack, clamp(1 - this.distance / this.whole)), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; x0 = cx + (x0 - cx) * k; x1 = cx + (x1 - cx) * k; z0 = cz + (z0 - cz) * k; z1 = cz + (z1 - cz) * k }
      this.goal.x = clamp(this.goal.x, x0, x1); this.goal.z = clamp(this.goal.z, z0, z1)
    }
    if (this.level !== undefined) this.goal.y = this.level
    else { const g = physics.fieldAt(this.goal.x, this.goal.z); if (g > -Infinity) this.goal.y = damp(this.goal.y, g + this.above, 6, dt) }
    const want = this.distance, lift = this.fit ? this.rise * clamp(want / this.whole) : 0
    if (this.fresh) { this.fresh = false; this.position.copy(this.goal); this.yawNow = this.yaw; this.distNow = want; this.pitchNow = this.pitch; this.riseNow = lift; this.yMove = this.goal.y }
    const n = this.position, rate = this.target ? 7 : 12
    n.x = damp(n.x, this.goal.x, rate, dt); n.z = damp(n.z, this.goal.z, rate, dt); this.yMove = damp(this.yMove, this.goal.y, 5, dt); n.y = this.yMove
    this.yawNow = dampAngle(this.yawNow, this.yaw, 9, dt); this.distNow = damp(this.distNow, want, 10, dt); this.pitchNow = damp(this.pitchNow, this.pitch, 12, dt); this.riseNow = damp(this.riseNow, lift, 10, dt)
    // Straight down has no "up" on screen, so stop just short of it.
    const pitch = Math.min(this.pitchNow, 1.55), cp = Math.cos(pitch), sp = Math.sin(pitch), sy = Math.sin(this.yawNow), cy = Math.cos(this.yawNow)
    f.set(sy * cp, -sp, cy * cp); u.set(sy * sp, cp, cy * sp); r.crossVectors(f, u)
    cam.position.copy(n).addScaledVector(f, -this.distNow).addScaledVector(u, this.riseNow)
    if (!this.fit) { const floor = physics.fieldAt(cam.position.x, cam.position.z) + 1.2; if (cam.position.y < floor) cam.position.y = floor }
    this.clearAir()
    cam.up.set(0, 1, 0); cam.rotation.set(-pitch, this.yawNow + Math.PI, 0, 'YXZ')
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix() }
  }

  private dragging(p: Pointer, dt: number, free: boolean) {
    const on = free && p.dragging && this.drag !== false && p.kind !== 'pad' && p.kind !== 'bot'
    if (on && this.wasDrag) {
      if (this.drag === 'turn') { const dx = p.live.x - this.last.x; this.yaw -= dx * 0.006; this.yawNow -= dx * 0.006; this.pitch = clamp(this.pitch + (p.live.y - this.last.y) * 0.004, 0.35, 1.5) }
      else if (this.pan) { this.slip(this.last.x, this.last.y, p.live.x, p.live.y); if (dt > 0) this.fling.lerp(b.set(f.x / dt, 0, f.z / dt), 0.35) }
    } else if (!on && this.wasDrag && this.fling.length() < this.distance * 0.25) this.fling.set(0, 0, 0)
    if (on) this.last.copy(p.live)
    this.wasDrag = on
    if (this.pan && (p.slide.x || p.slide.y)) this.slip(p.live.x, p.live.y, p.live.x + p.slide.x, p.live.y + p.slide.y)
  }
  /** Moves the ground with the finger. The step is left in f. */
  private slip(x0: number, y0: number, x1: number, y1: number) {
    f.set(0, 0, 0)
    if ((x0 === x1 && y0 === y1) || !this.ground(x0, y0, a)) return
    const keep = r.copy(a)
    if (!this.ground(x1, y1, a)) return
    f.subVectors(keep, a).setY(0)
    if (f.length() > this.distance * 0.6) f.setLength(this.distance * 0.6)
    this.target = null
    this.goal.add(f); this.position.add(f)
  }
  /** On a phone the camera stands far back to show a wide field. Fog made for walking would hide it, so it thins out with the distance. */
  private clearAir() {
    const fog = this.ctx.scene.fog as THREE.FogExp2 | null
    if (!fog) return
    if (fog.density !== this.thin) this.thick = fog.density
    fog.density = this.thin = this.thick * Math.min(1, 24 / this.distNow)
  }
  dispose() { this.enabled = false; const fog = this.ctx.scene.fog as THREE.FogExp2 | null; if (fog && fog.density === this.thin) fog.density = this.thick }
}
