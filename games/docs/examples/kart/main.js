import { angleDelta, clamp, defineGame, humanoid, vehicle, World } from '@coinop/engine'
import manifest from './manifest.json'

const LAPS = 2
let track, me, rivals, lap, last

const kart = (ctx, i, player) => {
  const model = vehicle('kart', { main: ['#ffcf4a', '#e4572e', '#4f86c6'][i] }), at = track.point(0.98 - i * 0.008, i % 2 ? 2 : -2)
  const driver = humanoid({ look: 'racer' })
  driver.play('drive')
  model.seat.add(driver.object)
  const v = ctx.vehicle({ model, at: [at.x, at.y + 0.2, at.z], yaw: track.heading(0.98), topSpeed: (player ? 27 : 24 + i) * (player ? ctx.coin.effect('speed') : 1), player })
  return Object.assign(v, { driver })
}
/** Steers toward a point ahead on the road. */
const follow = (v, side) => {
  const now = track.nearest(v.position.x, v.position.z).progress, p = track.point(now + 14 / track.length, side)
  return clamp(-angleDelta(v.yaw, Math.atan2(p.x - v.position.x, p.z - v.position.z)) * 2.2, -1, 1)
}

export default defineGame({
  manifest,
  view: { from: [30, 14, -50], look: [0, 0, -10] },
  setup(ctx) {
    ctx.world.terrain({ size: 400, height: World.hills(10, 60, 2, 95), surface: 'grass' })
    track = ctx.world.road({ closed: true, width: 11, rails: true, points: [[0, 0.3, -50], [50, 0.3, -40], [60, 0.3, 10], [20, 0.3, 30], [0, 0.3, 60], [-45, 0.3, 45], [-55, 0.3, -20]] })
    ctx.world.scatter('pine', { count: 120, area: [-110, -110, 110, 110], gap: 5, avoid: (x, z) => track.nearest(x, z).distance < 12 })
    ctx.world.horizon({ kind: 'mountains' })
    ctx.audio.music('drive')
  },
  startRun(ctx) {
    lap = 0; last = 0.98
    me = kart(ctx, 0, true)
    rivals = [kart(ctx, 1, false), kart(ctx, 2, false)]
    const engine = ctx.run.own(ctx.audio.loop('engine', 0.5))
    ctx.time.every(1 / 20, () => engine.pitch(0.6 + me.speed / 22))
    ctx.input.bind('drift', { touch: 'Drift', big: true })
    ctx.hud.banner('Go')
  },
  update(dt, ctx) {
    for (const [i, r] of rivals.entries()) r.control(1, follow(r, i ? 2.5 : -2.5))
    for (const v of [me, ...rivals]) { v.driver.update(dt); v.surface = track.nearest(v.position.x, v.position.z).distance > track.width / 2 ? 0.55 : 1 }
    const { progress } = track.nearest(me.position.x, me.position.z)
    if (last > 0.8 && progress < 0.2) { lap++; if (lap > 1) ctx.run.add(1000); if (lap > LAPS) ctx.run.end({ title: 'Finished' }); else ctx.hud.toast(`Lap ${lap}`) }
    if (last < 0.2 && progress > 0.8) lap--
    last = progress
    if (me.drifting) ctx.run.add(2)
    ctx.hud.wave(`Lap ${clamp(lap, 1, LAPS)} of ${LAPS}`, progress)
    ctx.hud.stat('kmh', 'km/h', Math.round(Math.max(0, me.speed) * 5))
  },
  bot(ctx) { ctx.bot.move(follow(me, 0), 1); ctx.bot.hold('drift', Math.abs(ctx.input.move.x) > 0.7) },
})
