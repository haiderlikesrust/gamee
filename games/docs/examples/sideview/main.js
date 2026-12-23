import { defineGame, humanoid } from '@coinop/engine'
import manifest from './manifest.json'

let p, safe

export default defineGame({
  manifest,
  view: { from: [6, 4, 14], look: [6, 1.5, 0] },
  setup(ctx) {
    for (let i = 0; i < 24; i++) {
      const y = Math.sin(i * 1.3) * 1.5
      ctx.world.island({ at: [i * 9, y, 0], radius: 3, plants: 2, seed: i + 1 })
      if (i % 3 === 2) ctx.world.crate({ at: [i * 9, y, 0], size: 1.2 })
    }
    ctx.world.water({ size: 900, at: [100, -9, 0] })
    ctx.world.horizon({ kind: 'islands' })
  },
  startRun(ctx) {
    safe = [0, 0.2, 0]
    p = ctx.runner({ mode: 'side', body: humanoid({ look: 'farmer' }), at: safe })
    for (let i = 1; i < 24; i++) ctx.pickups.add({ kind: i === 23 ? 'star' : 'coin', at: [i * 9 + 1.2, Math.sin(i * 1.3) * 1.5, 0], onTake: () => { ctx.run.add(i === 23 ? 2000 : 50); safe = [i * 9, Math.sin(i * 1.3) * 1.5 + 0.2, 0]; if (i === 23) ctx.run.end({ title: 'You made it' }) } })
    ctx.input.bind('jump', { touch: 'Jump', big: true }).bind('dodge', { touch: 'Dash' })
  },
  update(dt, ctx) { if (p.position.y < -7) { ctx.audio.play('splash'); p.hurt(34, { always: true }); p.teleport(safe) } },
  bot(ctx) { ctx.bot.move(1, 0); if (p.grounded && (p.blocked || Math.abs((p.position.x % 9) - 2.4) < 0.3)) ctx.bot.press('jump'); if (!p.grounded && p.velocity.y < -1 && ctx.physics.groundAt(p.position.x + 1, 0) < -5) ctx.bot.press('jump') },
})
