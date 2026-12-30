import { carSounds, clamp, Rng, smooth, THREE } from '@ploot/engine'
import { kick } from './effects.js'

// What one hears: two big engines, water that runs along the hull, the slap of every wave, and the others going by.
// The engines are the ones of our race car, turned deep and doubled, with one a little off the other: that beat is what makes a power boat.

/** Of its own: Math.random() belongs to the run. */
const luck = new Rng(2)
const IDLE = 820, RED = 5000, AIR = 343, NEAR = 3, REACH = 320
/** Loops by the revs they were made at. */
const ON = [[1000, 'idle'], [1700, 'on1700'], [2600, 'on2600'], [3700, 'on3700'], [5000, 'on5000']], OFF = [[1000, 'idle'], [2400, 'off2400'], [4200, 'off4200']], FARON = [[1700, 'on1700'], [3700, 'on3700']]
const MIX = 0.62, LAMP = 0.62, GREEN = 1.15
const V3 = () => new THREE.Vector3(), N = V3(), A = V3(), step = (a, b, x) => smooth(clamp((x - a) / (b - a)))

/** Water, made here once: a ring of noise through a few filters, so that its end fits its beginning. low, high: Hertz, beat: how much it comes in gusts. */
function rush(audio, name, seconds, low, high, beat, volume) {
  audio.define(name, seconds, (rate) => {
    const n = Math.round(seconds * rate), a = new Float32Array(n), rnd = new Rng(name.length * 77 + Math.round(high)), k = 1 - Math.exp((-6.283 * high) / rate), l = 1 - Math.exp((-6.283 * low) / rate); let p = 0, q = 0, s = 0, g = 0, most = 0; const white = new Float32Array(n); for (let i = 0; i < n; i++) white[i] = rnd.next() * 2 - 1
    for (let r = 0; r < 2; r++) for (let i = 0; i < n; i++) { p += (white[i] - p) * k; q += (p - q) * k; s += (q - s) * l; g += (Math.abs(white[(i * 7) % n]) - g) * (30 / rate); const w = 1 - beat + beat * (0.5 + 0.5 * Math.sin((i / n) * 6.283 * 5 + 3 * Math.sin((i / n) * 6.283 * 3))) * (0.6 + 0.8 * g); a[i] = (q - s) * w }
    for (let i = 0; i < n; i++) most = Math.max(most, Math.abs(a[i])); return (t) => a[Math.floor(t * rate) % n] / most
  }, volume, true, true)
}
/** The bottom on a wave: a low blow, then the water that is thrown aside. */
function slap(audio, name, tone, hiss) {
  audio.define(name, 0.75, (rate) => { const rnd = new Rng(Math.round(tone * 10)); let p = 0, q = 0; return (t) => { p += (rnd.next() * 2 - 1 - p) * 0.35; q += (p - q) * (0.08 + 0.3 * Math.exp(-t * 9)); const hit = Math.sin(6.283 * tone * t * (1 + 0.9 * Math.exp(-t * 26))) * Math.exp(-t * 15) * Math.min(1, t * 400); void rate; return clamp(hit * 0.95 + q * 2.4 * hiss * Math.min(1, t * 90) * Math.exp(-t * 6.5) * Math.min(1, (0.75 - t) * 12), -1, 1) } }, 0.9)
}

export function createSound(ctx, scene, boats) {
  const { audio } = ctx; let ok = false, voices = null, others = [], owned = null, t = 0, revs = IDLE, load = 0, first = true, hush = 0, wait = 1, blow = 0, scrape = 0
  const eye = V3(), was = V3(), go = V3(), soft = new Map()
  rush(audio, 'boat:rush', 3.4, 90, 900, 0.35, 0.5); rush(audio, 'boat:hiss', 2.6, 1400, 6500, 0.5, 0.4); rush(audio, 'boat:lap', 4.2, 130, 700, 0.95, 0.35); slap(audio, 'boat:slap1', 62, 1); slap(audio, 'boat:slap2', 74, 0.8); slap(audio, 'boat:slap3', 51, 1.15)
  const loading = carSounds(ctx).then(() => { ok = true }).catch((e) => console.warn(`${e.message}. The race goes on without it.`))
  /** Two neighbouring loops share the revs. fn(name, share, rate). */
  const share = (list, rpm, fn) => { for (let i = 0; i < list.length; i++) { const [r, name] = list[i], a = list[i - 1]?.[0], b = list[i + 1]?.[0], k = clamp(rpm < r ? (a ? Math.log(rpm / a) / Math.log(r / a) : 1) : b ? 1 - Math.log(rpm / r) / Math.log(b / r) : 1); fn(name, Math.sin(k * 1.5708), rpm / r) } }
  const engine = [...new Set([...ON, ...OFF].map((q) => q[1]))], names = [...engine.map((n) => `car:${n}`), ...engine.map((n) => `car:${n}#`), 'boat:rush', 'boat:hiss', 'boat:lap', 'car:wind']
  const quiet = (v, name, volume, rate, at, cut) => { if (volume < 0.002) { if (soft.get(name) === 0) return; volume = 0; soft.set(name, 0) } else soft.set(name, 1); v.set({ volume: volume * MIX, rate, at, cut }) }
  function start() {
    if (voices || !ok) return; soft.clear(); voices = Object.fromEntries(names.map((n) => [n, audio.voiceAt(n.replace('#', ''))]))
    others = Array.from({ length: NEAR }, () => ({ c: null, at: V3(), rate: 1, loud: 0, load: 0, revs: 2500, list: FARON.map(([, n]) => audio.voiceAt(`car:${n}`)), rush: audio.voiceAt('boat:rush') }))
  }
  const hitWater = (power, at) => audio.play(`boat:slap${1 + ((luck.next() * 3) | 0)}`, { volume: power, vary: 0.12, ...(at && { at }) })
  const api = {
    loading,
    begin() { owned = boats.on.find((c) => c.own) ?? null; first = true; revs = IDLE; load = hush = blow = scrape = 0; wait = 1; start() },
    stop() { if (voices) { for (const v of Object.values(voices)) v.stop(); for (const o of others) { for (const v of o.list) v.stop(); o.rush.stop() } } voices = null; others = [] },
    knock(at, strength, own) { if (strength < 1) return; hitWater(clamp(strength / 9, 0.15, 0.9), own ? null : A.copy(at)); if (ok && strength > 1.6) audio.play('car:knock', { at: A.copy(at), volume: clamp(strength / 10, 0.12, 0.8) * 0.6, pitch: 0.62, vary: 0.1 }) },
    /** A buoy was missed: the engines are taken back. */ miss() { audio.tone({ note: 55, seconds: 0.35, volume: 0.7, type: 'triangle' }) },
    /** The engines go down under each beep, so that five of them and then the green one are heard. */
    lamp(green) { hush = green ? 0.75 : 1; audio.tone({ note: green ? 84 : 72, seconds: green ? 0.75 : 0.24, volume: green ? GREEN : LAMP, type: 'triangle' }); if (green) audio.tone({ note: 91, seconds: 0.55, volume: GREEN * 0.4, type: 'sine' }) },
    /** Once a picture. view: 0 behind the boat, 1 over the bow. */
    frame(dt, camera, view = 0) {
      if (!voices || !owned?.craft) { if (ok && owned) start(); return }
      t += dt; if (t < 1 / 70) return; const d = Math.min(0.1, t); t = 0
      eye.copy(camera.position); if (first) was.copy(eye); go.subVectors(eye, was).divideScalar(d); if (go.lengthSq() > 9000) go.set(0, 0, 0); was.copy(eye)
      const c = owned.craft, held = !c.enabled, k = (x, y, q) => x + (y - x) * (1 - Math.exp(-d * q)); hush = Math.max(0, hush - d / 0.42); wait = k(wait, held ? 1 : 0, 5); const duck = 1 - 0.62 * smooth(clamp(hush * 1.6)), back = duck * (1 - 0.55 * wait), v = Math.abs(c.speed), wet = clamp(c.wet * 2.2)
      const want = IDLE + clamp(c.rpm, 0, 1.02) * (RED - IDLE); revs = first ? want : k(revs, want, want < revs ? 14 : 18); load = k(load, c.weak > 0 ? 0.15 : c.throttle, 14); first = false
      const all = duck * (view ? 0.92 : 1) * (1 - 0.2 * wait) * (1 + 0.25 * kick(c)), cut = view ? 5200 : 7800, now = ctx.time.real
      for (const twin of ['', '#']) {
        // No engine turns evenly, and the two are never quite together.
        const rpm = revs * (twin ? 1.028 + 0.008 * Math.sin(now * 0.9) : 1) * (1 + 0.006 * Math.sin(now * (twin ? 27 : 31)) + 0.004 * Math.sin(now * 11.3)), on = Math.sin(load * 1.5708), off = Math.cos(load * 1.5708), vol = {}
        share(ON, rpm, (n, s, r) => { vol[n] = [s * on, r] }); share(OFF, rpm, (n, s, r) => { vol[n] = n === 'idle' ? [Math.hypot(vol.idle[0], s * off), r] : [s * off, r] })
        for (const n in vol) quiet(voices[`car:${n}${twin}`], n + twin, vol[n][0] * all * 0.74, vol[n][1], undefined, cut)
      }
      quiet(voices['boat:rush'], 'rush', duck * wet * 0.95 * step(1, 34, v) * (1 + 0.35 * Math.min(1, Math.abs(c.aside))), 0.75 + v / 110, undefined, 9000); quiet(voices['boat:hiss'], 'hiss', duck * wet * 0.5 * step(9, 46, v) * (view ? 0.6 : 1), 0.85 + v / 200)
      quiet(voices['boat:lap'], 'lap', 0.5 * (1 - step(1, 9, v)), 0.9); quiet(voices['car:wind'], 'wind', Math.min(0.9, (v / 58) ** 2) * (view ? 0.5 : 0.8), 0.62 + v / 170)
      // Down on a wave.
      const slam = c.slam ?? 0; scrape = Math.max(0, scrape - d); if (slam > blow + 0.35 && slam > 0.6 && scrape <= 0 && v > 8) { hitWater(clamp(slam * 0.42, 0.18, 0.95)); scrape = 0.16 } blow = slam

      // The others: the nearest ones have a voice. Who has one keeps it until somebody is clearly nearer.
      const near = boats.on.filter((q) => !q.own && q.craft && q.far < REACH).sort((a, b) => a.far - (others.some((o) => o.c === a) ? 10 : 0) - b.far + (others.some((o) => o.c === b) ? 10 : 0)).slice(0, others.length)
      for (const o of others) if (o.c && !near.includes(o.c)) o.c = null
      for (const q of near) if (!others.some((o) => o.c === q)) { const o = others.find((x) => !x.c && x.loud < 0.02) ?? null; if (o) { o.c = q; o.fresh = true } }
      for (let i = 0; i < others.length; i++) {
        const o = others[i]; if (o.c) o.at.copy(o.c.hero.object.position); o.loud = k(o.loud, o.c ? 1 : 0, 9); const q = o.c?.craft; if (q) { o.load = k(o.load, q.throttle, 10); const w = IDLE + clamp(q.rpm, 0, 1.02) * (RED - IDLE) * 0.96; o.revs = o.fresh ? w : k(o.revs, w, 16) }
        N.subVectors(o.at, eye); const far = Math.max(1, N.length()); N.divideScalar(far); const rel = q ? (AIR + go.dot(N)) / (AIR + clamp(q.velocity.dot(N), -90, 90)) : o.rate; o.rate = o.fresh ? rel : k(o.rate, rel, 16); o.fresh = false
        const face = q ? boats.nose(o.c, A).dot(N) : 0, loud = o.loud * (0.45 + 0.55 * o.load) * (1 + 0.25 * face) * 1.35 * back
        share(FARON, o.revs, (n, s, r) => { const j = n === 'on1700' ? 0 : 1; quiet(o.list[j], `o${i}${j}`, s * loud, r * o.rate, o.at, 2600 + 4200 * o.load) }); quiet(o.rush, `r${i}`, q ? o.loud * 0.8 * step(2, 40, Math.abs(q.speed)) * back : 0, (0.8 + Math.abs(q?.speed ?? 0) / 130) * o.rate, o.at)
      }
    },
  }
  return api
}
