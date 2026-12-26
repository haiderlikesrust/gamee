// A small game with a shared ball: karts in a box, a goal at each end. Two sides, computers in empty places.

const side = (of: number) => ({ id: 'goals', name: `${of} v ${of}`, sides: { as: 'equal', of, count: 2 }, people: { least: 2, most: of * 2 }, goal: { is: 'most', of: 'goals' }, beaten: { then: 'back', after: 3, help: false }, rounds: { of: 1, win: 'best', swap: false }, ring: null, friendlyFire: false, roles: [], fill: of * 2, kit: { find: false, climb: false }, time: { minutes: 3, up: 'best' }, late: 'now', turns: false, join: ['alone', 'link'] }) as const
export const goalsFormat = side

export const FIELD = {
  manifest: {
    engine: 1, template: 'racer', look: 'soft', title: 'Field', tagline: 'A small game for tests.', controls: [{ keys: 'W A S D', action: 'Drive' }], scoring: { label: 'Points', maxPerSecond: 100, maxPerRun: 100000 }, params: {}, dials: [], moments: [{ key: 'goal', label: 'a goal' }],
    theme: { primary: '#e8553f', secondary: '#fff0da', accent: '#35e0d0', sky: '#6c97dc', ground: '#a9a44a', fog: '#ffc79a', time: 'day', weather: 'clear' },
    rooms: [{ way: 'versus', as: 'fight', most: 8, line: 'Most goals win', bots: true }],
    match: { most: 8, side: 4, goals: [{ is: 'most' }, { is: 'first' }], beaten: ['back'], has: ['bots', 'goals'] },
  },
  main: `
import { defineGame, vehicle, THREE, clamp } from '@ploot/engine'
import manifest from './manifest.json'
const HW = 26, HL = 40, H = 14, GW = 11, GH = 9
/** Box with a pocket at each end. */
function walls(p, n) {
  const z = Math.abs(p.z), s = Math.sign(p.z) || 1
  const mouth = Math.abs(p.x) < GW && p.y < GH
  let d = p.y; n.set(0, 1, 0)
  const take = (e, x, y, zz) => { if (e < d) { d = e; n.set(x, y, zz) } }
  take(H - p.y, 0, -1, 0); take(HW - Math.abs(p.x), -Math.sign(p.x) || 1, 0, 0)
  if (mouth && z > HL - 2) { take(GW - Math.abs(p.x), -Math.sign(p.x) || 1, 0, 0); take(GH - p.y, 0, -1, 0); take(HL + 5 - z, 0, 0, -s) } else take(HL - z, 0, 0, -s)
  return d
}
export const done = []
export const log = { goals: [], over: null, kicks: 0, hits: 0, sure: 0, whistles: 0, part: '' }
let ball, cars, wait
function drive(c, seat, ctx) {
  const at = ball.ahead(clamp(c.position.distanceTo(ball.position) / 26, 0, 1.2)), goal = seat.side === 0 ? HL : -HL
  // From behind the ball towards the goal of the others.
  const gx = at.x - 0, gz = at.z - goal, l = Math.hypot(gx, gz) || 1, bx = at.x + gx / l * 3, bz = at.z + gz / l * 3
  const near = Math.hypot(at.x - c.position.x, at.z - c.position.z) < 7, tx = near ? at.x : bx, tz = near ? at.z : bz
  let a = Math.atan2(tx - c.position.x, tz - c.position.z) - c.yaw
  a = Math.atan2(Math.sin(a), Math.cos(a))
  return [Math.abs(a) > 2.2 ? -1 : 1, clamp(-a * 2.2, -1, 1)]
}
const game = defineGame({
  manifest,
  setup(ctx) {
    ctx.physics.add({ at: [0, -2, 0], size: [HW * 2 + 20, 2, HL * 2 + 30] })
    for (const s of [1, -1]) { ctx.physics.add({ at: [s * (HW + 1), 0, 0], size: [2, 14, HL * 2 + 4] }); for (const x of [1, -1]) ctx.physics.add({ at: [x * (GW + (HW - GW) / 2), 0, s * (HL + 1)], size: [HW - GW, 14, 2] }); ctx.physics.add({ at: [0, 0, s * (HL + 6)], size: [GW * 2 + 4, 14, 2] }) }
  },
  startRun(ctx) {
    const { room } = ctx
    Object.assign(log, { goals: [], over: null, kicks: 0, hits: 0, sure: 0, whistles: 0, part: '' })
    room.alone('fight', 0, 2)
    const seats = room.fill(room.together ? 8 : 4)
    cars = seats.map((s, i) => { const c = room.bind(ctx.vehicle({ model: vehicle('kart'), at: [i * 4 - 8, 0, s.side ? 30 : -30], yaw: s.side ? Math.PI : 0, player: s.me, topSpeed: 26 }), s); c.seat = s; return c })
    ball = room.ball({ radius: 1.6, mesh: new THREE.Mesh(new THREE.SphereGeometry(1.6)), gravity: 14, walls, goals: [{ side: 0, in: (p) => p.z < -HL - 1.7 }, { side: 1, in: (p) => p.z > HL + 1.7 }], onHit: (h) => { log.hits++; if (h.sure) log.sure++ } })
    ball.start({ minutes: 3, halves: true, count: 2, cheer: 2,
      onKickoff: ({ first }) => { log.kicks++; const n = [0, 0]; for (const c of cars) { const i = n[c.seat.side]++; if (first || room.mine(c.seat)) c.teleport({ x: (i - 0.5) * 7, y: 0, z: c.seat.side ? 26 + i * 4 : -26 - i * 4 }, c.seat.side ? Math.PI : 0) } },
      onGoal: (g) => { log.goals.push([g.side, g.by ? g.by.n : null, g.assist ? g.assist.n : null]); if (g.by?.me) ctx.run.add(100) }, onWhistle: (part) => { log.whistles++; log.part = part },
      onOver: (o) => { log.over = o.winner; done.push(structuredClone(log)); if (!room.together) ctx.run.end({ title: 'Over' }) } })
  },
  update(dt, ctx) { const still = ball.held; for (const c of cars) { c.enabled = !still; if (c.driven || !ctx.room.mine(c.seat)) continue; const [t, s] = still ? [0, 0] : drive(c, c.seat, ctx); c.control(t, s) } },
  bot(ctx) { const c = cars?.find((x) => x.driven); if (!c || !ball) return; const [t, s] = drive(c, c.seat, ctx); ctx.bot.move(s, t) },
})
Object.defineProperties(game, { log: { value: log }, done: { value: done }, ball: { get: () => ball }, cars: { get: () => cars } })
export default game
`,
}
