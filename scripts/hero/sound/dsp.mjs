// Small sound kit: noise, filters, echo, limiter, loudness, files. Everything at 48 kHz, no outside material.
import { writeFileSync, readFileSync } from 'node:fs'
export const SR = 48000, TAU = Math.PI * 2
export const db = x => 10 ** (x / 20), todb = x => 20 * Math.log10(Math.max(x, 1e-9)), clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, lerp = (a, b, k) => a + (b - a) * k
export const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k) }
export const buf = s => new Float32Array(Math.ceil(s * SR)), stereo = s => [buf(s), buf(s)]
export const rng = seed => { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
export const gauss = R => () => Math.sqrt(-2 * Math.log(R() + 1e-12)) * Math.cos(TAU * R())

/** One filter (cookbook). type: lp hp bp notch peak low high ap. */
export class Biquad {
  constructor(type, f, q = 0.707, gain = 0, sr = SR) { this.type = type; this.sr = sr; this.z1 = this.z2 = 0; this.set(f, q, gain) }
  set(f, q = this.q, gain = this.gain) {
    this.q = q; this.gain = gain; const w = TAU * clamp(f, 5, this.sr * 0.47) / this.sr, c = Math.cos(w), s = Math.sin(w), a = s / (2 * q), A = 10 ** (gain / 40)
    let b0, b1, b2, a0 = 1 + a, a1 = -2 * c, a2 = 1 - a
    switch (this.type) {
      case 'lp': b1 = 1 - c; b0 = b2 = b1 / 2; break
      case 'hp': b1 = -(1 + c); b0 = b2 = -b1 / 2; break
      case 'bp': b0 = a; b1 = 0; b2 = -a; break
      case 'notch': b0 = 1; b1 = -2 * c; b2 = 1; break
      case 'ap': b0 = 1 - a; b1 = -2 * c; b2 = 1 + a; break
      case 'peak': b0 = 1 + a * A; b1 = -2 * c; b2 = 1 - a * A; a0 = 1 + a / A; a2 = 1 - a / A; break
      default: { const r = 2 * Math.sqrt(A) * a, l = this.type === 'low' ? 1 : -1
        b0 = A * (A + 1 - l * (A - 1) * c + r); b1 = l * 2 * A * (A - 1 - l * (A + 1) * c); b2 = A * (A + 1 - l * (A - 1) * c - r); a0 = A + 1 + l * (A - 1) * c + r; a1 = l * -2 * (A - 1 + l * (A + 1) * c); a2 = A + 1 + l * (A - 1) * c - r }
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0; return this
  }
  run(x) { const y = this.b0 * x + this.z1; this.z1 = this.b1 * x - this.a1 * y + this.z2; this.z2 = this.b2 * x - this.a2 * y; return y }
}
export const filter = (b, type, f, q, gain) => { const F = new Biquad(type, f, q, gain); for (let i = 0; i < b.length; i++) b[i] = F.run(b[i]); return b }
/** 24 dB an octave. */
export const steep = (b, type, f) => filter(filter(b, type, f, 0.541), type, f, 1.307)
export const both = (s, fn) => { s[0] = fn(s[0], 0) ?? s[0]; s[1] = fn(s[1], 1) ?? s[1]; return s }
/** Variable state filter, f may change every sample. */
export class Svf { constructor() { this.a = this.b = 0 } run(x, f, q) { const g = Math.tan(Math.PI * clamp(f, 10, SR * 0.45) / SR), k = 1 / q, a1 = 1 / (1 + g * (g + k)), v3 = x - this.b, v1 = a1 * (this.a + g * v3), v2 = this.b + g * v1; this.a = 2 * v1 - this.a; this.b = 2 * v2 - this.b; this.lp = v2; this.bp = v1 * k; this.hp = x - k * v1 - v2; return v2 } }
export class Pink { constructor(R) { this.R = R; this.b = new Float64Array(7) } run() { const w = this.R() * 2 - 1, b = this.b; b[0] = 0.99886 * b[0] + w * 0.0555179; b[1] = 0.99332 * b[1] + w * 0.0750759; b[2] = 0.969 * b[2] + w * 0.153852; b[3] = 0.8665 * b[3] + w * 0.3104856; b[4] = 0.55 * b[4] + w * 0.5329522; b[5] = -0.7616 * b[5] - w * 0.016898; const y = b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + w * 0.5362; b[6] = w * 0.115926; return y * 0.11 } }
/** Slow wandering between -1 and 1, about f times a second. */
export const wander = (R, f) => { let a = R() * 2 - 1, b = R() * 2 - 1, k = 0; return () => { k += f / SR; if (k >= 1) { k -= 1; a = b; b = R() * 2 - 1 } return a + (b - a) * k * k * (3 - 2 * k) } }
/** A saw without folding. p phase 0..1, d step. */
export const saw = (p, d) => { let y = 2 * p - 1; if (p < d) { const t = p / d; y -= t + t - t * t - 1 } else if (p > 1 - d) { const t = (p - 1) / d; y -= t * t + t + t + 1 } return y }
export const mix = (to, from, at = 0, g = 1) => { const o = Math.round(at * SR); for (let i = Math.max(0, -o), n = Math.min(from.length, to.length - o); i < n; i++) to[i + o] += from[i] * g; return to }
export const mix2 = (to, from, at = 0, g = 1, pan = 0) => { const s = from.length === 2 && from[0].length !== undefined ? from : [from, from]; const a = (pan + 1) * Math.PI / 4; mix(to[0], s[0], at, g * Math.cos(a) * Math.SQRT2); mix(to[1], s[1], at, g * Math.sin(a) * Math.SQRT2); return to }
export const gain = (b, g) => { for (let i = 0; i < b.length; i++) b[i] *= typeof g === 'function' ? g(i / SR, i) : g; return b }
export const fade = (b, a, z) => { const na = Math.round(a * SR), nz = Math.round(z * SR), n = b.length; for (let i = 0; i < na && i < n; i++) b[i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / na); for (let i = 0; i < nz && i < n; i++) b[n - 1 - i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / nz); return b }

/** Echo of a room or a rock wall: eight crossed delays. time: seconds until 60 dB down. */
export function reverb(src, { time = 2.5, size = 1, damp = 5000, low = 180, pre = 0.02, tail = 0, seed = 3 } = {}) {
  const inL = src[0], inR = src[1], n = inL.length + Math.round(tail * SR), out = [new Float32Array(n), new Float32Array(n)], R = rng(seed)
  const len = [1433, 1601, 1867, 2053, 2251, 2399, 2647, 2903].map(x => Math.round(x * size) | 1), D = len.map(l => new Float32Array(l + 40)), pos = new Int32Array(8), g = len.map(l => 10 ** (-3 * l / SR / time)), lpk = Math.exp(-TAU * damp / SR), z = new Float64Array(8)
  const apl = [142, 379, 107, 277].map(x => Math.round(x * Math.sqrt(size))), ap = [0, 1].map(() => apl.map(l => ({ b: new Float32Array(l), i: 0 }))), hp = [new Biquad('hp', low, 0.7), new Biquad('hp', low, 0.7)], p = Math.round(pre * SR), ph = Array.from({ length: 8 }, () => R() * TAU), v = new Float64Array(8)
  const diff = (c, x) => { for (const a of ap[c]) { const d = a.b[a.i], y = -0.62 * x + d; a.b[a.i] = x + 0.62 * y; a.i = (a.i + 1) % a.b.length; x = y } return x }
  for (let i = 0; i < n; i++) {
    const j = i - p, xl = diff(0, hp[0].run(j >= 0 && j < inL.length ? inL[j] : 0)), xr = diff(1, hp[1].run(j >= 0 && j < inR.length ? inR[j] : 0)); let sum = 0
    for (let k = 0; k < 8; k++) { const l = D[k].length, m = 12 + 10 * Math.sin(ph[k] + i * TAU * (0.31 + k * 0.07) / SR), r = pos[k] - len[k] - m + 24 + 2 * l, a = Math.floor(r), f = r - a, y = D[k][a % l] * (1 - f) + D[k][(a + 1) % l] * f; z[k] = y * (1 - lpk) + z[k] * lpk; v[k] = z[k] * g[k]; sum += v[k] }
    sum *= 0.25; for (let k = 0; k < 8; k++) { D[k][pos[k]] = v[k] - sum + (k & 1 ? xr : xl) * 0.35; pos[k] = (pos[k] + 1) % D[k].length }
    out[0][i] = v[0] + v[2] - v[4] + v[6]; out[1][i] = v[1] + v[3] - v[5] + v[7]
  } return out
}
/** Soft bend with twice the rate inside, so the edges do not fold back. */
export function drive(b, amount, bias = 0) {
  const n = b.length, h = [], N = 31; for (let i = 0; i < N; i++) { const x = i - 15; h.push((x === 0 ? 0.5 : Math.sin(Math.PI * x / 2) / (Math.PI * x)) * (0.54 + 0.46 * Math.cos(Math.PI * x / 15.5))) }
  const up = new Float32Array(n * 2), o = Math.tanh(bias)
  for (let i = 0; i < n * 2; i++) { let y = 0; for (let k = i & 1; k < N; k += 2) { const j = (i - k) >> 1; if (j < 0) break; y += h[k] * b[j] } up[i] = Math.tanh(y * 2 * amount + bias) - o }
  for (let i = 0; i < n; i++) { let y = 0; for (let k = 0; k < N; k++) { const j = 2 * i + 30 - k; if (j >= 0 && j < 2 * n) y += h[k] * up[j] } b[i] = y / amount } // the two filters together wait 15 samples; the reading ahead takes them back
  return b
}
/** Gain riding from a loudness follower. */
export function compress(s, { thr = -18, ratio = 2, att = 0.01, rel = 0.12, knee = 6, makeup = 0, low = 0 } = {}) {
  const n = s[0].length, ka = Math.exp(-1 / (att * SR)), kr = Math.exp(-1 / (rel * SR)), h = [new Biquad('hp', low || 10, 0.7), new Biquad('hp', low || 10, 0.7)]; let g = 0, e = 0, most = 0
  for (let i = 0; i < n; i++) { const a = h[0].run(s[0][i]), b = h[1].run(s[1][i]), x = Math.max(Math.abs(a), Math.abs(b)); e = Math.max(x, e * 0.9995); const o = todb(e) - thr, r = o < -knee / 2 ? 0 : o > knee / 2 ? o : (o + knee / 2) ** 2 / (2 * knee), t = -r * (1 - 1 / ratio); g = t < g ? t + (g - t) * ka : t + (g - t) * kr; most = Math.min(most, g); const m = db(g + makeup); s[0][i] *= m; s[1][i] *= m }
  s.reduction = most; return s
}
const taps = (() => { const T = []; for (let p = 1; p < 4; p++) { const h = []; for (let k = -11; k <= 12; k++) { const x = k - p / 4; h.push(Math.sin(Math.PI * x) / (Math.PI * x) * (0.5 + 0.5 * Math.cos(Math.PI * x / 12.5))) } T.push(h) } return T })()
/** The highest point between the samples as well. */
export const peakAt = (b, i) => { let m = Math.abs(b[i]); if (i > 11 && i < b.length - 13) for (const h of taps) { let y = 0; for (let k = 0; k < 24; k++) y += h[k] * b[i + k - 11]; if (y > m) m = y; else if (-y > m) m = -y } return m }
export const truePeak = s => { let m = 0; for (const b of s) for (let i = 0; i < b.length; i++) if (Math.abs(b[i]) > m * 0.6) m = Math.max(m, peakAt(b, i)); return todb(m) }
/** Looks ahead, never above the ceiling (dBTP). */
export function limit(s, { ceiling = -1.2, look = 0.0025, rel = 0.09 } = {}) {
  const n = s[0].length, L = Math.round(look * SR), c = db(ceiling), need = new Float32Array(n + L + 1).fill(1)
  for (let i = 0; i < n; i++) { const p = Math.max(peakAt(s[0], i), peakAt(s[1], i)); if (p > c) need[i] = c / p }
  const hold = new Float32Array(n), dq = []; for (let i = 0, h = 0, j = 0; i < n; i++) { while (j <= i + L && j < n) { while (dq.length > h && need[dq[dq.length - 1]] >= need[j]) dq.pop(); dq.push(j++) } while (dq[h] < i) h++; hold[i] = need[dq[h]] }
  let g = hold[0], sum = 0, most = 1; const kr = Math.exp(-1 / (rel * SR)), W = new Float32Array(L).fill(1 / L), slow = new Float32Array(n)
  for (let i = 0; i < n; i++) { g = hold[i] < g ? hold[i] : hold[i] + (g - hold[i]) * kr; slow[i] = g }
  sum = L * hold[0]; for (let i = 0; i < n; i++) { sum += slow[i] - (i >= L ? slow[i - L] : hold[0]); const m = sum / L; most = Math.min(most, m); s[0][i] *= m; s[1][i] *= m }
  s.limited = todb(most); return s
}
// The mean above looks back over L samples whose values already look L ahead: at a peak the whole window holds the needed gain.
export function loudness(s) {
  const K = s.map(b => { const a = new Biquad('high', 1681.97, 0.7072, 4), h = new Biquad('hp', 38.13, 0.5003), o = new Float64Array(b.length + 1); for (let i = 0; i < b.length; i++) { const y = h.run(a.run(b[i])); o[i + 1] = o[i] + y * y } return o }), n = s[0].length, p = (a, b) => (K[0][b] - K[0][a] + K[1][b] - K[1][a]) / (b - a), L = x => -0.43 + 10 * Math.log10(x + 1e-12)
  const list = w => { const r = []; for (let i = 0; i + w <= n; i += SR / 10) r.push(p(i, i + w)); return r }, m = list(0.4 * SR), short = list(3 * SR), avg = a => a.reduce((x, y) => x + y, 0) / (a.length || 1)
  const g1 = m.filter(x => L(x) > -70), g = L(avg(g1)) - 10, g2 = g1.filter(x => L(x) > g); return { I: L(avg(g2)), M: m.map(L), S: short.map(L) }
}
export function fft(re, im) {
  const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t } }
  for (let l = 2; l <= n; l <<= 1) { const a = -TAU / l, wr = Math.cos(a), wi = Math.sin(a), h = l >> 1; for (let i = 0; i < n; i += l) { let cr = 1, ci = 0; for (let k = i; k < i + h; k++) { const q = k + h, xr = re[q] * cr - im[q] * ci, xi = re[q] * ci + im[q] * cr; re[q] = re[k] - xr; im[q] = im[k] - xi; re[k] += xr; im[k] += xi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t } } }
}
/** Level in dB for every bin around a moment. */
export function spectrum(b, at, N = 16384) { const re = new Float64Array(N), im = new Float64Array(N), o = Math.round(at * SR) - N / 2; for (let i = 0; i < N; i++) re[i] = (b[o + i] ?? 0) * (0.5 - 0.5 * Math.cos(TAU * i / N)); fft(re, im); return Float64Array.from({ length: N / 2 }, (_, i) => 20 * Math.log10(Math.hypot(re[i], im[i]) * 4 / N + 1e-9)) }
export const bandLevel = (b, from, to, f0, f1) => { const N = 8192, step = 4096, r = 0; let e = 0, c = 0; for (let o = Math.round(from * SR); o + N <= to * SR; o += step) { const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) re[i] = (b[o + i] ?? 0) * (0.5 - 0.5 * Math.cos(TAU * i / N)); fft(re, im); for (let k = Math.max(1, Math.ceil(f0 * N / SR)); k < f1 * N / SR && k < N / 2; k++) e += (re[k] ** 2 + im[k] ** 2) * 2 / N / N / 0.375; c++ } return 10 * Math.log10(e / c + 1e-12) }
export function save(path, s, bits = 24) {
  const n = s[0].length, B = bits / 8, d = Buffer.alloc(44 + n * 2 * B), h = d; h.write('RIFF', 0); h.writeUInt32LE(36 + n * 2 * B, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(bits === 32 ? 3 : 1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 2 * B, 28); h.writeUInt16LE(2 * B, 32); h.writeUInt16LE(bits, 34); h.write('data', 36); h.writeUInt32LE(n * 2 * B, 40)
  for (let i = 0, o = 44; i < n; i++) for (let c = 0; c < 2; c++, o += B) if (bits === 32) d.writeFloatLE(s[c][i], o); else d.writeIntLE(Math.max(-8388607, Math.min(8388607, Math.round(s[c][i] * 8388607))), o, 3)
  writeFileSync(path, d)
}
export function load(path) { const d = readFileSync(path); let o = 12, bits = 24, kind = 1; for (;;) { const id = d.toString('latin1', o, o + 4), l = d.readUInt32LE(o + 4); if (id === 'fmt ') { kind = d.readUInt16LE(o + 8); bits = d.readUInt16LE(o + 22) } if (id === 'data') { const B = bits / 8, n = Math.floor(l / 2 / B), s = [new Float32Array(n), new Float32Array(n)]; for (let i = 0, p = o + 8; i < n; i++) for (let c = 0; c < 2; c++, p += B) s[c][i] = kind === 3 ? d.readFloatLE(p) : d.readIntLE(p, 3) / 8388608; return s } o += 8 + l + (l & 1) } }
