import { defineGame } from '@coinop/engine'
import { createBot } from './ai.js'
import { Layout } from './layout.js'
import manifest from './manifest.json'
import { Night } from './night.js'
import { cardMesh } from './pieces.js'
import { Printer } from './printer.js'
import { makeRoom } from './room.js'
import { defineSounds } from './sounds.js'

// Lamplight. A card duel at an inn table: six rivals, one night. The rules are in rules.js, the
// cards in cards.js, the rivals in ladder.js. night.js runs the evening, stage.js shows it.

let night, bot, built = 0

export default defineGame({
  manifest,
  view: { from: [2.6, 4.7, 8.6], look: [0.1, 2.35, -5], drift: 0.12, fov: 45, phone: { from: [1, 6.4, 13.6], look: [0.05, 3.35, -4.4], drift: 0.08, fov: 46 } },

  setup(ctx) {
    defineSounds(ctx.audio)
    // The game has its own way to point with a gamepad, and nobody walks here.
    ctx.pointer.cursor = false; ctx.input.thumbStick = false
    ctx.hud.touchHelp = [['Drag', 'Play a card, or strike with a creature'], ['Tap', 'Look at a card, tap again to play it'], ['Tap a creature', 'Read its card, or choose who strikes']]
    ctx.hud.lifeAs = { one: 'fresh start', many: 'fresh starts' }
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

// The table behind the title: a duel in full swing, so the first picture shows what the game is.

const CAST = [
  { side: 0, uid: 901, id: 'furnace-bear', attack: 30, health: 25 }, { side: 0, uid: 902, id: 'ash-raven', attack: 15, health: 10 }, { side: 0, uid: 903, id: 'cinder-fox', attack: 10, health: 5 },
  { side: 1, uid: 911, id: 'grey-wolf', attack: 25, health: 15 }, { side: 1, uid: 912, id: 'hollow-stag', attack: 20, health: 25 }, { side: 1, uid: 913, id: 'hedge-hog', attack: 5, health: 20 },
]

export function setTable(night) {
  const { stage, printer } = night
  night.temper = null; night.health = 100; night.rung = 5
  stage.reset(night.people(), false)
  for (const c of CAST) stage.push([{ t: 'seat', words: [], ...c }])
  stage.push([{ t: 'turn', side: 0, round: 1, candles: 5 }]); stage.held = 5; stage.fan.set(5); stage.decks.forEach((d) => d.set(12))
  stage.hand.away = stage.hand.down = 1
  night.play.plate.root.visible = false
  night.sit(5)
  // A card on fire, too small to see, so the graphics card knows fire before the first spell burns.
  const mesh = cardMesh(printer.burn(CAST[0].id, true), printer.back); mesh.scale.setScalar(0.01); mesh.position.set(1, 0.3, 0); mesh.castShadow = false
  night.ctx.scene.add(mesh); stage.flying.push({ mesh, t: 0, tick: () => true })
}
