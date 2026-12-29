import { carSounds, clamp, Rng, smooth, THREE } from '@ploot/engine'
import { kick } from './effects.js'

// What one hears: the own engine under power and rolling, its shifts and crackle, tyres, road, wind, rails, and the others going by.
// Every place is the drawn one. A car that comes is higher, one that goes is lower: that is worked out here, as part of the pitch.

/** Of its own: Math.random() belongs to the run. */
const luck = new Rng(2)
const IDLE = 1000, RED = 8500, AIR = 343, NEAR = 3, REACH = 230
/** Loops by the revs they were made at. */
const ON = [[1000, 'idle'], [1700, 'on1700'], [2600, 'on2600'], [3700, 'on3700'], [5000, 'on5000'], [6500, 'on6500'], [8100, 'on8100']]
const OFF = [[1000, 'idle'], [2400, 'off2400'], [4200, 'off4200'], [6600, 'off6600']]
const FARON = [[3700, 'on3700'], [6500, 'on6500']]
/** The whole mix, and what stands out of it. Full scale is never reached: the loudest is the light going green. */
const MIX = 0.66, SHIFT = 0.34, CRACK = 0.4, LAMP = 0.62, GREEN = 1.15
const V3 = () => new THREE.Vector3(), N = V3(), A = V3()
const step = (a, b, x) => smooth(clamp((x - a) / (b - a)))

export function createSound(ctx, scene, cars) {
  const { audio } = ctx; let ok = false, voices = null, others = [], owned = null, t = 0, revs = IDLE, load = 0, scrape = 0, wide = 0, popped = 0, first = true, hush = 0, wait = 1
  const eye = V3(), was = V3(), go = V3(), soft = new Map()
  const loading = carSounds(ctx).then(() => { ok = true }).catch((e) => console.warn(`${e.message}. The race goes on without it.`))

  /** Two neighbouring loops share the revs. fn(name, share, rate). */
  const share = (list, rpm, fn) => { for (let i = 0; i < list.length; i++) { const [r, name] = list[i], a = list[i - 1]?.[0], b = list[i + 1]?.[0]; let k = rpm < r ? (a ? Math.log(rpm / a) / Math.log(r / a) : 1) : b ? 1 - Math.log(rpm / r) / Math.log(b / r) : 1; k = clamp(k); fn(name, Math.sin(k * 1.5708), rpm / r) } }
  const names = [...new Set([...ON, ...OFF].map((q) => q[1])), 'squeal', 'spin', 'roll', 'wind', 'gravel', 'scrape']
  const quiet = (v, name, volume, rate, at, cut) => { if (volume < 0.002) { if (soft.get(name) === 0) return; volume = 0; soft.set(name, 0) } else soft.set(name, 1); v.set({ volume: volume * MIX, rate, at, cut }) }
  function start() {
    if (voices || !ok) return; soft.clear(); voices = Object.fromEntries(names.map((n) => [n, audio.voiceAt(`car:${n}`)]))
    others = Array.from({ length: ctx.renderer.touch ? 2 : NEAR }, () => ({ c: null, at: V3(), rate: 1, loud: 0, load: 0, revs: 3000, list: FARON.map(([, n]) => audio.voiceAt(`car:${n}`)), roll: audio.voiceAt('car:roll') }))
  }
  const api = {
    loading,
    begin() { owned = cars.on.find((c) => c.own) ?? null; first = true; revs = IDLE; load = scrape = hush = 0; wait = 1; start() },
    stop() { if (voices) { for (const v of Object.values(voices)) v.stop(); for (const o of others) { for (const v of o.list) v.stop(); o.roll.stop() } } voices = null; others = [] },
    shift(up, rpm) { if (ok) audio.play(up ? 'car:up' : 'car:down', { volume: ((up ? 0.5 : 0.4) + 0.6 * rpm * rpm) * SHIFT, vary: 0.05 }) },
    pop(c, power) { if (!ok) return; const now = ctx.time.real; if (now - popped < 0.12) return; popped = now; audio.play(`car:pop${1 + ((luck.next() * 3) | 0)}`, { volume: (0.35 + 0.65 * power) * CRACK, vary: 0.12, ...(c.own ? {} : { at: A.copy(c.hero.object.position) }) }) },
    knock(at, strength, own) { if (!ok) return; if (own) scrape = Math.max(scrape, Math.min(1, 0.35 + strength * 0.2)); if (strength > 1.2) audio.play('car:knock', { at: A.copy(at), volume: clamp(strength / 9, 0.14, 1.1) * 0.75, pitch: 1.12 - 0.22 * clamp(strength / 12), vary: 0.1 }) },
    /** The engines go down under each beep, so that five of them and then the green one are heard. */
    lamp(green) { hush = green ? 0.75 : 1; audio.tone({ note: green ? 84 : 72, seconds: green ? 0.75 : 0.24, volume: green ? GREEN : LAMP, type: 'triangle' }); if (green) audio.tone({ note: 91, seconds: 0.55, volume: GREEN * 0.4, type: 'sine' }) },
    /** Once a picture. view: 0 behind the car, 1 on the bonnet. */
    frame(dt, camera, view = 0) {
      if (!voices || !owned?.craft) { if (ok && owned) start(); return }
      // Sixty times a second is enough for an ear.
      t += dt; if (t < 1 / 70) return; const d = Math.min(0.1, t); t = 0
      eye.copy(camera.position); if (first) was.copy(eye); go.subVectors(eye, was).divideScalar(d); if (go.lengthSq() > 14000) go.set(0, 0, 0); was.copy(eye)
      const c = owned.craft, held = !c.enabled; hush = Math.max(0, hush - d / 0.42); wait += ((held ? 1 : 0) - wait) * (1 - Math.exp(-d * 5)); const duck = 1 - 0.62 * smooth(clamp(hush * 1.6)), back = duck * (1 - 0.62 * wait)
      const v = Math.abs(c.speed), open = scene.course.dim(c.spot.s), tunnel = 1 - step(0.1, 0.8, open), k = (x, y, q) => x + (y - x) * (1 - Math.exp(-d * q))
      const want = clamp(c.rpm, 0.118, 1.02) * RED; revs = first ? want : k(revs, want, want < revs ? 30 : 24); load = k(load, c.pause > 0.02 ? 0 : c.throttle, 26); first = false
      // A little unrest: no engine turns evenly.
      const rpm = revs * (1 + 0.0035 * Math.sin(ctx.time.real * 31) + 0.003 * Math.sin(ctx.time.real * 12.7)), on = Math.sin(load * 1.5708), off = Math.cos(load * 1.5708), all = (1 + 0.35 * tunnel) * (view ? 1.06 : 1) * duck * (1 - 0.3 * wait) * (1 + 0.3 * kick(c)), cut = view ? 20000 : 15000, vol = {}
      share(ON, rpm, (n, s, r) => { vol[n] = [s * on * all, r] }); share(OFF, rpm, (n, s, r) => { if (n === 'idle') { const q = Math.hypot(vol.idle[0], s * off * all); vol.idle[0] = q } else vol[n] = [s * off * all, r] })
      for (const n in vol) quiet(voices[n], n, vol[n][0], vol[n][1], undefined, cut)
      let rub = 0, spin = 0, loose = 0; for (let i = 0; i < 4; i++) { const w = c.wheels[i]; if (c.loads[i] < 200) continue; if (w.ground > 1) { loose += 0.25; continue } const s = c.skid[i], over = (c.treads?.[i] ?? v) - (c.ground?.[i] ?? v); if (over > 3 && i > 1) spin = Math.max(spin, step(1.05, 2, s)); else { const smokes = c.smoke?.[i] ?? 0; rub = Math.max(rub, 0.16 * step(1.05, 1.9, s) + 0.84 * smooth(smokes)) } }
      spin = Math.max(spin, kick(c) * 0.55); const moving = step(2, 11, v); wide = k(wide, rub * moving, 14)
      quiet(voices.squeal, 'squeal', wide * 0.9, 0.86 + 0.16 * wide + 0.0012 * v); quiet(voices.spin, 'spin', spin * 0.85, 0.9 + 0.2 * spin)
      quiet(voices.roll, 'roll', (1 - loose * 0.7) * 0.85 * (v / 62) ** 1.35 * (1 + 0.5 * tunnel), 0.72 + v / 190); quiet(voices.gravel, 'gravel', loose * Math.min(1.2, v / 22), 0.75 + v / 90)
      quiet(voices.wind, 'wind', Math.min(1.25, (v / 72) ** 2.1) * (view ? 1.1 : 0.85), 0.7 + v / 170); scrape = Math.max(0, scrape - d * 4.5); quiet(voices.scrape, 'scrape', scrape * Math.min(1, v / 14), 0.8 + v / 160)

      // The others: the nearest ones have a voice. Who has one keeps it until somebody is clearly nearer.
      const near = cars.on.filter((q) => !q.own && q.craft && q.far < REACH).sort((a, b) => a.far - (others.some((o) => o.c === a) ? 6 : 0) - b.far + (others.some((o) => o.c === b) ? 6 : 0)).slice(0, others.length)
      for (const o of others) if (o.c && !near.includes(o.c)) o.c = null
      for (const q of near) if (!others.some((o) => o.c === q)) { const o = others.find((x) => !x.c && x.loud < 0.02) ?? null; if (o) { o.c = q; o.fresh = true } }
      for (let i = 0; i < others.length; i++) {
        const o = others[i]; if (o.c) o.at.copy(o.c.hero.object.position); o.loud = k(o.loud, o.c ? 1 : 0, 9); const q = o.c?.craft; if (q) { o.load = k(o.load, q.throttle, 14); const w = clamp(q.rpm, 0.118, 1.02) * RED; o.revs = o.fresh ? w : k(o.revs, w, 22) }
        N.subVectors(o.at, eye); const far = Math.max(1, N.length()); N.divideScalar(far); const rel = q ? (AIR + go.dot(N)) / (AIR + clamp(q.velocity.dot(N), -120, 120)) : o.rate; o.rate = o.fresh ? rel : k(o.rate, rel, 16); o.fresh = false
        // Seen from ahead an engine at the back is quieter and duller.
        const face = q ? cars.nose(o.c, A).dot(N) : 0, loud = o.loud * (0.5 + 0.5 * o.load) * (1 + 0.28 * face) * 1.15 * back, dull = (3800 + 7000 * o.load) * (1 + 0.35 * face)
        share(FARON, o.revs, (n, s, r) => { const j = n === 'on3700' ? 0 : 1; quiet(o.list[j], `o${i}${j}`, s * loud, r * o.rate, o.at, dull) }); quiet(o.roll, `r${i}`, q ? o.loud * 0.55 * (Math.abs(q.speed) / 62) ** 1.4 : 0, (0.72 + Math.abs(q?.speed ?? 0) / 190) * o.rate, o.at)
      }
    },
  }
  return api
}
