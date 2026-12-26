// Every sound of the evening, made from noise and sines when the game loads. Loops are built from whole waves, so they have no seam.

const TAU = Math.PI * 2, hiss = () => Math.random() * 2 - 1
const low = (sr) => { let a = 0; return (x, hz) => (a += (x - a) * (1 - Math.exp((-TAU * hz) / sr))) }
const band = (sr) => { let l = 0, b = 0; return (x, hz, q = 0.5) => { const f = 2 * Math.sin((Math.PI * Math.min(hz, sr / 6.5)) / sr); l += f * b; b += f * (x - l - q * b); return b } }
const fall = (t, attack, decay) => Math.min(1, t / attack) * Math.exp(-Math.max(0, t - attack) / decay)
const sweep = (sr) => { let p = 0; return (hz) => { p += hz / sr; return Math.sin(p * TAU) } }

export function makeSounds({ audio }) {
  // Leather: a short slap of the boot, then the hollow of the ball.
  audio.define('kick', 0.3, (sr) => { const s = sweep(sr), b = band(sr), l = low(sr); return (t) => Math.tanh((s(92 + 150 * Math.exp(-t / 0.012)) * fall(t, 0.0015, 0.045) * 1.3 + b(hiss(), 1500 + 1800 * Math.exp(-t / 0.006), 0.7) * fall(t, 0.0008, 0.012) * 1.5 + l(hiss(), 420) * fall(t, 0.002, 0.03) * 1.5) * 1.3) * 0.75 }, 0.7)
  audio.define('tap', 0.12, (sr) => { const s = sweep(sr), b = band(sr); return (t) => s(128 + 90 * Math.exp(-t / 0.008)) * fall(t, 0.001, 0.02) * 0.7 + b(hiss(), 1300, 0.7) * fall(t, 0.001, 0.008) * 0.6 }, 0.35)
  audio.define('bounce', 0.18, (sr) => { const s = sweep(sr), l = low(sr); return (t) => s(105 + 60 * Math.exp(-t / 0.01)) * fall(t, 0.002, 0.032) * 0.9 + l(hiss(), 700) * fall(t, 0.001, 0.016) * 0.9 }, 0.4)
  audio.define('boards', 0.5, (sr) => { const s = sweep(sr), l = low(sr), b = band(sr); return (t) => Math.tanh((s(84 + 40 * Math.exp(-t / 0.02)) * fall(t, 0.002, 0.08) + l(hiss(), 340) * fall(t, 0.002, 0.07) * 2 + b(hiss(), 950, 0.25) * fall(t, 0.003, 0.1) * 0.35 * (0.6 + 0.4 * Math.sin(t * TAU * 31))) * 1.2) * 0.7 }, 0.5)
  // Post and bar.
  audio.define('post', 1.3, (sr) => { const f = [523, 1187, 1930, 2811], m = f.map(() => sweep(sr)), l = low(sr); return (t) => Math.tanh((m.reduce((a, o, i) => a + o(f[i]) * [0.5, 0.4, 0.25, 0.14][i] * fall(t, 0.001, 0.42 / (1 + i * 0.7)), 0) + l(hiss(), 900) * fall(t, 0.001, 0.01) * 1.6) * 1.1) * 0.7 }, 0.75)
  audio.define('gloves', 0.22, (sr) => { const b = band(sr), l = low(sr); return (t) => b(hiss(), 1100, 0.6) * fall(t, 0.001, 0.02) * 1.3 + l(hiss(), 380) * fall(t, 0.002, 0.045) * 1.9 }, 0.55)
  // Studs and shorts over grass.
  audio.define('turf', 0.75, (sr) => { const b = band(sr), c = band(sr), l = low(sr); return (t) => (b(hiss(), 1700, 0.8) * 0.5 + c(hiss(), 3900, 0.8) * 0.3 + l(hiss(), 300) * 1.4) * Math.min(1, t / 0.03) * Math.exp(-t / 0.2) * (0.7 + 0.3 * Math.random()) }, 0.5)
  audio.define('stud', 0.09, (sr) => { const b = band(sr), l = low(sr); return (t) => l(hiss(), 260) * fall(t, 0.003, 0.016) * 2.2 + b(hiss(), 2400, 0.9) * fall(t, 0.002, 0.014) * 0.25 }, 0.22)
  audio.define('switch', 0.08, (sr) => { const s = sweep(sr); return (t) => s(660 + 300 * t / 0.08) * fall(t, 0.004, 0.02) * 0.5 }, 0.3)
  // Many throats at once: five colours of noise, each with its own swell.
  const throng = (sr, rise, hold, end, hz) => { const v = hz.map((f, i) => ({ f, b: band(sr), w: 2.1 + i * 1.37, p: i * 2.4 })), top = low(sr); return (t) => { const n = hiss(); let s = 0; for (const x of v) s += x.b(n, x.f * (1 + 0.05 * Math.sin(t * x.w + x.p)), 0.16) * (0.6 + 0.4 * Math.sin(t * x.w * 2.3 + x.p)); return top(s, 3600) * Math.min(1, t / rise) ** 1.6 * (t < hold ? 1 : Math.exp(-(t - hold) / end)) * 0.62 } }
  audio.define('roar', 5, (sr) => throng(sr, 0.3, 2, 1.05, [410, 640, 900, 1250, 1900]), 0.9)
  audio.define('gasp', 1.7, (sr) => throng(sr, 0.2, 0.35, 0.42, [300, 430, 610, 860]), 0.6)
  audio.define('groan', 2.2, (sr) => throng(sr, 0.3, 0.6, 0.5, [230, 340, 480, 640]), 0.6)
  // Two drums somewhere in the stand, and hands that know when to clap: four seconds, again and again.
  audio.define('drums', 4, (sr) => {
    const beat = [[0, 1], [0.5, 1], [1, 1], [1.25, 0.8], [1.5, 1], [2, 1], [2.5, 1], [3, 1], [3.25, 0.7], [3.5, 0.9], [3.75, 0.6]], clap = [1, 1.25, 1.5, 3, 3.25, 3.5], l = low(sr), b = band(sr)
    return (t) => { let s = 0; for (const [at, k] of beat) { const d = t - at; if (d > 0 && d < 0.45) s += Math.sin(TAU * (74 * d + 1.1 * (1 - Math.exp(-d / 0.03)))) * Math.min(1, d / 0.004) * Math.exp(-d / 0.11) * k } let c = 0; for (const at of clap) { const d = t - at - 0.012; if (d > 0 && d < 0.2) c += Math.min(1, d / 0.008) * Math.exp(-d / 0.035) } return l(s, 700) * 0.7 + b(hiss(), 1250, 0.5) * c * 0.28 }
  }, 0.3)
}
