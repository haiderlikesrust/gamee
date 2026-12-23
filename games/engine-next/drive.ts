import * as THREE from 'three'
import { Armor } from './armor'
import { Flyer } from './flyer'
import { Machine } from './machine'
import { lerp, smooth } from './math'
import type { Player, Vehicle } from './players'
import type { Ctx } from './types'

// Getting in and out: the walking player and the machine swap places as
// ctx.player, the camera glides from one to the other.

export type Drivable = Vehicle | Flyer | Armor
export interface EnterOptions { /** Show the walker in the seat. Default: when the seat is empty and has no roof. */ sit?: boolean; /** Seconds of the camera move. */ blend?: number }
export interface DriveOptions { /** Metres to the side of the machine. */ range?: number; /** Text after the key. */ text?: string; /** Machines that may not be entered return false. */ allow?: (v: Drivable) => boolean }

const RAY = new THREE.Raycaster(), UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0), V = new THREE.Vector3(), W = new THREE.Vector3(), SEAT_SPOTS = [[1, 0], [-1, 0], [0.8, -0.8], [-0.8, -0.8], [0, -1.6], [0, 1.6]] as const
type Loose = { driven: boolean; enabled: boolean; frame: Player['frame']; die: Player['die'] }

/** Eases the picture from where the camera is now to where a controller puts it. */
export function blendCamera(ctx: Ctx, p: Player, seconds = 0.6) {
  const cam = ctx.camera, from = cam.position.clone().sub(p.position), turn = cam.quaternion.clone(), fov = cam.fov, at = new THREE.Vector3(), q = new THREE.Quaternion(), own = p as unknown as Loose
  let t = 0, trueFov = 0
  delete (own as Partial<Loose>).frame
  const frame = p.frame
  own.frame = (dt, alpha) => {
    // The controller must find the camera as it left it, not as it was blended.
    if (trueFov) { cam.position.copy(at); cam.quaternion.copy(q); cam.fov = trueFov }
    frame.call(p, dt, alpha)
    at.copy(cam.position); q.copy(cam.quaternion); trueFov = cam.fov; t += dt
    const k = smooth(t / seconds)
    if (k >= 1) { delete (own as Partial<Loose>).frame; return }
    cam.position.lerpVectors(V.copy(from).add(p.position), at, k); cam.quaternion.slerpQuaternions(turn, q, k)
    const f = lerp(fov, trueFov, k); if (Math.abs(f - cam.fov) > 0.01) cam.fov = f
    cam.updateProjectionMatrix()
  }
}
const headingOf = (v: Drivable) => (v instanceof Armor ? v.heading : v instanceof Flyer ? v.noseYaw : v.yaw)

export class Drive {
  /** The machine the player sits in, or null while walking. */
  vehicle: Drivable | null = null
  /** The walking player while it sits in a machine. */
  walker: Player | null = null
  onEnter: ((v: Drivable) => void) | null = null
  onLeave: ((v: Drivable) => void) | null = null
  private seated: THREE.Object3D | null = null; private stopSync: (() => void) | null = null; private owned = false; private wait = 0; private prompted = false; private hint = 0
  private userHurt: Player['onHurt'] = null
  constructor(private ctx: Ctx) {}

  /** Closest machine the player could enter. */
  near(range = 2, allow?: (v: Drivable) => boolean): Drivable | null {
    const p = this.ctx.player; let best: Drivable | null = null, d = range
    if (!p || this.vehicle) return null
    for (const v of this.ctx.vehicles as Drivable[]) {
      if (v.driven || v.dead || (v as Player) === p || (v instanceof Machine && v.team === 'foe') || (allow && !allow(v))) continue
      const q = Math.hypot(v.position.x - p.position.x, v.position.z - p.position.z) - v.radius
      if (q < d && Math.abs(v.position.y - p.position.y) < 3) { d = q; best = v }
    }
    return best
  }

  /** Shows the key hint and handles getting in and out. Call it every update. */
  update(dt: number, o: DriveOptions = {}): 'enter' | 'leave' | null {
    const { input, hud, player } = this.ctx
    this.wait -= dt
    if (!player || player.dead || !player.enabled) { this.say(null); return null }
    if (!this.owned) { input.bind('interact', { touch: 'Drive' }); this.owned = true; this.ctx.run.own({ dispose: () => this.reset() }) }
    const press = input.pressed('interact') && this.wait <= 0, key = input.device === 'pad' ? 'Y' : input.device === 'touch' ? '' : 'E'
    if (this.vehicle) {
      this.hint -= dt
      this.say(this.hint > 0 ? key : null, 'Get out')
      if (press) { if (this.leave()) return 'leave'; hud.toast('No room to get out here') }
      return null
    }
    const v = this.near(o.range ?? 2, o.allow)
    this.say(v ? key : null, o.text ?? 'Drive')
    if (v && press && this.enter(v)) return 'enter'
    return null
  }
  private say(key: string | null, text = '') { if (key === null) { if (this.prompted) this.ctx.hud.prompt(null); this.prompted = false } else { this.ctx.hud.prompt(key, text); this.prompted = true } }

  /** Puts the walking player into a machine made with player: false. */
  enter(v: Drivable, o: EnterOptions = {}): boolean {
    const { ctx } = this, p = ctx.player
    if (!p || p.dead || v.dead || v.driven || this.vehicle || p === (v as Player)) return false
    if (!this.owned) { this.owned = true; ctx.run.own({ dispose: () => this.reset() }) }
    this.walker = p; this.vehicle = v; this.wait = 0.4; this.hint = 2.2
    p.enabled = false; p.collider.enabled = false; p.velocity.set(0, 0, 0)
    const body = p.body, seat = v.model.seat, open = seat && (o.sit ?? !this.covered(v, seat))
    if (body) {
      if (open && !seat.children.length) { seat.add(body.object); body.object.position.set(0, 0, 0); body.object.rotation.set(0, 0, 0); body.object.visible = true; body.move(0, 0); body.grounded = true; body.play((v.model as { seatPose?: string }).seatPose ?? 'drive'); this.seated = body.object } else body.object.visible = false
    }
    this.hold(v, true)
    ctx.player = v as Player
    // Keeping the mouse saves a click when getting out again.
    ctx.input.capture((v.capture || p.capture) && !ctx.bot.active)
    this.guard(v, p)
    this.stopSync = ctx.time.every(ctx.time.dt, () => { p.position.copy(v.position); if (this.seated) p.body!.update(ctx.time.dt) })
    blendCamera(ctx, v as Player, o.blend ?? 0.7)
    ctx.audio.play('clang', { volume: 0.35, pitch: 0.7 }); this.onEnter?.(v)
    return true
  }
  /** Whether a roof or canopy is over the seat: a head would stick out of it. Open seats have nothing above the hips. */
  private covered(v: Drivable, seat: THREE.Object3D) {
    v.model.object.updateMatrixWorld(true); RAY.set(seat.getWorldPosition(V).addScaledVector(UP, 6), DOWN); RAY.far = 5.22
    return RAY.intersectObject(v.model.object, true).length > 0
  }
  private hold(v: Drivable, on: boolean) { if (v instanceof Machine) v.setDriven(on); else (v as unknown as Loose).driven = on }

  /** Damage goes to the machine when it has health, else to the person in it. */
  private guard(v: Drivable, p: Player) {
    const strong = v instanceof Machine || v.showHealth
    this.userHurt = v.onHurt
    if (!strong) v.onHurt = (n, o) => { if (this.userHurt?.(n, o) === false) return false; if (p.hurt(n * 0.6, { ...o, knock: 0 })) v.safe = 0.2; return false }
    ;(v as unknown as Loose).die = () => {
      if (v.dead) return
      this.leave({ force: true }); v.health = 0
      if (v instanceof Machine) v.die(); else this.wreck(v)
      p.hurt(25, { from: v.position, knock: 9, always: true })
    }
  }
  private wreck(v: Vehicle) {
    const { ctx } = this
    v.dead = true; v.enabled = false; V.copy(v.position).setY(v.position.y + 0.8)
    ctx.fx.explosion(V, { size: 1.6, shake: 0.7 }); ctx.fx.debris(V, { count: 16, size: 0.25, speed: 9, color: ctx.theme.primary }); ctx.audio.play('explosion', { at: V })
    v.onDeath?.()
    ctx.time.after(0.05, () => { const i = ctx.vehicles.indexOf(v); if (i >= 0) ctx.vehicles.splice(i, 1); v.dispose() })
  }

  /** Gets out beside the machine. Returns false when there is no room. force puts the player on top instead. */
  leave(o: { force?: boolean; blend?: number } = {}): boolean {
    const { ctx } = this, v = this.vehicle, p = this.walker
    if (!v || !p) return false
    const yaw = headingOf(v), pace = Math.hypot(v.velocity.x, v.velocity.z), spot = this.spot(v, p, yaw)
    if (!spot && !o.force) return false
    if (!spot) W.copy(v.position).setY(v.position.y + v.height + 0.3)
    this.release(v, p)
    p.enabled = true; p.collider.enabled = true; p.teleport(W, yaw)
    this.hold(v, false); v.control(0, 0)
    ctx.player = p; ctx.input.capture(p.capture && !ctx.bot.active)
    if (pace > 5) { p.velocity.copy(v.velocity).multiplyScalar(0.7); p.body?.play('roll', { seconds: 0.6 }); ctx.fx.dust(p.position, 2); if (pace > 14) p.hurt((pace - 12) * 1.5) } else v.speed *= 0.3
    this.wait = 0.4
    blendCamera(ctx, p, o.blend ?? 0.6)
    this.onLeave?.(v)
    return true
  }
  private release(v: Drivable, p: Player) {
    this.stopSync?.(); this.stopSync = null
    delete (v as unknown as Partial<Loose>).frame; delete (v as unknown as Partial<Loose>).die
    v.onHurt = this.userHurt; this.userHurt = null
    if (p.body) { if (this.seated) { p.body.stop(); this.ctx.scene.add(p.body.object) } p.body.object.visible = true }
    this.seated = null; this.vehicle = null; this.walker = null
  }
  /** Free ground next to the machine, written to W. */
  private spot(v: Drivable, p: Player, yaw: number): boolean {
    const { physics } = this.ctx, d = v.radius + p.radius + 0.35, sx = Math.sin(yaw), sz = Math.cos(yaw), y = v.position.y
    for (const [side, along] of SEAT_SPOTS) {
      W.set(v.position.x + (sz * side + sx * along) * d, y + 1, v.position.z + (-sx * side + sz * along) * d)
      const g = physics.groundAt(W.x, W.z, y + 1.3, p.radius * 0.7)
      if (g < y - (v instanceof Flyer ? 6 : 2.5)) continue
      V.copy(v.position).setY(y + 1)
      if (!physics.sees(V, W, v)) continue
      W.y = g + p.height * 0.5
      if (physics.sphereContact(W, p.radius * 0.95)) continue
      W.y = g
      return true
    }
    return false
  }
  /** Called when a new run starts: the machine is removed by the engine, the walker by us. */
  private reset() {
    this.owned = false; this.prompted = false; this.wait = 0
    const v = this.vehicle, p = this.walker
    if (v && p) { this.release(v, p); if (p !== this.ctx.player) p.dispose() }
  }
}
