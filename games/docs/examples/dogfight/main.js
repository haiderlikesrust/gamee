import { defineGame, THREE, vehicle } from '@coinop/engine'
import manifest from './manifest.json'

const SKINS = [{}, { main: '#d8432f' }, { main: '#2f2f3a', trim: '#ffb238' }, { main: '#f4f0e6', trim: '#3f7de0' }]
let p, foes, wave, rest, rockets, rings, chain, chainLeft

export default defineGame({
  manifest,
  view: { from: [58, 30, -92], look: [0, 14, 0] },
  setup(ctx) {
    ctx.world.place('island', { size: 150, seed: 4, volcano: true })
    for (const [x, y, z, r] of [[110, 48, 60, 13], [-120, 62, 30, 16], [70, 72, -130, 11], [-70, 40, 140, 12]]) ctx.world.island({ at: [x, y, z], radius: r, plants: 5, seed: x })
    ctx.sky.set({ fog: 0.0028 })
    ctx.audio.music('epic', 0.5)
  },
  startRun(ctx) {
    const { coin } = ctx
    p = ctx.flyer({ model: vehicle('plane', SKINS[coin.bonus('skin') % SKINS.length]), at: [0, 60, -130], area: 260, ceiling: 170, health: ctx.num('playerHealth') + coin.bonus('health') })
    p.speedScale = coin.effect('speed')
    foes = []; wave = 0; rest = 1.5; rockets = ctx.num('rockets'); chain = 1; chainLeft = 0
    rings = [[0, 62, -40], [90, 60, 40], [20, 74, 130], [-95, 70, 30]].map((at, i) => ring(ctx, at, i))
    ctx.input.bind('fire', { touch: 'Guns', big: true }).bind('aim', { touch: 'Rocket' }).bind('boost', { touch: 'Boost' }).bind('dodge', { touch: 'Roll' })
    ctx.hud.banner('Take off', 'Fly through rings for repairs and rockets', 3)
  },
  update(dt, ctx) {
    const { input, hud } = ctx, power = ctx.coin.effect('damage')
    if (input.down('fire')) p.fire({ damage: ctx.num('gunDamage') * power, every: 0.09, color: ctx.theme.accent })
    if (input.down('aim') && rockets > 0 && p.fire({ name: 'rocket', damage: ctx.num('rocketDamage') * power, every: 0.8, speed: 110, blast: 9, sound: 'missile' })) rockets--

    foes = foes.filter((f) => !f.dead)
    for (const f of foes) if (f.hunt(p, { skill: Math.min(0.85, 0.25 + wave * 0.06) })) f.fire({ damage: ctx.num('foeDamage'), every: f.boss ? 0.12 : 0.2, color: '#ff5a3c' })
    if (!foes.length && (rest -= dt) <= 0) sendWave(ctx)

    if ((chainLeft -= dt) <= 0) chain = 1
    hud.combo(chain, chainLeft / 8)
    hud.wave(`Squadron ${Math.max(1, wave)}`, foes.length ? 1 - foes.length / foes.sent : 1)
    hud.stat('rockets', 'Rockets', rockets)
    const boss = foes.find((f) => f.boss)
    hud.boss(boss ? 'The Red Heron' : null, boss ? boss.health / boss.maxHealth : 0)
    ctx.audio.intensity(0.35 + Math.min(0.6, foes.length * 0.12))
  },
  endRun: () => ({ Squadrons: Math.max(0, wave - 1) }),
  bot(ctx) {
    const on = foes.length ? p.hunt(foes[0]) : p.flyTo(rings[0].at)
    ctx.bot.hold('fire', on === true)
    if (on === true && ctx.time.now % 4 < 0.02) ctx.bot.press('aim')
  },
})

function sendWave(ctx) {
  wave++; rest = 3
  const boss = wave % ctx.num('bossEvery') === 0, n = Math.min(7, ctx.num('firstWave') + wave - 1), a = ctx.rng.range(0, 6.28)
  for (let i = 0; i < n; i++) {
    const big = boss && i === 0, side = (i - (n - 1) / 2) * 22, x = Math.cos(a) * 190 - Math.sin(a) * side, z = Math.sin(a) * 190 + Math.cos(a) * side
    const f = ctx.flyer({ model: vehicle('jet', { main: big ? '#b3202c' : '#8a4bd0', trim: '#2a2333' }), at: [x, 75 + i * 5, z], yaw: Math.atan2(-x, -z), player: false, area: 260, health: ctx.num('foeHealth') * (big ? 6 : 1 + wave * 0.08) })
    if (big) f.model?.object.scale.setScalar(1.6)
    f.boss = big
    f.onDeath = () => { chain = Math.min(5, chain + 0.5); chainLeft = 8; ctx.run.add((big ? 1500 : 200) * chain); ctx.time.slow(0.4, big ? 0.9 : 0.25) }
    foes.push(f)
  }
  foes.sent = n
  ctx.hud.banner(boss ? 'The Red Heron' : `Squadron ${wave}`, `${n} planes incoming`, 2)
  ctx.audio.play(boss ? 'alarm' : 'horn')
}

/** Gives rockets and health, then opens again somewhere else. */
function ring(ctx, at, i) {
  const prop = ctx.run.own(ctx.world.prop('space/ring', { at, radius: 9, turn: i * 1.1, dynamic: true })), me = { at: new THREE.Vector3(...at), ready: true }
  ctx.time.every(1 / 30, () => {
    if (!me.ready || p.dead || me.at.distanceTo(p.position) > 9) return
    me.ready = false; prop.object.visible = false; rockets = Math.min(12, rockets + 2); p.heal(20); ctx.run.add(50)
    ctx.audio.play('powerup'); ctx.fx.ring(me.at, { radius: 14, color: ctx.theme.accent })
    ctx.time.after(12, () => { me.ready = true; prop.object.visible = true })
  })
  return me
}
