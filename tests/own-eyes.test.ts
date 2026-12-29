// What a player on the island sees through his own eyes, and how the computers around him behave: one match in the test kit at
// 144 pictures a second. Every number here was once a fault people saw: a view that jumped by a hand's breadth on every stair and
// when ducking, a knife that hung in the air before the eye had arrived, soldiers that turned, knelt and aimed like in a fever,
// and landmarks one could walk or look into.
import { beforeAll, describe, expect, it } from 'vitest'
import { alone, build } from './room-kit'

const FPS = 144, turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
/** Puts the player under the hand of the test: keys, one press of a key, direction. */
function drive(ctx: any) {
  const { input } = ctx, keys = new Set<string>(), once = new Map<string, number>(), move = { x: 0, y: 0 }
  for (const k of ['move', 'aimAt', 'press', 'hold', 'goTo', 'look']) if (typeof ctx.bot[k] === 'function') ctx.bot[k] = () => {}
  const held = { get x() { return move.x }, get y() { return move.y }, set: () => held, copy: () => held, length: () => Math.hypot(move.x, move.y), lengthSq: () => move.x ** 2 + move.y ** 2, normalize: () => held, multiplyScalar: () => held }
  Object.defineProperty(input, 'move', { get: () => held, configurable: true })
  // A press lasts for one step.
  const seen = (k: string) => { const t = once.get(k), now = ctx.time.now; if (t === undefined) return false; if (t === -1) { once.set(k, now); return true } if (t === now) return true; once.delete(k); return false }
  input.down = (k: string) => keys.has(k) || once.has(k); input.pressed = seen; input.take = seen; input.takeLook = (v: any) => { v.set(0, 0) }
  return { keys, once, move }
}
interface Shot { y: number; feet: number; eye: number }

describe('through his own eyes on the island', () => {
  let ctx: any, own: Shot[] | null = null, early = 0, away = 0; const run: Record<string, Shot[]> = {}
  const they = { minutes: 0, kneels: [] as number[], aims: [] as number[], ups: 0, spin: 0, back: 0, side: 0 }
  beforeAll(async () => {
    const was = new Map<number, any>()
    const game: any = await alone(await build('royale'), {
      seed: 3, bot: true, fps: FPS,
      sees(c: any) {
        ctx = c; const p = c.player, t = c.time.now; if (!p) return
        p.safe = 9; const cam = c.camera.position, far = Math.hypot(cam.x - p.position.x, cam.y - p.position.y - 1.66, cam.z - p.position.z)
        if (p.grounded && far > 1 && far < 40 && c.room.seats.length > 2) { away++; c.camera.traverse((o: any) => { if (!o.isMesh) return; let q = o; while (q && q !== c.camera && q.visible) q = q.parent; if (q === c.camera) early++ }) }
        if (own) { const dx = p.position.x - p.prev.x, dz = p.position.z - p.prev.z, l = dx * dx + dz * dz, a = l > 1e-6 ? ((cam.x - p.prev.x) * dx + (cam.z - p.prev.z) * dz) / l : 1; own.push({ y: cam.y, feet: p.prev.y + (p.position.y - p.prev.y) * a, eye: p.eye.y - p.position.y }) }
        for (const s of c.room.seats) {
          const q = s.player, mind = q?.mind?.brain; if (s.me || !mind) continue
          const up = q.pose.raise === 2, low = q.body.crouch > 0.5, old = was.get(s.n)
          if (q.dead || s.out || mind.flying || !old || t - old.t > 0.1) { was.set(s.n, { t, up, low, yaw: q.yaw, upAt: -1, lowAt: -1 }); continue }
          const dt = t - old.t; if (dt <= 0) continue
          they.minutes += dt / 60; they.spin = Math.max(they.spin, Math.abs(turn(q.yaw - old.yaw)) / dt)
          if (up !== old.up) { if (up) they.ups++; else if (old.upAt >= 0) they.aims.push(t - old.upAt); old.upAt = t }
          if (low !== old.low) { if (old.lowAt >= 0) they.kneels.push(t - old.lowAt); old.lowAt = t }
          const v = Math.hypot(q.velocity.x, q.velocity.z), off = Math.abs(turn(Math.atan2(q.velocity.x, q.velocity.z) - q.yaw))
          if (off > 2.3) they.back = Math.max(they.back, v); else if (off > 1 && off < 2) they.side = Math.max(they.side, v)
          Object.assign(old, { t, up, low, yaw: q.yaw })
        }
      },
    })
    for (let k = 0; k < 20 && !ctx?.player?.grounded; k++) await game.run(3000)
    await game.run(20_000)
    // From here somebody else has the keys.
    const p = ctx.player, ph = ctx.physics, { keys, once, move } = drive(ctx)
    const film = async (name: string, ms: number) => { own = []; await game.run(ms); run[name] = own; own = null }
    let flat: any; for (let i = 0; i < 9000 && !flat; i++) { const x = Math.sin(i * 12.9) * 150, z = Math.cos(i * 7.7) * 150, y = ph.fieldAt(x, z); if (y < 2) continue; let ok = true; for (let m = -8; m <= 8 && ok; m += 2) for (let n = -8; n <= 8 && ok; n += 2) if (Math.abs(ph.fieldAt(x + m, z + n) - y) > 0.25 || Math.abs(ph.groundAt(x + m, z + n, y + 3) - ph.fieldAt(x + m, z + n)) > 0.05) ok = false; if (ok) flat = { x, y, z } }
    const stand = async (at: any, yaw: number) => { keys.clear(); move.y = 0; p.teleport(at, yaw); p.pitch = 0; await game.run(500) }
    await stand(flat, 0.6); once.set('crouch', -1); keys.add('crouch'); await film('duck', 700); keys.clear(); await film('up', 700)
    await stand(flat, 0.6); move.y = 1; keys.add('sprint'); await game.run(700); once.set('crouch', -1); keys.add('crouch'); await film('slide', 900)
    const flight = [...ph.colliders].find((q: any) => q.kind === 'ramp' && q.tag === 'concrete' && Math.abs(q.hx * 2 - 1.52) < 0.01) as any
    for (const up of [1, -1]) { const e = flight.hz + 1.4; await stand({ x: flight.pos.x - up * flight.sin * e, y: up > 0 ? flight.pos.y : flight.pos.y + flight.height, z: flight.pos.z - up * flight.cos * e }, Math.atan2(up * flight.sin, up * flight.cos)); move.y = 1; await film(up > 0 ? 'upstairs' : 'downstairs', 1500) }
    expect(game.errors).toEqual([])
  }, 600_000)

  /** The most the eye moves between two pictures, in millimetres. */
  const most = (l: Shot[]) => l.reduce((m, q, i) => (i ? Math.max(m, Math.abs(q.y - l[i - 1]!.y) * 1000) : 0), 0)

  it('ducks, stands up and slides in one movement, and is where he shoots from soon after', () => {
    for (const name of ['duck', 'up', 'slide']) {
      const l = run[name]!; expect(most(l), name).toBeLessThan(35)
      const q = l[Math.round(0.34 * FPS)]!; expect(Math.abs(q.y - q.feet - q.eye), name).toBeLessThan(0.01)
    }
    // He really went down.
    expect(run.duck!.at(-1)!.y - run.duck![0]!.y).toBeLessThan(-0.6)
  })
  it('takes stairs without a jolt, and the eye stays with the feet', () => {
    for (const name of ['upstairs', 'downstairs']) {
      const l = run[name]!; expect(Math.abs(l.at(-1)!.feet - l[0]!.feet), name).toBeGreaterThan(2); expect(most(l), name).toBeLessThan(32)
      // At the last step the feet jump by a quarter of a metre at once. In between nothing may be off.
      const off = l.map((q) => Math.abs(q.y - q.feet - q.eye)); expect(Math.max(...off), name).toBeLessThan(0.17); expect(off.filter((d) => d > 0.08).length / FPS, name).toBeLessThan(0.25)
    }
  })
  it('shows his hands only when the eye has arrived in his head', () => { expect(away).toBeGreaterThan(10); expect(early).toBe(0) })
  it('has computers that make up their minds', () => {
    expect(they.minutes).toBeGreaterThan(5); expect(they.kneels.length).toBeGreaterThan(5); expect(they.aims.length).toBeGreaterThan(5)
    expect(Math.min(...they.kneels)).toBeGreaterThan(1); expect(Math.min(...they.aims)).toBeGreaterThan(0.5)
    expect(they.ups / they.minutes).toBeLessThan(7); expect(they.kneels.length / they.minutes).toBeLessThan(8)
    expect(they.spin).toBeLessThan(7.5); expect(they.back).toBeLessThan(3.1); expect(they.side).toBeLessThan(3.6)
  })
  it('stands before landmarks that are as solid as they look', () => {
    const ph = ctx.physics, all = [...ph.colliders] as any[], V = (x: number, y: number, z: number) => ctx.player.position.clone().set(x, y, z)
    const solid = (x: number, y: number, z: number, r = 0.05) => ph.overlap(V(x, y, z), r, ['world', 'prop']).some((c: any) => c.solid && c.kind !== 'field')
    // The ship: nothing to look into at the bow, no wall in the air beside it. The house on it has two floors and a funnel.
    const [sx, sz] = [219.6, 25.5]; // How wide the drawn deck is at x: its side is a curve from (7.44, 3.6) by (13.02, 3.6) to the tip at (15.5, 0).
    const wide = (x: number) => { const t = (11.16 - Math.sqrt(11.16 ** 2 - 4 * 3.1 * (x - 7.44))) / 6.2; return 3.6 * (1 - t * t) }
    for (const x of [8, 9, 10, 11, 12, 13, 14]) for (const k of [-1, 1]) { const b = wide(x); expect(solid(sx + x, 1, sz + k * (b - 0.35)), `bow ${x}`).toBe(true); expect(solid(sx + x, 1, sz + k * (b + 0.5)), `beside ${x}`).toBe(false) }
    expect(solid(sx - 11, 5.5, sz)).toBe(true); expect(solid(sx - 8.4, 5.5, sz)).toBe(false); expect(solid(sx - 13.2, 8.4, sz)).toBe(true)
    // The lighthouse gets narrower and has a gallery to stand on.
    const foot = all.filter((c) => c.kind === 'cylinder' && Math.hypot(c.pos.x - 131, c.pos.z + 104) < 0.1).reduce((m, c) => Math.min(m, c.pos.y), 99)
    expect(solid(131 + 2.5, foot + 1, -104)).toBe(true); expect(solid(131 + 2.1, foot + 16, -104)).toBe(false); expect(ph.groundAt(131 + 1.7, -104, foot + 20) - foot).toBeCloseTo(18.25, 1); expect(solid(131, foot + 20, -104)).toBe(true)
    // The post where the coin is spent has an open hatch above its counter, and a back wall.
    const [px, pz, a] = [160.6, 27.6, 0.2], y = ph.fieldAt(px, pz), at = (h: number, d: number): [number, number, number] => [px + Math.sin(a) * d, y + h, pz + Math.cos(a) * d]
    expect(solid(...at(0.6, 0.3))).toBe(true); expect(solid(...at(1.7, 0.3))).toBe(false); expect(solid(...at(1.7, -0.6))).toBe(true); expect(solid(...at(2.45, 0))).toBe(true)
  })
})
