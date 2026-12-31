import { beforeAll, describe, expect, test } from 'vitest'
import { stage } from './hunt-kit'

// The pack in a whole hunt: when it runs, how it ends, and that it takes nothing from the hunter but a few deer that run away.

let S: any, W: any
beforeAll(async () => { S = await stage(); W = S.wood() })
const D = 1 / 60, wood = (n: number) => [S.family(3), 2, S.family(3), ['boar'], ['fox'], ...(n ? [Array(n).fill('wolf')] : [])], count = (h: any, k: string) => h.heard.filter((e: any) => e[0] === k).length
/** Somebody who only stands at his way in, or the test player. each(h, i) after every step. */
function hunt(seed: number, { n = 4, bot = false, groups = wood(n), each = (_h: any, _i: number) => {} } = {}) { const h = S.hunt({ seed, groups }), b = bot && S.createBot({ land: W.land, places: W.places, skill: 0.8 }); for (let i = 0; i < 60 * 330 && h.run.state === 'hunt'; i++) { h.step(b ? b(h.run, D) : {}); each(h, i) } return h }

describe('the pack', () => {
  test('hunts, mostly in vain, kills once at the most, no young one and never the last deer, and nobody is paid for it', () => {
    let hunts = 0, kills = 0; for (let seed = 1; seed <= 30; seed++) {
      const h = hunt(seed), k = h.run.herds.all.filter((m: any) => m.wolves); hunts += count(h, 'hunts'); kills += k.length
      expect(k.length).toBe(count(h, 'kills')); expect(k.length).toBeLessThan(2); for (const m of k) { expect(['red', 'hind']).toContain(m.kind); expect(m.hit.lies).toBe(true) } expect(h.run.herds.alive().filter((m: any) => m.kind === 'red' || m.kind === 'hind').length).toBeGreaterThanOrEqual(S.TUNE.HUNT.leaves); expect(h.ctx.run.score).toBe(0); expect(h.run.pending).toBe(0); expect(h.run.tags).toBe(3); expect(h.run.time).toBeGreaterThanOrEqual(300)
    }
    expect(hunts).toBeGreaterThan(14); expect(kills).toBeGreaterThan(1); expect(kills).toBeLessThan(hunts * 0.5)
  }, 90_000)
  test('from none to six of them, and the same seed gives the same hunt to the last number', () => {
    for (const n of [0, 1, 2, 3, 5, 6]) { const h = hunt(3, { n, each: (q, i) => { if (i % 60 === 0) for (const m of q.run.herds.all) if (!Number.isFinite(m.at.x + m.at.z + m.at.yaw + m.at.speed)) throw new Error(`lost ${m.kind} ${i}`) } }); expect(h.run.herds.all.filter((m: any) => m.kind === 'wolf').length).toBe(n); if (n < 2) expect(count(h, 'kills')).toBe(0) }
    const print = () => { const p: string[] = [], h = hunt(9, { bot: true, each: (q, i) => { if (i % 300 === 0) p.push(q.run.herds.all.map((m: any) => [m.at.x, m.at.z, m.at.yaw, m.at.act, m.at.eaten ?? 0].join()).join()) } }); return p.join('\n') + h.heard.map((e: any) => `${e[0]} ${e[1]}`).join() + h.ctx.run.score }; expect(print()).toBe(print())
  }, 90_000)
  test('gets nothing from a wild boar: it turns to them, goes for one after the other, and they leave', () => {
    let bays = 0; for (let seed = 1; seed <= 16; seed++) {
      let min = 9, spin = 0, yaw = NaN, stood: any = null; const h = hunt(seed, { each: (q) => { const P = q.run.wolves, b = P.prey; if (P.state !== 'bay') { yaw = NaN; return } stood = b; if (yaw === yaw) spin = Math.max(spin, Math.abs(Math.atan2(Math.sin(b.at.yaw - yaw), Math.cos(b.at.yaw - yaw)))); yaw = b.at.yaw; for (const m of P.herd.members) if (!m.hit) min = Math.min(min, Math.hypot(m.at.x - b.at.x, m.at.z - b.at.z)) } })
      bays += count(h, 'bays'); if (!stood) continue; expect(stood.kind).toBe('boar'); expect(stood.hit).toBe(null); if (h.run.wolves.state !== 'bay') expect(stood.led ?? null).toBe(null); expect(min).toBeGreaterThan(0.85); expect(spin).toBeLessThan(0.09); expect(count(h, 'leaves')).toBeGreaterThan(count(h, 'bays') - 2); if (count(h, 'leaves')) expect(count(h, 'rushes')).toBeGreaterThan(2)
    }
    expect(bays).toBeGreaterThan(2)
    const b = until('bay'), p = b.run.wolves.prey; for (let i = 0; i < 240; i++) b.step({}); b.run.herds.shot(p.at.x + 40, p.at.z); expect(p.led).toBe(null); expect(b.run.wolves.herd.led).toBe(false); for (let i = 0; i < 300; i++) b.step({}); expect(p.hit).toBe(null); for (const m of b.run.wolves.herd.members) expect(Math.hypot(m.at.x - p.at.x, m.at.z - p.at.z)).toBeGreaterThan(12)
    const c = until('bay'), q = c.run.wolves.prey; for (let i = 0; i < 200; i++) c.step({}); c.run.herds.strike(q, 'neck', q.at.x + 30, q.at.z); expect(q.led).toBe(null); for (let i = 0; i < 60 * 25; i++) c.step({}); expect(q.hit.lies).toBe(true); expect(q.wolves).toBeUndefined()
  }, 120_000)
  test('leaves a small wood its deer', () => { for (let seed = 1; seed < 9; seed++) { const h = hunt(seed, { groups: [S.family(1), ['wolf', 'wolf', 'wolf', 'wolf']] }); expect(count(h, 'kills')).toBe(0) } }, 60_000)
  test('runs through no trunk, and never jumps from one place to another', () => {
    for (const seed of [2, 7, 12]) hunt(seed, { each: (h, i) => { const P = h.run.wolves; if (!P.herd.led) return; for (const m of P.herd.members) { const d = Math.hypot(m.at.x - m.old.x, m.at.z - m.old.z); expect(d, `${seed} ${i} ${P.state}`).toBeLessThan(0.32); if (i % 7 === 0) for (const k of W.land.near(m.at.x, m.at.z, 0)) expect(Math.hypot(W.land.trunks[k * 4] - m.at.x, W.land.trunks[k * 4 + 1] - m.at.z), `${seed} ${i} ${P.state}`).toBeGreaterThan(W.land.trunks[k * 4 + 2] - 0.35) } } })
  }, 60_000)
  /** A hunt up to the moment in which the pack is at this. */
  function until(state: string, from = 1, more: any = {}) { for (let seed = from; seed < from + 40; seed++) { const h = S.hunt({ seed, groups: wood(4), ...more }); for (let i = 0; i < 60 * 290; i++) { h.step({}); if (h.run.wolves.state === state) return h } } throw new Error(state) }
  test('a shot nearby drives it off: a deer that still stands runs on, one that lies stays', () => {
    const a = until('takes'), p = a.run.wolves.prey; for (let i = 0; i < 200 && a.run.wolves.held?.on < 0.5; i++) a.step({}); a.man.x = p.at.x + 40; a.man.z = p.at.z; expect(p.hit).toBe(null); a.run.herds.shot(p.at.x + 40, p.at.z); expect(a.run.wolves.state).toBe('rests'); expect(a.run.wolves.herd.led).toBe(false); expect(p.led).toBe(null); expect(p.at.pulled).toBe(0)
    const x = p.at.x, z = p.at.z, wolves = a.run.wolves.herd.members; for (let i = 0; i < 240; i++) a.step({}); expect(Math.hypot(p.at.x - x, p.at.z - z)).toBeGreaterThan(12); expect(p.hit).toBe(null); for (const m of wolves) { expect(m.at.grip).toBe(null); expect(Math.hypot(m.at.x - x, m.at.z - z)).toBeGreaterThan(12) }
    const b = until('feeds'), q = b.run.wolves.prey; b.run.herds.shot(q.at.x + 40, q.at.z); for (let i = 0; i < 300; i++) b.step({}); expect(q.hit.lies).toBe(true); expect(q.at.act).toBe('fall'); for (const m of b.run.wolves.herd.members) expect(Math.hypot(m.at.x - q.at.x, m.at.z - q.at.z)).toBeGreaterThan(20)
  }, 60_000)
  test('a wolf can be shot, the others run; a bullet frees the deer they hold, and it is his', () => {
    const h = until('goes'), m = h.run.wolves.herd.members[1]; h.run.herds.strike(m, 'lungs', m.at.x + 30, m.at.z); expect(h.run.wolves.herd.led).toBe(false); for (let i = 0; i < 60 * 9; i++) h.step({}); expect(m.hit.lies).toBe(true); expect(h.run.tags).toBe(2); for (const o of h.run.wolves.herd.members) if (o !== m) expect(Math.hypot(o.at.x - m.at.x, o.at.z - m.at.z)).toBeGreaterThan(20)
    const b = until('takes'), d = b.run.wolves.prey; b.run.herds.strike(d, 'neck', d.at.x + 30, d.at.z); expect(d.led).toBe(null); for (let i = 0; i < 240; i++) b.step({}); expect(d.hit.lies).toBe(true); expect(d.wolves).toBeUndefined(); expect(b.run.tags).toBe(2)
  }, 60_000)
  test('he cannot take what they killed, and it gets less only while he looks away', () => {
    const h = until('feeds', 1, { attacks: false }), d = h.run.wolves.prey, m = h.man; let last = 0, steps = 0; m.x = d.at.x - 12; m.z = d.at.z; for (const w of h.run.wolves.herd.members) w.alarm = 0
    const look = (away: number) => { m.yaw = Math.atan2(d.at.x - m.x, d.at.z - m.z) + away }; const fed = h.run.wolves
    // The meal itself, with somebody beside it whom they do not mind.
    S.TUNE.HUNT.heeds.feeds = 0; try { for (let i = 0; i < 60 * 40 && fed.state === 'feeds'; i++) { look(0); h.step({}); if (S.sees(W.land, m.x, 1.6, m.z, d.at.x, 0.7, d.at.z)) expect(d.at.eaten ?? 0).toBe(last); last = d.at.eaten ?? 0 } for (let i = 0; i < 60 * 25; i++) { look(Math.PI); h.step({}); if ((d.at.eaten ?? 0) !== last) { steps++; last = d.at.eaten } } } finally { S.TUNE.HUNT.heeds.feeds = 0.55 }
    expect(steps).toBeGreaterThan(1); m.x = d.at.x + 1; m.z = d.at.z + 1; h.step({}); expect(h.run.near).toBe(null); expect(h.run.can()).toBe('')
  }, 60_000)
})
