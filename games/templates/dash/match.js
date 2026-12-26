import { clamp, damp, Rng } from '@ploot/engine'
import { createCourse } from './course.js'
import { LANE, laneX } from './lanes.js'
import { figure, mind, podium, POSE, STILL } from './others.js'

// Everything a match with other people adds. Alone none of this runs. All run over the same roofs, laid from the same dice, and
// everybody has fuses, power-ups and a drone of his own on them. room.as says what is played:
//   race   first at the goal. Twelve fuses make a runner faster for a moment, and whoever the drone catches loses time
//   last   the lead on the drone comes back slower and slower, until nobody can hold it. The last one it catches wins
//   fight  most points when the time is up. Being caught costs time and the row of fuses

const ORDINAL = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th']
/** When the first one is through the goal, the others have this long. It is a rule of the program that leads the match. */
const REST = 45
/** Seconds a match takes when its creator has set no time: until the drone gets everybody, or for points. */
const LENGTH = 150
/** A rush: so many fuses, so much faster, for so many seconds. */
const RUSH = { fuses: 12, speed: 0.2, seconds: 2.6 }
const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`

let live = null
/** Once, before the first match. */
export function prepare(ctx) { ctx.room.look.mind = (me) => mind(ctx, me, (way) => live?.plain(way) ?? null, live.rules) }

/** In startRun, before the course is laid. o: { stats, kinds, again(z): lays the course for somebody at z, standing: a card stand closes the left lane } */
export function createMatch(ctx, o) {
  const { room, hud, num } = ctx, { stats } = o, kind = room.as === 'race' ? 'race' : room.as === 'last' ? 'last' : 'points', late = room.quiet
  const metres = kind === 'race' ? num('raceMetres') : 0, homes = new Map(), points = {}
  let seed = 1, runner = null, course = null, place = 0, best = 99, until = 0, home = 0, charge = 0, rushT = 0, draft = 0, said = {}, placed = false, waited = 0, sent = 0, held = false, hurried = false

  room.fill(Math.min(room.most, 6))
  // Three beside each other and the next ones right behind, by lot.
  const lanes = o.standing ? [0, 1] : [0, 1, -1], starts = [0, -2.2, -4.4, -6.6].flatMap((z) => lanes.map((l) => ({ at: [laneX(l), 0, z], turn: 0 }))).slice(0, 8)
  const start = room.starts(starts), shift = ctx.rng.int(0, 7)
  // The drone is the end of a match for the last one, and a ring on the ground would be a second one.
  if (kind === 'last') room.ground(0, 0, Infinity)
  if (kind === 'points') room.lasting(LENGTH / 60)
  room.body((seat) => figure(ctx, seat, () => runner))

  // ---- The drone gets everybody ----------------------------------------------------------
  const whole = room.settingMinutes * 60 || LENGTH
  /** Share of the lead that comes back in a second, at this time of the match. After 60% of it the lead shrinks by itself, and somebody without a mistake is caught at its end. */
  const regain = (t) => { const x = t / whole; return x < 0.6 ? num('leadPerSecond') * (1 - x / 0.6) : -((x - 0.6) * 12.5 * num('leadFull')) / whole }

  // ---- Places -------------------------------------------------------------------------------
  const others = () => room.seats.filter((s) => !s.me && !s.gone && s.player)
  const people = () => room.seats.some((s) => !s.me && !s.bot && !s.gone), sided = () => ['equal', 'uneven'].includes(room.format?.sides.as)
  const metresOf = (s) => (s.me ? runner : s.player)?.position.z ?? 0
  const worth = (s) => (kind === 'points' ? -s.score : homes.get(s.n) ?? 1e6 - metresOf(s)), inIt = () => room.seats.filter((s) => s.me || (!s.gone && s.player))
  /** Two in the same moment share a place, here as in the table at the end. */
  const mine = () => 1 + inIt().filter((s) => worth(s) < worth(room.me)).length

  // Somebody who says that he has arrived has to have come along the way, and not in no time. last is the newest place that was
  // heard of him, also while this tab was hidden. Of what was before he came, somebody who is late has heard no places.
  const able = (seat, time) => seat.me || (time > goalOf().z / (num('fullSpeed') * 2) && ((late && seat.heard < 0) || seat.last.z > goalOf().z * 0.6))
  if (kind === 'race') room.arrived = able

  // Whoever moves somebody says when he is through the goal, so the times are right on every screen.
  room.on('home', (time, seat) => {
    if (homes.has(seat.n) || kind !== 'race' || !able(seat, time)) return
    homes.set(seat.n, time)
    if (seat.bot) seat.came = time; else until ||= ctx.time.now + REST
    if (seat.me) finish(time)
  })
  function finish(time) {
    home = 0.01; runner.home = podium(goalOf(), room.me); rushT = 0
    // Said at once, because a tab that is hidden now would not come to it later.
    place = mine()
    const alone = !people() && !sided()
    ctx.run.add(num('missionPoints') * Math.max(1, 6 - place))
    ctx.run.end({ title: alone ? (place === 1 ? 'You won the race' : `You finished ${ORDINAL[place - 1]}`) : undefined, time })
    // Somebody who came in just before may not have been heard yet.
    ctx.time.after(0.6, () => {
      place = mine()
      hud.banner(`${ORDINAL[place - 1]} place`, clock(time), 2.4); ctx.audio.play(place <= 3 ? 'win' : 'wave')
    })
  }

  /** He was through the goal already, and has loaded the page again since then. */
  function back() {
    const { z } = goalOf(), at = podium(goalOf(), room.me)
    placed = true; o.again(z); runner.course = course(); runner.teleport([at.x, 0, at.z], 0); finish(homes.get(room.me.n))
  }

  // ---- Computers ------------------------------------------------------------------------------
  const skill = (seat) => ((((seat.n + shift) * 5) % 8) + 0.5) / 8, states = new Map()
  /** A computer goes on with the points its seat has: this browser may have begun to lead just now, or the person on it has left. */
  function of({ seat: s, position }) {
    let r = states.get(s.n)
    if (!r) { states.set(s.n, (r = { lead: num('leadFull'), rush: 6 + s.n, far: Math.max(0, position.z) })); points[s.n] = room.state.points?.[s.n] ?? s.points }
    return r
  }
  const forget = () => { for (const s of room.seats) if (!room.host || !s.bot) { states.delete(s.n); delete points[s.n] } }
  const rules = {
    skill,
    /** Nobody stumbles much in the first half minute, so nobody has to watch from the start. */
    slips: (seat) => (0.075 - skill(seat) * 0.055) * clamp(0.15 + ctx.time.now / 45),
    /** They take a rush now and then as well, and one that is alone in front does not. */
    hurry(me) { const r = of(me), z = me.position.z; return (kind === 'race' ? pull(z) * (1 - clamp((z - first() - 25) / 120) * 0.2) : 1) * (r.rush < RUSH.seconds && z - first() < 25 ? 1 + RUSH.speed : 1) },
    trips(me) {
      const r = of(me); r.lead -= num('tripCost')
      if (r.lead > 0) return false
      r.lead = num('leadFull')
      if (kind !== 'last') return true
      me.hurt(1000); return false
    },
    step(me, dt) {
      const r = of(me), { z } = me.position, s = me.seat, end = goalOf()
      r.lead = Math.min(num('leadFull'), r.lead + (kind === 'last' ? regain(ctx.time.now) + 0.5 : num('leadPerSecond')) * dt); if (r.lead <= 0 && kind === 'last') me.hurt(1000)
      r.rush -= dt; if (r.rush < 0) r.rush = 13 - skill(s) * 4
      if (end && z > end.z && !homes.has(s.n)) room.send('home', ctx.time.now, { as: s, now: true })
      // In the last second they earn nothing, so that every screen has heard their points before the end.
      if (kind === 'points' && !(room.length && room.length - ctx.time.now < 1.2)) { points[s.n] += Math.max(0, z - r.far) * (num('metrePoints') + num('fusePoints') * (0.22 + skill(s) * 0.12)) * Math.min(num('multiplierMax'), 1 + z / 900); r.far = Math.max(r.far, z) }
    },
  }
  /** How far the first person is. */
  const first = () => Math.max(...room.seats.filter((s) => !s.bot && !s.gone).map(metresOf))
  /** Whoever is far behind the first one runs a little faster, so a race stays one. */
  function pull(z) { let far = 0; for (const s of room.seats) if (!s.gone && !homes.has(s.n)) far = Math.max(far, metresOf(s) - z); return 1 + clamp((far - 20) / 110) * 0.12 }
  let goal = null
  /** Where the goal is, known from the start. A house is never cut off, so it is about raceMetres away. */
  function goalOf() { if (!metres) return null; if (!goal) { const c = plain([]); while (!c.end) c.step(c.z); goal = c.end } return goal }
  /** The course as plain data. Every computer has its own, because each is at another place of it. */
  const plain = (way) => createCourse({ rng: new Rng(seed), num, way, kinds: o.kinds, goal: metres })

  /** Somebody who comes late begins where the computer was that has played for him, or beside the last one of the others. */
  function enters(at) {
    placed = true
    if (at.z < 25 || home) return
    o.again(at.z); runner.course = course(); runner.lane = Math.round(clamp(-at.x / LANE, -1, 1)); runner.warmUp = 0.1; runner.teleport([laneX(runner.lane), 0, at.z], 0); runner.rise(); course().clear(at.z - 2, at.z + 45); runner.safe = 2.5
  }

  const match = live = {
    kind, metres, start, rules, plain,
    seed(n) { seed = n; return n },
    /** r: the runner here. now(): the course on this screen. */
    begins(r, now) {
      runner = r; course = now
      r.position.set(...start.at); r.lane = Math.round(clamp(-r.position.x / LANE, -1, 1)); r.snap()
      r.onPlaced = enters
      if (kind !== 'last') r.stays = () => { held = true; charge = 0; if (!runner.lost) hud.toast('The drone holds you', { tone: 'bad', seconds: 1.6 }); return true }
      const tell = r.tell
      r.tell = (what, info) => { if (what === 'mistake') { room.hands.acts = (room.hands.acts + 1) & 7; charge = 0; stats.mistakes++ } return tell(what, info) }
      ctx.time.after(0.02, () => hud.banner(...{ race: ['Go', `${Math.round(goalOf()?.z ?? 0)} m to the goal`], last: ['Run', 'The last one the drone gets wins'], points: ['Run', 'Most points when the time is up'] }[kind], 1.8))
    },
    /** In the last moment nobody earns, so that every screen has heard the points of all before the end. */
    get closed() { return kind === 'points' && room.length > 0 && room.length - ctx.time.now < 0.6 },
    /** A fuse was taken. */
    fuse(f) {
      // Fuses hold the lead, but less and less, or somebody very good would never be caught.
      if (kind === 'last') { runner.gain((f.cell ? 0.014 : 0.006) * clamp((1.05 - ctx.time.now / whole) / 0.45)); return }
      if (kind !== 'race' || rushT > 0 || home) return
      charge += f.cell ? 2 : 1
      if (charge < RUSH.fuses) return
      charge = 0; rushT = RUSH.seconds; stats.rushes++; ctx.audio.play('boost', { volume: 0.7 }); ctx.fx.tint('#ffb45c', 0.16, 0.5)
      if (!said.rush) { said.rush = true; hud.toast(`${RUSH.fuses} fuses: you are faster now`, { seconds: 2 }) }
    },
    /** Through the goal. */
    get home() { return home > 0 },
    /** Whom this screen shows while its own runner is out, or null. */
    get seen() { return runner?.dead ? room.watched?.player ?? null : null },
    update(dt) {
      const p = runner.position, t = ctx.time.now
      forget()
      if (!home && homes.has(room.me.n)) back()
      if (late && !placed && (waited += dt) > 1.5) { const l = others().filter((s) => !s.out && !homes.has(s.n) && metresOf(s) > 0).sort((a, b) => metresOf(a) - metresOf(b))[0]; if (l) enters(l.player.position); else placed = true }
      const h = room.hands, { name } = runner.mover
      h.raise = runner.down || (home && name === 'cheer') ? POSE.still : runner.jetting ? POSE.jet : runner.wall ? POSE.wall : POSE.run; h.act = home ? STILL.happy : STILL.caught; h.slide = name === 'slide' ? 1 : 0
      if (held && !runner.down) { held = false; course().clear(p.z - 2, p.z + 18); runner.safe = 1.5 }
      if (kind === 'race' && !home && course().end && p.z > course().end.z && !runner.down) room.send('home', t, { now: true })
      if (home) home += dt
      if (kind === 'last') {
        runner.back = regain(t)
        if (!hurried && t > whole * 0.6) { hurried = true; hud.banner('No more escape', 'Your lead shrinks. Fuses hold it a little', 2.6); ctx.audio.play('horn', { volume: 0.4 }) }
      }
      if (kind === 'race') {
        rushT = Math.max(0, rushT - dt)
        // Close behind somebody there is less wind.
        const behind = !home && others().some((s) => { const q = s.player.position, d = q.z - p.z; return d > 1 && d < 9 && Math.abs(q.x - p.x) < 1.2 && Math.abs(q.y - p.y) < 2 })
        draft = damp(draft, behind ? 1 : 0, 2, dt)
        if (draft > 0.7 && t > 9 && !said.draft) { said.draft = true; hud.toast('Less wind right behind somebody', { seconds: 2 }) }
        runner.rush = damp(runner.rush, pull(p.z) * (1 + draft * 0.05) * (rushT > 0 ? 1 + RUSH.speed : 1), 5, dt)
        hud.meter('rush', rushT > 0 ? 'Rush' : 'Fuses', home ? null : rushT > 0 ? rushT / RUSH.seconds : charge / RUSH.fuses, { icon: 'bolt', color: '#ffb45c', low: 0 })
      }
      if (kind === 'points') { if (room.host && (sent -= dt) <= 0) { sent = 0.5; room.state.points = Object.fromEntries(Object.entries(points).map(([n, v]) => [n, Math.round(v)])) } for (const s of room.seats) if (s.bot) s.points = room.state.points?.[s.n] ?? s.points }
      show()
    },
    facts() {
      const far = `${Math.max(0, Math.floor(runner.position.z))} m`
      return kind === 'race' ? { ...(homes.has(room.me.n) ? { Time: clock(homes.get(room.me.n)) } : { Way: far }), Mistakes: stats.mistakes, Rushes: stats.rushes } : { Distance: far, Mistakes: stats.mistakes, Fuses: stats.fuses }
    },
  }

  // ---- What the screen says -----------------------------------------------------------------------
  function show() {
    if (kind === 'last') return
    const small = ctx.input.touch, all = inIt().length, now = mine()
    if (now !== place && !home) { if (ctx.time.now > 2 && now < place && now < best) ctx.audio.play('pickup', { pitch: 1.15, volume: 0.6 }); if (ctx.time.now > 2) best = Math.min(best, now); place = now }
    if (!small || kind === 'points') hud.stat('place', 'Place', `${ORDINAL[place - 1]} / ${all}`)
    if (kind === 'points') return
    const far = goalOf().z, left = Math.max(0, Math.round(far - runner.position.z)), wait = until ? Math.max(0, Math.ceil(until - ctx.time.now)) : 0
    const say = home ? (wait && others().some((s) => !s.bot && !homes.has(s.n)) ? `The race ends in ${wait}` : 'Through the goal') : until ? `${left} m, ${wait} s left` : `${left} m to the goal`
    hud.wave(small && !home ? `${ORDINAL[place - 1]}, ${say}` : say, clamp(runner.position.z / far))
  }
  return match
}
