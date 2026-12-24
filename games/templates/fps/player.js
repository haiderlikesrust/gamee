import { watched, way } from '@ploot/engine'

// The player: health that comes back where nobody sees him, spare lives, movement.

/** within() may name the zone [x0, z0, x1, z1] he has to stay in. */
export function createPlayer(ctx, place, start, within) {
  const { num, coin, hud, fx } = ctx
  const p = ctx.firstPerson({ at: [start.at[0], 0.1, start.at[1]], yaw: start.turn, slide: true, grace: 0.06, health: num('playerHealth') + coin.bonus('health') })
  const spare = (n) => { ctx.run.lives += n; hud.lives(ctx.run.lives) }
  // Friends help each other up, so nobody has lives to spare.
  if (!ctx.room.together) spare(num('spareLives'))
  let look = 0, hidden = 0, heart = 0
  const equip = () => { const most = num('playerHealth') + coin.bonus('health'); p.speedScale = num('playerSpeed') * coin.effect('speed'); if (most !== p.maxHealth) { p.health = Math.max(1, p.health + most - p.maxHealth); p.maxHealth = most } }
  equip(); ctx.run.own({ dispose: coin.on('change', equip) })
  // Dragged behind cover: the closest place that none of them looks at.
  const paths = way(ctx), V = p.position.clone()
  const shelter = () => {
    const men = ctx.mobs.list.filter((m) => !m.dead), far = (q) => Math.hypot(q.at[0] - p.position.x, q.at[2] - p.position.z)
    paths.aim(p.position, 1)
    const z = within(), inside = (q) => !z || (q.at[0] > z[0] && q.at[0] < z[2] && q.at[2] > z[1] && q.at[2] < z[3])
    return place.cover.filter((q) => far(q) < 32 && inside(q)).sort((a, b) => far(a) - far(b)).find((q) => { V.set(q.at[0], q.at[1], q.at[2]); if (men.some((m) => m.distance(V) < 11) || !paths.reaches(V)) return false; V.y += 1; return !men.some((m) => ctx.physics.sees(m.eye(), V)) })
  }
  p.onRevive = () => {
    if (ctx.room.together) { hidden = 9; for (const m of ctx.mobs.list) if (!m.dead && m.distance(p.position) < 10) m.stun(1.2); hud.banner('You are up again', '', 1.6); return }
    ctx.moment('life-lost')
    const q = shelter()
    if (q) { const m = ctx.mobs.nearest(p.position, 60), yaw = m ? Math.atan2(m.position.x - q.at[0], m.position.z - q.at[2]) : p.yaw; p.teleport([q.at[0], q.at[1] + 0.05, q.at[2]], yaw) }
    hidden = 9; fx.tint('#000000', 1, 1.7)
    for (const m of ctx.mobs.list) if (!m.dead && m.distance(p.position) < 14) m.stun(1.6)
    const n = ctx.run.lives; hud.banner('You were hit', n ? `Pulled into cover, ${n} more ${n > 1 ? 'lives' : 'life'} to spare` : 'Pulled into cover. This is your last life', 2.6)
  }
  return {
    body: p, spare,
    /** Seconds since one of them last looked at him. */
    get quiet() { return hidden },
    update(dt) {
      if (p.dead) return
      if ((look -= dt) <= 0) { look = 0.2; if (watched(ctx) > 0) hidden = 0 }
      hidden += dt
      const low = p.health < p.maxHealth * 0.3
      if (hidden > num('healDelay') && p.health < p.maxHealth) p.health = Math.min(p.maxHealth, p.health + num('healRate') * (p.crouching ? 1.35 : 1) * dt)
      if (low && !heart) { heart = 1; ctx.moment('nearly-down'); if (hidden < 1) hud.toast('Take cover', { tone: 'bad', seconds: 1.6 }) }
      if (p.health > p.maxHealth * 0.6) heart = 0
    },
    /** Pain from the side it came from. */
    shake(k) { fx.shake(k) },
  }
}
