import * as THREE from 'three'
import { Rng, type Vec3 } from '../engine-next/math'
import type { HitInfo, Mob } from '../engine-next/mobs'
import type { Ctx } from '../engine-next/types'
import type { Walk } from './city'
import { person, type Style } from './people'
import { prepareBodies, type RealBody } from './soldier'
import type { Traffic } from './traffic'

// People who walk the pavements of a city(), wait at the zebra until no car
// comes, stop now and then, and run when something frightens them.

export interface PedestrianOptions {
  /** city().walks, or a net of your own. */ walks: readonly Walk[]
  /** Default 40, 24 on phones. */ count?: number
  /** So that nobody steps in front of a car. */ traffic?: Traffic
  /** People further away than this come back closer to the player, out of sight. Default 80 metres. 0 leaves them. */ near?: number
  styles?: readonly Style[]; seed?: number
  /** Default 30. */ health?: number
  onDeath?: (m: Mob, hit: HitInfo) => void
}
interface Mind { from: number; to: number; side: number; wait: number; fear: number; pace: number; still: number }
const V = new THREE.Vector3(), E = new THREE.Vector3(), LOOK = new THREE.Vector3()

/** The same few dozen people come back in every run, so nothing is built while somebody plays. */
const folk = new WeakMap<object, Map<number, RealBody>>()
const bodyOf = (ctx: Ctx, i: number, o: { seed?: number; styles?: readonly Style[] }) => {
  let all = folk.get(ctx.scene); if (!all) folk.set(ctx.scene, (all = new Map()))
  const seed = (o.seed ?? 1) * 137 + i, ready = all.get(seed); if (ready) { all.delete(seed); ready.object.visible = true; return ready }
  return person({ seed, style: o.styles?.[i % o.styles.length] })
}
/** Call it in setup: makes the people of the first run and their shaders while the game loads. */
export function preparePedestrians(ctx: Ctx, o: { count?: number; seed?: number; styles?: readonly Style[] } = {}) {
  const n = o.count ?? (ctx.renderer.quality ? 40 : 24), made: [number, RealBody][] = Array.from({ length: n }, (_, i) => [(o.seed ?? 1) * 137 + i, bodyOf(ctx, i, o)])
  const all = folk.get(ctx.scene)!; for (const [k, b] of made) all.set(k, b)
  prepareBodies(ctx, made.map((q) => q[1]))
}

export class Pedestrians {
  readonly list: Mob[] = []
  private readonly minds = new Map<Mob, Mind>(); private readonly rng: Rng; private readonly near: number; private readonly half: number[] = []; private turn = 0; private readonly stopTimer: () => void
  constructor(private readonly ctx: Ctx, private readonly o: PedestrianOptions) {
    const { walks } = o, r = (this.rng = new Rng((o.seed ?? 1) * 6007 + 9)), n = o.count ?? (ctx.renderer.quality ? 40 : 24); this.near = o.near ?? 80
    if (!walks.length) throw new Error('pedestrians() needs walks, for example city().walks')
    for (let i = 0; i < n; i++) {
      const mind: Mind = { from: 0, to: 0, side: r.range(-0.35, 0.95), wait: r.chance(0.12) ? r.range(2, 12) : 0, fear: 0, pace: r.range(1.05, 1.55), still: 0 }, at = this.place(mind, i < n * 0.6 ? 45 : this.near || 1e9, 0)
      const m = ctx.mobs.add({ body: bodyOf(ctx, i, o), at, kind: 'person', speed: mind.pace, health: o.health ?? 30, turn: 5, yaw: Math.atan2(walks[mind.to]!.at[0] - at[0], walks[mind.to]!.at[2] - at[2]), think: (q, dt) => this.think(q, mind, dt), onHurt: (q) => this.scare(q.position, 22), onDeath: o.onDeath })
      this.minds.set(m, mind); this.list.push(m)
    }
    this.stopTimer = ctx.time.every(0.25, () => this.recall())
    ctx.run.own({ dispose: () => { this.stopTimer(); this.minds.clear(); this.list.length = 0 } })
  }
  /** Somewhere on a pavement within reach of the player. */
  private place(mind: Mind, reach: number, away: number): Vec3 {
    const { walks } = this.o, r = this.rng, eye = this.ctx.player?.position ?? this.ctx.camera.position; let best: Vec3 = [...walks[0]!.at], left = Infinity
    for (let k = 0; k < 40; k++) {
      const a = r.int(0, walks.length - 1), w = walks[a]!; if (!w.next.length) continue
      const b = r.pick(w.next), q = walks[b]!, t = r.next(), x = w.at[0] + (q.at[0] - w.at[0]) * t + w.away[0] * mind.side, z = w.at[2] + (q.at[2] - w.at[2]) * t + w.away[1] * mind.side, d = Math.hypot(x - eye.x, z - eye.z), miss = d < away ? away - d + 100 : Math.max(0, d - reach)
      if (away && miss < 100 && this.seen(x, w.at[1] + 1, z)) continue
      if (this.list.some((m) => Math.hypot(m.position.x - x, m.position.z - z) < 0.9)) continue
      if (miss < left) { left = miss; best = [x, w.at[1], z]; mind.from = a; mind.to = b; if (!miss) break }
    }
    return best
  }
  private seen(x: number, y: number, z: number) { const c = this.ctx.camera; E.setFromMatrixPosition(c.matrixWorld); V.set(x, y, z); c.getWorldDirection(LOOK); const d = V.clone().sub(E), l = d.length(); return d.dot(LOOK) / l > 0.35 && l < 90 && this.ctx.physics.sees(E, V) }
  private recall() {
    const m = this.list[(this.turn = (this.turn + 1) % Math.max(1, this.list.length))], p = this.ctx.player?.position; if (!m || !p || !this.near) return
    const mind = this.minds.get(m)!, far = Math.hypot(m.position.x - p.x, m.position.z - p.z) > this.near; if (m.dead || (!far && mind.still < 6) || this.seen(m.position.x, m.position.y + 1, m.position.z)) return
    const at = this.place(mind, this.near * 0.7, 28); mind.still = 0; m.position.set(...at); m.velocity.set(0, 0, 0)
  }
  /** Everybody within range runs from this point. */
  scare(at: { x: number; z: number }, range = 30) { for (const [m, mind] of this.minds) if (!m.dead && Math.hypot(m.position.x - at.x, m.position.z - at.z) < range) { mind.fear = this.rng.range(5, 9); mind.wait = 0; const a = this.o.walks[mind.from]!.at, b = this.o.walks[mind.to]!.at; if (Math.hypot(b[0] - at.x, b[2] - at.z) < Math.hypot(a[0] - at.x, a[2] - at.z)) { const t = mind.from; mind.from = mind.to; mind.to = t } } }

  private think(m: Mob, mind: Mind, dt: number) {
    const { walks, traffic } = this.o, a = walks[mind.from]!, b = walks[mind.to]!, r = this.rng, cross = a.over.includes(mind.to)
    mind.fear = Math.max(0, mind.fear - dt)
    if (mind.wait > 0) { mind.wait -= dt; return }
    const x = b.at[0] + b.away[0] * mind.side - m.position.x, z = b.at[2] + b.away[1] * mind.side - m.position.z, l = Math.hypot(x, z)
    if (l < 0.55) {
      const ways = b.next.filter((k) => k !== mind.from), over = b.over.filter((k) => k !== mind.from), go = over.length && !cross && mind.fear <= 0 && r.chance(0.3) ? r.pick(over) : ways.length ? r.pick(ways) : mind.from
      mind.from = mind.to; mind.to = go; if (b.over.includes(go)) mind.wait = 0.6; else if (mind.fear <= 0 && r.chance(0.05)) mind.wait = r.range(2, 9)
      return
    }
    // At the kerb: look first, then go. Cars see people on the road as well.
    if (cross && mind.fear <= 0) { const done = Math.hypot(m.position.x - a.at[0] - a.away[0] * mind.side, m.position.z - a.at[2] - a.away[1] * mind.side); if (done < 0.8 && traffic?.cars.some((c) => { const dx = m.position.x - c.position.x, dz = m.position.z - c.position.z, d = Math.hypot(dx, dz); return d < 20 && c.speed > 1.5 && (dx * c.velocity.x + dz * c.velocity.z) / (d * c.speed || 1) > 0.6 })) { mind.wait = 0.5; m.face({ x: b.at[0], z: b.at[2] }); return } }
    const sp = (mind.fear > 0 ? 4.6 : mind.pace) / l; m.speed = mind.fear > 0 ? 4.6 : mind.pace; let sx = x * sp, sz = z * sp
    // Step aside for others, always to the same hand, and around the player.
    const dodge = (p: { x: number; z: number }) => { const dx = p.x - m.position.x, dz = p.z - m.position.z, d = Math.hypot(dx, dz); if (d < 1.5 && d > 0.01 && dx * x + dz * z > 0) { const k = ((1.5 - d) * 1.1) / d; sx += -dz * k; sz += dx * k } }
    for (const q of this.list) if (q !== m && !q.dead && Math.abs(q.position.x - m.position.x) < 1.5 && Math.abs(q.position.z - m.position.z) < 1.5) dodge(q.position)
    if (this.ctx.player) dodge(this.ctx.player.position)
    // And around the camera, so nobody walks through the picture. Who still ends up inside it is not drawn.
    E.setFromMatrixPosition(this.ctx.camera.matrixWorld)
    const by = E.y - m.position.y > 0 && E.y - m.position.y < 2.4; if (by) dodge(E)
    m.body.object.visible = !by || Math.hypot(E.x - m.position.x, E.z - m.position.z) > 0.45
    m.steer(sx, sz); mind.still = Math.hypot(m.velocity.x, m.velocity.z) < 0.25 ? mind.still + dt : 0
    if (mind.still > 2.5) { mind.side = r.range(-0.3, 0.95); const t = mind.from; mind.from = mind.to; mind.to = t; mind.still = 0 }
  }
}
/** People on the pavements. Call it in startRun. */
export const pedestrians = (ctx: Ctx, o: PedestrianOptions) => new Pedestrians(ctx, o)
