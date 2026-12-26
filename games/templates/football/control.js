import { clamp } from '@ploot/engine'
import { way } from './arena.js'

// The person at the stick. He steers one figure: the one who has the ball, or the one who can do most about it. The pass takes him
// along to whoever gets it. In defence he changes by hand, and by himself only when his figure is far away from everything.

export function createControl(ctx, g, me) {
  const { ball } = g, B = ball.position, side = me.seat.side, s = way(side), team = g.figs[side], now = () => ctx.time.now
  let changed = -9, charge = -1, hand = -9
  const dist = (f) => Math.hypot(f.x - B.x, f.z - B.z), free = (f) => !!f && !g.taken(f, me)
  const take = (f, by = false) => { if (!free(f) || f === me.fig) return false; const o = me.fig; if (o) { o.want = null; o.run.sprint = false; o.run.face = null } me.who = f.i; f.want = null; f.mind = {}; g.claims(); changed = now(); if (by) hand = now(); charge = -1; ctx.audio.play('switch', { volume: by ? 0.5 : 0.25 }); return true }

  /** Whom the next press of the key brings: the one who gets to the ball first, or the next one after him. */
  function next() {
    const all = team.filter((f) => free(f) && !f.down && !f.keeper).sort((a, b) => a.eta + ((a.z - B.z) * s > 1 ? 0.5 : 0) - b.eta - ((b.z - B.z) * s > 1 ? 0.5 : 0))
    return all[0] === me.fig ? all[1] : all[0]
  }
  function pick() {
    const f = me.fig, h = g.holder, t = now()
    // Nobody at the keys: the others play on, and the first key brings him the ball again.
    if (f && !f.keeper && ctx.room.together && g.rests > 2.5) return
    if (h?.side === side) { if (h !== f) take(h); return }
    if (g.pass?.to.side === side) { if (g.pass.to !== f) take(g.pass.to); return }
    if (!f || (f.keeper && !f.holding && !g.taken(f, null))) { take(next()); return }
    // Nobody has it, or they have it.
    const r = g.race[side]; if (!r || r === f || r.keeper || t - changed < 0.7 || t - hand < 2.2) return
    const lost = f.down || f.eta - r.eta > (h ? 0.75 : 0.45); if (lost) take(r)
  }

  return {
    take, side,
    /** How far he has drawn back for a shot, 0 to 1, or -1. */
    get power() { return charge < 0 ? -1 : clamp(charge / 0.75) },
    step(dt) {
      const { input } = ctx; if (ball.held && ball.score.phase !== 'count') { charge = -1; return }
      if (g.puppets.filter((p) => p.seat.side === side && p.seat.there).length < team.length) pick()
      if (input.pressed('change') && !g.holder?.holding) { const n = next(); if (n && g.holder !== me.fig) take(n, true) }
      // Two people wanted the same one at the same moment: the first of the side keeps him.
      if (me.fig && g.taken(me.fig, me)) { me.who = -1; const n = next(); if (n) take(n) }
      const f = me.fig; if (!f || !g.mine(f)) return
      // The stick as seen from this side of the pitch.
      const x = input.move.y * s, z = input.move.x * s, m = Math.min(1, Math.hypot(x, z)), dir = m > 0.25 ? { x: x / m, z: z / m } : null, { run } = f
      const has = g.holder === f, coming = g.pass?.to === f, sprint = input.down('sprint') || (input.device === 'touch' && m > 0.94 && !f.keeper)
      if (!f.plan || f.plan.name === 'touch') run.face = null
      run.x = m > 0.12 ? x : 0; run.z = m > 0.12 ? z : 0; run.sprint = sprint
      if (!has && !f.holding && f.mx !== undefined && !ball.held) {
        // Meets a pass by himself, and a push of the stick roughly towards the ball goes exactly there.
        const dx = f.mx - f.x, dz = f.mz - f.z, l = Math.hypot(dx, dz) || 1, theirs = g.holder && g.holder.side !== side
        if (coming && (m < 0.2 || (dir && (dir.x * dx + dir.z * dz) / l > 0.1))) { const k = l < 0.3 ? 0 : clamp(l / 0.8, 0.35, 1); run.x = (dx / l) * k; run.z = (dz / l) * k; run.sprint = sprint || l > 3 }
        else if (dir && !theirs && (dir.x * dx + dir.z * dz) / l > 0.75 && l < 9) { run.x = (dx / l) * m; run.z = (dz / l) * m }
        if (theirs && !sprint && dist(f) < 3) run.face = Math.atan2(B.x - f.x, B.z - f.z)
      }
      if (ball.held) { run.x = run.z = 0; charge = -1; return }
      const ours = has || coming || (!g.holder && f === g.race[side] && f.eta < 1), wish = (kind, o = {}) => { f.want = { kind, dir, until: now() + 0.7, ...o } }
      if (f.holding) { if (input.pressed('pass') || input.pressed('long')) g.touch.throwOut(f, { dir, long: input.pressed('long') }); return }
      if (input.pressed('pass')) { if (ours) wish('pass'); else g.touch.tackle(f) }
      if (input.pressed('long')) { if (ours) wish('long'); else g.touch.tackle(f) }
      if (input.pressed('shot')) { if (ours) charge = 0; else g.touch.slide(f) }
      if (charge >= 0) {
        charge += dt
        if (!ours && !f.plan) charge = -1
        else if (!input.down('shot') || charge > 0.95) { const p = clamp(charge / 0.75); charge = -1; wish('shot', { power: p, aim: dir ? clamp(dir.x * 1.35, -1, 1) : null }) }
      }
    },
    reset() { charge = -1; changed = hand = -9 },
  }
}
