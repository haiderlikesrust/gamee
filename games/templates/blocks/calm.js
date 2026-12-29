import { blockCompany, inventory, shareWorld } from '@ploot/engine'
import { campOf } from './crew.js'
import { createHero } from './hero.js'

// Building in peace: every block, nobody around, no points. What is built here is
// saved for the player, apart from the untouched world of the runs that count.
// With the dial "crewPeace" friends build like this together, in one new land that is gone after the match.

const BLOCKS = ['plank', 'cobble', 'stone_brick', 'brick', 'wood', 'glass', 'door', 'torch', 'lamp', 'birch_plank', 'pine_plank', 'birch_wood', 'pine_wood', 'sandstone', 'stone', 'moss_cobble', 'slate', 'dirt', 'grass', 'sand', 'snow', 'ice', 'leaves', 'wool', 'red_wool', 'yellow_wool', 'blue_wool', 'green_wool', 'fence', 'ladder', 'furnace', 'workbench', 'red_flower', 'yellow_flower', 'blue_flower', 'tall_grass', 'campfire', 'amber_seam', 'briar_tile', 'kiln_tile', 'chime_tile', 'farmland', 'wheat']

export function createCalm(ctx, land) {
  const { sky } = land
  sky.start(9); land.world.feel.breath = 0; sky.onNight = sky.onDay = null; sky.minutes = 16
  // Full rows of eight under the bar, which has seven places on a phone.
  const bar = ctx.input.touch ? 7 : 8, bag = inventory(ctx, { key: 'KeyQ', pad: 2, recipes: [], slots: bar + Math.ceil((BLOCKS.length - bar) / 8) * 8, start: Object.fromEntries(BLOCKS.map((b) => [b, 1])) })
  const drops = { dug() {}, pop() {} }, herd = { ahead: () => null }
  const { room } = ctx, crew = room.together ? { share: shareWorld(ctx, land.world, { reach: ctx.num('reach'), speed: 8 }) } : null
  const hero = createHero(ctx, land, { bag, drops, herd, calm: true, crew: crew && (() => crew), begin: crew && { at: campOf(land, room.me) }, onUse: (name) => name === 'door' && land.world.use(ctx.num('reach')) === 'door', onHit() {}, points: null })
  if (crew) { crew.company = blockCompany(ctx, land.world, { look: hero.look }); sky.share(); room.comeBack({ after: 3, at: (seat) => campOf(land, seat) }); room.carry((w) => { crew.share.save(w); sky.save(w) }, (r) => { crew.share.load(r); sky.load(r) }) }
  ctx.hud.banner('Build in peace', crew ? 'Every block is yours, and everybody sees what you build' : 'Every block is yours, and what you build is still here next time', 4)
  ctx.audio.music('calm', 0.4)
  // Two hints. They go away once both were tried.
  const { input, hud } = ctx, tried = { bag: false, up: false, at: 0 }
  // Called every ten seconds, and when somebody pauses or closes the page. It takes a moment, so only after something has changed.
  let changed = false, full = false, open = land.opened
  if (!open) land.ask('peace', land.elsewhere(land.saved('peace')), () => { open = changed = true; keep() })
  land.world.onChange = () => { changed = true }
  const keep = land.saving = () => {
    if (!changed || crew || !open) return
    changed = false
    const why = land.keep('peace', land.world.pack())
    if (why && !full) hud.toast(`Build in peace is full. What you add from now on is gone next time. ${land.advice('peace', why)}`, { seconds: 8 })
    if (!why && full) hud.toast('Build in peace fits again', { tone: 'good' })
    full = !!why
  }
  return {
    hero, bag, crew,
    /** The run is over. */
    end() { keep(); land.saving = land.world.onChange = null },
    update(dt) {
      if (bag.opened) tried.bag = true
      if (input.pressed('jump') && !hero.p.grounded) tried.up = true
      hero.update(dt); crew?.company.own(bag.held, input.down('fire'))
      if (tried.bag && tried.up) tried.at += dt
      hud.objective(tried.at > 2.5 ? null : [{ text: `${input.touch ? 'Bag' : input.device === 'pad' ? 'X' : 'Q'} shows every block`, done: tried.bag }, { text: 'Jump in the air to rise', done: tried.up }], 'Build in peace')
      hud.stat('blocks', 'Blocks placed', hero.placed)
      hud.stat('unsaved', 'Not saved', !open ? 'This visit' : full ? 'New blocks' : null)
    },
    facts: () => ({ 'Blocks placed': hero.placed }),
  }
}
