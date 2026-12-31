import * as THREE from 'three'
import type { Ctx } from '../../engine/types'
import { Body, Pose } from './hunterbody'
import { hunterFile, hunterLook, type HunterLook } from './hunterfile'
import { grips, Rifle } from './rifle'

// The hunter: his body, his clothes and his rifle, put together and drawn. How he moves is in huntermove.ts.

const SHOULDER = new THREE.Vector3(-0.15, 1.5, 0), AT = new THREE.Vector3()
export class Hunter {
  readonly object = new THREE.Group(); readonly pose = new Pose(); readonly rifle = new Rifle(); readonly hold = grips()
  /** Where the rifle is, in metres of the world. */ readonly gun = { at: new THREE.Vector3(0, 1.1, 0.25), turn: new THREE.Quaternion(), open: 0, pull: 0, /** Hangs on his right shoulder by its sling. */ hung: false }
  level = 0; readonly look: HunterLook; readonly body: Body
  private constructor(private ctx: Ctx, file: Awaited<ReturnType<typeof hunterFile>>) {
    this.look = hunterLook(file); this.body = new Body(file, this.look.bones); if (!ctx.renderer.quality) this.body.pace = 180; this.object.name = 'hunter'; this.object.add(this.look.mesh, this.rifle.object, this.rifle.sling); this.object.add(this.look.trail()); ctx.scene.add(this.object)
    const r = ctx.renderer as unknown as { shadow?: { movers: THREE.Object3D[] }; trails?: THREE.Object3D[] }; r.trails?.push(this.look.trail()); this.object.userData.ball = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.5); r.shadow?.movers.push(this.object)
  }
  static async load(ctx: Ctx) { return new Hunter(ctx, await hunterFile()) }
  /** Called once body and rifle are where they belong. */ placed: (() => void) | null = null
  /** Draws what `pose` and `gun` say. ground: height of the floor. */
  apply(dt: number, ground: (x: number, z: number) => number) {
    const b = this.body, o = b.origin.set(this.pose.hips.at.x, 0, this.pose.hips.at.z); o.y = ground(o.x, o.z); this.object.position.copy(o)
    b.limbs(this.pose); b.cloth(dt, ground); b.write(); this.look.moved(); const u = this.look.uniforms.uBent.value; for (let i = 0; i < 5; i++) u[i] = b.bent[i]!
    const g = this.rifle; g.object.position.copy(this.gun.at).sub(o); g.object.quaternion.copy(this.gun.turn); g.action(this.gun.open, this.gun.pull); g.swing(dt, this.gun.at, this.gun.turn, [{ a: b.arms[0].E, b: b.arms[0].W, r: 0.055 }, { a: b.arms[1].E, b: b.arms[1].W, r: 0.055 }], this.gun.hung ? b.on('chest', SHOULDER, AT) : null); g.sling.position.copy(o).negate()
    this.placed?.()
  }
  /** Takes the version that fits his size on the screen. high: height of the picture in dots. */
  see(eye: THREE.PerspectiveCamera, high: number) { const dots = ((1.85 / Math.max(0.5, eye.position.distanceTo(this.pose.hips.at))) * high) / (2 * Math.tan((eye.fov * Math.PI) / 360)), n = this.level, up = n === 0 ? 0.9 : 1, d = dots > 360 * up ? 0 : dots > 95 * (n === 1 ? 0.9 : 1) ? 1 : 2; if (d !== n) this.show(d) }
  show(n: number) { this.level = n; this.look.level(n); this.rifle.level(n) }
  dispose() { const r = this.ctx.renderer as unknown as { shadow?: { movers: THREE.Object3D[] }; trails?: THREE.Object3D[] }; for (const [l, x] of [[r.trails, this.look.trail()], [r.shadow?.movers, this.object]] as [THREE.Object3D[] | undefined, THREE.Object3D][]) { const i = l?.indexOf(x) ?? -1; if (i >= 0) l!.splice(i, 1) } this.object.removeFromParent(); this.look.dispose(); this.rifle.dispose() }
}
