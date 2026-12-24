import { Armor, type ArmorOptions } from './armor'
import { Drive } from './drive'
import { Duel, type DuelOptions } from './duel'
import { Flyer, type FlyerOptions } from './flyer'
import { takeControl } from './machine'
import { TopDown, type TopDownOptions } from './topdown'
import type { Ctx } from './types'


/** Controllers for more kinds of games. Part of every Ctx. */
export interface Movers {
  /** Hero under a high camera: survival, dungeons, farms, shops. */
  topDown(o: TopDownOptions): TopDown
  /** Plane, spaceship or hovering craft. player: false makes one for a computer pilot. */
  flyer(o: FlyerOptions): Flyer
  /** Tank, armoured car or boat with a turret. player: false makes one for a computer driver. */
  armor(o: ArmorOptions): Armor
  /** One-on-one side view fight. The player is on the left. */
  duel(o: DuelOptions): Duel
  /** Getting in and out of vehicles, flyers and armor. */
  drive: Drive
}

/** Plays the current player when a game has no bot of its own. Returns false when it does not know how. */
export function autopilot(ctx: Ctx): boolean {
  const p = ctx.player, t = ctx.time.now
  if (p instanceof Duel) { p.play(0.6); return true }
  if (p instanceof Flyer || p instanceof Armor) {
    const foe = p.nearestFoe()
    ctx.bot.hold('fire', foe !== null && p.hunt(foe, { skill: 0.85 }))
    if (!foe && p instanceof Flyer) { p.yaw += 0.006; p.pitch = Math.sin(t * 0.4) * 0.15 } else if (!foe) ctx.bot.move(Math.sin(t * 0.5) * 0.7, 1)
    return true
  }
  return false
}

/** Says what is missing in words, because the mistake is otherwise reported from deep inside. */
const need = (thing: unknown, message: string) => { if (!thing) throw new Error(message) }

export function movers(ctx: Ctx): Movers {
  // The aim of a top-down hero is not the camera's yaw, so the bot asks the hero.
  const aimAt = ctx.bot.aimAt
  if (TESTER) ctx.bot.aimAt = (p, speed) => (ctx.player instanceof TopDown ? ctx.player.botAim(p, speed ?? 0.22) : aimAt(p, speed))
  return {
    topDown: (o) => (need(o?.body, "ctx.topDown needs a body: ctx.topDown({ body: humanoid({ look: 'adventurer' }) })"), takeControl(ctx, () => new TopDown(ctx, o))),
    flyer: (o) => (need(o?.model, "ctx.flyer needs a model: ctx.flyer({ model: vehicle('plane') })"), o.player === false ? new Flyer(ctx, o) : takeControl(ctx, () => new Flyer(ctx, o))),
    armor: (o) => (need(o?.model, "ctx.armor needs a model: ctx.armor({ model: vehicle('tank') })"), o.player === false ? new Armor(ctx, o) : takeControl(ctx, () => new Armor(ctx, o))),
    duel: (o) => (need(o?.left?.body && o.right?.body, 'ctx.duel needs two fighters: ctx.duel({ left: { body }, right: { body } })'), takeControl(ctx, () => new Duel(ctx, o))),
    drive: new Drive(ctx),
  }
}
