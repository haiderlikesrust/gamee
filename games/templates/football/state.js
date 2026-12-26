import { clamp } from '@ploot/engine'
import { kickoffPlace } from './arena.js'
import { apart, Figure } from './figure.js'
import { createTouch } from './touch.js'

// The match as every screen sees it: ten figures, who steers which one, and who has the ball.

/** People take these places one after the other. The goal is the last one. */
const FIRST = [4, 2, 3, 1, 0]

export function createState(ctx, arena, { figures, tune }) {
  const g = { arena, tune, figs: [0, 1].map((s) => Array.from({ length: figures }, (_, i) => new Figure(s, i))), puppets: [], ball: null, holder: null, last: null, lastOf: [null, null], pass: null, free: null, first: 0, opened: true }
  g.all = g.figs.flat()
  const owners = [[], []], seen = { a: null, b: null }
  /**
   * Who steers whom. The first person of a side also thinks for everybody nobody has taken, the others only for their own figure.
   * A side without people is led by its first computer. Every screen comes to the same answer, so nobody has to ask.
   */
  g.claims = () => {
    for (const side of [0, 1]) {
      const all = g.puppets.filter((p) => p.seat.side === side), people = all.filter((p) => p.seat.there && !p.seat.out), lead = people[0] ?? all.find((p) => p.seat.bot) ?? all[0] ?? null
      for (let i = 0; i < figures; i++) owners[side][i] = lead
      for (let k = people.length - 1; k >= 0; k--) if (people[k].who >= 0 && people[k].who < figures) owners[side][people[k].who] = people[k]
      for (const p of all) p.lead = p === lead
    }
  }
  /** The puppet that steers a figure, and whether that is this screen. */
  g.owner = (f) => owners[f.side][f.i]
  g.mine = (f) => { const p = owners[f.side][f.i]; return !!p && ctx.room.mine(p.seat) }
  /** Somebody else in person steers him. */
  g.taken = (f, by) => { const p = owners[f.side][f.i]; return !!p && p !== by && p.seat.there && p.who === f.i }
  /** A person steers him, whoever it is. */
  g.steered = (f) => { const p = owners[f.side][f.i]; return !!p && p.seat.there && p.who === f.i }
  /**
   * In a match somebody may have put his phone down. Whoever has stood still for a while is not counted on: the computers of his side
   * go for the ball, those of the other side take it from him. Every screen sees that from his figure. His own one knows his keys.
   */
  g.asleep = (f) => ctx.room.together && g.steered(f) && f.still > 2.5 && (!g.mine(f) || g.rests > 2.5)
  /** Since when he has pressed nothing while the ball was rolling. Whoever has not begun yet is not here either. What computers do then is not his. */
  g.here = () => !ctx.room.together || (g.gone ?? 99) < 5
  const watch = (dt) => {
    const on = g.ball.score.phase === 'play' && !g.ball.held, { input } = ctx
    const keys = Math.hypot(input.move.x, input.move.y) > 0.12 || ['pass', 'long', 'shot', 'change', 'sprint'].some((k) => input.down(k))
    g.rests = !on || keys ? 0 : (g.rests ?? 0) + dt; g.gone = keys ? 0 : (g.gone ?? 99) + (on ? dt : 0)
    for (const f of g.all) f.still = !on || !g.steered(f) || f.speed > 0.5 ? 0 : (f.still ?? 0) + dt
  }
  /** Where people begin, one after the other. */
  g.seatPeople = () => { for (const side of [0, 1]) g.puppets.filter((p) => p.seat.side === side && p.seat.there).forEach((p, k) => { p.who = FIRST.filter((i) => i < figures)[k] ?? -1 }); for (const p of g.puppets) if (!p.seat.there) p.who = -1; g.claims() }

  /**
   * Somebody comes back into a match that is on, and at once figures are his that he has not seen yet. He asks where they stand, and
   * the first of the others who sits here tells him. Until then nobody hears of them from him.
   */
  g.meet = () => {
    let next = 0, tries = 0, mark = -1
    const tells = (seat) => g.puppets.find((p) => p.seat.there && p.seat !== seat)
    g.late = () => { for (const f of g.all) f.known = false; next = ctx.time.now + 0.25; tries = 0 }
    ctx.room.on('where', ([n], seat) => { const says = tells(seat); if (says && ctx.room.mine(says.seat) && g.all.every((f) => f.known)) ctx.room.send('spots', [n, ...g.all.flatMap((f) => [Math.round(f.x * 100), Math.round(f.z * 100)])], { as: says.seat, now: true }) })
    // Only from him who was asked, and only places on the pitch.
    ctx.room.on('spots', ([n, ...at], seat) => { if (n !== mark || seat !== tells(g.me.seat)?.seat || at.length !== g.all.length * 2 || !at.every(Number.isFinite)) return; g.all.forEach((f, k) => { if (!f.known) { f.put(at[k * 2] / 100, at[k * 2 + 1] / 100, f.side ? Math.PI : 0); arena.inside(f) } }) })
    g.ask = () => {
      const t = ctx.time.now; if (t < next || !g.all.some((f) => !f.known)) return
      next = t + 0.5; if (tries++ > 5 || !tells(g.me.seat)) { for (const f of g.all) if (!f.known) { const k = kickoffPlace(arena, f.side, f.i, false); f.put(k.x, k.z, k.yaw) } return }
      mark = Math.round(t * 1000); ctx.room.send('where', [mark], { now: true })
    }
  }

  /** 0 to 1, how well he does things. */
  g.skill = (f) => { const p = g.owner(f); return p?.seat.there && p.who === f.i ? tune.human : f.keeper ? tune.keepers[f.side] : tune.skills[f.side] }

  /** 0: nobody of a side can get to a ball that goes from a to b with speed v. 1: he only has to put his foot out. */
  g.closed = (ax, az, bx, bz, side, v = 12, keeper = true) => {
    const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1; let most = 0
    for (const o of g.figs[side]) {
      if (o.down || (!keeper && o.keeper)) continue
      const px = o.x + o.vx * 0.15 - ax, pz = o.z + o.vz * 0.15 - az, k = (px * dx + pz * dz) / l; if (k < 0.4 || k > l + 1) continue
      const d = Math.abs(px * dz - pz * dx) / l, reach = 0.75 + (k / v) * 4.2; most = Math.max(most, clamp((reach - d) / 1.1 + 0.15))
    }
    return most
  }

  const possess = () => {
    const { ball } = g, B = ball.position, V = ball.velocity, side = ball.last?.side, was = g.holder; g.holder = null
    if (ball.held || side === undefined || ball.score.phase !== 'play') return
    const hands = g.all.find((f) => f.keeper && f.holding); if (hands) { g.holder = hands; return }
    if (B.y > 1.1) return
    let near = null, d = 1.3
    for (const f of g.figs[side] ?? []) {
      if (f.down || f.cool > 0 || (f.t < 0.45 && f.t > 0.1 && ['pass', 'shot', 'chip', 'volley', 'header'].includes(f.doing)) || (g.pass && g.pass.to !== f)) continue
      const l = Math.hypot(f.x - B.x, f.z - B.z) - (f === was ? 0.15 : 0); if (l < d && Math.hypot(V.x - f.vx, V.z - f.vz) < 8.5) { d = l; near = f }
    }
    g.holder = near
  }

  /** One step of the pitch, for everything this screen steers. Before it everybody has said where he wants to go. */
  g.step = (dt) => {
    const { ball } = g, B = ball.position; seen.x = B.x; seen.z = B.z; if (ctx.room.together) watch(dt)
    if (g.pass && (g.pass.until < ctx.time.now || ball.score.phase !== 'play')) g.pass = null
    for (const f of g.all) if (g.mine(f) && f.known) f.step(dt, arena, { run: tune.run * g.pace(f), sprint: tune.sprint * g.pace(f), tire: tune.tire, ball: seen, has: g.holder === f && !f.holding })
    for (let i = 0; i < g.all.length; i++) for (let j = i + 1; j < g.all.length; j++) { const a = g.all[i], b = g.all[j]; if (Math.abs(a.x - b.x) < 0.7 && Math.abs(a.z - b.z) < 0.7) apart(a, b, g.mine(a), g.mine(b)) }
    possess()
    // One after the other, and the nearest one first: he is the one who gets it.
    const order = g.all.filter((f) => g.mine(f) && f.known).map((f) => [Math.hypot(f.x - B.x, f.z - B.z), f]).sort((a, b) => a[0] - b[0])
    for (const [, f] of order) { const t = ball.line.touches.length; g.touch.step(f); if (ball.line.touches.length !== t) possess() }
    for (const p of g.puppets) if (ctx.room.mine(p.seat)) p.stand()
  }
  /** Computers have no more in their legs than people, whatever these have bought. */
  g.pace = (f) => { const p = g.owner(f); return p?.seat.there && p.who === f.i ? p.pace ?? 1 : tune.paces[f.side] }
  /** Once the ball is there. */
  g.kickOff = (ball) => { g.ball = ball; g.touch = createTouch(ctx, g) }
  return g
}
