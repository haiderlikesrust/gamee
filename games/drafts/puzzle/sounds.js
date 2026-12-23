import { TAU } from '@coinop/engine'

// Sounds of stone, felt and brass, made from numbers. define(name, seconds, maker, volume).

const bell = (t, f, parts) => { let s = 0; for (const [k, a, d] of parts) s += Math.sin(t * TAU * f * k) * a * Math.exp(-t / d); return s }
/** A soft low pass, for felt. */
const soft = (cut) => { let a = 0; return (x) => (a += (x - a) * cut) }

export function defineSounds(audio) {
  // A gem set down on velvet beside another gem.
  audio.define('land', 0.12, () => { const f = soft(0.2); return (t) => f(Math.random() * 2 - 1) * Math.exp(-t / 0.012) * 0.9 + bell(t, 2900, [[1, 0.16, 0.014], [1.53, 0.1, 0.009]]) }, 0.2)
  audio.define('slide', 0.2, () => { const f = soft(0.09); return (t) => f(Math.random() * 2 - 1) * Math.sin(Math.min(1, t / 0.18) * Math.PI) * 1.5 + bell(t, 3300, [[1, 0.05, 0.02]]) }, 0.3)
  audio.define('dull', 0.18, () => { const f = soft(0.12); return (t) => f(Math.random() * 2 - 1) * Math.exp(-t / 0.02) + Math.sin(t * TAU * 150) * Math.exp(-t / 0.045) * 0.6 }, 0.34)
  // Glass that rings when stones go. Pitch rises with every wave.
  audio.define('chime', 0.9, () => (t) => bell(t, 784, [[1, 0.5, 0.2], [2.01, 0.26, 0.13], [3.02, 0.16, 0.08], [5.4, 0.08, 0.04]]) * Math.min(1, t * 700), 0.3)
  audio.define('ray', 0.55, () => { const f = soft(0.5); return (t) => f(Math.random() * 2 - 1) * Math.exp(-t / 0.1) * 0.4 + Math.sin(TAU * (1900 * t - 1500 * t * t)) * Math.exp(-t / 0.13) * 0.32 + bell(t, 1568, [[1, 0.2, 0.2], [1.5, 0.14, 0.16]]) }, 0.34)
  audio.define('burst', 0.8, () => { const f = soft(0.07); return (t) => f(Math.random() * 2 - 1) * Math.exp(-t / 0.13) * 1.9 + Math.sin(TAU * (120 * t - 40 * t * t)) * Math.exp(-t / 0.16) * 0.7 + bell(t, 1175, [[1, 0.22, 0.26], [2.76, 0.1, 0.12]]) }, 0.42)
  audio.define('frost', 0.32, () => { let c = 0; return (t) => { if (Math.random() < 0.006 * Math.exp(-t / 0.07)) c = 1; c *= 0.93; return (Math.random() * 2 - 1) * c * 0.7 + bell(t, 3520, [[1, 0.1, 0.05], [1.34, 0.08, 0.04]]) } }, 0.34)
  audio.define('star', 0.9, () => (t) => bell(t, 988, [[1, 0.5, 0.28], [2, 0.22, 0.16], [2.99, 0.14, 0.1], [4.2, 0.08, 0.05]]) * Math.min(1, t * 900), 0.36)
  audio.define('stamp', 0.3, () => { const f = soft(0.1); return (t) => f(Math.random() * 2 - 1) * Math.exp(-t / 0.03) * 1.6 + Math.sin(t * TAU * 95) * Math.exp(-t / 0.07) }, 0.5)
}
