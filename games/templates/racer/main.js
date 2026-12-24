import { clamp, defineGame, hex, mix, smooth, THREE } from '@ploot/engine'
import manifest from './manifest.json'
import { createTrack } from './track.js'
import { buildRoad, gridSlot } from './roadwork.js'
import { buildLand } from './land.js'
import { buildScenery } from './scenery.js'
import { buildKart, CAST, SKINS } from './racers.js'
import { Kart } from './kart.js'
import { brain, createRivals, pilot, racingLine } from './rivals.js'
import { createBoxes, createGadgets, GADGETS } from './gadgets.js'
import { bestLap, createGhost } from './ghost.js'
import { createFeel } from './feel.js'
import { createTitle } from './title.js'

// Rules of the race: countdown, laps, places, points, what the HUD says.

export const POINTS = { place: [5000, 3500, 2600, 1900, 1300, 900, 600, 400], drift: [0, 60, 150, 300], clean: 1000, trick: 80, pass: 120, hit: 120, second: 40 }
const ORDINAL = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'], P = new THREE.Vector3()
const KEYS = { keys: { drift: 'Hold Space and steer to drift', gadget: 'Press E' }, pad: { drift: 'Hold RB and steer to drift', gadget: 'Press X' }, touch: { drift: 'Hold Drift and steer', gadget: 'Tap Gadget' } }
const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`

let track, scenery, boxes, line, title, player, karts, rivals, gadgets, ghost, feel, g, outline

export default defineGame({
  manifest,
  view: createTitle.view,

  setup(ctx) {
    track = createTrack(ctx.num('trackWidth')); line = racingLine(track)
    const { time } = ctx.theme
    ctx.sky.set({ sunTurn: -0.72, sunHeight: time === 'dusk' || time === 'dawn' ? 0.3 : undefined, fog: ctx.theme.weather === 'clear' ? 0.0034 : undefined, clouds: ctx.theme.weather === 'clear' ? 11 : undefined })
    const road = buildRoad(ctx, track), land = buildLand(ctx, track, road.colors)
    scenery = buildScenery(ctx, track, land, road.colors)
    boxes = createBoxes(ctx, track); title = createTitle(ctx, track)
    outline = Array.from({ length: Math.floor(track.length / 7) }, (_, i) => { const p = track.point(i * 7); return { x: p.x, z: p.z, color: i ? hex(mix(ctx.theme.primary, '#a3acbf', 0.9)) : ctx.theme.primary } })
    ctx.input.bind('gas', { keys: [], pad: [7, 0] }).bind('brake', { keys: [], pad: [6, 1] }).bind('drift', { keys: ['Space', 'Mouse2'], pad: [5], touch: 'Drift', big: true }).bind('gadget', { keys: ['KeyE', 'ShiftLeft', 'ShiftRight', 'Mouse0'], pad: [2, 4], touch: 'Gadget' })
    ctx.audio.music('bright', 0.3)
  },

  startRun(ctx) {
    const { coin, hud, room } = ctx, laps = Math.max(1, Math.round(ctx.num('laps'))), count = clamp(Math.round(ctx.num('rivals')), 0, 7)
    title.show(false)
    // The player starts in sixth, close enough to the front to pass someone at once. With others the grid is drawn.
    const grid = [...room.fill(count + 1)], start = count >= 5 ? 5 : count
    if (room.together) ctx.rng.shuffle(grid); else grid.splice(start, 0, grid.shift())
    karts = grid.map((seat, i) => {
      const racer = CAST[seat.n % CAST.length], slot = gridSlot(i), at = track.point(slot.s, slot.side), { me } = seat, skin = SKINS[Math.round(seat.look('skin'))]
      // Where sides race each other, everybody has to see at once who is with him, so a skin keeps its trim and gets the colour of the side.
      const look = skin ? { main: sided(ctx) ? seat.color : skin[0], trim: skin[1], coat: skin[2] } : room.together ? { main: seat.color } : {}
      const k = new Kart(ctx, { track, racer, player: me, at: [at.x, at.y, at.z], yaw: track.heading(slot.s), model: buildKart(racer, ctx.theme, look, me && coin.unlocked('gold'), me) })
      k.seat = seat; k.total = slot.s; k.lastS = track.wrap(slot.s); k.laps = 0; k.finished = 0; k.enabled = false
      return room.bind(k, seat, Kart.TRAVELS)
    })
    player = karts.find((k) => k.driven); player.speedScale = coin.effect('speed'); player.sturdy = 1 + coin.bonus('health') / 100
    ctx.vehicles.push(...karts); ctx.player = player
    const from = karts.indexOf(player) + 1
    g = { laps, state: 'count', t: 0, place: from, best: from, order: [...karts], lapAt: 0, clean: true, cleanLaps: 0, drifts: 0, fastest: null, wrong: 0, tips: new Set(), over: false, revOk: false, bot: null, late: 0 }
    const world = { line, karts, hazards: [] }
    gadgets = createGadgets(ctx, track, karts, player, boxes, () => g.order, (what, from, to) => told(ctx, what, from, to)); world.hazards = gadgets.hazards
    rivals = createRivals(ctx, track, karts, player, world); feel = createFeel(ctx, karts, player); ghost = createGhost(ctx, CAST[0]); g.world = world
    player.onDrift = (s) => { g.drifts++; pay(ctx, POINTS.drift[s], ['', 'Drift', 'Big drift', 'Perfect drift'][s]); g.tips.add('drift'); ctx.moment('drift', s); if (s === 3) ctx.moment('perfect-drift') }
    player.onTrick = () => { ctx.audio.play('swing', { pitch: 1.4 }); pay(ctx, POINTS.trick, 'Trick'); ctx.moment('trick') }
    player.onWall = (into, st) => { feel.wall(into, st); if (into > 7) g.clean = false }
    for (const k of karts) k.onFall = () => fell(ctx, k)
    // Whoever drives a kart says when it is over the line, so the times are right on every screen.
    room.on('home', (time, seat) => { const k = karts.find((q) => q.seat === seat); if (!k || k.finished) return; k.finished = time; if (seat.bot) seat.came = time; if (k === player) finish(ctx) })
    // Phones have no room for a map and a column of numbers: the bar at the top says it all there.
    if (!ctx.input.touch) hud.minimap(95)
    ctx.audio.intensity(0.35)
  },

  update(dt, ctx) {
    const { hud, input } = ctx
    scenery.update(ctx.time.now, dt); boxes.update(ctx.time.now, dt)
    g.t = ctx.time.now
    if (g.state === 'count') countdown(ctx)
    const racing = g.state !== 'count'
    for (const k of karts) follow(ctx, k, dt)
    places(ctx)
    rivals.update(dt, racing)
    if (racing) {
      gadgets.update(dt); drafts(ctx, dt); pads(ctx, dt)
      if (g.state === 'race' && input.pressed('gadget')) { const kind = player.gadget; if (gadgets.use(player)) g.tips.add(kind); else ctx.audio.play('empty', { volume: 0.4 }) }
      if (!ctx.room.together) ghost.update(dt, player)
    }
    if (g.state === 'done') honour(ctx, dt)
    feel.update(dt)
    show(ctx, dt); tips(ctx)
    hud.blips = blips()
    // A kart right at the lens would fill the picture.
    for (const k of karts) if (k !== player) k.model.object.visible = k.position.distanceToSquared(ctx.camera.position) > 9
  },

  idle(dt) { title.update(dt, scenery, boxes) },

  endRun: (ctx) => (people(ctx) ? { ...(player.finished ? { Time: clock(player.finished) } : { 'Laps done': `${Math.max(0, player.laps)} of ${g.laps}` }), ...(g.fastest && { 'Best lap': clock(g.fastest) }) } : !player.finished ? { Place: ORDINAL[g.place - 1], 'Laps done': Math.max(0, player.laps), 'Best lap': g.fastest ? clock(g.fastest) : 'None' } : { Place: ORDINAL[g.place - 1], Time: clock(player.finished), 'Best lap': g.fastest ? clock(g.fastest) : 'None', 'Clean laps': `${g.cleanLaps} of ${g.laps}`, Drifts: g.drifts }),

  bot(ctx) {
    g.bot ??= { mind: brain(77, 0.85), out: {}, hold: 0 }
    const { mind, out } = g.bot
    pilot(track, player, mind, g.world, 1 / 60, out)
    if (g.state === 'count') { out.throttle = g.t > 1.75 ? 1 : 0; out.turn = 0; out.drift = false }
    ctx.bot.move(out.turn, out.throttle); ctx.bot.hold('drift', out.drift || (!player.grounded && player.air > 0.2 && player.air < 0.4))
    if (player.gadget && player.reel <= 0 && (g.bot.hold += 1) > 80) { g.bot.hold = 0; ctx.bot.press('gadget') }
  },
})

// ---- Start and finish ---------------------------------------------------------

function countdown(ctx) {
  const step = Math.floor(g.t / 0.75)
  if (g.shown !== step && step < 3) { g.shown = step; ctx.hud.banner(String(3 - step), step ? '' : `${g.laps} ${g.laps === 1 ? 'lap' : 'laps'}`, 0.72); ctx.audio.tone({ note: 64, seconds: 0.16, volume: 0.6, type: 'square' }) }
  // Pressing go in the last beat gives a flying start. Holding it from the beginning does not.
  const y = ctx.input.device === 'touch' ? (ctx.input.down('drift') ? 1 : 0) : ctx.input.move.y > 0.4 || ctx.input.down('gas') ? 1 : 0
  if (y && !g.gas) g.revOk = g.t > 1.3
  g.gas = y
  if (g.t < 2.25) return
  g.state = 'race'; g.lapAt = 0; g.raceAt = ctx.room.together ? 2.25 : ctx.time.now
  for (const k of karts) k.enabled = true
  ghost.lap(null)
  ctx.hud.banner('Go', '', 0.8); ctx.audio.tone({ note: 76, seconds: 0.45, volume: 0.7, type: 'square' }); ctx.audio.intensity(0.7)
  if (g.gas && g.revOk) { player.boost(1.1, 1); ctx.hud.toast('Flying start', { tone: 'good' }); ctx.moment('flying-start') }
}
const raceTime = (ctx) => ctx.time.now - g.raceAt

/** Counts metres and laps for one kart. */
function follow(ctx, k, dt) {
  const s = k.on.s, d = track.delta(k.lastS, s)
  k.lastS = s; if (Math.abs(d) < 40) k.total += d
  if (k === player && g.state === 'race') {
    const back = !k.falling && k.spin <= 0 && k.pace > 4 && d < -0.01
    g.wrong = back ? g.wrong + dt : 0
    if (g.wrong > 1.2) ctx.hud.banner('Wrong way', '', 0.6)
  }
  if (k.finished || g.state === 'count') return
  const laps = Math.floor(k.total / track.length)
  if (laps > k.laps) { k.laps = laps; if (k === player) lapDone(ctx, laps) }
  if (k.laps >= g.laps && ctx.room.mine(k)) ctx.room.send('home', raceTime(ctx), { as: k.seat, now: true })
}

function lapDone(ctx, laps) {
  const t = raceTime(ctx) - g.lapAt; g.lapAt = raceTime(ctx)
  const record = ghost.lap(t), first = g.fastest === null
  g.fastest = Math.min(g.fastest ?? 999, t)
  ctx.moment('lap-finished', laps)
  if (record && !first) ctx.moment('best-lap', Math.round(t * 10) / 10)
  if (g.clean) { g.cleanLaps++; pay(ctx, POINTS.clean, 'Clean lap'); ctx.moment('clean-lap') }
  g.clean = true
  if (laps < g.laps) { ctx.hud.banner(laps === g.laps - 1 ? 'Final lap' : `Lap ${laps + 1}`, `${clock(t)}${record && !first ? ', your best' : ''}`, 1.6); ctx.audio.play(laps === g.laps - 1 ? 'warn' : 'wave', { volume: 0.7 }); if (laps === g.laps - 1) ctx.audio.intensity(1) }
}

function finish(ctx) {
  places(ctx); g.state = 'done'; g.doneAt = g.t; player.auto = true; player.brain = brain(3, 0.3); player.cheer = g.place <= 3; ghost.stop()
  // Somebody who crossed the line just before may not have been heard yet.
  if (ctx.room.together) { ctx.time.after(0.6, () => { places(ctx); const n = g.order.indexOf(player); g.place = n + 1; reward(ctx); g.over = true; ctx.run.end({ title: won(ctx), time: player.finished }) }); return }
  reward(ctx)
}
/** Sides race against each other. Then the room says which one has won, and the places of the drivers are only theirs. */
const sided = (ctx) => ['equal', 'uneven'].includes(ctx.room.format?.sides.as)
/** The other people in the race. Against them it is won or lost, computers do not count then. */
const people = (ctx) => ctx.room.together && karts.some((k) => k !== player && !k.seat.bot)
function won(ctx) {
  if (sided(ctx) || people(ctx)) return undefined
  return karts.length < 2 ? 'Race finished' : g.place === 1 ? 'You won the race' : `You finished ${ORDINAL[g.place - 1]}`
}
function reward(ctx) {
  if (karts.length > 1) pay(ctx, POINTS.place[g.place - 1], `${ORDINAL[g.place - 1]} place`)
  ctx.moment('race-finished', g.place)
  if (karts.length > 1 && g.place <= 3) ctx.moment('podium', g.place)
  if (karts.length > 1 && g.place === 1 && !(sided(ctx) && ctx.room.format.goal.counts === 'all')) ctx.moment('race-won')
  const spare = Math.max(0, ctx.num('parTime') * g.laps - player.finished); if (spare > 0) pay(ctx, Math.round(Math.min(60, spare) * POINTS.second), 'Under par')
  ctx.hud.banner(`${ORDINAL[g.place - 1]} place`, clock(player.finished), 2.4); ctx.audio.play(g.place <= 3 ? 'win' : 'wave')
  if (g.place <= 3) for (let i = 0; i < 6; i++) ctx.time.after(i * 0.22, () => { track.point(player.on.s + 7 + i * 3, (i % 2 ? 1 : -1) * 5, P).y += 3.5; ctx.fx.burst({ at: P, count: 26, color: [ctx.theme.primary, ctx.theme.accent, '#ffd36b'][i % 3], color2: '#ffffff', speed: 9, dir: { x: 0, y: 1, z: 0 }, spread: 0.8, size: 0.13, shape: 'dot', life: 1.3, gravity: 7, drag: 1.6 }) })
}
/** After the line the kart drives itself while the camera swings round to the driver. */
function honour(ctx, dt) {
  const out = {}; pilot(track, player, player.brain, g.world, dt, out); player.control(out.throttle * 0.75, out.turn, false)
  player.cam.orbit = clamp((g.t - g.doneAt - 0.25) / 1.5) ** 0.7 * 2.55
  player.cam.aside = smooth(clamp((g.t - g.doneAt - 1.1) / 1.2))
  if (g.t - g.doneAt > 2.3 && !g.over) { g.over = true; ctx.run.end({ title: won(ctx) }) }
}

// ---- During the race ----------------------------------------------------------

function places(ctx) {
  g.order.sort((a, b) => (a.finished || b.finished ? (a.finished || 1e9) - (b.finished || 1e9) : b.total - a.total))
  const now = g.order.indexOf(player) + 1
  if (now === g.place) return
  if (g.state === 'race' && raceTime(ctx) > 0.6) {
    // Each place pays once per race, so swapping back and forth earns nothing.
    if (now < g.place) { ctx.audio.play('pickup', { pitch: 1.15, volume: 0.7 }); if (now < g.best) { pay(ctx, POINTS.pass, `Up to ${ORDINAL[now - 1]}`); g.best = now; ctx.moment('overtake', now); if (now === 1) ctx.moment('lead') } } else ctx.audio.play('swing', { pitch: 0.7, volume: 0.6 })
  }
  if (g.state !== 'done') g.place = now
}
function pay(ctx, points, why) { const got = ctx.run.add(points); if (got > 0) ctx.hud.toast(`${why} +${Math.round(got)}`, { tone: 'good', seconds: 1.3 }) }

/** Tucking in behind another kart builds up a slipstream. */
function drafts(ctx, dt) {
  for (const k of karts) {
    if (!ctx.room.mine(k)) continue
    let tow = false
    if (k.pace > k.topSpeed * 0.6 && k.grounded && !k.drifting) for (const o of karts) { if (o === k || o.pace < o.topSpeed * 0.5) continue; const d = track.delta(k.on.s, o.on.s); if (d > 2.4 && d < 15 && Math.abs(k.on.side - o.on.side) < 1.5 && k.on.cut === o.on.cut) { tow = true; break } }
    k.draft = clamp(k.draft + (tow ? dt : -dt * 1.6), 0, 1.2)
    if (k.draft >= 1.15) { k.draft = 0; k.boost(0.85, 1); if (k === player) { ctx.hud.toast('Slipstream', { tone: 'good', seconds: 1 }) } }
  }
}
function pads(ctx, dt) {
  for (const k of karts) {
    if (!ctx.room.mine(k)) continue
    k.padWait = Math.max(0, (k.padWait ?? 0) - dt)
    if (k.padWait > 0 || !k.grounded || k.on.cut) continue
    for (const p of track.pads) if (Math.abs(track.delta(p.s, k.on.s)) < p.length / 2 + 0.4 && Math.abs(k.on.side - p.side) < p.width / 2 + 0.5) { k.padWait = 0.8; k.boost(0.95, 1.02); break }
  }
}
function fell(ctx, k) {
  const mine = ctx.room.mine(k)
  // The kart of somebody else falls here a little earlier or later than on his screen. One splash is enough.
  if (!mine && ctx.time.now - (k.wet ?? -9) < 2) return
  k.wet = ctx.time.now
  const back = track.ramps.find((r) => r.gap), s = back.s + back.length + back.gap + 5, { x, z } = k.position
  if (Math.abs(k.position.x - player.position.x) + Math.abs(k.position.z - player.position.z) < 60) ctx.time.after(Math.max(0, k.position.y) / 24, () => { P.set(x, 0.6, z); ctx.audio.play('splash', { at: k === player ? undefined : P }); ctx.fx.burst({ at: P, count: 40, color: '#ffffff', color2: '#bfeef2', dir: { x: 0, y: 1, z: 0 }, spread: 0.5, speed: 11, size: 0.4, gravity: 14, life: 1 }) })
  if (!mine) return
  let wait = 1.15
  if (k === player) { g.clean = false; if (ctx.run.useLife()) { wait = 0.25; ctx.hud.banner('Spare kart', ctx.run.lives ? `${ctx.run.lives} left` : 'That was the last one', 1.4) } else ctx.hud.banner('Into the sea', '', 1.1) }
  ctx.time.after(wait, () => { k.put(s, 0); k.guard = 1.5; k.pace = k.topSpeed * 0.5; if (wait < 1) k.boost(1.2, 1.05) })
}
const nameOf = (ctx, k) => (ctx.room.together ? k.seat.name : k.name)
function told(ctx, what, from, to) {
  if (what === 'got') return void ctx.moment('box-taken')
  if (what === 'ready') return void ctx.hud.toast(g.tips.has(from.gadget) ? GADGETS[from.gadget].name : `${GADGETS[from.gadget].name}. ${KEYS[ctx.input.device].gadget}. ${GADGETS[from.gadget].hint}`, { seconds: g.tips.has(from.gadget) ? 1 : 2.6 })
  if (from === player && to && to !== player && what !== 'hook') { pay(ctx, POINTS.hit, `${GADGETS[what].name} hit ${nameOf(ctx, to)}`); return ctx.moment('gadget-hit', what) }
  if (from === player && what === 'hook') return void ctx.hud.toast(`Hooked ${nameOf(ctx, to)}`, { tone: 'good', seconds: 1.2 })
  if (to !== player) return
  if (what === 'hook') return void ctx.hud.toast(`${nameOf(ctx, from)} hooked you`, { tone: 'bad', seconds: 1.4 })
  ctx.fx.shake(0.4); ctx.audio.play('hurt', { volume: 0.5 })
  if (ctx.run.useLife()) { player.spin = 0; player.guard = 2; player.boost(1, 1); ctx.hud.banner('Spare kart', 'No spin, straight back up to speed', 1.4) } else ctx.hud.toast(from === player ? 'You hit your own buoy' : `${nameOf(ctx, from)}: ${what}`, { tone: 'bad', seconds: 1.4 })
}

// ---- What the screen says -------------------------------------------------------

function show(ctx, dt) {
  const { hud } = ctx
  const at = clamp(player.total / track.length - Math.max(0, player.laps)), lap = `ap ${clamp(player.laps + 1, 1, g.laps)} of ${g.laps}`, small = ctx.input.touch
  let left = null
  if (player.gadget && player.reel <= 0) hud.ammo(1, Infinity, GADGETS[player.gadget].name); else hud.ammo(null)
  // Everyone else is home: the race does not wait for ever.
  if (g.state === 'race' && karts.length > 1 && karts.every((k) => k === player || k.finished)) { g.late += dt; left = Math.max(0, Math.ceil(ctx.num('lateSeconds') - g.late)); if (left <= 0 && !g.over) { g.over = true; ctx.run.end({ title: 'Out of time' }) } }
  if (left !== null && left <= 10) hud.wave(`Race ends in ${left}`, left / 10); else hud.wave(small ? `${ORDINAL[g.place - 1]}, l${lap}` : `L${lap}`, at)
  if (small) return
  hud.stat('place', 'Place', `${ORDINAL[g.place - 1]} / ${karts.length}`)
  hud.stat('kmh', 'km/h', Math.round(Math.max(0, player.pace) * 4.6))
  if (g.state === 'race') hud.stat('time', 'Lap time', clock(raceTime(ctx) - g.lapAt))
  hud.stat('best', 'Best lap', bestLap() ? clock(bestLap()) : null)
}
/** One short tip at a time, only until the player has done it once. */
function tips(ctx) {
  if (g.state !== 'race' || g.tips.has('drift')) return
  const t = raceTime(ctx), bend = Math.abs(track.turn(player.on.s + 26)) > 0.017, say = (id, text) => { if (g.said === id && t - g.saidAt < 7) return; g.said = id; g.saidAt = t; ctx.hud.toast(text, { seconds: 2.4 }) }
  if (player.drifting) { if (player.stage) say('let go', 'Let go to boost') } else if (t > 2 && t < 60 && bend) say('hold', KEYS[ctx.input.device].drift)
}
const dots = []
function blips() {
  dots.length = 0
  for (const o of outline) if ((o.x - player.position.x) ** 2 + (o.z - player.position.z) ** 2 < 88 * 88) dots.push(o)
  for (const k of karts) if (k !== player && (k.position.x - player.position.x) ** 2 + (k.position.z - player.position.z) ** 2 < 88 * 88) { k.blip ??= { x: 0, z: 0, color: hex(k.model.colors.main), big: true }; k.blip.x = k.position.x; k.blip.z = k.position.z; dots.push(k.blip) }
  return dots
}
