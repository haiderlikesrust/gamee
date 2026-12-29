// How the others move in the match on the island, as somebody sees it who looks at them: whole matches in the test kit, pictures
// only. Every number here was once a fault people saw: soldiers lying flat on a drop from a roof, doing the splits when they
// turn, trembling feet from 20 metres on, a parachute that followed its man, a gun that lay at his soles.
import { beforeAll, describe, expect, it } from 'vitest'
import { alone, build, table } from './room-kit'

type Vec = [number, number, number]
const at = (b: any, n: string): Vec => { const e = b.all[n].matrixWorld.elements; return [e[12], e[13], e[14]] }
const off = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const at90 = (l: number[], q: number) => [...l].sort((a, b) => a - b)[Math.floor(l.length * q)] ?? NaN

describe('the others on the island', () => {
  const seen = { minutes: 0, low: [] as number[], fall: [] as number[], slip: new Map<number, number[]>(), dip: 0, soles: 0, cloth: 0, cloths: 0, hung: 0, walkedInAir: 0, flat: 0, lift: 0, lifted: 0, looks: 0 }, FAR = [5, 30, 60, 100]
  beforeAll(async () => {
    const was = new Map<number, { t: number; toe: Vec[]; still: number[]; hip: number; low: boolean; kind: string | null; since: number; down: number }>(), lies = new Map<number, Vec>(), M = new Float32Array(16)
    const game: any = await alone(await build('royale'), {
      seed: 3, bot: true, fps: 120,
      sees(ctx: any) {
        const t = ctx.time.now; if (ctx.player) ctx.player.safe = 9
        const cloths = ctx.scene.children.find((o: any) => o.name === 'canopies')
        // Cloths of those who have come down stay where they are. One is known again by its colour and place.
        if (cloths) for (let i = 0; i < cloths.count; i++) { M.set(cloths.instanceMatrix.array.subarray(i * 16, i * 16 + 16)); const c = cloths.instanceColor.array, key = Math.round((c[i * 3] * 7 + c[i * 3 + 1] * 131 + c[i * 3 + 2] * 1721) * 1000), p: Vec = [M[12]!, 0, M[14]!], seat = ctx.room.seats.find((s: any) => s.player && !s.me && s.player.grounded && Math.hypot(s.player.position.x - p[0], s.player.position.z - p[2]) < 30), old = lies.get(key); if (!seat) continue; if (old && Math.abs(old[1] - t) < 0.05) { const m = Math.hypot(old[0] - p[0], old[2] - p[2]); if (m < 1.5 && M[5]! < 0.7) { seen.cloths++; seen.cloth = Math.max(seen.cloth, m) } } lies.set(key, [p[0], t, p[2]]) }
        for (const s of ctx.room.seats) {
          const p = s.player, b = p?.body, m = b?.motion; if (s.me || !m) continue
          b.unseen = 0; b.far = FAR[s.n % 4]!
          if (p.dead || b.fall || s.out) { was.delete(s.n); continue }
          if (!p.grounded) { if (b.hang > 0.9) { seen.hung++; if (m.air < 0.5) seen.walkedInAir++ } }
          // On a kerb the place in the game jumps by a step and the drawn body follows softly, so the hips are measured from where it is drawn.
          const old = was.get(s.n), lift = b.rig.position.y, hip = at(b, 'hips')[1] - b.object.position.y - lift, toe = [at(b, 'toeL'), at(b, 'toeR')], kind = b.weapon?.kind ?? null, down = p.grounded ? (old?.down ?? 0) + (old ? t - old.t : 0) : 0, planted = [0, 1].map((i) => (!m.feet[i].swing && m.feet[i].step < 0 && m.air < 0.1 ? (old?.still[i] ?? 0) + (old ? t - old.t : 0) : 0))
          seen.dip = Math.max(seen.dip, Math.abs(m.dip))
          if (down > 1) {
            seen.looks++; seen.lift = Math.max(seen.lift, Math.abs(lift)); if (Math.abs(lift) > 0.08) seen.lifted++
            if (Math.abs(b.object.rotation.x) > 0.17) seen.flat++
            seen.minutes += (t - old!.t) / 60; const short = 0.93 - 0.42 * Math.max(b.crouch, m.crouch) - hip, low = !p.pose.slide && short > 0.15
            if (low && !old!.low) seen.low.push(short); if (t > old!.t) seen.fall.push(Math.abs(hip - old!.hip) / Math.max(1 / 120, t - old!.t))
            // Its first moment on the ground a foot is still drawn on its way down.
            const l = seen.slip.get(b.far) ?? []; seen.slip.set(b.far, l); if (Math.hypot(p.velocity.x, p.velocity.z) > 1) for (const i of [0, 1]) if (planted[i]! > (b.far > 45 ? 0.12 : 0.04)) l.push(off(toe[i]!, old!.toe[i]!) * 1000)
            const g = b.gunFit?.object; if (g && !m.act && g.matrixWorld.elements[13] - b.object.position.y < 0.5 && b.crouch < 0.2 && m.crouch < 0.2 && !p.pose.slide) seen.soles++
            was.set(s.n, { t, toe, still: planted, hip, low, kind, since: 0, down })
          } else was.set(s.n, { t, toe, still: planted, hip, low: false, kind, since: 0, down })
        }
      },
    })
    for (let i = 0; i < 12; i++) await game.run(5000)
    expect(game.errors).toEqual([]); expect(seen.minutes).toBeGreaterThan(5)
  }, 240_000)

  it('nobody goes down into the splits, and the hips never fall faster than a body does', () => {
    expect(seen.low.length / seen.minutes).toBeLessThan(1)
    expect(Math.max(0, ...seen.low)).toBeLessThan(0.2)
    expect(at90(seen.fall, 0.999)).toBeLessThan(3.2)
  })
  it('is drawn where he is: a step up or down is made soft for a moment, never longer', () => { expect(seen.lift).toBeGreaterThan(0.05); expect(seen.lift).toBeLessThan(0.6); expect(seen.lifted / seen.looks).toBeLessThan(0.03) })
  it('a foot on the ground stays there, near and far', () => {
    for (const far of [5, 30]) { const l = seen.slip.get(far)!; expect(l.length).toBeGreaterThan(500); expect(at90(l, 0.5)).toBeLessThan(3); expect(l.filter((v) => v > 30).length / l.length).toBeLessThan(0.05) }
    const l = seen.slip.get(60)!; expect(l.filter((v) => v > 30).length / l.length).toBeLessThan(0.1)
  })
  it('the knees give after a landing and stand up again, however seldom a body far away is moved', () => { expect(seen.dip).toBeGreaterThan(0.05); expect(seen.dip).toBeLessThan(0.3) })
  it('under the parachute he hangs and does not walk, and on the ground he stands upright', () => { expect(seen.hung).toBeGreaterThan(100); expect(seen.walkedInAir / seen.hung).toBeLessThan(0.05); expect(seen.flat).toBe(0) })
  it('the cloth stays where he came down', () => { expect(seen.cloths).toBeGreaterThan(50); expect(seen.cloth).toBeLessThan(0.05) })
  it('no gun lies at his soles', () => expect(seen.soles).toBe(0))
})

/** How many cloths hang within four metres of him. */
const near = (ctx: any, p: any) => { const c = ctx.scene.children.find((o: any) => o.name === 'canopies'), a = c.instanceMatrix.array; let n = 0; for (let i = 0; i < c.count; i++) if (Math.hypot(a[i * 16 + 12] - p.x, a[i * 16 + 14] - p.z) < 4) n++; return n }

describe('another person', () => {
  it('drops from a roof upright, without a parachute, with his legs in the air', async () => {
    const t: any = await table('royale', { kind: 'last', seed: 5, wire: { ping: 80 } }), rows: number[][] = []; let on = false
    const [A, B]: any[] = await t.match(2, (i: number) => ({ wire: { ping: 80 }, fps: 60, sees(ctx: any) { if (ctx.player) ctx.player.safe = 9; if (i !== 1 || !on) return; const b = ctx.room.seats.find((q: any) => q.there && !q.me)?.player?.body; if (b) rows.push([Math.abs(b.object.rotation.x), b.hang + b.dive, b.motion.air, near(ctx, b.object.position)]) } }))
    for (let k = 0; k < 40 && !(A.ctx.player.grounded && B.ctx.player.grounded); k++) await t.run(2000)
    await t.run(4000)
    const p = A.ctx.player, ph = A.ctx.physics; let flat: Vec | null = null
    for (let i = 0; i < 9000 && !flat; i++) { const x = Math.sin(i * 12.9) * 120, z = Math.cos(i * 7.7) * 120, y = ph.fieldAt(x, z); if (y < 2) continue; let ok = true; for (let m = -4; m <= 4 && ok; m += 2) for (let n = -4; n <= 4 && ok; n += 2) ok = Math.abs(ph.fieldAt(x + m, z + n) - y) < 0.4 && Math.abs(ph.groundAt(x + m, z + n, y + 9) - ph.fieldAt(x + m, z + n)) < 0.05; if (ok) flat = [x, y, z] }
    for (const high of [1.5, 5.6]) {
      rows.length = 0; p.teleport({ x: flat![0], y: flat![1] + high, z: flat![2] }, 0); on = true; await t.run(1500); on = false
      expect(rows.length).toBeGreaterThan(40); expect(Math.max(...rows.map((r) => r[0]!))).toBeLessThan(0.17); expect(Math.max(...rows.map((r) => r[1]!))).toBe(0); expect(Math.max(...rows.map((r) => r[2]!))).toBeGreaterThan(0.5); expect(Math.max(...rows.map((r) => r[3]!))).toBe(0)
    }
    expect([...A.errors, ...B.errors]).toEqual([])
  }, 180_000)
})

describe('everybody who is drawn like this', () => {
  // A body is often posed once before any time has passed. A speed worked out from that is no number, and whoever carries one is not drawn at all.
  it('is all there from the title on, on the island, in the shooter and on the pitch', async () => {
    for (const game of ['royale', 'fps', 'football'] as const) {
      const g: any = await alone(await build(game), { seed: 3, bot: false })
      const look = (when: string) => { let bones = 0, lost = 0; g.ctx.scene.traverse((o: any) => { if (o.isBone) { bones++; if (o.matrixWorld.elements.some((v: number) => !Number.isFinite(v))) lost++ } }); expect(bones, `${game}, ${when}`).toBeGreaterThan(40); expect(lost, `${game}, ${when}`).toBe(0) }
      look('title'); await g.run(1500); look('title later'); g.play(); await g.run(5000); look('playing'); expect(g.errors).toEqual([]); g.page.close()
    }
  }, 120_000)
})
