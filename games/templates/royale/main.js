import { defineGame, prepareCompany, prepareFlight } from '@ploot/engine'
import { prepareCrates } from './crate.js'
import { createFinale } from './finale.js'
import { prepare } from './guns.js'
import { buildIsland } from './island.js'
import { prepareLoot } from './loot.js'
import manifest from './manifest.json'
import { createMatch } from './match.js'
import { titleCast, VIEW } from './title.js'

// Two dozen come down on an island and one stays. This file connects the parts.
// The island stands in land.js, things.js and marks.js, what happens in match.js.

let island, cast, match

/** How far shadows reach. From the air the whole island lies in the picture, and houses without a shadow look as if they float. In three steps, because every change draws all shadow maps again. */
function shades(ctx) {
  const shadow = ctx.light.sky?.shadow, eye = ctx.camera.position, high = eye.y - Math.max(0, island.height(eye.x, eye.z))
  if (!shadow || !ctx.renderer.quality) return
  const near = ctx.renderer.quality === 2 ? 115 : 85, now = shadow.distance, far = high > (now > 230 ? 34 : 40) ? 420 : high > (now > near ? 19 : 24) ? 230 : near
  if (far !== now) shadow.distance = far
}

export default defineGame({
  manifest, view: VIEW,

  async setup(ctx) {
    await ctx.loading('Getting everybody ready', 0.02)
    // First, because their pictures come in while the island is built.
    prepareCompany(ctx, 8, ['rifle', 'smg', 'shotgun', 'marksman'])
    prepare(ctx)
    // What only a match brings: the aircraft, the crates and what lies around.
    prepareFlight(ctx); prepareCrates(ctx); prepareLoot(ctx)
    island = await buildIsland(ctx)
    island.finale = createFinale(ctx)
    // A wide view needs clearer air than a street, and behind the beach there is only sea.
    ctx.light.set({ mood: ctx.params.mood, haze: 0.5, horizon: '#9db8cc', ground: '#5c5a4a', post: { vignette: 0.06, exposure: 1.42, saturation: 1 } })
    cast = ctx.room.together ? null : titleCast(ctx, island)
    // The view behind the menu stands on the land, wherever that is.
    for (const v of [VIEW, VIEW.phone]) { const y = island.height(v.from[0], v.from[2]); v.look[1] += island.height(v.look[0], v.look[2]); v.from[1] = y + 1.7 }
    ctx.audio.music('tense', 0.1)
    await ctx.loading('Light and weather', 0.85)
  },

  startRun(ctx) {
    cast?.show(false)
    // Alone it is the same match against computers. The engine ends it, counts who is left and closes the ring.
    ctx.room.alone('last', ctx.num('matchMinutes'))
    match = createMatch(ctx, island)
    const marks = [...ctx.coin.badges, ...ctx.coin.groups]
    if (marks.length) ctx.hud.toast(`On your sleeve: ${marks.slice(0, 3).join(', ')}${marks.length > 3 ? ` and ${marks.length - 3} more` : ''}`, { seconds: 4 })
  },

  update(dt, ctx) { match.update(dt); shades(ctx) },
  endRun: () => match.facts(),
  // Behind the menu, before the first match and after the last one. And the moment in which somebody has won.
  idle(dt, ctx) { shades(ctx); island.finale.update(dt); const title = ctx.hud.screen === 'title'; if (title) island.map.hide(); cast?.show(title); cast?.update(dt) },
  // Nobody is asked about a card pack in the middle of a fight.
  calm: () => false,
  bot() { match.bot?.() },
})
