import { blockChests, blockCompany, shareWorld } from '@ploot/engine'
import { LANDS } from './land.js'
import { recipes } from './make.js'
import { POINTS } from './points.js'

// Up to six in one world. Everybody digs and builds in the same land, a beacon takes what anybody brings, chests are
// for all, and whoever falls comes back at the camp. The host's screen thinks for the creatures and says which night it
// is. What happens to all goes through ctx.room, see "Together" in the engine guide.

/** Seconds until somebody who fell stands at the camp again, and the share of raw things that stays where he fell. */
const REST = 5, LEFT = 1 / 3
const RAW = ['coal', 'copper', 'iron', 'gold', 'opal']
/** What each person more adds: to the needs of a beacon and to the health of the beast. */
export const MORE = { needs: 0.35, beast: 0.6 }
/** Somebody who comes after so many seconds, or loads his page again, does not begin with bare hands. */
const LATE = { stone_pick: 1, stone_sword: 1, torch: 4, bread: 2 }, SOON = 100

/** Where somebody comes in: around the start, everybody at a place of his own. */
export function campOf(land, seat) {
  const { start, world } = land, a = start.yaw + 2.2 + (seat.n % 6) * 0.75, x = start.at.x + Math.sin(a) * 2.6, z = start.at.z + Math.cos(a) * 2.6
  return world.top(x, z).clone()
}

export function createCrew(ctx, land, g) {
  const { room, hud, fx, audio } = ctx, { world, sky } = land, { bag, drops, beacons, nights, points, hero } = g, later = []
  /** What each person has brought to each beacon. */
  const brought = new Map()
  let most = 1, waits = 0
  /** How many have been here at the same time. In the order of the room, so a beacon needs the same for everybody when somebody brings something. */
  const crowd = room.shared('crowd', (n) => { most = Math.max(most, Math.min(6, n)) })

  const share = shareWorld(ctx, world, {
    reach: ctx.num('reach'), speed: ctx.num('digSpeed') * 2, onDug: hero.dug,
    onLost(name) { if (name) bag.add(name); hud.toast(name ? 'Somebody was quicker' : 'Somebody has it already') },
    onSet(x, y, z, now, was) { if (was === 'chest') chests.broken(x, y, z) },
  })
  const chests = blockChests(ctx, world, {
    bag, drops, loot: (x, y, z) => land.chests.get(`${x},${y},${z}`) ?? null,
    onOpened(x, y, z, from) { const key = `${x},${y},${z}`; if (!land.chests.has(key)) return; g.opened.add(key); if (from.me) { points.add(POINTS.chest, world.center(x, y, z)); ctx.moment('chest') } },
  })
  const company = blockCompany(ctx, world, { look: hero.look })
  sky.share()
  room.comeBack({ after: REST, at: (seat) => campOf(land, seat) })

  // ---- Beacons. The first word in the order of the room fills what is missing, the rest goes back into the bag.
  room.on('bring', (what, from) => {
    const [n, ...counts] = Array.isArray(what) ? what : [], l = LANDS[n], need = l && !beacons.lit.has(l.id) ? beacons.open(l.id) : [], own = brought.get(from.n) ?? {}
    if (!l) return
    let sum = 0
    beacons.needs(l.id).forEach((q, i) => {
      const c = Math.max(0, Math.min(999, Math.floor(counts[i] ?? 0))), took = Math.min(c, need.find((x) => x.name === q.name)?.of ?? 0)
      beacons.give(l.id, q.name, took); sum += took / q.of
      if (from.me && c > took) bag.add(q.name, c - took)
    })
    own[l.id] = (own[l.id] ?? 0) + sum / beacons.needs(l.id).length; brought.set(from.n, own)
    const site = land.sites[l.id]
    if (sum && !beacons.lit.has(l.id)) { fx.ring(site.at, { color: l.color, radius: 3, life: 0.5 }); audio.play('pickup', { at: site.at, volume: 0.8 }); if (!from.me) later.push(() => hud.toast(`${from.name} brought something to the ${l.name.toLowerCase()} beacon`)) }
  })
  /** The host says when a beacon has everything. The fire is lit on every screen, the points come with the next update. */
  const light = room.shared('light', (n) => {
    const l = LANDS[n]
    if (beacons.lit.has(l.id)) return
    beacons.light(l.id)
    const own = Math.min(1, brought.get(room.me.n)?.[l.id] ?? 0), all = beacons.all, to = LANDS.length - beacons.lit.size
    later.push(() => {
      // Half is for everybody, the other half for what somebody brought himself.
      points.add(POINTS.beacon[l.id] * (0.5 + own / 2), land.sites[l.id].at); hero.grow(ctx.num('beaconHealth'))
      ctx.moment('beacon', l.id); if (all) ctx.moment('all-beacons')
      hud.banner(`${l.name} beacon lit`, all ? 'All four. Go back to the camp' : `${to} to go. You all feel stronger`, 4)
    })
  })
  room.on('wake', () => { if (!beacons.all || beacons.lit.has('home')) return; beacons.light('home'); later.push(nights.call) })
  room.on('beaten', (by, who) => { if (who.me) later.push(() => { for (const id of RAW) { const n = Math.floor(bag.count(id) * LEFT); if (n) { bag.take(id, n); drops.toss(id, n) } } }) })

  // ---- Somebody comes late. He gets the world as it is now, not how it came to be.
  room.carry((w) => {
    w.u8(most); share.save(w); sky.save(w); chests.save(w); drops.save(w); beacons.save(w); nights.save(w); nights.herd.save(w); g.farm.save(w); w.u8(g.animals.tame ? 1 : 0)
  }, (r) => {
    most = r.u8(); share.load(r); sky.load(r); chests.load(r); drops.load(r); beacons.load(r); nights.load(r); nights.herd.load(r); g.farm.load(r); g.animals.tame = r.u8() === 1
    // The fires have made everybody stronger, so him too.
    for (const l of LANDS) if (beacons.lit.has(l.id)) hero.grow(ctx.num('beaconHealth'))
    later.length = 0; for (const key of land.chests.keys()) if (chests.used(...key.split(',').map(Number))) g.opened.add(key)
    if (ctx.time.now > SOON) for (const [id, n] of Object.entries(LATE)) bag.add(id, n)
  })

  return {
    share, chests, company, later,
    /** The most who have been here at the same time. The host counts, so the needs are the same everywhere. */
    get most() { return most },
    /** Brings what a beacon still needs. False when there is nothing in the bag for it. */
    bring(id) {
      const open = beacons.open(id), counts = beacons.needs(id).map((n) => Math.min(bag.count(n.name), open.find((o) => o.name === n.name)?.of ?? 0))
      if (!counts.some(Boolean)) return false
      beacons.needs(id).forEach((n, i) => bag.take(n.name, counts[i])); room.send('bring', [LANDS.findIndex((l) => l.id === id), ...counts])
      return true
    },
    wake: () => room.send('wake', 1),
    update(dt) {
      for (const fn of later.splice(0)) fn()
      company.own(bag.held, ctx.input.down('fire') && !hero.p.dead)
      if (!room.host) return
      if ((waits -= dt) > 0) return
      waits = 0.25
      const here = room.seats.filter((s) => !s.gone).length
      if (here > most) { waits = 1; crowd(here) }
      const full = LANDS.findIndex((l) => !beacons.lit.has(l.id) && !beacons.open(l.id).length)
      if (full >= 0) { waits = 1; light(full) }
    },
  }
}
/** With others a chest is worth making: everybody can put things in. */
export const crewRecipes = (all) => [...recipes, ...all.filter((r) => r.make === 'chest')]
