import { defineGame } from '@coinop/engine'
import { createBot } from './bot.js'
import { Layout } from './layout.js'
import manifest from './manifest.json'
import { Night } from './night.js'
import { Printer } from './printer.js'
import { makeRoom } from './room.js'
import { defineSounds } from './sounds.js'
import { setTable } from './title.js'

// Lamplight. A card duel at an inn table: six rivals, one night. The rules are in rules.js, the
// cards in cards.js, the rivals in ladder.js. night.js runs the evening, stage.js shows it.

let night, bot, built = 0

export default defineGame({
  manifest,
  view: { from: [2.6, 4.7, 8.6], look: [0.1, 2.35, -5], drift: 0.12, fov: 45, phone: { from: [1, 6.4, 13.6], look: [0.05, 3.35, -4.4], drift: 0.08, fov: 46 } },

  setup(ctx) {
    defineSounds(ctx.audio)
    const layout = new Layout(ctx), printer = new Printer(ctx), room = makeRoom(ctx)
    night = new Night(ctx, layout, printer, room)
    room.gild(ctx.coin.unlocked('gold'))
    setTable(night)
    ctx.audio.music('cosy', 0.3); ctx.audio.loop('fire', 0.3); ctx.audio.loop('rain', 0.12)
  },

  startRun() { night.start(); bot = null },

  update(dt) { night.update(dt) },

  endRun: () => night.leave(),

  idle(dt) {
    night.animate(dt)
    // Cards and people are drawn one per step while the title is up, so nothing waits later.
    if (!night.printer.warm() && built < 6) night.patron(built++)
  },

  bot: (ctx) => (bot ??= createBot(ctx, night))(),
})
