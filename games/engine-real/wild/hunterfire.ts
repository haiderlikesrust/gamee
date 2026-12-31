import * as THREE from 'three'
import type { Ctx } from '../../engine/types'
import { luck } from '../luck'
import { casing } from '../muzzle'
import { effects } from '../smoke'
import { clamp } from '../../engine/math'
import type { Hunter } from './hunter'
import type { Mover } from './huntermove'
import { MUZZLE, PORT } from './rifle'
import type { Stir } from './stir'

const P = new THREE.Vector3(), D = new THREE.Vector3(), L = new THREE.Vector3()
/** A short flash and thin smoke that starts at the steel and thins out in front of it. By day a rifle shows little more. */
function burst(ctx: Ctx) {
  const f = effects(ctx), Z = f.sprites, far = P.distanceTo(f.eye), share = f.share(P.x, P.y, P.z), sun = f.sunAt(P.x, P.y, P.z)
  if (far > 220) return
  for (const [frame, size, stands] of [[(luck() * 8) | 0, 0.062, true], [8 + ((luck() * 8) | 0), 0.044, false]] as const) {
    const s = Z.next('muzzle'), back = stands ? size * 0.16 : 0; s.x = P.x - D.x * back; s.y = P.y - D.y * back; s.z = P.z - D.z * back; if (stands) { s.ax = D.x; s.ay = D.y; s.az = D.z }
    s.frame = frame; s.size = size; s.grow = 1.2; s.life = 0.04; s.heat = stands ? 0.85 : 0.7; s.alpha = stands ? 0.85 : 0.55; s.fadeIn = 0; s.fadeOut = 0.45; s.drag = 0; s.wind = 0; s.swirl = 0; s.spin = 0; s.soft = 0.03; Z.put()
  }
  f.flash(L.copy(P).addScaledVector(D, 0.25), '#ffb26a', 7, 0.05)
  if (far > 90) return
  // A thin jet that begins at the steel: every part of it is as fast as it has far to go, so it never tears off the muzzle.
  // Within a third of a second it is slow and wide.
  for (let i = 0, n = Math.max(8, Math.round(26 * share)); i < n; i++) {
    const k = i / (n - 1), o = 0.006 + 0.1 * k, go = 0.34 * k ** 1.6 + 0.012, a = luck() * 6.28, out = 0.05 + 0.32 * k, s = Z.next(i % 3 ? 'wisp' : 'smoke')
    s.x = P.x + D.x * o; s.y = P.y + D.y * o; s.z = P.z + D.z * o; s.vx = D.x * go * 9 + Math.cos(a) * out; s.vy = D.y * go * 9 + Math.sin(a) * out * 0.6 + 0.04; s.vz = D.z * go * 9 + Math.sin(a) * out
    s.size = 0.024 + 0.026 * k; s.grow = 2.6 + 2.4 * luck(); s.rush = 3; s.life = 0.55 + luck() * 0.8; s.alpha = 0.14 - 0.075 * k; s.drag = 9; s.lift = 0.2; s.fadeIn = 0; s.fadeOut = 0.15; s.wind = 0.6; s.shade = sun * 0.7; s.soft = 0.06; s.color('#a9a6a0'); Z.put()
  }
}
/** What still comes out of the barrel after the shot, thread by thread, wherever the muzzle is by then. */
function breathe(ctx: Ctx, t: number) {
  const f = effects(ctx), Z = f.sprites; if (P.distanceTo(f.eye) > 40) return
  const s = Z.next('wisp'), k = 1 - t / 1.3; s.x = P.x + D.x * 0.006; s.y = P.y + D.y * 0.006 + 0.002; s.z = P.z + D.z * 0.006; s.vx = D.x * 0.5 * k * k + (luck() - 0.5) * 0.03; s.vy = D.y * 0.5 * k * k + 0.07; s.vz = D.z * 0.5 * k * k + (luck() - 0.5) * 0.03
  s.size = 0.018; s.grow = 4; s.rush = 1.2; s.life = 0.7 + luck() * 0.5; s.alpha = 0.17 * k; s.drag = 3; s.lift = 0.28; s.fadeIn = 0.02; s.fadeOut = 0.2; s.wind = 0.6; s.shade = f.sunAt(P.x, P.y, P.z) * 0.7; s.soft = 0.03; s.color('#b4b1aa'); Z.put()
}
/** Flash, smoke and the empty case of the hunter's rifle. Call fire() at the moment of the shot; the case follows with the bolt. */
export function hunterFire(ctx: Ctx, h: Hunter, m: Mover) {
  const line = () => D.set(0, 0, 1).applyQuaternion(h.gun.turn), at = (p: THREE.Vector3) => P.copy(p).applyQuaternion(h.gun.turn).add(h.gun.at)
  m.eject = () => casing(ctx, at(PORT), line(), { gun: 'marksman', ground: 'dirt' })
  return { /** The kick lifts the rifle at once, so the flash waits until it is in its place. */ fire() { m.fire(); let last = -1; h.placed = () => { line(); at(MUZZLE); if (last < 0) { burst(ctx); last = 0 } else if (m.shot > 1.3) h.placed = null; else if (m.shot - last > 0.028) { last = m.shot; breathe(ctx, m.shot) } } } }
}

type Wood = Pick<Stir, 'step' | 'legs' | 'breath'>
/** Plants give way to his legs and stay down where he stepped. Call the result once a frame, after the animals. */
export function hunterTracks(stir: Wood, h: Hunter, m: Mover) {
  m.onStep = (x, z, speed) => stir.step(x + Math.sin(m.face) * 0.05, z + Math.cos(m.face) * 0.05, m.face, speed)
  return () => { const [l, r] = h.body.legs, p = h.pose.hips.at, low = clamp(1 - (p.y - m.root.y - 0.45) / 0.4); stir.legs([[l.W.x, l.W.z], [r.W.x, r.W.z], [l.E.x, l.E.z], [r.E.x, r.E.z], [p.x, p.z]], p.x, p.z, low > 0.6 ? 0.3 : 0) }
}
