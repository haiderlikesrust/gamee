import type { Fighter, Intent } from './fighter'
import { clamp, lerp } from './math'

// The computer opponent. It sees the other fighter late, guards by chance,
// backs off after its own attacks, learns when the same move comes again and
// again, and gets every one of these better with skill.

const KIND: Record<string, string> = { light: 'light', light2: 'light', heavy: 'heavy', lowLight: 'low', lowHeavy: 'low', rush: 'heavy' }

export class Brain {
  /** 0 falls over by itself, 0.5 is a fair fight, 1 is hard to touch. */
  skill: number
  private clock = 0
  private seen = ''; private sawAt = 0; private react = 0
  private guardT = 0; private guardLow = false; private guardAgain = 0
  private plan: 'near' | 'far' | 'press' | 'wait' = 'near'; private planT = 0; private gap = 1.6
  private nextHit = 0.6; private chain = 0; private pressure = 0; private jumpX = 0; private jumpT = 0; private punish = 0
  private guarded = 0; private lowT = 0; private before = 'free'
  private habit = ''; private habitN = 0; private habitT = 0; private duckT = 0
  constructor(skill: number, private rnd: () => number = Math.random) { this.skill = clamp(skill) }
  private chance(lo: number, hi: number, k = this.skill) { return this.rnd() < lerp(lo, hi, k) }

  /** Fills `i` with what `me` does this step. bolt is the distance of an incoming bolt, or Infinity. */
  think(dt: number, me: Fighter, foe: Fighter, i: Intent, bolt = Infinity, ease = 0) {
    const k = clamp(this.skill - ease) ** 1.3, dir = Math.sign(foe.x - me.x) || me.dir, d = Math.abs(foe.x - me.x) - me.half - foe.half, unit = me.H / 1.8, poke = (me.moves.light!.reach * me.H - me.half) * 0.92
    this.clock += dt
    i.x = 0; i.y = 0; i.block = i.light = i.heavy = i.special = i.grab = i.dash = false
    if (!me.arenaLive || foe.state === 'done') return
    this.guardT -= dt; this.planT -= dt; this.nextHit -= dt; this.jumpT -= dt; this.punish -= dt; this.lowT -= dt
    this.guarded = Math.max(0, this.guarded - dt * 0.25)

    // ---- Notice what the other one does, after a human pause ----
    const now = foe.state === 'attack' ? foe.moveName + foe.count : ''
    this.habitN = Math.max(0, this.habitN - dt * 0.4); this.habitT -= dt; this.duckT -= dt
    if (now !== this.seen) {
      const kind = now ? KIND[foe.moveName] ?? '' : ''
      if (kind) { if (kind === this.habit) this.habitN = Math.min(5, this.habitN + 1); else if ((this.habitN -= 1) <= 0) { this.habit = kind; this.habitN = 1 } }
      this.seen = now; this.sawAt = this.clock; this.react = lerp(0.34, 0.1, k) * (0.8 + this.rnd() * 0.5)
    }
    if (now && this.react >= 0 && this.clock - this.sawAt >= this.react) {
      this.react = -1
      const m = foe.move
      if (m && d < m.reach * foe.H + 0.7 * unit + (m.step ?? 0) * 0.16 && this.rnd() < lerp(0.12, 0.86, k)) {
        this.guardT = Math.max(0.2, m.seconds - foe.t + 0.05)
        const right = m.guard === 'low'
        this.guardLow = this.rnd() < lerp(0.45, 0.97, k) ? right : !right
      }
    }
    if (bolt < 4.2 * unit && this.guardAgain <= 0) { this.guardAgain = 0.9; if (this.chance(0.25, 0.92, k)) { if (bolt > 1.6 && this.rnd() < 0.45) this.leap(dir) ; else { this.guardT = 0.6; this.guardLow = false } } }
    this.guardAgain -= dt
    // A missed or blocked move leaves an opening.
    if (foe.state === 'attack' && foe.move && foe.t / foe.move.seconds > 0.62 && foe.touched !== 2 && this.punish <= -1 && d < poke + 0.55 * unit) { this.punish = this.chance(0.05, 0.85, k) ? 0.3 : -0.4 }
    if (me.state === 'guard') this.guarded = 0

    const open = foe.safe <= 0 && foe.state !== 'down' && foe.state !== 'rise' && foe.state !== 'held'
    // ---- Keep a combo going ----
    if (me.state === 'attack') {
      if (me.touched && this.chain > 0 && me.t > 0.08) { this.chain--; const r = this.rnd(); if (me.moveName === 'light' || (me.moveName === 'lowLight' && r < 0.4)) i.light = true; else if (me.meter >= 0.34 && this.chance(0.1, 0.7, k)) i.special = true; else i.heavy = true; if (me.touched === 1) { this.guarded++; if (this.chance(0, 0.8, k)) this.chain = 0 } }
      return
    }
    const before = this.before; this.before = me.state
    if (me.state !== 'free' && me.state !== 'guard') { if (me.state === 'down') i.x = this.chance(0, 0.5, k) ? -dir : 0; return }

    // Free again: answer a move that bounced off the guard, or cover up after a blow.
    if (me.state === 'free' && before === 'guard' && foe.state === 'attack' && foe.touched === 1 && d < poke * 1.05 && this.chance(0, 0.92, k)) {
      this.guardT = 0; this.combo(k); const slow = foe.move !== null && foe.move.seconds - foe.t > 0.26
      if (slow && me.meter >= 0.34 && this.chance(0, 0.5, k)) i.special = true; else if (slow && this.rnd() < 0.6) i.heavy = true; else i.light = true
      return
    }
    if (me.state === 'free' && before === 'hurt' && d < poke + 0.5 * unit && this.chance(0.04, 0.9, k)) { this.guardT = 0.24 + this.rnd() * 0.2; this.guardLow = this.rnd() < 0.28 }

    // ---- Guard ----
    if (this.guardT > 0) { i.block = true; if (this.guardLow) i.y = -1; return }
    if (!me.grounded) { i.x = this.jumpX; if (d < 1.1 * unit && me.vy < 1 && this.nextHit < 0.3) { this.nextHit = 0.4; if (this.rnd() < 0.6) i.heavy = true; else i.light = true; this.chain = 2 } return }
    if (this.jumpT > 0) { i.y = 1; i.x = this.jumpX; return }
    if (this.lowT > 0) i.y = -1

    // The same thing over and over has an answer: duck under punches and sweep, guard kicks and hit back.
    if (this.habitN > 2.2 && this.habitT <= 0 && d < 1.4 * unit) {
      this.habitT = 0.55
      if (this.chance(0.02, 1, k)) { if (this.habit === 'light') this.duckT = 0.55; else { this.guardT = 0.5; this.guardLow = this.habit === 'low' } }
    }
    if (this.duckT > 0) { i.y = -1; if (open && d < me.moves.lowHeavy!.reach * me.H * 0.95 && this.duckT < 0.5) { i.heavy = true; this.duckT = 0 } return }

    // ---- Attack ----
    if (this.punish > 0 && open && d < poke) { this.punish = -0.5; this.combo(k); if (me.meter >= 0.34 && this.chance(0, 0.4, k)) i.special = true; else if (this.rnd() < 0.4) i.heavy = true; else i.light = true; return }
    if (!foe.grounded && foe.state !== 'launched' && d < 1.7 * unit && foe.vy < 1 && this.nextHit < 0.35) {
      // Someone falls in from above.
      this.nextHit = 0.55
      if (this.chance(0.05, 0.65, k)) { if (me.special === 'rise' && me.meter >= 0.34) i.special = true; else i.heavy = true; return }
      if (this.chance(0.1, 0.8, k)) { this.guardT = 0.45; this.guardLow = false; return }
    }
    if (this.nextHit <= 0 && open) {
      if (d < poke) {
        this.nextHit = lerp(1.15, 0.34, k) * (0.7 + this.rnd() * 0.8); this.pressure++
        const r = this.rnd()
        if (r < 0.1 + Math.min(0.4, this.guarded * 0.22) && d < 0.42 * unit) { i.grab = true; this.guarded = 0; return }
        this.combo(k)
        if (r < 0.52) i.light = true; else if (r < 0.7) i.heavy = true; else { i.y = -1; if (r < 0.88) i.light = true; else i.heavy = true; this.lowT = 0.2 }
        if (this.pressure > 2 + this.rnd() * 3) { this.pressure = 0; this.plan = 'far'; this.planT = lerp(1.7, 0.6, k); this.nextHit = this.planT }
        return
      }
      if (me.meter >= 0.34 && this.chance(0.004, 0.022, k) && (me.special === 'bolt' ? d > 1.8 * unit : me.special === 'rush' ? d > 0.6 * unit && d < 2.3 * unit : false)) { i.special = true; this.nextHit = 0.7; return }
    }

    // ---- Footwork ----
    if (this.planT <= 0) {
      const r = this.rnd()
      this.plan = r < lerp(0.4, 0.62, k) ? 'press' : r < 0.78 ? 'near' : r < 0.92 ? 'wait' : 'far'
      this.planT = 0.35 + this.rnd() * lerp(1.3, 0.7, k); this.gap = poke + (0.35 + this.rnd() * 0.7) * unit
      if (d > 2.2 * unit && this.rnd() < 0.2) this.leap(dir)
      else if (d > 1.6 * unit && this.plan === 'press' && this.chance(0, 0.4, k)) { i.dash = true; i.x = dir }
      else if (d < 0.8 * unit && this.plan === 'far' && this.rnd() < 0.4) { i.dash = true; i.x = -dir }
    }
    if (i.y < 0) return
    if (this.plan === 'press') i.x = d > poke * 0.8 ? dir : 0
    else if (this.plan === 'near') i.x = d > this.gap + 0.12 ? dir : d < this.gap - 0.2 ? -dir : 0
    else if (this.plan === 'far') i.x = d < 2.6 * unit ? -dir : 0
  }
  private combo(k: number) { this.chain = this.rnd() < lerp(0.2, 0.95, k) ? 1 + Math.floor(this.rnd() * lerp(1, 3.4, k)) : 0 }
  private leap(dir: number) { this.jumpT = 0.06; this.jumpX = dir }
}
