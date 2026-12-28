import { clamp, Rng, TAU } from './math'

// The tools every sound is made with, the second half of the sound list, the
// instruments and the written moods. audio.ts plays all of it.

export type Gen = (t: number, i: number) => number
export interface Recipe { seconds: number; make: (sr: number) => Gen; volume?: number; loop?: boolean; /** A loop whose end already fits its beginning. */ round?: boolean; /** Pitch it was made at, for instruments. 60 is middle C. */ note?: number; /** Scaled so that its loudest point is always the same. */ even?: boolean }

const rng = new Rng(99)
export const nz = () => rng.next() * 2 - 1
export const env = (t: number, attack: number, decay: number) => (t < attack ? t / attack : Math.exp(-(t - attack) / decay))
export const sat = (x: number, k = 1.5) => Math.tanh(x * k)
/** One-pole low-pass whose cutoff can change per sample. */
export const lp = (sr: number) => { let y = 0; return (x: number, hz: number) => (y += (x - y) * (1 - Math.exp((-TAU * hz) / sr))) }
export const hp = (sr: number) => { const l = lp(sr); return (x: number, hz: number) => x - l(x, hz) }
/** Resonant band-pass. */
export const bp = (sr: number) => { let a = 0, b = 0; return (x: number, hz: number, q = 0.2) => { const f = 2 * Math.sin((Math.PI * Math.min(hz, sr / 6)) / sr); a += f * b; b += f * (x - a - q * b); return b } }
/** Sine whose pitch follows a function of time. */
export const osc = (sr: number) => { let p = 0; return (hz: number) => { p += hz / sr; return Math.sin(p * TAU) } }
export const bell = (t: number, f: number, parts: readonly (readonly [number, number, number])[]) => { let s = 0; for (const [m, a, d] of parts) s += Math.sin(t * TAU * f * m) * a * Math.exp(-t / d); return s }
export const notes = (freqs: number[], gap: number, tone: (t: number, f: number) => number): Gen => (t) => { let s = 0; freqs.forEach((f, i) => { const u = t - i * gap; if (u > 0) s += tone(u, f) }); return s }
export const soft = (d: number) => (t: number, f: number) => (Math.sin(t * TAU * f) + 0.3 * Math.sin(t * TAU * f * 2) + 0.1 * Math.sin(t * TAU * f * 3)) * env(t, 0.004, d)

/** Rounds the corners of saw and pulse waves, so high notes stay clean. */
const blep = (p: number, d: number) => { if (p < d) { const x = p / d; return x + x - x * x - 1 } if (p > 1 - d) { const x = (p - 1) / d; return x * x + x + x + 1 } return 0 }
const saw = (sr: number, from = 0) => { let p = from; return (hz: number) => { const d = hz / sr; p += d; if (p >= 1) p -= 1; return 2 * p - 1 - blep(p, d) } }
const pulse = (sr: number, duty = 0.5) => { let p = 0; return (hz: number) => { const d = hz / sr; p = (p + d) % 1; return (p < duty ? 1 : -1) + blep(p, d) - blep((p + 1 - duty) % 1, d) - (2 * duty - 1) } }
/** Several slightly detuned saws. */
const saws = (sr: number, spread: readonly number[]) => { const s = spread.map((_, i) => saw(sr, (i * 0.37) % 1)); return (hz: number) => { let x = 0; for (let i = 0; i < s.length; i++) x += s[i]!(hz * spread[i]!); return x / s.length } }
/** A plucked string: a burst of noise running around a short delay line. */
const string = (hz: number, bright: number, keep: number) => (sr: number): Gen => { const n = Math.round(sr / hz - 0.5), d = new Float32Array(n), l = lp(sr), r = new Rng(7); for (let i = 0; i < n; i++) d[i] = l(r.next() * 2 - 1, bright); let i = 0; return () => { const j = (i + 1) % n, y = d[i]!; d[i] = (y + d[j]!) * 0.5 * keep; i = j; return y } }
const click = (t: number, at: number, d: number) => (t < at ? 0 : Math.exp(-(t - at) / d))
const hump = (t: number, from: number, to: number) => (t <= from || t >= to ? 0 : Math.sin(((t - from) / (to - from)) * Math.PI))
/** A struck body: a falling thump and a short burst of noise. */
const knock = (low: number, fall: number, noiseHz: number, len: number, grit = 1): Recipe['make'] => (sr) => { const o = osc(sr), l = lp(sr); return (t) => o(low * (1 + 1.3 * Math.exp(-t / 0.012))) * env(t, 0.001, fall) + l(nz(), noiseHz) * env(t, 0.0006, len) * grit * 1.6 }
/** A throat: a rough tone through two mouth shapes. */
const voice = (sr: number) => { const s = saw(sr), a = bp(sr), b = bp(sr); return (hz: number, f1: number, f2: number, air = 0, q = 0.2) => { const x = s(hz) + nz() * air; return (a(x, f1, q) + b(x, f2, q * 1.2) * 0.7) * q } }

const even = (list: Record<string, Recipe>) => { for (const r of Object.values(list)) r.even = true; return list }
const N = 0.92 // the part of a loop that is left after its ends are blended

export const SOUNDS2 = even({
  bow: { seconds: 0.42, volume: 0.42, make: (sr) => { const o = osc(sr), b = bp(sr); return (t) => o(196 + 30 * Math.exp(-t / 0.03)) * Math.exp(-t / 0.06) * Math.min(1, t * 900) * 0.8 + b(nz(), 700 + 2600 * Math.exp(-t / 0.06), 0.5) * env(t, 0.02, 0.07) * 0.7 } },
  magic: { seconds: 1, volume: 0.34, make: (sr) => { const b = bp(sr), n = notes([880, 1175, 1319, 1760, 2349], 0.045, (t, f) => bell(t, f, [[1, 0.5, 0.2], [2.01, 0.2, 0.12], [3.9, 0.1, 0.06]]) * Math.min(1, t * 400)); return (t, i) => n(t, i) * 0.7 + b(nz(), 3200 + 2600 * t, 0.3) * env(t, 0.08, 0.2) * 0.12 } },
  freeze: { seconds: 0.9, volume: 0.32, make: (sr) => { const h = hp(sr); let c = 0; return (t) => { if (rng.next() < (60 * Math.exp(-t / 0.2)) / sr) c = 1; c *= 0.985; return bell(t, 2093, [[1, 0.35, 0.22], [1.26, 0.3, 0.18], [1.89, 0.25, 0.12], [2.7, 0.2, 0.07]]) * Math.min(1, t * 300) + h(nz() * c, 3500) * 0.9 + h(nz(), 5000) * env(t, 0.004, 0.06) * 0.35 } } },
  chop: { seconds: 0.3, volume: 0.5, make: (sr) => { const k = knock(150, 0.05, 1900, 0.018)(sr), b = bp(sr); return (t, i) => k(t, i) + b(nz(), 620, 0.12) * env(t, 0.0006, 0.045) * 0.5 } },
  dig: { seconds: 0.42, volume: 0.42, make: (sr) => { const b = bp(sr), l = lp(sr); let g = 0; return (t) => { if (rng.next() < 700 / sr) g = 1; g *= 0.97; return b(nz(), 1500, 0.8) * (0.35 + g) * hump(t, 0, 0.17) * 1.2 + l(nz() * (0.5 + g), 420) * click(t, 0.17, 0.05) * 3 } } },
  plant: { seconds: 0.45, volume: 0.36, make: (sr) => { const l = lp(sr), o = osc(sr), p = osc(sr); return (t) => l(nz(), 520) * (click(t, 0, 0.03) + 0.8 * click(t, 0.12, 0.03)) * 2.2 + o(130) * (click(t, 0, 0.04) + 0.7 * click(t, 0.12, 0.04)) * 0.6 + p(420 + 900 * Math.max(0, t - 0.22)) * hump(t, 0.22, 0.36) * 0.5 } },
  water: { seconds: 1.2, volume: 0.32, make: (sr) => { const b = bp(sr), o = osc(sr); let f = 500, a = 0, age = 0; return (t) => { if (rng.next() < 34 / sr) { f = 420 + rng.next() * 900; a = 0.5 + rng.next() * 0.5; age = 0 } age += 1 / sr; a *= 0.9994; return (o(f * (1 + age * 5)) * a * 0.45 + b(nz(), 1500 + 500 * Math.sin(t * 31), 0.7) * 0.5) * Math.min(1, t * 14, (1.2 - t) * 4) } } },
  reel: { seconds: 0.7, volume: 0.3, make: (sr) => { const b = bp(sr), l = lp(sr); return (t) => { const u = t % 0.036; return (b(nz(), 2500, 0.16) * Math.exp(-u / 0.004) * 0.5 + l(Math.exp(-u / 0.0015), 3000) * 0.5 + Math.sin(t * TAU * 180) * 0.04) * Math.min(1, t * 20, (0.7 - t) * 10) } } },
  bite: { seconds: 0.5, volume: 0.4, make: (sr) => { const o = osc(sr), b = bp(sr); return (t) => o(t < 0.13 ? 620 - 2600 * t : 700 - 2400 * (t - 0.13)) * (hump(t, 0, 0.1) + hump(t, 0.13, 0.25)) * 0.8 + b(nz(), 1300, 0.5) * click(t, 0.13, 0.09) * Math.min(1, Math.max(0, t - 0.13) * 90) * 0.5 } },
  moo: { seconds: 1.5, volume: 0.42, make: (sr) => { const v = voice(sr), l = lp(sr); return (t) => { const open = hump(t, 0.12, 1.35), f = 112 + 30 * hump(t, -0.1, 1.5) - 14 * t; return l(v(f * (1 + 0.01 * Math.sin(t * 33)), 300 + 340 * open, 820 + 260 * open, 0.05), 900 + 1700 * open) * Math.min(1, t * 8) * clamp((1.45 - t) * 4) } } },
  cluck: { seconds: 0.62, volume: 0.36, make: (sr) => { const v = voice(sr); return (t) => { const p = t < 0.1 ? t / 0.1 : t < 0.24 ? (t - 0.14) / 0.1 : (t - 0.28) / 0.32, long = t > 0.28; if (p < 0 || p > 1) return 0; return v(long ? 520 + 420 * Math.sin(p * 2.4) : 470 + 160 * p, long ? 1150 : 900, 2300, 0.25) * Math.sin(p * Math.PI) ** 0.6 * (long ? 1 : 0.6) } } },
  bark: { seconds: 0.55, volume: 0.48, make: (sr) => { const v = voice(sr); return (t) => { const u = t < 0.24 ? t : t - 0.26; if (u < 0) return 0; return sat(v(330 * Math.exp(-u / 0.16) + 120, 760 - 1200 * u, 1650, 0.55) * env(u, 0.008, 0.05) * 2.4, 1.6) } } },
  growl: { seconds: 1.4, volume: 0.5, make: (sr) => { const v = voice(sr), l = lp(sr); return (t) => { const r = 0.45 + 0.55 * Math.abs(Math.sin(t * 25 * Math.PI * (1 + 0.1 * Math.sin(t * 7)))); return sat((v(68 + 10 * Math.sin(t * 5) + nz() * 4, 330 + 160 * hump(t, 0.1, 1.2), 900, 0.7) * 1.6 + l(nz(), 160) * 0.5) * r, 1.8) * hump(t, 0, 1.4) ** 0.6 } } },
  kick: { seconds: 0.3, volume: 0.5, make: knock(98, 0.06, 1500, 0.014, 0.9) }, bounce: { seconds: 0.25, volume: 0.36, make: (sr) => { const o = osc(sr), l = lp(sr); return (t) => o(150 + 190 * Math.exp(-t / 0.016)) * env(t, 0.0008, 0.045) + l(nz(), 1700) * env(t, 0.0006, 0.007) } },
  whistle: { seconds: 0.75, volume: 0.19, make: (sr) => { const a = osc(sr), c = osc(sr), b = bp(sr); return (t) => { const pea = 0.72 + 0.28 * Math.sin(t * TAU * 31), hz = 2280 + 70 * Math.sin(t * TAU * 31); return (a(hz) * 0.6 + c(hz * 1.17) * 0.3 + b(nz(), 2500, 0.2) * 0.07) * pea * Math.min(1, t * 60, Math.max(0, 0.72 - t) * 22) } } },
  crowd: { seconds: 2.6, volume: 0.4, make: (sr) => cheer(sr, 0.3, 0.75) },
  goal: { seconds: 3.2, volume: 0.5, make: (sr) => { const c = cheer(sr, 0.12, 1.2), h = saws(sr, [0.997, 1.003, 1.26, 1.498]), l = lp(sr); return (t, i) => c(t, i) * 0.75 + l(h(233), 1500) * Math.min(1, t * 30) * clamp((1.1 - t) * 6) * 0.8 } },
  net: { seconds: 0.4, volume: 0.36, make: (sr) => { const b = bp(sr), c = bp(sr); return (t) => (b(nz(), 3600 - 3000 * t, 0.5) * 0.7 + c(nz(), 1400, 0.4) * 0.4) * env(t, 0.012, 0.08) * (0.6 + 0.4 * Math.sin(t * 260)) } },
  putt: { seconds: 0.2, volume: 0.42, make: (sr) => { const k = knock(430, 0.03, 3800, 0.005, 0.7)(sr); return (t, i) => k(t, i) + Math.sin(t * TAU * 1240) * Math.exp(-t / 0.012) * 0.5 } },
  hole: { seconds: 1.1, volume: 0.36, make: (sr) => { const o = osc(sr), l = lp(sr), n = notes([784, 1047, 1319], 0.07, soft(0.16)); const at = [0, 0.11, 0.18, 0.225, 0.255]; return (t, i) => { let k = 0; for (let j = 0; j < 5; j++) k += click(t, at[j]!, 0.022) * (1 - j * 0.16); return (o(360) * 0.7 + l(nz(), 1500) * 0.8) * k * 0.6 + (t > 0.34 ? n(t - 0.34, i) * 0.45 : 0) } } },
  card: { seconds: 0.16, volume: 0.32, make: (sr) => { const b = bp(sr), l = lp(sr); return (t) => b(nz(), 3200, 0.7) * hump(t, 0, 0.05) * 0.7 + l(nz(), 1300) * click(t, 0.045, 0.012) * 2 } }, flip: { seconds: 0.2, volume: 0.28, make: (sr) => { const b = bp(sr); return (t) => b(nz(), 1300 + 4200 * (t / 0.12), 0.45) * hump(t, 0, 0.13) + b(nz(), 2000, 0.4) * click(t, 0.12, 0.01) * 0.8 } },
  stone: { seconds: 0.26, volume: 0.44, make: (sr) => { const k = knock(170, 0.035, 1100, 0.03, 1.1)(sr); return (t, i) => k(t, i) + bell(t, 1870, [[1, 0.25, 0.012], [1.7, 0.2, 0.008]]) } },
  door: { seconds: 0.55, volume: 0.48, make: (sr) => { const k = knock(84, 0.09, 700, 0.05)(sr), b = bp(sr); return (t, i) => k(t, i) + b(nz(), 1900, 0.2) * (click(t, 0.1, 0.006) + click(t, 0.17, 0.01)) * 0.5 } },
  creak: { seconds: 1.3, volume: 0.3, make: (sr) => { const a = bp(sr), b = bp(sr), c = bp(sr); let p = 0; return (t) => { p += (26 + 40 * Math.sin(t * 2.1) ** 2 + 6 * nz()) / sr; const hit = p >= 1 ? 1 : 0; if (hit) p -= 1; return (a(hit * 30, 640 + 180 * t, 0.05) + b(hit * 30, 1180 + 320 * t, 0.05) * 0.7 + c(hit * 30, 2300, 0.08) * 0.3) * hump(t, 0, 1.3) } } },
  chest: { seconds: 1.5, volume: 0.42, make: (sr) => { const k = knock(120, 0.05, 1200, 0.03)(sr), n = notes([523, 659, 784, 988, 1319], 0.075, (t, f) => bell(t, f, [[1, 0.5, 0.3], [2, 0.2, 0.16], [3, 0.1, 0.08]]) * Math.min(1, t * 200)); return (t, i) => k(t, i) * 0.55 + (t > 0.16 ? n(t - 0.16, i) * 0.75 : 0) } },
  key: { seconds: 0.6, volume: 0.28, make: () => { const hits = [[0, 3150], [0.06, 4020], [0.1, 3560], [0.17, 4700], [0.24, 3900], [0.34, 2600]] as const; return (t) => { let s = 0; for (const [at, f] of hits) if (t > at) s += bell(t - at, f, [[1, 0.4, 0.05], [1.51, 0.3, 0.035], [2.4, 0.15, 0.02]]) * Math.min(1, (t - at) * 1500); return s } } },
  heartbeat: { seconds: 0.9, volume: 0.6, make: (sr) => { const o = osc(sr), l = lp(sr); return (t) => { const u = t < 0.24 ? t : t - 0.24, k = t < 0.24 ? 1 : 0.72; return (o(48 + 34 * Math.exp(-u / 0.03)) * env(u, 0.006, 0.075) + l(nz(), 190) * env(u, 0.004, 0.03) * 1.5) * k } } },
  whisper: { seconds: 1.8, volume: 0.34, make: (sr) => { const a = bp(sr), b = bp(sr), h = hp(sr), at = [0, 0.26, 0.42, 0.74, 0.98, 1.3], f1 = [560, 420, 700, 380, 620, 480], f2 = [1500, 2100, 1200, 2300, 1700, 1300]; return (t) => { let j = 0; while (j < 5 && t > at[j + 1]!) j++; const k = hump(t, at[j]!, at[j]! + (j === 5 ? 0.5 : at[j + 1]! - at[j]! + 0.03)), n = nz(); return (a(n, f1[j]!, 0.25) * 0.35 + b(n, f2[j]!, 0.18) * 0.45 + h(n, 5200) * (j % 2 ? 0.25 : 0.06)) * k } } },
  thunder: { seconds: 3.6, volume: 0.62, make: (sr) => { const l = lp(sr), r = lp(sr), m = lp(sr); return (t) => { const crack = l(nz(), 4200 * Math.exp(-t / 0.12) + 260) * (env(t, 0.004, 0.09) + 0.6 * click(t, 0.13, 0.07)), roll = 0.5 + 0.5 * m(nz() * 22, 3); return sat(crack * 1.7 + r(nz(), 130) * Math.min(1, t * 6) * Math.exp(-t / 1.1) * 3.4 * clamp(roll, 0.15, 1.4), 1.3) * clamp((3.6 - t) * 1.5) } } },
  horn: { seconds: 0.7, volume: 0.23, make: (sr) => { const a = pulse(sr, 0.4), b = pulse(sr, 0.45), l = lp(sr); return (t) => l(a(392) + b(494), 2100) * 0.5 * Math.min(1, t * 70, Math.max(0, 0.66 - t) * 24) } }, siren: { seconds: 2.4, volume: 0.15, make: (sr) => { const p = pulse(sr, 0.5), l = lp(sr), o = osc(sr); return (t) => { const f = 640 + 560 * (0.5 - 0.5 * Math.cos((t / 1.2) * TAU)); return (l(p(f), 2200) * 0.4 + o(f) * 0.5) * Math.min(1, t * 12, (2.4 - t) * 5) } } },
  screech: { seconds: 0.9, volume: 0.19, make: (sr) => { const a = bp(sr), b = bp(sr), s = saw(sr); return (t) => { const f = 1650 - 260 * t + 40 * Math.sin(t * 90), x = nz() * 0.8 + s(f) * 0.6; return (a(x, f, 0.06) * 0.12 + b(x, f * 1.52, 0.1) * 0.08) * Math.min(1, t * 26) * clamp((0.88 - t) * 4) } } },
  turbine: { seconds: 2.2, volume: 0.28, make: (sr) => { const o = osc(sr), p = osc(sr), b = bp(sr); return (t) => { const k = 1 - (1 - Math.min(1, t / 1.7)) ** 2, f = 260 + 1500 * k; return (o(f) * 0.28 + p(f * 1.51) * 0.14 + b(nz(), 500 + 2400 * k, 0.6) * 0.7) * Math.min(1, t * 4) * clamp((2.2 - t) * 3) } } },
  rotor: { seconds: 1.4, volume: 0.42, make: (sr) => { const l = lp(sr), o = osc(sr); let p = 0; return (t) => { p += (4 + 8 * Math.min(1, t)) / sr; const u = (p % 1) / 11; return (l(nz(), 900) * Math.exp(-u / 0.018) * 2 + o(74) * Math.exp(-u / 0.03)) * Math.min(1, t * 5) * clamp((1.4 - t) * 4) } } },
  missile: { seconds: 1.3, volume: 0.4, make: (sr) => { const b = bp(sr), l = lp(sr); return (t) => sat(b(nz(), 500 + 2600 * Math.min(1, t * 1.6), 0.55) * env(t, 0.05, 0.42) + l(nz(), 340) * env(t, 0.004, 0.24) * 2.4, 1.3) } },
  shield: { seconds: 0.9, volume: 0.32, make: (sr) => { const o = osc(sr), p = osc(sr); return (t) => { const f = 220 + 330 * (1 - Math.exp(-t / 0.12)); return (o(f + 60 * Math.sin(t * TAU * 47)) * 0.5 + p(f * 2.01) * 0.25 + Math.sin(t * TAU * f * 3) * 0.1) * env(t, 0.03, 0.26) * (0.8 + 0.2 * Math.sin(t * TAU * 23)) } } },
  teleport: { seconds: 0.8, volume: 0.32, make: (sr) => { const o = osc(sr), p = osc(sr), b = bp(sr); return (t) => { const f = t < 0.34 ? 260 + 5200 * t * t * 2.4 : 1900 * Math.exp(-(t - 0.34) / 0.14) + 180; return (o(f) * 0.6 * (0.6 + 0.4 * Math.sin(t * TAU * 38)) + p(f * 1.49) * 0.3 + b(nz(), f * 2, 0.4) * 0.3) * (t < 0.34 ? Math.min(1, t * 9) : Math.exp(-(t - 0.34) / 0.12)) } } },
  levelup: { seconds: 1.7, volume: 0.38, make: (sr) => { const l = lp(sr), b = saws(sr, [0.998, 1.002, 1.2599, 1.4983]), n = notes([523, 659, 784, 1047, 1319, 1568], 0.075, soft(0.22)); return (t, i) => n(t, i) * 0.6 + (t > 0.4 ? l(b(523), 2600) * env(t - 0.4, 0.02, 0.3) * 0.45 : 0) } },
  combo: { seconds: 0.4, volume: 0.32, make: () => (t) => bell(t, 523.25, [[1, 0.7, 0.13], [2, 0.3, 0.07], [4.02, 0.18, 0.03]]) * Math.min(1, t * 900) }, tick: { seconds: 0.07, volume: 0.3, make: (sr) => { const b = bp(sr); return (t) => (b(nz(), 3000, 0.16) * 0.5 + Math.sin(t * TAU * 1850) * 0.6) * env(t, 0.0006, 0.008) } },
  gong: { seconds: 4.2, volume: 0.5, make: () => (t) => bell(t, 92, [[1, 0.7, 1.5], [1.49, 0.4, 1.1], [2.02, 0.4, 0.9], [2.74, 0.3, 0.7], [3.41, 0.25, 0.5], [4.6, 0.2, 0.34], [6.1, 0.12, 0.2]]) * Math.min(1, t * 240) * (1 - 0.35 * Math.exp(-t / 0.25)) * clamp((4.2 - t) * 1.2) },
})
function cheer(sr: number, rise: number, fall: number): Gen {
  const v = [[430, 0.3], [760, 0.35], [1150, 0.3], [2100, 0.4]].map(([f, q], j) => ({ f: f!, q: q!, b: bp(sr), w: 5 + j * 2.3, p: j * 1.7 })), h = bp(sr)
  return (t) => { let s = 0; const n = nz(); for (const x of v) s += x.b(n, x.f * (1 + 0.05 * Math.sin(t * x.w + x.p)), x.q) * x.q * (0.75 + 0.25 * Math.sin(t * x.w * 2.7 + x.p)); return (s + h(nz(), 2700, 0.1) * 0.03 * hump(t, rise, rise + 0.9)) * (t < rise ? (t / rise) ** 0.7 : Math.exp(-((t - rise) ** 1.5) / fall)) }
}

export const LOOPS2 = even({
  turbine: { seconds: 2 / N, loop: true, volume: 0.17, make: (sr) => { const b = bp(sr); return (t) => Math.sin(t * TAU * 1180) * 0.2 + Math.sin(t * TAU * 1772 + 0.4 * Math.sin(t * TAU * 3)) * 0.1 + Math.sin(t * TAU * 590) * 0.12 + b(nz(), 2100, 0.8) * 0.5 } },
  rotor: { seconds: 1 / N, loop: true, volume: 0.3, make: (sr) => { const l = lp(sr), h = bp(sr); return (t) => { const u = (t * 11 + 0.6) % 1 / 11; return l(nz(), 700) * Math.exp(-u / 0.02) * 2 + Math.sin(u * TAU * 78) * Math.exp(-u / 0.028) + h(nz(), 1700, 0.5) * 0.12 } } },
  water: { seconds: 4 / N, loop: true, volume: 0.16, make: (sr) => { const b = bp(sr), l = lp(sr), o = osc(sr); let f = 600, a = 0, age = 0; return (t) => { if (rng.next() < 16 / sr) { f = 380 + rng.next() * 700; a = 0.3 + rng.next() * 0.5; age = 0 } age += 1 / sr; a *= 0.9993; return b(nz(), 900 + 240 * Math.sin((t / 4) * TAU), 0.8) * 0.5 + l(nz(), 340) * 0.5 + o(f * (1 + age * 4)) * a * 0.3 } } },
  night: { seconds: 6 / N, loop: true, volume: 0.1, make: (sr) => { const l = lp(sr); return (t) => { const c = (u: number, f: number, rate: number) => { const k = u % 1; return k < 0.42 ? Math.sin(t * TAU * f) * Math.max(0, Math.sin(k * TAU * rate)) * Math.sin((k / 0.42) * Math.PI) : 0 }; return c(t * 1, 4150, 7.5) * 0.5 + c(t * 0.5 + 0.3, 3620, 11) * 0.35 + c(t * 1.5 + 0.55, 4720, 6) * 0.16 + l(nz(), 260) * 0.3 } } },
  crowd: { seconds: 5 / N, loop: true, volume: 0.15, make: (sr) => { const v = [350, 520, 760, 1080, 1600].map((f, j) => ({ f, b: bp(sr), w: [2, 3, 5, 7, 11][j]! })); return (t) => { let s = 0; const n = nz(); for (const x of v) s += x.b(n, x.f, 0.3) * 0.3 * (0.65 + 0.35 * Math.sin((t / 5) * TAU * x.w + x.f)); return s } } },
  train: { seconds: 2 / N, loop: true, volume: 0.24, make: (sr) => { const l = lp(sr), b = bp(sr), o = osc(sr); return (t) => { const u = t % 1; let k = 0; for (const at of [0, 0.13, 0.5, 0.63]) k += click(u, at, 0.03); return l(nz(), 240) * 1.1 + (b(nz(), 1500, 0.3) * 0.35 + o(105) * 0.7) * k * 0.7 } } },
  tracks: { seconds: 1 / N, loop: true, volume: 0.24, make: (sr) => { const l = lp(sr), b = bp(sr); return (t) => { const u = (t * 14) % 1 / 14, k = Math.floor(t * 14) % 2 ? 0.7 : 1; let s = 0; for (const [f, a] of [[43, 1], [86, 0.6], [129, 0.35]] as const) s += (((t * f) % 1) - 0.5) * a; return l(s, 500) * 1.4 + (b(nz(), 1900, 0.3) * 0.35 + l(nz(), 800) * 0.2) * Math.exp(-u / 0.013) * k } } },
})

// ---- Instruments ------------------------------------------------------------

const C4 = 261.63, C2 = 65.41, C3 = 130.81
const vib = (t: number, depth: number, hz = 5.4, from = 0.3) => 1 + depth * Math.sin(t * TAU * hz) * clamp((t - from) * 3)

export const INST2 = even({
  celesta: { seconds: 1.8, make: () => (t) => bell(t, C4, [[1, 0.7, 0.5], [3.98, 0.22, 0.14], [10.1, 0.06, 0.03]]) * Math.min(1, t * 900) },
  theremin: { seconds: 4, make: (sr) => { const o = osc(sr), p = osc(sr); return (t) => { const f = C4 * vib(t, 0.013) * (1 - 0.03 * Math.exp(-t / 0.05)); return (o(f) * 0.8 + p(f * 2) * 0.13 + Math.sin(t * TAU * C4 * 3) * 0.03) * Math.min(1, t * 7) } } },
  cello: { seconds: 5, note: 48, make: (sr) => { const s = saws(sr, [0.996, 1.004]), l = lp(sr), m = lp(sr); return (t) => m(l(s(C3 * vib(t, 0.004)), 780), 1500) * Math.min(1, t * 3.4) * clamp((5 - t) * 1.5) } },
  pizz: { seconds: 0.7, note: 48, make: (sr) => { const s = saw(sr), l = lp(sr); return (t) => l(s(C3), 2400 * Math.exp(-t / 0.05) + 260) * env(t, 0.003, 0.15) } },
  ep: { seconds: 3, make: (sr) => { const l = lp(sr); return (t) => l(Math.sin(t * TAU * C4 + 1.1 * Math.exp(-t / 0.35) * Math.sin(t * TAU * C4)) * Math.exp(-t / 1.1) + 0.16 * Math.sin(t * TAU * C4 * 7) * Math.exp(-t / 0.05), 2600) * Math.min(1, t * 260) * (1 - 0.12 * Math.sin(t * TAU * 4.6)) * clamp((3 - t) * 3) } },
  nylon: { seconds: 1.6, make: string(C4, 1700, 0.9965) }, uke: { seconds: 0.8, make: string(C4, 3400, 0.989) }, upright: { seconds: 1.1, note: 36, make: (sr) => { const s = string(C2, 620, 0.9975)(sr), o = osc(sr); return (t, i) => s(t, i) * 1.2 * Math.exp(-t / 0.5) + o(C2 * (1 + 0.02 * Math.exp(-t / 0.02))) * env(t, 0.006, 0.3) * 0.5 } },
  block: { seconds: 0.2, make: (sr) => { const b = bp(sr); return (t) => Math.sin(t * TAU * 830) * Math.exp(-t / 0.022) + b(nz(), 1600, 0.3) * Math.exp(-t / 0.006) * 0.4 } },
  brush: { seconds: 0.3, make: (sr) => { const b = bp(sr); return (t) => b(nz(), 4200, 0.9) * env(t, 0.022, 0.055) } },
  flute: { seconds: 3.2, make: (sr) => { const o = osc(sr), p = osc(sr), b = bp(sr); return (t) => { const f = C4 * vib(t, 0.006, 5, 0.35); return (o(f) * 0.75 + p(f * 2) * 0.16 + b(nz(), C4 * 2, 0.4) * 0.05 * (1 + 2 * Math.exp(-t / 0.05))) * Math.min(1, t * 16) } } },
  mallet: { seconds: 1.2, make: (sr) => { const l = lp(sr); return (t) => (Math.sin(t * TAU * C4) * Math.exp(-t / 0.34) + 0.22 * Math.sin(t * TAU * C4 * 5.42) * Math.exp(-t / 0.035)) * Math.min(1, t * 700) + l(nz(), 1500) * Math.exp(-t / 0.006) * 0.4 } },
  marimba: { seconds: 0.8, make: () => (t) => (Math.sin(t * TAU * C4) * Math.exp(-t / 0.17) + 0.34 * Math.sin(t * TAU * C4 * 3.93) * Math.exp(-t / 0.03) + 0.1 * Math.sin(t * TAU * C4 * 9.2) * Math.exp(-t / 0.01)) * Math.min(1, t * 800) },
  steel: { seconds: 1.3, make: () => (t) => bell(t, C4, [[1, 0.6, 0.34], [2.003, 0.5 * Math.min(1, 0.4 + t * 12), 0.24], [2.99, 0.2, 0.13], [4.02, 0.12, 0.08], [5.4, 0.06, 0.03]]) * Math.min(1, t * 500) },
  shaker: { seconds: 0.16, make: (sr) => { const h = hp(sr); return (t) => h(nz(), 5600) * env(t, 0.018, 0.024) } }, conga: { seconds: 0.4, make: (sr) => { const o = osc(sr), b = bp(sr); return (t) => o(C4 * (1 + 0.3 * Math.exp(-t / 0.012))) * env(t, 0.001, 0.085) + b(nz(), 1500, 0.5) * Math.exp(-t / 0.007) * 0.8 } },
  stac: { seconds: 0.5, make: (sr) => { const s = saws(sr, [0.994, 1, 1.006]), l = lp(sr); return (t) => l(s(C4), 3000 * Math.exp(-t / 0.09) + 500) * env(t, 0.012, 0.1) } },
  brass: { seconds: 3.4, make: (sr) => { const s = saws(sr, [0.997, 1, 1.004]), l = lp(sr), m = lp(sr); return (t) => { const c = 500 + 2700 * Math.min(1, t * 11) * (0.55 + 0.45 * Math.exp(-t / 0.35)); return m(l(s(C4 * vib(t, 0.004, 5, 0.5)), c), c * 1.6) * Math.min(1, t * 26) } } },
  choir: { seconds: 5, make: (sr) => { const s = saws(sr, [0.993, 0.999, 1.007]), a = bp(sr), b = bp(sr), c = bp(sr); return (t) => { const x = s(C4 * vib(t, 0.005, 4.8, 0.2)) + nz() * 0.03; return (a(x, 660, 0.2) * 0.2 + b(x, 1120, 0.18) * 0.1 + c(x, 2700, 0.2) * 0.035) * Math.min(1, t * 1.8) * clamp((5 - t) * 1.2) } } },
  taiko: { seconds: 1.1, make: (sr) => { const o = osc(sr), l = lp(sr); return (t) => sat(o(64 * (1 + 1.3 * Math.exp(-t / 0.03))) * env(t, 0.002, 0.2) + l(nz(), 900) * env(t, 0.001, 0.06) * 2.1 + Math.sin(t * TAU * 151) * Math.exp(-t / 0.09) * 0.4, 1.2) } },
  cymbal: { seconds: 2.4, make: (sr) => { const h = hp(sr), b = bp(sr); return (t) => (h(nz(), 5200) * 0.8 + b(nz(), 3400, 0.5) * 0.3) * env(t, 0.003, 0.55) * clamp((2.4 - t) * 2) } }, rise: { seconds: 2, make: (sr) => { const b = bp(sr); return (t) => b(nz(), 900 + 4200 * (t / 2) ** 2, 0.6) * (t / 2) ** 2.4 * clamp((2 - t) * 30) } },
  slap: { seconds: 0.55, note: 40, make: (sr) => { const s = saw(sr), l = lp(sr), h = hp(sr), o = osc(sr), f = 82.41; return (t) => l(s(f), 3400 * Math.exp(-t / 0.045) + 300) * env(t, 0.002, 0.17) + o(f) * env(t, 0.003, 0.2) * 0.5 + h(nz(), 2500) * Math.exp(-t / 0.004) * 0.35 } },
  clav: { seconds: 0.3, make: (sr) => { const p = pulse(sr, 0.18), b = bp(sr), l = lp(sr); return (t) => { const x = p(C4); return (b(x, 1700 + 1200 * Math.exp(-t / 0.03), 0.4) * 0.6 + l(x, 900) * 0.4) * env(t, 0.0015, 0.075) } } },
  snap: { seconds: 0.22, make: (sr) => { const h = hp(sr), o = osc(sr); return (t) => h(nz(), 1900) * env(t, 0.0008, 0.05) * 0.8 + o(228) * env(t, 0.0008, 0.03) * 0.7 } }, clap: { seconds: 0.35, make: (sr) => { const b = bp(sr); return (t) => b(nz(), 1500, 0.45) * (click(t % 0.011, 0, 0.004) * (t < 0.033 ? 1 : 0) + click(t, 0.033, 0.06)) } },
  organ: { seconds: 3, make: () => (t) => { const f = C4 * (1 + 0.0025 * Math.sin(t * TAU * 6.4)); let s = 0; for (const [m, a] of [[0.5, 0.5], [1, 0.6], [1.5, 0.35], [2, 0.3], [3, 0.12], [4, 0.1]] as const) s += Math.sin(t * TAU * f * m) * a; return s * Math.min(1, t * 90) } },
  stab: { seconds: 0.5, make: (sr) => { const s = saws(sr, [0.996, 1, 1.005]), l = lp(sr); return (t) => l(s(C4), 700 + 3600 * Math.exp(-t / 0.1)) * env(t, 0.008, 0.13) } },
  glass: { seconds: 6, make: () => (t) => (Math.sin(t * TAU * C4 * 0.998) + Math.sin(t * TAU * C4 * 1.0025) + 0.45 * Math.sin(t * TAU * C4 * 2.004) * (0.6 + 0.4 * Math.sin(t * 1.9)) + 0.22 * Math.sin(t * TAU * C4 * 3.001) * (0.5 + 0.5 * Math.sin(t * 2.7))) * Math.min(1, t / 1.1) ** 1.5 * clamp((6 - t) / 2.2) },
  ping: { seconds: 1.6, make: () => (t) => bell(t, C4, [[1, 0.7, 0.42], [2.01, 0.24, 0.2], [5.1, 0.09, 0.05]]) * Math.min(1, t * 350) }, sub: { seconds: 5, note: 36, make: () => (t) => (Math.sin(t * TAU * C2) + 0.22 * Math.sin(t * TAU * C2 * 2) + 0.07 * Math.sin(t * TAU * C2 * 3)) * Math.min(1, t * 9) * clamp((5 - t) * 2) },
  chipA: { seconds: 1.4, make: (sr) => { const p = pulse(sr, 0.25); return (t) => p(C4 * vib(t, 0.006, 6.5, 0.2)) * (0.55 + 0.45 * Math.exp(-t / 0.12)) * Math.min(1, t * 900) } }, chipB: { seconds: 0.3, make: (sr) => { const p = pulse(sr, 0.125); return (t) => p(C4) * env(t, 0.001, 0.05) } }, chipL: { seconds: 2, make: (sr) => { const p = pulse(sr, 0.5); return (t) => p(C4 * vib(t, 0.008, 6, 0.18)) * Math.min(1, t * 500) } },
  tri: { seconds: 1, note: 48, make: () => (t) => { const p = (t * C3) % 1; return (Math.round((p < 0.5 ? 4 * p - 1 : 3 - 4 * p) * 7) / 7) * Math.min(1, t * 500) } }, chipK: { seconds: 0.16, make: (sr) => { const o = osc(sr); return (t) => Math.sign(o(60 + 260 * Math.exp(-t / 0.02))) * env(t, 0.001, 0.05) } }, chipS: { seconds: 0.2, make: (sr) => { let h = 0, n = 0; const step = sr / 9000; return (t) => { if (++n > step) { n = 0; h = nz() } return h * env(t, 0.001, 0.05) } } }, chipH: { seconds: 0.06, make: () => (t) => nz() * env(t, 0.0006, 0.012) },
  glock: { seconds: 1.2, make: () => (t) => bell(t, C4, [[1, 0.6, 0.45], [2.76, 0.3, 0.16], [5.4, 0.14, 0.06]]) * Math.min(1, t * 1200) }, timp: { seconds: 1.6, note: 43, make: (sr) => { const o = osc(sr), l = lp(sr); return (t) => o(98 * (1 + 0.05 * Math.exp(-t / 0.03))) * env(t, 0.002, 0.42) + Math.sin(t * TAU * 98 * 1.5) * Math.exp(-t / 0.22) * 0.35 + Math.sin(t * TAU * 196) * Math.exp(-t / 0.16) * 0.2 + l(nz(), 500) * Math.exp(-t / 0.02) * 0.7 } },
  tuba: { seconds: 0.8, note: 36, make: (sr) => { const s = saw(sr), l = lp(sr); return (t) => l(s(C2), 620 * Math.min(1, t * 20) + 90) * env(t, 0.025, 0.24) } }, march: { seconds: 0.2, make: (sr) => { const b = bp(sr), o = osc(sr); return (t) => b(nz(), 3300, 0.7) * env(t, 0.0008, 0.045) * 0.9 + o(210) * env(t, 0.0008, 0.025) * 0.6 } },
  thump: { seconds: 0.42, make: (sr) => { const o = osc(sr), h = hp(sr); return (t) => sat(o(47 + 175 * Math.exp(-t / 0.021)) * env(t, 0.0008, 0.15), 1.5) + h(nz(), 4000) * Math.exp(-t / 0.002) * 0.25 } }, lead: { seconds: 2.4, make: (sr) => { const s = saws(sr, [0.992, 0.998, 1.002, 1.008]), l = lp(sr), m = lp(sr); return (t) => { const c = 1900 + 3600 * Math.exp(-t / 0.12); return m(l(s(C4 * vib(t, 0.004, 5.5, 0.25)), c), c) * Math.min(1, t * 200) } } },
  bassE: { seconds: 0.9, note: 36, make: (sr) => { const s = saws(sr, [0.996, 1.004]), l = lp(sr), m = lp(sr); return (t) => { const c = 260 + 1700 * Math.exp(-t / 0.09); return sat(m(l(s(C2), c), c) * 1.2 + Math.sin(t * TAU * C2) * 0.6, 1.2) * env(t, 0.002, 0.34) } } }, gasp: { seconds: 2.6, make: (sr) => { const b = bp(sr); return (t) => b(nz(), 700 + 500 * Math.sin(t * 1.3), 0.12) * hump(t, 0, 2.6) } },
})
export type Inst = string

// ---- Written moods ----------------------------------------------------------
// The first six moods in audio.ts invent their tune. These are composed: every
// part is four bars with its own chords and tune, and the form puts sixteen parts
// in a row, so nothing repeats exactly for about three minutes.

const MAJOR = [0, 2, 4, 5, 7, 9, 11], MINOR = [0, 2, 3, 5, 7, 8, 10], HARMONIC = [0, 2, 3, 5, 7, 8, 11], DORIAN = [0, 2, 3, 5, 7, 9, 10], LYDIAN = [0, 2, 4, 6, 7, 9, 11]
export const SCALES = { major: MAJOR, minor: MINOR, harmonic: HARMONIC, dorian: DORIAN, lydian: LYDIAN }

/** One tune line per bar. A character per step: a scale step (0-9, then a-z), "-" holds, "." rests. Chords are semitones above the root. */
export interface Part { chords: number[][]; tune?: string[] }
export interface Written { bpm: number; /** Steps in a bar and in a beat. */ steps: number; beat: number; swing?: number; root: number; scale: number[]; /** How much of the room is heard. */ room: number; gain: number; insts: string[]; form: string; parts: Record<string, Part>; play(s: Score): void }

export type Out = (inst: string, at: number, midi: number, vol: number, pan: number, len: number) => void

/** What a mood or a song writes on. It holds one step at a time. */
export class Score {
  i = 0; bar = 0; e = 0.3; step = 0.12; chord: number[] = [0]; lines: string[] | null = null; root = 60; scale = MAJOR
  /** Letter of the part and its number in the form. */
  letter = ''; n = 0
  private at = 0
  constructor(private out: Out) {}
  set(k: number, m: Written, e: number, at: number, step: number) {
    this.i = k % m.steps; this.bar = Math.floor(k / m.steps); this.n = Math.floor(this.bar / 4); this.e = e; this.step = step
    this.at = at + (m.swing && this.i % 2 ? step * m.swing : 0); this.root = m.root; this.scale = m.scale
    this.letter = m.form[this.n % m.form.length]!; const p = m.parts[this.letter.toUpperCase()]!
    this.chord = p.chords[this.bar % p.chords.length]!; this.lines = p.tune ?? null
  }
  place(i: number, bar: number, at: number, step: number, chord: number[], e: number) { this.i = i; this.bar = bar; this.at = at; this.step = step; this.chord = chord; this.e = e }
  /** Fades a layer in between two energies. */
  over(a: number, b: number) { return clamp((this.e - a) / (b - a)) }
  /** The same answer every time for the same place in the music. */
  chance(k: number, p: number) { return ((Math.imul((this.bar * 64 + this.i) * 31 + k * 977, 2654435761) >>> 16) & 1023) / 1023 < p }
  put(inst: string, midi: number, vol: number, pan = 0, steps = 0, late = 0) { if (vol > 0.004) this.out(inst, this.at + late * this.step, midi, vol, pan, steps * this.step) }
  /** Pattern of hits: X loud, x normal, o quiet. */
  hit(inst: string, pattern: string, vol: number, pan = 0, midi = 60) { const c = pattern[this.i % pattern.length]; if (c !== '.' && vol > 0) this.put(inst, midi, vol * (c === 'X' ? 1.35 : c === 'o' ? 0.42 : 1) * (this.chance(9, 0.5) ? 1 : 0.9), pan) }
  /** Whole chord at once, or strummed with a gap in steps. */
  stack(inst: string, vol: number, steps: number, up = 0, strum = 0) { this.chord.forEach((k, j) => this.put(inst, this.root + k + up, vol, (j - (this.chord.length - 1) / 2) * 0.22, steps, j * strum)) }
  /** One chord tone. Higher numbers go on into the next octave. */
  tone(j: number) { const n = this.chord.length; return this.chord[((j % n) + n) % n]! + 12 * Math.floor(j / n) }
  note(d: number) { const n = this.scale.length; return this.root + this.scale[((d % n) + n) % n]! + 12 * Math.floor(d / n) }
  /** Plays the tune of this part. echo repeats each note that many times. */
  tune(inst: string, vol: number, o: { up?: number; pan?: number; echo?: number; gap?: number; lines?: string[] | null } = {}) {
    const line = (o.lines ?? this.lines)?.[this.bar % 4], c = line?.[this.i]
    if (!line || !c || c === '.' || c === '-') return
    let n = 1; while (line[this.i + n] === '-') n++
    const midi = this.note(parseInt(c, 36)) + (o.up ?? 0)
    this.put(inst, midi, vol * (this.i % 4 ? 0.88 : 1), o.pan ?? 0, n)
    for (let k = 1; k <= (o.echo ?? 0); k++) this.put(inst, midi, vol * 0.42 ** k, k % 2 ? 0.55 : -0.55, n, k * (o.gap ?? 3))
  }
}

const Am = [0, 3, 7, 12], G = [0, 4, 7, 11]
export type Mood2 = 'spooky' | 'cosy' | 'epic' | 'funky' | 'space' | 'island' | 'chiptune' | 'victory'
export const MOODS2: Record<Mood2, Written> = {
  // A crooked waltz for music box, plucked strings and a wailing voice.
  spooky: {
    bpm: 92, steps: 12, beat: 4, root: 57, scale: HARMONIC, room: 0.55, gain: 1.5, insts: ['celesta', 'pizz', 'cello', 'theremin', 'gasp', 'timp', 'block'], form: '_ABA_CabCB_aBCAc',
    parts: {
      _: { chords: [Am, Am, [-4, 0, 3, 8], [-5, -1, 2, 8]] },
      A: { chords: [Am, [-7, -4, 0, 5], [-5, -1, 2, 8], Am], tune: ['9-8-7---4---', 'a-------5---', '8---6---4---', '7-------..4.'] },
      B: { chords: [Am, [-4, 0, 3, 8], [2, 5, 8, 11], [-5, -1, 2, 8]], tune: ['b---9---7---', 'c-------9---', 'a-9-8---5---', '6-------....'] },
      C: { chords: [[-7, -4, 0, 5], Am, [-5, -1, 2, 8], [2, 5, 8, 11]], tune: ['a-----------', '9-----8-7---', '8-----6-----', 'a-----------'] },
    },
    play(s) {
      const up = s.letter !== s.letter.toUpperCase()
      if (s.i === 0) { s.put('pizz', s.root - 12 + s.chord[0]!, 0.34); s.put('pizz', s.root - 24 + s.chord[0]!, 0.16); s.put('cello', s.root - 12 + s.chord[0]!, 0.11 + 0.12 * s.over(0.2, 0.8), -0.2, 12) }
      if (s.i === 4 || s.i === 8) for (let j = 1; j < 3; j++) s.put('pizz', s.root - 12 + s.tone(j + (s.i === 8 ? 1 : 0)), 0.15, j === 1 ? -0.35 : 0.35)
      if (s.letter.toUpperCase() === 'C') s.tune('theremin', 0.15, { up: 12, pan: 0.15 }); else s.tune('celesta', 0.24, { up: up ? 24 : 12, echo: 1, gap: 6, pan: -0.15 })
      if (s.letter === '_' && s.i % 4 === 2 && s.chance(1, 0.42)) s.put('celesta', s.root + 24 + s.tone(s.bar + s.i), 0.13, 0.5)
      if (s.i === 0 && s.bar % 8 === 5) s.put('gasp', 60, 0.1, 0.6)
      if (s.e > 0.45) { const k = s.over(0.4, 0.8); if (s.i === 0 || s.i === 10) s.put('timp', s.root - 24 + s.chord[0]!, (s.i ? 0.2 : 0.34) * k); if (s.i % 4 === 2 && s.chance(4, 0.3)) s.put('block', 60, 0.08 * k, 0.6) }
      if (s.e > 0.7 && s.i % 2 === 0) s.put('pizz', s.root + s.tone([0, 2, 1, 3, 2, 1][s.i / 2]!), 0.1 * s.over(0.65, 0.95), s.i % 4 ? 0.5 : -0.5)
    },
  },
  // Slow swing: electric piano, picked guitar, brushes, a flute that comes and goes.
  cosy: {
    bpm: 76, steps: 16, beat: 4, swing: 0.24, root: 55, scale: MAJOR, room: 0.3, gain: 1, insts: ['ep', 'nylon', 'upright', 'flute', 'mallet', 'brush', 'thump'], form: '_AB_CaBA_BcACb_a',
    parts: {
      _: { chords: [G, [-3, 0, 4, 7], [-7, -3, 0, 4], [-5, 0, 2, 9]] },
      A: { chords: [G, [-3, 0, 4, 7], [-7, -3, 0, 4], [-5, -1, 2, 5]], tune: ['4---2---4-5-4---', '2-----1-0-------', '2---4---7---5---', '4-------1-2-1---'] },
      B: { chords: [G, [-3, 0, 4, 7], [2, 5, 9, 12], [-5, 0, 2, 9]], tune: ['4---2---4-5-7---', '9-----8-7-------', '8---5-4-5-------', '4-------....1-2-'] },
      C: { chords: [[-7, -3, 0, 4], [-8, -5, -1, 2], [-10, -7, -3, 0], [-5, -1, 2, 5]], tune: ['..4-5-7---5-4---', '..4-6-8---6-4---', '..3-5-7---5-3---', '..1-4-6---8-----'] },
    },
    play(s) {
      const box = s.letter !== s.letter.toUpperCase() || s.letter === 'C'
      if (s.i === 0) s.stack('ep', 0.12, 12, 0, 0.12); if (s.i === 10 && s.bar % 2) s.stack('ep', 0.07, 5, 0, 0.06)
      if (s.i % 2 === 0) s.put('nylon', s.root + s.tone([0, 2, 1, 3, 2, 1, 3, 2][s.i / 2]!) , s.letter === '_' ? 0.2 : 0.13, 0.3)
      if (s.i === 0) s.put('upright', s.root - 24 + s.chord[0]! + (s.chord[0]! < -6 ? 12 : 0), 0.42); if (s.i === 8) s.put('upright', s.root - 24 + s.chord[2]! + (s.chord[2]! < -6 ? 12 : 0), 0.26); if (s.i === 14 && s.bar % 4 === 3) s.put('upright', s.root - 26 + (s.chord[0]! < -6 ? 12 : 0), 0.24)
      s.tune(box ? 'mallet' : 'flute', box ? 0.26 : 0.13, { up: 12, pan: -0.12, echo: box ? 1 : 0 })
      if (s.e > 0.2) { const k = 0.6 + 0.6 * s.over(0.2, 0.9); s.hit('brush', 'o.x.X.xoo.x.X.x.', 0.13 * k, 0.15); s.hit('thump', 'x.......o.x.....', 0.2 * k, 0, 55) }
      if (s.e > 0.6 && s.i % 4 === 2) s.put('mallet', s.root + 24 + s.tone((s.i - 2) / 4 + s.bar), 0.08 * s.over(0.55, 0.9), 0.5)
    },
  },
  // Running strings, big drums and a slow brass tune.
  epic: {
    bpm: 132, steps: 16, beat: 4, root: 50, scale: MINOR, room: 0.5, gain: 1.05, insts: ['stac', 'cello', 'brass', 'choir', 'taiko', 'cymbal', 'rise', 'march'], form: '_AB_CABcA_CBAcB_',
    parts: {
      _: { chords: [Am, Am, [-4, 0, 3, 8], [-2, 2, 5, 10]] },
      A: { chords: [Am, [-4, 0, 3, 8], [3, 7, 10, 15], [-2, 2, 5, 10]], tune: ['0-------4-------', '5-------4-3-2---', '4-------6-------', '4---3---1-------'] },
      B: { chords: [Am, [-4, 0, 3, 8], [3, 7, 10, 15], [-2, 2, 5, 10]], tune: ['7-------9-------', '9---7---5-------', '6---4---2---4---', '3-----------1---'] },
      C: { chords: [[5, 8, 12, 17], [-4, 0, 3, 8], Am, [-5, -1, 2, 7]], tune: ['3---5---7-------', '5---7---9-------', 'b---9---7-------', '8-------------..'] },
    },
    play(s) {
      const quiet = s.letter === '_', hot = s.over(0.25, 0.8)
      if (s.i % 2 === 0 || (s.e > 0.72 && s.i % 4 === 3)) s.put('stac', s.root + 12 + s.tone([0, 2, 1, 2, 0, 2, 1, 3][Math.floor(s.i / 2)]!), (s.i === 0 || s.i === 6 || s.i === 12 ? 0.24 : 0.13) * (0.7 + 0.4 * hot), s.i % 4 ? 0.35 : -0.35)
      if (s.i === 0) { s.put('cello', s.root - 12 + s.chord[0]!, 0.2 + 0.08 * hot, 0, 15); for (let j = 0; j < 3; j++) s.put('choir', s.root + 12 + s.chord[j]!, 0.09 + 0.05 * hot, (j - 1) * 0.5, 15) }
      if (!quiet) { s.tune('brass', 0.13 + 0.1 * hot, { up: 0 }); if (s.e > 0.6) s.tune('brass', 0.09 * s.over(0.55, 0.9), { up: 12, pan: 0.3 }) }
      s.hit('taiko', s.bar % 4 === 3 ? 'X.....x...x.x.xx' : s.bar % 2 ? 'X.....x...x.....' : 'X.....x.........', 0.3 + 0.24 * hot, -0.1, 57 + (s.i > 9 ? 4 : 0))
      if (s.e > 0.5) s.hit('march', '..x...x...x.x.xx', 0.12 * s.over(0.45, 0.9), 0.25)
      if (s.i === 0 && s.bar % 8 === 0 && !quiet) s.put('cymbal', 57, 0.16 + 0.08 * hot, 0.2); if (s.i === 0 && s.bar % 8 === 7) s.put('rise', 60, 0.12)
    },
  },
  // Tight band: slap bass, muted chords, a clipped lead and horn stabs.
  funky: {
    bpm: 104, steps: 16, beat: 4, swing: 0.16, root: 52, scale: DORIAN, room: 0.08, gain: 1.7, insts: ['slap', 'clav', 'thump', 'snap', 'chipH', 'organ', 'stab', 'steel', 'clap'], form: 'VAVBWaVCWBvAcWBA',
    parts: {
      V: { chords: [[3, 7, 10, 14], [3, 7, 10, 14], [3, 9, 14, 17], [3, 9, 14, 17]] },
      W: { chords: [[3, 7, 10, 14], [3, 9, 14, 17], [2, 5, 9, 14], [2, 5, 10, 14]] },
      A: { chords: [[3, 7, 10, 14], [3, 7, 10, 14], [3, 9, 14, 17], [3, 9, 14, 17]], tune: ['..7-9-7-6---....', '....4-6-7-------', '..7-9-a-9---....', '7-5-4-----..3-4-'] },
      B: { chords: [[3, 7, 10, 14], [2, 5, 9, 12], [0, 3, 7, 10], [5, 10, 14, 15]], tune: ['9-----8-7-------', '8-----7-5-------', '7-----6-4-------', '6-------....4-6-'] },
      C: { chords: [[3, 7, 10, 14], [3, 9, 14, 17], [3, 7, 10, 14], [3, 9, 14, 17]], tune: ['b-b...9-..7---..', 'a-a...9-..7---..', 'b-b...9-..7-9-..', 'a---9---7---5---'] },
    },
    play(s) {
      const B = s.letter.toUpperCase() === 'B', bass = B ? ['2--.2.9-..2-.2.4', '1--.1.8-..1-.3.1', '0--.0.7-..4-.6.7', '3--.3.a-..3-.4.6'] : s.letter === 'W' ? ['0--.0.7-..6-4.3.', '3--.3.a-..9-7.6.', '6--.6.4-..3-.4.6', '4--.4.b-..8-6.5.'] : ['0--.0.7-..6-4.3.', '0--.0.7-..4-3.2-', '3--.3.a-..9-7.6.', '3--.3.a-..6-5.4-']
      s.tune('slap', 0.28, { up: -24, lines: bass })
      const chop = s.bar % 2 ? '..x..x.x..x..xo.' : '..x..x.x..x.x.o.', c = chop[s.i]
      if (c !== '.') for (let j = 0; j < 3; j++) s.put('clav', s.root + 12 + s.chord[j]!, (c === 'o' ? 0.09 : 0.17), 0.35)
      s.hit('thump', s.bar % 4 === 3 ? 'X.....x...x.x...' : 'X.....x...x..x..', 0.3 + 0.12 * s.over(0.3, 0.9)); s.hit('snap', s.bar % 4 === 3 ? '....X..o.o..X.xx' : '....X..o.o..X..o', 0.2 + 0.12 * s.over(0.3, 0.9), 0.05); s.hit('chipH', 'x.xox.xxx.xox.xx', 0.07 + 0.05 * s.over(0.3, 0.9), 0.25)
      if (B && s.i === 0) s.stack('organ', 0.05, 12, 0)
      if (s.lines) s.tune(s.letter === s.letter.toUpperCase() ? 'steel' : 'organ', s.letter === s.letter.toUpperCase() ? 0.15 : 0.09, { up: 12, pan: -0.25 })
      if (s.e > 0.4 && (s.letter === 'V' || s.letter === 'W') && s.bar % 4 === 3 && (s.i === 6 || s.i === 9)) s.stack('stab', 0.13 * s.over(0.3, 0.8), 0, 12)
      if (s.e > 0.65) s.hit('clap', '....x.......x...', 0.16 * s.over(0.6, 0.9), -0.2)
    },
  },
  // Long glass chords, echoes, a deep floor. A heartbeat only when it gets busy.
  space: {
    bpm: 62, steps: 16, beat: 4, root: 48, scale: LYDIAN, room: 0.7, gain: 0.8, insts: ['glass', 'ping', 'sub', 'theremin', 'celesta', 'thump', 'shaker', 'gasp'], form: '_aA_BbC_AcB_CaBc',
    parts: {
      _: { chords: [[0, 7, 14, 16], [0, 7, 14, 18], [-3, 4, 12, 16], [-3, 4, 11, 14]] },
      A: { chords: [[0, 7, 14, 16], [0, 7, 14, 18], [2, 9, 14, 18], [2, 9, 16, 18]], tune: ['4-----------6---', '8-------7-------', '5-----------8---', '6---------------'] },
      B: { chords: [[-3, 4, 12, 16], [-3, 4, 11, 14], [4, 11, 16, 19], [-5, 2, 11, 18]], tune: ['7-----------9---', 'b-------a-------', '9-----------8---', '8---------------'] },
      C: { chords: [[5, 12, 16, 19], [5, 12, 16, 21], [0, 7, 14, 16], [2, 9, 14, 18]], tune: ['....5-----4-....', '....9-----7-....', '....8-----7-....', '....8-----6-....'] },
    },
    play(s) {
      if (s.i === 0) { s.stack('glass', 0.19, 0, 0); s.put('sub', s.root - 12 + s.chord[0]!, 0.15, 0, 15) }
      const busy = 0.2 + 0.34 * s.over(0.1, 0.8)
      if (s.i % 2 === 0 && s.chance(1, busy)) { const midi = s.root + 24 + s.tone(((s.i / 2) * 3 + s.bar) % 5); for (let k = 0; k < 4; k++) s.put('ping', midi, 0.21 * 0.55 ** k, k % 2 ? 0.6 : -0.6, 0, k * 3) }
      s.tune(s.letter === s.letter.toUpperCase() ? 'theremin' : 'celesta', s.letter === s.letter.toUpperCase() ? 0.075 : 0.15, { up: 12, echo: 2, gap: 6 })
      if (s.i === 8 && s.bar % 8 === 3) s.put('gasp', 72, 0.12, -0.5)
      if (s.e > 0.45) { const k = s.over(0.4, 0.8); s.hit('thump', 'x...o...x...o...', 0.26 * k, 0, 52); s.hit('shaker', 'o.xoo.xoo.xoo.xo', 0.1 * k, 0.3); if (s.e > 0.7 && s.i % 2 === 0) s.put('ping', s.root + 12 + s.tone((s.i / 2) % 4), 0.1 * s.over(0.65, 0.9), 0.2) }
    },
  },
  // Steel drum over marimba, off-beat strums and hand drums.
  island: {
    bpm: 108, steps: 16, beat: 4, swing: 0.06, root: 60, scale: MAJOR, room: 0.16, gain: 1.14, insts: ['steel', 'marimba', 'uke', 'upright', 'shaker', 'conga', 'thump'], form: '_AB_ACbA_CBaB_Ca',
    parts: {
      _: { chords: [[0, 4, 7, 12], [5, 9, 12, 17], [-5, -1, 2, 7], [0, 4, 7, 12]] },
      A: { chords: [[0, 4, 7, 12], [5, 9, 12, 17], [-5, -1, 2, 7], [0, 4, 7, 12]], tune: ['4--4--5-4--2--..', '5--5--7-5--3--..', '6--6--8-6--4--..', '7-----4-2--0----'] },
      B: { chords: [[-3, 0, 4, 9], [5, 9, 12, 17], [0, 4, 7, 12], [-5, -1, 2, 7]], tune: ['9--8--7-5-------', '7--5--3-5-------', '4--5--7-9-------', '8--7--6-4-----..'] },
      C: { chords: [[5, 9, 12, 17], [0, 4, 7, 12], [2, 5, 9, 14], [-5, -1, 2, 5]], tune: ['..a-9-a-c--a--..', '..9-8-9-b--9--..', '..8-7-8-a--8--..', '8-6-4--6-8------'] },
    },
    play(s) {
      const low = s.root - 24 + s.chord[0]! + (s.chord[0]! < 0 ? 0 : s.chord[0]! > 4 ? -12 : 0)
      if (s.i === 0) s.put('upright', low, 0.42); else if (s.i === 6) s.put('upright', low + 7, 0.28); else if (s.i === 8 || s.i === 14) s.put('upright', low + (s.i === 14 && s.bar % 2 ? 4 : 0), 0.3)
      if (s.i % 4 === 2) s.stack('uke', 0.13, 0, 0, s.i % 8 === 2 ? 0.1 : 0.05)
      const m = [0, -1, -1, 2, -1, -1, 1, -1, 3, -1, -1, 2, -1, -1, 1, -1][s.i]!
      if (m >= 0) s.put('marimba', s.root + s.tone(m), s.letter === '_' ? 0.24 : 0.15, -0.35)
      s.tune(s.letter === s.letter.toUpperCase() ? 'steel' : 'marimba', s.letter === s.letter.toUpperCase() ? 0.2 : 0.26, { up: 12, pan: 0.1, echo: 1 })
      s.hit('shaker', 'xoxoXoxoxoxoXoxo', 0.09 + 0.05 * s.over(0.2, 0.8), 0.4)
      if (s.e > 0.2) { const k = 0.6 + 0.6 * s.over(0.2, 0.9); s.hit('conga', s.bar % 4 === 3 ? '..x...x...xxx.xx' : '......x...x...x.', 0.18 * k, -0.4, 60); s.hit('conga', '..o.x.....o.x...', 0.15 * k, -0.25, 67); s.hit('thump', 'x..x....x..x....', 0.2 * k, 0, 57) }
    },
  },
  // Square waves, fast broken chords and noise drums.
  chiptune: {
    bpm: 150, steps: 16, beat: 4, root: 57, scale: MINOR, room: 0.03, gain: 1.05, insts: ['chipA', 'chipB', 'chipL', 'tri', 'chipK', 'chipS', 'chipH'], form: 'ABACDBaCADbcABDC',
    parts: {
      A: { chords: [Am, [-4, 0, 3, 8], [3, 7, 10, 15], [-2, 2, 5, 10]], tune: ['7-7-..9-8-7-4---', '5-5-..7-9-7-5---', '9-9-..b-a-9-6---', '8-8-..a-8-6-3---'] },
      B: { chords: [Am, [-4, 0, 3, 8], [-2, 2, 5, 10], [-5, -1, 2, 7]], tune: ['b-----9-7-------', 'c-----9-7-------', 'd-----a-8-------', 'b---..4-..8-b---'] },
      C: { chords: [[3, 7, 10, 15], [-2, 2, 5, 10], Am, [-4, 0, 3, 8]], tune: ['9-b-d-b-9---6---', 'a-8-a-d-a-------', 'b-9-b-e-b-------', 'c---a---9---7---'] },
      D: { chords: [[5, 8, 12, 17], Am, [-4, 0, 3, 8], [-5, -1, 2, 7]], tune: ['3-5-7-a---7-5---', '4-7-9-b---9-7---', '5-7-9-c---9-7---', '4---....8---b---'] },
    },
    play(s) {
      const cap = s.letter === s.letter.toUpperCase()
      s.tune(cap ? 'chipA' : 'chipL', cap ? 0.13 : 0.1, { echo: 1, gap: 3, pan: -0.1 })
      s.put('chipB', s.root + 12 + s.tone([0, 1, 2, 3][s.i % 4]!), 0.045 + 0.03 * s.over(0.2, 0.9), 0.4)
      if (s.i % 2 === 0) s.put('tri', s.root - 24 + s.chord[0]! + (s.chord[0]! < -3 ? 12 : 0) + (s.i % 4 === 2 ? 12 : 0), 0.24, 0, 1.7)
      if (s.e > 0.15) { const k = 0.55 + 0.6 * s.over(0.15, 0.85); s.hit('chipK', s.bar % 4 === 3 ? 'x...x...x.x.x...' : 'x.......x.x.....', 0.24 * k); s.hit('chipS', s.bar % 4 === 3 ? '....x.......x.xx' : '....x.......x...', 0.2 * k); s.hit('chipH', 'x.o.x.o.x.o.x.oo', 0.09 * k, 0.2) }
      if (s.e > 0.65) s.tune('chipB', 0.09 * s.over(0.6, 0.9), { up: 12, pan: 0.3 })
    },
  },
  // A parade in triplets, for the moment after winning.
  victory: {
    bpm: 112, steps: 12, beat: 3, root: 58, scale: MAJOR, room: 0.35, gain: 1.25, insts: ['brass', 'stab', 'glock', 'march', 'timp', 'tuba', 'cymbal', 'stac', 'choir'], form: 'ABCABDaCBDAbCDBA',
    parts: {
      A: { chords: [[0, 4, 7, 12], [5, 9, 12, 17], [-5, -1, 2, 7], [0, 4, 7, 12]], tune: ['4--4-47-----', '7--7-75-----', '8--8-86--4--', '7-----------'] },
      B: { chords: [[0, 4, 7, 12], [5, 9, 12, 17], [-5, -1, 2, 7], [0, 4, 7, 12]], tune: ['4--4-47--9--', 'a--c--a--7--', '6--6-78--6--', '7-----7.....'] },
      C: { chords: [[-3, 0, 4, 9], [5, 9, 12, 17], [-5, -1, 2, 7], [0, 4, 7, 12]], tune: ['9-----7--5--', '7-----5--3--', '8-----6--4--', '7--9--b-----'] },
      D: { chords: [[5, 9, 12, 17], [0, 4, 7, 12], [2, 5, 9, 14], [-5, -1, 2, 5]], tune: ['a--a-9a--c--', 'b-----9-----', 'a--a-98--a--', '8--..88--b--'] },
    },
    play(s) {
      const cap = s.letter === s.letter.toUpperCase(), hot = s.over(0.2, 0.8)
      s.tune(cap ? 'brass' : 'glock', cap ? 0.17 : 0.2, { up: cap ? 0 : 12, pan: -0.1 }); if (cap && s.n % 2) s.tune('glock', 0.1, { up: 12, pan: 0.35 })
      if (s.i % 6 === 0) s.put('tuba', s.root - 24 + s.chord[0]! + (s.i ? 7 : 0) + (s.chord[0]! > 4 ? -12 : 0), 0.34); if (s.i % 6 === 3) for (let j = 0; j < 3; j++) s.put('stab', s.root + s.chord[j]!, 0.08 + 0.04 * hot, 0.3)
      s.hit('march', s.bar % 4 === 3 ? 'X..x.xX.xxxx' : 'X..x.xX..x.x', 0.13 + 0.1 * hot, 0.15)
      if (s.i === 0) { s.put('timp', s.root - 12 + s.chord[0]! - (s.chord[0]! > 4 ? 12 : 0), 0.26 + 0.1 * hot); if (s.bar % 4 === 0) s.put('cymbal', 60, 0.13); if (s.e > 0.4) for (let j = 0; j < 3; j++) s.put('choir', s.root + 12 + s.chord[j]!, 0.1 * s.over(0.35, 0.8), (j - 1) * 0.5, 11) }
      if (s.bar % 4 === 3 && s.i > 8) s.put('timp', s.root - 29, 0.2 + 0.05 * (s.i - 8))
      if (s.e > 0.55 && s.i % 3 !== 1) s.put('stac', s.root + 12 + s.tone(s.i % 4), 0.1 * s.over(0.5, 0.9), 0.4)
    },
  },
}
