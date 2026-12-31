import { beforeAll, describe, expect, test } from 'vitest'
import { stage } from './hunt-kit'

// The hunt without a picture: the real wood, the real rules, a hunter made of numbers. What the deer notice, what a bullet meets, what is paid.

let S: any, W: any
beforeAll(async () => { S = await stage(); W = S.wood() })
const D = 1 / 60
const heard = (h: any, k: string) => h.heard.filter((e: any) => e[0] === k)
/** Plays a whole hunt with the bot and writes down everything that decides something. */
function whole(seed: number, level = 1, skill = 0.8) {
  const h = S.hunt({ seed, level }), bot = S.createBot({ land: W.land, places: W.places, skill }), print: string[] = []
  for (let i = 0; i < 60 * 330 && h.run.state === 'hunt'; i++) { h.step(bot(h.run, D)); if (i % 300 === 0) print.push([h.man.x, h.man.z, h.man.yaw, ...h.run.herds.all.flatMap((m: any) => [m.at.x, m.at.z, m.at.yaw, m.alarm])].join()) }
  return { h, print: print.join('\n') + h.heard.map((e: any) => `${e[0]} ${e[1]}`).join() + h.ctx.run.score }
}
/** A stag that stands where it is told, its left side to somebody at +x. */
function target(x: number, z: number, zone = { act: 'alert' }) { const at = { x, z, yaw: 0, speed: 0, way: 0, since: 5, fear: 0, look: NaN, ...zone }; return { at, size: 1, q: 0.5, herd: { members: [] } } }

describe('the same hunt again', () => {
  test('the same seed and the same hands give the same hunt to the last number, another seed another one', () => {
    const a = whole(3), b = whole(3), c = whole(4); expect(b.print).toBe(a.print); expect(c.print).not.toBe(a.print); expect(a.h.ctx.run.score).toBeGreaterThan(0); expect(heard(a.h, 'home').length).toBeGreaterThan(0)
  }, 60_000)
  test('standing around, walking around and shooting into the ground pay nothing', () => {
    const idle = S.hunt({ seed: 5 }); for (let i = 0; i < 60 * 310; i++) idle.step(); expect(idle.ctx.run.score).toBe(0); expect(idle.run.state).not.toBe('hunt')
    const walks = S.hunt({ seed: 6, rounds: 4 }); for (let i = 0; i < 60 * 60; i++) walks.step({ y: 1, yaw: 0.004, run: i % 900 < 300 }); for (let i = 0; i < 60 * 30; i++) walks.step({ aim: true, pitch: -0.01, fire: true }); expect(heard(walks, 'shot').length).toBe(4); expect(walks.ctx.run.score).toBe(0); expect(walks.run.state).not.toBe('hunt')
  }, 60_000)
})

describe('the hunter', () => {
  test('he gets going, turns on his way and comes to rest; nothing jumps', () => {
    const h = S.hunt({ seed: 1 }), m = h.man; m.x = 0; m.z = 12; let old = { x: m.x, z: m.z, v: 0, way: m.way }, acc = 0, step = 0, spin = 0
    const go = (n: number, k: any) => { for (let i = 0; i < n; i++) { h.step(k); acc = Math.max(acc, Math.abs(m.v - old.v) / D); step = Math.max(step, Math.hypot(m.x - old.x, m.z - old.z)); if (m.v > 0.3 && old.v > 0.3) spin = Math.max(spin, Math.abs(m.way - old.way) / D); old = { x: m.x, z: m.z, v: m.v, way: m.way } } }
    go(10, { y: 1 }); expect(m.v).toBeLessThan(0.6); go(80, { y: 1 }); expect(m.v).toBeCloseTo(S.TUNE.WALK.walk, 1); go(75, { y: 1, run: true }); expect(m.v).toBeGreaterThan(3); go(20, {}); expect(m.v).toBeGreaterThan(0.5); go(120, {}); expect(m.v).toBe(0); go(150, { y: -1 }); go(60, { x: 1 })
    expect(acc).toBeLessThan(6); expect(step).toBeLessThan(0.08); expect(spin).toBeLessThan(3.4)
  })
  test('he is never inside a trunk and never leaves the land', () => {
    const h = S.hunt({ seed: 2 }), rng = new S.Rng(9); let yaw = 0; for (let i = 0; i < 60 * 240; i++) { if (i % 90 === 0) yaw = rng.range(-0.02, 0.02); h.step({ y: 1, yaw, run: true }); if (h.run.state !== 'hunt') break; expect(W.land.near(h.man.x, h.man.z, 0.2)).toEqual([]); expect(Math.hypot(h.man.x, h.man.z)).toBeLessThan(S.TUNE.LAND.radius + 0.1) }
  }, 30_000)
  test('walking straight at a trunk he goes around it and on', () => {
    let n = 0; for (let i = 0; i < 80; i++) { const o = i * 7 * 4, t = W.land.trunks, x = t[o], z = t[o + 1]; if (Math.hypot(x, z) > 90 || W.land.near(x, z - 3, 0.6).length || W.land.near(x, z, 1.5).length > 1) continue; const h = S.hunt({ seed: 1 }), m = h.man; m.x = x + 0.01 * (i % 3 - 1); m.z = z - 3; m.way = m.face = m.yaw = 0; for (let k = 0; k < 60 * 7; k++) h.step({ y: 1 }); expect(m.z, `trunk ${i}`).toBeGreaterThan(z + 1); n++ }
    expect(n).toBeGreaterThan(8)
  })
  test('he keeps shoulder and rifle off the bark: beside a trunk he makes room, and the glass still comes up', () => {
    const t = W.land.trunks, bark = (h: any, x: number, z: number, r: number) => Math.hypot(h.man.x - x, h.man.z - z) - r; let n = 0
    for (let i = 0; i < 400 && n < 40; i++) {
      const [x, z, r, high] = [...t.slice(i * 11 * 4, i * 11 * 4 + 4)]; if (!(high > 3) || Math.hypot(x, z) > 90 || W.land.near(x, z, 2.2).length > 1) continue; n++
      // Up to the trunk and past it, then the rifle straight at it, from four sides.
      const a = n * 2.4, h = S.hunt({ seed: 1 }), m = h.man, d = r + 1.6; h.run.herds.list.length = 0; h.run.herds.all.length = 0; m.x = x - Math.sin(a) * d; m.z = z - Math.cos(a) * d; m.yaw = m.way = m.face = a + (n % 2) * 0.3; for (let k = 0; k < 90; k++) h.step({ y: 1 })
      for (let k = 0; k < 60; k++) h.step({}); expect(bark(h, x, z, r), `beside trunk ${i}`).toBeGreaterThan(S.TUNE.WALK.keep - 0.12)
      m.yaw = Math.atan2(x - m.x, z - m.z); let up = -1; for (let k = 0; k < 60 * 4 && up < 0; k++) { h.step({ aim: true }); if (m.scoped) up = k / 60 } expect(up, `glass at trunk ${i}`).toBeGreaterThan(0); expect(up).toBeLessThan(3.2)
      expect(m.barrel(0.06), `barrel at trunk ${i}`).toBeNull()
    } expect(n).toBeGreaterThan(20)
  }, 30_000)
  test('wherever he stands and looks in the wood, the glass comes up: standing, low and turned on the knee', () => {
    const rng = new S.Rng(21); let slow = 0; for (let i = 0; i < 400; i++) { const h = S.hunt({ seed: 1 }), m = h.man, x = rng.range(-75, 75), z = rng.range(-75, 75); if (W.land.near(x, z, 0.36).length) continue; h.run.herds.list.length = 0; h.run.herds.all.length = 0; m.x = x; m.z = z; m.yaw = m.way = m.face = rng.range(-3, 3); const crouch = i % 2 === 1; for (let k = 0; k < 40; k++) h.step({ crouch })
      let t = 0; while (!m.scoped && t < 60 * 6) { h.step({ aim: true, crouch }); t++ } expect(m.scoped, `place ${x.toFixed(1)} ${z.toFixed(1)}`).toBe(true); if (t > 60 * 1.5) slow++
      if (crouch) { m.yaw += 2.2; for (let k = 0; k < 30; k++) h.step({ aim: true, crouch }); let back = 0; while (!m.scoped && back < 60 * 6) { h.step({ aim: true, crouch }); back++ } expect(m.scoped, `turned at ${x.toFixed(1)} ${z.toFixed(1)}`).toBe(true) }
    } expect(slow).toBeLessThan(20)
  }, 30_000)
  test('the sight is calmer low, on the knee and with held breath', () => {
    const unrest = (k: any, secs = 3) => { const h = S.hunt({ seed: 1 }); for (let i = 0; i < secs * 60; i++) h.step({ aim: true, ...k }); return h.man.unrest }
    const stands = unrest({}), kneels = unrest({ crouch: true }), holds = unrest({ crouch: true, hold: true }); expect(kneels).toBeLessThan(stands * 0.5); expect(holds).toBeLessThan(kneels * 0.5)
  })
})

describe('what a deer notices', () => {
  const at = (more: any = {}) => ({ x: 0, z: 30, pace: 2, low: 0, louder: 1, ...more }), beast = { x: 0, z: 20, yaw: 0, down: false }, still = { x: 0, z: 1, wind: 0.6 }
  test('running is louder than walking, walking than crouching; standing still makes no sound', () => {
    const h = (pace: number) => S.sense(W.land, beast, at({ pace }), still).hear; expect(h(3)).toBeGreaterThan(h(2)); expect(h(2)).toBeGreaterThan(h(1)); expect(h(0)).toBe(0)
  })
  test('it smells him only down the wind', () => {
    const smell = (x: number, z: number) => S.sense(W.land, beast, at(), { x, z, wind: 0.6 }).smell; expect(smell(0, -1)).toBeGreaterThan(0.3); expect(smell(0, 1)).toBe(0); expect(smell(1, 0)).toBeLessThan(0.05)
  })
  test('it sees less with the head in the grass and when he is low; alarm goes up and comes down again', () => {
    const see = (b: any, m: any) => S.sense(W.land, { ...beast, ...b }, at(m), still).sight; expect(see({}, {})).toBeGreaterThan(see({}, { low: 1, pace: 1 })); expect(see({}, {})).toBeGreaterThan(see({ down: true }, {}))
    let a = 0; for (let i = 0; i < 60; i++) a = S.alarmed(a, 1, D); expect(a).toBeCloseTo(1, 1); for (let i = 0; i < 60 * 20; i++) a = S.alarmed(a, 0, D); expect(a).toBe(0)
  })
  test('whoever runs at a herd sees it leave, whoever comes low against the wind gets near', () => {
    const near = (pace: number, low: number, speed: number) => { let gone = false; const herds = S.createHerds({ land: W.land, places: W.places, rng: new S.Rng(11), groups: [3], where: [{ x: 0, z: 20 }], say: (w: string) => { if (w === 'flee') gone = true } }), man = { x: 0, z: -50, pace, low, louder: 1 }; for (let i = 0; i < 60 * 70 && !gone && man.z < 18; i++) { man.z += speed * D; herds.step(D, man, { x: 0, z: -1, wind: 0.6 }) } return 20 - man.z }
    const runs = near(3, 0, 3.9), walks = near(2, 0, 1.55), low = near(1, 1, 0.95); expect(runs).toBeGreaterThan(30); expect(runs).toBeGreaterThan(walks); expect(walks).toBeGreaterThan(low); expect(low).toBeLessThan(28)
  }, 30_000)
})

describe('the shot', () => {
  const clear = () => ({ x: 0, z: 20 })
  test('lungs, neck, body and legs are different places, and beside it is nothing', () => {
    const c = clear(), m = target(c.x, c.z), y = W.land.height(c.x, c.z), hit = (up: number, on: number) => S.meets(W.land, m, new S.THREE.Vector3(c.x + 9, y + up, c.z + on), new S.THREE.Vector3(-1, 0, 0))?.zone ?? null
    expect(hit(0.95, 0.42)).toBe('lungs'); expect(hit(0.95, -0.45)).toBe('body'); expect(hit(1.35, 0.78)).toBe('neck'); expect(hit(0.35, 0.52)).toBe('leg'); expect(hit(2.4, 0)).toBeNull(); expect(hit(0.95, 2.4)).toBeNull()
  })
  test('the bullet drops: at the distance it was sighted in it is on the line, far away below it', () => {
    const at = (metres: number) => { let low = 0; const flat = { height: () => -99, trunk: (_a: any, b: any) => (b.z >= metres ? metres - _a.z : Infinity) }, s = S.createShots({ land: flat, herds: { all: [] }, miss: (_w: string, p: any) => { low = p.y } }); s.fire(new S.THREE.Vector3(), new S.THREE.Vector3(0, 0, 1)); for (let i = 0; i < 60 && s.flying.length; i++) s.step(D); return low }
    expect(Math.abs(at(S.TUNE.RIFLE.zero))).toBeLessThan(0.02); expect(at(200)).toBeLessThan(-0.12); expect(at(200)).toBeGreaterThan(-0.4)
  })
  test('a hit makes the herd run, it lies down, and going to it pays the rest once', () => {
    const { h } = whole(3); const lies = heard(h, 'lies'), taken = heard(h, 'taken'); expect(lies.length).toBeGreaterThan(0); expect(taken.length).toBeGreaterThan(0); expect(taken.length).toBeLessThanOrEqual(lies.length)
    for (const m of h.run.taken) expect(m.at.act).toBe('fall'); const paid = h.run.herds.all.reduce((n: number, m: any) => n + (m.paid === 3 ? m.worth.worth * (1 + S.TUNE.PAY.home) : m.paid === 2 ? m.worth.worth : m.paid === 1 ? m.worth.worth * 0.6 : 0), 0); expect(Math.abs(paid - h.ctx.run.score)).toBeLessThan(6)
  }, 30_000)
  test('a clean, close and unnoticed shot is worth most', () => {
    const w = (o: any) => S.worthOf({ zone: 'lungs', far: 50, q: 0.5, alarm: 0, chain: 0, level: 1, ...o }).worth; expect(w({})).toBeGreaterThan(w({ zone: 'neck' })); expect(w({ zone: 'body' })).toBeGreaterThan(w({ zone: 'leg' })); expect(w({ far: 15 })).toBeGreaterThan(w({})); expect(w({ far: 120 })).toBeGreaterThan(w({})); expect(w({})).toBeGreaterThan(w({ alarm: 0.8 })); expect(w({ level: 2 })).toBeGreaterThan(w({ level: 0 }))
  })
})

describe('carrying', () => {
  /** A stag that lies 1.6 m before him and is taken already, at x, z. */
  const lying = (x: number, z: number, more: any = {}) => {
    const h = S.hunt({ seed: 1, ...more }), m = h.man, b = h.run.herds.all[0], go = (n: number, k: any = {}) => { for (let i = 0; i < n; i++) h.step(k) }, until = (what: () => boolean, n = 60 * 20, k: any = {}) => { for (let i = 0; i < n && !what(); i++) h.step(k); return what() }
    h.run.herds.strike(b, 'neck', x, z - 30, { x, z }); b.worth = { worth: 1000, words: [], far: 40 }; b.paid = 1; go(60 * 9); for (const q of h.run.herds.all) if (q !== b) q.at.x += 500; b.at.x = x; b.at.z = z; b.at.yaw = Math.PI / 2; b.back = 1; m.x = x; m.z = z - 1.6; m.yaw = m.way = m.face = 0; m.v = 0; go(2); return { h, m, b, go, until }
  }
  test('E goes to it, lifts it, lays it down again and lifts it once more; under the load he is slow, cannot run, crouch or shoot', () => {
    const { h, m, b, go, until } = lying(0, 12); expect(h.run.can()).toBe('take'); h.step({ use: true }); expect(until(() => h.run.can() === 'lift')).toBe(true); expect(h.run.taken).toHaveLength(1); h.step({ use: true }); expect(until(() => m.load === b && !m.beside)).toBe(true)
    go(180, { y: 1, run: true }); expect(m.v).toBeLessThan(S.TUNE.KIND[b.kind].load + 0.05); expect(m.v).toBeGreaterThan(1); go(60, { aim: true, crouch: true, y: 1 }); expect(m.up).toBe(0); expect(m.low).toBeLessThan(0.1); h.step({ aim: true, fire: true }); expect(heard(h, 'shot')).toHaveLength(0); expect(b.at.x).toBe(m.x)
    const score = h.ctx.run.score; expect(h.run.can()).toBe('lay'); h.step({ use: true }); expect(until(() => !m.load && !m.beside)).toBe(true); expect(h.ctx.run.score).toBe(score); const far = Math.hypot(b.at.x - m.x, b.at.z - m.z); expect(far).toBeGreaterThan(0.6); expect(far).toBeLessThan(1.4)
    expect(until(() => h.run.can() === 'lift', 200)).toBe(true); h.step({ use: true }); expect(until(() => m.load === b && !m.beside)).toBe(true); expect(heard(h, 'taken')).toHaveLength(1)
  }, 30_000)
  test('in the camp it pays half of its worth once more, lies on its place and stays there', () => {
    const { h, m, b, until, go } = lying(S.CAMP.x + 5, S.CAMP.z + 9); h.step({ use: true }); until(() => h.run.can() === 'lift'); h.step({ use: true }); until(() => !!m.load && !m.beside); const score = h.ctx.run.score
    const walk = () => { m.yaw = Math.atan2(S.CAMP.x - m.x, S.CAMP.z - m.z); return h.run.can() === 'home' }; expect(until(walk, 60 * 30, { y: 1 })).toBe(true); h.step({ use: true }); expect(until(() => !m.load && !m.beside)).toBe(true)
    expect(h.ctx.run.score - score).toBe(1000 * S.TUNE.PAY.home); const p = S.placeOf(0); expect(b.at.x).toBe(p.x); expect(b.at.z).toBe(p.z); expect(h.run.can()).toBe(''); go(120, { y: 1 }); expect(h.ctx.run.score - score).toBe(500); expect(b.at.x).toBe(p.x)
  }, 30_000)
  test('with the last tag used the hunt goes on while he carries, and ends when he rests', () => {
    const { h, m, until, go } = lying(0, 12, { tags: 1 }); h.step({ use: true }); until(() => h.run.can() === 'lift'); expect(h.run.tags).toBe(0); h.step({ use: true }); until(() => !!m.load && !m.beside); go(60 * 15); expect(h.run.state).toBe('hunt'); h.step({ use: true }); until(() => !m.load && !m.beside); go(60 * 5); expect(h.run.state).toBe('hunt'); go(60 * 6); expect(h.run.state).not.toBe('hunt')
  }, 30_000)
  test('all places of the camp are free, and no two lie in one another', () => {
    for (let i = 0; i < 8; i++) { const p = S.placeOf(i); for (const k of [-1, 0, 1]) expect(W.land.near(p.x, p.z + k, 0.3), `place ${i}`).toEqual([]); expect(W.land.near(p.stand.x, p.stand.z, 0.45)).toEqual([]); for (const o of S.SOLID) expect(Math.hypot(o.x - p.stand.x, o.z - p.stand.z)).toBeGreaterThan(o.r + 0.3); for (let j = 0; j < i; j++) { const q = S.placeOf(j); expect(Math.abs(p.x - q.x) > 1 || Math.abs(p.z - q.z) > 2.5).toBe(true) } }
  })
})

describe('hinds and young ones', () => {
  const herd = (seed: number, say: any = () => {}) => S.createHerds({ land: W.land, places: W.places, rng: new S.Rng(seed), groups: [S.family(3)], where: [{ x: 0, z: 20 }], say })
  test('a family is hinds with young and one stag; the leading hind looks up most, a young one stays with its mother', () => {
    const up = { leads: 0, hind: 0, calf: 0, red: 0 } as any, n = { ...up }; let far = 0, k = 0
    for (const seed of [1, 2, 3, 4]) { const h = herd(seed); expect(h.all.map((m: any) => m.kind)).toEqual(['hind', 'hind', 'hind', 'calf', 'red']); for (let i = 0; i < 60 * 180; i++) { h.step(1 / 60, null, null); for (const m of h.all) { const w = m.leads ? 'leads' : m.kind; n[w]++; if (m.at.act === 'alert') up[w]++; if (m.mother && i > 600) { far += Math.hypot(m.at.x - m.mother.at.x, m.at.z - m.mother.at.z); k++ } } } }
    for (const w of ['hind', 'calf', 'red']) expect(up.leads / n.leads, w).toBeGreaterThan(1.6 * up[w] / n[w]); expect(far / k).toBeLessThan(6)
  }, 30_000)
  test('she leaves first, the stag last; when she is gone the next hind leads', () => {
    let first = '', last = ''; const h = herd(5), lead = h.all[0]; h.step(1 / 60, null, null); h.flee(h.list[0], 0, 0, 'saw'); const gone = new Set(); for (let i = 0; i < 120; i++) { h.step(1 / 60, null, null); for (const m of h.all) if (m.state === 'runs' && !gone.has(m)) { gone.add(m); first ||= m.leads ? 'leads' : m.kind; last = m.kind } } expect(first).toBe('leads'); expect(last).toBe('red')
    h.strike(lead, 'neck', 0, 0); for (let i = 0; i < 10; i++) h.step(1 / 60, null, null); expect(h.all[1].leads).toBe(true)
  })
  test('sizes and points: a hind is worth less than any stag, a young one nothing', () => {
    const h = herd(2), of = (k: string) => h.all.find((m: any) => m.kind === k); expect(of('hind').size).toBeLessThan(of('red').size); expect(of('calf').size).toBeLessThan(of('hind').size * 0.85)
    const w = { zone: 'lungs', far: 50, alarm: 0, chain: 0, level: 1 }; expect(S.worthOf({ ...w, kind: 'hind', q: 1 }).worth).toBeLessThan(S.worthOf({ ...w, kind: 'red', q: 0 }).worth * 0.75); expect(S.worthOf({ ...w, kind: 'calf', q: 1 }).worth).toBe(0)
    // Over the back of a young one the shot goes that would strike a stag.
    const at = (k: string, y: number) => S.meets(W.land, { ...target(0, 20), kind: k, size: S.TUNE.KIND[k].size }, new S.THREE.Vector3(30, W.land.height(0, 20) + y, 20.4), new S.THREE.Vector3(-1, 0, 0)); expect(at('red', 1.05)).not.toBe(null); expect(at('calf', 1.05)).toBe(null); expect(at('calf', 0.6)?.zone).toBe('lungs')
  })
})

describe('the long views', () => {
  const RIDES = [[11, -37, 80, 19], [11, -37, -83, -41], [-56, -24, -66, 64], [58, -64, 80, 54], [22, 86, -66, 64]]
  test('along every ride a stag at the other end is free to see, standing and on the knee, and a calm shot hits it', () => {
    for (const [ax, az, bx, bz] of RIDES as [number, number, number, number][]) {
      const far = Math.hypot(bx - ax, bz - az), name = `${ax} ${az} to ${bx} ${bz}`; expect(far).toBeGreaterThan(80); for (const e of [S.TUNE.EYE.stand, S.TUNE.EYE.knee]) expect(S.sees(W.land, ax, e, az, bx, 0.9, bz), name).toBe(true)
      const m = target(bx, bz), y = W.land.height(ax, az) + S.TUNE.EYE.knee, struck: any[] = []; m.at.yaw = Math.atan2(bx - ax, bz - az) + Math.PI / 2; const tx = bx + Math.sin(m.at.yaw) * 0.42, tz = bz + Math.cos(m.at.yaw) * 0.42
      const s = S.createShots({ land: W.land, herds: { all: [m] }, hit: (_m: any, zone: string, d: number) => struck.push([zone, d]), miss: () => struck.push(['miss']) }), from = new S.THREE.Vector3(ax, y, az); s.fire(from, new S.THREE.Vector3(tx, W.land.height(tx, tz) + 1.02, tz).sub(from).normalize()); for (let i = 0; i < 60 && !struck.length; i++) s.step(D)
      expect(struck[0]?.[0], name).toBe('lungs'); expect(struck[0][1]).toBeGreaterThan(80); expect(S.worthOf({ zone: 'lungs', far, q: 0.5, alarm: 0, chain: 0, level: 1 }).words).toContain('Long shot')
    }
  })
  test('the thick wood stays: in two of three directions nothing is free to see at 60 m', () => {
    let free = 0, n = 0; const rng = new S.Rng(5); for (let i = 0; i < 3000; i++) { const a = rng.range(-3.14, 3.14), x = rng.range(-70, 70), z = rng.range(-70, 70); n++; if (S.sees(W.land, x, 1.6, z, x + Math.sin(a) * 60, 1, z + Math.cos(a) * 60)) free++ } expect(free / n).toBeLessThan(0.36)
  })
  test('a struck stag never lies where nobody can go to it', () => {
    let n = 0; for (const [x, z] of [[-83, -41], [80, 54], [-66, 64], [22, 86]] as [number, number][]) for (const seed of [1, 2, 3]) { const herds = S.createHerds({ land: W.land, places: W.places, rng: new S.Rng(seed), groups: [3], where: [{ x, z }] }); for (const [i, zone] of ['lungs', 'body', 'leg'].entries()) herds.strike(herds.all[i], zone, x * 0.6, z * 0.6); for (let i = 0; i < 60 * 40; i++) herds.step(D, null, { x: 0, z: 1, wind: 0.5 }); for (const m of herds.all) { n++; expect(m.hit.lies).toBe(true); expect(Math.hypot(m.at.x, m.at.z), `${x} ${z} ${seed} ${m.hit.zone}`).toBeLessThan(S.TUNE.LAND.radius - S.TUNE.LAND.soft) } } expect(n).toBe(36)
  }, 30_000)
})

describe('the herds', () => {
  test('they move with weight, stay out of the trunks and on the land', () => {
    let inside = 0, all = 0, jump = 0, acc = 0
    for (const seed of [1, 2]) { const { run, step } = S.hunt({ seed }), old = run.herds.all.map((m: any) => ({ ...m.at })); for (let i = 0; i < 60 * 200; i++) { step(); if (i % 2400 === 600) { const h = run.herds.list[i % 3]; run.herds.flee(h, h.x + 30, h.z, 'shot') } run.herds.all.forEach((m: any, k: number) => { const a = old[k], b = m.at; all++; if (W.land.near(b.x, b.z, 0.15).length) inside++; jump = Math.max(jump, Math.hypot(b.x - a.x, b.z - a.z)); acc = Math.max(acc, Math.abs(b.speed - a.speed) / D); Object.assign(a, b) }) } }
    expect(inside / all).toBeLessThan(0.002); expect(jump).toBeLessThan(0.3); expect(acc).toBeLessThan(8)
  }, 60_000)
  test('nobody can shoot without tags, and the hunt ends when all are filled', () => {
    const { h } = whole(3); if (h.run.tags <= 0) expect(heard(h, 'over')).toHaveLength(1); expect(h.run.tags).toBeGreaterThanOrEqual(0); expect(heard(h, 'hit').length).toBeLessThanOrEqual(3)
  }, 30_000)
})

describe('the fox', () => {
  test('it lives alone, far from where he comes in, and is on its way most of the time', () => {
    let way = 0; for (let seed = 1; seed <= 12; seed++) {
      const h = S.hunt({ seed, groups: [S.family(3), 2, ['boar'], ['fox']] }), f = h.run.herds.all.filter((m: any) => m.kind === 'fox'); expect(f).toHaveLength(1); expect(f[0].herd.members).toHaveLength(1); expect(Math.hypot(f[0].at.x - h.man.x, f[0].at.z - h.man.z)).toBeGreaterThan(40)
      for (let i = 0; i < 60 * 60; i++) h.step({}); way += f[0].at.way
    } expect(way / 12).toBeGreaterThan(35)
  }, 60_000)
  test('it notices him sooner than a stag and does not turn on him', () => {
    /** Steps he may come nearer, upright, before it runs. */
    const near = (kind: string, seed: number) => { const h = S.hunt({ seed, groups: [[kind]] }), b = h.run.herds.all[0], m = h.man; for (let i = 0; i < 60 * 90 && !(h.run.herds.list[0].runs > 0); i++) { m.yaw = Math.atan2(b.at.x - m.x, b.at.z - m.z); h.step({ y: 1 }) } return Math.hypot(b.at.x - m.x, b.at.z - m.z) }
    let fox = 0, stag = 0; for (let seed = 1; seed <= 16; seed++) { fox += near('fox', seed); stag += near('red', seed) } expect(fox).toBeGreaterThan(stag * 0.9)
    for (let seed = 1; seed < 20; seed++) { const h = S.hunt({ seed, groups: [['fox']] }), f = h.run.herds.all[0]; h.run.herds.strike(f, 'body', f.at.x + 8, f.at.z); expect(f.hit.anger).toBeNull() }
  }, 60_000)
  test('a bullet has to meet a much smaller mark, and it is worth less than a good stag', () => {
    const at = (k: string, y: number, on: number) => S.meets(W.land, { ...target(0, 20), kind: k, size: S.TUNE.KIND[k].size }, new S.THREE.Vector3(30, W.land.height(0, 20) + y, 20 + on), new S.THREE.Vector3(-1, 0, 0)); expect(at('fox', 0.3, 0.09)?.zone).toBe('lungs'); expect(at('fox', 0.95, 0.09)).toBeNull(); expect(at('fox', 0.3, 0.6)).toBeNull(); expect(at('red', 0.95, 0.4)).not.toBeNull()
  })
})

describe('a wild boar that is hit', () => {
  /** A boar d metres before him that is hit and turns. hands: what he does while it comes near. */
  function charge(seed: number, hands: (near: number) => any, more: any = {}) {
    const h = S.hunt({ seed, groups: [['boar']], ...more }), m = h.man, b = h.run.herds.all[0], a = seed * 0.7, d = 12 + (seed % 6) * 6, p = W.places.spot(b.at.x + Math.sin(a) * d, b.at.z + Math.cos(a) * d); m.x = p.x; m.z = p.z; m.yaw = m.face = m.way = a + Math.PI
    h.run.herds.strike(b, 'body', m.x, m.z); b.worth = { worth: 800, words: [] }; b.hit.anger = { t: 0, comes: false }; let end = ''
    for (let t = 0; t < 60 * 25 && !end; t++) { const near = Math.hypot(b.at.x - m.x, b.at.z - m.z), comes = b.hit.anger?.comes, off = Math.atan2(b.at.x - m.x, b.at.z - m.z) - m.yaw; h.step({ yaw: comes ? 0 : Math.atan2(Math.sin(off), Math.cos(off)) * 0.1, ...(comes ? hands(near) : {}) }); end = heard(h, 'rams')[0]?.[0] ?? heard(h, 'past')[0]?.[0] ?? '' }
    return { h, b, m, end }
  }
  test('it says so long before it comes, never comes without that, and a run to the side gets him out of its way', () => {
    let stands = 0, steps = 0; for (let seed = 1; seed <= 40; seed++) {
      const a = charge(seed, () => ({})), told = heard(a.h, 'turns')[0], comes = heard(a.h, 'charges')[0]; expect(told, `seed ${seed}`).toBeTruthy(); expect(comes[1] - told[1]).toBeGreaterThan(S.TUNE.BOAR.warns - 0.1); expect(a.end).not.toBe(''); expect(heard(a.h, 'charges').length).toBe(1)
      if (a.end === 'rams') stands++; if (charge(seed, (near) => (near < 8 ? { x: 1, run: true } : {})).end === 'rams') steps++
    } expect(stands).toBeGreaterThan(20); expect(steps).toBeLessThan(10)
  }, 60_000)
  test('knocked down he gets up again, has lost nothing but time, and the boar comes no second time and lies down', () => {
    let n = 0; for (let seed = 1; seed <= 40 && n < 6; seed++) {
      const { h, b, m, end } = charge(seed, () => ({})); if (end !== 'rams') continue; n++; const score = h.ctx.run.score, left = h.run.tags; let down = 0; while (m.fall) { h.step({ y: 1, aim: true, fire: true }); expect(m.scoped).toBe(false); down += D } expect(down).toBeGreaterThan(2); expect(down).toBeLessThan(5)
      expect(heard(h, 'shot').length).toBe(0); expect(h.run.state).toBe('hunt'); expect(h.run.tags).toBe(left); expect(h.ctx.run.score).toBeGreaterThanOrEqual(score); for (let i = 0; i < 60 * 20 && !b.hit.lies; i++) h.step({}); expect(b.hit.lies).toBe(true); expect(heard(h, 'rams').length).toBe(1); expect(heard(h, 'charges').length).toBe(1)
    } expect(n).toBe(6)
  }, 60_000)
  test('another shot stops it where it is and is worth more; into the leg it only gets slower', () => {
    const h = S.hunt({ seed: 3, groups: [['boar']] }), b = h.run.herds.all[0], H = h.run.herds; h.man.x = b.at.x; h.man.z = b.at.z - 20; H.strike(b, 'body', h.man.x, h.man.z); b.hit.anger = { t: 0, comes: false }; expect(H.stop(b, 'leg')).toBe(false); expect(b.hit.anger).toBeTruthy(); expect(H.stop(b, 'lungs')).toBe(true); for (let i = 0; i < 240; i++) h.step({}); expect(b.hit.lies).toBe(true); expect(heard(h, 'charges').length).toBe(0)
  })
  test('deer never turn on anybody', () => { for (let seed = 1; seed < 30; seed++) { const h = S.hunt({ seed }), d = h.run.herds.all[seed % 5]; h.run.herds.strike(d, 'body', d.at.x + 8, d.at.z); expect(d.hit.anger).toBeNull() } })
})
