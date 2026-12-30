import { carSounds, clamp, Rng, smooth, THREE } from '@ploot/engine'

// What one hears: the own engine under power and rolling, its shifts and crackle, tyres, road, wind, rails, falls, and the others going by.
// The loops are those of the engine kit, turned higher: four small cylinders at 14,500 a minute scream where a big engine sings.
// Every place is the drawn one. A bike that comes is higher, one that goes is lower: that is worked out here, as part of the pitch.

/** Of its own: Math.random() belongs to the run. */
const luck = new Rng(2)
/** What the loops are asked for when the engine idles and at its red line: rather higher than they were made for. */
const IDLE = 1350, RED = 12400, AIR = 343, NEAR = 3, REACH = 230
/** Loops by the revs they were made at. */
const ON = [[1000, 'idle'], [1700, 'on1700'], [2600, 'on2600'], [3700, 'on3700'], [5000, 'on5000'], [6500, 'on6500'], [8100, 'on8100']]
const OFF = [[1000, 'idle'], [2400, 'off2400'], [4200, 'off4200'], [6600, 'off6600']]
const FARON = [[3700, 'on3700'], [6500, 'on6500']]
/** The whole mix, and what stands out of it. Full scale is never reached: the loudest is the light going green. */
const MIX = 0.66, SHIFT = 0.34, CRACK = 0.4, LAMP = 0.62, GREEN = 1.15
const V3 = () => new THREE.Vector3(), N = V3(), A = V3()
const step = (a, b, x) => smooth(clamp((x - a) / (b - a)))

export function createSound(ctx, scene, bikes) {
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
    begin() { owned = bikes.on.find((c) => c.own) ?? null; first = true; revs = IDLE; load = scrape = hush = 0; wait = 1; start() },
    stop() { if (voices) { for (const v of Object.values(voices)) v.stop(); for (const o of others) { for (const v of o.list) v.stop(); o.roll.stop() } } voices = null; others = [] },
    /** After every step of the race: a change of gear and a bang in the exhaust last only that long. */
    step() {
      if (!ok || !owned) return
      for (const c of bikes.on) {
        const v = c.craft?.ride?.voice; if (!v || (!c.own && c.ride.far > 90)) continue
        if (c.own && v.shift) audio.play(v.shift > 0 ? 'car:up' : 'car:down', { volume: ((v.shift > 0 ? 0.5 : 0.36) + 0.6 * v.rpm * v.rpm) * SHIFT, pitch: 1.3, vary: 0.05 })
        if (v.pop > 0.2) api.pop(c, v.pop)
      }
    },
    /** Metal and leather on the road, once at the start; the scraping goes on in frame(). */
    fall(craft, kind, own) { if (ok) audio.play('car:knock', { ...(own ? {} : { at: A.copy(craft.position) }), volume: kind === 'low' ? 0.55 : 0.9, pitch: 0.95, vary: 0.08 }) },
    pop(c, power) { if (!ok) return; const now = ctx.time.real; if (now - popped < 0.12) return; popped = now; audio.play(`car:pop${1 + ((luck.next() * 3) | 0)}`, { volume: (0.3 + 0.6 * power) * CRACK, pitch: 1.25, vary: 0.12, ...(c.own ? {} : { at: A.copy(c.hero.object.position) }) }) },
    knock(at, strength, own) { if (!ok) return; if (own) scrape = Math.max(scrape, Math.min(1, 0.35 + strength * 0.2)); if (strength > 1.2) audio.play('car:knock', { at: A.copy(at), volume: clamp(strength / 9, 0.14, 1.1) * 0.75, pitch: 1.12 - 0.22 * clamp(strength / 12), vary: 0.1 }) },
    /** The engines go down under each beep, so that five of them and then the green one are heard. */
    lamp(green) { hush = green ? 0.75 : 1; audio.tone({ note: green ? 84 : 72, seconds: green ? 0.75 : 0.24, volume: green ? GREEN : LAMP, type: 'triangle' }); if (green) audio.tone({ note: 91, seconds: 0.55, volume: GREEN * 0.4, type: 'sine' }) },
    /** Once a picture. view: 0 behind the bike, 1 over the bar. */
    frame(dt, camera, view = 0) {
      if (!voices || !owned?.craft) { if (ok && owned) start(); return }
      // Sixty times a second is enough for an ear.
      t += dt; if (t < 1 / 70) return; const d = Math.min(0.1, t); t = 0
      eye.copy(camera.position); if (first) was.copy(eye); go.subVectors(eye, was).divideScalar(d); if (go.lengthSq() > 14000) go.set(0, 0, 0); was.copy(eye)
      const c = owned.craft, held = !c.enabled; hush = Math.max(0, hush - d / 0.42); wait += ((held ? 1 : 0) - wait) * (1 - Math.exp(-d * 5)); const duck = 1 - 0.62 * smooth(clamp(hush * 1.6)), back = duck * (1 - 0.62 * wait)
      const voice = c.ride.voice, v = voice.speed, open = scene.course.dim(c.spot.s), tunnel = 1 - step(0.1, 0.8, open), k = (x, y, q) => x + (y - x) * (1 - Math.exp(-d * q))
      const want = IDLE + clamp((voice.rpm - 0.09) / 0.91, 0, 1.02) * (RED - IDLE); revs = first ? want : k(revs, want, want < revs ? 30 : 24); load = k(load, c.ride.pause > 0 ? 0 : clamp(voice.load), 30); first = false
      // A little unrest: no engine turns evenly.
      const rpm = revs * (1 + 0.0035 * Math.sin(ctx.time.real * 31) + 0.003 * Math.sin(ctx.time.real * 12.7)), on = Math.sin(load * 1.5708), off = Math.cos(load * 1.5708), all = (1 + 0.35 * tunnel) * (view ? 1.06 : 1) * duck * (1 - 0.3 * wait) * (c.fall ? 0.4 : 1), cut = view ? 20000 : 16000, vol = {}
      share(ON, rpm, (n, s, r) => { vol[n] = [s * on * all, r] }); share(OFF, rpm, (n, s, r) => { if (n === 'idle') { const q = Math.hypot(vol.idle[0], s * off * all); vol.idle[0] = q } else vol[n] = [s * off * all, r] })
      for (const n in vol) quiet(voices[n], n, vol[n][0], vol[n][1], undefined, cut)
      const loose = voice.ground > 1 ? 1 : 0, rub = Math.max(voice.skid[0], voice.skid[1] * 0.6) * (1 - loose), spin = voice.skid[1] * (1 - loose) * step(20, 6, v); wide = k(wide, rub * step(2, 11, v), 14); scrape = Math.max(scrape, voice.scrape * (c.fall ? 0.9 : 0.35))
      quiet(voices.squeal, 'squeal', wide * 0.7, 1.05 + 0.16 * wide + 0.0012 * v); quiet(voices.spin, 'spin', spin * 0.7, 1.05 + 0.2 * spin)
      quiet(voices.roll, 'roll', (1 - loose * 0.7) * 0.5 * (v / 62) ** 1.35 * (1 + 0.5 * tunnel), 0.85 + v / 190); quiet(voices.gravel, 'gravel', loose * Math.min(1.2, v / 22), 0.75 + v / 90)
      quiet(voices.wind, 'wind', Math.min(1.35, (voice.wind / 62) ** 2) * (view ? 1.2 : 0.95), 0.7 + v / 170); scrape = Math.max(0, scrape - d * 4.5); quiet(voices.scrape, 'scrape', scrape * Math.min(1, v / 14), 0.8 + v / 160)

      // The others: the nearest ones have a voice. Who has one keeps it until somebody is clearly nearer.
      const near = bikes.on.filter((q) => !q.own && q.craft && q.far < REACH).sort((a, b) => a.far - (others.some((o) => o.c === a) ? 6 : 0) - b.far + (others.some((o) => o.c === b) ? 6 : 0)).slice(0, others.length)
      for (const o of others) if (o.c && !near.includes(o.c)) o.c = null
      for (const q of near) if (!others.some((o) => o.c === q)) { const o = others.find((x) => !x.c && x.loud < 0.02) ?? null; if (o) { o.c = q; o.fresh = true } }
      for (let i = 0; i < others.length; i++) {
        const o = others[i]; if (o.c) o.at.copy(o.c.hero.object.position); o.loud = k(o.loud, o.c ? 1 : 0, 9); const q = o.c?.craft; if (q) { o.load = k(o.load, clamp(q.ride.voice.load), 14); const w = IDLE + clamp((q.ride.voice.rpm - 0.09) / 0.91, 0, 1.02) * (RED - IDLE); o.revs = o.fresh ? w : k(o.revs, w, 22) }
        N.subVectors(o.at, eye); const far = Math.max(1, N.length()); N.divideScalar(far); const rel = q ? (AIR + go.dot(N)) / (AIR + clamp(q.velocity.dot(N), -120, 120)) : o.rate; o.rate = o.fresh ? rel : k(o.rate, rel, 16); o.fresh = false
        // Its exhaust is at the back: from ahead it is quieter and duller.
        const face = q ? bikes.nose(o.c, A).dot(N) : 0, loud = o.loud * (0.5 + 0.5 * o.load) * (1 + 0.28 * face) * 1.15 * back, dull = (3800 + 7000 * o.load) * (1 + 0.35 * face)
        share(FARON, o.revs, (n, s, r) => { const j = n === 'on3700' ? 0 : 1; quiet(o.list[j], `o${i}${j}`, s * loud, r * o.rate, o.at, dull) }); quiet(o.roll, `r${i}`, q ? o.loud * 0.55 * (Math.abs(q.speed) / 62) ** 1.4 : 0, (0.72 + Math.abs(q?.speed ?? 0) / 190) * o.rate, o.at)
      }
    },
  }
  return api
}
