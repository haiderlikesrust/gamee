import { defineGame, fbm, vehicle } from '@coinop/engine'
import manifest from './manifest.json'

const SIZE = 74
const RIVALS = [
  { name: 'Copperhead', main: '#b8463c', kind: 'tank' },
  { name: 'Blue Anvil', main: '#3b6fb5', kind: 'tank' },
  { name: 'Night Glider', main: '#5a4a8a', kind: 'hovertank' },
  { name: 'Iron Sunday', main: '#33363d', kind: 'tank' },
]
const SKINS = [{}, { main: '#c9a23a' }, { main: '#3a6f78', trim: '#f1dcc0' }, { main: '#8a3f5e' }]
let p, foe, round, rest

export default defineGame({
  manifest,
  view: { from: [-24, 13, -30], look: [6, 1, 6] },
  setup(ctx) {
    const { world } = ctx, rng = { x: 11 }
    world.terrain({ size: 260, height: (x, z) => Math.max(0, Math.max(Math.abs(x), Math.abs(z)) - SIZE - 4) * 0.55 * (0.7 + fbm(x * 0.05, z * 0.05, 3, 2)), surface: 'sand' })
    const next = () => (rng.x = (rng.x * 48271) % 2147483647) / 2147483647
    // The same cover on both halves, so nobody starts with an advantage.
    for (let i = 0; i < 13; i++) {
      const x = (next() * 2 - 1) * (SIZE - 14), z = 9 + next() * (SIZE - 28), turn = next() * 3, kind = i % 4
      for (const s of [1, -1]) {
        if (kind === 0) world.rock({ at: [x * s, 0, z * s], size: [7 + next() * 5, 5, 6], turn, seed: i + 1 })
        else if (kind === 1) world.wall({ from: [x * s - 5, z * s], to: [x * s + 5, z * s], height: 2.6, thick: 1.4 })
        else if (kind === 2) world.ruin({ at: [x * s, 0, z * s], kind: 'corner', size: 8, turn: turn + (s < 0 ? Math.PI : 0) })
        else for (const k of [-1, 1]) world.crate({ at: [x * s + k * 1.8, 0, z * s], size: 3, turn: k * 0.2 })
      }
    }
    world.building({ at: [0, 0, 0], size: [9, 7, 9], roof: 'flat' })
    for (const [x, z] of [[-SIZE, -SIZE], [SIZE, -SIZE], [SIZE, SIZE], [-SIZE, SIZE]]) world.tower({ at: [x, 0, z], height: 12, radius: 3 })
    world.scatter('pebbles', { count: 120, area: [-SIZE, -SIZE, SIZE, SIZE] })
    world.scatter('bush', { count: 60, area: [-SIZE, -SIZE, SIZE, SIZE], gap: 5 })
    world.horizon({ kind: 'mesas' })
    ctx.nav({ area: SIZE, cell: 1.6, radius: 1.7 })
    ctx.audio.music('tense', 0.4)
  },
  startRun(ctx) {
    const { coin } = ctx
    p = ctx.armor({ model: vehicle('tank', SKINS[coin.bonus('skin') % SKINS.length]), at: [0, 0, -SIZE + 12], health: ctx.num('playerHealth') + coin.bonus('health') })
    p.speedScale = coin.effect('speed')
    foe = null; round = 0; rest = 1
    ctx.input.bind('fire', { touch: 'Fire', big: true }).bind('ability', { touch: 'Gun' })
    for (const [x, z] of [[-40, 0], [40, 0], [0, -34], [0, 34]]) ctx.pickups.add({ kind: 'health', at: [x, 0.4, z], scale: 2.2, respawn: 25, onTake: () => (p.health >= p.maxHealth ? false : p.heal(45)) })
  },
  update(dt, ctx) {
    const { input, hud } = ctx, power = ctx.coin.effect('damage')
    if (input.down('fire')) p.fire({ damage: ctx.num('shellDamage') * power, blast: 5, every: ctx.num('shellEvery'), gravity: 9 })
    if (input.down('ability')) p.fire({ name: 'gun', damage: ctx.num('gunDamage') * power, every: 0.1 })
    if (foe && !foe.dead) {
      if (foe.hunt(p, { skill: foe.skill })) foe.fire({ damage: ctx.num('foeDamage'), blast: 4, every: Math.max(1.4, 2.8 - round * 0.15), gravity: 9 })
      hud.boss(foe.name, foe.health / foe.maxHealth)
      hud.marker('foe', foe.position.clone().setY(foe.position.y + 4), { icon: 'tank', color: '#e8554a' })
    } else if ((rest -= dt) <= 0) nextRival(ctx)

    hud.wave(`Rival ${Math.max(1, round)}`, foe ? 1 - foe.health / foe.maxHealth : 0)
  },
  endRun: () => ({ Beaten: Math.max(0, round - 1) }),
  bot(ctx) { if (foe && !foe.dead) { ctx.bot.hold('fire', p.hunt(foe, { skill: 0.8 })); ctx.bot.hold('ability', p.nearestFoe()?.position.distanceTo(p.position) < 45) } },
})

function nextRival(ctx) {
  const r = RIVALS[round % RIVALS.length], far = p.position.z > 0 ? -1 : 1
  round++; rest = 3
  foe = ctx.armor({ model: vehicle(r.kind, { main: r.main }), at: [0, 0.2, far * (SIZE - 12)], yaw: far > 0 ? Math.PI : 0, player: false, health: ctx.num('foeHealth') + ctx.num('foeGrowth') * round })
  foe.name = r.name; foe.skill = Math.min(1, ctx.num('foeSkill') + round * 0.08)
  foe.onDeath = () => {
    ctx.run.add(500 * round); ctx.time.slow(0.3, 0.8); ctx.hud.boss(null); p.heal(40)
    ctx.hud.banner(`${r.name} is scrap`, 'Repaired. Get ready', 2)
  }
  ctx.hud.banner(r.name, `Rival ${round}`, 2); ctx.audio.play('alarm')
}
