import { beforeAll, describe, expect, test } from 'vitest'
import { writeDown, writeUp, type Down, type Json } from '../src/lib/rooms'
import { Reader, sameAs, Writer } from '../games/engine/wire'
import { ARENA, YARD } from './room-games'
import { table, type Chair, type Table } from './room-kit'

// What goes from one player's browser to another one's. Nobody can trust it: every byte may be somebody's joke.

/** Dice of this file, so a failure can be found again. */
function dice(seed: number) { let s = seed >>> 0; const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }; return { next, int: (n: number) => Math.floor(next() * n) } }

describe('data of a game on the wire', () => {
  test('whatever fits comes back as it was', () => {
    const d = dice(1)
    const any = (deep: number): Json => {
      const k = d.int(deep > 3 ? 7 : 9)
      if (k === 0) return null
      if (k === 1) return d.next() < 0.5
      if (k === 2) return d.int(300) - 20
      if (k === 3) return Math.fround((d.next() - 0.5) * 1000)
      if (k === 4) return (d.next() - 0.5) * 1e9
      if (k === 5) return (d.int(2) ? 1 : -1) * d.int(2 ** 31)
      if (k === 6) return ['red', 'a-b', `x${d.int(1e6)}`, '#ff8800', '#01ab9f'][d.int(5)]!
      if (k === 7) return Array.from({ length: d.int(6) }, () => any(deep + 1))
      return Object.fromEntries(Array.from({ length: d.int(5) }, (_, i) => [`k${i}_${d.int(9)}`, any(deep + 1)]))
    }
    for (let i = 0; i < 5000; i++) {
      const v = any(0), w = new Writer(4).value(v), r = new Reader(w.bytes())
      expect(r.value()).toEqual(v)
      expect(r.bad).toBe(false); expect(r.more).toBe(false)
      expect(sameAs(v)).toEqual(v)
    }
  })

  test('what cannot be sent says why, in words for whoever built the game', () => {
    expect(() => new Writer().value('Hello you')).toThrow('Text in data has to look like an id')
    expect(() => new Writer().value(NaN)).toThrow('is no number')
    expect(() => new Writer().value(() => 1)).toThrow('function')
    let deep: Json = 1; for (let i = 0; i < 9; i++) deep = [deep]
    expect(() => new Writer().value(deep)).toThrow('too deep')
    // Alone it is the same, or a game would only fail with others.
    expect(() => sameAs('Hello you')).toThrow('Text in data has to look like an id')
  })

  test('names of the language itself cannot be slipped in', () => {
    const bad = new Writer().value({ a: 1 }).bytes(), at = bad.indexOf('a'.charCodeAt(0))
    expect(at).toBeGreaterThan(0)
    const w = new Writer().u8(11).u8(1).word('__proto__').u8(64)
    const r = new Reader(w.bytes()), v = r.value()
    expect(({} as { a?: unknown }).a).toBeUndefined()
    expect(r.bad || Object.getPrototypeOf(v as object) === Object.prototype || Object.getPrototypeOf(v as object) === null).toBe(true)
  })
})

describe('a match in which somebody sends nonsense', () => {
  let t: Table, a: Chair, b: Chair
  beforeAll(async () => {
    t = await table(YARD, { seed: 3, wire: { ping: 40 }, bots: false });
    [a, b] = await t.match(2) as [Chair, Chair]
    await t.run(6000)
  }, 60_000)
  const post = (c: Chair, m: Down) => c.post({ t: 'net', b: writeDown(m).buffer as ArrayBuffer })
  let n = 1e6
  const event = (c: Chair, from: number, body: Uint8Array<ArrayBuffer>, as: number | null = null) => post(c, { clock: Math.max(1, Math.round(c.ctx.time.now * 1000)), items: [{ k: 'event', n: n++, at: Math.round(c.ctx.time.now * 1000), from, as, card: null, body }] })

  test('100,000 broken messages: nothing is thrown, and nobody is hurt or moved', async () => {
    const d = dice(7), { player } = b.ctx
    // Real ones, with bytes changed, cut off, added, and pure noise.
    const real: Uint8Array[] = []
    b.page!.win.addEventListener('message', (e: { data: { t: string; b: ArrayBuffer } }) => { if (e.data.t === 'net' && real.length < 60) real.push(new Uint8Array(e.data.b.slice(0))) })
    await t.run(4000)
    expect(real.length).toBeGreaterThan(20)
    const errors = t.errors().length
    // Straight into the room, or a hundred thousand timers would be the test.
    const { room } = b
    const from = a.seat
    for (let i = 0; i < 100_000; i++) {
      let x: Uint8Array
      const how = d.int(4)
      if (how === 0) { x = new Uint8Array(d.int(80)); for (let k = 0; k < x.length; k++) x[k] = d.int(256) }
      else {
        x = real[d.int(real.length)]!.slice()
        if (how === 1) for (let k = 0; k < 1 + d.int(4); k++) x[d.int(x.length)] = d.int(256)
        else if (how === 2) x = x.slice(0, d.int(x.length))
        else {
          // A whole envelope around a broken inside, as a changed game would send it.
          const body = new Uint8Array(1 + d.int(60)); for (let k = 1; k < body.length; k++) body[k] = d.int(256)
          if (body.length > 1) body[1] = 1 + d.int(15)
          x = new Uint8Array(writeDown({ clock: 1 + d.int(1000), items: [d.int(3) ? { k: 'event', n: 1, at: 5, from, as: null, card: null, body } : { k: 'state', from, body }] }))
        }
      }
      room.hear({ t: 'net', b: x.buffer as ArrayBuffer })
      if (i % 500 === 499) room.frame()
    }
    room.frame()
    // One bad message costs only itself: the game says nothing went wrong in it.
    expect(t.errors().slice(errors)).toEqual([])
    expect(Number.isFinite(player!.position.x + player!.position.y + player!.position.z)).toBe(true)
    expect(b.room.proof().refused).toBeGreaterThan(10_000)
    for (const m of b.ctx.mobs.list) expect(Number.isFinite(m.position.x + m.position.z + m.health)).toBe(true)
    for (const s of b.room.seats) if (s.player) expect(Number.isFinite(s.player.position.x + s.player.position.z)).toBe(true)
  }, 60_000)

  test('nobody can say something in the name of the host, or for another seat', async () => {
    const guest = a.host ? b : a, host = a.host ? a : b, one = guest.room
    // "Enemy down", said by a guest: the receiver knows who the host is.
    const mob = () => host.ctx.mobs.list.find((m) => !m.seat && !m.dead)
    expect(await t.until(() => mob() !== undefined, 10_000)).toBe(true)
    const net = mob()!.net, dead = new Writer().u8(1).u8(6).u8(one.info!.era).u32(net).f32(1000).u8(255).u8(0).bytes()
    event(host, guest.seat, dead)
    await t.run(100)
    expect(host.ctx.mobs.list.some((m) => m.net === net && !m.dead)).toBe(true)
    // "The host is out", said by a guest.
    event(guest, guest.seat, new Writer().u8(1).u8(11).u8(host.seat).u8(2).u8(255).u8(255).bytes())
    await t.run(100)
    expect(guest.room.seats.find((s) => s.n === host.seat)!.out).toBe(false)
    // A place for a seat that is somebody else's.
    const other = guest.room.seats.find((s) => s.n === guest.seat)!.player!.position.clone()
    post(guest, { clock: 1, items: [{ k: 'state', from: host.seat, body: new Writer().u32(9e6).u32(0).u8(1).u8(guest.seat).u8(1).u8(1).i24(9900).i24(0).i24(9900).i16(0).i16(0).i16(0).i16(0).u8(255).i16(0).u8(0).u8(0).u8(0).bytes() }] })
    await t.run(200)
    expect(guest.ctx.player!.position.distanceTo(other)).toBeLessThan(20)
  }, 60_000)

  test('a friend cannot hurt a friend, whatever his browser says', async () => {
    const guest = a.host ? b : a, host = a.host ? a : b, p = guest.ctx.player!
    p.health = p.maxHealth
    // Nobody shoots or bites him in this moment: only what the test sends could take something.
    for (const m of host.ctx.mobs.list) m.position.set(30, 0, 30)
    event(guest, host.seat, blow(guest, host.seat, 1e9))
    guest.page!.post({ t: 'prove' })
    await t.run(30)
    expect(p.health).toBeGreaterThan(p.maxHealth * 0.7)
    t.close()
  }, 60_000)
  const blow = (c: Chair, by: number, amount: number, away = 0) => { const p = c.ctx.player!.position; return new Writer().u8(1).u8(7).u8(c.seat).u16(1).f32(amount).u8(by).u8(0).u32(Math.max(0, Math.round((c.ctx.time.now - away) * 1000))).i24((p.x + away * 5) * 100).i24(p.y * 100).i24(p.z * 100).f32(0).bytes() }

  test('against each other a blow counts once, not for ever, and not from another time or place', async () => {
    const t = await table(ARENA, { seed: 4, kind: 'fight', wire: { ping: 40 }, bots: false }), [a, b] = await t.match(2, { bot: false }) as [Chair, Chair]
    await t.run(1000)
    const p = a.ctx.player!, full = p.maxHealth
    // One second old and five metres away from where he stands now.
    event(a, b.seat, blow(a, b.seat, 60, 1)); await t.run(60)
    expect(p.health).toBe(full)
    event(a, b.seat, blow(a, b.seat, 60)); await t.run(60)
    expect(p.health).toBe(full - 60)
    p.health = full
    // More than a whole health and a quarter in one second comes from no weapon.
    for (let i = 0; i < 20; i++) event(a, b.seat, blow(a, b.seat, 30))
    await t.run(60)
    expect(p.health).toBeGreaterThanOrEqual(full - 90)
    // Nobody hits in somebody else's name, and only the host speaks for enemies.
    const host = a.host ? a : b, guest = a.host ? b : a, q = host.ctx.player!
    q.health = q.maxHealth
    event(host, guest.seat, blow(host, 255, 50)); await t.run(60)
    expect(q.health).toBe(q.maxHealth)
    expect(t.errors()).toEqual([])
    t.close()
  }, 60_000)

  test('the program throws out what the wrong person says', async () => {
    const t = await table(YARD, { seed: 5, wire: { ping: 40 }, bots: false }), [a, b] = await t.match(2) as [Chair, Chair]
    await t.run(2000)
    const guest = a.host ? b : a, host = a.host ? a : b, heard = host.room.proof().heard
    const say = (x: Parameters<typeof writeUp>[0]) => guest.link()?.binary(writeUp(x))
    say({ k: 'keep', era: 1, body: new Writer().value({ gate: -5 }).bytes() })
    say({ k: 'event', to: 255, as: host.seat, era: 1, open: null, body: new Writer().u8(1).u8(1).word('x').u8(0).bytes() })
    say({ k: 'event', to: 255, as: null, era: 9, open: null, body: new Writer().u8(1).u8(1).word('x').u8(0).bytes() })
    await t.run(500)
    expect(host.room.proof().heard).toBeLessThanOrEqual(heard + 12)
    expect(JSON.stringify(host.room.state)).not.toContain('-5')
    expect(t.errors()).toEqual([])
    t.close()
  }, 60_000)
})
