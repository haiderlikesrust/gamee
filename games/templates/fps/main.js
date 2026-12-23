import { clamp, defineGame } from '@coinop/engine'
import { createEnemies, planWave } from './enemies.js'
import { buildLevel, fuelBarrels, SPOTS, titleCast } from './level.js'
import manifest from './manifest.json'
import { createPlayer } from './player.js'
import { createWeapons } from './weapons.js'

// Arena shooter. Survive waves, chain kills for a higher multiplier, beat the
// boss every few waves. This file only connects the parts and keeps the score.

const POINTS = { drone: 100, trooper: 150, crawler: 80, boss: 2500 }
let fuel, cast, player, guns, enemies, waves, combo

export default defineGame({
  manifest,
  view: { from: [-1.6, 1.75, -20.6], look: [1.2, 2.35, -8], drift: 0.1, fov: 56, phone: { from: [-0.3, 1.6, -20.6], look: [1.15, 1.3, -14], drift: 0.08, fov: 58 } },

  setup(ctx) {
    buildLevel(ctx)
    fuel = fuelBarrels(ctx); fuel.reset()
    cast = titleCast(ctx)
    // Cells of a metre around the arena, gates included.
    ctx.nav({ area: [-28, -22, 28, 23], cell: 1, radius: 0.42 })
    ctx.audio.music('tense', 0.2)
  },

  startRun(ctx) {
    cast.show(false); fuel.reset()
    player = createPlayer(ctx)
    guns = createWeapons(ctx, player, fuel)
    combo = { kills: 0, left: 0, best: 1, total: 0, heads: 0 }
    enemies = createEnemies(ctx, (mob, crit) => onKill(ctx, mob, crit))
    waves = ctx.waves({
      plan: (n) => planWave(ctx, n), spawn: (kind, n) => enemies.spawn(kind, n), atOnce: (n) => Math.min(16, ctx.num('enemiesAtOnce') + Math.floor(n / 3)), gap: ctx.num('spawnGap'), rest: ctx.num('waveRest'),
      onStart: (n) => { fuel.reset(); player.untouched = true; ctx.audio.intensity(0.55 + Math.min(0.4, n * 0.05)) },
      onClear(n) { const bonus = ctx.run.add(250 * n); ctx.hud.toast(`Wave ${n} cleared, ${bonus} points`, { tone: 'good' }); ctx.audio.play('win', { volume: 0.7 }); ctx.audio.intensity(0.25); if (player.untouched) ctx.moment('clean-wave', n); player.heal(player.maxHealth * 0.25); ctx.moment('wave-cleared', n) },
    })
    placePickups(ctx)
  },

  update(dt, ctx) {
    waves.update(dt)
    guns.update(dt)
    combo.left = Math.max(0, combo.left - dt)
    if (combo.left <= 0 && combo.kills > 0) combo.kills = 0
    ctx.hud.combo(multiplier(ctx), combo.left / ctx.num('comboSeconds'))
    // Point at the last ones, so nobody has to search for them.
    if (waves.left > 0 && waves.left <= 2) for (const m of ctx.mobs.list) if (!m.dead) ctx.hud.marker(`m${m.id}`, m.center(), { color: '#ec5b52' })
  },

  endRun() {
    // Shown on the last screen.
    return { Wave: waves.n, Kills: combo.total, Headshots: combo.heads }
  },

  idle(dt) { cast.update(dt) },

  bot,
})

const multiplier = (ctx) => Math.min(ctx.num('comboMax'), 1 + Math.floor(combo.kills / 3) * 0.5)

function onKill(ctx, mob, crit) {
  combo.kills++; combo.total++; combo.left = ctx.num('comboSeconds'); if (crit) combo.heads++
  const k = multiplier(ctx); combo.best = Math.max(combo.best, k)
  const got = ctx.run.add((POINTS[mob.kind] ?? 100) * k * (crit ? 1.5 : 1))
  ctx.fx.number(mob.center().setY(mob.position.y + mob.height + 0.4), `+${got}`, { color: '#ffffff', big: k >= 3 })
  ctx.audio.tone({ note: 67 + Math.min(12, combo.kills), seconds: 0.16, volume: 0.5 })
  ctx.moment('enemy-beaten', mob.kind)
  if (crit) ctx.moment('headshot', mob.kind)
  if (mob.kind === 'drone') ctx.moment('drone-down')
  if (mob.kind === 'boss') ctx.moment('boss-beaten', waves.n)
  if (combo.kills % 10 === 0) ctx.moment('chain-ten', combo.kills)
  if (ctx.rng.chance(ctx.num('dropChance')) && mob.kind !== 'boss') drop(ctx, mob.position, ctx.rng.chance(0.5) ? 'health' : 'ammo')
}

// ---- Pickups ----------------------------------------------------------------

const take = {
  health: (ctx) => { if (player.health >= player.maxHealth) return false; player.heal(35); ctx.moment('health-taken') },
  ammo: () => guns.addAmmo(),
  shield: () => { if (player.shield >= player.maxShield) return false; player.shield = Math.min(player.maxShield, player.shield + 50) },
}
function drop(ctx, at, kind) { ctx.pickups.add({ kind, at: [at.x, Math.max(0, ctx.physics.groundAt(at.x, at.z, at.y + 0.5)), at.z], life: 14, magnet: 2.5, onTake: () => take[kind](ctx), color: ctx.theme.accent, scale: 0.8 }) }
function placePickups(ctx) {
  const colors = { health: '#ff6a5c', ammo: ctx.theme.accent, shield: '#6fc3ff' }
  for (const kind of ['health', 'ammo', 'shield']) for (const at of SPOTS[kind]) ctx.pickups.add({ kind, at, respawn: kind === 'shield' ? 40 : 22, onTake: () => take[kind](ctx), color: colors[kind] })
  for (const at of SPOTS.shotgun) ctx.pickups.add({ kind: 'power', at, respawn: 45, color: ctx.theme.accent, sound: 'powerup', onTake: () => { const ok = guns.addShotgun(); if (ok) { ctx.hud.toast(ctx.input.touch ? 'Shotgun. Tap Swap to change' : 'Shotgun, 3 to use it'); ctx.moment('shotgun-found') } return ok } })
}

// ---- Test player ------------------------------------------------------------

const ROUTE = [[-9, -14], [-20, -10], [-12, 3], [-4, 3], [4, 3], [12, 3], [20, 9], [6, 15], [-9, 16], [-22, 4], [-12, -12], [10, -14], [22, -2]]
let stop = 0
function bot(ctx) {
  const b = ctx.bot, p = ctx.player, t = ctx.time.now
  if (!p) return
  const [x, z] = ROUTE[stop % ROUTE.length]
  const foe = ctx.mobs.nearest(p.position, 34, (m) => m.age > 0.3 && m.sees())
  if (Math.hypot(x - p.position.x, z - p.position.z) < 2.5 || t % 7 < 1 / 60) stop++
  b.goTo({ x, z })
  if (foe) { const off = b.aimAt(foe.center(), 0.4); b.hold('fire', off < 0.07 && t % 1.4 < 1.1); b.hold('aim', foe.distance(p.position) > 14); b.hold('sprint', false) } else { b.hold('fire', false); b.hold('aim', false); b.hold('sprint', true); b.look(clamp(Math.sin(t) * 0.02), -p.pitch * 0.1); const a = Math.atan2(x - p.position.x, z - p.position.z); b.aimAt({ x: p.eye.x + Math.sin(a) * 9, y: p.eye.y, z: p.eye.z + Math.cos(a) * 9 }, 0.08) }
  if (Math.round(t * 60) % 170 === 0) b.press('jump')
  if (Math.round(t * 60) % 260 === 0) b.press('crouch')
}
