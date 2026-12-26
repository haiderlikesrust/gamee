import * as THREE from 'three'
import type { Weapon } from '../engine/models'
import type { Remote } from '../engine/mate'
import type { Seat } from '../engine/room'
import type { Player } from '../engine/players'
import type { Ctx } from '../engine/types'
import { attach } from './part'
import { bodyLooks, BoxBody, boxBody } from './body'
import { blockTool } from './held'
import { namesOf } from './names'
import type { BlockWorld } from './world'

// How the others of a match look in this style: a body made of boxes, the thing they hold, and that they are seen digging,
// hitting and building. What they hold and do travels with their place, so it costs nothing extra.

export interface CompanyOptions {
  /** Look of the player here, a name of bodyLooks(). The others see him in it. */
  look?: string
  /** The colour of his side as a band around the head. Default: only when people fight each other. */
  bands?: boolean
}
const LOOKS = ['miner', 'scout', 'pilot', 'smith', 'farmer', 'polar', 'clockwork']
/** Seconds of one blow with a tool, as somebody else sees it. */
const BLOW = 0.42

export class Company {
  private names; private state = new Map<number, { name: string | null; tools: Map<string, Weapon>; t: number }>(); private looks = new Map<number, string>(); private bodies = new Map<number, BoxBody>()
  constructor(private ctx: Ctx, world: BlockWorld, o: CompanyOptions = {}) {
    const { room } = ctx, n = (this.names = namesOf(world)), bands = o.bands ?? room.fights
    const look = room.look as Record<string, unknown>
    room.weapons = () => [...n.list.slice(0, 254)]; (room as unknown as { kinds: null }).kinds = null; room.give = () => null
    room.takes_('')
    look.stance = (p: Remote, raise: number) => this.shows(p, raise)
    look.shoots = (p: Remote) => { p.body.play('slash'); ctx.audio.play('swing', { at: p.position, volume: 0.5 }) }
    look.quietNames = room.fights
    room.body((s) => {
      const body = boxBody({ look: this.looks.get(s.n) ?? LOOKS[s.n % LOOKS.length]! }) as BoxBody
      if (bands) band(body, s.color)
      this.bodies.set(s.n, body)
      return body
    })
    // What somebody wears is told once, and again to whoever comes late.
    room.on('looks', (i: number, from) => { const l = bodyLooks()[i]; if (!l || this.looks.get(from.n) === l) return; this.looks.set(from.n, l); this.bodies.get(from.n)?.dress(l) })
    if (o.look) { const i = bodyLooks().indexOf(o.look); ctx.time.after(0, () => room.send('looks', Math.max(0, i))) }
  }
  /** What the player here holds, and whether his hands are at work. Once an update. */
  own(held: string | null, works: boolean) { const { room } = this.ctx; room.takes_(this.names.list[this.names.of(held)] ?? ''); room.hands.raise = works ? 3 : 1 }
  /** The player here hits or puts something down. */
  swing() { this.ctx.room.fires() }
  /** What a computer holds, and whether it works. Only the host calls it. */
  as(seat: Seat<Player>, held: string | null, works: boolean) { const p = (seat as unknown as { far: Remote | null }).far; if (!p) return; p.held = this.names.of(held); p.pose.raise = works ? 3 : 1 }
  /** A computer hits. */
  hits(seat: Seat<Player>) { const p = (seat as unknown as { far: Remote | null }).far; if (!p) return; p.shots = ((Math.max(0, p.shots) + 1) & 255); p.body.play('slash'); this.ctx.audio.play('swing', { at: p.position, volume: 0.5 }) }
  private shows(p: Remote, raise: number) {
    // Two can stand in the same place. From inside, the other one would be only a few loose boxes.
    const c = this.ctx.camera.position, f = p.position
    if (Math.hypot(c.x - f.x, c.z - f.z) < 0.62 && c.y > f.y - 0.3 && c.y < f.y + 2.1) p.body.object.visible = false
    let s = this.state.get(p.seat.n)
    if (!s) this.state.set(p.seat.n, (s = { name: null, tools: new Map(), t: 0 }))
    const name = this.names.at(p.held)
    if (name !== s.name) { s.name = name; let w: Weapon | null = null; if (name) { w = s.tools.get(name) ?? null; if (!w) s.tools.set(name, (w = blockTool(name))) } p.body.hold(w) }
    if (raise !== 3 || p.dead) s.t = 0
    else if ((s.t -= this.ctx.time.dt) <= 0) { s.t = BLOW; p.body.play(/pick|axe|shovel|hoe/.test(name ?? '') ? 'chop' : 'slash', { seconds: BLOW }) }
  }
  dispose() { const look = this.ctx.room.look as Record<string, unknown>; delete look.stance; delete look.shoots; delete look.quietNames; for (const s of this.state.values()) for (const w of s.tools.values()) w.object.traverse((m: THREE.Object3D) => { const x = m as THREE.Mesh; if (x.isMesh) (x.material as THREE.Material).dispose() }) }
}
/** A band around the head in the colour of a side. Everybody sees from afar who belongs to whom. */
function band(body: BoxBody, color: string) {
  const k = body.height / 1.8, m = new THREE.Mesh(new THREE.BoxGeometry(0.535 * k, 0.1 * k, 0.535 * k), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.45, roughness: 0.8 }))
  m.position.set(0, 0.36 * k, 0); body.bones.head.add(m)
}

/** The figures of all others. In startRun, before anybody is seen, only when ctx.room.together. */
export const blockCompany = (ctx: Ctx, world: BlockWorld, o: CompanyOptions = {}): Company => attach(ctx, new Company(ctx, world, o))
