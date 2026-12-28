import * as THREE from 'three'
import type { Loop } from '../engine/audio'
import type { Vec3 } from '../engine/math'
import type { Ctx } from '../engine/types'
import type { Mob } from '../engine/mobs'
import { spare } from './later'
import { effects, onEffects } from './smoke'
import { luck, watch } from './luck'

// The sound of a fight, computed from noise and resonances. A shot is a pressure
// wave, a burst of gas and a thump, followed by a tail that belongs to the place:
// street, room or open field. Rendering is spread over many pictures.

const SR = 44100, TAU = Math.PI * 2
let seed = 77
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const nz = () => rnd() * 2 - 1
const pick = (a: number, b: number) => a + (b - a) * rnd()

interface NoiseLayer { /** Loudness. */ g: number; /** Low-pass that slides from the first to the second value, with this time constant. */ lp?: readonly [number, number, number]; hp?: number; /** Band-pass: centre and width (0.1 narrow, 1 wide). */ bp?: readonly [number, number]; at?: number; attack?: number; decay: number }

/** A recording made of layers. Nothing is computed before run(). */
export class Tape {
  d: Float32Array
  private jobs: (() => Iterator<void> | void)[] = []; private going: Iterator<void> | null = null
  constructor(readonly seconds: number) { this.d = new Float32Array(Math.floor(seconds * SR)) }
  /** Works for a few milliseconds. True when finished. Long jobs pause at every yield, so that no picture has to wait. */
  run(ms = Infinity) {
    const t = watch()
    while (this.going || this.jobs.length) { this.going ??= this.jobs.shift()!() ?? null; if (this.going?.next().done) this.going = null; if (watch() - t > ms) break }
    return !this.jobs.length && !this.going
  }
  do(fn: (d: Float32Array) => Iterator<void> | void) { this.jobs.push(() => fn(this.d)); return this }

  /** Filtered noise with a sharp start and an exponential end. */
  noise(o: NoiseLayer) {
    return this.do(function* (d) {
      const s = Math.floor((o.at ?? 0) * SR), at = Math.max(1, (o.attack ?? 0.0004) * SR), n = Math.min(d.length - s, Math.floor(at + o.decay * 8 * SR)), fall = Math.exp(-1 / (o.decay * SR))
      let e = 1, a = 0, b = 0, c = 0, l = 0, h = 0, k = 1, kh = o.hp ? 1 - Math.exp((-TAU * o.hp) / SR) : 0, f = 0
      const q = o.bp?.[1] ?? 1; if (o.bp) f = 2 * Math.sin((Math.PI * Math.min(o.bp[0], SR / 6.5)) / SR)
      for (let i = 0; i < n; i++) {
        if (o.lp && (i & 31) === 0) k = 1 - Math.exp((-TAU * (o.lp[1] + (o.lp[0] - o.lp[1]) * Math.exp(-i / SR / o.lp[2]))) / SR)
        let x = nz()
        if (o.lp) { a += (x - a) * k; b += (a - b) * k; x = b * 1.4 }
        if (o.bp) { l += f * c; c += f * (x - l - q * c); x = c * (0.5 + q) }
        if (kh) { h += (x - h) * kh; x -= h }
        if (i < at) x *= i / at; else e *= fall
        d[s + i]! += x * e * o.g; if ((i & 4095) === 4095) yield
      }
    })
  }
  /** Falling or rising sine: the thump in a shot. */
  tone(g: number, from: number, to: number, slide: number, decay: number, at = 0, attack = 0.001) {
    return this.do(function* (d) { const s = Math.floor(at * SR), n = Math.min(d.length - s, Math.floor(decay * 8 * SR)); let p = 0; for (let i = 0; i < n; i++) { const t = i / SR; p += (to + (from - to) * Math.exp(-t / slide)) / SR; d[s + i]! += Math.sin(p * TAU) * Math.min(1, t / attack) * Math.exp(-t / decay) * g; if ((i & 4095) === 4095) yield } })
  }
  /** Pressure wave: a jump, a fast fall below zero and back. ms is the length of the push. */
  blast(g: number, ms: number, at = 0) {
    return this.do(function* (d) { const s = Math.floor(at * SR), t0 = (ms / 1000) * SR, n = Math.min(d.length - s, Math.floor(t0 * 9)); for (let i = 0; i < n; i++) { const t = i / t0; d[s + i]! += (1 - t) * Math.exp(-0.9 * t) * Math.min(1, i / 2) * g; if ((i & 4095) === 4095) yield } })
  }
  /** Something hard that rings for a moment. Real objects ring out of tune. */
  modes(g: number, freqs: readonly number[], decay: number, at = 0) {
    return this.do(function* (d) { const s = Math.floor(at * SR); for (const [j, f0] of freqs.entries()) { const f = f0 * pick(0.985, 1.015), dec = decay * pick(0.7, 1.3) / (1 + j * 0.35), n = Math.min(d.length - s, Math.floor(dec * 7 * SR)), a = (g / (1 + j * 0.45)) * pick(0.7, 1), ph = pick(0, 6); for (let i = 0; i < n; i++) d[s + i]! += Math.sin(ph + (i / SR) * TAU * f) * Math.exp(-i / SR / dec) * Math.min(1, i / 12) * a; yield } })
  }
  /** Many tiny knocks: falling grit, gravel, broken glass, crackling fire. */
  grains(o: { g: number; from?: number; to: number; count: number; low: number; high: number; decay?: number; /** Above 1 they come early and thin out. */ early?: number; ring?: boolean }) {
    return this.do(function* (d) {
      for (let j = 0; j < o.count; j++) {
        if (j % 24 === 23) yield
        const at = (o.from ?? 0) + (o.to - (o.from ?? 0)) * Math.pow(rnd(), o.early ?? 1.6), s = Math.floor(at * SR), f0 = o.low * Math.pow(o.high / o.low, rnd()), dec = (o.decay ?? 0.004) * pick(0.5, 1.6), n = Math.min(d.length - s, Math.floor(dec * 7 * SR)), a = o.g * Math.pow(rnd(), 2.2) + o.g * 0.06
        const f = 2 * Math.sin((Math.PI * Math.min(f0, SR / 6.5)) / SR), q = o.ring ? 0.03 : 0.5; let l = 0, c = 0
        for (let i = 0; i < n; i++) { const x = i < (o.ring ? 30 : n) ? nz() : 0; l += f * c; c += f * (x - l - q * c); d[s + i]! += c * a * Math.exp(-i / SR / dec) * Math.min(1, i / 8) * (o.ring ? 0.6 : 1) }
      }
    })
  }
  /** Copies of what is on the tape so far, later, quieter and duller. */
  echoes(taps: readonly (readonly [number, number, number])[]) {
    return this.do(function* (d) { const src = d.slice(); for (const [at, g, hz] of taps) { const s = Math.floor(at * SR), k = 1 - Math.exp((-TAU * hz) / SR); let a = 0, b = 0; for (let i = 0; i + s < d.length; i++) { a += (src[i]! - a) * k; b += (a - b) * k; d[i + s]! += b * g; if ((i & 4095) === 4095) yield } } })
  }
  /** Low-pass over everything. */
  dull(hz: number) { return this.do(function* (d) { const k = 1 - Math.exp((-TAU * hz) / SR); let a = 0, b = 0; for (let i = 0; i < d.length; i++) { a += (d[i]! - a) * k; b += (a - b) * k; d[i] = b; if ((i & 4095) === 4095) yield } }) }
  /** Takes the lows out. */
  thin(hz: number) { return this.do(function* (d) { const k = 1 - Math.exp((-TAU * hz) / SR); let a = 0; for (let i = 0; i < d.length; i++) { a += (d[i]! - a) * k; d[i]! -= a; if ((i & 4095) === 4095) yield } }) }
  /** Loudness over time. */
  shape(fn: (t: number) => number) { return this.do(function* (d) { let v = fn(0); for (let i = 0; i < d.length; i++) { if ((i & 63) === 0) v = fn(i / SR); d[i]! *= v; if ((i & 4095) === 4095) yield } }) }
  /** Slow uneven swelling, so a long tail rolls instead of hissing. */
  roll(depth: number, hz: number) { return this.do(function* (d) { let a = rnd(), b = rnd(), t = 0; for (let i = 0; i < d.length; i++) { t += hz / SR; if (t >= 1) { t -= 1; a = b; b = rnd() } const s = t * t * (3 - 2 * t); d[i]! *= 1 - depth * (a + (b - a) * s); if ((i & 4095) === 4095) yield } }) }
  /** Overload, the way loud things sound to an ear or a microphone. */
  drive(k: number) { return this.do(function* (d) { let top = 0; for (let i = 0; i < d.length; i++) top = Math.max(top, Math.abs(d[i]!)); yield; for (let i = 0; i < d.length; i++) { d[i] = Math.tanh((d[i]! / (top || 1)) * k); if ((i & 4095) === 4095) yield } }) }
  /** Sets the loudest point and closes the end softly. */
  end(peak = 0.92) { return this.do(function* (d) { let top = 0, m = 0; for (let i = 0; i < d.length; i++) m += d[i]!; m /= d.length; for (let i = 0; i < d.length; i++) { d[i]! -= m * Math.min(1, i / 200); top = Math.max(top, Math.abs(d[i]!)) } const f = Math.min(d.length, Math.floor(0.12 * d.length + 200)), g = peak / (top || 1); yield; for (let i = 0; i < d.length; i++) d[i]! *= g * Math.min(1, (d.length - i) / f) }) }
  /** For sounds that never stop: the end is blended into the start and cut off, so the seam cannot be heard. */
  loop(peak: number) {
    const tape = this
    return this.do(function* (d) {
      const f = SEAM * SR, n = d.length - f; let top = 0, m = 0
      for (let i = 0; i < d.length; i++) m += d[i]!; m /= d.length; yield
      for (let i = 0; i < f; i++) { const k = (i / f) * (Math.PI / 2); d[i] = (d[i]! - m) * Math.sin(k) + (d[n + i]! - m) * Math.cos(k) + m }
      for (let i = 0; i < n; i++) { d[i]! -= m; top = Math.max(top, Math.abs(d[i]!)) }
      yield; for (let i = 0; i < n; i++) d[i]! *= peak / (top || 1)
      tape.d = d.subarray(0, n)
    })
  }
}
/** Seconds that a loop loses to its blended seam. */
const SEAM = 1

type Make = (t: Tape) => Tape
interface Recipe { seconds: number; volume: number; make: Make }
const R: Record<string, Recipe> = {}
const def = (name: string, seconds: number, volume: number, make: Make) => { R[name] = { seconds, volume, make } }

// ---- Guns ---------------------------------------------------------------------
interface Bang { len: number; vol: number; /** Pressure wave in milliseconds: bigger guns push longer. */ push: number; crack: number; /** Gas noise: brightness and how long. */ gas: readonly [number, number]; bark: readonly [number, number]; thump: readonly [number, number, number]; low: number; drive: number; /** When the action clacks. 0 for none. */ clack?: number }
const BANGS: Record<string, Bang> = {
  pistol: { len: 0.36, vol: 0.5, push: 0.75, crack: 0.5, gas: [7200, 0.021], bark: [1350, 0.03], thump: [210, 82, 0.05], low: 0.35, drive: 2.3, clack: 0.045 },
  smg: { len: 0.32, vol: 0.48, push: 0.8, crack: 0.45, gas: [6200, 0.019], bark: [1050, 0.027], thump: [185, 78, 0.045], low: 0.4, drive: 2.5, clack: 0.038 },
  rifle: { len: 0.46, vol: 0.62, push: 1.05, crack: 0.9, gas: [8800, 0.027], bark: [820, 0.036], thump: [165, 62, 0.066], low: 0.6, drive: 2.9, clack: 0.052 },
  marksman: { len: 0.56, vol: 0.68, push: 1.35, crack: 1, gas: [8200, 0.033], bark: [680, 0.044], thump: [150, 54, 0.085], low: 0.75, drive: 2.8, clack: 0.06 },
  lmg: { len: 0.44, vol: 0.64, push: 1.25, crack: 0.8, gas: [7000, 0.028], bark: [640, 0.04], thump: [148, 56, 0.07], low: 0.8, drive: 3.2, clack: 0.046 },
  shotgun: { len: 0.66, vol: 0.72, push: 2.1, crack: 0.35, gas: [4800, 0.052], bark: [430, 0.06], thump: [128, 45, 0.11], low: 1.1, drive: 2.7 },
  sniper: { len: 0.85, vol: 0.8, push: 2, crack: 1.1, gas: [7600, 0.05], bark: [470, 0.066], thump: [132, 40, 0.14], low: 1.15, drive: 2.9 },
  launcher: { len: 0.8, vol: 0.62, push: 3.2, crack: 0.1, gas: [2600, 0.09], bark: [300, 0.08], thump: [118, 44, 0.12], low: 1.2, drive: 1.9 },
}
for (const [k, b] of Object.entries(BANGS)) def(`gun-${k}`, b.len, b.vol, (t) => {
  t.blast(1.5, b.push).blast(-0.55, b.push * 1.2, 0.0029).blast(0.3, b.push * 1.5, 0.0064)
    .noise({ g: b.crack * 1.5, hp: 3200, decay: 0.0034 }).noise({ g: 2.1, lp: [b.gas[0], 1100, b.gas[1]], decay: b.gas[1] }).noise({ g: 2.1, bp: [b.bark[0], 0.5], decay: b.bark[1] }).noise({ g: 0.5, bp: [b.bark[0] * 3.1, 0.7], decay: b.bark[1] * 0.7 })
    .noise({ g: b.low * 1.5, lp: [520, 150, 0.03], decay: b.thump[2] * 0.8, attack: 0.002 }).tone(b.low * 0.42, b.thump[0], b.thump[1], 0.016, b.thump[2]).drive(b.drive)
    .echoes([[0.0083, 0.2, 3800], [0.0157, 0.13, 2600]])
  if (b.clack) t.modes(0.05, [1730, 2650, 3940], 0.01, b.clack).noise({ g: 0.055, at: b.clack, hp: 1800, decay: 0.005 }).modes(0.035, [1180, 2210], 0.012, b.clack + 0.026)
  return t.end()
})
def('gun-quiet', 0.3, 0.3, (t) => t.noise({ g: 1, lp: [3400, 400, 0.02], decay: 0.03, attack: 0.002 }).tone(0.5, 150, 70, 0.02, 0.035).noise({ g: 0.25, hp: 2500, decay: 0.012 }).drive(1.4).modes(0.16, [1730, 2650, 3940], 0.011, 0.04).end())
// What the place gives back. The gun itself is not in these.
def('tail-street', 1.9, 0.34, (t) => t.noise({ g: 0.9, lp: [3600, 900, 0.02], decay: 0.02, attack: 0.002 }).echoes([[0.052, 0.8, 2900], [0.081, 0.62, 2500], [0.127, 0.6, 2000], [0.176, 0.42, 1700], [0.243, 0.42, 1300], [0.335, 0.28, 1000], [0.47, 0.2, 750]]).noise({ g: 0.62, lp: [2600, 260, 0.3], decay: 0.3, attack: 0.035 }).noise({ g: 0.9, lp: [300, 90, 0.4], decay: 0.42, attack: 0.03 }).roll(0.55, 13).end())
def('tail-room', 0.85, 0.42, (t) => t.noise({ g: 1, lp: [5200, 1500, 0.02], decay: 0.012, attack: 0.001 }).echoes([[0.0061, 0.8, 5000], [0.0113, 0.75, 4400], [0.0179, 0.66, 4000], [0.0247, 0.55, 3400], [0.0361, 0.5, 2900], [0.053, 0.4, 2300], [0.079, 0.28, 1800]]).noise({ g: 0.5, lp: [3800, 500, 0.12], decay: 0.115, attack: 0.008 }).modes(0.3, [92, 131, 187, 243], 0.09).end())
def('tail-open', 3, 0.3, (t) => t.noise({ g: 1, lp: [1100, 170, 0.35], decay: 0.55, attack: 0.05 }).noise({ g: 1.1, lp: [260, 80, 0.8], decay: 0.8, attack: 0.09 }).roll(0.7, 7).noise({ g: 0.42, at: 0.72, lp: [620, 180, 0.2], decay: 0.3, attack: 0.05 }).end())
// Far away only the lows arrive, without an edge.
def('far-rifle', 1.6, 0.5, (t) => t.noise({ g: 1.2, lp: [1500, 380, 0.05], decay: 0.05, attack: 0.004 }).tone(0.2, 135, 70, 0.03, 0.05, 0, 0.004).noise({ g: 0.42, lp: [800, 240, 0.3], decay: 0.34, attack: 0.03 }).roll(0.4, 9).end())
def('far-heavy', 2.2, 0.6, (t) => t.noise({ g: 1.2, lp: [900, 220, 0.08], decay: 0.1, attack: 0.007 }).tone(0.3, 92, 44, 0.05, 0.12, 0, 0.007).noise({ g: 0.5, lp: [520, 150, 0.4], decay: 0.5, attack: 0.05 }).roll(0.45, 6).end())
def('snap', 0.24, 0.62, (t) => t.blast(1, 0.16).blast(-0.9, 0.16, 0.00042).noise({ g: 0.75, hp: 2600, decay: 0.0032 }).noise({ g: 0.22, lp: [3400, 600, 0.03], decay: 0.036, attack: 0.002 }).drive(1.7).end())
def('whizz', 0.34, 0.4, (t) => t.do((d) => { let l = 0, c = 0; for (let i = 0; i < d.length; i++) { const u = i / SR, f0 = 1300 + 4300 / (1 + Math.exp((u - 0.12) * 42)), f = 2 * Math.sin((Math.PI * f0) / SR); l += f * c; c += f * (nz() - l - 0.24 * c); d[i] = c * Math.exp(-(((u - 0.12) / 0.052) ** 2)) } }).end())
def('ricochet', 0.75, 0.34, (t) => t.noise({ g: 0.5, hp: 1800, decay: 0.006 }).do((d) => { let l = 0, c = 0, p = 0; for (let i = 0; i < d.length; i++) { const u = i / SR, f0 = 1500 + 2500 * Math.exp(-u / 0.24) + Math.sin(u * 190) * 130 * u, f = 2 * Math.sin((Math.PI * f0) / SR); l += f * c; c += f * (nz() - l - 0.035 * c); p += f0 / SR; d[i]! += (c * 0.5 + Math.sin(p * TAU) * 0.07) * Math.min(1, u / 0.015) * Math.exp(-u / 0.17) } }).end())

// ---- Handling ---------------------------------------------------------------
const click = (t: Tape, at: number, g: number, low = 1) => t.modes(g * 0.6, [1450 * low, 2620 * low, 4180 * low], 0.007, at).noise({ g: g * 0.8, at, bp: [2600 * low, 0.6], decay: 0.004 })
const clunk = (t: Tape, at: number, g: number, low = 1) => t.modes(g * 0.7, [330 * low, 790 * low, 1880 * low], 0.014, at).noise({ g: g * 1.3, at, lp: [2200, 500, 0.008], decay: 0.009 })
const scrape = (t: Tape, at: number, len: number, g: number, hz = 2700) => t.noise({ g, at, bp: [hz, 0.5], attack: len * 0.6, decay: len * 0.16 })
const magOut = (t: Tape, at: number) => clunk(scrape(click(t, at, 0.7), at + 0.02, 0.1, 0.35), at + 0.12, 0.45, 1.2)
const magIn = (t: Tape, at: number) => click(clunk(scrape(t, at, 0.07, 0.35, 2200), at + 0.085, 1), at + 0.1, 0.5)
const bolt = (t: Tape, at: number, low = 1) => clunk(click(clunk(click(scrape(t, at, 0.1, 0.4, 3100 * low), at + 0.1, 0.6, low), at + 0.105, 0.35, low), at + 0.215, 1, 1.25 * low), at + 0.217, 0.9, low)
def('mag-out', 0.3, 0.3, (t) => magOut(t, 0).end(0.8)); def('mag-in', 0.3, 0.36, (t) => magIn(t, 0).end(0.85)); def('bolt', 0.45, 0.4, (t) => bolt(t, 0).end(0.88))
def('reload-rifle', 2.1, 0.38, (t) => bolt(magIn(cloth(magOut(t, 0.12), 0.35, 0.5, 0.12), 1.02), 1.52).end(0.88))
def('reload-pistol', 1.5, 0.34, (t) => bolt(magIn(cloth(magOut(t, 0.06), 0.2, 0.4, 0.1), 0.72), 1.08, 1.3).end(0.86))
def('shell-in', 0.24, 0.32, (t) => click(clunk(scrape(t, 0, 0.06, 0.3, 1500), 0.06, 0.7, 0.8), 0.075, 0.35, 0.8).end(0.8)); def('pump', 0.5, 0.42, (t) => clunk(click(clunk(scrape(t, 0, 0.09, 0.5, 1700), 0.1, 0.8, 0.85), 0.24, 0.4, 0.8), 0.31, 1, 0.8).end(0.9))
def('dry-fire', 0.1, 0.32, (t) => click(t, 0, 0.8, 1.1).end(0.7)); def('grenade-pin', 0.35, 0.3, (t) => click(t, 0, 0.5, 1.5).modes(0.4, [3900, 5300, 7100], 0.03, 0.09).noise({ g: 0.2, at: 0.09, hp: 3000, decay: 0.01 }).end(0.75))
function cloth(t: Tape, at: number, len: number, g: number) { return t.noise({ g, at, bp: [1500, 0.9], attack: len * 0.5, decay: len * 0.13 }).noise({ g: g * 0.6, at: at + len * 0.3, bp: [2900, 0.8], attack: len * 0.2, decay: len * 0.1 }) }
def('cloth', 0.45, 0.14, (t) => cloth(t, 0, 0.36, 1).roll(0.8, 38).end(0.8)); def('gear', 0.4, 0.13, (t) => cloth(t, 0, 0.3, 0.5).grains({ g: 0.9, to: 0.22, count: 7, low: 900, high: 3600, decay: 0.005, early: 1 }).end(0.8))
def('casing-hard', 0.22, 0.16, (t) => t.modes(0.8, [3180, 4870, 6920, 9340], 0.03).noise({ g: 0.3, hp: 4000, decay: 0.0015 }).modes(0.3, [3240, 5010, 7100], 0.022, 0.052).modes(0.14, [3150, 4900], 0.018, 0.088).end(0.8))
def('casing-soft', 0.12, 0.1, (t) => t.noise({ g: 1, bp: [1500, 0.6], decay: 0.007 }).modes(0.2, [2900], 0.008).end(0.7)); def('hull', 0.16, 0.15, (t) => t.modes(0.7, [820, 1540, 2380], 0.011).noise({ g: 0.4, bp: [1700, 0.7], decay: 0.004 }).modes(0.3, [860, 1600], 0.009, 0.047).end(0.75))

// ---- Impacts ------------------------------------------------------------------
def('hit-concrete', 0.42, 0.34, (t) => t.noise({ g: 1.2, hp: 1600, decay: 0.003 }).noise({ g: 1.5, bp: [1150, 0.6], decay: 0.014 }).noise({ g: 1, lp: [900, 200, 0.02], decay: 0.02 }).grains({ g: 0.5, from: 0.03, to: 0.4, count: 34, low: 2200, high: 7000, decay: 0.0025 }).end())
def('hit-metal', 0.5, 0.34, (t) => t.noise({ g: 1.3, hp: 2200, decay: 0.0025 }).modes(0.75, [610, 1130, 1790, 2870, 4390, 6050], 0.055).noise({ g: 0.8, bp: [1900, 0.5], decay: 0.008 }).modes(0.22, [640, 1190, 2960], 0.11).end())
def('hit-wood', 0.32, 0.36, (t) => t.modes(1, [215, 395, 640, 1080], 0.017).noise({ g: 1.2, bp: [1300, 0.6], decay: 0.007 }).noise({ g: 0.6, hp: 2600, decay: 0.003 }).grains({ g: 0.4, from: 0.01, to: 0.16, count: 9, low: 1200, high: 4200, decay: 0.004 }).end())
def('hit-dirt', 0.5, 0.4, (t) => t.noise({ g: 2.4, lp: [1300, 330, 0.02], decay: 0.03, attack: 0.001 }).tone(0.34, 125, 62, 0.02, 0.032).grains({ g: 0.4, from: 0.06, to: 0.48, count: 40, low: 500, high: 2400, decay: 0.004, early: 1.3 }).end())
def('hit-glass', 0.75, 0.34, (t) => t.noise({ g: 1.2, hp: 2600, decay: 0.008 }).grains({ g: 1, to: 0.12, count: 26, low: 2600, high: 6500, decay: 0.012, ring: true }).grains({ g: 0.6, from: 0.08, to: 0.7, count: 44, low: 3000, high: 6700, decay: 0.014, ring: true }).end())
def('hit-fabric', 0.22, 0.36, (t) => t.noise({ g: 1.6, lp: [1500, 260, 0.012], decay: 0.02, attack: 0.001 }).noise({ g: 0.6, bp: [900, 0.7], decay: 0.012 }).end()); def('hit-body', 0.28, 0.46, (t) => t.noise({ g: 2.2, lp: [1600, 360, 0.012], decay: 0.022, attack: 0.001 }).tone(0.45, 155, 76, 0.015, 0.03).noise({ g: 0.35, bp: [2100, 0.7], decay: 0.009 }).end())
def('hit-water', 0.6, 0.36, (t) => t.noise({ g: 1, bp: [780, 0.5], decay: 0.05, attack: 0.004 }).noise({ g: 0.8, hp: 1900, decay: 0.07, attack: 0.008 }).tone(0.4, 260, 620, 0.05, 0.04, 0.03, 0.006).grains({ g: 0.4, from: 0.12, to: 0.58, count: 26, low: 900, high: 3400, decay: 0.006 }).end()); def('hit-snow', 0.3, 0.32, (t) => t.noise({ g: 1.4, lp: [1700, 400, 0.02], decay: 0.028, attack: 0.002 }).grains({ g: 0.5, to: 0.22, count: 30, low: 900, high: 3600, decay: 0.004 }).end())

// What the player hears in his own ear when a bullet of his finds a man: short, dry and always the same, so it reads without looking.
def('mark-hit', 0.07, 0.3, (t) => t.noise({ g: 1, bp: [2300, 0.5], decay: 0.0045 }).modes(0.55, [1240, 2050], 0.008).end(0.8))
def('mark-head', 0.16, 0.3, (t) => t.noise({ g: 0.9, bp: [3100, 0.5], decay: 0.004 }).modes(0.8, [1980, 3140, 4710], 0.022).end(0.8))
def('mark-kill', 0.2, 0.34, (t) => t.noise({ g: 1, bp: [1500, 0.5], decay: 0.006 }).modes(0.8, [760, 1310], 0.016).noise({ g: 0.8, at: 0.062, bp: [1150, 0.5], decay: 0.008 }).modes(0.75, [560, 980], 0.024, 0.062).end(0.85))

// ---- Explosions ---------------------------------------------------------------
def('blast-grenade', 2.8, 0.92, (t) => t.blast(1.2, 3.4).noise({ g: 2.6, lp: [8500, 700, 0.09], decay: 0.12 }).noise({ g: 2.2, bp: [520, 0.8], decay: 0.16 }).noise({ g: 1.7, lp: [620, 130, 0.2], decay: 0.28, attack: 0.004 }).tone(0.62, 94, 36, 0.07, 0.24).drive(3).echoes([[0.061, 0.2, 1700], [0.143, 0.16, 1000], [0.29, 0.1, 700]]).noise({ g: 0.42, lp: [520, 90, 0.6], decay: 0.6, attack: 0.08 }).grains({ g: 0.3, from: 0.3, to: 2.4, count: 110, low: 700, high: 4500, decay: 0.005, early: 1.5 }).end())
def('blast-vehicle', 4, 1, (t) => t.blast(1.2, 6).noise({ g: 2.6, lp: [7000, 520, 0.14], decay: 0.19 }).noise({ g: 2.3, bp: [390, 0.8], decay: 0.26 }).noise({ g: 1.9, lp: [540, 105, 0.35], decay: 0.44, attack: 0.005 }).tone(0.7, 78, 30, 0.1, 0.38).drive(3).noise({ g: 0.55, at: 0.1, bp: [460, 0.9], attack: 0.3, decay: 0.38 }).modes(0.09, [230, 410, 690, 1130, 1720], 0.3, 0.09).echoes([[0.095, 0.18, 1300], [0.24, 0.14, 800]]).noise({ g: 0.4, lp: [380, 70, 1], decay: 0.9, attack: 0.1 }).grains({ g: 0.3, from: 0.4, to: 3.4, count: 90, low: 500, high: 3800, decay: 0.008, early: 1.6 }).modes(0.07, [310, 590, 980], 0.12, 1.1).modes(0.05, [420, 760, 1310], 0.1, 1.7).end())
def('blast-building', 6, 1, (t) => t.blast(1.2, 9).noise({ g: 2.4, lp: [5500, 380, 0.2], decay: 0.28 }).noise({ g: 2.2, bp: [290, 0.8], decay: 0.4 }).noise({ g: 2.1, lp: [430, 85, 0.5], decay: 0.7, attack: 0.007 }).tone(0.8, 64, 26, 0.14, 0.55).blast(0.7, 8, 0.21).noise({ g: 1.9, at: 0.21, lp: [2600, 240, 0.2], decay: 0.35 }).drive(3).noise({ g: 0.8, at: 0.5, lp: [1300, 260, 1.4], attack: 0.5, decay: 0.85 }).roll(0.3, 8).grains({ g: 0.42, from: 0.6, to: 5, count: 260, low: 240, high: 2600, decay: 0.012, early: 1.3 }).end())
def('blast-far', 3.8, 0.85, (t) => t.noise({ g: 1.8, lp: [620, 120, 0.25], decay: 0.4, attack: 0.012 }).tone(0.38, 58, 32, 0.15, 0.36, 0, 0.012).noise({ g: 0.7, lp: [380, 100, 0.8], decay: 0.8, attack: 0.15 }).roll(0.5, 5).end())
def('debris-fall', 1.8, 0.36, (t) => t.grains({ g: 1, to: 1.7, count: 150, low: 350, high: 3800, decay: 0.007, early: 1.2 }).noise({ g: 0.12, bp: [2300, 0.9], attack: 0.3, decay: 0.3 }).end())

// ---- Steps ----------------------------------------------------------------------
const heel = (t: Tape, g = 1, hz = 1100, thump = 118) => t.noise({ g: g * 1.5, lp: [hz, hz * 0.3, 0.01], decay: 0.011, attack: 0.0012 }).tone(g * 0.24, thump, thump * 0.6, 0.012, 0.016)
def('step-concrete', 0.2, 0.17, (t) => heel(t).noise({ g: 0.32, at: 0.062, bp: [2100, 0.7], attack: 0.008, decay: 0.014 }).grains({ g: 0.32, to: 0.15, count: 9, low: 2200, high: 5600, decay: 0.002 }).end(0.85)); def('step-metal', 0.45, 0.17, (t) => heel(t, 0.8).modes(0.5, [187, 318, 512, 871, 1290, 2140], 0.06).modes(0.14, [330, 880, 1310], 0.045, 0.07).end(0.85))
def('step-wood', 0.26, 0.19, (t) => heel(t, 0.7, 900, 96).modes(0.75, [104, 171, 262, 418], 0.026).noise({ g: 0.2, at: 0.066, bp: [1100, 0.7], decay: 0.012 }).end(0.85)); def('step-dirt', 0.24, 0.17, (t) => heel(t, 1, 560, 92).noise({ g: 0.34, at: 0.04, bp: [1250, 0.9], attack: 0.02, decay: 0.022 }).end(0.85))
def('step-gravel', 0.28, 0.19, (t) => heel(t, 0.5, 600, 90).grains({ g: 1, to: 0.2, count: 46, low: 1300, high: 5200, decay: 0.0035, early: 1.1 }).end(0.85)); def('step-grass', 0.28, 0.13, (t) => heel(t, 0.6, 420, 85).noise({ g: 0.5, hp: 2400, attack: 0.045, decay: 0.03 }).roll(0.6, 60).end(0.8))
def('step-sand', 0.28, 0.13, (t) => heel(t, 0.45, 420, 80).noise({ g: 0.75, bp: [1750, 0.95], attack: 0.05, decay: 0.032 }).end(0.8)); def('step-snow', 0.32, 0.17, (t) => t.grains({ g: 1, to: 0.24, count: 90, low: 700, high: 2700, decay: 0.004, early: 1 }).noise({ g: 0.9, lp: [700, 260, 0.05], attack: 0.03, decay: 0.035 }).end(0.85))
def('step-mud', 0.34, 0.18, (t) => heel(t, 0.7, 480, 84).noise({ g: 0.9, at: 0.05, bp: [430, 0.3], attack: 0.03, decay: 0.026 }).noise({ g: 0.4, at: 0.13, bp: [880, 0.25], attack: 0.02, decay: 0.018 }).end(0.85)); def('step-water', 0.42, 0.18, (t) => t.noise({ g: 1, bp: [900, 0.6], attack: 0.012, decay: 0.05 }).noise({ g: 0.5, hp: 2100, attack: 0.02, decay: 0.05 }).grains({ g: 0.4, from: 0.08, to: 0.4, count: 14, low: 800, high: 2600, decay: 0.006 }).end(0.85))
def('step-glass', 0.34, 0.17, (t) => heel(t, 0.7).grains({ g: 1, to: 0.24, count: 30, low: 2800, high: 6600, decay: 0.008, ring: true, early: 1.2 }).end(0.85)); def('step-fabric', 0.18, 0.13, (t) => heel(t, 1, 380, 84).end(0.8))
def('land', 0.4, 0.36, (t) => heel(t, 1.5, 800, 100).noise({ g: 0.5, at: 0.02, bp: [1500, 0.9], decay: 0.03 }).grains({ g: 0.4, from: 0.02, to: 0.25, count: 9, low: 900, high: 3400, decay: 0.005 }).end())

// ---- Places, as loops -------------------------------------------------------
def('air-wind', 9, 0.2, (t) => t.noise({ g: 1, bp: [330, 0.7], attack: 0.01, decay: 90 }).noise({ g: 0.35, bp: [900, 0.6], attack: 0.01, decay: 90 }).roll(0.75, 0.9).noise({ g: 0.7, lp: [130, 130, 1], attack: 0.01, decay: 90 }).loop(0.7))
def('air-city', 11, 0.16, (t) => { t.noise({ g: 1.6, lp: [150, 150, 1], attack: 0.01, decay: 90 }).noise({ g: 0.12, bp: [520, 0.8], attack: 0.01, decay: 90 }).roll(0.35, 0.5); for (let i = 0; i < 3; i++) t.noise({ g: 0.34, at: 0.6 + i * 3.1, bp: [260 + i * 90, 0.7], attack: 1.1, decay: 0.42 }); return t.loop(0.7) })
def('air-battle', 15, 0.34, (t) => {
  for (let i = 0, at = 0.4; at < 13.6; i++) {
    if (i % 5 === 4) { t.noise({ g: 2.2, at, lp: [460, 110, 0.3], decay: 0.42, attack: 0.02 }).tone(0.25, 54, 32, 0.1, 0.3, at, 0.015); at += pick(0.9, 1.8); continue }
    const n = 1 + Math.floor(rnd() * 6), gap = pick(0.085, 0.13), g = pick(0.25, 0.9), hz = pick(750, 1500)
    for (let k = 0; k < n; k++) t.noise({ g: g * pick(0.75, 1), at: at + k * gap, lp: [hz, 160, 0.05], decay: 0.055, attack: 0.006 }).noise({ g: g * 0.22, at: at + k * gap, lp: [hz * 0.6, 110, 0.2], decay: 0.26, attack: 0.03 })
    at += n * gap + pick(0.15, 1.3)
  }
  return t.loop(0.85)
})
def('air-birds', 12, 0.1, (t) => t.do(function* (d) {
  const call = (at: number, f0: number, f1: number, len: number, g: number, harsh: number) => { let p = 0; const s = Math.floor(at * SR), n = Math.floor(len * SR); for (let i = 0; i < n && s + i < d.length; i++) { const u = i / n, f = f0 + (f1 - f0) * u + Math.sin(u * 26) * f0 * 0.03; p += f / SR; const x = harsh ? Math.tanh(((p % 1) - 0.5) * 3 + nz() * 0.9) * (0.6 + 0.4 * Math.sin(i / 58)) : Math.sin(p * TAU); d[s + i]! += x * Math.sin(u * Math.PI) ** 0.7 * g } }
  for (let at = 0.3; at < 11; at += pick(0.5, 1.9)) { const f = pick(3100, 4800), g = pick(0.12, 0.4), n = 1 + Math.floor(rnd() * 5); for (let k = 0; k < n; k++) call(at + k * pick(0.09, 0.13), f * pick(0.95, 1.1), f * pick(0.7, 1.25), pick(0.035, 0.08), g, 0); yield }
  for (const at of [2.2, 2.75, 3.3, 8.4, 8.95]) { call(at, 860, 700, 0.3, 0.5, 1); yield }
}).dull(5200).noise({ g: 0.03, hp: 1500, attack: 0.01, decay: 90 }).loop(0.6))
def('air-radio', 9, 0.13, (t) => t.do(function* (d) {
  // A voice without words: a buzzing throat through two mouth resonances that wander from vowel to vowel.
  const V: readonly [number, number][] = [[730, 1090], [270, 2290], [390, 1990], [570, 840], [440, 1020], [660, 1720]]
  for (const [from, to, f0] of [[0.5, 3.1, 118], [4.4, 5.6, 142], [6.3, 8.2, 112]] as const) {
    let p = 0, l1 = 0, c1 = 0, l2 = 0, c2 = 0, a = V[0]!, b = V[1]!, next = 0, len = 0.1, loud = 1
    for (let i = Math.floor(from * SR); i < to * SR; i++) {
      const u = i / SR; if (u >= next) { a = b; b = V[Math.floor(rnd() * 6)]!; len = pick(0.09, 0.2); next = u + len; loud = rnd() < 0.16 ? 0 : pick(0.5, 1) }
      const k = 1 - (next - u) / len, x = ((p += (f0 * (1 + 0.1 * Math.sin(u * 3.1) - 0.05 * k)) / SR) % 1) < 0.12 ? 1 : -0.14, s = x + nz() * 0.12, f1 = (2 * Math.PI * (a[0] + (b[0] - a[0]) * k)) / SR, f2 = (2 * Math.PI * (a[1] + (b[1] - a[1]) * k)) / SR
      if ((i & 4095) === 4095) yield
      l1 += f1 * c1; c1 += f1 * (s - l1 - 0.16 * c1); l2 += f2 * c2; c2 += f2 * (s - l2 - 0.12 * c2)
      d[i]! += (c1 + c2 * 0.7) * loud * Math.min(1, k * 5, (1 - k) * 7)
    }
    for (const at of [from - 0.05, to + 0.02]) for (let i = 0; i < 2400; i++) d[Math.floor(at * SR) + i]! += nz() * 0.9 * Math.exp(-i / 700)
  }
}).drive(3).thin(420).dull(2300).noise({ g: 0.035, bp: [1900, 0.9], attack: 0.01, decay: 90 }).loop(0.6))
def('air-fire', 7, 0.3, (t) => t.noise({ g: 1.5, lp: [230, 230, 1], attack: 0.01, decay: 90 }).noise({ g: 0.16, bp: [700, 0.9], attack: 0.01, decay: 90 }).roll(0.5, 5).grains({ g: 1.5, to: 6.8, count: 120, low: 600, high: 4600, decay: 0.004, early: 1 }).grains({ g: 2.4, to: 6.8, count: 9, low: 350, high: 1300, decay: 0.009, early: 1 }).loop(0.8))
def('air-rain', 6, 0.2, (t) => t.noise({ g: 0.5, bp: [3600, 1], attack: 0.01, decay: 90 }).noise({ g: 0.32, lp: [600, 600, 1], attack: 0.01, decay: 90 }).grains({ g: 0.8, to: 5.9, count: 520, low: 1500, high: 5800, decay: 0.003, early: 1 }).loop(0.7))

// ---- Voices -------------------------------------------------------------------
// Shouts of men in a fight. No language: made-up syllables, only the melody says what is meant.
/** at, seconds, pitch from, pitch to, vowel from, vowel to, loudness. */
type Syllable = readonly [number, number, number, number, number, number, number]
const MOUTH: readonly [number, number, number][] = [[760, 1220, 2600], [340, 2050, 2750], [430, 1750, 2500], [600, 920, 2450], [470, 1080, 2350], [690, 1650, 2550]]
const shout = (name: string, seconds: number, words: readonly Syllable[]) => def(name, seconds, 0.34, (t) => t.do(function* (d) {
  for (const [at, len, f0, f1, from, to, g] of words) {
    const a = MOUTH[from]!, b = MOUTH[to]!, l = [0, 0, 0], c = [0, 0, 0], start = Math.floor(at * SR), n = Math.floor(len * SR); let p = 0, rough = 1
    // A short hiss in front of the vowel makes a syllable of it.
    for (let i = 0; i < 1100; i++) d[Math.max(0, start - 700 + i)]! += nz() * 0.5 * g * Math.sin((i / 1100) * Math.PI)
    for (let i = 0; i < n && start + i < d.length; i++) {
      if ((i & 4095) === 4095) yield
      const k = i / n, last = p
      p = (p + (f0 + (f1 - f0) * k + 7 * Math.sin(i * 0.0009) + 16 * Math.sin(k * Math.PI)) / SR) % 1
      if (p < last) rough = pick(0.72, 1.18)
      const s = ((p < 0.34 ? Math.sin((p / 0.34) * Math.PI) : -0.32) * rough + nz() * 0.16) * Math.min(1, k * 14, (1 - k) * 5)
      let v = 0
      for (let j = 0; j < 3; j++) { const w = (TAU * (a[j]! + (b[j]! - a[j]!) * Math.min(1, k * 1.7))) / SR; l[j]! += w * c[j]!; c[j]! += w * (s - l[j]! - [0.2, 0.15, 0.13][j]! * c[j]!); v += c[j]! * [1, 0.95, 0.55][j]! }
      d[start + i]! += v * g
    }
  }
}).drive(2.6).thin(260).echoes([[0.071, 0.16, 1900], [0.153, 0.08, 1200]]).end())
shout('shout-contact', 0.95, [[0.03, 0.16, 210, 265, 4, 0, 1], [0.24, 0.42, 285, 205, 0, 5, 1.1]])
shout('shout-flank', 1.15, [[0.03, 0.13, 220, 235, 1, 1, 0.9], [0.2, 0.13, 235, 250, 5, 0, 1], [0.38, 0.48, 275, 190, 0, 4, 1.1]])
shout('shout-suppress', 1, [[0.03, 0.2, 190, 210, 3, 4, 1], [0.29, 0.14, 215, 215, 2, 1, 0.9], [0.48, 0.3, 230, 165, 0, 3, 1.1]])
shout('shout-grenade', 1.2, [[0.03, 0.18, 260, 330, 4, 0, 1], [0.25, 0.7, 350, 235, 0, 2, 1.25]])
shout('shout-reload', 0.9, [[0.03, 0.14, 170, 185, 2, 1, 0.8], [0.2, 0.34, 190, 135, 3, 4, 0.9]])
shout('shout-push', 1.1, [[0.03, 0.12, 205, 225, 3, 3, 1], [0.18, 0.12, 225, 245, 3, 0, 1], [0.34, 0.48, 280, 230, 0, 0, 1.2]])
shout('shout-retreat', 1.3, [[0.03, 0.34, 265, 225, 0, 5, 1.1], [0.42, 0.55, 250, 165, 5, 3, 1]])
shout('shout-down', 1.25, [[0.03, 0.14, 230, 240, 2, 2, 0.9], [0.21, 0.72, 270, 150, 0, 3, 1.1]])
shout('shout-pain', 0.55, [[0.02, 0.3, 240, 150, 5, 3, 1]])
shout('shout-heavy', 1.35, [[0.03, 0.36, 118, 142, 3, 0, 1.1], [0.46, 0.6, 150, 92, 0, 4, 1.25]])

/** Every name that sound() and ctx.audio.play accept from here. Names that start with air- are loops for ctx.audio.loop. */
export const SOUNDS = Object.keys(R)
/** Renders one sound to numbers, at 44100 samples a second. For tests. */
export function render(name: string): Float32Array { const r = R[name]; if (!r) throw new Error(`Unknown sound "${name}". There is ${SOUNDS.join(', ')}`); seed = 77 + name.length * 131 + name.charCodeAt(name.length - 1); const t = r.make(new Tape(r.seconds)); t.run(); return t.d }
export const soundInfo = (name: string) => ({ seconds: R[name]!.seconds - (name.startsWith('air-') ? SEAM : 0), volume: R[name]!.volume })

// ---- Playing ------------------------------------------------------------------
export type Place = 'street' | 'room' | 'open'
const FIRST = ['gun-rifle', 'tail-street', 'hit-concrete', 'far-rifle', 'step-concrete', 'blast-grenade', 'gun-pistol', 'snap', 'casing-hard', 'reload-rifle', 'hit-metal', 'hit-dirt', 'tail-open', 'tail-room', 'whizz', 'hit-body', 'mark-hit', 'mark-kill', 'mark-head', 'blast-vehicle', 'gun-smg', 'gun-shotgun', 'hit-glass', 'blast-building']
const STAND_IN: Record<string, string> = { gun: 'gun-rifle', tail: 'tail-street', blast: 'blast-grenade', step: 'step-concrete', reload: 'reload-rifle' }
class Speaker {
  place: Place = 'street'
  /** Set to keep one place. Otherwise the walls around the camera decide. */
  fixed: Place | null = null
  private made = new Map<string, Float32Array>(); private queue: string[] = []; private now: { name: string; tape: Tape } | null = null; private ends: number[] = []; private tail = -1; private look = 0; private turn = 0
  constructor(private ctx: Ctx) {
    this.queue = [...new Set([...FIRST, ...SOUNDS])]
    for (const [name, r] of Object.entries(R)) ctx.audio.define(name, name.startsWith('air-') ? r.seconds - SEAM : r.seconds, () => { const d = this.finish(name); return (t) => { const x = t * SR, i = x | 0; return (d[i] ?? 0) + ((d[i + 1] ?? 0) - (d[i] ?? 0)) * (x - i) } }, r.volume, false)
    const f = effects(ctx); f.tick((dt) => { this.work(); if ((this.look -= dt) <= 0) { this.look = 0.35; this.listen() } })
  }
  private work() {
    if (!this.now) { let name = this.queue.shift(); while (name && this.made.has(name)) name = this.queue.shift(); if (!name) return; this.now = { name, tape: R[name]!.make(new Tape(R[name]!.seconds)) } }
    // The plain engine would work out a whole sound in one picture, up to 50 ms. It only gets what is finished here.
    if (this.now.tape.run(spare.now === spare.play ? 2.5 : 5)) { const { name, tape } = this.now; this.made.set(name, tape.d); this.now = null; this.ctx.audio.prepare([name]); const go = this.waits.get(name); if (go) { this.waits.delete(name); for (const f of go) f() } }
  }
  private waits = new Map<string, (() => void)[]>()
  /** Runs fn once the sound has been worked out, and moves it to the front of the queue. */
  ready(name: string, fn: () => void) {
    if (this.made.has(name)) { fn(); return }
    const have = this.waits.get(name); if (have) have.push(fn); else this.waits.set(name, [fn])
    if (this.now?.name !== name) this.queue.unshift(name)
  }
  private finish(name: string) { const have = this.made.get(name); if (have) return have; const t = this.now?.name === name ? this.now.tape : R[name]!.make(new Tape(R[name]!.seconds)); if (this.now?.name === name) this.now = null; t.run(); this.made.set(name, t.d); return t.d }
  private room = 0; private near = 0
  /** Feels for walls and a ceiling, one ray at a time. */
  private listen() {
    if (this.fixed) { this.place = this.fixed; return }
    const e = effects(this.ctx).eye, i = this.turn++ % 7
    if (i === 6) { this.room = this.ctx.physics.raycast(e, V.set(0, 1, 0), 9) ? 1 : 0 } else { const a = (i / 6) * TAU, h = this.ctx.physics.raycast(e, V.set(Math.sin(a), 0.08, Math.cos(a)), 40); this.near += ((h ? h.distance : 40) - this.near) * 0.3 }
    this.place = this.room && this.near < 16 ? 'room' : this.near < 27 ? 'street' : 'open'
  }
  /** The engine plays 28 sounds at once. Keep some free for what matters. */
  private free(keep: number, seconds: number) { const t = this.ctx.time.real; let n = 0; for (let i = this.ends.length - 1; i >= 0; i--) if (this.ends[i]! < t) { this.ends[i] = this.ends[this.ends.length - 1]!; this.ends.pop() } else n++; if (n > 27 - keep) return false; this.ends.push(t + seconds); return true }
  play(name: string, o: PlayOptions = {}, keep = 6) {
    const r = R[name]
    if (!r) throw new Error(`Unknown sound "${name}". There is ${SOUNDS.join(', ')}`)
    if (o.at) { const d = o.at.distanceTo(effects(this.ctx).eye); if (r.volume * (o.volume ?? 1) * Math.min(1, 7 / (7 + Math.max(0, d - 3) * 0.75)) < 0.006 || d > 90) return }
    if (!this.free(keep, r.seconds)) return
    const vary = o.vary ?? 0.045
    if (this.made.has(name)) return void this.ctx.audio.play(name, { ...o, vary })
    // Working out a long sound takes longer than a picture may. A relative stands in, or it starts a moment late.
    const other = STAND_IN[name.slice(0, name.indexOf('-'))], at = o.at?.clone(), until = this.ctx.time.real + 0.15
    if (other && name !== 'gun-quiet' && this.made.has(other)) { this.ready(name, () => {}); this.ctx.audio.play(other, { ...o, vary, pitch: (o.pitch ?? 1) * (name.length > other.length ? 0.85 : 1) }) } else this.ready(name, () => { if (this.ctx.time.real < until) this.ctx.audio.play(name, { ...o, at, vary }) })
  }
  echo(volume: number, pitch: number) { const t = this.ctx.time.real; if (t - this.tail < 0.16) return; this.tail = t; this.play(`tail-${this.place}`, { volume, pitch }, 3) }
}
const V = new THREE.Vector3(), V2 = new THREE.Vector3()
const speakers = new WeakMap<Ctx, Speaker>()
function speaker(ctx: Ctx) { let s = speakers.get(ctx); if (!s) { s = new Speaker(ctx); speakers.set(ctx, s) } return s }

export interface PlayOptions { at?: THREE.Vector3; volume?: number; pitch?: number; vary?: number }
/** Registers all sounds. place keeps one kind of echo; without it the walls around the camera decide. */
export function sounds(ctx: Ctx, o: { place?: Place | null } = {}) { const s = speaker(ctx); if (o.place !== undefined) s.fixed = o.place; return s }
/** Like ctx.audio.loop, but a long sound starts a moment later instead of holding up the picture. */
export function soundLoop(ctx: Ctx, name: string, volume = 1): Loop {
  let real: Loop | null = null, v = volume, p = 1, over = false
  speaker(ctx).ready(name, () => { if (over) return; real = ctx.audio.loop(name, v); if (p !== 1) real.pitch(p) })
  return { volume(n) { v = n; real?.volume(n) }, pitch(n) { p = n; real?.pitch(n) }, stop() { over = true; real?.stop() } }
}
/** Plays one of SOUNDS. */
export function sound(ctx: Ctx, name: string, o: Omit<PlayOptions, 'at'> & { at?: THREE.Vector3 | Vec3 } = {}) { speaker(ctx).play(name, { ...o, at: Array.isArray(o.at) ? new THREE.Vector3(...o.at) : (o.at as THREE.Vector3 | undefined) }) }

const HEAVY = new Set(['sniper', 'shotgun', 'launcher', 'marksman'])
/** A sound that an enemy makes. With others every screen hears it. */
export function heard(ctx: Ctx, m: Mob, name: string, at: THREE.Vector3, volume = 1, pitch?: number, vary?: number) {
  const play = () => sound(ctx, name, { at, volume, ...(pitch !== undefined && { pitch }), ...(vary !== undefined && { vary }) })
  if (ctx.room.together) ctx.room.echo('sound', [name, at.clone(), volume, pitch ?? 1], m, play); else play()
}
/** A gunshot the way it reaches the camera: the bang, the echo of the place, or a late dull thud from far away. */
export function gunSound(ctx: Ctx, gun: string, at?: THREE.Vector3, o: { volume?: number; quiet?: boolean } = {}) {
  const s = speaker(ctx), v = o.volume ?? 1, d = at ? at.distanceTo(effects(ctx).eye) : 0, heavy = HEAVY.has(gun), name = `gun-${o.quiet ? 'quiet' : gun}`
  if (d < 62) { s.play(name, { at: d > 1.2 ? at : undefined, volume: v * (d < 20 ? 1 : 1 - (d - 20) / 60), vary: 0.035 }, d < 4 ? 0 : 5); if (!o.quiet) s.echo(v * (heavy ? 1.15 : gun === 'pistol' || gun === 'smg' ? 0.7 : 0.95) / (1 + d * 0.022), heavy ? 0.82 : gun === 'pistol' ? 1.15 : 1) }
  if (d <= 32 || o.quiet || !at) return
  // Sound needs three seconds for a kilometre.
  V2.copy(at).sub(effects(ctx).eye).setLength(26).add(effects(ctx).eye); const from = V2.clone(), loud = v * Math.min(1, (d - 24) / 40) * Math.pow(60 / Math.max(60, d), 0.75)
  ctx.time.after(d / 343, () => s.play(heavy ? 'far-heavy' : 'far-rifle', { at: from, volume: loud, vary: 0.09 }, 9))
}
/** The boom of an explosion. Beyond 70 m it arrives late and dull. */
export function blastSound(ctx: Ctx, size: 'grenade' | 'vehicle' | 'building', at: THREE.Vector3) {
  const s = speaker(ctx), d = at.distanceTo(effects(ctx).eye)
  if (d < 70) { s.play(`blast-${size}`, { at: d > 2 ? at : undefined, volume: size === 'grenade' ? 1.1 : 1.3, vary: 0.05 }, 0); if (d < 30) return }
  const from = V2.copy(at).sub(effects(ctx).eye).setLength(18).add(effects(ctx).eye).clone(), loud = (size === 'grenade' ? 0.7 : size === 'vehicle' ? 1 : 1.3) * Math.pow(70 / Math.max(70, d), 0.6)
  ctx.time.after(d / 343, () => s.play('blast-far', { at: from, volume: loud, pitch: size === 'building' ? 0.8 : 1, vary: 0.1 }, 0))
}
const STEPS: Record<string, string> = { flesh: 'fabric', rock: 'concrete', tile: 'concrete', asphalt: 'concrete', brick: 'concrete', plaster: 'concrete', rubble: 'gravel', planks: 'wood', earth: 'dirt' }
/** One footstep. kind is a surface kind or name: concrete, metal, wood, dirt, gravel, grass, sand, snow, mud, water, glass, fabric. */
export function footstep(ctx: Ctx, kind = 'concrete', at?: THREE.Vector3, o: { run?: boolean; gear?: boolean } = {}) {
  const k = STEPS[kind] ?? kind, v = o.run ? 1.25 : 0.8
  sound(ctx, R[`step-${k}`] ? `step-${k}` : 'step-concrete', { at, volume: v, vary: 0.11 })
  if (o.gear !== false && luck() < (o.run ? 0.55 : 0.25)) sound(ctx, luck() < 0.6 ? 'cloth' : 'gear', { at, volume: v * 0.8, vary: 0.15 })
}
onEffects((ctx, guns) => { if (guns) speaker(ctx) })
