import { angleDelta, clamp, damp, Rng } from '@ploot/engine'
import { addGate } from './looks.js'
import { figure, mind, plainCourse, podium, POSE } from './others.js'

// Everything a match with other people adds. Alone none of this runs. All climb the same course, laid from the same dice, and
// everybody has coins and critters of his own on it. room.as says what is played:
//   race   first at the gate. Nobody is ever out, a fall costs the way back
//   last   the storm rises by the clock of the match, at the same height for all. The last one above it wins
//   fight  most points when the time is up. Nobody is ever out

const ORDINAL = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th']
/** When the first one is through the gate, the others have this long. It is a rule of the program that leads the match. */
const REST = 45
/** Seconds a match takes when its creator has set no time: until the storm has caught up with good climbers, or for points. */
const STORM = 150
/** Two rows on the home island, with room for a second one of a side behind the first. */
const STARTS = [-1, -4.4].flatMap((z) => [-2.7, -0.9, 0.9, 2.7].map((x) => ({ at: [x, 0, z], turn: 0 })))
const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`

let live = null
/** Once, before the first match. */
export function prepare(ctx, stock) { addGate(stock, ctx.theme); ctx.room.look.mind = (me) => mind(ctx, me, () => live?.way() ?? null, live.rules) }

/** In startRun. o: { course, scenery, chain(): number, lose(): the chain is over, stats } */
export function createMatch(ctx, o) {
  const { room, hud, num } = ctx, { course, scenery, stats } = o, kind = room.as === 'race' ? 'race' : room.as === 'last' ? 'last' : 'points', late = room.quiet
  const metres = kind === 'race' ? num('raceMetres') : 0, homes = new Map(), points = {}
  let seed = 1, plain = null, player = null, storm = null, place = 0, best = 99, until = 0, cheer = 0, placed = false, waited = 0, said = false, wind = 0, sent = 0

  room.fill(Math.min(room.most, 6))
  const start = room.starts(STARTS), shift = ctx.rng.int(0, 7)
  // The storm is the end of a match for the last one, and a ring on the ground would be a second one.
  if (kind === 'last') room.ground(0, 0, Infinity)
  if (kind === 'points') room.lasting(STORM / 60)
  room.body((seat) => figure(ctx, seat, () => course))

  // ---- The storm ----------------------------------------------------------------
  const whole = room.settingMinutes * 60 || STORM, gap = num('stormGap')
  // So fast at the end of the time that nobody climbs along any more, whatever a creator has made of legs and jumps.
  const slow = 0.5 * num('stormPace'), fast = Math.max(slow, slow + 2 * ((1.02 * num('stormPace') * num('runSpeed')) / 7.6 + gap / whole - slow))
  /** Its height at this time of the match, the same on every screen. */
  const height = (t) => -gap + slow * t + ((fast - slow) * t * t) / (2 * whole)

  // ---- Places -------------------------------------------------------------------
  const others = () => room.seats.filter((s) => !s.me && !s.gone && s.player)
  const people = () => room.seats.some((s) => !s.me && !s.bot && !s.gone), sided = () => ['equal', 'uneven'].includes(room.format?.sides.as)
  const metresOf = (s) => (s.me ? player : s.player)?.position.z ?? 0
  /** Whoever is through the gate comes first, then whoever is furthest. For points the points say it. */
  const worth = (s) => (kind === 'points' ? -s.score : homes.get(s.n) ?? 1e6 - metresOf(s)), inIt = () => room.seats.filter((s) => s.me || (!s.gone && s.player))
  /** Two in the same moment share a place, here as in the table at the end. */
  const mine = () => 1 + inIt().filter((s) => worth(s) < worth(room.me)).length

  // Somebody who says that he has arrived has to have come along the way, and not in no time. last is the newest place that was
  // heard of him, also while this tab was hidden. Of what was before he came, somebody who is late has heard no places.
  const able = (seat, time) => seat.me || (time > gate() / (num('runSpeed') * 2) && ((late && seat.heard < 0) || seat.last.z > gate() * 0.6))
  if (kind === 'race') room.arrived = able

  // Whoever moves somebody says when he is through the gate, so the times are right on every screen.
  room.on('home', (time, seat) => {
    if (homes.has(seat.n) || kind !== 'race' || !able(seat, time)) return
    homes.set(seat.n, time)
    if (seat.bot) seat.came = time; else until ||= ctx.time.now + REST
    if (seat.me) finish(time)
  })
  function finish(time) {
    cheer = 0.01; player.enabled = false; o.lose()
    // Said at once, because a tab that is hidden now would not come to it later.
    place = mine()
    const alone = !people() && !sided()
    ctx.run.add(num('campPoints') * Math.max(1, 6 - place))
    ctx.run.end({ title: alone ? (place === 1 ? 'You won the race' : `You finished ${ORDINAL[place - 1]}`) : undefined, time })
    // Somebody who came in just before may not have been heard yet.
    ctx.time.after(0.6, () => {
      place = mine()
      hud.banner(`${ORDINAL[place - 1]} place`, clock(time), 2.4); ctx.audio.play(place <= 3 ? 'win' : 'wave')
      for (let i = 0; i < (place <= 3 ? 6 : 2); i++) ctx.time.after(i * 0.22, () => ctx.fx.burst({ at: { x: course.end.gate.x + (i % 2 ? 2 : -2), y: course.end.y + 4, z: course.end.gate.z }, count: 26, color: [ctx.theme.primary, ctx.theme.accent, '#ffd36b'][i % 3], color2: '#ffffff', speed: 8, dir: { x: 0, y: 1, z: 0 }, spread: 0.8, size: 0.12, shape: 'dot', life: 1.3, gravity: 7, drag: 1.6 }))
    })
  }

  /** He was through the gate already, and has loaded the page again since then. */
  function back() {
    placed = true; course.look(gate())
    const { end } = course, at = podium(end, room.me)
    player.teleport([at.x, end.y + 0.05, at.z], end.gate.turn); finish(homes.get(room.me.n))
  }

  // ---- Computers -------------------------------------------------------------------
  const skill = (seat) => ((((seat.n + shift) * 5) % 8) + 0.5) / 8, runs = new Map()
  /** A computer goes on with the points its seat has: this browser may have begun to lead just now, or the person on it has left. */
  function of({ seat: s, position }) {
    let r = runs.get(s.n)
    if (!r) { runs.set(s.n, (r = { chain: 1, wet: 0, top: Math.max(0, position.y) })); points[s.n] = room.state.points?.[s.n] ?? s.points }
    return r
  }
  const forget = () => { for (const s of room.seats) if (!room.host || !s.bot) { runs.delete(s.n); delete points[s.n] } }
  const rules = {
    skill, slips: (seat) => 0.045 - skill(seat) * 0.03 + (kind === 'last' ? Math.min(0.05, ctx.time.now / 4000) : 0),
    on(me, q) {
      // In the last second they earn nothing, so that every screen has heard their points before the end.
      if (room.length && room.length - ctx.time.now < 1.2) return
      const r = of(me), s = me.seat; r.chain = Math.min(num('comboMax'), r.chain + 0.5); points[s.n] = Math.round(points[s.n] + Math.max(0, q.y - r.top) * num('heightPoints') + 2.4 * num('coinPoints') * Math.floor(r.chain) + (q.camp ? num('campPoints') * Math.floor(r.chain) : 0)); r.top = Math.max(r.top, q.y)
    },
    fell(me) { of(me).chain = 1; if (kind === 'last') me.hurt(num('fallDamage')) },
    step(me, dt) {
      const r = of(me), { y, z } = me.position, end = plain?.end
      // A computer that is alone in front takes it easier, so the people have a race with it.
      me.speedScale = kind === 'race' ? pull(z) * (1 - clamp((z - first() - 15) / 60) * 0.22) : 1
      if (end && kind === 'race' && z > end.z - end.r && me.grounded && !homes.has(me.seat.n)) room.send('home', ctx.time.now, { as: me.seat, now: true })
      if (kind !== 'last') return
      const deep = height(ctx.time.now) - y
      if (deep > 1.2) me.hurt(1000); else if (deep > -0.4 && (r.wet -= dt) <= 0) { r.wet = 1.1; me.hurt(num('stormDamage') * num('dangerDamage')) }
    },
  }
  /** How far the first person is. */
  const first = () => Math.max(...room.seats.filter((s) => !s.bot && !s.gone).map(metresOf))
  /** Whoever is far behind the first one has the wind at his back, so a race stays one. */
  function pull(z) { let far = 0; for (const s of room.seats) if (!s.gone && !homes.has(s.n)) far = Math.max(far, metresOf(s) - z); return 1 + clamp((far - 25) / 75) * 0.1 }

  let far = 0
  /** How far away the gate of a race is, known from the start. It stands on the first island behind raceMetres. */
  function gate() { if (!far && metres) { const c = plainCourse(ctx, seed, metres); while (!c.end) c.more(); far = c.end.z } return far }

  // ---- The player here ----------------------------------------------------------------
  /** Somebody who comes late begins where the computer was that has played for him, or beside the last one of the others. */
  function enters(z) {
    placed = true
    if (z < 20 || cheer) return
    const p = course.look(z), next = course.get(p.order + 1)
    player.teleport([p.x, p.y + 0.05, p.z], next ? Math.atan2(next.x - p.x, next.z - p.z) : 0); player.safe = 2
  }

  const match = live = {
    kind, metres, start, rules,
    /** Laid only where it is needed, because every browser can become the one that leads. */
    way: () => (plain ??= seed ? plainCourse(ctx, seed, metres) : null),
    /** The course on the screen begins with this seed. */
    seed(n) { seed = n; plain = null; return n },
    begins(p, s) {
      player = p; storm = s
      const { body } = p, play = body.play
      // What his body does goes to the others as a few numbers.
      body.play = (name, more) => { if (name === 'flip') room.hands.acts = (room.hands.acts + 1) & 7; return play.call(body, name, more) }
      p.onPlaced = (at) => enters(at.z)
      if (kind !== 'last') {
        p.showHealth = false
        // Nobody is out here, so a saw or a critter takes the chain and a moment, and no health.
        p.onHurt = (amount, { from, knock }) => {
          p.safe = 1.1; o.lose(); ctx.fx.shake(0.25); ctx.audio.play('hurt', { volume: 0.7 }); body.play('hit')
          if (from) { const dx = p.position.x - from.x, dz = p.position.z - from.z, l = Math.hypot(dx, dz) || 1; p.push((dx / l) * (knock ?? 7), 2, (dz / l) * (knock ?? 7)) }
          p.locked = 0.35
          return false
        }
      }
      ctx.time.after(0.02, () => hud.banner(...{ race: ['Go', `${Math.round(gate())} m to the gate`], last: ['Climb!', 'The last one above the storm wins'], points: ['Climb!', 'Most points when the time is up'] }[kind], 1.8))
    },
    /** In the last moment nobody earns, so that every screen has heard the points of all before the end. */
    get closed() { return kind === 'points' && room.length > 0 && room.length - ctx.time.now < 0.6 },
    /** After a fall. true: that was the end. */
    falls(safe) {
      stats.falls++
      if (kind !== 'last') return false
      player.hurt(num('fallDamage'), { always: true })
      if (!player.dead && safe.y < storm.y - 0.6) player.die()
      return player.dead
    },
    /** Instead of the storm of somebody who plays alone. */
    weather(dt) {
      const p = room.watched?.player ?? player, { y } = p.position
      storm.y = kind === 'last' ? height(ctx.time.now) : damp(storm.y, course.current.y - gap - 3, 0.6, dt)
      storm.gap = Math.max(0, y - storm.y)
      scenery.update(dt, storm, course.list); ctx.audio.intensity(kind === 'last' ? 0.4 + scenery.dark * 0.5 : 0.6)
      if (kind === 'last' && storm.gap < 0.4 && !player.dead && player.hurt(num('stormDamage') * num('dangerDamage'))) hud.toast('Climb out of the storm', { tone: 'bad', seconds: 1.4 })
    },
    /** Whoever is out watches the others, and the islands have to be where they are. true: nothing else is left to do. */
    watching(dt) {
      if (!player.dead) return false
      const s = room.watched
      if (s?.player) course.look(s.player.position.z)
      course.animate(dt, ctx.time.now); match.weather(dt); show()
      return true
    },
    update(dt) {
      const t = ctx.time.now
      forget()
      if (!cheer && homes.has(room.me.n)) back()
      if (late && !placed && (waited += dt) > 1.5) enters(Math.min(...others().filter((s) => !s.out && !homes.has(s.n)).map(metresOf).filter((z) => z > 0), Infinity) % Infinity || 0)
      room.hands.raise = cheer ? POSE.cheer : player.gliding ? POSE.glide : player.dashT > 0 ? POSE.dash : POSE.run
      wind = damp(wind, kind === 'race' && !cheer ? pull(player.position.z) - 1 : 0, 1.5, dt)
      // Coins pay in a race as well: a chain gives wings to the feet.
      player.speedScale = 1 + (kind === 'points' ? 0 : (o.chain() - 1) * 0.03) + wind
      if (!said && kind === 'race' && o.chain() > 1) { said = true; hud.toast('Coins in a row make you faster', { seconds: 2.4 }) }
      if (kind === 'race' && !cheer && player.ground?.owner === course.end && course.end) room.send('home', t, { now: true })
      if (cheer) honour(dt)
      if (kind === 'points') { if (room.host && (sent -= dt) <= 0) { sent = 0.5; room.state.points = { ...points } } for (const s of room.seats) if (s.bot) s.points = room.state.points?.[s.n] ?? s.points }
      show()
    },
    facts() {
      const chain = `x${o.best()}`
      return kind === 'race' ? { ...(homes.has(room.me.n) ? { Time: clock(homes.get(room.me.n)) } : { Way: `${Math.max(0, Math.round(Math.min(gate(), player.position.z)))} of ${Math.round(gate())} m` }), Falls: stats.falls, 'Best chain': chain } : { Height: `${stats.height} m`, ...(kind === 'last' ? { Falls: stats.falls } : { Coins: stats.coins }), 'Best chain': chain }
    },
  }
  /** Through the gate: he cheers, and the camera swings round so that he sees the others come. */
  function honour(dt) {
    cheer += dt
    const a = podium(course.end, room.me), dx = a.x - player.position.x, dz = a.z - player.position.z, far = Math.hypot(dx, dz), k = player.grounded && far > 0.15 ? Math.min(4.5, far * 4) / far : 0
    player.locked = 0.1; player.velocity.x = damp(player.velocity.x, dx * k, 10, dt); player.velocity.z = damp(player.velocity.z, dz * k, 10, dt)
    if (cheer > 1 && !match.waves) { match.waves = true; player.body.play('cheer') }
    if (cheer > 1) { const back = course.end.gate.turn + Math.PI - 0.35; player.yaw += angleDelta(player.yaw, back) * (1 - Math.exp(-2.2 * dt)); player.pitch = damp(player.pitch, -0.2, 2, dt); player.facing += angleDelta(player.facing, back) * (1 - Math.exp(-4 * dt)) }
  }

  // ---- What the screen says --------------------------------------------------------------
  function show() {
    const small = ctx.input.touch
    // The engine has its own line in the middle here: how many are left.
    if (kind === 'last') return hud.stat('storm', 'Storm', player.dead ? null : storm.gap < 1 ? 'Here' : `${Math.round(storm.gap)} m`)
    const all = inIt().length, now = mine()
    if (now !== place && !cheer) { if (ctx.time.now > 2 && now < place && now < best) ctx.audio.play('pickup', { pitch: 1.15, volume: 0.6 }); if (ctx.time.now > 2) best = Math.min(best, now); place = now }
    if (kind === 'points') { if (small) hud.wave(`${ORDINAL[place - 1]} of ${all}`); else hud.stat('place', 'Place', `${ORDINAL[place - 1]} / ${all}`); return }
    const whole = gate(), left = Math.max(0, Math.round(whole - player.position.z)), wait = until ? Math.max(0, Math.ceil(until - ctx.time.now)) : 0
    const say = cheer ? (wait && others().some((s) => !s.bot && !homes.has(s.n)) ? `The race ends in ${wait}` : 'Through the gate') : until ? `${left} m, ${wait} s left` : `${left} m to the gate`
    hud.wave(small && !cheer ? `${ORDINAL[place - 1]}, ${say}` : say, clamp(player.position.z / whole))
    if (!small) hud.stat('place', 'Place', `${ORDINAL[place - 1]} / ${all}`)
  }
  return match
}
