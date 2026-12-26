import { defineGame } from '@ploot/engine'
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
  // The lamp mirrors in the middle of the tray from here, not in the brass of the near rail, where it would blind.
  view: { from: [5.2, 6, 10.5], look: [-0.9, 1.45, -2.6], drift: 0.1, fov: 42, phone: { from: [2.6, 9.6, 15.4], look: [-0.5, 2.1, -2.2], drift: 0.08, fov: 44 } },

  setup(ctx) {
    defineSounds(ctx.audio)
    ctx.audio.prepare(['magic', 'levelup', 'win', 'lose', 'key', 'stone', 'card'])
    // Spare trays are the lives of this game. A finger has no stick to steer with and nobody walks.
    ctx.hud.lifeAs = { icon: 'gem', one: 'spare tray', many: 'spare trays' }
    ctx.hud.touchHelp = [['Drag', 'Swap a stone with its neighbour'], ['Tap two', 'Swap them as well'], ['Wait', 'A good swap is shown']]
    ctx.input.thumbStick = false
    game = new Game(ctx)
    game.dress(); setTitle(game)
    ctx.audio.music('calm', 0.3)
  },

  startRun() { bot = null; game.start() },

  update(dt) { game.update(dt) },

  // With others the end is a table of places, and this stands under it.
  endRun: () => { game.leave(); return game.match?.end() },

  idle(dt, ctx) { if (ctx.state === 'title') game.bench.lamp.position.z = 0; game.match?.rest(dt); game.animate(dt) },

  bot: (ctx) => (bot ??= createBot(ctx, game))(),
})
