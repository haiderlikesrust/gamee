import { inventory } from '@coinop/engine'
import { createHero } from './hero.js'

// Building in peace: every block, nobody around, no points. What is built here is
// kept for this visit, apart from the world of the ranked runs.

const BLOCKS = ['plank', 'cobble', 'stone_brick', 'brick', 'wood', 'glass', 'door', 'torch', 'lamp', 'birch_plank', 'pine_plank', 'birch_wood', 'pine_wood', 'sandstone', 'stone', 'moss_cobble', 'slate', 'dirt', 'grass', 'sand', 'snow', 'ice', 'leaves', 'wool', 'red_wool', 'yellow_wool', 'blue_wool', 'green_wool', 'fence', 'ladder', 'furnace', 'workbench', 'red_flower', 'yellow_flower', 'blue_flower', 'tall_grass']

export function createCalm(ctx, land) {
  const { sky } = land
  sky.day = 1; sky.hour = 9; sky.onNight = sky.onDay = null; sky.minutes = 16
  const bag = inventory(ctx, { key: 'KeyQ', pad: 2, recipes: [], start: Object.fromEntries(BLOCKS.map((b) => [b, 1])) })
  const drops = { dug() {}, pop() {} }, herd = { ahead: () => null }
  const hero = createHero(ctx, land, { bag, drops, herd, calm: true, onUse: (name) => name === 'door' && land.world.use(ctx.num('reach')) === 'door', onHit() {}, points: null })
  ctx.hud.banner('Build in peace', 'Every block is yours. Nothing here is ranked', 3.5)
  ctx.audio.music('calm', 0.4)
  return {
    hero, bag,
    update(dt) {
      hero.update(dt)
      ctx.hud.objective([ctx.input.touch ? 'Bag shows every block' : 'Q shows every block', 'Jump in the air to go up'], 'Build in peace')
      ctx.hud.stat('blocks', 'Blocks placed', hero.placed)
    },
    facts: () => ({ 'Blocks placed': hero.placed }),
  }
}
