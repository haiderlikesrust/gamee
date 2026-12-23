import { defineGame } from '@coinop/engine'
import { createBot } from './bot.js'
import { Game } from './game.js'
import manifest from './manifest.json'
import { defineSounds } from './sounds.js'
import { setTitle } from './title.js'

// Table Cut. Match three on a jeweller's tray. The rules are in grid.js, the thirty trays in
// trays.js, one tray is played by round.js and shown by stage.js, and game.js strings them together.

let game, bot

export default defineGame({
  manifest,
  view: { from: [5.2, 5.4, 11.6], look: [-0.9, 1.7, -2.6], drift: 0.1, fov: 40, phone: { from: [2.6, 8.8, 17], look: [-0.5, 2.3, -2.2], drift: 0.08, fov: 42 } },

  setup(ctx) {
    defineSounds(ctx.audio)
    game = new Game(ctx)
    game.dress(); setTitle(game)
    ctx.audio.music('calm', 0.3)
  },

  startRun() { bot = null; game.start() },

  update(dt) { game.update(dt) },

  endRun: () => game.leave(),

  idle(dt, ctx) { if (ctx.state === 'title') game.bench.lamp.position.z = 0; game.animate(dt) },

  bot: (ctx) => (bot ??= createBot(ctx, game))(),
})
