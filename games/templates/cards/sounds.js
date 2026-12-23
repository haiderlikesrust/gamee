// Sounds the engine does not have, and the music for each rival. define() takes a function of
// time that returns the wave, -1 to 1.

const noise = () => Math.random() * 2 - 1
/** Noise with a soft top: k near 0 is dull, near 1 is bright. */
const dull = (k) => { let y = 0; return (v = noise()) => (y += (v - y) * k) }
const bump = (t, at, w) => Math.exp(-(((t - at) / w) ** 2))

export function defineSounds(audio) {
  // Paper sliding over oak.
  audio.define('slide', 0.32, () => { const a = dull(0.34), b = dull(0.06); return (t) => (a() - b()) * (bump(t, 0.09, 0.06) + bump(t, 0.19, 0.05) * 0.5) * 1.5 }, 0.3)
  // A card burning up.
  audio.define('burn', 0.8, () => { const a = dull(0.5), low = dull(0.03); let pop = 0; return (t) => { if (Math.random() < 0.0011) pop = 0.8 * Math.random(); pop *= 0.992; return (a() * 0.3 + low() * 2.2 + noise() * pop) * Math.min(1, t / 0.03) * (1 - t / 0.8) ** 1.4 } }, 0.5)
  // Something climbing out of a card: a breath and a low, bending note.
  audio.define('rise', 0.7, () => { const a = dull(0.12); let p = 0; return (t) => { p += ((70 + 90 * Math.min(1, t / 0.35)) * Math.PI * 2) / 44100; return (a() * 1.3 * bump(t, 0.2, 0.13) + Math.sin(p) * 0.4 * bump(t, 0.24, 0.16) + Math.sin(p * 2.01) * 0.12 * bump(t, 0.3, 0.14)) } }, 0.5)
  // A heavy blow on wood.
  audio.define('blow', 0.45, () => { const a = dull(0.18); return (t) => Math.sin(Math.PI * 2 * (62 * t + 5 * (1 - Math.exp(-t * 28)))) * Math.exp(-t * 11) * 0.9 + a() * Math.exp(-t * 40) * 1.6 }, 0.62)
  // Candles catching fire one after the other.
  audio.define('light', 0.4, () => { const a = dull(0.4), b = dull(0.05); return (t) => (a() - b()) * (bump(t, 0.05, 0.02) + bump(t, 0.14, 0.03) * 0.6) * 1.1 + b() * bump(t, 0.16, 0.09) * 1.6 }, 0.34)
}

/** Mood of the music at each step of the ladder. */
export const MOODS = ['cosy', 'cosy', 'calm', 'tense', 'dark', 'spooky']
