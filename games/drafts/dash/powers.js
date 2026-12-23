import { clamp } from '@coinop/engine'
import { POWERS } from './gear.js'

// Picks things up and runs the four power-ups. Fresh batteries (the damage key
// of the shop) make all of them last longer and pull from further away.

export function createPowers(ctx, course, runner, on) {
  const n = ctx.num, stronger = ctx.coin.effect('damage'), left = { magnet: 0, double: 0 }, full = { magnet: 1, double: 1, jet: 1, shield: 1 }
  let spin = 0
  const seconds = (kind) => n(`${kind}Seconds`) * stronger

  function take(kind) {
    full[kind] = seconds(kind)
    if (kind === 'jet') { runner.fly(full.jet); trail(full.jet) } else if (kind === 'shield') runner.shieldT = full.shield
    else left[kind] = full[kind]
    on.power(kind)
  }
  /** Fuses in the sky for a flight, weaving from lane to lane. */
  function trail(time) {
    const from = runner.position.z + runner.speed * 0.9, to = runner.position.z + runner.speed * (time - 0.2), y = n('jetHeight') + 1
    let lane = runner.lane, z = from
    while (z < to) { const long = runner.speed * ctx.rng.range(0.6, 1); for (let q = z; q < Math.min(to, z + long); q += 3) course.fuse(lane, q, y, { cell: ctx.rng.chance(0.12) }); z += long + 3; lane = lane === 0 ? ctx.rng.sign() : 0 }
  }

  return {
    left, take,
    get double() { return left.double > 0 },
    update(dt) {
      const p = runner.position, chest = p.y + (runner.sliding ? 0.45 : 0.95), reach = n('fuseReach'), pull = left.magnet > 0 ? n('magnetReach') * Math.sqrt(stronger) : 0, stepZ = runner.speed * dt
      spin += dt * 3.4
      for (const k of ['magnet', 'double']) if (left[k] > 0) { left[k] = Math.max(0, left[k] - dt); if (!left[k]) on.done(k) }
      for (let i = course.fuses.length - 1; i >= 0; i--) {
        const f = course.fuses[i], dz = f.z - p.z
        if (dz > 60) continue
        const dx = f.x - p.x, dy = f.y - chest
        if (dz > -1.2 && Math.abs(dz) < 0.75 + stepZ && Math.abs(dx) < reach && Math.abs(dy) < 1.15) { course.fuses.splice(i, 1); on.fuse(f); course.drop(f); continue }
        // The magnet reaches ahead and to the sides, over walls too.
        if (pull && dz > -2 && Math.hypot(dx, dy, dz) < pull) f.pull = true
        if (f.pull) { f.rush = (f.rush ?? 6) + 60 * dt; const d = Math.hypot(dx, dy, dz) || 1, go = Math.min(1, (f.rush + runner.speed) * dt / d); f.x -= dx * go; f.y -= dy * go; f.z -= dz * go }
        if (f.copy) { f.copy.set(f.x, f.y, f.z, spin + f.z * 0.3); if (f.pull) f.halo.set(f.x, f.y, f.z) }
      }
      for (let i = course.powers.length - 1; i >= 0; i--) {
        const w = course.powers[i], dz = w.z - p.z
        if (Math.abs(dz) < 0.9 + stepZ && Math.abs(w.x - p.x) < 1.15 && Math.abs(w.y - chest) < 1.6) { course.powers.splice(i, 1); course.drop(w); take(w.kind); continue }
        if (w.copy && dz < 60) { const y = w.y + 0.1 + Math.sin(spin * 0.8) * 0.08; w.copy.set(w.x, y, w.z, Math.sin(spin * 0.35) * 0.7); w.halo.set(w.x, y, w.z) }
      }
    },
    /** Bars at the side of the screen while something works. */
    show(hud) {
      const bar = (k, v) => hud.meter(k, POWERS[k].label, v > 0 ? clamp(v / full[k]) : null, { icon: POWERS[k].icon, color: POWERS[k].color, low: 0 })
      bar('magnet', left.magnet); bar('double', left.double); bar('jet', runner.jetting ? Math.max(0.01, runner.jetT) : 0); bar('shield', runner.shieldT)
    },
  }
}
