import { creature, defineGame, humanoid, THREE, weapon } from '@coinop/engine'
import manifest from './manifest.json'

// Everything that comes out of the fields. from: second of the run in which it starts to appear.
const KINDS = {
  zombie: { max: 220, colors: { main: '#8f7fd6', trim: '#ffd27a' }, health: 2, speed: 2.3, damage: 7, points: 10, from: 0, share: 10 },
  hound: { max: 60, health: 2, speed: 5.4, damage: 6, points: 15, from: 25, share: 3 },
  bat: { max: 60, health: 1, speed: 4.2, damage: 5, points: 15, from: 50, share: 3 },
  mushroom: { max: 40, health: 12, speed: 1.7, damage: 18, points: 50, from: 80, share: 1 },
}
const CARDS = [
  { name: 'Heavy rounds', text: 'Shots hit 50% harder.', icon: 'ammo', take: (g) => (g.damage *= 1.5) },
  { name: 'Quick hands', text: 'Fire 30% faster.', icon: 'bolt', take: (g) => (g.rate *= 1.3) },
  { name: 'Wide barrel', text: 'One more bullet per shot.', icon: 'target', take: (g) => g.bullets++ },
  { name: 'Long nails', text: 'Bullets go through one more body.', icon: 'blade', take: (g) => g.pierce++ },
  { name: 'Good boots', text: 'Walk 12% faster.', icon: 'boot', take: (g, p) => (p.speedScale *= 1.12) },
  { name: 'Hot soup', text: 'Heal 50 and gain 20 health.', icon: 'food', take: (g, p) => { p.maxHealth += 20; p.heal(50) } },
]
const SKINS = [{}, { main: '#3f7de0' }, { main: '#2f2f3a', glow: '#ff5aa0' }, { main: '#f4ecdd', trim: '#d8432f' }]
const UP = new THREE.Vector3(0, 1, 0)
let p, gun, crowds, next, wave, level, kills, need, site, boss

export default defineGame({
  manifest,
  view: { from: [14, 9, 16], look: [0, 1, 0] },
  setup(ctx) {
    site = ctx.world.place('farm', { size: 80, seed: 3 })
    ctx.nav({ area: site.area, cell: 1 })
    crowds = Object.fromEntries(Object.entries(KINDS).map(([kind, k]) => [kind, ctx.crowd(kind, k.max, { enemy: true, colors: k.colors, onDeath: () => killed(ctx, k) })]))
    ctx.audio.music('spooky', 0.4)
  },
  startRun(ctx) {
    const { coin } = ctx
    const body = humanoid({ look: 'farmer', colors: SKINS[coin.bonus('skin') % SKINS.length] }).hold(weapon('rifle'))
    p = ctx.topDown({ body, at: site.spawn.at, health: ctx.num('playerHealth') + coin.bonus('health'), camera: { height: 15 }, autoRange: 15, grace: 0.4 })
    p.speedScale = coin.effect('speed')
    gun = { damage: ctx.num('damage') * coin.effect('damage'), rate: ctx.num('shotsPerSecond'), bullets: 1, pierce: 0 }
    next = wave = kills = 0; level = 1; need = ctx.num('firstLevel'); boss = null
    ctx.input.bind('fire', { touch: 'Fire', big: true }).bind('dodge', { touch: 'Dodge' })
    ctx.hud.banner('They come at dusk', 'Hold the farm', 2.5)
  },
  update(dt, ctx) {
    const { time, hud, rng } = ctx
    if (ctx.input.down('fire') && (next -= dt) <= 0) { next = 1 / gun.rate; shoot(ctx) } else next = Math.max(0, next - dt)

    wave += dt * ctx.num('spawnPerSecond') * (1 + time.now * ctx.num('spawnGrowth'))
    for (; wave >= 1; wave--) spawn(ctx, rng.weighted(Object.fromEntries(Object.entries(KINDS).filter(([, k]) => time.now >= k.from).map(([n, k]) => [n, k.share]))))
    for (const [kind, crowd] of Object.entries(crowds)) {
      const k = KINDS[kind]
      crowd.chase(dt, p.position, { speed: k.speed, onReach: (w) => { if (!w.attacking) w.attack(0.7, () => { if (w.distance(p.position) < 2.4) p.hurt(k.damage, { from: w }) }) } })
    }
    if (time.now > ctx.num('bossEvery') * (boss?.n ?? 0) + ctx.num('bossEvery')) sendBoss(ctx)
    if (boss && !boss.mob.dead) hud.boss('Old Mossback', boss.mob.health / boss.mob.maxHealth); else hud.boss(null)
    hud.wave(`Level ${level}`, kills / need)
    ctx.audio.intensity(Math.min(1, 0.25 + time.now / 160))
  },
  endRun: (ctx) => ({ Level: level, Survived: `${Math.floor(ctx.run.seconds / 60)}:${String(Math.floor(ctx.run.seconds % 60)).padStart(2, '0')}` }),
  bot(ctx) {
    const near = ctx.mobs.nearest(p.position), a = ctx.time.now * 0.35
    ctx.bot.goTo({ x: site.spawn.at[0] + Math.cos(a) * 11, z: site.spawn.at[2] + Math.sin(a) * 11 })
    if (near) ctx.bot.aimAt(near.center(), 0.5)
    ctx.bot.hold('fire', !!near && near.distance(p.position) < 18)
  },
})

function shoot(ctx) {
  const from = p.body.weapon.tip.getWorldPosition(p.eye.clone())
  ctx.fx.muzzle(from, p.forward, ctx.theme.accent); ctx.audio.play('rifle', { volume: 0.5 }); p.body.play('shoot')
  for (let i = 0; i < gun.bullets; i++) {
    const dir = p.forward.clone().applyAxisAngle(UP, (i - (gun.bullets - 1) / 2) * 0.12)
    let left = gun.pierce
    ctx.fx.shoot({ from, dir, speed: 42, radius: 0.14, life: 0.6, color: ctx.theme.accent, hits: 'enemy', owner: p, onHit: (h) => { h.owner?.hurt?.(gun.damage, { from: p.position, point: h.point, knock: 3 }); return !!h.owner && left-- > 0 } })
  }
}

function spawn(ctx, kind) {
  const { at } = ctx.rng.pick(site.spawns.filter((s) => { const d = Math.hypot(s.at[0] - p.position.x, s.at[2] - p.position.z); return d > 16 && d < 34 }))
  crowds[kind].add({ at: [at[0] + ctx.rng.range(-2, 2), at[1], at[2] + ctx.rng.range(-2, 2)], health: KINDS[kind].health * (1 + ctx.time.now / 150), scale: ctx.rng.range(0.9, 1.15) })
}

function killed(ctx, k) {
  ctx.run.add(k.points)
  if (++kills < need) return
  kills = 0; need = Math.round(need * 1.35 + 4); level++
  ctx.audio.play('levelup')
  ctx.hud.choose({ title: `Level ${level}`, sub: 'Pick one', cards: ctx.rng.shuffle([...CARDS]).slice(0, 3), onPick: (card) => card.take(gun, p) })
}

function sendBoss(ctx) {
  const n = (boss?.n ?? 0) + 1, at = site.spawns.map((s) => s.at).sort((a, b) => Math.hypot(b[0] - p.position.x, b[2] - p.position.z) - Math.hypot(a[0] - p.position.x, a[2] - p.position.z))[4]
  boss = { n, mob: ctx.mobs.add({
    kind: 'boss', body: creature({ kind: 'mushroom', boss: true }), at, health: 45 * n, speed: 3, weight: 1,
    think(m) { if (m.seek(null, { stop: 3 }) < 4.5 && m.every('slam', 2.4)) { ctx.fx.warn(m.position, 5, 0.8); m.body.attack(0.8, () => { ctx.fx.shake(0.4); if (m.distance() < 5) m.target?.hurt(25, { from: m.position, knock: 9 }) }) } },
    onDeath: (m) => { ctx.run.add(1500); ctx.fx.explosion(m.position, { size: 2 }); ctx.pickups.add({ kind: 'health', at: m.position, onTake: () => p.heal(60) }) },
  }) }
  ctx.hud.banner('Old Mossback', 'It has smelled you', 2)
}
