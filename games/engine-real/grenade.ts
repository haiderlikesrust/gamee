import * as THREE from 'three'
import { toVec, type Vec3 } from '../engine/math'
import type { Ctx } from '../engine/types'
import { Remote } from '../engine/mate'
import type { SeatX } from '../engine/room'
import { blastFx, type BlastOptions } from './blast'
import { mineIn } from './company'
import { gun } from './guns'
import { alarm, danger } from './mind'
import { effects, smoke } from './smoke'
import { RealBody } from './soldier'
import { sound } from './sounds'

// Things that fly and go off: hand grenades that bounce and roll, rockets that
// fly straight. The blast shows, sounds and hurts in one call.

export interface GrenadeOptions {
  from: Vec3 | THREE.Vector3
  /** Direction of the throw. Or give `to`, the place it should reach. */ dir?: Vec3 | THREE.Vector3
  to?: Vec3 | THREE.Vector3
  /** Metres per second at the start, 15 for a grenade. */ speed?: number
  /** Seconds until it goes off, 2.6. */ fuse?: number
  /** A rocket flies straight and goes off where it hits. */ rocket?: boolean
  radius?: number; damage?: number
  /** Who is hurt: enemy (default), player or all. */ hits?: 'enemy' | 'player' | 'all'
  /** The thrower. He is not hurt by his own rocket. */ by?: unknown
  /** Look of the blast, for example { dust: '#8b7f6d' }. */ blast?: Omit<BlastOptions, 'at'>
  onBlast?: (at: THREE.Vector3) => void
  /** Of somebody else, told by his browser: it flies here too, and hurts only who is moved on this screen. */ copy?: boolean
  /** dir is the whole direction, nothing is added for the throw. */ exact?: boolean
  /** The seat that threw it, for a computer. */ thrower?: SeatX | null
}
const UP = new THREE.Vector3(0, 1, 0), D = new THREE.Vector3(), E = new THREE.Vector3(), B = new THREE.Vector3()
export function grenade(ctx: Ctx, o: GrenadeOptions) {
  const at = toVec(o.from, new THREE.Vector3()).clone(), v = new THREE.Vector3(), rocket = !!o.rocket, speed = o.speed ?? (rocket ? 48 : 15), o3 = gun(rocket ? 'launcher' : 'grenade').object, thing = rocket ? new THREE.Mesh(SHELL, IRON) : o3, g = 9.8, reach = o.radius ?? (rocket ? 6.5 : 6)
  if (o.to) {
    // The flat throw that lands there, a little higher and slower for short ones.
    const goal = toVec(o.to, D), dx = goal.x - at.x, dz = goal.z - at.z, d = Math.max(0.5, Math.hypot(dx, dz)), t = 0.35 + d / speed
    if (rocket) v.subVectors(goal, at).setLength(speed); else v.set(dx / t, (goal.y - at.y + 0.5 * g * t * t) / t, dz / t).multiplyScalar(0.94)
  } else v.copy(toVec(o.dir ?? UP, D)).normalize().multiplyScalar(speed)
  if (!rocket && !o.to && !o.exact) v.y += 1.6
  // With others, or against computers: every screen lets it fly and works out what it does to the bodies it moves.
  const { room } = ctx, power = o.damage ?? (rocket ? 220 : 130), others = room.together || room.sham, enemy = o.hits === 'player'
  const who = o.thrower ?? (enemy ? null : room.doer !== undefined ? room.seats.find((s) => s.n === room.doer) ?? null : room.me)
  if (room.together && !o.copy && room.doer === undefined) { const all = [at.clone(), v.clone(), power, rocket, reach]; if (enemy) room.echo('grenade', all, null, () => 0); else if (who) room.act('grenade', all, who) }
  thing.position.copy(at); if (rocket) thing.quaternion.setFromUnitVectors(FRONT, D.copy(v).normalize())
  thing.userData.noBounce = true; thing.traverse((x) => { x.castShadow = true })
  ctx.scene.add(thing); ctx.smooth(thing)
  const trail = rocket ? smoke(ctx, { at, look: 'grey', size: 0.16, density: 1.4 }) : null, end = { done: false }
  let left = o.fuse ?? (rocket ? 3 : 2.6), spin = 14, last = 0, told = rocket || o.hits === 'player'
  const go = () => {
    if (end.done) return
    end.done = true; stop(); trail?.stop(); thing.removeFromParent()
    const floor = effects(ctx).floorAt(at.x, at.y, at.z, 1.5), p = at.clone(); if (floor > -1e3 && p.y - floor < 0.4) p.y = floor + 0.1
    if (o.hits !== 'player') alarm(ctx, p, 55, 'player')
    blastFx(ctx, { size: 'grenade', scale: rocket ? 1.35 : 1, ...o.blast, at: p })
    if (others) { burst(p); o.onBlast?.(p); return }
    const damage = o.damage ?? (rocket ? 220 : 130), hits = o.hits ?? 'enemy', from = E.copy(p).setY(p.y + 0.35), pl = ctx.player
    // The push comes from the blast and a little from below, wherever the man stands.
    if (hits !== 'player') { for (const m of ctx.mobs.list) if (!m.dead && m.body instanceof RealBody) { const c = m.center(D), d = c.distanceTo(from); if (d < reach) { c.y -= 0.25; m.body.wound(c, B.subVectors(c, from).setY(Math.max(0.6, c.y - from.y + 0.5)).normalize(), 2.4 + 2.2 * (1 - d / reach)) } } ctx.mobs.blast(from.clone(), reach, damage, { knock: 6, cause: 'grenade' }) }
    if (pl && !pl.dead && (hits !== 'enemy' || p.distanceTo(pl.position) < reach * 0.55) && !(rocket && o.by === pl && p.distanceTo(pl.eye) < 2)) { const d = pl.eye.distanceTo(p); if (d < reach && ctx.physics.sees(from, pl.eye)) pl.hurt(damage * 0.62 * (1 - d / reach), { from: p.clone(), knock: 4 }) }
    o.onBlast?.(p)
  }
  const burst = (p: THREE.Vector3) => {
    const from = p.clone().setY(p.y + 0.35), push = (m: { center(o: THREE.Vector3): THREE.Vector3; body: unknown }, d: number) => { if (m.body instanceof RealBody) { const c = m.center(D); c.y -= 0.25; m.body.wound(c, B.subVectors(c, from).setY(Math.max(0.6, c.y - from.y + 0.5)).normalize(), 2.4 + 2.2 * (1 - d / reach)) } }
    if (enemy) { if (!o.copy) for (const q of room.folk) { if (q.dead) continue; const d = q.eye.distanceTo(p); if (d < reach && ctx.physics.sees(from, q.eye)) q.hurt(power * 0.62 * (1 - d / reach), { from: p.clone(), knock: 4 }) } return }
    if (!o.copy) for (const m of ctx.mobs.list) { if (m.dead || m.seat) continue; const d = m.center(E).distanceTo(from) - m.radius; if (d > reach || !ctx.physics.sees(E, from)) continue; push(m, d); m.hurt(power * (1 - 0.6 * Math.max(0, d / reach)), { from: from.clone(), knock: 6, cause: 'grenade' }) }
    for (const { p: q, m } of mineIn(ctx)) {
      const s = room.seatOf(q), d = q.eye.distanceTo(p), self = s === who
      if (!s || !who || d >= reach || (rocket && self && d < 2) || !ctx.physics.sees(from, q.eye)) continue
      if (m) push(m, d)
      room.blow(s, power * (self ? 0.62 : 1) * (1 - d / reach), { from: p.clone(), knock: q instanceof Remote ? 0 : 4, by: who.n }, { cause: 'grenade' })
    }
  }
  const stop = ctx.time.every(1 / 60, () => {
    const dt = 1 / 60
    if (rocket) {
      const h = ctx.physics.raycast(at, D.copy(v).normalize(), v.length() * dt + 0.1, { layers: ['world', 'prop', 'enemy', 'player'], ignore: o.by })
      if (h) { at.copy(h.point).addScaledVector(h.normal, 0.12); go(); return }
      at.addScaledVector(v, dt)
    } else {
      const was = v.y, hit = ctx.physics.moveBall(at, v, 0.045, dt, 0.32, 0.9, g)
      if (hit && Math.abs(was) > 1.2 && ctx.time.now - last > 0.12) { last = ctx.time.now; sound(ctx, 'casing-soft', { at, volume: Math.min(1.4, Math.abs(was) * 0.25), pitch: 0.55 }) }
      if (hit) spin *= 0.6
      thing.rotation.x += spin * dt; thing.rotation.z += spin * 0.4 * dt
    }
    thing.position.copy(at)
    if (!told && left < 1.5) { told = true; danger(ctx, at, reach, 'player') }
    if ((left -= dt) <= 0) go()
  })
  ctx.run.own({ dispose() { if (end.done) return; end.done = true; stop(); trail?.stop(); thing.removeFromParent() } })
  return { at, go }
}
const FRONT = new THREE.Vector3(0, 0, 1)
const SHELL = new THREE.CapsuleGeometry(0.035, 0.34, 4, 10).rotateX(Math.PI / 2), IRON = new THREE.MeshStandardMaterial({ color: '#3d4034', roughness: 0.55, metalness: 0.4 })
