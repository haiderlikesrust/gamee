// node scripts/hero/sound/make.mjs [folder for wav copies]
// Computes the sounds of the race car and packs them into public/game-assets/real/race/car-sound.bin:
// loops of the engine at fixed revs, under power and rolling, tyres, wind, and short ones for shifts and crackle.
// File: 'CSND', length of the head, head as JSON (rate, sounds: name, at, samples, gain, loop, rpm), then 4 bits a sample (IMA).
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { SR, save, clamp, lerp, smooth, filter, fade, buf, rng, Biquad, wander, Pink, Svf } from './dsp.mjs'
import { engine } from './engine.mjs'
import { roll, squeal, wind } from './car.mjs'
const RATE = 32000, out = path.resolve(import.meta.dirname, '../../../public/game-assets/real/race/car-sound.bin'), wavs = process.argv[2]
const all = (s, v) => new Float32Array(Math.ceil(s * SR)).fill(v), rms = (b) => Math.sqrt(b.reduce((n, x) => n + x * x, 0) / b.length)
/** A piece of b that goes round without a seam: its length is a whole number of steps of `period` samples, moved to where both ends look alike, and the ends are laid over each other. */
function round(b, from, seconds, period, over = 0.05) {
  const O = Math.round(over * SR), a = Math.round(from * SR); let N = Math.round(Math.round((seconds * SR) / period) * period), best = -1e9, at = N
  for (let d = -Math.ceil(period / 2); d <= period / 2; d += 1) { let s = 0, x = 0, y = 0; for (let i = 0; i < O; i += 3) { const p = b[a + i], q = b[a + N + d + i]; s += p * q; x += p * p; y += q * q } const k = s / Math.sqrt(x * y + 1e-12); if (k > best) { best = k; at = N + d } }
  const o = new Float32Array(at); for (let i = 0; i < at; i++) { if (i < O) { const k = i / O, c = clamp(best), g = 1 / Math.sqrt(k * k + (1 - k) * (1 - k) + 2 * k * (1 - k) * c); o[i] = (b[a + i] * k + b[a + at + i] * (1 - k)) * g } else o[i] = b[a + i] }
  return { b: o, like: best }
}
/** To the rate of the file. Loops are read round the end. */
function rate(b, loop) { const f = Float32Array.from(b), n = Math.round((b.length * RATE) / SR), o = new Float32Array(n), W = 16, C = 0.94 * RATE / SR, L = b.length; for (let i = 0; i < n; i++) { const t = (i * L) / n, c = Math.floor(t); let s = 0; for (let k = -W + 1; k <= W; k++) { let j = c + k; if (loop) j = (j + L) % L; else if (j < 0 || j >= L) continue; const x = t - c - k, w = 0.5 + 0.5 * Math.cos((Math.PI * x) / (W + 1)); s += f[j] * w * (Math.abs(x) < 1e-6 ? C : Math.sin(Math.PI * x * C) / (Math.PI * x)) } o[i] = s } return o }
const STEPS = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767], MOVE = [-1, -1, -1, -1, 2, 4, 6, 8]
function pack(b, k) { const o = new Uint8Array(Math.ceil(b.length / 2)); let p = 0, i = 20; for (let n = 0; n < b.length; n++) { const x = clamp(Math.round(b[n] * k * 32767), -32767, 32767), s = STEPS[i]; let d = x - p, c = 0; if (d < 0) { c = 8; d = -d } let q = s >> 3; if (d >= s) { c |= 4; d -= s; q += s } if (d >= s >> 1) { c |= 2; d -= s >> 1; q += s >> 1 } if (d >= s >> 2) { c |= 1; q += s >> 2 } p = clamp(p + (c & 8 ? -q : q), -32768, 32767); i = clamp(i + MOVE[c & 7], 0, 88); o[n >> 1] |= n & 1 ? c << 4 : c } return o }

const list = []
/** loud: how loud it is in the game, as the root of its mean square; peaks over 0.97 lower it. */
function add(name, b, { loop = false, rpm = 0, loud = 0.2 } = {}) { const c = rate(b, loop), r = rms(c), top = c.reduce((m, x) => Math.max(m, Math.abs(x)), 0), k = Math.min(0.97 / top); list.push({ name, data: c, k, loop, rpm, gain: +(loud / (r * k)).toFixed(4) }); if (wavs) { const g = Float32Array.from(b, (x) => x * k * 0.8), l = loop ? new Float32Array(g.length * 4).map((_, i) => g[i % g.length]) : g; save(path.join(wavs, name + '.wav'), [l, l]) } console.log(name, (c.length / RATE).toFixed(2) + ' s', 'gain', list.at(-1).gain) }
const heard = (e) => { const o = new Float32Array(e.exhaust.length); for (let i = 0; i < o.length; i++) o[i] = e.exhaust[i] + e.intake[i] * 0.5 + e.metal[i] * 0.35; return o }
// Under power, and rolling with the throttle closed. The louder the engine, the more it turns.
for (const [rpm, load, name] of [[1000, 0.1, 'idle'], [1700, 1, 'on'], [2600, 1, 'on'], [3700, 1, 'on'], [5000, 1, 'on'], [6500, 1, 'on'], [8100, 1, 'on'], [2400, 0, 'off'], [4200, 0, 'off'], [6600, 0, 'off']]) {
  const s = rpm < 1500 ? 1.8 : rpm < 3000 ? 1.25 : 1, b = heard(engine(all(s + 1.2, rpm), all(s + 1.2, load), { seed: 3 + Math.round(rpm / 100) })), { b: l, like } = round(b, 0.7, s, (SR * 120) / rpm)
  add(name + (name === 'idle' ? '' : rpm), l, { loop: true, rpm, loud: name === 'off' ? 0.07 + 0.05 * (rpm / 8000) : name === 'idle' ? 0.075 : 0.13 + 0.09 * (rpm / 8000) }); console.log('   ends alike', like.toFixed(3))
}
// Between two gears: the ignition is off for a moment, what is left in the pipes bangs, and the dogs of the gearbox meet.
const thud = (o, at, g, f) => { const r = rng(5), l = new Biquad('lp', 1500, 0.8), h = new Biquad('bp', 3100, 1.4); for (let i = Math.round(at * SR); i < o.length; i++) { const t = i / SR - at, n = r() * 2 - 1; o[i] += g * (Math.sin(6.2832 * (f * t + 26 * (1 - Math.exp(-t / 0.02)) * 0.05)) * Math.exp(-t / 0.035) * 0.55 + l.run(n) * Math.exp(-t / 0.02) * 0.5 + h.run(n) * Math.exp(-t / 0.008) * 0.6) } return o }
const bang = (s, hits, seed, rpm = 6000) => { const g = new Float32Array(Math.ceil(s * SR)); for (const [t, p] of hits) g[Math.round(t * SR)] = p; return engine(all(s, rpm), all(s, 0), { bangs: g, alive: all(s, 0), seed }).exhaust }
{ const b = bang(0.42, [[0.012, 1.5], [0.031, 0.9], [0.058, 0.6]], 11, 8000); for (let i = 0; i < b.length; i++) b[i] *= 1.4; add('up', fade(thud(b, 0.045, 0.32, 92), 0.001, 0.18), { loud: 0.17 }) }
{ const b = bang(0.4, [[0.02, 0.5], [0.09, 0.35]], 12, 5000); add('down', fade(thud(b, 0.004, 0.4, 118), 0.001, 0.18), { loud: 0.12 }) }
{ const r = rng(77); for (const n of [1, 2, 3]) { const hits = []; let t = 0.004; while (t < 0.34) { hits.push([t, 0.35 + 1.5 * r() ** 2 * (1 - t)]); t += 0.014 + 0.075 * r() ** 1.4 } add('pop' + n, fade(bang(0.55, hits, 20 + n, 5200), 0.001, 0.2), { loud: 0.15 }) } }
// Tyres: the song of a slide, the tearing of spinning wheels, rolling, gravel. Wind. All steady: how much is said by the game.
const steady = (b, s, o = 0.25) => { const O = Math.round(o * SR), a = Math.round(0.4 * SR), N = Math.round(s * SR), q = new Float32Array(N); for (let i = 0; i < N; i++) q[i] = i < O ? b[a + i] * Math.sin((i / O) * 1.5708) + b[a + N + i] * Math.cos((i / O) * 1.5708) : b[a + i]; return q }
{ const s = 2.2, n = all(s + 1, 0); add('squeal', steady(squeal(all(s + 1, 0.85), n, all(s + 1, 38)), s), { loop: true, loud: 0.13 }); add('spin', steady(squeal(all(s + 1, 0.12), all(s + 1, 0.9), all(s + 1, 10)), s), { loop: true, loud: 0.13 }) }
add('roll', steady(roll(all(2.8, 55)), 1.8), { loop: true, loud: 0.1 })
add('wind', steady(wind(all(3.4, 72))[0], 2.4), { loop: true, loud: 0.12 })
{ const s = 1.6, r = rng(9), p = new Pink(r), b = buf(s + 1), h = new Biquad('bp', 1900, 0.5), l = new Biquad('lp', 260, 0.7), w = wander(r, 24); let e = 0, f = 0; for (let i = 0; i < b.length; i++) { if (r() < 260 / SR) { e = 0.3 + r() * r() * 1.6; f = r() } e *= Math.exp(-1 / ((0.0012 + 0.004 * f) * SR)); b[i] = h.run((r() * 2 - 1) * (e + 0.12)) * 1.3 + l.run(p.run() * 3) * (0.8 + 0.4 * w()) } add('gravel', steady(b, s), { loop: true, loud: 0.14 }) }
// Rail and body: a blow with sheet metal in it, and the long scrape along steel.
{ const s = 0.7, r = rng(31), b = buf(s), m = [[238, 0.09], [417, 0.07], [663, 0.06], [1130, 0.05], [1790, 0.035], [2870, 0.02]].map(([f, d]) => ({ f, d, p: r() * 6.28 })), l = new Biquad('lp', 2400, 0.7); let p = 0; for (let i = 0; i < b.length; i++) { const t = i / SR; p += (52 + 95 * Math.exp(-t / 0.025)) / SR; let y = Math.sin(6.2832 * p) * Math.exp(-t / 0.075) * 0.9 + l.run(r() * 2 - 1) * (Math.exp(-t / 0.018) + 0.2 * Math.exp(-t / 0.12)); for (const q of m) y += Math.sin(6.2832 * q.f * t + q.p) * Math.exp(-t / q.d) * 0.16; b[i] = Math.tanh(y * 1.5) * Math.min(1, t / 0.0008) } add('knock', fade(b, 0.0005, 0.3), { loud: 0.2 }) }
{ const s = 1.5, r = rng(41), a = new Biquad('bp', 2350, 2.2), c = new Biquad('bp', 3900, 3), d = new Biquad('bp', 820, 1.2), w = wander(r, 37), v = wander(r, 9), b = buf(s + 1); for (let i = 0; i < b.length; i++) { const n = (r() * 2 - 1) * (0.55 + 0.45 * w()) * (0.8 + 0.3 * v()); b[i] = a.run(n) + c.run(n) * 0.6 + d.run(n) * 0.8 } add('scrape', steady(b, s), { loop: true, loud: 0.11 }) }

const parts = list.map((q) => pack(q.data, q.k)); let at = 0
const head = Buffer.from(JSON.stringify({ rate: RATE, sounds: list.map((q, i) => { const o = { name: q.name, at, samples: q.data.length, gain: q.gain, loop: q.loop, rpm: q.rpm }; at += parts[i].length; return o }) })), first = Buffer.alloc(8); first.write('CSND', 0, 'latin1'); first.writeUInt32LE(head.length, 4)
const file = Buffer.concat([first, head, ...parts]); writeFileSync(out, file); console.log('written', out, (file.length / 1024).toFixed(0) + ' KB')
