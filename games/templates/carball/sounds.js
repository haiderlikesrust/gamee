// Every sound of the hall, made from noise and sines when the game loads. Loops are built from whole waves, so they have no seam.

const TAU = Math.PI * 2, hiss = () => Math.random() * 2 - 1
const low = (sr) => { let a = 0; return (x, hz) => (a += (x - a) * (1 - Math.exp((-TAU * hz) / sr))) }
const band = (sr) => { let l = 0, b = 0; return (x, hz, q = 0.5) => { const f = 2 * Math.sin((Math.PI * Math.min(hz, sr / 6.5)) / sr); l += f * b; b += f * (x - l - q * b); return b } }
const fall = (t, attack, decay) => Math.min(1, t / attack) * Math.exp(-Math.max(0, t - attack) / decay)
const sweep = (sr) => { let p = 0; return (hz) => { p += hz / sr; return Math.sin(p * TAU) } }

export function makeSounds({ audio }) {
  // A big hard ball against sheet metal: the push, the skin of the ball, the panel.
  audio.define('ball-hit', 0.55, (sr) => { const s = sweep(sr), b = band(sr), l = low(sr), m = [148, 231, 372].map(() => sweep(sr)); return (t) => Math.tanh((s(58 + 120 * Math.exp(-t / 0.028)) * fall(t, 0.002, 0.11) * 1.25 + b(hiss(), 900 + 1600 * Math.exp(-t / 0.01), 0.6) * fall(t, 0.001, 0.022) * 1.6 + l(hiss(), 320) * fall(t, 0.002, 0.05) * 1.6 + m.reduce((a, o, i) => a + o([148, 231, 372][i]) * 0.12, 0) * fall(t, 0.002, 0.06)) * 1.3) * 0.8 }, 0.75)
  audio.define('ball-wall', 0.7, (sr) => { const s = sweep(sr), l = low(sr), b = band(sr); return (t) => (s(46 + 50 * Math.exp(-t / 0.03)) * fall(t, 0.003, 0.14) + l(hiss(), 260) * fall(t, 0.003, 0.09) * 1.8 + b(hiss(), 1900, 0.25) * fall(t, 0.004, 0.05) * 0.25 * (0.5 + 0.5 * Math.sin(t * TAU * 38))) * 0.8 }, 0.55)
  // Metal on metal.
  audio.define('crunch', 0.7, (sr) => { const b = band(sr), c = band(sr), l = low(sr), m = [417, 683, 1130, 1777].map(() => sweep(sr)); return (t) => Math.tanh((l(hiss(), 420) * fall(t, 0.002, 0.07) * 2.6 + b(hiss(), 1300, 0.3) * fall(t, 0.002, 0.05) + c(hiss(), 3100, 0.3) * fall(t, 0.006, 0.12) * 0.4 * (Math.random() > 0.55 ? 1 : 0.2) + m.reduce((a, o, i) => a + o([417, 683, 1130, 1777][i]) * fall(t, 0.002, 0.09 - i * 0.015) * 0.13, 0)) * 1.4) * 0.7 }, 0.6)
  audio.define('chassis', 0.35, (sr) => { const s = sweep(sr), l = low(sr), b = band(sr); return (t) => s(74 + 40 * Math.exp(-t / 0.02)) * fall(t, 0.004, 0.06) * 0.8 + l(hiss(), 500) * fall(t, 0.003, 0.04) * 1.2 + b(hiss(), 2300, 0.4) * fall(t, 0.01, 0.05) * 0.16 }, 0.5)
  // Compressed air under the car.
  audio.define('hop', 0.3, (sr) => { const b = band(sr), l = low(sr); return (t) => b(hiss(), 700 + 2600 * Math.exp(-t / 0.05), 0.7) * fall(t, 0.006, 0.055) * 0.9 + l(hiss(), 240) * fall(t, 0.004, 0.05) * 1.6 }, 0.4)
  // The horn of the hall: three pipes, slightly out of tune.
  audio.define('horn', 2.6, (sr) => { const p = [116.5, 146.8, 174.6, 233.4], o = p.map(() => 0), l = low(sr), h = low(sr); return (t) => { let s = 0; for (let i = 0; i < p.length; i++) { o[i] += (p[i] * (1 + 0.0015 * Math.sin(t * 5 + i))) / sr; const x = o[i] % 1; s += (x * 2 - 1) * [0.9, 0.7, 0.6, 0.35][i] } return Math.tanh(h(l(s, 1500), 2400) * 1.5) * Math.min(1, t / 0.05) * Math.min(1, Math.max(0, (2.45 - t) / 0.35)) * 0.6 } }, 0.5)
  // Many throats at once: five colours of noise, each with its own swell.
  const throng = (sr, rise, hold, end, hz) => { const v = hz.map((f, i) => ({ f, b: band(sr), w: 2.1 + i * 1.37, p: i * 2.4 })), top = low(sr); return (t) => { const n = hiss(); let s = 0; for (const x of v) s += x.b(n, x.f * (1 + 0.05 * Math.sin(t * x.w + x.p)), 0.16) * (0.6 + 0.4 * Math.sin(t * x.w * 2.3 + x.p)); return top(s, 3600) * Math.min(1, t / rise) ** 1.6 * (t < hold ? 1 : Math.exp(-(t - hold) / end)) * 0.62 } }
  audio.define('roar', 5, (sr) => throng(sr, 0.35, 1.8, 1.05, [410, 640, 900, 1250, 1900]), 0.85)
  audio.define('gasp', 1.7, (sr) => throng(sr, 0.22, 0.35, 0.42, [300, 430, 610, 860]), 0.6)
  audio.define('groan', 2.2, (sr) => { const f = throng(sr, 0.3, 0.6, 0.5, [230, 340, 480, 640]); return (t) => f(t) }, 0.6)

  const S = 2, wave = (hz) => Math.round(hz * S) / S
  // Eight cylinders that do not fire evenly. Pitch 1 is standing still.
  audio.define('motor', S, (sr) => { const l = low(sr), n = low(sr), parts = [[1, 0.5], [1.5, 0.34], [2, 1], [3, 0.42], [4, 0.72], [5, 0.2], [6, 0.34], [8, 0.3], [10, 0.12], [12, 0.12]].map(([k, g], i) => [wave(31 * k), g, i * 1.3]); return (t) => { let s = 0; for (const [f, g, p] of parts) s += Math.sin(TAU * f * t + p) * g; const beat = 0.6 + 0.4 * Math.sin(TAU * wave(62) * t); return Math.tanh(l(s * 0.7 + n(hiss(), 900) * beat * 1.3, 1500) * 1.5) * 0.55 } }, 0.42)
  audio.define('jet', S, (sr) => { const b = band(sr), c = band(sr), l = low(sr); return (t) => { const n = hiss(), k = 0.85 + 0.15 * Math.sin(TAU * wave(17) * t) * Math.sin(TAU * 1.5 * t); return Math.tanh((l(n, 190) * 3.2 + b(n, 640, 0.6) * 0.9 + c(n, 2500, 0.8) * 0.3) * k) * 0.6 } }, 0.55)
  audio.define('spray', S, (sr) => { const b = band(sr), c = band(sr); return (t) => { const n = hiss(); return b(n, 2100, 0.9) * 0.4 + c(n, 5200, 0.9) * 0.3 } }, 0.3)
  audio.define('scrape', S, (sr) => { const b = band(sr), c = band(sr); return (t) => { const n = hiss(); return Math.tanh(b(n, 1500, 0.12) * 0.8 + c(n, 3300, 0.1) * 0.5) * (0.7 + 0.3 * Math.sin(TAU * wave(23) * t)) } }, 0.34)
}
