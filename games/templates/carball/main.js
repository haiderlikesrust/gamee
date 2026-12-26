import { car as carModel, clamp, defineGame, prepareCars, stands, THREE } from '@ploot/engine'
import manifest from './manifest.json'
import { backPlace, createArena } from './arena.js'
import { Car, bump } from './car.js'
import { createCamera } from './camera.js'
import { createPads, PAD } from './pads.js'
import { createMind, drive, share } from './pilots.js'
import { createMatch } from './match.js'
import { buildShell } from './shell.js'
import { buildBall, buildFloor, buildPads } from './floor.js'
import { hangPosters } from './posters.js'
import { createLook } from './look.js'
import { makeSounds } from './sounds.js'
import { dressCar } from './dress.js'
import { createFeel } from './feel.js'
import { createReplay } from './replay.js'
import { createTitle } from './title.js'
import { createTips } from './tips.js'

// Cars, one ball, two goals. This file puts the parts together: who drives, who bumps into whom, what lies on the floor.

let arena, pads, ball, crowd, look, showPads, title, g
/** Metres between the glass and the first row. */
const OUT = 5
let written = ''
/** What runs along the boards: the coin of this game, its name, and the night. */
const boards = (ctx) => { if (written === ctx.coin.symbol) return; written = ctx.coin.symbol; look.write([written, ctx.manifest.title, written, 'Cup night']) }

export default defineGame({
  manifest,
  view: createTitle.view,
  setup(ctx) {
    arena = createArena(ctx.num('arenaSize')); pads = createPads(arena)
    const { theme } = ctx
    // Night over the open roof. The light comes from the lamps, and because they hang all around, it also reaches the side of a car that you see from behind.
    // Without a graphics card there is no eye that gets used to the lamps: it is told once how bright this hall is.
    const plain = ctx.renderer.quality === 0
    ctx.light.set({ mood: 'night', lamps: '#fff3e2', sunHeight: 1.12, sunTurn: 0.7, sunPower: 5.5, haze: 0.12, post: { motionBlur: 0, adapt: 0.7, exposure: plain ? 0.46 : 1.28, contrast: 0.26, saturation: 1.34, bloom: 0.85, vignette: 0.14 } })
    const around = new THREE.HemisphereLight('#dfe8f6', '#5a5f68', plain ? 0.6 : 0.95); ctx.scene.add(around)
    look = createLook(theme); makeSounds(ctx)
    buildFloor(ctx, arena, look); buildShell(ctx, arena, look)
    boards(ctx); showPads = buildPads(ctx, pads, look); ball = buildBall(ctx, ctx.num('ballSize'), look)
    crowd = stands(ctx, { half: [arena.HW + OUT, arena.HL + arena.GD + 4], corner: arena.R + OUT, from: 5.2, rows: 26, colors: [theme.primary, theme.secondary] })
    if (ctx.signs) hangPosters(ctx, arena, OUT - 0.4)
    prepareCars(ctx, ['sports'], { wrecks: false }); title = createTitle(ctx, look, ball)
    ctx.input.bind('boost', { keys: ['ShiftLeft', 'ShiftRight', 'Mouse0'], pad: [1], touch: 'Boost', big: true }).bind('jump', { keys: ['Space'], pad: [0], touch: 'Jump' }).bind('slide', { keys: ['ControlLeft', 'Mouse2'], pad: [2], touch: 'Slide' }).bind('view', { keys: ['KeyC'], pad: [3], touch: 'Camera' })
      .bind('gas', { keys: [], pad: [7] }).bind('brake', { keys: [], pad: [6] }).bind('rollLeft', { keys: ['KeyQ'], pad: [4] }).bind('rollRight', { keys: ['KeyE'], pad: [5] })
  },

  startRun(ctx) {
    title.show(false); ball.mesh.visible = true; boards(ctx)
    const { coin, room } = ctx, side = clamp(Math.round(ctx.num('teamSize')), 1, 4)
    room.alone('fight', 0, side)
    const seats = room.fill(room.together ? 8 : side * 2)
    g = { arena, pads, look, crowd, ball: null, repaint: (colors) => { look.paint(colors); crowd.colors(colors[0], colors[1]) }, cars: [], player: null, colorOf: (s) => (room.together ? seats.find((q) => q.side === s)?.color ?? '#888' : s === room.me.side ? ctx.theme.primary : ctx.theme.secondary) }
    const n = [0, 0]
    g.cars = seats.map((seat) => {
      const c = new Car(ctx, { arena, at: { x: n[seat.side]++ * 6, z: seat.side ? 40 : -40 }, yaw: seat.side ? Math.PI : 0, player: seat.me, model: carModel('sports', { color: g.colorOf(seat.side), dirt: 0.1 }) })
      c.seat = seat; c.home = seat.side; dressCar(ctx, c, look, { gold: seat.me && coin.unlocked('gold'), skin: seat.look('skin') }); c.power = 1; c.mind = createMind(ctx.rng, room.together ? ctx.num('roomSkill') : seat.side === room.me.side ? ctx.num('mateSkill') : ctx.num('rivalSkill'), seat.n)
      return room.bind(c, seat, Car.TRAVELS)
    })
    const player = (g.player = g.cars.find((c) => c.driven))
    /** What was bought: top speed, how hard it hits the ball, and room for more boost. */
    g.fit = () => { player.speedScale = coin.effect('speed'); player.power = coin.effect('damage'); player.most = clamp(100 + coin.bonus('health'), 100, 250) }; g.fit()
    ctx.vehicles.push(...g.cars); ctx.player = player
    g.ball = room.ball({
      radius: ctx.num('ballSize'), mesh: ball.mesh, gravity: 13 * ctx.num('gravity'), bounce: ctx.num('ballBounce'), most: 85, kicks: false, walls: arena.walls,
      hit: { push: 0.55 * ctx.num('hitPower'), strength: (n) => g.cars.find((c) => c.seat.n === n)?.power ?? 1 },
      goals: [{ side: 0, in: (p) => p.z < -arena.HL - ctx.num('ballSize') }, { side: 1, in: (p) => p.z > arena.HL + ctx.num('ballSize') }],
      onHit: (h) => { g.match.touched(h); g.feel.hit(h) }, onWall: (at, nn, f) => g.feel.wall(at, nn, f),
    })
    player.camera = createCamera(ctx, player, arena, () => (g.ball.score.phase === 'goal' ? g.net?.at : g.ball.mesh.position))
    room.on('pad', (i, seat) => { const p = pads.take(i, ctx.time.now), c = g.cars.find((q) => q.seat === seat); if (p && c) { if (!room.mine(seat)) return; c.fuel = Math.min(c.most, c.fuel + PAD[p.kind].gives); if (c === player) { ctx.audio.play('pickup', { volume: p.kind === 'big' ? 0.8 : 0.4 }); if (p.kind === 'big') ctx.moment('tank-filled') } } })
    room.on('wreck', (by, seat) => { const c = g.cars.find((q) => q.seat === seat), a = g.cars.find((q) => q.seat.n === by); if (c) wrecked(ctx, c, a) })
    g.feel = createFeel(ctx, g); g.replay = createReplay(ctx, g); g.match = createMatch(ctx, g); g.tips = createTips(ctx, g)
    g.match.begin()
  },

  update(dt, ctx) {
    const { room, input, hud } = ctx, { cars, player } = g; hud.layout({ messages: ctx.camera.aspect > 1.95 ? 0.29 : 0.2 }); const { score } = g.ball, now = ctx.time.now, count = score.phase === 'count'
    ball.mesh.visible = score.phase !== 'goal'
    for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) meet(ctx, cars[i], cars[j])
    for (const c of cars) c.idle = c.seat.bot || count || Math.abs(c.speed) > 2 ? 0 : (c.idle ?? 0) + dt
    for (const side of [0, 1]) share(cars.filter((c) => c.home === side), g.ball, side ? -1 : 1)
    const w = { ball: g.ball, arena, pads, now, count: count ? score.starts : 0 }
    for (const c of cars) {
      c.frozen = count
      if (!room.mine(c.seat)) continue
      if (c.wrecked > 0) { c.wrecked -= dt; if (c.wrecked <= 0) { c.wrecked = 0; const b = backPlace(arena, c.home, c.place ?? 0); c.put(b, b.yaw); c.fuel = Math.max(c.fuel, 33) } continue }
      if (!c.driven) c.steer(drive(c.mind, c, w, dt))
      const p = count ? null : pads.under(c, now); if (p && !(c.asked > now)) { c.asked = now + 0.4; room.send('pad', p.i, { as: c.seat, now: true }) }
    }
    for (const c of cars) c.model.object.visible = !(c.wrecked > 0)
    if (input.pressed('view')) { const c = player.camera; c.onBall = !c.onBall; c.swap = 0; hud.toast(c.onBall ? 'Camera on the ball' : 'Camera on the road', { seconds: 0.9 }) }
    if (score.phase === 'goal' && !room.together && now - g.scoredAt > 1.4 && input.pressed('jump')) score.goOn()
    hud.meter('boost', 'Boost', player.fuel / player.most, { icon: 'bolt', low: 0 })
    // With the eye on the road an arrow at the edge says where the ball is.
    if (!player.camera.onBall && score.phase === 'play') hud.marker('ball', ball.mesh.position, { label: 'Ball', color: ctx.theme.accent, edge: true })
    g.match.show(); g.tips.update(dt, score.phase)
    look.uniforms.uClock.value = ctx.time.real; look.frame(dt); showPads(now); ball.frame()
    g.feel.update(dt); g.replay.frame(dt, score.phase === 'play')
  },

  /** Behind the title and the result. */
  idle(dt, ctx) {
    boards(ctx)
    look.uniforms.uClock.value = ctx.time.real; look.frame(dt); showPads(ctx.time.now)
    if (ctx.hud.screen === 'title') title.update(dt)
  },

  endRun: () => g.match.facts(),

  bot(ctx) {
    const { player: c, ball } = g, b = (g.bot ??= createMind(ctx.rng, 0.75, 0)), count = ball.score.phase === 'count'
    const o = drive(b, c, { ball, arena, pads, now: ctx.time.now, count: count ? ball.score.starts : 0 }, 1 / 60)
    ctx.bot.move(o.turn, c.grounded ? o.gas : o.tilt || 0)
    for (const k of ['boost', 'jump', 'slide']) ctx.bot.hold(k, !!o[k])
  },
})

/** Two cars touch. At full speed the other one does not survive it. */
function meet(ctx, a, b) {
  const { room } = ctx, x = room.mine(a.seat), y = room.mine(b.seat)
  if (!x && !y) return
  const va = a.velocity.length(), vb = b.velocity.length(), hard = bump(a, b, x, y)
  if (!hard) return
  if (hard > 3 && !(a.knock > 0)) { a.knock = b.knock = 0.25; g.feel.crash(a, b, hard) }
  if (!ctx.num('wrecks') || a.home === b.home || hard < 26) return
  // Whoever is hit says so himself.
  const [from, to] = va > vb ? [a, b] : [b, a]
  if (Math.max(va, vb) > from.topSpeed * 1.35 && room.mine(to.seat) && !(to.wrecked > 0)) room.send('wreck', from.seat.n, { as: to.seat, now: true })
}
function wrecked(ctx, c, by) {
  if (c.wrecked > 0 && !ctx.room.mine(c.seat)) return
  c.wrecked = 3; c.velocity.set(0, 0, 0); g.feel.wreck(c)
  if (by === g.player) { g.match.pay(100, 'Wrecked'); ctx.moment('wreck') } else if (c === g.player) { ctx.moment('wrecked'); ctx.hud.banner('Wrecked', 'Back in three seconds', 1.6) }
}
