import { beforeAll, describe, expect, test } from 'vitest'
import { stage } from './hunt-kit'

// Lifting and laying down, picture by picture: the real hunter and the real animals move, only nobody draws them.

let S: any
beforeAll(async () => { S = await stage() })
const D = 1 / 60, KINDS = ['red', 'hind', 'calf', 'boar', 'fox'], small = (kind: string) => !!S.TUNE.KIND[kind].hand
/** Degrees and metres of its trunk from one picture to the next. A fox hangs from one hand and swings more freely. */
const most = (kind: string) => (small(kind) ? { turn: 10, way: 0.15 } : { turn: 7, way: 0.09 })

/** An animal of this kind that was shot from its left (1) or right side and lies; he stands at the angle `from` to it and presses E until he has it. */
async function lies(kind: string, side: number, from: number, wrong = false) {
  const h = S.hunt({ seed: 1, groups: [S.family(3), ['boar'], ['fox']] }), m = h.man, b = h.run.herds.all.find((q: any) => q.kind === kind), x = 0, z = 12, yaw = 0.4; for (const q of h.run.herds.all) if (q !== b) q.at.x += 500
  Object.assign(b.at, { x, z, yaw, speed: 0 }); m.x = x; m.z = z - 25; const v = await S.seen(h, b), hx = x + Math.cos(yaw) * 30 * side, hz = z - Math.sin(yaw) * 30 * side; v.look()
  h.run.herds.strike(b, 'neck', hx, hz, { x, z }); v.beast.struck('neck', new S.THREE.Vector3(hx, 1, hz)); b.worth = { worth: 1000, words: [], far: 40 }; b.paid = 1
  const step = (k = {}) => { h.step(k); return v.look() }, until = (what: () => boolean, n = 1800) => { for (let i = 0; i < n && !what(); i++) step(); return what() }
  for (let i = 0; i < 60 * 9; i++) step(); m.x = x + Math.sin(from) * 2; m.z = z + Math.cos(from) * 2; m.yaw = m.way = m.face = from + Math.PI; m.v = 0; v.hunter.begin(m)
  if (wrong) b.at.side = -b.at.side; const back = v.look().up; if (!wrong) expect((back.x * Math.cos(b.at.yaw) - back.z * Math.sin(b.at.yaw)) * b.at.side, 'its back is where the rules think it is').toBeGreaterThan(-0.2)
  until(() => h.run.can() === 'take', 300); step({ use: true }); expect(until(() => h.run.can() === 'lift')).toBe(true)
  /** Presses E and follows every picture until it is done. */
  const watch = (what: string, done: () => boolean, first: any, keys: (i: number) => any = () => ({})) => {
    let was = v.look(), turn = was.turn.clone(), at = was.at.clone(), nose = was.nose.clone(); const top = { turn: 0, way: 0, head: 0 }; h.step(first)
    for (let i = 0; i < 1200 && !done(); i++) {
      const r = step(keys(i)); top.turn = Math.max(top.turn, (turn.angleTo(r.turn) * 180) / Math.PI); top.way = Math.max(top.way, at.distanceTo(r.at)); top.head = Math.max(top.head, nose.distanceTo(r.nose)); turn.copy(r.turn); at.copy(r.at); nose.copy(r.nose)
      if (!small(kind) && r.at.y > r.neck.y - 0.1) expect(r.up.y, `${what}: back up while it is above his shoulders, picture ${i}`).toBeGreaterThan(0)
    }
    expect(done(), what).toBe(true); expect(top.turn, `${what}: degrees in one picture`).toBeLessThan(most(kind).turn); expect(top.way, `${what}: metres in one picture`).toBeLessThan(most(kind).way); expect(top.head, `${what}: metres of its head in one picture`).toBeLessThan(0.12)
  }
  return { h, m, b, v, step, watch }
}

describe('lifting and laying down, 60 pictures a second', () => {
  for (const kind of KINDS) for (const side of [1, -1]) test(`${kind}, shot from its ${side > 0 ? 'left' : 'right'}`, async () => {
    for (const from of [0.4, 2, -2.7, -1.2]) {
      const { h, m, b, step, watch } = await lies(kind, side, from), hands = m.hand; void hands
      watch('lifts', () => m.load === b && !m.beside, { use: true }); expect(m.hand).toBe(b.back)
      let n = 0; watch('walks', () => ++n > 150, { y: 1 }, (i) => ({ y: 1, yaw: i < 80 ? 0.02 : -0.02 })); for (let i = 0; i < 50; i++) step()
      watch('lays', () => !m.load && !m.beside, { use: true }); for (let i = 0; i < 60; i++) step()
      const r = step(); expect(Math.hypot(r.at.x - b.at.x, r.at.z - b.at.z), 'it lies where the rules think').toBeLessThan(0.45); expect(r.up.y, 'not on its back').toBeGreaterThan(-0.5); expect(h.run.can()).toBe('lift')
    }
  }, 60_000)
})

describe('lying the other way round than the rules think', () => {
  for (const kind of KINDS) test(kind, async () => {
    for (const side of [1, -1]) { const { m, b, step, watch } = await lies(kind, side, 0.4, true); watch('lifts', () => m.load === b && !m.beside, { use: true }); for (let i = 0; i < 60; i++) step(); watch('lays', () => !m.load && !m.beside, { use: true }) }
  }, 60_000)
})

describe('falling', () => {
  test('comes to lie on the side the rules say, whatever leg gives way first', () => {
    let wrong = 0, all = 0; const turn = new S.THREE.Quaternion(), at = new S.THREE.Vector3(), left = new S.THREE.Vector3()
    for (const kind of KINDS) for (let seed = 1; seed < 9; seed++) for (const side of [1, -1]) {
      const c = S.creature(kind, seed), a: any = { x: 0, z: 0, yaw: 0.4, speed: 0, way: 0, act: 'alert', since: 3, fear: 0, look: NaN, side: 0 }, step = (n: number) => { for (let i = 0; i < n; i++) { a.since += D; c.step(D, a, () => 0) } }
      step(40); Object.assign(a, { act: 'fall', since: 0, side }); step(360); c.middle(at, turn); all++; if (left.set(1, 0, 0).applyQuaternion(turn).y * side > -0.3) wrong++
    }
    expect(wrong / all).toBeLessThan(0.05)
  }, 60_000)
})

test('a fox hangs from his hand and does not trail behind him as he walks', async () => {
  const { m, b, step, watch } = await lies('fox', 1, 0.4); watch('lifts', () => m.load === b && !m.beside, { use: true }); for (let i = 0; i < 120; i++) step({ y: 1 })
  let back = 0, down = 0; for (let i = 0; i < 180; i++) { const r = step({ y: 1 }); back -= (r.nose.x - r.at.x) * Math.sin(m.face) + (r.nose.z - r.at.z) * Math.cos(m.face); down += r.at.y - r.nose.y }
  expect((Math.atan2(back, down) * 180) / Math.PI, 'degrees behind the hand').toBeLessThan(22)
}, 60_000)
