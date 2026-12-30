import { clamp, planeVoice, Rng, smooth, THREE, voice } from '@ploot/engine'

// What one hears: six cylinders and a propeller of four blades, the air that tears along the wings, the others going by with the pitch
// falling behind them. Nothing is loaded: the loops are worked out here once, from the strokes of the engine and the beats of the blades.

const NEAR = 3, REACH = 700, MIX = 0.6, LAMP = 0.62, GREEN = 1.15, TURNS = 45
const V3 = () => new THREE.Vector3(), step = (a, b, x) => smooth(clamp((x - a) / (b - a)))

/** One loop at 2700 turns a minute. Every part of it is a whole number of half turns, so its end fits its beginning. hard: how rough and bright, blades: how much of the propeller. */
function engine(audio, name, hard, blades, volume) {
  const seconds = 88 / TURNS
  audio.define(name, seconds, (rate) => {
    const n = Math.round(seconds * rate), a = new Float32Array(n), rnd = new Rng(name.length * 31 + Math.round(hard * 100)), parts = []; const add = (order, amount) => { if (order * TURNS < 7000) parts.push([order, amount, rnd.next() * 6.283]) }
    for (let k = 1; k < 22; k++) add(4 * k, blades * k ** -(1.35 - 0.35 * hard)); for (let k = 1; k < 30; k++) add(3 * k, 0.8 * k ** -(1.25 - 0.45 * hard)); for (let k = 1; k < 60; k++) if (k % 6 && k % 8) add(k / 2, 0.2 * (0.35 + rnd.next()) * k ** -(0.7 - 0.25 * hard)); add(1, 0.35); add(0.5, 0.2)
    const w = (2 * Math.PI * 88) / n; for (const [o, m, p] of parts) { const q = o * w; for (let i = 0; i < n; i++) a[i] += m * Math.sin(q * i + p) }
    // Hot gas: noise that comes with every stroke.
    let p = 0, q = 0; const white = Float32Array.from({ length: n }, () => rnd.next() * 2 - 1); for (let r = 0; r < 2; r++) for (let i = 0; i < n; i++) { p += (white[i] - p) * 0.32; q += (p - q) * 0.05; if (r) a[i] += (p - q) * hard * 1.5 * (0.45 + 0.55 * Math.max(0, Math.sin(3 * w * i)) ** 2) }
    let most = 0; for (let i = 0; i < n; i++) { a[i] = Math.tanh(a[i] * 0.42); most = Math.max(most, Math.abs(a[i])) } return (t) => a[Math.floor(t * rate) % n] / most
  }, volume, true, true)
}
/** Air, made here once: a ring of noise through a few filters. low, high: Hertz, beat: how much it comes in gusts. */
function rush(audio, name, seconds, low, high, beat, volume) {
  audio.define(name, seconds, (rate) => {
    const n = Math.round(seconds * rate), a = new Float32Array(n), rnd = new Rng(name.length * 77 + Math.round(high)), k = 1 - Math.exp((-6.283 * high) / rate), l = 1 - Math.exp((-6.283 * low) / rate); let p = 0, q = 0, s = 0, most = 0; const white = new Float32Array(n); for (let i = 0; i < n; i++) white[i] = rnd.next() * 2 - 1
    for (let r = 0; r < 2; r++) for (let i = 0; i < n; i++) { p += (white[i] - p) * k; q += (p - q) * k; s += (q - s) * l; a[i] = (q - s) * (1 - beat + beat * (0.5 + 0.5 * Math.sin((i / n) * 6.283 * 5 + 3 * Math.sin((i / n) * 6.283 * 3)))) }
    for (let i = 0; i < n; i++) most = Math.max(most, Math.abs(a[i])); return (t) => a[Math.floor(t * rate) % n] / most
  }, volume, true, true)
}

export function createSound(ctx, scene, planes) {
  const { audio } = ctx; let voices = null, others = [], owned = null, t = 0, first = true, hush = 0, load = 0, rate = 1
  const eye = V3(), was = V3(), go = V3(), ear = voice(), soft = new Map()
  engine(audio, 'air:on', 1, 1, 0.5); engine(audio, 'air:off', 0.15, 0.8, 0.42); engine(audio, 'air:far', 0.55, 1.5, 0.6); rush(audio, 'air:rush', 3.7, 160, 1500, 0.3, 0.55); rush(audio, 'air:hiss', 2.6, 1500, 6000, 0.45, 0.4)
  audio.define('air:thud', 1.1, (r) => { const rnd = new Rng(5); let p = 0, q = 0; void r; return (x) => { p += (rnd.next() * 2 - 1 - p) * 0.3; q += (p - q) * 0.2; return clamp(Math.sin(6.283 * 46 * x * (1 + 1.4 * Math.exp(-x * 22))) * Math.exp(-x * 7) + q * 3 * Math.exp(-x * 5) * Math.min(1, (1.1 - x) * 8), -1, 1) } }, 0.95)
  audio.define('air:cloth', 0.8, () => { const rnd = new Rng(9); let p = 0, q = 0; return (x) => { p += (rnd.next() * 2 - 1 - p) * 0.55; q += (p - q) * 0.06; return clamp((p - q) * 1.5 * Math.exp(-x * 7) * (0.55 + 0.45 * Math.sin(6.283 * 23 * x)) * Math.min(1, x * 200) * Math.min(1, (0.8 - x) * 12), -1, 1) } }, 0.85)
  const names = ['air:on', 'air:off', 'air:rush', 'air:hiss'], quiet = (v, name, volume, r, at, cut) => { if (volume < 0.002) { if (soft.get(name) === 0) return; volume = 0; soft.set(name, 0) } else soft.set(name, 1); v.set({ volume: volume * MIX, rate: r, at, cut }) }
  function start() { if (voices) return; soft.clear(); voices = Object.fromEntries(names.map((n) => [n, audio.voiceAt(n)])); others = Array.from({ length: NEAR }, () => ({ c: null, loud: 0, at: V3(), rate: 1, tone: audio.voiceAt('air:far') })) }
  return {
    begin() { owned = planes.on.find((c) => c.own) ?? null; first = true; hush = 0; start() },
    stop() { if (voices) { for (const v of Object.values(voices)) v.stop(); for (const o of others) o.tone.stop() } voices = null; others = [] },
    /** Struck the ground or the water. */ knock(_at, strength) { audio.play('air:thud', { volume: clamp(0.3 + strength / 18, 0.3, 1), vary: 0.08 }) },
    /** Through a pylon. */ pole(at) { audio.play('air:cloth', { volume: 0.9, vary: 0.1, ...(at && { at }) }) },
    /** A gate was missed: the engine is held back. */ miss() { audio.tone({ note: 55, seconds: 0.35, volume: 0.7, type: 'triangle' }) },
    lamp(green) { hush = green ? 0.75 : 1; audio.tone({ note: green ? 84 : 72, seconds: green ? 0.75 : 0.24, volume: green ? GREEN : LAMP, type: 'triangle' }); if (green) audio.tone({ note: 91, seconds: 0.55, volume: GREEN * 0.4, type: 'sine' }) },
    /** Once a picture. view: 0 behind the plane, 1 from the seat. */
    frame(dt, camera, view = 0) {
      if (!voices || !owned?.craft) return
      t += dt; if (t < 1 / 70) return; const d = Math.min(0.1, t); t = 0; eye.copy(camera.position); if (first) was.copy(eye); go.subVectors(eye, was).divideScalar(d); if (go.lengthSq() > 40000) go.copy(owned.craft.velocity); was.copy(eye)
      const c = owned.craft, m = c.fly, k = (x, y, q) => x + (y - x) * (1 - Math.exp(-d * q)); hush = Math.max(0, hush - d / 0.42); const duck = 1 - 0.55 * smooth(clamp(hush * 1.6)), v = m.speed, g = Math.abs(m.load), weak = c.weak > 0
      load = first ? m.work : k(load, weak ? 0.12 : m.work, 10); const now = ctx.time.real, want = Math.max(0.12, m.rpm) * (weak ? 0.8 + 0.06 * Math.sin(now * 31) : 1) * (1 + 0.0035 * Math.sin(now * 7.3) + 0.0025 * Math.sin(now * 2.1)); rate = first ? want : k(rate, want, 12); first = false
      const all = duck * (view ? 1.05 : 0.9), cut = view ? 3400 : 7000, on = Math.sin(load * 1.5708), off = Math.cos(load * 1.5708), run = step(0.02, 0.2, m.rpm)
      quiet(voices['air:on'], 'on', all * on * 0.85 * run, rate, undefined, cut); quiet(voices['air:off'], 'off', all * (0.25 + 0.75 * off) * 0.7 * run, rate, undefined, cut)
      quiet(voices['air:rush'], 'rush', duck * Math.min(1, (v / 120) ** 2) * (0.5 + 0.09 * Math.min(8, g)) * (view ? 1 : 0.8), 0.55 + v / 210 + 0.03 * g); quiet(voices['air:hiss'], 'hiss', duck * step(50, 130, v) * (0.18 + 0.3 * m.shake + 0.05 * Math.min(8, g)), 0.8 + v / 300)
      // The others: the nearest ones have a voice. Who has one keeps it until somebody is clearly nearer.
      const near = planes.on.filter((q) => !q.own && q.craft && q.far < REACH).sort((a, b) => a.far - (others.some((o) => o.c === a) ? 20 : 0) - b.far + (others.some((o) => o.c === b) ? 20 : 0)).slice(0, others.length)
      for (const o of others) if (o.c && !near.includes(o.c)) o.c = null
      for (const q of near) if (!others.some((o) => o.c === q)) { const o = others.find((x) => !x.c && x.loud < 0.02); if (o) { o.c = q; o.fresh = true } }
      others.forEach((o, i) => { const q = o.c; o.loud = k(o.loud, q ? 1 : 0, 9); if (q) { planeVoice(q.seen, eye, go, ear); o.at.copy(q.hero.object.position); const w = Math.max(0.2, ear.rpm) * clamp(ear.doppler, 0.55, 1.8); o.rate = o.fresh ? w : k(o.rate, w, 14); o.fresh = false; o.now = (0.55 + 0.45 * ear.beside) * (0.5 + 0.5 * ear.load) * 2.6 } quiet(o.tone, `o${i}`, o.loud * (o.now ?? 0) * duck, o.rate, o.at, 5200) })
    },
  }
}
