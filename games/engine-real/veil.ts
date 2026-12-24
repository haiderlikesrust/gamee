import * as THREE from 'three'
import type { Ctx } from '../engine/types'

// What people can see through smoke decides who shoots and who is hit, so it belongs to the run. The sprites on the
// screen do not: how many there are depends on the computer and on how far away the player stands. So every cloud also
// has puffs that nobody draws. Where they are follows from the time of the run alone, the same on every computer.

type Span = readonly [number, number]
/** The puffs of a cloud, with the numbers of the sprites that are drawn for it. Metres and seconds. */
export interface Drift {
  /** How far from the middle they begin, and how high above it. */
  wide: number; up: Span
  /** Speed to the sides and upwards at first. */
  out: Span; rise: Span
  drag: number; lift: number; wind: number
  size: Span; grow: number; rush: number; life: Span; alpha: number; fadeOut: number
  /** Begins at the ground and never goes below. */
  floor?: number
}
export interface CloudOptions {
  at: THREE.Vector3; drift: Drift
  /** Puffs in a second, for as long as running() says so. */
  rate?: number; running?: () => boolean; strength?: () => number
  /** Or so many at once. */
  count?: number
}
interface Cloud extends CloudOptions { seed: number; born: number; end: number; ofRun: boolean }

const clamp = (v: number) => Math.max(0, Math.min(1, v))
/** 0 to 1, always the same for the same puff. */
function part(seed: number, puff: number, n: number) {
  let h = Math.imul(seed + 1, 374761393) + Math.imul(puff | 0, 668265263) + Math.imul(n + 1, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
const NOW = new WeakMap<Ctx, Veil>()
/** The smoke of one game. */
export const veil = (ctx: Ctx): Veil => { let v = NOW.get(ctx); if (!v) NOW.set(ctx, (v = new Veil(ctx))); return v }

export class Veil {
  private clouds: Cloud[] = []; private made = 0; private owned = false
  readonly wind = new THREE.Vector3(0.7, 0, 0.35)
  constructor(private readonly ctx: Ctx) {}

  add(o: CloudOptions) {
    const { run, time } = this.ctx, now = time.now, ofRun = run.active
    // The next run begins without the smoke of this one.
    if (ofRun && !this.owned) { this.owned = true; run.own({ stop: () => { this.owned = false; this.clouds = this.clouds.filter((c) => !c.ofRun && c.end === Infinity); this.made = this.clouds.length } }) }
    this.clouds = this.clouds.filter((c) => now - c.end < c.drift.life[1])
    // Smoke made while the game loads has been there for a while.
    this.clouds.push({ ...o, seed: this.made++, born: ofRun ? now : -1000, end: o.rate ? Infinity : now, ofRun })
  }
  /** How much smoke hangs between two points: 0 is clear air, 1 hides everything. */
  between(a: THREE.Vector3, b: THREE.Vector3): number {
    const now = this.ctx.time.now, dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, ll = dx * dx + dy * dy + dz * dz || 1
    let through = 1
    for (const c of this.clouds) {
      if (c.running && c.end === Infinity && !c.running()) c.end = now
      const d = c.drift, strong = c.strength?.() ?? 1; if (strong <= 0) continue
      const rate = c.rate ?? 0, from = rate ? Math.ceil(Math.max(c.born, now - d.life[1]) * rate) : 0, to = rate ? Math.floor(Math.min(now, c.end) * rate) : (c.count ?? 0) - 1
      for (let i = from; i <= to; i++) {
        const age = now - (rate ? i / rate : c.born), r = (n: number, s: Span = [0, 1]) => s[0] + (s[1] - s[0]) * part(c.seed, i, n), life = r(0, d.life); if (age < 0 || age >= life) continue
        const turn = r(1) * 6.2832, far = Math.sqrt(r(2)), out = r(3, d.out), cos = Math.cos(turn), sin = Math.sin(turn), slow = Math.exp(-d.drag * age), went = (1 - slow) / d.drag, blown = (age - went) * d.wind
        const x = c.at.x + cos * (far * d.wide + out * went) + this.wind.x * blown, z = c.at.z + sin * (far * d.wide + out * went) + this.wind.z * blown
        const y = Math.max(d.floor ?? -1e9, c.at.y + r(4, d.up) + r(5, d.rise) * went + (d.lift / d.drag) * (age - went))
        const px = x - a.x, py = y - a.y, pz = z - a.z, k = (px * dx + py * dy + pz * dz) / ll; if (k <= 0 || k >= 1) continue
        const t = age / life, size = r(6, d.size) * (1 + (d.grow - 1) * (1 - (1 - t) ** d.rush)) * 0.75, q = ((px - dx * k) ** 2 + (py - dy * k) ** 2 + (pz - dz * k) ** 2) / (size * size)
        if (q < 1) through *= 1 - d.alpha * strong * (1 - q) * 0.62 * (t > d.fadeOut ? clamp(1 - (t - d.fadeOut) / (1 - d.fadeOut)) : 1)
        if (through < 0.05) return 1
      }
    }
    return 1 - through
  }
}
