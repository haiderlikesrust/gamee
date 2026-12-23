import type { Vec3 } from '../engine-next/math'
import type { Prop } from '../engine-next/world'
import type { Ctx } from '../engine-next/types'
import { burning } from './ambience'
import { car, type CarKind } from './cars'
import { decal } from './decal'
import { Mason, shadowMesh } from './rubble'

export interface WreckOptions { turn?: number; /** Same seed, same dents. */ seed?: number; /** Still on fire: 0.3 smoulders, 1 burns. */ fire?: number; /** false leaves the road clean. */ soot?: boolean }
/** A burnt-out car, solid, good to hide behind. In setup or during a run. */
export function wreck(ctx: Ctx, kind: CarKind = 'saloon', at: Vec3 = [0, 0, 0], o: WreckOptions = {}): Prop {
  const body = car(kind, { wreck: true, seed: o.seed ?? ctx.rng.int(1, 999) }), turn = o.turn ?? 0
  const p = ctx.world.piece('wreck', () => {}, [{ size: [body.width, body.height * 0.92, body.length * 0.94], tag: 'metal' }], { at, turn, dynamic: true })
  if (ctx.run.active) ctx.run.own({ dispose: () => { if (p.object.parent) p.remove() } })
  // Two boxes throw the shadow of the whole car, inside its skin so that they do not darken it.
  body.object.traverse((q) => { q.castShadow = false })
  const low = kind === 'van' || kind === 'bus' ? 0.9 : 0.52, hull = new Mason()
  hull.hull([body.width * 0.86, body.height * (low - 0.12), body.length * 0.9], [0, body.height * 0.12, 0])
  if (low < 0.9) hull.hull([body.width * 0.68, body.height * 0.42, body.length * 0.36], [0, body.height * 0.5, kind === 'pickup' ? body.length * 0.06 : -body.length * 0.06])
  p.object.add(shadowMesh(hull), body.object)
  if (o.soot !== false) decal(ctx, { kind: 'scorch', at, size: 5, alpha: 0.9, keep: !ctx.run.active })
  if (o.fire) burning(ctx, { at: [at[0], at[1] + body.height * 0.55, at[2]], size: 0.5 + o.fire * 0.7 })
  return p
}
