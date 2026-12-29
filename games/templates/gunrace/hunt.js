import { clamp, Rng } from '@ploot/engine'
import { FILL, createGuns } from './cargun.js'

// Who hits whom, and what happens then: armour, cars that are out for a moment and come back, rivals that shoot back, and what a beaten rival is worth.
// No picture and no sound in here. Whoever shows something listens with on(). The same drive and the same shots always give the same points.

export const HUNT = {
  /** What a car stands: about twenty-six rounds from near. */ armour: 880,
  /** Seconds a car is out, and how hard it is thrown round (radians a second). */ out: 2.5, spin: 2.6,
  /** Seconds without a hit after which armour mends itself, and the share of it a second. */ calm: 5, mend: 0.12,
  /** Seconds after green in which nobody shoots, so that the grid gets away. */ free: 8,
}
/** What a beaten rival is worth. more: for each one in a row, up to most of them. row: seconds to the next one. again: seconds until the same car pays again. lap: how many pay in each lap that was begun. */
export const PAY = { beat: 120, more: 0.25, most: 5, row: 15, again: 8, lap: 12, /** On easy. */ soft: 0.6 }
/** How rivals shoot back: share of the damage, share of the rounds that hit, seconds of a burst, seconds between two, metres and width of what they see as a share of yours, and how many fire at the same time. */
const BACK = [null, { power: 0.36, sure: 0.55, burst: [0.5, 1], pause: [3, 6], reach: 0.6, wide: 0.7, most: 1 }, { power: 0.5, sure: 0.65, burst: [0.7, 1.4], pause: [1.8, 4], reach: 0.75, wide: 0.85, most: 2 }]

/** power, rounds: see createGuns(). back: 0 rivals never shoot, 1 softly, 2 harder. level: how good they drive. Make it in startRun after the race, and call update() right after race.step(). */
export function createHunt(ctx, race, { power = 1, rounds = 110, back = 1, level = 1 } = {}) {
  // Chance of its own, so that the race draws what it always drew.
  const guns = createGuns(ctx, race, { power, rounds }), luck = new Rng(77), ears = {}, set = BACK[clamp(Math.round(back), 0, 2)], own = race.own, others = race.cars.filter((e) => e !== own), mine = own ? [own] : []
  const tell = (name, ...a) => { for (const f of ears[name] ?? []) f(...a) }, body = new Map(race.cars.map((e) => [e, { armour: HUNT.armour, out: 0, way: 1, calm: 0, paid: -99, pause: 1 + luck.next() * 4, burst: 0, beaten: 0 }]))
  let row = 0, last = -99, paid = 0, total = 0, beaten = 0

  const hunt = {
    guns, on(name, fn) { (ears[name] ??= []).push(fn); return hunt },
    /** Armour of a car, 0 to 1. */ armour: (e) => body.get(e).armour / HUNT.armour,
    /** Seconds it is still out, or 0. */ out: (e) => body.get(e).out,
    /** Whom the player has in front of the guns. */ get mark() { return own ? guns.of(own).mark : null },
    get left() { return own ? guns.of(own).left : 0 }, get free() { return race.t >= HUNT.free }, get beaten() { return beaten }, get total() { return total },
    /** After race.step(dt). trigger: the player holds it. */
    update(dt, trigger) {
      const on = race.state === 'race' && race.t >= HUNT.free
      for (const e of race.cars) mend(e, dt)
      if (own) {
        const able = on && fit(own); if (able) guns.aim(own, others.filter(fit)); else guns.of(own).mark = null
        if (able && trigger) { if (guns.fire(own, dt)) shoot(own, guns.of(own).mark, 1) } else guns.rest(own, dt)
      }
      if (set && on && own && fit(own)) { let busy = 0; for (const e of others) if (body.get(e).burst > 0) busy++; for (const e of others) busy = answer(e, dt, busy) } else for (const e of others) body.get(e).burst = 0
      for (const e of race.cars) hold(e, dt)
    },
  }
  /** It drives and can be hit. Whoever was just put back is left alone. */
  const fit = (e) => !e.time && body.get(e).out <= 0 && e.craft.enabled && !(e.craft.ghost > 0)

  function shoot(e, to, share, sure = 1) {
    const hits = !!to && (sure >= 1 || luck.next() < sure); tell('shot', e, to, hits); if (hits) hurt(to, e, guns.damage(guns.of(e).far) * share)
  }
  function hurt(e, by, n) {
    const b = body.get(e); b.armour = Math.max(0, b.armour - n); b.calm = 0; e.craft.body = b.armour / HUNT.armour; tell('hit', e, by, b.armour / HUNT.armour); if (b.armour > 0) return
    // Out: thrown round the way it already turns, and nobody holds the wheel for a moment.
    b.out = HUNT.out; b.burst = 0; b.way = e.craft.w.y > 0.02 ? 1 : e.craft.w.y < -0.02 ? -1 : e.craft.spot.side > 0 ? 1 : -1; e.craft.w.y += b.way * HUNT.spin; tell('out', e, by)
    if (e === own) row = 0; else if (by === own) beat(e, b)
  }
  function beat(e, b) {
    const now = ctx.time.now; row = now - last < PAY.row ? row + 1 : 1; last = now; beaten++; b.beaten++
    let got = 0; if (now - b.paid >= PAY.again && paid < PAY.lap * (own.craft.lap + 1)) { b.paid = now; paid++; got = ctx.run.add(Math.round(PAY.beat * (1 + PAY.more * (Math.min(row, PAY.most) - 1)) * (level < 1 ? PAY.soft : 1))); total += got }
    tell('beaten', e, row, got)
  }
  function mend(e, dt) {
    const b = body.get(e); if (b.out > 0 || b.armour >= HUNT.armour) return
    if ((b.calm += dt) > HUNT.calm) { b.armour = Math.min(HUNT.armour, b.armour + HUNT.mend * HUNT.armour * dt); e.craft.body = b.armour / HUNT.armour }
  }
  /** Whoever is out brakes with the wheel round, whatever its driver wants. Then it comes back like everybody who has left the road. */
  function hold(e, dt) {
    const b = body.get(e); if (b.out <= 0) return; if (e.time || race.over) { whole(e, b); return }
    e.craft.command(0, 1, -b.way, 1); const was = b.out; b.out = Math.max(1e-6, b.out - dt); if (was > 0.01 && b.out <= 0.01) { b.out = 1e-6; if (e === own) e.craft.leave(); else e.craft.back() }
  }
  function whole(e, b) { b.out = 0; b.armour = HUNT.armour; b.calm = 0; e.craft.body = 1; tell('in', e) }

  /** A rival with the player in front of it fires a short burst, then lets some time go by. */
  function answer(e, dt, busy) {
    const b = body.get(e); if (!fit(e)) { b.burst = 0; return busy }
    if (b.burst <= 0) {
      if ((b.pause -= dt) > 0 || busy >= set.most) return busy
      if (!guns.aim(e, mine, set.reach, set.wide)) { b.pause = 0.25; return busy } b.burst = luck.range(set.burst[0], set.burst[1]); busy++
    }
    if ((b.burst -= dt) <= 0 || !guns.aim(e, mine, set.reach, set.wide * 1.3)) { b.burst = 0; b.pause = luck.range(set.pause[0], set.pause[1]); return busy }
    if (guns.fire(e, dt, true)) shoot(e, own, set.power * (level < 1 ? 0.7 : 1), set.sure); return busy
  }

  race.on('back', (e) => { const b = body.get(e); if (b.out > 0) whole(e, b) })
    .on('gate', (e, k) => { if (e === own && (k + 1) % FILL === 0 && guns.of(own).left < rounds) { guns.fill(own); tell('full') } })
  return hunt
}
