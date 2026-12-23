import * as THREE from 'three'
import { Crowd, type CrowdOptions } from './crowd'
import { angleDelta, clamp, toVec, type PointLike } from './math'
import type { Ctx } from './types'
import { disposeTree } from './world'

// Models that are only looked at: animals in a field, a parked bus, a dancer.
// The engine puts them into the scene, animates them and takes them away.

/** A person, creature, vehicle, weapon or crowd. */
export interface Showable { object: THREE.Object3D; move?(vx: number, vz: number): unknown; update?(dt: number, state?: any): void; dispose?(): void }
export interface AddOptions {
  /** Middle of the underside. */
  at?: PointLike
  turn?: number
  /** Attaches it to another object, for example the seat of a vehicle or a hand. */
  on?: THREE.Object3D
}
export interface CastCtx {
  /**
   * Shows a model and animates it from now on: person, creature, vehicle or sculpture. Returns it.
   * Move object.position and it walks or rolls by itself. Made in setup it stays, made during a run it goes with the run.
   */
  add<T extends Showable | THREE.Object3D>(thing: T, o?: AddOptions): T
  /**
   * Hundreds of animated copies of a creature, person or vehicle in one draw call. Lives like add().
   * Make it in setup: the first of a kind takes up to a quarter second. Enemies are cleared for every run.
   */
  crowd(kind: string, max: number, o?: CrowdOptions): Crowd
}
interface Entry { body: Showable; root: THREE.Object3D; free: boolean; x: number; z: number; yaw: number; speed: number; moved: boolean }

const MID = new THREE.Vector3()
const isObject = (t: Showable | THREE.Object3D): t is THREE.Object3D => (t as THREE.Object3D).isObject3D === true

export class Cast implements CastCtx {
  private list: Entry[] = []
  constructor(private ctx: Ctx) {}

  add = <T extends Showable | THREE.Object3D>(thing: T, o: AddOptions = {}): T => {
    const plain = isObject(thing), body: Showable = plain ? { object: thing } : (thing as Showable), root = body?.object
    if (!root?.isObject3D) throw new Error('ctx.add needs a model: humanoid(), creature(), vehicle(), weapon(), or sculpt()...mesh()')
    if (o.at) toVec(o.at, root.position)
    if (o.turn !== undefined) root.rotation.y = o.turn
    ;(o.on ?? this.ctx.scene).add(root)
    if (!o.on && !(thing instanceof Crowd)) this.ctx.smooth(root)
    if (this.ctx.run.active) this.ctx.run.own({ dispose: () => { if (body.dispose) body.dispose(); else { root.removeFromParent(); disposeTree(root) } } })
    this.list = this.list.filter((e) => e.root !== root)
    if (body.update) this.list.push({ body, root, free: !o.on, x: root.position.x, z: root.position.z, yaw: root.rotation.y, speed: 0, moved: false })
    return thing
  }

  private heard = -1
  crowd = (kind: string, max: number, o: CrowdOptions = {}): Crowd => {
    const c = new Crowd(kind, max, o), { ctx } = this, { mobs } = ctx
    c.byEngine = true
    c.world = {
      physics: ctx.physics, nav: () => ctx.navGrid, boost: () => (o.enemy ? ctx.run.boost('damage') : 1),
      died: (w) => {
        if (!o.enemy) return
        w.center(MID); ctx.fx.burst({ at: MID, count: 6, color: '#fff3dc', color2: ctx.theme.accent, speed: 3, size: 0.2, grow: 0.1, life: 0.35, gravity: 6, drag: 2, shape: 'dot', glow: 0 })
        if (Math.abs(ctx.time.now - this.heard) > 0.04) { this.heard = ctx.time.now; ctx.audio.play('kill', { at: MID, volume: 0.45 }) }
      },
    }
    if (o.enemy) { mobs.crowds.add(c); const end = c.dispose.bind(c); c.dispose = () => { mobs.crowds.delete(c); end() } }
    return this.add(c)
  }

  /** After the game's update, so everything shows where the game just put it. */
  step(dt: number) {
    let n = 0
    for (const e of this.list) {
      if (!e.root.parent) continue
      this.list[n++] = e
      const { body, root } = e
      if (body instanceof Crowd) { body.tick(dt); continue }
      const dx = root.position.x - e.x, dz = root.position.z - e.z, turn = angleDelta(e.yaw, root.rotation.y), d = Math.hypot(dx, dz)
      e.x = root.position.x; e.z = root.position.z; e.yaw = root.rotation.y
      // A jump across the level is not a walk.
      const goes = e.free && d > 1e-5 && d < 3 && dt > 0, vx = goes ? dx / dt : 0, vz = goes ? dz / dt : 0
      if (body.move) { if (goes || e.moved) body.move(vx, vz); e.moved = goes; body.update!(dt); continue }
      e.speed += ((vx * Math.sin(e.yaw) + vz * Math.cos(e.yaw)) - e.speed) * Math.min(1, dt * 12)
      body.update!(dt, { speed: e.speed, throttle: Math.abs(e.speed) > 0.5 ? 0.6 : 0, steer: goes ? clamp(-turn / dt, -1, 1) : 0 })
    }
    this.list.length = n
  }
}
