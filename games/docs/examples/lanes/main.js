import { defineGame, humanoid } from '@coinop/engine'
import manifest from './manifest.json'

let p, next, live

export default defineGame({
  manifest,
  view: { from: [4, 3, -7], look: [0, 1.4, 4] },
  setup(ctx) {
    ctx.world.box({ at: [0, -1, 1000], size: [9, 1, 2100], surface: 'concrete' })
    ctx.world.water({ size: 900, at: [0, -6, 200] })
    ctx.audio.music('bright')
  },
  startRun(ctx) {
    for (const o of live ?? []) o.remove()
    live = []; next = 24
    p = ctx.runner({ mode: 'lanes', body: humanoid({ look: 'footballer', scarf: ctx.theme.accent }), speed: 11, health: 1 })
    p.speedScale = ctx.coin.effect('speed')
    // A spare life clears the way.
    p.onRevive = () => { for (const o of live) o.remove(); live = []; next = p.position.z + 25 }
  },
  update(dt, ctx) {
    p.speed = Math.min(22, 11 + ctx.time.now * 0.12)
    while (next < p.position.z + 90) {
      const free = ctx.rng.int(-1, 1)
      for (const lane of [-1, 0, 1]) {
        const x = -lane * 2.4
        if (lane === free) for (let i = 0; i < 4; i++) ctx.pickups.add({ kind: 'coin', at: [x, 0, next - 3 + i * 1.6], life: 15, onTake: () => ctx.run.add(25) })
        else live.push(ctx.world.crate({ at: [x, 0, next], size: ctx.rng.chance(0.5) ? 1 : 2.1, dynamic: true }))
      }
      next += 13 + p.speed * 0.4
    }
    while (live[0] && live[0].object.position.z < p.position.z - 12) live.shift().remove()
    if (p.blocked && p.velocity.z < 3 && ctx.time.now > 1) p.die()
    if (ctx.time.now % 0.25 < dt) ctx.run.add(5)
  },
  endRun: () => ({ Metres: p.position.z }),
  bot(ctx) {
    const wall = live.filter((o) => o.object.position.z > p.position.z + 1 && o.object.position.z < p.position.z + 12), hit = wall.find((o) => Math.abs(o.object.position.x + p.lane * 2.4) < 1)
    if (hit && ctx.time.now % 0.2 < 0.017) ctx.bot.press(wall.some((o) => o.object.position.x === 0) && p.lane ? (p.lane > 0 ? 'left' : 'right') : ctx.rng.chance(0.5) ? 'left' : 'right')
  },
})

