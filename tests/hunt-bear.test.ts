import { beforeAll, describe, expect, test } from 'vitest'
import { stage } from './hunt-kit'

// The brown bear: lives alone and far away, gives way at first, warns three times before it comes, never kills, and cannot be carried.

let S: any, W: any
beforeAll(async () => { S = await stage(); W = S.wood() })
const wood = (n = 1) => [S.family(3), 2, S.family(3), ['boar'], ['fox'], ['wolf', 'wolf', 'wolf', 'wolf'], ...Array.from({ length: n }, () => ['bear'])]
const T = (h: any, k: string, kind = 'bear') => h.heard.filter((e: any) => e[0] === k && (e[2]?.kind ?? kind) === kind).map((e: any) => e[1])
const bearOf = (h: any) => h.run.herds.all.find((m: any) => m.kind === 'bear'), far = (a: any, b: any) => Math.hypot(a.x - b.x, a.z - b.z)
/** He turns up beside it: it notices him from so many metres. keys(h, bear): what he does. */
function meet(seed: number, { d = 17, keys = (_h: any, _b: any) => ({}) as any, attacks = true, shy = 0, after = 5, most = 60 } = {}) {
  const h = S.hunt({ seed, groups: wood(), attacks }), b = bearOf(h); for (let i = 0; i < 300; i++) h.step({}); b.herd.pack.shy = shy
  const w = seed * 1.7, q = W.places.spot(b.at.x + Math.sin(w) * d, b.at.z + Math.cos(w) * d); h.man.x = q.x; h.man.z = q.z; h.man.yaw = h.man.face = Math.atan2(b.at.x - q.x, b.at.z - q.z); b.alarm = 1.04; b.why = 'sight'; b.herd.runs = 0
  let left = -1; for (let i = 0; i < 60 * most && left; i++) { if (i < 13) b.alarm = 1.04; h.step(keys(h, b)); left--; if (left < 0 && ['rams', 'misses', 'scared', 'lets', 'halts', 'flee'].some((k) => T(h, k).length)) left = 60 * after } return { h, b }
}
const many = (n: number, o: any = {}) => Array.from({ length: n }, (_, i) => meet(i + 1, o)), stood = (l: any[]) => l.filter(({ h }) => T(h, 'rears').length)
const warned = (h: any) => { const up = T(h, 'rears'), run = T(h, 'springs'), last = T(h, 'holds'); for (const [i, t] of run.entries()) { expect(t - up[i]).toBeGreaterThan(6); expect(t - last[i]).toBeGreaterThan(2.4) } }

describe('the brown bear', () => {
  test('lives far from the camp and from the wolves, goes about by itself, and gives way to whoever stays away', () => {
    const acts = new Set<string>(); let tall = 0, close = 99, wolf = 99, moved = 0
    for (let seed = 1; seed <= 8; seed++) { const h = S.hunt({ seed, groups: wood(1 + (seed % 2)) }), all = h.run.herds.all.filter((m: any) => m.kind === 'bear'); expect(all.length).toBe(1 + (seed % 2)); for (const b of all) { expect(far(b.at, S.TUNE.LAND.start)).toBeGreaterThan(66); expect(far(b.at, S.CAMP)).toBeGreaterThan(55) }
      for (let i = 0; i < 60 * 150; i++) { h.step({}); for (const b of all) { const s = b.at; acts.add(s.act); tall = Math.max(tall, s.tall); moved = Math.max(moved, Math.hypot(s.x - b.old.x, s.z - b.old.z)); close = Math.min(close, far(s, S.CAMP)); expect(!(s.tall > 0.02 && s.speed > 0.25), `${seed} ${i} up and walking`).toBe(true); if (i % 20 === 0) for (const w of h.run.wolves.herd.members) wolf = Math.min(wolf, far(w.at, s)) } }
      expect(T(h, 'rears').length + T(h, 'springs').length).toBe(0) }
    if (process.env.SAY) console.log([...acts].join(' '), 'tall', tall, 'camp', close.toFixed(0), 'wolf', wolf.toFixed(1), 'step', moved.toFixed(3)); for (const a of ['walk', 'graze', 'sniff', 'dig', 'alert']) expect(acts).toContain(a); expect(tall).toBe(1); expect(close).toBeGreaterThan(38)
  }, 90_000)
  test('whoever stands there is warned three times, knocked down once, and the hunt goes on', () => {
    const all = stood(many(12)); expect(all.length).toBeGreaterThan(9); let down = 0; if (process.env.SAY) for (const { h } of all) console.log(h.heard.filter((e: any) => e[2]?.kind === 'bear' && e[0] !== 'huffs').map((e: any) => e[0] + ' ' + e[1].toFixed(1)).join(', '))
    for (const { h, b } of all) { warned(h); expect(T(h, 'springs').length).toBeLessThan(2); if (!T(h, 'rams').length) continue; down++; expect(T(h, 'rams')[0] - T(h, 'springs')[0]).toBeGreaterThan(1); expect(T(h, 'swats').length).toBe(2); expect(h.man.fall).toBe(null); expect(h.run.state).toBe('hunt'); expect(h.run.tags).toBe(3); expect(h.ctx.run.score).toBe(0); expect(b.rage).toBe(null); expect(far(b.at, h.man)).toBeGreaterThan(18) } expect(down).toBeGreaterThan(all.length * 0.6)
  }, 60_000)
  test('the false charge ends about six metres before him, and never closer than five', () => { for (const { h, b } of stood(many(12, { keys: (h: any, b: any) => { if (b.rage?.stage === 'holds' && b.held === undefined) b.held = far(b.at, h.man); return {} } }))) if (T(h, 'holds').length && far(b.at, h.man) < 1e3) { expect(b.held).toBeGreaterThan(5) } }, 60_000)
  test('who walks back is let go, also without running, and so is who stands in the camp', () => {
    const back = (h: any, b: any) => (b.rage ? { y: -1 } : {}), all = stood(many(12, { keys: back })); let let_ = 0; for (const { h } of all) { if (T(h, 'lets').length) { let_++; expect(T(h, 'springs').length).toBe(0) } } expect(let_).toBeGreaterThan(all.length * 0.8)
    const late = stood(many(12, { keys: (h: any) => (T(h, 'holds').length ? { y: -1 } : {}) })); let ok = 0; for (const { h } of late) if (T(h, 'holds').length && T(h, 'lets').length) ok++; expect(ok).toBeGreaterThan(late.length * 0.7)
  }, 60_000)
  test('who steps aside is missed', () => { const all = stood(many(14, { keys: (_h: any, b: any) => (b.rage?.comes ? { x: 1, run: true } : {}) })).filter(({ h }) => T(h, 'springs').length); let past = 0; for (const { h } of all) { warned(h); past += T(h, 'misses').length } expect(all.length).toBeGreaterThan(7); expect(past).toBeGreaterThan(all.length * 0.7) }, 60_000)
  test('also who needs four tenths of a second to see it coming is missed when he steps aside', () => { const all = stood(many(14, { keys: (h: any, b: any) => (b.rage?.comes && h.run.time - T(h, 'springs')[0] > 0.4 ? { x: 1, run: true } : {}) })).filter(({ h }) => T(h, 'springs').length); let past = 0; for (const { h } of all) past += T(h, 'misses').length; if (process.env.SAY) console.log('late', past, 'of', all.length); expect(past).toBeGreaterThan(all.length * 0.6) }, 60_000)
  test('it reaches him with its chest, stops beside him, and never runs over the place behind his right shoulder from where he is seen', () => {
    let n = 0; for (let seed = 1; seed <= 10; seed++) { let near = 99, at = 0; const { h } = meet(seed, { after: 3, keys: (h: any, b: any) => { const m = h.man, r = T(h, 'rams'); if (r.length) { if (!at) { at = far(b.at, m); n++ } const c = { x: m.x - Math.sin(m.yaw) * 2.6 - Math.cos(m.yaw) * 0.55, z: m.z - Math.cos(m.yaw) * 2.6 + Math.sin(m.yaw) * 0.55 }; for (const k of [0, 0.5, 0.95]) near = Math.min(near, far(c, { x: b.at.x + Math.sin(b.at.yaw) * k, z: b.at.z + Math.cos(b.at.yaw) * k })) } return {} } }); if (process.env.SAY) console.log(seed, at.toFixed(2), near.toFixed(2)); if (T(h, 'rams').length) { expect(at).toBeGreaterThan(0.6); expect(at).toBeLessThan(1.1); expect(near, `${seed}`).toBeGreaterThan(0.75) } } expect(n).toBeGreaterThan(5)
  }, 60_000)
  test('with the dial at 0 it always runs, and the first time only somebody very near makes it stand', () => {
    for (const { h } of many(6, { attacks: false })) { expect(T(h, 'rears').length).toBe(0); expect(T(h, 'flee').length).toBe(1) }
    for (const { h } of many(6, { d: 27 })) expect(T(h, 'rears').length).toBe(0); expect(stood(many(6, { d: 27, shy: 1 })).length).toBeGreaterThan(3)
  }, 60_000)
  test('never through him or a trunk, and no jump', () => {
    for (const { h, b } of many(4)) void h, b; for (let seed = 1; seed <= 9; seed++) { let i = 0; meet(seed, { after: 9, keys: (h: any, b: any) => { i++; if (i < 3) return {}; expect(Math.hypot(b.at.x - b.old.x, b.at.z - b.old.z), `${seed} ${i}`).toBeLessThan(0.28); expect(far(b.at, h.man), `${seed} ${i}`).toBeGreaterThan(0.45); expect(Math.abs((b.at.tall ?? 0) - (b.old.tall ?? 0))).toBeLessThan(0.045); for (const k of W.land.near(b.at.x, b.at.z, 0)) expect(Math.hypot(W.land.trunks[k * 4] - b.at.x, W.land.trunks[k * 4 + 1] - b.at.z)).toBeGreaterThan(W.land.trunks[k * 4 + 2] - 0.35); return {} } }) }
  }, 60_000)
})
describe('a bear that is shot', () => {
  const aim = (h: any, b: any, fire: boolean) => { const m = h.man, s = b.at, l = m.line(m.t), k = 0.3 - 0.54 * s.tall, x = s.x + Math.sin(s.yaw) * k, z = s.z + Math.cos(s.yaw) * k, a = Math.atan2(x - m.eye.x, z - m.eye.z) - l.yaw; return { aim: true, yaw: Math.atan2(Math.sin(a), Math.cos(a)) * 0.15, pitch: (Math.atan2(W.land.height(x, z) + 0.56 + 0.86 * s.tall - m.eye.y, Math.hypot(x - m.eye.x, z - m.eye.z)) - l.pitch) * 0.15, fire: fire && m.scoped && Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.01 } }
  test('a shot at it while it warns stops it or drives it off, and pays less than stalking', () => {
    const all = stood(many(12, { keys: (h: any, b: any) => (b.hit ? {} : aim(h, b, b.rage?.stage === 'holds')) })); let hit = 0; for (const { h, b } of all) { if (!b.hit) continue; hit++; expect(b.worth.words).toEqual(['Stopped its charge']); expect(b.worth.worth).toBeLessThan(S.worthOf({ kind: 'hind', zone: 'lungs', far: 60, q: 0.5, alarm: 1, chain: 0, level: 1 }).worth * 1.2); expect(T(h, 'springs').length).toBe(0) } if (process.env.SAY) console.log('hit', hit, 'of', all.length); expect(hit).toBeGreaterThan(5)
  }, 60_000)
  test('one that is up on its hind legs comes down before it falls, and it can be hit up there', () => {
    let n = 0; for (const { b } of many(10, { after: 3, keys: (h: any, b: any) => { if (b.at.act === 'fall') expect(b.at.tall).toBeLessThan(0.35); return b.hit ? {} : aim(h, b, b.at.tall === 1) } })) if (b.hit) n++; expect(n).toBeGreaterThan(5)
  }, 60_000)
  test('it is worth most, is paid in full where it lies, takes a tag, and nobody can lift it', () => {
    const at = (kind: string, q = 0.5) => S.worthOf({ kind, zone: 'lungs', far: 45, q, alarm: 0, chain: 0, level: 1 }).worth; for (const k of ['red', 'hind', 'boar', 'fox', 'wolf']) expect(at('bear')).toBeGreaterThan(at(k, 1))
    for (const tags of [1, 3]) { const h = S.hunt({ seed: 3, tags, groups: wood() }), b = bearOf(h), home = { ...b.at }; h.run.herds.strike(b, 'neck', b.at.x + 30, b.at.z); h.run.points.hit(b, 45, 0, 0); for (let i = 0; i < 240; i++) h.step({}); expect(b.hit.lies).toBe(true); expect(h.run.tags).toBe(tags - 1)
      h.man.x = home.x + 2; h.man.z = home.z; h.step({}); expect(h.run.can()).toBe('take'); h.step({ use: true }); let lift = false; for (let i = 0; i < 60 * 12; i++) { h.step({ use: i % 30 === 0 }); lift ||= h.run.can() === 'lift' } expect(lift).toBe(false); expect(h.man.load).toBe(null); expect(b.taken).toBe(true); expect(h.ctx.run.score).toBeGreaterThan(b.worth.worth * 1.5 - 3); expect(h.ctx.run.score).toBeLessThan(b.worth.worth * 1.5 + 3)
      expect(h.run.home.length).toBe(0); expect(h.run.state).toBe(tags === 1 ? 'done' : 'hunt') }
  }, 60_000)
  test('a wood without a bear is the wood it was: the chance of the run is not touched', () => { const at = (g: any) => S.hunt({ seed: 11, groups: g }).run.herds.list.map((q: any) => [q.kind, q.x, q.z]); expect(at(wood(1)).slice(0, 6)).toEqual(at(wood(0))) }, 30_000)
})
