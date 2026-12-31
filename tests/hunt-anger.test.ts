import { beforeAll, describe, expect, test } from 'vitest'
import { stage } from './hunt-kit'

// Wolves that turn on the hunter: only for a reason, with a fair warning for everybody, once, one of them, and never worse than a fall.

let S: any, W: any
beforeAll(async () => { S = await stage(); W = S.wood() })
const wood = () => [S.family(3), 2, S.family(3), ['boar'], ['wolf', 'wolf', 'wolf', 'wolf']], T = (h: any, k: string) => h.heard.filter((e: any) => e[0] === k).map((e: any) => e[1])
/** The chances of a morning set to one, for as long as this takes. */
function sure<R>(f: () => R): R { const A = S.TUNE.ANGER, H = S.TUNE.HUNT, was = [A.returns, A.guards, H.wins]; A.returns = A.guards = H.wins = 1; try { return f() } finally { [A.returns, A.guards, H.wins] = was } }
const wolfOf = (h: any) => h.run.wolves.herd.members.find((m: any) => m.rage)
/** A dead hind on his shoulders. */
function loads(h: any) { const d = h.run.herds.all.find((q: any) => q.kind === 'hind' && !q.led); d.hit = { zone: 'neck', lies: true, trail: [], t: 9, at: { ...d.at } }; d.counted = d.taken = d.up = true; d.worth = { worth: 500, words: [], far: 30 }; d.paid = 2; h.run.taken.push(d); h.man.load = d; return d }
/** One attack after a shot at them. keys(h, wolf): what he does. Goes on for a while after it is over. */
function attack(seed: number, { start = (_h: any) => {}, keys = (_h: any, _w: any) => ({}) as any, after = 5 } = {}) {
  return sure(() => { const h = S.hunt({ seed, groups: wood() }), q = W.places.spots[seed % W.places.spots.length]; for (let i = 0; i < 600; i++) h.step({}); h.man.x = q.x * 0.8; h.man.z = q.z * 0.8; start(h); h.run.wolves.angers(); let left = -1; for (let i = 0; i < 60 * 95 && left; i++) { h.step(keys(h, wolfOf(h))); left--; if (left < 0 && ['rams', 'misses', 'scared', 'halts'].some((k) => T(h, k).length)) left = 60 * after } return h })
}
/** Several seeds of it, only those in which one really turned on him. */
const many = (n: number, o: any = {}) => Array.from({ length: n }, (_, i) => attack(i + 1, o)).filter((h) => T(h, 'growls').length)
const warned = (h: any) => { for (const [i, t] of T(h, 'springs').entries()) expect(t - T(h, 'growls')[i]).toBeGreaterThan(2.4) }

describe('wolves and the hunter', () => {
  test('they leave him alone who gives them no reason, and with the dial at 0 also him who shoots at them', () => {
    for (let seed = 1; seed <= 14; seed++) { const h = S.hunt({ seed, groups: wood() }); for (let i = 0; i < 60 * 290; i++) h.step({}); expect(T(h, 'growls').length).toBe(0) }
    sure(() => { for (let seed = 1; seed <= 5; seed++) { const h = S.hunt({ seed, groups: wood(), attacks: false }); for (let i = 0; i < 60 * 120; i++) { if (i % 1200 === 0) h.run.wolves.angers(); h.step({}) } expect(T(h, 'growls').length).toBe(0) } })
  }, 90_000)
  test('one who only stands there is warned and knocked down, and the hunt goes on', () => {
    const all = many(9, { after: 8 }); expect(all.length).toBeGreaterThan(5); let down = 0
    for (const h of all) { warned(h); expect(T(h, 'springs').length).toBe(1); if (!T(h, 'rams').length) continue; down++; expect(T(h, 'rams')[0] - T(h, 'springs')[0]).toBeGreaterThan(1.8); expect(h.man.fall).toBe(null); expect(h.run.state).toBe('hunt'); expect(h.run.tags).toBe(3); expect(h.ctx.run.score).toBe(0); for (const m of h.run.wolves.herd.members) { expect(m.rage ?? null).toBe(null); expect(Math.hypot(m.at.x - h.man.x, m.at.z - h.man.z)).toBeGreaterThan(18) } }
    expect(down).toBeGreaterThan(all.length * 0.7)
  }, 60_000)
  test('it holds him down for about a second, he shoves it off, it looks back, and the fall takes as long as any other', () => {
    let seen = 0; for (let seed = 1; seed <= 7; seed++) { let who: any = null, over = 0, back = 0, off = 0, down = 0; const h = attack(seed, { after: 9, keys: (q: any, w: any) => { who ??= w?.rage.comes ? w : null; if (q.man.fall) down++; const u = who?.at.maul; if (u?.how === 1) { const d = Math.hypot(who.at.x - q.man.x, who.at.z - q.man.z); if (u.free < 0) over++; else { off = Math.max(off, d); const a = Math.atan2(q.man.x - who.at.x, q.man.z - who.at.z) - who.at.yaw; if (d > 3 && Math.cos(a) > 0.2) back++ } } return {} } })
      if (!T(h, 'rams').length) continue; seen++; expect(T(h, 'shoves').length).toBe(1); const held = T(h, 'shoves')[0] - T(h, 'rams')[0]; expect(held).toBeGreaterThan(0.8); expect(held).toBeLessThan(1.5); expect(over).toBeGreaterThan(40); expect(off).toBeGreaterThan(3); expect(back).toBeGreaterThan(20); expect(Math.abs(down / 60 - S.TUNE.FALL.up)).toBeLessThan(0.1); expect(who.at.maul ?? null).toBe(null) }
    expect(seen).toBeGreaterThan(3)
  }, 60_000)
  test('one who aims is warned too: he can shoot it, drive them off, or let the rifle sink and step aside', () => {
    const aim = (up: number, when: number) => (h: any, w: any) => { const m = h.man; if (!w) return { aim: true }; const s = w.at, l = m.line(m.t), a = Math.atan2(s.x - m.eye.x, s.z - m.eye.z) - l.yaw; return { aim: true, yaw: Math.atan2(Math.sin(a), Math.cos(a)) * 0.1, pitch: (Math.atan2(W.land.height(s.x, s.z) + up - m.eye.y, Math.hypot(s.x - m.x, s.z - m.z)) - l.pitch) * 0.1, fire: w.rage.t > when && m.scoped } }
    let stopped = 0; for (const h of many(7, { keys: aim(0.55, 1.7) })) { expect(T(h, 'springs').length).toBe(0); if (T(h, 'halts').length) { stopped++; const m = h.run.wolves.herd.members.find((q: any) => q.hit); expect(m.worth.words).toContain('Stopped its charge'); expect(h.run.tags + (m.hit.lies ? 1 : 0)).toBe(3) } else expect(T(h, 'scared').length).toBe(1) } expect(stopped).toBeGreaterThan(2)
    for (const h of many(5, { keys: aim(4, 1.7) })) { expect(T(h, 'scared').length).toBe(1); expect(T(h, 'rams').length).toBe(0); expect(h.run.wolves.herd.members.some((q: any) => q.hit)).toBe(false) }
    let past = 0; const all = many(9, { keys: (_h: any, w: any) => (w?.rage.comes ? { x: 1, run: true } : { aim: true }) }); for (const h of all) { warned(h); past += T(h, 'misses').length } expect(past).toBeGreaterThan(all.length * 0.6)
  }, 90_000)
  test('one who carries an animal is warned, can step aside with it, and drops it when he does not', () => {
    const all = many(9, { start: loads, keys: (_h: any, w: any) => (w?.rage.comes ? { x: 1 } : {}) }); let past = 0; for (const h of all) { warned(h); if (T(h, 'misses').length) { past++; expect(h.man.load).not.toBe(null) } } expect(past).toBeGreaterThan(all.length * 0.6)
    for (const h of many(5, { start: loads })) if (T(h, 'rams').length) { const d = h.run.taken[0]; expect(h.man.load).toBe(null); expect(d.up).toBe(false); expect(Math.hypot(d.at.x - h.man.x, d.at.z - h.man.z)).toBeLessThan(4) }
  }, 60_000)
  test('never two at once, never through him or a trunk, no jump, and at least forty seconds of quiet', () => {
    for (const seed of [2, 5, 9]) sure(() => { const h = S.hunt({ seed, groups: wood(), minutes: 8 }); for (let i = 0; i < 60 * 470; i++) {
      if (i > 600 && i % 300 === 0) h.run.wolves.angers(); h.step({}); const P = h.run.wolves; if (P.state !== 'angry') continue; expect(P.herd.members.filter((m: any) => m.rage).length).toBeLessThan(2)
      for (const m of P.herd.members) { expect(Math.hypot(m.at.x - m.old.x, m.at.z - m.old.z), `${seed} ${i}`).toBeLessThan(0.26); if (m.at.maul?.how !== 1) expect(Math.hypot(m.at.x - h.man.x, m.at.z - h.man.z), `${seed} ${i}`).toBeGreaterThan(0.3); if (i % 5 === 0) for (const k of W.land.near(m.at.x, m.at.z, 0)) expect(Math.hypot(W.land.trunks[k * 4] - m.at.x, W.land.trunks[k * 4 + 1] - m.at.z)).toBeGreaterThan(W.land.trunks[k * 4 + 2] - 0.35) }
    } const g = T(h, 'growls'); expect(g.length).toBeGreaterThan(0); expect(g.length).toBeLessThan(4); for (let i = 1; i < g.length; i++) expect(g[i] - g[i - 1]).toBeGreaterThan(40) })
  }, 90_000)
  test('they guard their food: who comes near is warned, who walks away is left alone', () => {
    let met = 0, left = 0; for (let seed = 1; seed <= 9; seed++) sure(() => {
      const h = S.hunt({ seed, groups: wood() }), P = h.run.wolves; for (let i = 0; i < 60 * 270 && P.state !== 'feeds'; i++) h.step({}); if (P.state !== 'feeds') return; for (let i = 0; i < 400; i++) h.step({}); if (P.state !== 'feeds') return
      const p = P.prey.at, q = W.places.spot(p.x + 17, p.z), m = h.man; m.x = q.x; m.z = q.z; m.yaw = Math.atan2(p.x - m.x, p.z - m.z); for (let i = 0; i < 60 * 20; i++) { const g = T(h, 'growls').length; if (g) m.yaw = Math.atan2(m.x - p.x, m.z - p.z); h.step({ y: 1 }) } if (!T(h, 'growls').length) return; met++; left += T(h, 'lets').length; expect(T(h, 'springs').length).toBe(0); expect(P.state).not.toBe('angry')
    }); expect(met).toBeGreaterThan(3); expect(left).toBe(met)
  }, 90_000)
  test('something heavy throws him further, and it costs him no more time', () => {
    const flies = (how: any) => { const h = S.hunt({ seed: 3, groups: [] }), m = h.man, q = W.places.spots[0]; m.x = q.x * 0.8; m.z = q.z * 0.8; for (let i = 0; i < 30; i++) h.step({}); const x = m.x, z = m.z; m.knock(m.face + Math.PI, how); let n = 0; while (m.fall && n < 600) { h.step({ y: 1, run: true }); n++ } return [Math.hypot(m.x - x, m.z - z), n] }
    const soft = flies(undefined), hard = flies(S.TUNE.THROWS.bear); expect(soft[0]).toBeLessThan(0.8); expect(hard[0]).toBeGreaterThan(1.6); expect(hard[0]).toBeLessThan(3.5); expect(hard[1]).toBe(soft[1])
  }, 30_000)
  test('in the camp nothing happens to him', () => { for (let seed = 1; seed <= 6; seed++) { const h = attack(seed, { start: (q: any) => { q.man.x = S.CAMP.x; q.man.z = S.CAMP.z } }); expect(T(h, 'springs').length).toBe(0) } }, 60_000)
  test('and shooting at them so that they come never pays more than stalking', () => {
    const at = (kind: string, more: any = {}) => S.worthOf({ kind, zone: 'lungs', far: 14, q: 0.5, alarm: 0, chain: 2, level: 1, ...more }).worth, all = many(7, { keys: (_h: any, w: any) => ({ aim: !!w }) }), h = all[0], m = h.run.wolves.herd.members.find((q: any) => !q.hit)
    m.hit = { zone: 'lungs' }; m.worth = { worth: at('wolf'), words: ['Very close'], far: 14 }; h.run.points.stopped(m); expect(m.worth.worth).toBeLessThan(at('hind', { far: 60, alarm: 1, chain: 0 }) * 1.2); expect(m.worth.worth).toBeLessThan(at('wolf') * 0.5)
  }, 30_000)
})
