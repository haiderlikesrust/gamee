import { blockChests, blockCompany, blockDrops, blockHerd, inventory, RECIPES, shareWorld } from '@ploot/engine'
import { createLights, GROUND, WIDE } from './arena.js'
import { crewRecipes } from './crew.js'
import { createHero } from './hero.js'
import { hasTool, items, makeAll, plan, tierOf, wanted } from './make.js'
import { createPoints } from './points.js'
import { createRivals } from './rivals.js'

// Against each other, up to eight: every side has a heart on its own land. First there is time to dig and to build around
// it, with a wall of light that nobody passes. Then the walls fall. As long as his heart shines, whoever is beaten comes
// back. Without it he is out. Later all hearts go out, a ring closes on the middle, and the last side wins.
//
// Nobody is believed about himself or about others alone: whoever hits a heart says so, the side it belongs to answers how
// much is left, and everybody else counts along. A side that keeps a heart nobody else believes in does not win.

/** How much a heart takes. What a blow takes, by the pick in the hand: none, wood, stone, copper, iron, opal. */
export const HEART = 320
const BLOW = [2, 5, 8, 11, 14, 20], PACE = 0.42, SIDES = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]]
/** Seconds until somebody stands on his own land again. */
const REST = 5
const KIT = { stone_pick: 1, stone_sword: 1, cobble: 32, plank: 24, stone_axe: 1, bread: 3, torch: 4, workbench: 1 }
/** When the creator wants better things to be found, everybody begins with wood. */
const BARE = { wood_pick: 1, wood_sword: 1, cobble: 24, plank: 24, bread: 2, torch: 4, workbench: 1 }
const WORTH = { beaten: 300, heart: 1500 }
const RAW = ['coal', 'copper', 'iron', 'gold', 'opal'], FREE = WIDE + 1.6

export function createDuel(ctx, arena) {
  const { room, hud, fx, audio, input, time } = ctx, { world, sky, plots, middle } = arena, num = (k) => ctx.num(k)
  sky.start(9.5); world.load(); world.feel.breath = num('breath'); bindDuel(input)
  const rivals = createRivals(ctx, arena, () => duel)
  room.fill(Math.min(num('duelSeats'), room.most))
  // The land of each side: as far from each other as there are sides.
  const sides = [...new Set(room.seats.map((s) => s.side))].sort((a, b) => a - b), lights = createLights(ctx, arena), later = [], first = Math.floor(ctx.rng.next() * plots.length)
  const hearts = sides.map((side, k) => {
    const plot = plots[(first + Math.floor((k * plots.length) / sides.length)) % plots.length], seats = room.seats.filter((s) => s.side === side)
    world.set(...plot.cell, 'heart_0'); world.set(plot.cell[0], plot.cell[1] - 1, plot.cell[2], 'old_stone')
    return { k, side, plot, left: HEART, now: HEART, seen: HEART, odd: 0, by: null, hitAt: -99, light: lights.add(plot, seats[0].color, FREE), name: seats.length > 1 ? 'their' : seats[0].name, color: seats[0].color }
  })
  const heartOf = (seat) => hearts.find((h) => h.side === seat.side), own = heartOf(room.me)
  const spotOf = (seat) => heartOf(seat).plot.spot(room.seats.filter((s) => s.side === seat.side).findIndex((s) => s.n === seat.n))
  const length = room.lastSeconds || 300, times = { open: Math.min(75, Math.max(30, length * 0.17)), dark: length * 0.62 }
  room.ground(middle.x, middle.z, 50, { from: 0.62, middle: true })
  room.comeBack({ after: REST, at: spotOf, while: (seat) => (heartOf(seat)?.left ?? 0) > 0 })
  let phase = 'build', beaten = 0, broken = 0, next = 0, told = 0, alarm = 0

  const bag = inventory(ctx, { key: 'KeyQ', pad: 2, recipes: crewRecipes(RECIPES), items, start: room.format?.kit.find ? BARE : KIT }), drops = blockDrops(ctx, { bag }), points = createPoints(ctx, bag)
  // No creatures here. This only finds who stands in front of the sword.
  const herd = blockHerd(ctx, { sky, day: 0, night: 0, cave: 0 })
  /** Nobody leaves his own land while the walls stand, not with his hands either. Hearts and what is under them stay. */
  const may = (what, x, y, z, name, from) => {
    const h = heartOf(from)
    if (what === 'blast' || (what === 'dig' && /^heart|^old_stone/.test(name))) return false
    if (hearts.some((q) => q.left > 0 && x === q.plot.cell[0] && z === q.plot.cell[2] && y === q.plot.cell[1] - 1)) return false
    return phase !== 'build' || (!!h && Math.hypot(x - h.plot.cell[0], z - h.plot.cell[2]) < FREE)
  }
  const hero = createHero(ctx, arena, { bag, drops, herd, points, crew: () => duel, begin: { at: spotOf(room.me), yaw: own.plot.yaw }, onUse: use, onHit: (foe, damage) => herd.strike(damage, 3.3, 5), onHeart })
  const share = shareWorld(ctx, world, { may, reach: num('reach'), speed: num('digSpeed') * 2, onDug: hero.dug, onLost(name) { if (name) bag.add(name) }, onSet(x, y, z, now, was) { if (was === 'chest') chests.broken(x, y, z) } })
  const chests = blockChests(ctx, world, { bag, drops }), company = blockCompany(ctx, world, { look: hero.look })

  // ---- Hearts ------------------------------------------------------------------------------------
  const paces = new Map(), living = (h) => room.seats.filter((s) => s.side === h.side && !s.bot && !s.gone && !s.out), blowOf = (tier) => Math.round(BLOW[tier] * num('digSpeed') / 1.15)
  /** Who answers for a heart: the first person of its side, and the host where only computers are left. */
  const judge = (h) => living(h)[0] ?? null
  const judges = (h) => { const j = judge(h); return j ? j.me : room.host }
  /** Whether one side of a heart is open. Behind a whole shell nothing reaches it. */
  const bare = ({ plot: { cell: [x, y, z] } }) => SIDES.some(([i, j, k]) => { const name = share.agreed(world.index(x + i, y + j, z + k)), b = name && world.blocks.of(name); return !b || !b.solid || b.shape === 'door' || b.shape === 'fence' })
  /** Whether a blow can be right: the walls are down, he stands near, the shell is open, and nobody is faster or stronger than a hand. */
  function counts(h, n, from) {
    if (phase !== 'open' || h.left <= 0 || from.side === h.side || !(n > 0 && n <= blowOf(5)) || !from.player || from.player.position.distanceTo(h.plot.at) > num('reach') + 4 || !bare(h)) return false
    const p = paces.get(from.n) ?? { full: 3, at: time.now }
    p.full = Math.min(3, p.full + (time.now - p.at) / (PACE * 0.85)); p.at = time.now; paces.set(from.n, p)
    if (p.full < 1) return false
    p.full--
    return true
  }
  room.on('crack', (what, from) => {
    const [k, n] = Array.isArray(what) ? what : [], h = hearts[k]
    if (!h || !counts(h, n, from)) return
    h.seen -= n; h.by = from.n; h.hitAt = time.now
    fx.burst({ at: h.plot.at, count: 8, color: h.color, color2: '#ffffff', speed: 4, size: 0.14, glow: 2, life: 0.4 }); audio.play('hit', { at: h.plot.at, volume: 0.7, pitch: 0.7 + (h.left / HEART) * 0.5 })
    if (judges(h)) { h.now = Math.max(0, Math.min(h.now, h.left) - n); room.send('heart', [k, Math.round(h.now)], judge(h) || !room.host ? { brief: true } : { brief: true, as: room.seats.find((s) => s.side === h.side && s.bot) ?? null }) }
  })
  room.on('heart', (what, from) => {
    const [k, left] = Array.isArray(what) ? what : [], h = hearts[k]
    if (!h || h.left <= 0 || !(left >= 0 && left < h.left) || from.side !== h.side) return
    h.left = left; h.now = Math.min(h.now, left)
    if (left > 0) { look(h); if (h === own) later.push(warn); return }
    goesOut(h)
    const by = h.by
    later.push(() => {
      if (h === own) hud.banner('Your heart is broken', 'You do not come back any more. Stay alive', 4)
      else hud.toast(`${h.name === 'their' ? 'A' : `${h.name}'s`} heart is broken`)
      if (by === room.me.n) { broken++; points.add(WORTH.heart, h.plot.at); ctx.moment('heart') }
    })
  })
  const look = (h) => { const step = h.left > HEART * 0.62 ? 0 : h.left > HEART * 0.3 ? 1 : 2, name = `heart_${step}`; h.light.life = h.left / HEART; if (world.get(...h.plot.cell) !== name) world.set(...h.plot.cell, name) }
  function goesOut(h) {
    h.left = h.now = 0; h.light.life = 0; world.set(...h.plot.cell, null)
    fx.ring(h.plot.at, { color: h.color, radius: 8, life: 0.8 }); fx.burst({ at: h.plot.at, count: 46, color: h.color, color2: '#ffffff', speed: 9, size: 0.2, glow: 3, life: 1, gravity: 7 }); audio.play('explosion', { at: h.plot.at, volume: 0.6, pitch: 1.3 })
  }
  function warn() { if (time.now < alarm) return; alarm = time.now + 5; hud.banner('Your heart is under attack', null, 1.8); audio.play('deny', { volume: 0.8 }) }
  /** The player here hits a heart. */
  function onHeart(seen, tool) {
    if (time.now < next) return
    next = time.now + PACE
    const h = hearts.find((q) => q.plot.cell[0] === seen.x && q.plot.cell[2] === seen.z)
    if (!h || h.left <= 0) return
    if (h === own) { hero.tell('This is your heart. Build around it'); return }
    if (phase !== 'open') return
    hero.swing(0.3); room.send('crack', [h.k, blowOf(tierOf(tool))], { brief: true })
  }

  // ---- The parts of a match. The host says when, so it is the same moment for all.
  const parts = room.shared('part', (n) => {
    if (n === 1 && phase === 'build') { phase = 'open'; for (const h of hearts) h.light.open = true; later.push(() => { hud.banner('The walls fall', 'Break the hearts of the others', 3.4); audio.play('win', { volume: 0.6 }); audio.music('tense', 0.55) }) }
    if (n === 2 && phase !== 'dark') { phase = 'dark'; for (const h of hearts) { h.light.open = true; if (h.left > 0) goesOut(h) } sky.hour = 17.5; later.push(() => { hud.banner('All hearts are out', 'Nobody comes back now. Go to the middle', 4); audio.music('dark', 0.7) }) }
  })
  room.on('beaten', (by, who) => {
    if (who.me) later.push(() => { for (const id of RAW) { const n = Math.floor(bag.count(id) / 3); if (n) { bag.take(id, n); drops.toss(id, n) } } })
    if (by !== room.me.n || who.side === room.me.side) return
    beaten++; points.add(WORTH.beaten * (who.bot ? 0.5 : 1)); ctx.moment('rival', who.bot ? 'computer' : 'person')
  })
  room.carry((w) => { share.save(w); chests.save(w); drops.save(w); w.u8(['build', 'open', 'dark'].indexOf(phase)); for (const h of hearts) w.u16(h.left) }, (r) => {
    share.load(r); chests.load(r); drops.load(r); phase = ['build', 'open', 'dark'][r.u8()] ?? 'open'
    for (const h of hearts) { h.left = h.now = h.seen = r.u16(); h.light.open = phase !== 'build'; h.light.life = h.left / HEART; if (h.left > 0) look(h) } later.length = 0
  })

  // ---- What the player here does -------------------------------------------------------------------
  function use(name) {
    if (name === 'door') return world.use(num('reach')) === 'door'
    if (name === 'workbench' || name === 'furnace') { bag.open(name); return true }
    if (name === 'chest') { const { x, y, z } = world.aimed; chests.open(x, y, z); return true }
    return false
  }
  // The quick button makes the next useful thing, as on the island.
  const near = (s) => close.has(s), none = { next: null }, close = new Set()
  let clock = 0, offer = null, steps = null
  function makes(dt) {
    if ((clock -= dt) <= 0) {
      clock = 0.3; close.clear(); offer = steps = null
      for (const s of ['workbench', 'furnace']) if (arena.find(s, hero.p.position)) close.add(s)
      for (const id of wanted(bag, near, none)) { const s = plan(bag, id, near); if (s && id !== 'workbench' && id !== 'furnace') { offer = id; steps = s; break } }
    }
    if (input.pressed('make')) {
      if (!offer || !steps || !makeAll(bag, steps)) { audio.play('deny', { volume: 0.5 }); return }
      audio.play('chop', { volume: 0.7 }); hud.toast(`Made: ${bag.info(offer).name}`, { tone: 'good' }); if (offer.endsWith('_pick') && !/_sword$/.test(bag.held ?? '')) bag.hold(offer); clock = 0
    }
  }
  const clockText = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.ceil(Math.max(0, s)) % 60).padStart(2, '0')}`
  function panel() {
    const alive = hearts.filter((h) => h !== own && h.left > 0), mine = own.left > 0
    if (phase === 'build') hud.objective(['Build a shell around your heart', 'Dig ore for better tools'], `The walls fall in ${clockText(times.open - time.now)}`)
    else if (phase === 'open') hud.objective([mine ? `Your heart: ${Math.ceil((own.left / HEART) * 100)} %` : 'Your heart is broken. Stay alive', alive.length ? `Break the other hearts: ${alive.length}` : 'Beat whoever is left'], `Hearts go out in ${clockText(times.dark - time.now)}`)
    else hud.objective(['Stay inside the ring', 'Be the last one'], 'Nobody comes back')
    const p = hero.p.position
    if (phase !== 'dark') {
      if (mine && p.distanceTo(own.plot.at) > 14) hud.marker('own', own.plot.at, { icon: 'heart', label: 'Yours', color: own.color })
      if (phase === 'open') alive.sort((a, b) => a.plot.at.distanceTo(p) - b.plot.at.distanceTo(p)).slice(0, 2).forEach((h, i) => hud.marker(`heart${i}`, h.plot.at, { icon: 'target', color: h.color }))
    } else if (p.distanceTo(middle) > 16) hud.marker('middle', middle, { icon: 'flag', label: 'Middle' })
    // A phone has room for one box.
    const shine = hearts.filter((h) => h.left > 0).length
    if (input.touch) hud.stat('hearts', `Hearts ${shine}`, `${beaten} beaten`); else { hud.stat('hearts', 'Hearts', shine); hud.stat('beaten', 'Beaten', beaten) }
  }
  hud.banner('Protect your heart', 'As long as it shines you come back', 4.5); audio.music('calm', 0.4)

  const duel = {
    hearts, bag, drops, hero, share, company, chests, times, own, heartOf, offerOf: () => offer,
    get phase() { return phase },
    get beaten() { return beaten }, get broken() { return broken },
    /** One blow of a computer against a heart. */
    blow(seat, h) { room.send('crack', [h.k, BLOW[2]], { brief: true, as: seat }) },
    update(dt) {
      for (const fn of later.splice(0)) fn()
      lights.update(dt); const { p } = hero
      if (!p.dead && !room.me.out) {
        hero.update(dt); makes(dt)
        // The wall of light around the own land.
        const c = own.plot.at, d = Math.hypot(p.position.x - c.x, p.position.z - c.z)
        if (phase === 'build' && d > FREE - 0.5) { const k = (FREE - 0.5) / d; p.position.x = c.x + (p.position.x - c.x) * k; p.position.z = c.z + (p.position.z - c.z) * k; if (time.now > told) { told = time.now + 6; hud.toast('The wall falls when the time to build is over') } }
        const seen = world.aimed?.name, key = input.touch ? 'Use' : input.device === 'pad' ? 'Y' : 'E'
        if (seen === 'chest') hud.prompt(key, 'Open'); else if (seen === 'workbench' || seen === 'furnace') hud.prompt(key, seen === 'furnace' ? 'Furnace' : 'Workbench'); else if (seen === 'door') hud.prompt(key, 'Door'); else if (offer && !input.touch) hud.prompt(input.device === 'pad' ? 'Up' : 'F', `Make ${bag.info(offer).name.toLowerCase()}`); else hud.prompt(null)
      }
      company.own(bag.held, input.down('fire') && !p.dead); panel()
      // A heart that all others have seen break, and nobody of its side says so.
      for (const h of hearts) if (h.left > 0 && h.seen < -HEART * 0.35) { h.odd += dt; if (h.odd > 6) for (const s of living(h)) room.doubt(s) } else h.odd = 0
      // Whoever goes away takes his heart with him. Nobody shall look for one that no one lives by.
      for (const h of hearts) if (h.left > 0 && room.seats.every((s) => s.side !== h.side || s.out || s.gone)) goesOut(h)
      if (!room.host) return
      if (phase === 'build' && time.now >= times.open) parts(1); else if (phase === 'open' && time.now >= times.dark) parts(2)
      rivals.update(dt)
    },
    end() { lights.clear() },
    facts: () => ({ Hearts: broken, Beaten: beaten, Pick: hasTool(bag, 'pick', 5) ? 'Opal' : hasTool(bag, 'pick', 4) ? 'Iron' : hasTool(bag, 'pick', 3) ? 'Copper' : 'Stone' }),
  }
  return duel
}
void GROUND
function bindDuel(input) {
  input.bind('fire', { touch: 'Dig', big: true }).bind('build', { keys: ['Mouse2', 'KeyR'], pad: [6], touch: 'Place' }).bind('jump', { touch: 'Jump' }).bind('interact', { keys: ['KeyE'], pad: [3], touch: 'Use' }).bind('view', { keys: ['KeyV'], pad: [11] }).bind('make', { keys: ['KeyF'], pad: [12], touch: 'Make' })
}
