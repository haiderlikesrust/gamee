import { Canopies, contenders, flight, jump, soldier, sound, THREE, trooper, wideWay } from '@ploot/engine'
import { Crate, open } from './crate.js'
import { createGuns, gradeOf, GUNS, nameOf, statsOf } from './guns.js'
import { inland, PLACES } from './land.js'
import { createLoot, deal, nameOfThing, THINGS } from './loot.js'
import manifest from './manifest.json'
import { createSounds } from './sounds.js'
import { createThumbs } from './thumbs.js'

// One match: the aircraft, the jump, what is found, the ring, the crates, who is
// beaten and the end. ctx.room does the rest: names, hits, who is out, the ring on
// the ground, the clock and the places. Alone it is the same match against computers.

const TREAT = 3, FULL = 5, AT = new THREE.Vector3()
export function createMatch(ctx, island) {
  const { room, num, run, hud, input, rng, coin } = ctx, { ways, land, map } = island
  const seats = room.fill(room.together && !room.format ? Math.min(num('rivals') + 1, 20) : num('rivals') + 1)
  // The largest ring covers the land. It never closes in the sea or in the pit.
  room.ground(0, 0, 226, (x, z) => ways.free(x, z) && inland(x, z) > 24 * num('ringSize'))
  const phases = phasesOf(room)

  // ---- The way in: straight over the island, from another side every time.
  const a = rng.next() * Math.PI * 2, off = rng.range(-46, 46), dx = Math.sin(a), dz = Math.cos(a), mx = -dz * off, mz = dx * off
  const plane = flight(ctx, { from: [mx - dx * 262, mz - dz * 262], to: [mx + dx * 215, mz + dz * 215], height: 172, speed: 38 }); island.signs.aircraft(plane.object)
  const most = () => num('playerHealth') + coin.bonus('health'), p = ctx.firstPerson({ at: [mx - dx * 262, 170, mz - dz * 262], turn: a, slide: true, health: most(), regen: num('healRate') })
  const speed = () => num('playerSpeed') * coin.effect('speed')
  p.speedScale = speed(); p.maxShield = 100
  // What is bought at a post works at once.
  run.own({ dispose: coin.on('change', () => { if (treat <= 0 && !wet) p.speedScale = speed(); const m = most(); if (m !== p.maxHealth) { p.health = Math.max(1, p.health + m - p.maxHealth); p.maxHealth = m } }) })
  const home = (x, z) => { const k = inland(x, z); if (k > 10 || Math.hypot(x, z) < 150) return null; const d = Math.hypot(x, z); return { x: -x / d, z: -z / d } }
  const fall = jump(ctx, p, { flight: plane, body: soldier({ side: 'urban', role: 'rifleman', seed: 11 + room.me.n * 7 }), home, on: (what) => {
    if (what === 'jump') hud.banner('', '', 0.01)
    if (what === 'canopy') ctx.audio.intensity(0.35)
    if (what === 'land') { landed = ctx.time.now; ctx.moment('landed', placeAt(p.position)?.name ?? 'the island'); hud.banner(placeAt(p.position)?.name ?? 'You are down', 'Find a gun', 2.2); guns.enabled = true }
  } })
  const canopies = new Canopies(ctx, fall, { color: manifest.theme.accent })
  let landed = 0, flown = true

  // ---- What lies around, and the two crates.
  const things = deal(ctx, island.spots, num('loot')), crates = []
  for (let i = 0; i < num('crates'); i++) {
    const t = phases[Math.min(i, 2)] * (i ? 1 : 0.92) + i * 9, z = room.zoneIn((t + 1) * 1000); if (!z) continue
    // Under the open sky, never through the roof of a house.
    let q = null; for (let k = 0; k < 12 && !(q && open(ctx, q.x, q.z)); k++) q = ways.point(rng, z.next.x, z.next.z, 0, Math.max(6, z.next.r * (0.7 + k * 0.03))) ?? q
    if (!q) continue
    const y = Math.max(0, ctx.physics.fieldAt(q.x, q.z)), inside = [[rng.pick(['rifle', 'lmg', 'marksman']), 2], [rng.pick(['shotgun', 'smg', 'rifle']), 2], ['armour', 1], ['kit', 0], ['ammo', 0]].map(([what, grade], k) => { const w = k * 1.257, x = q.x + Math.sin(w) * 1.75, zz = q.z + Math.cos(w) * 1.75; return { what, grade, x, y: Math.max(y - 0.6, ctx.physics.fieldAt(x, zz)), z: zz, turn: w, gone: false, shut: true, free: true } })
    things.push(...inside); crates.push(new Crate(ctx, ways, { x: q.x, z: q.z, at: t, things: inside })); island.signs.crate(crates.at(-1).object, crates.length - 1)
  }

  // ---- The hands
  const heads = new Map()
  const guns = createGuns(ctx, (m, damage, head) => { if (m.seat) heads.set(m.seat.n, head) })
  // Nothing in his hands while he sits in the aircraft, also in the seconds before the match begins.
  guns.enabled = false; guns.view.object.visible = false
  let kits = 0, treat = 0, closest = null, looks = 0, beaten = 0, streak = [], out = 0, chosen = null, shown = '', best = 0, told = 99, closing = false, wet = 0, over = false, fell = 0, low = false
  const loot = createLoot(ctx, things, { onTake(t, who, bag) {
    const isGun = !!GUNS[t.what]
    if (who.me) { mine(t, isGun); return }
    if (!room.mine(who) || !who.player) return
    if (isGun) { const was = room.nameOf(who.player); if (GUNS[was]) loot.lay([[was, bag.grade, undefined, undefined]], who.player.position, who); bag.grade = t.grade; room.arms_(who.player, t.what) } else if (THINGS[t.what].shield) who.player.shield = Math.max(who.player.shield, THINGS[t.what].shield); else if (t.what === 'kit') bag.kits++
  } })
  /** Something is his now. */
  function mine(t, isGun) {
    if (isGun) {
      const same = guns.slots.find((s) => s.kind === t.what)
      if (same && gradeOf(same) >= t.grade) { guns.addAmmo(0.34, t.what); ctx.audio.play('reload-rifle'); return }
      const old = guns.carry(t.what, { stats: statsOf(t.what, t.grade), ammo: t.ammo, left: t.left ?? Math.round(statsOf(t.what, t.grade).magazine * (t.what === 'shotgun' ? 2.5 : 1.6)), note: String(t.grade), instead: same && t.what })
      if (old) loot.lay([[old.kind, gradeOf(old), old.ammo, old.left]], p.position)
      ctx.audio.play('pickup'); ctx.moment('gun-found', nameOf(t.what, t.grade)); if (t.grade === 2) { ctx.moment('rare-found', nameOf(t.what, 2)); hud.toast(nameOf(t.what, 2), { tone: 'good' }) }
      return
    }
    const o = THINGS[t.what]
    if (o.shield) { p.shield = Math.max(p.shield, o.shield); ctx.audio.play('pickup', { pitch: 0.8 }); ctx.moment('vest-on', o.name) }
    if (t.what === 'kit') { kits = Math.min(FULL, kits + 1); ctx.audio.play('pickup', { pitch: 1.1 }) }
    if (t.what === 'ammo') { guns.addAmmo(0.45); ctx.audio.play('reload-rifle') }
    if (t.what === 'grenade') { guns.grenades = Math.min(THINGS.grenade.most, guns.grenades + 2); ctx.audio.play('grenade-pin') }
    hud.toast(`${o.name}${t.what === 'kit' ? `: ${input.touch ? 'Treat' : input.device === 'pad' ? 'B' : 'H'} when you are hurt` : ''}`, { seconds: 1.8 })
  }

  // Enough of them have to be left for a good end: when they fall too fast, they hit each other less.
  const all = room.seats.length, plan = () => { const t = ctx.time.now, [a, , , d] = phases; return t < a ? 1 - (t / a) * 0.18 : Math.max(0.1, 0.82 - ((t - a) / ((d ?? 240) - a)) * 0.6) }
  const among = () => { const k = room.seats.filter((s) => !s.out).length / all / plan(); return k < 0.92 ? 0.06 : k < 1 ? 0.25 : k < 1.15 ? 0.8 : 1.6 }
  contenders(ctx, {
    among,
    flight: plane, places: PLACES.map((q) => ({ x: q.at[0], z: q.at[1], r: q.radius, worth: 0.35 + q.worth * 0.8 })), finds: (s, at) => loot.finds(s, at), numbers: (s) => statsOf(room.nameOf(s.player), loot.bagOf(s).grade),
    treat: (s) => { const b = loot.bagOf(s); if (b.kits < 1) return 0; b.kits--; return 45 }, guns: ['knife'], skill: num('rivalSkill'), damage: 0.5 * num('gunPower'), stats: GUNS,
  })

  // ---- Who is beaten
  room.on('beaten', (by, who) => {
    if (who.me) loot.lay([...guns.slots.filter((s) => GUNS[s.kind]).map((s) => [s.kind, gradeOf(s), s.ammo, s.left]), ...(kits ? [['kit', 0]] : []), ['ammo', 0]], p.position)
    else if (room.mine(who) && who.player) { const kind = room.nameOf(who.player), b = loot.bagOf(who); loot.lay([...(GUNS[kind] ? [[kind, b.grade]] : []), ...(b.kits ? [['kit', 0]] : []), ['ammo', 0]], who.player.position, who); room.drops(who) }
    if (over) return
    const left = sidesLeft()
    if (!p.dead && !who.me) { out++; run.add(num('placePoints')); if (left === 10) { ctx.moment('last-ten'); hud.toast('Ten are left', { seconds: 2.5 }); ctx.audio.intensity(0.7) } if (left === 3) { ctx.moment('last-three'); hud.toast('Three are left', { seconds: 2.5 }); ctx.audio.intensity(1) } }
    if (by === room.me.n && !who.me && who.side !== room.me.side) {
      const now = ctx.time.now, head = heads.get(who.n)
      beaten++; streak = [...streak.filter((t) => now - t < 12), now]; best = Math.max(best, streak.length)
      // A computer is worth half of a person.
      run.add(num('killPoints') * (who.bot ? 0.5 : 1) + (head ? num('headPoints') * 0.5 : 0))
      if (head) hud.toast('Head shot', { tone: 'good', seconds: 1.6 })
      hud.stat('beaten', 'Beaten', beaten)
      ctx.moment('enemy-beaten', who.bot ? 'computer' : 'person'); if (head) ctx.moment('headshot', 'person'); if (streak.length === 3) ctx.moment('chain-three')
    }
    if (left <= 1 && !room.me.out) wins()
  })
  const sidesLeft = () => new Set(room.seats.filter((s) => !s.out && !s.gone).map((s) => s.side)).size
  const sideSize = () => room.seats.filter((s) => s.side === room.me.side).length
  /** Nobody else is left. */
  function wins() {
    over = true; run.add(num('winPoints')); ctx.moment('won'); ctx.audio.play('win'); ctx.audio.intensity(0.3)
    guns.enabled = false; hud.crosshair?.('none')
    island.finale.begin(p, plane, () => { guns.view.object.visible = false })
    hud.banner(sideSize() < 2 ? 'Last one ashore' : 'Last side ashore', beaten ? `You beat ${beaten} of ${room.seats.length - 1}` : 'Nobody else is left', 3.6)
    thumbs.update()
    if (room.solo) run.end({ title: 'Last one ashore', hold: 5.5, slow: 0.55 })
  }

  const noises = createSounds(ctx), inside = (q) => Math.hypot(p.position.x - q.x, p.position.z - q.z) < q.r
  input.bind('treat', { keys: ['KeyH', 'Digit4'], pad: [1], touch: 'Treat' })
  hud.stat('beaten', 'Beaten', 0)
  const post = () => (hud.hasShop ? island.posts.find((q) => Math.hypot(q.x - p.position.x, q.z - p.position.z) < 2.6 && Math.abs(q.y - p.position.y) < 2) : null)
  const usable = (t) => {
    if (GUNS[t.what]) { const same = guns.slots.find((s) => s.kind === t.what && gradeOf(s) >= t.grade); return same ? false : true }
    if (THINGS[t.what].shield) return THINGS[t.what].shield > p.shield + 4
    return t.what === 'kit' ? kits < FULL : t.what === 'ammo' ? armed() && guns.full < 0.96 : guns.grenades < THINGS.grenade.most
  }
  const armed = () => guns.slots.some((s) => GUNS[s.kind]), carried = () => guns.slots.filter((s) => GUNS[s.kind]).length
  const bot = ctx.bot.active ? pilot(ctx, { island, plane, fall, guns, loot, crates, usable, carried, treat: () => kits > 0 && treat <= 0 }) : null

  const thumbs = createThumbs(ctx, () => ({ state: p.dead || over ? 'out' : fall.state, gun: !!GUNS[guns.kind], slots: guns.slots.length, grenades: guns.grenades, hurt: p.health < p.maxHealth, kits }))

  hud.banner('Pick a place', input.touch ? 'Jump whenever you like' : `${input.device === 'pad' ? 'A' : 'Space'} to jump, whenever you like`, 3.4)
  map.flight = plane; map.hide()

  return {
    bot,
    facts: () => ({ Beaten: beaten, 'Best streak': best, Alive: clockOf(Math.max(0, (room.me.out ? fell : ctx.time.now) - landed)), Precision: `${Math.round((guns.shots ? Math.min(1, guns.hits / guns.shots) : 0) * 100)}%` }),
    update(dt) {
      ways.step(); plane.update(dt); guns.update(dt); if (fall.state !== 'down' || fall.apart) guns.view.object.visible = false; else if (flown) { flown = false; guns.view.object.visible = !p.dead; guns.view.raise?.(); if (p.dead) hud.banner('', '', 0.01) } loot.update(dt); canopies.update(dt)
      for (const c of crates) { const e = c.update(); if (e === 'comes') { ctx.moment('crate-called'); hud.toast('A supply crate is coming down', { tone: 'good', seconds: 3.5 }); ctx.audio.play('wave', { volume: 0.6 }) } if (e === 'opened') ctx.moment('crate-opened') }
      hides(); signs(); noises.update(dt); thumbs.update()
      if (!room.me.out) fell = ctx.time.now
      const z = room.zone, step = phases.filter((t) => ctx.time.now >= t).length
      if (z && z.closing !== closing) { closing = z.closing; if (closing) { ctx.moment('ring-closes', step); noises.siren(z.next); if (!p.dead) hud.banner('The ring is closing', inside(z.next) ? 'You stand in the next one' : `${Math.round(Math.hypot(p.position.x - z.next.x, p.position.z - z.next.z) - z.next.r)} m to go`, 2.4) } }
      if (step !== told) { if (told !== 99 && !p.dead) run.add(num('ringPoints')); told = step }
      if (p.dead) { if (shown) { shown = ''; hud.prompt(null); hud.hold(null) } hud.meter('treat', '', null); treat = 0; return }
      if (fall.state !== 'down') return
      if (p.health < p.maxHealth * 0.25 && !low) { low = true; ctx.moment('nearly-down') } else if (p.health > p.maxHealth * 0.5) low = false
      heals(dt); wades(dt); takes()
    },
  }
  // The rest of an update, piece by piece.

  /** Whether a name may stand there: not over the map, the health or the number of those who are left. */
  function clear(x, y, z) { AT.set(x, y, z).project(ctx.camera); return AT.z < 1 && !(AT.x < -0.5 && (AT.y < -0.72 || AT.y > 0.35)) && !(Math.abs(AT.x) < 0.24 && AT.y > 0.66) }

  /** While somebody sits in the aircraft nobody sees him. */
  function hides() { if (plane.open) for (const s of room.seats) if (!s.me && s.player?.body && !s.player.grounded && s.player.position.y > 160) { s.player.body.object.visible = false; s.player.body.object.position.y = 400 } }
  /** What hangs over the picture and lies on the map. */
  function signs() {
    const at = (room.watched?.player ?? p).position, marks = []
    if (fall.state !== 'down' && !p.dead) for (const q of PLACES) if (clear(q.at[0], land.height(...q.at) + 16, q.at[1])) hud.marker(`place-${q.id}`, { x: q.at[0], y: land.height(...q.at) + 16, z: q.at[1] }, { label: `${q.name} ${Math.round(Math.hypot(q.at[0] - at.x, q.at[1] - at.z))} m`, color: q.worth > 0.7 ? '#f0b54a' : '#e9e7e0', edge: false })
    crates.forEach((c, i) => { if (!c.shows) return; const d = Math.hypot(c.x - at.x, c.z - at.z); marks.push({ x: c.x, z: c.z, kind: 'box', color: manifest.theme.accent, label: 'Supply crate', edge: true }); if (d > 6) hud.marker(`crate-${i}`, { x: c.x, y: c.object.position.y + 2.4, z: c.z }, { label: `Supply crate ${Math.round(d)} m`, color: manifest.theme.accent, edge: false }) })
    if (hud.hasShop) for (const q of island.posts) { marks.push({ x: q.x, z: q.z, kind: 'coin', color: '#e8d27a', label: `${coin.symbol} post` }); if (Math.hypot(q.x - at.x, q.z - at.z) < 30 && fall.state === 'down') hud.marker(`post-${q.x}`, { x: q.x, y: q.y + 3, z: q.z }, { label: `${coin.symbol} post`, color: '#e8d27a', edge: false }) }
    // Nothing in his hands: where the closest gun lies.
    if (fall.state === 'down' && !armed() && !p.dead) {
      if ((looks -= 1) <= 0 || closest?.gone) { looks = 30; closest = null; let d = 70; for (const t of things) { if (t.gone || t.shut || !GUNS[t.what]) continue; const e = Math.hypot(t.x - at.x, t.z - at.z) + Math.abs(t.y - at.y) * 3; if (e < d) { d = e; closest = t } } }
      if (closest) hud.marker('gun', { x: closest.x, y: closest.y + 0.9, z: closest.z }, { label: `${nameOfThing(closest)} ${Math.round(Math.hypot(closest.x - at.x, closest.z - at.z))} m`, color: '#f3f1ea', edge: true })
    }
    const z = room.zone
    map.marks = marks; map.line = z ? `${sidesLeft()} left. ${Math.hypot(at.x - z.next.x, at.z - z.next.z) < z.next.r ? 'You stand in the next ring' : `${Math.round(Math.hypot(at.x - z.next.x, at.z - z.next.z) - z.next.r)} m to the next ring`}` : ''
    map.update(1 / 60)
  }
  /** Bandages take three quiet seconds. Whoever fires or runs stops. */
  function heals(dt) {
    hud.stat('kits', 'Bandages', kits || null)
    if (treat > 0) {
      treat -= dt; p.speedScale = speed() * 0.45; guns.enabled = false
      if (p.sprinting || input.pressed('fire') || input.pressed('jump')) treat = 0
      else if (treat <= 0) { kits--; p.heal(num('kitHealth')); ctx.fx.heal(p.position); ctx.audio.play('pickup', { pitch: 1.3 }); ctx.moment('treated') }
      hud.meter('treat', 'Bandage', treat > 0 ? 1 - treat / TREAT : null, { low: 0 })
      if (treat <= 0) { guns.enabled = true; p.speedScale = speed(); treat = 0 }
    } else if (input.pressed('treat')) { if (!kits) hud.toast('No bandages', { tone: 'bad', seconds: 1.4 }); else if (p.health >= p.maxHealth) hud.toast('You are not hurt', { seconds: 1.4 }); else { treat = TREAT; sound(ctx, 'cloth', { volume: 1 }) } }
  }
  /** The sea slows everybody down and carries nobody away. */
  function wades(dt) {
    const deep = -p.position.y; if (deep < 0.35) { if (wet) { wet = 0; if (treat <= 0) p.speedScale = speed() } return }
    wet = 1; p.speedScale = speed() * (deep > 0.9 ? 0.42 : 0.65)
    if (deep > 1.25) { const { x, z } = p.position, d = Math.hypot(x, z) || 1, k = Math.min(9, (deep - 1.25) * 14); p.velocity.x -= (x / d) * k * dt * 12; p.velocity.z -= (z / d) * k * dt * 12 }
  }
  /** Small things and the first two guns are taken in passing, another gun with E. */
  function takes() {
    const busy = room.seats.some((s) => !s.me && s.down >= 0 && s.player && s.side === room.me.side && s.player.position.distanceTo(p.position) < 2.4)
    const small = loot.near((t, d) => d < 1.5 && !(GUNS[t.what] && carried() >= 2) && usable(t)); if (small) loot.take(small)
    // Rounds for a gun he has are taken in passing as well.
    const same = guns.full < 0.9 && loot.near((t, d) => d < 1.3 && guns.slots.some((s) => s.kind === t.what && gradeOf(s) >= t.grade)); if (same) loot.take(same)
    chosen = busy ? null : loot.near((t) => GUNS[t.what] && carried() >= 2 && usable(t))
    const kiosk = !chosen && post(), text = chosen ? `Take the ${nameOfThing(chosen)}` : kiosk ? `Post: spend ${coin.symbol}` : '', now = text + input.device
    const act = () => { if (chosen) loot.take(chosen); else if (hud.openShop()) ctx.moment('store-opened') }
    if (now !== shown) { shown = now; if (input.touch) hud.hold(text || null, '', act); else hud.prompt(text ? (input.device === 'pad' ? 'X' : 'E') : null, text) }
    if (text && input.take('interact')) act()
  }
}
const placeAt = (q) => PLACES.find((p) => Math.hypot(q.x - p.at[0], q.z - p.at[1]) < p.radius + 8)
const clockOf = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
/** When the four steps of the ring begin, in seconds. The ring itself says it. */
function phasesOf(room) {
  const list = []; let was = ''
  for (let t = 1; t < 1500 && list.length < 4; t++) { const z = room.zoneIn(t * 1000); if (!z) return [60, 120, 180, 240]; const now = `${z.hurt > 0}/${z.next.r}`; if (was && now !== was) list.push(t); was = now }
  return list.length ? list : [60, 120, 180, 240]
}

/** The test player: jumps over a place, takes what it needs, goes with the ring and fights. */
function pilot(ctx, o) {
  const { room, player: p, bot: b } = ctx, { ways } = o.island, far = (q) => Math.hypot(q.x - p.position.x, q.z - p.position.z), way = wideWay(ctx), STEP = p.position.clone()
  // Where to land is his choice and not the course's, so it is made in his own turn (scripts/luck.ts).
  let T = null
  let gun = null, hunt = null, look = 0, near = 0, runs = false, still = 0, seen = 0; const from = { x: 0, z: 0 }; const vain = new Set()
  /** Time to go into the next ring, and then as far as well inside it. Whoever turns round at its edge for a gun outside runs to and fro. */
  const leaves = (z) => {
    const out = far(z.next) - z.next.r * (runs ? 0.72 : 0.86); if (out <= 0) return (runs = false)
    const then = room.zoneIn((ctx.time.now + out / 4.4 + 9) * 1000) ?? z
    return (runs ||= far(then) > then.r * 0.97 || far(z) > z.r * 0.95)
  }
  const goal = () => {
    if ((look -= 1 / 60) > 0 && hunt && !hunt.gone) return hunt
    // What it stands at for a while and cannot take is not worth more of its time.
    if (hunt?.what && far(hunt) < 2.4) { if (++near > 2) { vain.add(hunt); near = 0 } } else near = 0
    look = 1.2; const z = room.zone
    if (z && leaves(z)) return (hunt = ways.near(z.next.x, z.next.z, 12) ?? z.next)
    // In the next ring, or there is time enough to fetch it and walk in.
    const inside = (q) => {
      if (!z) return true
      const out = Math.hypot(q.x - z.next.x, q.z - z.next.z) - z.next.r * 0.86; if (out <= 0) return true
      const then = room.zoneIn((ctx.time.now + (far(q) + out) / 4.4 + 14) * 1000) ?? z
      return Math.hypot(q.x - then.x, q.z - then.z) < then.r * 0.92
    }
    const want = o.loot.things.filter((t) => !t.gone && !t.shut && t.free && !vain.has(t) && o.usable(t) && inside(t) && far(t) < (gun ? 45 : 200) && (GUNS[t.what] ? o.carried() < 2 : gun)).sort((x, y) => far(x) - far(y))[0]
    if (want) return (hunt = want)
    // Of a crate only what it can use. For a third gun it would stand there until the end.
    const crate = o.crates.find((c) => c.landed && c.shows && inside(c) && far(c) < 120), prize = crate?.things.find((t) => !t.gone && !vain.has(t) && o.usable(t) && (!GUNS[t.what] || o.carried() < 2)); if (prize) return (hunt = prize)
    const foes = room.seats.filter((s) => !s.me && s.player && !s.player.dead && !s.out && s.side !== room.me.side && s.player.grounded).sort((x, y) => far(x.player.position) - far(y.player.position))
    return (hunt = foes[0]?.player.position ?? null)
  }
  const fights = trooper(ctx, { guns: o.guns, cover: [], goal, path: () => wideWay(ctx) })
  return () => {
    if (p.dead) return
    if (!T) { const { at } = PLACES[Math.floor(ctx.rng.state % PLACES.length)] ?? PLACES[0]; T = { x: at[0], y: 0, z: at[1] } }
    if (o.fall.state !== 'down') {
      T.y = p.eye.y - 60; b.aimAt(T, 0.2); b.move(0, far(T) > 9 ? 1 : 0)
      const v = o.plane.velocity, past = (T.x - p.position.x) * v.x + (T.z - p.position.z) * v.z < 900
      if (o.fall.state === 'aboard' && past && ctx.time.now % 0.5 < 1 / 60) b.press('jump')
      return
    }
    gun = o.guns.slots.find((s) => GUNS[s.kind] && s.ammo + s.left > 0)
    if (gun && !GUNS[o.guns.kind] && ctx.time.now % 1 < 1 / 60) b.press('next')
    if (p.health < p.maxHealth * 0.6 && o.treat() && ctx.time.now % 1 < 1 / 60) b.press('treat')
    if (gun) { fights(); return }
    // Nothing in his hands: straight to the closest gun.
    const g = goal(); b.hold('fire', Boolean(g) && !g.what && far(g) < 2.4 && ctx.time.now % 0.8 < 0.2); if (!g) { b.move(0, 0); return }
    // Caught on a corner or behind the edge of a roof: over it, or a few steps aside.
    if (ctx.time.now > seen) { still = Math.hypot(p.position.x - from.x, p.position.z - from.z) < 0.35 && far(g) > 1.5 ? still + 1 : 0; from.x = p.position.x; from.z = p.position.z; seen = ctx.time.now + 0.5; if (still) { b.press('jump'); way.again() } }
    if (still > 1 && ctx.time.now % 2 < 0.7) { b.move(still % 2 ? 1 : -1, -0.6); return }
    way.aim(g, 1 / 60); if (!way.dir(null, STEP)) STEP.set(g.x - p.position.x, 0, g.z - p.position.z).normalize()
    b.goTo({ x: p.position.x + STEP.x * 3, z: p.position.z + STEP.z * 3 }); b.hold('sprint', true)
    b.aimAt(STEP.clone().multiplyScalar(6).add(p.eye), 0.12)
  }
}
