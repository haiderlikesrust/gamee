import { inventory } from '@ploot/engine'
import { createHero } from './hero.js'

// Building in peace: every block, nobody around, no points. What is built here is
// saved for the player, apart from the untouched world of the runs that count.

const BLOCKS = ['plank', 'cobble', 'stone_brick', 'brick', 'wood', 'glass', 'door', 'torch', 'lamp', 'birch_plank', 'pine_plank', 'birch_wood', 'pine_wood', 'sandstone', 'stone', 'moss_cobble', 'slate', 'dirt', 'grass', 'sand', 'snow', 'ice', 'leaves', 'wool', 'red_wool', 'yellow_wool', 'blue_wool', 'green_wool', 'fence', 'ladder', 'furnace', 'workbench', 'red_flower', 'yellow_flower', 'blue_flower', 'tall_grass']

export function createCalm(ctx, land) {
  const { sky } = land
  sky.start(9); land.world.feel.breath = 0; sky.onNight = sky.onDay = null; sky.minutes = 16
  // Full rows of eight under the bar, which has seven places on a phone.
  const bar = ctx.input.touch ? 7 : 8, bag = inventory(ctx, { key: 'KeyQ', pad: 2, recipes: [], slots: bar + Math.ceil((BLOCKS.length - bar) / 8) * 8, start: Object.fromEntries(BLOCKS.map((b) => [b, 1])) })
  const drops = { dug() {}, pop() {} }, herd = { ahead: () => null }
  const hero = createHero(ctx, land, { bag, drops, herd, calm: true, onUse: (name) => name === 'door' && land.world.use(ctx.num('reach')) === 'door', onHit() {}, points: null })
  ctx.hud.banner('Build in peace', 'Every block is yours, and what you build is still here next time', 4)
  ctx.audio.music('calm', 0.4)
  // Two hints. They go away once both were tried.
  const { input, hud } = ctx, tried = { bag: false, up: false, at: 0 }
  // Called every ten seconds, and when somebody pauses or closes the page. It takes a moment, so only after something has changed.
  let changed = false, full = false
  land.world.onChange = () => { changed = true }
  const keep = land.saving = () => {
    if (!changed) return
    changed = false
    if (land.keep()) { full = false; return }
    if (!full) hud.toast('Your world is full. What you add from now on is gone next time. Dig something away to make room.', { seconds: 8 })
    full = true
  }
  return {
    hero, bag,
    /** The run is over. */
    end() { keep(); land.saving = land.world.onChange = null },
    update(dt) {
      if (bag.opened) tried.bag = true
      if (input.pressed('jump') && !hero.p.grounded) tried.up = true
      hero.update(dt)
      if (tried.bag && tried.up) tried.at += dt
      hud.objective(tried.at > 2.5 ? null : [{ text: `${input.touch ? 'Bag' : input.device === 'pad' ? 'X' : 'Q'} shows every block`, done: tried.bag }, { text: 'Jump in the air to rise', done: tried.up }], 'Build in peace')
      hud.stat('blocks', 'Blocks placed', hero.placed)
    },
    facts: () => ({ 'Blocks placed': hero.placed }),
  }
}
