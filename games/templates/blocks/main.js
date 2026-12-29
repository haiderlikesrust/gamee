import { blockDrops, defineGame, inventory, namesOf, RECIPES, titleButton } from '@ploot/engine'
import { animals } from './animals.js'
import { createArena } from './arena.js'
import { createBeacons } from './beacons.js'
import { boating } from './boat.js'
import { bot } from './bot.js'
import { createCalm } from './calm.js'
import { campOf, createCrew, crewRecipes, MORE } from './crew.js'
import { createDuel } from './duel.js'
import { duelBot } from './duel-bot.js'
import { farm } from './farm.js'
import { bindKeys, createHero } from './hero.js'
import { homestead } from './homestead.js'
import { createLand, LANDS } from './land.js'
import { items, recipes } from './make.js'
import manifest from './manifest.json'
import { createNights } from './nights.js'
import { createPoints, POINTS } from './points.js'
import { hangPosters } from './posters.js'
import { createQuest } from './quest.js'
import { neighbors } from './villages.js'
import { arenaView, titleCast, VIEW } from './title.js'

// Block frontier. Dig, make tools, light four beacons before the seventh night.
// This file connects the parts and says what the E key does. The rules of each part
// are in its own file.

const PLACES = { tower: 'the watch tower', gate: 'the sun gate', ring: 'the ring of stones', hall: 'the hall of the mine', den: 'a wild cave' }
let land, beacons, cast, calmButton, myButton, calm, g, arena, duel
/** Is this about the hearts? With others the creator says so, alone the dial does: the same match against computers. */
const against = (ctx) => (ctx.room.together ? ctx.room.way === 'versus' : ctx.num('aloneMatch') > 0)

export default defineGame({
  manifest,
  view: VIEW,

  setup(ctx) {
    if (against(ctx)) { arena = createArena(ctx); arenaView(ctx, arena); ctx.audio.music('calm', 0.3); return }
    land = createLand(ctx)
    namesOf(land.world, Object.keys(items))
    beacons = createBeacons(ctx, land)
    cast = titleCast(ctx, land)
    hangPosters(ctx, land)
    calmButton = titleButton(ctx, { label: 'Build in peace', casual: true })
    if (!ctx.room.together) myButton = titleButton(ctx, { label: 'My world', casual: true })
    ctx.audio.music('calm', 0.3)
  },

  startRun(ctx) {
    if (arena) { ctx.room.alone('last', ctx.num('matchMinutes')); ctx.hud.crosshair('dot'); duel?.end(); duel = createDuel(ctx, arena); return }
    const { sky } = land, crewCalm = ctx.room.together && ctx.num('crewPeace') > 0, mode = crewCalm || calmButton.on ? 'calm' : !ctx.room.together && myButton?.on ? 'mine' : 'run'
    cast.show(false); calm = g = null; sky.onNight = sky.onDay = null
    land.saving = land.cropChanged = land.world.onChange = null; beacons.reset(); land.open(crewCalm ? 'run' : mode); bindKeys(ctx.input, mode === 'calm'); ctx.hud.crosshair('dot')
    if (mode === 'calm') { calm = createCalm(ctx, land); return }
    sky.start(ctx.num('startHour')); land.world.feel.breath = ctx.num('breath')
    // Others in the same world? crew is null alone, and then nothing of crew.js runs.
    const crew = ctx.room.together ? () => g.crew : null
    const bag = inventory(ctx, { key: 'KeyQ', pad: 2, recipes: crew ? crewRecipes(RECIPES) : recipes, items }), drops = blockDrops(ctx, { bag }), points = createPoints(ctx, bag, mode === 'mine'), nights = createNights(ctx, land, { drops, beacons, points, crew, mine: mode === 'mine' })
    const hero = createHero(ctx, land, { bag, drops, herd: nights.herd, share: nights.share, points, crew, begin: crew && { at: campOf(land, ctx.room.me) }, onUse: (name, key) => use(ctx, name, key), onHit: (foe, damage) => foe.hurt(damage * nights.share(foe), { from: ctx.player.position, knock: 5 }) })
    g = { land, beacons, bag, drops, points, nights, hero, quest: createQuest(ctx, land, { bag, beacons, points, nights }), opened: new Set() }
    g.boat = boating(ctx, land, bag)
    g.animals = animals(ctx, land, bag, nights, drops)
    g.farm = farm(ctx, land, bag, drops)
    g.villages = neighbors(ctx, land, bag)
    if (crew) { g.crew = createCrew(ctx, land, g); beacons.crowd = () => 1 + MORE.needs * (g.crew.most - 1) }
    if (mode === 'mine') {
      g.unsaved = homestead(ctx, g)
      land.cropChanged = land.world.onChange
      ctx.hud.banner('My world', 'Day ' + sky.day + ' · Not ranked', 3)
    } else ctx.hud.banner(sky.night ? 'Night 1' : sky.hour < 9 && !sky.still ? 'Dawn' : 'Day 1', 'Light the four beacons', 4.5)
    ctx.audio.music(sky.night ? 'tense' : 'calm', 0.4)
  },

  update(dt, ctx) {
    if (duel) { duel.update(dt); return }
    beacons.update(dt)
    if (calm) { calm.update(dt); return }
    const { hero, quest, nights, points } = g, { hud } = ctx, night = land.sky.night
    g.animals.update(dt); g.farm.update(dt); g.villages.update(dt)
    hero.update(dt); g.boat.update(dt); nights.update(dt); g.crew?.update(dt); points.made()
    quest.update(dt, hero.p.position, hint(ctx))
    // A phone has room for one box.
    const when = night ? 'Night' : 'Day', of = nights.won ? String(land.sky.day) : `${night ? nights.number : land.sky.day} of ${nights.last}`, burn = `${lit()} of ${LANDS.length}`
    if (ctx.input.touch) hud.stat('day', `${when} ${of}`, `${burn} lit`); else { hud.stat('day', when, of); hud.stat('lit', 'Beacons', burn) }
    if (g.unsaved) hud.stat('unsaved', 'Not saved', g.unsaved())
    land.world.screen.fill('day', land.sky.part)
    if (nights.beast && !nights.beast.dead && nights.beast.distance() > 12) hud.marker('beast', nights.beast.center(), { icon: 'skull', color: '#ff6a5c' })
    if (ctx.time.now % 1 < dt) for (const name in PLACES) { const at = land.world.places[name], p = hero.p.position; if (at && Math.hypot(at.x - p.x, at.z - p.z) < 9 && Math.abs(at.y - p.y) < 7 && points.once(name, POINTS.place, `Found ${PLACES[name]}`)) ctx.moment('place', name) }
  },

  endRun() {
    if (duel) return duel.facts()
    if (calm) { calm.end(); return calm.facts() }
    if (land.saving) { land.saving(); land.saving = land.cropChanged = land.world.onChange = null }
    const { tally } = g.points
    return { Beacons: `${lit()} of ${LANDS.length}`, Nights: tally.nights, Beaten: tally.beaten, 'Ore dug': tally.ore }
  },

  idle(dt) { if (arena) return; cast.update(dt); beacons.update(dt) },

  bot(ctx) { if (duel) duelBot(ctx, arena, duel); else if (g) bot(ctx, g) },
})

const lit = () => LANDS.filter((l) => beacons.lit.has(l.id)).length
const missing = (id) => `Needs ${beacons.open(id).map((n) => `${n.of} ${g.bag.info(n.name).name.toLowerCase()}`).join(' and ')}`

/** What E (key) and the place button do. The boat only speaks up when nothing else took it. Returns true when they did something. */
const use = (ctx, name, key) => g.boat.use(key) || act(ctx, name) || g.boat.idle()
function act(ctx, name) {
  const { bag, points, hero, nights } = g, { world } = land
  if (g.villages.use() || g.animals.use() || g.farm.use(name)) return true
  if (name === 'door') return world.use() === 'door'
  if (name === 'workbench' || name === 'furnace') { bag.open(name); return true }
  if (name === 'chest') { if (!g.crew) return openChest(ctx); const { x, y, z } = world.aimed; g.crew.chests.open(x, y, z); return true }
  const site = beacons.near(hero.p.position)
  if (!site || (name && name !== 'old_stone' && !/_(cold|fire)$/.test(name))) return false
  if (beacons.lit.has(site.id)) return false
  if (site.id === 'home') {
    if (!beacons.all) { ctx.hud.toast('It wakes when the four of the land burn'); return true }
    if (g.crew) { g.crew.wake(); return true }
    beacons.light('home', bag); nights.call()
    return true
  }
  if (g.crew?.bring(site.id)) return true
  if (!beacons.ready(site.id, bag)) { ctx.hud.toast(missing(site.id)); ctx.audio.play('deny', { volume: 0.5 }); return true }
  beacons.light(site.id, bag); points.add(POINTS.beacon[site.id], site.at); hero.grow(ctx.num('beaconHealth'))
  ctx.moment('beacon', site.id); if (beacons.all) ctx.moment('all-beacons')
  ctx.hud.banner(`${LANDS.find((l) => l.id === site.id).name} beacon lit`, beacons.all ? 'All four. Go back to the camp' : `${LANDS.length - lit()} to go. You feel stronger`, 4)
  return true
}
function openChest(ctx) {
  const { world, chests } = land, { x, y, z } = world.aimed, key = `${x},${y},${z}`, loot = chests.get(key)
  if (!loot || g.opened.has(key)) return false
  g.opened.add(key); world.breakAt(x, y, z)
  const at = world.center(x, y, z)
  for (const [name, n] of Object.entries(loot)) g.drops.pop(name, at, n)
  ctx.fx.pickup(at, ctx.theme.accent); ctx.audio.play('chest', { volume: 0.8 }); g.points.add(POINTS.chest, at); ctx.moment('chest')
  return true
}

/** The line that says what E does here. Returns true when there is one. */
function hint(ctx) {
  const seen = land.world.aimed?.name, key = ctx.input.touch ? 'Use' : ctx.input.device === 'pad' ? 'Y' : 'E', { hud } = ctx, site = beacons.near(g.hero.p.position)
  if (g.boat.prompt) hud.prompt(key, g.boat.prompt)
  else if (g.villages.prompt) hud.prompt(key, g.villages.prompt)
  else if (g.animals.prompt()) hud.prompt(key, g.animals.prompt())
  else if (g.farm.prompt(seen)) hud.prompt(key, g.farm.prompt(seen))
  else if (seen === 'chest') hud.prompt(key, 'Open')
  else if (seen === 'workbench' || seen === 'furnace') hud.prompt(key, seen === 'furnace' ? 'Furnace' : 'Workbench')
  else if (seen === 'door') hud.prompt(key, 'Door')
  else if (site && !beacons.lit.has(site.id) && site.id !== 'home') hud.prompt(key, beacons.ready(site.id, g.bag) ? 'Light the beacon' : g.crew && beacons.open(site.id).some((n) => g.bag.count(n.name)) ? 'Bring what you have' : missing(site.id))
  else if (site?.id === 'home' && beacons.all && !beacons.lit.has('home')) hud.prompt(key, 'Wake the old beacon')
  else return false
  return true
}
