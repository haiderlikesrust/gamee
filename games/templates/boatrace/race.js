import { ARCH, clamp } from '@ploot/engine'
import { slipstream, touch } from './contact.js'
import { character, drive, plan } from './drivers.js'
import { SECTOR } from './points.js'

// The rules of a race: grid, lights, buoys in their order, laps, places, the wrong way, the finish and who was how good.
// No picture and no sound in here: whoever shows something listens with on(). The same numbers on every screen.

/** Seconds from the first lamp to green, seconds between two lamps, and how near to green the gas has to be pressed for a perfect start (before, after). */
export const LIGHTS = 3, LAMP = 0.5, LAMPS = 5, SHARP = [0.15, 0.3]
/** Seconds that the others get after the first, or this share of his time when that is more. */
export const LATE = 45, SHARE = 0.25
/** Metres a second into a rail above which a sector is not clean any more. */
export const DIRTY = 1.5
/** Metres that the middle of a boat may be outside a buoy and still count as between them, and how many missed pairs in a row bring it back. */
export const MISS = { over: 1.2, back: 2 }
/** How the computers drive: slowest and fastest of the field, as a share of what the boat can do. */
export const LEVELS = { easy: [0.72, 0.83], normal: [0.8, 0.92], hard: [0.9, 0.985] }
/** Alone nobody should drive alone: the computers beside the player in the order wait a little or hurry a little. wait, hurry: share of the skill for those one or two places ahead of him or behind him, far: for the rest, reach: metres at which all of it counts, most: nobody gets better than this, change: how much of it in a second. */
/** Being put back: seconds until it is dark, seconds until one sees again, and how long before it one is told. */
export const BACK = { out: 0.25, in: 0.4, warn: 1 }
/** What nobody can do, whatever his screen says: a race in less than this share of the best flying laps and the seconds that standing on the grid costs, and metres a second on the way. The best computer needs 1.05 of it. */
const TOO = { fast: 0.95, start: 2, far: 58, jump: 200 }
export const COMPANY = { wait: 0.085, hurry: 0.13, far: 0.045, reach: 75, most: 0.985, change: 0.012 }

const wrap = (d, l) => { d %= l; return d < -l / 2 ? d + l : d > l / 2 ? d - l : d }

/** Who stands where: the seats in the order of the grid. Alone the player gets a place near the back, with others it is drawn. */
export function gridOrder(ctx, seats) {
  const list = [...seats]; if (ctx.room.together) { ctx.rng.shuffle(list); return list }
  const at = list.findIndex((s) => s.me), me = at < 0 ? null : list.splice(at, 1)[0]; ctx.rng.shuffle(list); if (me) list.splice(Math.min(list.length, 5), 0, me); return list
}

/**
 * course: boatCourse. laps: how many. level: easy, normal or hard, or 0, 1, 2. before: seconds of peace before the first lamp.
 * Make it in startRun, add() every boat in the order of the grid, and call step(dt) in update.
 */
export function createRace(ctx, { course, laps = 2, level = 'normal', before = 0 } = {}) {
  const { room } = ctx, L = course.length, G = course.gates.length, GAP = L / G, ALL = laps * G
  const cars = [], order = [], crafts = [], ears = {}, waits = [], out = [0, 0, 0, 0], from = room.together ? 0 : ctx.time.now, green = from + before + LIGHTS
  let map = null, dark = 0, going = 0, soon = false, lamp = 0, go = false, over = false, left = null, first = 0, own = null
  const tell = (name, ...a) => { if (!room.quiet) for (const f of ears[name] ?? []) f(...a) }
  const total = (c) => c.lap * G + c.gate, measure = (e) => wrap(e.craft.spot.s - total(e.craft) * GAP, L)

  const race = {
    laps, course, cars, green,
    get plan() { return map }, get own() { return own },
    /** Seconds since green, below 0 before. */ get t() { return ctx.time.now - green },
    get state() { return over || own?.time ? 'done' : go ? 'race' : ctx.time.now < from + before ? 'grid' : 'lights' },
    /** Red lamps that are lit, 0 to 5. When they go out it is green. */ get lights() { return lamp },
    get over() { return over },
    /** Seconds that are left for those who are still driving, or null. */ get left() { return left },
    get wrong() { return !!own?.wrong },
    /** 0 to 1: how dark the picture is while the own boat is put back. */ get dark() { return dark },
    /** It will be put back within a second, unless it gets away. */ get soon() { return soon },
    /** True when a Back button helps. */ get lost() { return !!own && go && !own.time && (own.craft.stuck > 1 || own.craft.off > 1 || own.wrong) },
    on(name, fn) { (ears[name] ??= []).push(fn); return race },

    /** place 0 is pole. Puts the boat on the grid with its engine held. */
    add(craft, seat, place = cars.length) {
      const g = course.grid(place); craft.reset(g.s, g.side, 0); craft.ghost = 0; craft.enabled = false; craft.lap = craft.gate = 0
      map ??= plan(course, 'boat', craft.tune, ARCH)
      // Drawn for everybody, also for people: whoever leaves is driven on by a computer, on any screen.
      const [a, b] = LEVELS[level] ?? Object.values(LEVELS)[level] ?? LEVELS.normal, way = ctx.rng.int(0, 4), who = character(ctx.rng, way, a + (b - a) * ctx.rng.next(), L, laps + 1)
      const e = { craft, seat, n: cars.length, me: !!seat.me, grid: place, place: place + 1, way: g.s - L, was: g.s - L, time: 0, laps: [], best: 0, last: 0, since: 0, wrong: false, against: 0, pressed: null, gas: false, started: false, felt: -9, hard: 0, who, gap: 0, behind: 0, marks: [], /** When the sector began, how many are behind him, and whether something went wrong in this one. */ part: { from: 0, n: 0, dirty: false }, /** A computer has another name than its seat. */ title: '', far: 0, known: 0, doubt: false, /** Pairs of buoys missed in a row, and since the start. */ missed: 0, misses: 0,
        get name() { return (seat.bot && e.title) || seat.name }, get bot() { return !!seat.bot }, get done() { return !!e.time }, get lap() { return Math.min(laps, craft.lap + 1) } }
      cars.push(e); order.push(e); crafts.push(craft); if (e.me) { own = e; craft.guide = map }
      craft.way = e.way; craft.onKnock = (s, nx, nz, at) => { const now = ctx.time.now; if (s > DIRTY && craft.scrape === 0.25) e.part.dirty = true; if (now < e.felt + 0.18 && s < e.hard * 1.5) return; e.felt = now; e.hard = s; tell('knock', e, s, nx, nz, at) }; craft.onBack = () => { e.part.dirty = true; tell('back', e) }; if (e.me) craft.leave = () => { if (!going) { going = BACK.out; tell('leave', e) } }
      return e
    },
    of(craft) { return cars.find((e) => e.craft === craft) ?? null },
    /** Metres since the start line, below 0 on the grid. */
    progress(craft) { return race.of(craft)?.way ?? 0 },
    /** All boats, the first one first. The same list every time. */
    order: () => order,

    /** What the person here presses. Before green it only revs the engine, after the finish a computer drives on. */
    command(gas, brake, turn, hand = 0) { if (own && !own.time && !over) own.craft.command(gas, brake, turn, hand) },
    /** The R key and the Back button. */
    back() { if (!own || own.time || over || !go || own.craft.ghost > 0.5 || going) return false; own.craft.leave(); return true },

    step(dt) {
      const now = ctx.time.now
      lights(now)
      // Whoever takes a boat over right after green may only know it from before, still held on the grid.
      for (const e of cars) { const c = e.craft; c.mine = room.mine(e.seat); if (go && c.mine && !c.enabled) c.go() }
      for (let i = 0; i < crafts.length; i++) for (let j = i + 1; j < crafts.length; j++) {
        const a = crafts[i], b = crafts[j]; if (!a.mine && !b.mine) continue
        if (touch(a, b, a.mine, b.mine) > 0) { if (a.mine) a.pose(); if (b.mine) b.pose() }
      }
      leave(dt)
      for (const e of cars) follow(e, now, dt)
      for (let i = waits.length - 1; i >= 0; i--) if (came(waits[i].e, waits[i].time) || now > waits[i].until) waits.splice(i, 1)
      places(); clock(now)
      for (const e of cars) if (e.craft.mine) { slipstream(e.craft, crafts); if (e.bot || e.time || over) steer(e) }
    },
    /** One line for each boat, the first one first. about: still on its way, the time is what it would need. */
    get results() { return results() },
  }

  /** The own boat goes back on the course while it is dark. */
  function leave(dt) {
    const c = own?.craft; if (!c) return
    soon = go && !own.time && !going && c.enabled && (c.off > 4 - BACK.warn || c.roofed > 2 - BACK.warn || c.stuck > 2.6 - BACK.warn)
    if (!going) { dark = Math.max(0, dark - dt / BACK.in); return }
    going = Math.max(0, going - dt); dark = 1 - going / BACK.out; if (!going) { dark = 1; c.back() }
  }

  /** Back to the last buoys it was at. The person here sees it get dark first. */
  function bring(e) { const c = e.craft; if (c.lane !== null) return; const t = total(c); c.lane = t ? ((t * GAP) % L) + 6 : L - 26; e.was = t ? 6 : -26; e.part.dirty = true; if (c.leave) c.leave(); else c.back() }

  /** Before the light everybody plays with the gas in his own way, and in the last second all of them hold it. */
  const blip = (e, t) => { if (t > -1) return 0.5 + 0.12 * ((e.n * 5) % 4) / 3 + 0.35 * clamp(1 + t) + 0.05 * Math.sin(t * 19 + e.n * 2); if (t < -LIGHTS - 0.6) return 0; const beat = 0.62 + 0.07 * ((e.n * 3) % 5), u = (((t / beat + e.n * 0.37) % 1) + 1) % 1; return u < 0.34 ? (0.45 + 0.05 * ((e.n * 7) % 5)) * Math.sin((u / 0.34) * Math.PI) : 0 }

  /** A computer at the wheel. After the finish everybody rolls on calmly. */
  function steer(e) {
    const c = e.craft; if (!go) { c.command(blip(e, now() - green), 0, 0, 0); return } company(e); drive(c, map, e.who, crafts, out)
    if ((e.time || over) && c.speed > 40) { out[0] = 0; out[1] = Math.max(out[1], 0.12) } else if (e.time || over) out[0] = Math.min(out[0], 0.5)
    c.command(out[0], out[1], out[2], out[3])
  }

  /** Slowly, so that nobody sees it: a tenth of the way takes seconds. With other people everybody drives as he was drawn. */
  function company(e) {
    const w = e.who; w.own ??= w.skill; if (room.together || !own || e === own) return
    const near = Math.abs(e.place - own.place) > 2 ? COMPANY.far : e.place < own.place ? COMPANY.wait : COMPANY.hurry, want = own.time || !go ? 0 : -clamp((e.way - own.way) / COMPANY.reach, -1, 1) * near
    w.help = (w.help ?? 0) + clamp(want - (w.help ?? 0), -COMPANY.change / 60, COMPANY.change / 60); w.skill = Math.min(Math.max(w.own, COMPANY.most), w.own * (1 + w.help))
  }

  function lights(now) {
    const t = now - green, n = t >= 0 || t < -LIGHTS - 1e-6 ? 0 : Math.min(LAMPS, Math.floor((t + LIGHTS) / LAMP + 1e-6) + 1)
    if (n !== lamp) { lamp = n; if (n) tell('light', n) }
    if (!go && t >= 0) { go = true; for (const e of cars) if (!e.craft.enabled && total(e.craft) === 0) e.craft.go(e.bot && e.who.nerve > 0.7); tell('green') }
    // How well the person here has met the light.
    const e = own; if (!e || e.started) return
    const on = e.craft.raw[0] > 0.3; if (on && !e.gas) e.pressed = t; e.gas = on
    if (go && on) { e.started = true; const sharp = e.pressed >= -SHARP[0] && e.pressed <= SHARP[1]; if (sharp) e.craft.launch = 0; tell('start', e, sharp) }
  }

  const now = () => ctx.time.now
  /** Metres, gates and laps of one boat. Whoever drives it counts its gates, the others hear lap and gate with its place. */
  function follow(e, now, dt) {
    const c = e.craft, mine = c.mine; let d = measure(e)
    // Whoever cuts across the water comes out far ahead without having been at the buoys: back to the last ones.
    if (go && mine && !e.time && c.lane === null && d >= GAP + 60 && d < L / 2 && !(c.ghost > 0)) { bring(e); return }
    if (go && mine && !e.time && c.lane === null && d >= GAP && e.was < GAP && d < GAP + 60) {
      const at = now - green - (dt * (d - GAP)) / Math.max(0.01, d - e.was), k = c.gate, g = course.gates[k]
      if (Math.abs(c.spot.side) > g.half + MISS.over) { e.misses++; e.part.dirty = true; if (++e.missed >= MISS.back) { e.missed = 0; tell('miss', e, k, MISS.back); bring(e); return } c.miss(); tell('miss', e, k, 1) } else e.missed = 0
      if (++c.gate === G) { c.gate = 0; c.lap++ }
      d -= GAP; tell('gate', e, k, at); if (e.me && c.gate % SECTOR === 0) { const p = e.part, t = at - p.from, clean = !p.dirty; p.from = at; p.dirty = false; tell('sector', e, p.n++, t, clean) } if (!c.gate) lapped(e, c.lap, at)
    } else if (!mine && c.lap > e.laps.length && !e.time) lapped(e, c.lap, now - green)
    // A boat of somebody else is seen a moment late (net.js): for the places it is as far as it really is.
    const before = e.way; e.was = d; e.way = c.way = total(c) * GAP + d + (c.late ?? 0) * Math.max(0, c.speed); mark(e, before, now, dt)
    // Whoever is suddenly far ahead of where any boat could be has not driven there. A moment to get to know him first, and after he was driven here.
    // What he drove while nothing came from him, or while this window stood still, is not a jump.
    const gone = now - (e.asked ?? now), unseen = (c.hush ?? 0) + (gone > 0.4 ? gone : 0); e.asked = now; c.hush = 0
    // After this window itself stood still, the others glide here from where they were last seen, perhaps past another part of the course: get to know them again.
    if (mine || room.quiet || !go || gone > 1.5) e.known = e.far = 0; else if ((e.known += dt) > 3) { e.far = Math.max(Math.min(0, e.far + TOO.far * dt) - TOO.far * unseen, e.far + e.way - before - TOO.far * (dt + unseen)); if (e.far > TOO.jump) e.doubt = true }
    if (!e.me) return
    const v = c.velocity, o = c.spot, along = v.x * Math.sin(o.yaw) + v.z * Math.cos(o.yaw); e.against = along < -4 && go ? e.against + dt : 0
    const w = !e.time && (e.against > 1.1 || (e.wrong && along < 1)); if (w !== e.wrong) { e.wrong = w; tell('wrong', w) }
  }
  /** When it was where, every 20 metres: so the gap to the one ahead is the time since he was at this very place. */
  function mark(e, before, now, dt) { const a = Math.floor(before / 20), b = Math.floor(e.way / 20); if (b < 0 || b <= a) return; const v = Math.max(1, e.way - before); if (v > 60) { e.marks.length = 0; return } for (let k = Math.max(0, a + 1); k <= b; k++) e.marks[k] = now - green - (dt * (e.way - k * 20)) / v }
  function lapped(e, n, at) {
    if (e.laps.length >= laps) return
    const t = at - e.since, best = !e.best || t < e.best; e.since = at; e.last = t; e.laps.push(t); if (best) e.best = t
    if (n < laps) tell('lap', e, n, t, best); else if (e.craft.mine) room.send('home', at, { as: e.seat, now: true })
  }
  /** Nobody is believed that he is home before all his gates were seen here, or in a time that no boat can do. */
  const fair = (e, time) => typeof time === 'number' && Number.isFinite(time) && !e.doubt && total(e.craft) >= ALL - 2 && time >= TOO.fast * laps * map.time + TOO.start && time <= race.t + 2
  // His last metres are seen a moment later than his word is heard, so it waits a little.
  room.on('home', (time, seat) => { const e = cars.find((q) => q.seat === seat); if (!e || e.time || typeof time !== 'number' || !(time > 0) || waits.some((w) => w.e === e)) return; if (!came(e, time)) waits.push({ e, time, until: now() + 8 }) })
  function came(e, time) {
    if (e.time) return true; if (!e.craft.mine && !fair(e, time)) return false
    e.time = time; e.craft.guide = null; if (e.bot) e.seat.came = time; if (!first || time < first) first = time
    if (e.laps.length < laps) { e.last = time - e.since; e.laps.push(e.last); if (!e.best || e.last < e.best) e.best = e.last }
    // The last lap is a lap too: coins for a lap and for a best lap count it, also when there is only one.
    tell('lap', e, laps, e.last, e.laps.every((t, i) => i === e.laps.length - 1 || t > e.last)); places(); tell('home', e, time, e.place); return true
  }

  function places() {
    order.sort((a, b) => (a.time || b.time ? (a.time || 1e9) - (b.time || 1e9) : b.way - a.way) || a.n - b.n)
    for (let i = 0; i < order.length; i++) {
      const e = order[i], was = e.place, p = order[i - 1]; e.gap = p ? apart(p, e) : 0; if (p) p.behind = e.gap; if (i === order.length - 1) e.behind = 0
      if (was !== i + 1) { e.place = i + 1; if (go && ctx.time.now > green + 1) tell('place', e, i + 1, was) }
    }
  }
  /** Seconds between two boats, the first one ahead. */
  const apart = (a, b) => { if (a.time && b.time) return b.time - a.time; const k = Math.floor(b.way / 20), at = k > 0 ? a.marks[k] : undefined, was = b.marks[k]; return at !== undefined && was !== undefined && was >= at ? was - at : Math.max(0, a.way - b.way) / Math.max(12, b.craft.speed) }

  /** With others it runs from the first person who is home. Alone from the moment when only the player is still on his way, and a slow race gives more. */
  function clock(now) {
    if (over) return
    const still = cars.filter((e) => !e.time); let end = 0
    if (!still.length) { over = true; left = null; tell('over'); return }
    if (room.together) { for (const e of cars) if (e.time && !e.bot && (!end || e.time + Math.max(LATE, e.time * SHARE) < end)) end = e.time + Math.max(LATE, e.time * SHARE) }
    else if (still.length === 1 && still[0].me && cars.length > 1) { for (const e of cars) end = Math.max(end, e.time); end += Math.max(LATE, first * SHARE) }
    if (!end) { left = null; return }
    const was = left; left = Math.max(0, end - (now - green)); if (was === null) tell('late', left); if (!left) { over = true; tell('over') }
  }

  function results() {
    const rows = order.map((e) => {
      const about = !e.time, togo = Math.max(0, laps * L - e.way) / L, out = about && over
      return { place: e.place, name: e.name, me: e.me, bot: e.bot, seat: e.seat, about, out, time: e.time || (out ? null : Math.max(0, race.t) + (togo * map.time) / (e.bot ? e.who.skill : 0.8)), best: e.best || null, lap: Math.min(laps, e.craft.lap), laps: e.laps, behind: null }
    })
    // What is only worked out may not contradict the places.
    for (let i = 1; i < rows.length; i++) if (rows[i].about && rows[i].time !== null && rows[i - 1].time !== null) rows[i].time = Math.max(rows[i].time, rows[i - 1].time + 0.1)
    for (const r of rows) if (r.time !== null && rows[0].time !== null) r.behind = r.time - rows[0].time
    return rows
  }
  /** What the engine asks before it counts somebody's time. */
  room.arrived = (seat, time) => { const e = cars.find((q) => q.seat === seat); return !!e && fair(e, time) }
  return race
}
