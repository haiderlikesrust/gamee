import { beforeAll, describe, expect, test } from 'vitest'
import { stage } from './hunt-kit'

// Taking the hide of a deer: what decides, and picture by picture whether hands, knife and hide belong together.

let S: any
beforeAll(async () => { S = await stage() })

/** A deer that lies, hit there, with him two metres beside it, all others far away. */
function lying(o: any = {}) {
  const h = S.hunt({ seed: 1, groups: [S.family(3), 2, S.family(3), ['boar'], ['fox']], attacks: false, ...o }), { run, man } = h, all = run.herds.all; let n = 0
  const drop = (kind: string, zone = 'neck', side = 1) => { const b = all.filter((q: any) => q.kind === kind)[n++ % all.filter((q: any) => q.kind === kind).length], x = 0, z = 12, yaw = 0.4; for (const q of all) if (q !== b && Math.hypot(q.at.x - x, q.at.z - z) < 60) q.at.x += 500; Object.assign(b.at, { x, z, yaw, speed: 0, act: 'still' }); run.herds.strike(b, zone, x + Math.cos(yaw) * 30 * side, z - Math.sin(yaw) * 30 * side, { x, z }); b.hit ??= { zone, lies: true, trail: [] }; b.worth = { worth: 1000, words: [], far: 40 }; b.paid = 1; return b }
  const beside = (b: any, from = 0.4) => { man.x = b.at.x + Math.sin(from) * 2; man.z = b.at.z + Math.cos(from) * 2; man.yaw = man.way = man.face = from + Math.PI; man.v = 0 }
  return { h, run, man, drop, beside }
}
const go = (h: any, done: () => boolean, n = 1500, keys: any = {}) => { let i = 0; for (; i < n && !done(); i++) h.step(keys); return i / 60 }

describe('the rules of a hide', () => {
  test('he has the choice: the whole deer or its hide, and the hide takes him five to nine seconds', () => {
    const { h, run, man, drop, beside } = lying(), b = drop('red'); go(h, () => false, 300); beside(b); go(h, () => run.can() === 'take' && !!run.may(), 300); expect(run.may()).toBe(b)
    h.step({ skin: true }); expect(man.beside.job).toBe('skin'); const t = go(h, () => !man.beside); expect(man.hides).toEqual([b]); expect(b.skinned).toBe(true); expect(b.at.peel).toBe(1); expect(t).toBeGreaterThan(5); expect(t).toBeLessThan(12)
    expect(run.can(), 'without its hide it is not carried').not.toBe('lift'); expect(run.may()).toBe(null)
  })
  test('walking away breaks it off, and he goes on where he stopped', () => {
    const { h, run, man, drop, beside } = lying(), b = drop('red'); go(h, () => false, 300); beside(b); go(h, () => !!run.may(), 300); h.step({ skin: true }); go(h, () => (b.at.peel ?? 0) > 0.5); const was = b.at.peel; go(h, () => !man.beside, 60, { y: 1 }); expect(man.beside).toBe(null); expect(man.hides.length).toBe(0); expect(b.at.peel).toBeGreaterThanOrEqual(was); expect(h.heard.some((e: any) => e[0] === 'stops')).toBe(true)
    go(h, () => false, 60); beside(b); go(h, () => !!run.may(), 300); h.step({ skin: true }); go(h, () => !!man.beside?.there); const t = go(h, () => !!b.skinned); expect(t, 'faster the second time').toBeLessThan(4.4); expect(b.at.peel).toBe(1)
  })
  test('three hides at the most, each makes him slower, and the camp pays for all of them once', () => {
    const { h, run, man, drop, beside } = lying(), all = [] as any[]; for (let k = 0; k < 4; k++) { const b = drop('hind'); all.push(b); if (k === 3) break; go(h, () => false, 300); beside(b); go(h, () => !!run.may(), 300); h.step({ skin: true }); go(h, () => !man.beside); b.at.x += 300 }
    expect(man.hides.length).toBe(S.TUNE.SKIN.most); go(h, () => false, 300); beside(all[3]); go(h, () => run.can() === 'take', 300); expect(run.may(), 'no room for a fourth').toBe(null)
    const p = S.CAMP, before = h.ctx.run.score; man.x = p.x - 2; man.z = p.z + 4; go(h, () => run.can() === 'hang', 60); expect(run.can()).toBe('hang'); h.step({ use: true }); go(h, () => !man.beside); expect(man.hides.length).toBe(0); expect(run.home.length).toBe(3)
    const paid = h.ctx.run.score - before; expect(paid).toBeGreaterThan(0); expect(paid, 'less than one of them brought home whole and a half').toBeLessThan(1000 * S.TUNE.PAY.home * 3); go(h, () => false, 300); expect(h.ctx.run.score - before).toBe(paid)
  })
  test('one clean shot gives the best hide, a hole or a second shot a worse one', () => {
    const { hideOf } = S; expect([hideOf({ hit: { zone: 'lungs' } }), hideOf({ hit: { zone: 'body' } }), hideOf({ hit: { zone: 'leg' } }), hideOf({ hit: { zone: 'lungs' }, again: true })]).toEqual([2, 1, 0, 0]); const p = S.TUNE.PAY; expect(p.hide[0]).toBeLessThan(p.hide[1]); expect(p.hide[1]).toBeLessThan(p.hide[2]); expect(p.hide[2]).toBeLessThan(p.home)
  })
  test('boars, foxes and young ones keep theirs, and a creator can switch it off', () => {
    for (const [kind, o] of [['boar', {}], ['fox', {}], ['calf', {}], ['red', { skinning: false }]] as const) { const { h, run, man, drop, beside } = lying(o), b = drop(kind); go(h, () => false, 300); beside(b); go(h, () => run.can() === 'take', 300); expect(run.can(), kind).toBe('take'); expect(run.may(), kind).toBe(null); h.step({ skin: true }); expect(man.beside?.job, kind).not.toBe('skin') }
  })
})

describe('hands, knife and hide, 60 pictures a second', () => {
  for (const kind of ['red', 'hind']) test(kind, async () => {
    const T = S.THREE, FIST = new T.Vector3(0, -0.034, 0.088), TIP = new T.Vector3(0.36, -0.22, 0.9).normalize().multiplyScalar(0.135).add(FIST)
    for (let n = 0; n < 6; n++) {
      const side = n % 2 ? -1 : 1, { h, run, man, drop, beside } = lying(), all = run.herds.all, b = all.find((q: any) => q.kind === kind); for (const q of all) if (q !== b) q.at.x += 500
      Object.assign(b.at, { x: 0, z: 12, yaw: 0.4, speed: 0 }); man.z = -13; const v = await S.seen(h, b), at = new T.Vector3(Math.cos(0.4) * 30 * side, 1, 12 - Math.sin(0.4) * 30 * side), step = (k = {}) => { h.step(k); v.look() }; v.look(); void drop
      run.herds.strike(b, n < 3 ? 'neck' : 'lungs', at.x, at.z, { x: 0, z: 12 }); v.beast.struck(n < 3 ? 'neck' : 'lungs', at); b.worth = { worth: 1000, words: [], far: 40 }; b.paid = 1; for (let i = 0; i < 1500 && !(b.at.act === 'fall' && b.at.since > 4); i++) step()
      beside(b, [0.4, 2, -2.7, -1.2][n % 4]); v.hunter.begin(man); for (let i = 0; i < 300 && !run.may(); i++) step(); step({ skin: true })
      const hand = (i: number, o = FIST) => { const q = v.body.pose.hands[i]; return o.clone().applyQuaternion(q.turn).add(q.at) }, E = new T.Vector3(); let was: any = null, held = 0, cuts = 0, near = 0, fast = 0, hips = 0, roll = 0
      for (let i = 0; i < 1500 && !(b.skinned && !man.beside); i++) {
        step(); const k = man.beside, p = v.beast.pelt, hip = v.body.pose.hips.at.clone(), l = hand(0), r = hand(1); if (!k) continue; const c = k.clock ?? -9
        if (was) { hips = Math.max(hips, hip.distanceTo(was.hip) * 60); if (c > 0) fast = Math.max(fast, l.distanceTo(was.l) * 60, r.distanceTo(was.r) * 60); if (c > 5.4 && was.mid) roll = Math.max(roll, p.mid.distanceTo(was.mid) * 60) } was = { hip, l, r, mid: c > 5.3 ? p.mid.clone() : null }
        if (c > 2 && c < 4.1) held = Math.max(held, l.distanceTo(p.grip)); if (c > 0.95 && c < 1.4) { cuts++; const tip = hand(1, TIP); let d = 9; for (let q = -0.4; q <= 0.36; q += 0.02) d = Math.min(d, p.edge(q, v.move.works.peel, E).distanceTo(tip)); if (d < 0.25) near++ }
      }
      const name = `${kind}, fall ${n}`; expect(man.hides.length, name).toBe(1); expect(held, `${name}: metres from his left hand to the flap it holds`).toBeLessThan(0.14); expect(near / cuts, `${name}: a hand's length from the knife to the cut at the most`).toBeGreaterThan(0.95); expect(fast, `${name}: a hand jumps`).toBeLessThan(13); expect(hips, `${name}: he is pushed about`).toBeLessThan(4.6); expect(roll, `${name}: the roll jumps`).toBeLessThan(4)
    }
  }, 60_000)
})
