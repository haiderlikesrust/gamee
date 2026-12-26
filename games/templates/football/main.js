import { clamp, defineGame, stands, THREE } from '@ploot/engine'
import manifest from './manifest.json'
import { createArena, way } from './arena.js'
import { createState } from './state.js'
import { Puppet } from './puppet.js'
import { createBrains } from './brains.js'
import { createKeepers } from './keeper.js'
import { createControl } from './control.js'
import { createCamera } from './camera.js'
import { createMatch } from './match.js'
import { createMood } from './mood.js'
import { createLook } from './look.js'
import { buildBall, buildFloor, buildMarks } from './floor.js'
import { buildShell } from './shell.js'
import { hangPosters } from './posters.js'
import { createPeople } from './people.js'
import { createFeel } from './feel.js'
import { createReplay } from './replay.js'
import { createTitle } from './title.js'
import { createTips } from './tips.js'
import { makeSounds } from './sounds.js'

// Football, five against five, between boards. This file puts the parts together.

/** Metres between the boards and the first row. */
const OUT = 3.4, STEP = 1 / 60
let arena, ball, crowd, look, marks, people, title, net, g, written = ''
/** What runs along the boards: the coin of this game, its name, and the night. */
const boards = (ctx) => { if (written === ctx.coin.symbol) return; written = ctx.coin.symbol; look.write([written, ctx.manifest.title, written, 'Cup night']) }

export default defineGame({
  manifest,
  view: createTitle.view,
  setup(ctx) {
    const { theme } = ctx; arena = createArena(ctx.num('pitchSize'))
    // An evening under floodlights. The sky only colours what the lamps leave out.
    ctx.light.set({ mood: 'dusk', lamps: '#fff3e2', sunHeight: 1.12, sunTurn: 0.7, sunPower: 1.7, haze: 0.35, post: { motionBlur: 0 } })
    look = createLook(theme); makeSounds(ctx); buildFloor(ctx, arena, look); buildShell(ctx, arena, look); boards(ctx)
    ball = buildBall(ctx, ctx.num('ballSize')); net = ball.clone(); net.visible = false; ctx.scene.add(net); marks = buildMarks(ctx, theme.accent)
    crowd = stands(ctx, { half: [arena.HW + OUT, arena.HL + OUT + 1.6], corner: arena.R + OUT, from: 1.5, rows: 24, rise: 0.5, light: 1.7, colors: [theme.primary, theme.secondary] })
    if (ctx.signs) hangPosters(ctx, arena, OUT - 0.25)
    ctx.physics.add({ at: [0, -1, 0], size: [arena.HW * 2 + 40, 1, arena.HL * 2 + 40] })
    people = createPeople(ctx, [theme.primary, theme.secondary]); title = createTitle(ctx, people, ball)
    ctx.input.bind('shot', { keys: ['Mouse0', 'KeyK'], pad: [2, 1], touch: 'Shoot', big: true }).bind('pass', { keys: ['Space', 'KeyJ'], pad: [0], touch: 'Pass' }).bind('long', { keys: ['Mouse2', 'KeyL'], pad: [3], touch: 'Long' })
      .bind('change', { keys: ['KeyE', 'KeyQ'], pad: [4], touch: 'Change' }).bind('sprint', { keys: ['ShiftLeft', 'ShiftRight'], pad: [5, 7] })
  },

  startRun(ctx) {
    title.show(false); boards(ctx); net.visible = false
    const { coin, room, theme } = ctx, num = (k) => ctx.num(k), figures = clamp(Math.round(num('figures')), 3, 5), skill = room.together ? num('roomSkill') : num('mateSkill')
    room.alone('fight', 0, 1); ctx.hud.layout({ messages: 0.2 })
    const tune = { run: num('runSpeed'), sprint: num('runSpeed') * num('sprintBoost'), tire: num('tiring'), shot: num('shotPower'), gravity: 9.8 * num('gravity'), slides: num('slides') > 0, human: num('passHelp'), skills: [skill, skill], paces: [1, 1], keepers: [num('keeperSkill'), num('keeperSkill')] }
    const seats = room.fill(room.together ? 8 : 2)
    g = createState(ctx, arena, { figures, tune })
    Object.assign(g, { look, crowd, people, colorOf: (s) => (room.together ? seats.find((q) => q.side === s)?.color ?? '#888888' : s === room.me.side ? theme.primary : theme.secondary), alike: (a, b) => { const x = new THREE.Color(a), y = new THREE.Color(b); return Math.hypot(x.r - y.r, x.g - y.g, x.b - y.b) < 0.28 } })
    g.puppets = seats.map((seat) => room.bind(new Puppet(ctx, seat, g), seat, Puppet.TRAVELS))
    const me = (g.me = g.puppets.find((p) => p.seat.me) ?? g.puppets[0]); g.side = me.seat.side; g.seatPeople()
    g.repaint = (colors, kits) => { look.paint(colors); crowd.colors(colors[0], colors[1]); people.wear(kits); boot() }
    /** What was bought: legs, a harder shot, more breath. */
    g.fit = () => { me.pace = clamp(coin.effect('speed'), 1, 1.12); me.hard = clamp(coin.effect('damage'), 1, 1.25); me.lung = clamp(1 + coin.bonus('health') / 150, 1, 1.8) }; g.fit()
    const boot = () => { for (const p of g.puppets) if (p.seat.there) { const k = p.seat.look('skin'), gold = p === me && coin.unlocked('gold'); if (k > 0 || gold) people.boots(p.seat.side, p.who, gold ? '#e8b63a' : BOOTS[Math.round(k) % BOOTS.length]) } }
    ctx.vehicles.push(...g.puppets); ctx.player = me
    const ground = ctx.num('ballSize')
    g.ball = room.ball({
      radius: ground, mesh: ball, kicks: (by, at, from, late) => { const most = 2.6 + late * 0.17, near = (p) => Math.hypot(at[0] - p.x, at[2] - p.z) < most; return near(from) || g.figs[by.side].some((f) => near(f)) }, gravity: tune.gravity, bounce: num('ballBounce'), grip: 0.45, roll: 0.42, drag: 0.03, most: 38, walls: arena.walls,
      goals: [{ side: 0, in: (p) => p.z < -arena.HL - ground }, { side: 1, in: (p) => p.z > arena.HL + ground }],
      onHit(h) {
        const { side } = h.by, f = g.holder
        if (f && f.side !== side) { if (g.mine(f)) { f.cool = 0.45; if (f.plan) f.plan = null } if (f.side === g.side) g.match.lost() }
        if (g.pass && g.pass.to.side !== side) { if (g.pass.to.side === g.side) g.match.lost(); g.pass = null }
        g.feel.hit(h)
      },
      onWall: (at, n, f) => g.feel.wall(at, n, f),
    })
    g.kickOff(g.ball); g.brains = createBrains(ctx, g); g.keepers = createKeepers(ctx, g); g.control = createControl(ctx, g, me); g.mood = createMood(ctx, g); g.replay = createReplay(ctx, g); g.tips = createTips(ctx, g)
    g.camera = me.camera = createCamera(ctx, g, me); g.match = createMatch(ctx, g); g.feel = createFeel(ctx, g)
    if (room.together) g.meet(); g.back = room.together && room.quiet
    // Nobody falls because somebody says so: one of the others has to be there, and nobody is brought down again and again.
    room.on('trip', ([side, i], seat) => { const f = g.figs[side]?.[i], t = ctx.time.now; if (!f || !g.mine(f) || f.down || t - (f.fallen ?? -9) < 3 || !g.figs[1 - side].some((o) => g.owner(o)?.seat === seat && !o.keeper && o.doing === 'slide' && Math.hypot(o.x - f.x, o.z - f.z) < 2.6)) return; f.fallen = t; f.plan = f.want = null; f.start(f.speed > 3 ? 'trip' : 'knock') })
    room.on('pass', ([side, i, x, z], seat) => { const to = g.figs[side]?.[i]; if (to && !room.mine(seat) && seat?.side === side) g.pass = { to, x: x / 10, z: z / 10, until: ctx.time.now + 2 } })
    ctx.run.own({ stop() { marks.hide(); net.visible = false } })
    g.match.begin()
  },

  update(dt, ctx) {
    const { room } = ctx, { score } = g.ball, live = score.phase === 'play' && !g.ball.held
    g.claims()
    if (room.together && !room.quiet) { if (g.back) { g.back = false; g.late() } g.ask() }
    // Every screen sees the kick-off by the ball. A soft touch of somebody else makes no hit here.
    if (live && !g.opened && g.ball.last) { g.opened = true; g.began = ctx.time.now }
    if (live) {
      g.brains.step(); g.control.step(dt)
      for (const f of g.all) {
        if (!g.mine(f) || !f.known) continue
        const mine = f === g.me.fig
        if (f.keeper) g.keepers.step(f, mine && !!room.me.there); else if (!mine) g.brains.think(f, dt)
      }
      opening(ctx)
    } else { g.control.step(dt); g.mood.step(dt) }
    g.step(dt)
    draw(ctx, dt, score)
    // Alone nobody has to watch a goal to the end.
    g.since = score.phase === 'goal' ? (g.since ?? 0) + dt : 0; if (g.since > 1.9 && !room.together && ctx.input.pressed('pass')) score.goOn()
    g.match.show(); g.tips.update(dt, score.phase); g.feel.update(dt)
  },

  /** Behind the title and the result. */
  idle(dt, ctx) {
    boards(ctx); look.uniforms.uClock.value = ctx.time.real; look.frame(dt)
    if (ctx.hud.screen === 'title') title.update(dt)
  },

  endRun: () => g.match.facts(),

  bot(ctx) {
    const f = g.me.fig, { bot } = ctx, s = way(g.side); if (!f || !g.ball) return
    // It thinks like a computer and does it with the same keys as a person.
    const h = g.holder, t = ctx.time.now, plan = (g.bot ??= { shot: 0, dir: null, until: 0, wait: 0 })
    if (g.ball.held) { bot.move(0, 0); bot.hold('shot', false); return }
    let dir = { x: 0, z: 0 }, sprint = false
    if (h === f && !f.holding) {
      const keep = { ...g.touch }, asked = []; g.touch.shoot = (_, p, aim) => asked.push(['shot', p, aim]); g.touch.pass = (_, o) => asked.push(['pass', o.to]); g.touch.long = (_, o) => asked.push(['long', o.to])
      g.brains.carry(f, 0.7); Object.assign(g.touch, keep); dir = { x: f.run.x, z: f.run.z }; sprint = f.run.sprint
      if (asked[0] && plan.shot <= t) { const [k, a, b] = asked[0]; if (k === 'shot') { plan.shot = t + 0.12 + a * 0.6; plan.dir = b === null ? null : { x: b, z: s * 0.3 } } else { const d = { x: a.x + a.vx * 0.3 - f.x, z: a.z + a.vz * 0.3 - f.z }, l = Math.hypot(d.x, d.z) || 1; plan.dir = { x: d.x / l, z: d.z / l }; plan.until = t + 0.15; bot.press(k) } }
    } else if (f.holding) { if (t > plan.wait) { plan.wait = t + 2; bot.press('pass') } } else {
      const theirs = h && h.side !== g.side, x = theirs ? g.ball.position.x + h.vx * 0.3 : f.mx ?? 0, z = theirs ? g.ball.position.z + h.vz * 0.3 - s * 0.7 : f.mz ?? 0, dx = x - f.x, dz = z - f.z, l = Math.hypot(dx, dz) || 1
      dir = { x: dx / l, z: dz / l }; sprint = l > 2.5; if (theirs && l < 1.3 && t > plan.wait) { plan.wait = t + 0.7; bot.press('pass') } if (theirs && l > 9 && t > plan.wait) { plan.wait = t + 1.2; bot.press('change') }
    }
    if (plan.until > t || plan.shot > t) dir = plan.dir ?? dir
    bot.hold('shot', plan.shot > t); bot.hold('sprint', sprint); bot.move(dir.z * s, dir.x * s)
  },
})

const BOOTS = ['#f2f2f0', '#e8503a', '#2f8fe0', '#d9e021', '#8a4fd0', '#1fb894', '#f08a1e', '#ff5fa2', '#101216', '#b8c4d0']

/** Kick-off: the others stay out of the circle until the ball has been played, and whoever forgets to play it is helped. */
function opening(ctx) {
  if (g.opened) return
  const { score } = g.ball, f = g.figs[g.kicks].at(-1)
  for (const o of g.figs[1 - g.kicks]) if (g.mine(o)) { const l = Math.hypot(o.x, o.z); if (l < 5.2) { o.run.x = (o.x / (l || 1)) * 0.5; o.run.z = (o.z / (l || 1)) * 0.5 } else if (o.run.x * o.x + o.run.z * o.z < 0 && l < 6) o.run.x = o.run.z = 0 }
  g.waits = (g.waitsFor === score.list.length + (g.part ?? '') ? g.waits : 0) + STEP; g.waitsFor = score.list.length + (g.part ?? '')
  if (!g.mine(f) || f.plan) return
  if (f !== g.me.fig || !ctx.room.me.there || !g.here() ? g.waits > 0.5 : g.waits > 4) { const to = g.figs[g.kicks][2] ?? g.figs[g.kicks][1]; g.touch.pass(f, { to }) }
}

/** What one picture shows, after everything has moved. */
function draw(ctx, dt, score) {
  const { me } = g, B = g.ball.mesh.position, goal = score.phase === 'goal'
  look.uniforms.uClock.value = ctx.time.real; look.frame(dt)
  // After a goal the shared ball already lies in the middle again. The one in the net is only a picture.
  if (goal && g.net) { const n = g.net; if (!n.p) { n.p = n.at.clone(); net.quaternion.copy(ball.quaternion) } if (ctx.time.now - n.t < 6) { g.ball.line.fly(n.p, n.v, n.w); if (Math.abs(n.p.z) > arena.HL + 0.8) n.v.multiplyScalar(0.9) } net.position.copy(n.p) }
  const far = goal && !!g.net; net.visible = far && !g.replay.on; ball.visible = !far && !g.replay.on
  const seen = far ? net.position : B
  g.replay.frame(dt, score.phase === 'play' || (far && ctx.time.now - g.net.t < 0.8), seen)
  if (g.replay.on) { net.visible = true; net.position.copy(g.replay.ball); people.frame(dt * g.replay.speed, g.replay.ghosts, g.replay.ball) } else people.frame(dt, g.figs, seen, g.mine)
  // Marks on the grass.
  const f = me.fig, play = score.phase === 'play' || score.phase === 'count', p = g.control.power
  if (f && play && ctx.room.me.there) { const m = people.men.find((q) => q.side === f.side && q.i === f.i); marks.me.at(m.x, m.z, 0.62, 1); marks.me.u.uFill.value = p } else marks.me.mesh.visible = false
  const to = g.pass?.to; if (play && to && to.side === g.side && to !== f) marks.to.at(to.x, to.z, 0.55, 0.8); else marks.to.mesh.visible = false
  if (play && B.y > 1.6) { const v = g.ball.velocity, G = g.tune.gravity, t = (v.y + Math.sqrt(Math.max(0, v.y * v.y + 2 * G * B.y))) / G; marks.land.at(clamp(B.x + v.x * t, -arena.HW, arena.HW), clamp(B.z + v.z * t, -arena.HL, arena.HL), 0.5, clamp((B.y - 1.6) * 0.8) * 0.8) } else marks.land.mesh.visible = false
  if (f) ctx.hud.meter('breath', 'Breath', f.breath, { icon: 'bolt', low: 0.15 })
}
