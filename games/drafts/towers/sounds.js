// Sounds of this valley. Everything else comes from the engine by name.

const noise = () => Math.random() * 2 - 1
const env = (t, rise, fall) => Math.min(1, t / rise) * Math.exp(-t / fall)

export function makeSounds(audio) {
  audio.define('twang', 0.35, () => { let l = 0; return (t) => { l += (noise() - l) * 0.4; return Math.sin(t * 6.283 * (190 - t * 160)) * env(t, 0.002, 0.07) * 0.7 + l * env(t, 0.001, 0.025) } }, 0.35)
  audio.define('lance', 0.6, () => { let l = 0; return (t) => { l += (noise() - l) * 0.25; return Math.sin(t * 6.283 * (92 - t * 50)) * env(t, 0.003, 0.14) + l * env(t, 0.002, 0.07) * 0.9 } }, 0.5)
  audio.define('creak', 0.5, () => { let p = 0, l = 0; return (t) => { p += (60 + 70 * t + 20 * Math.sin(t * 40)) / 44100; l += (noise() - l) * 0.2; return ((p % 1) * 2 - 1) * 0.22 * env(t, 0.03, 0.12) + l * env(t, 0.1, 0.12) * 0.8 } }, 0.4)
  audio.define('thud', 0.7, () => { let l = 0; return (t) => { l += (noise() - l) * 0.09; return Math.sin(t * 6.283 * (70 - t * 45)) * env(t, 0.003, 0.16) + l * env(t, 0.002, 0.16) * 2 } }, 0.55)
  audio.define('pour', 0.5, () => { let l = 0, h = 0; return (t) => { const n = noise(); l += (n - l) * 0.35; h += (l - h) * 0.12; return (l - h) * env(t, 0.05, 0.15) + Math.sin(t * 6.283 * (900 + 500 * t)) * env(t, 0.01, 0.06) * 0.12 } }, 0.3)
  audio.define('crackle', 0.5, () => { let l = 0; return (t) => { l += (noise() - l) * 0.12; const pop = Math.random() < 0.004 ? noise() * 2.4 : 0; return (l * 1.6 + pop) * env(t, 0.06, 0.2) } }, 0.35)
  audio.define('spark', 0.6, () => { let l = 0; return (t) => { l += (noise() - l) * (0.7 - t); return l * env(t, 0.001, 0.1) * (0.6 + 0.4 * Math.sign(Math.sin(t * 720))) + Math.sin(t * 6.283 * 58) * env(t, 0.002, 0.2) * 0.4 } }, 0.4)
  audio.define('warbeat', 0.8, () => (t) => Math.sin(t * 6.283 * (62 + 60 * Math.exp(-t * 26))) * env(t, 0.002, 0.2) + noise() * env(t, 0.001, 0.012) * 0.4, 0.5)
  audio.define('toll', 2.4, () => (t) => (Math.sin(t * 6.283 * 146) * 0.6 + Math.sin(t * 6.283 * 349) * 0.35 * Math.exp(-t * 2) + Math.sin(t * 6.283 * 411) * 0.25 * Math.exp(-t * 3) + Math.sin(t * 6.283 * 73) * 0.4) * env(t, 0.004, 0.7), 0.5)
  audio.define('bighorn', 2.2, () => { let l = 0; return (t) => { const f = 98 * (1 + 0.012 * Math.min(1, t * 3)), w = t * 6.283 * f, bright = Math.min(1, t * 2.4); let x = 0; for (let k = 1; k < 9; k++) x += Math.sin(w * k + k) * (bright ** k) / k; l += (x - l) * 0.3; return l * Math.min(1, t * 9) * Math.min(1, Math.max(0, (2.2 - t) * 2.2)) } }, 0.5)
  audio.define('rumble', 2, () => { let l = 0, q = 0; return (t) => { l += (noise() - l) * 0.05; q += (l - q) * 0.4; return (q * 5 + (Math.random() < 0.0016 ? noise() * 1.5 : 0)) * Math.min(1, t * 5) * Math.exp(-t * 1.6) } }, 0.6)
  audio.define('soft', 0.8, () => (t) => (Math.sin(t * 6.283 * 520) + 0.5 * Math.sin(t * 6.283 * 780)) * env(t, 0.08, 0.2) * 0.4, 0.25)
  audio.define('splinter', 0.6, () => { let l = 0; return (t) => { l += (noise() - l) * 0.3; return l * env(t, 0.001, 0.09) + Math.sin(t * 6.283 * (120 - t * 90)) * env(t, 0.002, 0.1) * 0.8 } }, 0.55)
}
