import { expect, it, vi } from 'vitest'
import { createBench, factsOf } from '../rooms/kit/bench'
import type { Room } from '../rooms/room'

// A fault in one room. Whatever part of it breaks, and whoever asked for it, only this room ends.

const broken = vi.hoisted(() => ({ rooms: [] as Room[], code: '', part: '' }))
vi.mock('../rooms/room', async (original) => {
  const { createRoom } = await original<typeof import('../rooms/room')>()
  return { createRoom: (o: Parameters<typeof createRoom>[0]) => {
    const room = createRoom(o)
    return new Proxy(room, { get(r, k) { const real = Reflect.get(r, k); return typeof real === 'function' ? (...a: unknown[]) => { if (broken.code === r.code && broken.part === k) throw new Error(`${String(k)} is broken`); return (real as (...a: unknown[]) => unknown)(...a) } : real } })
  } }
})

for (const part of ['tick', 'enter', 'text', 'binary', 'lost', 'renew', 'suits', 'look', 'sits', 'has', 'busy', 'one', 'forgotten', 'rest', 'halt'] as const) {
  it(`${part}: only this room ends, whoever is in it is sent to another one, and the others play on`, () => {
    const faults: string[] = [], b = createBench({ seed: 4, oops: (e) => { faults.push((e as Error).message) } }), facts = factsOf('fight', { minutes: 1 })
    const strangers = [0, 1].map(() => b.join({ kind: 'fight', facts })), others = [0, 1].map((i) => b.join({ kind: 'fight', facts, met: 'link', room: '0000000001', p: `friend-number-00${i}` }))
    b.time.run(2000); others[0]!.say({ t: 'start' }); expect(b.time.until(() => [...strangers, ...others].every((p) => p.room?.phase === 'match'), 30_000)).toBe(true); b.time.run(2000)
    const [bad, good] = [strangers[0]!.asks[0]!.match, others[0]!.asks[0]!.match]; broken.code = strangers[0]!.code!; broken.part = part
    // Everything that can happen: new people, somebody who comes back, questions of the site, a stop.
    strangers[0]!.say({ t: 'ticket', ticket: b.site.seal(b.site.ticket(facts, { p: strangers[0]!.p })) }); const late = b.join({ kind: 'fight', facts }); b.time.run(300); strangers[0]!.cut(200); strangers[1]!.cut(400, 100); b.time.run(3000)
    b.lobby.look('pretend', broken.code, b.time.now()); b.lobby.matches([bad, good], b.time.now()); b.lobby.left(b.time.now()); b.lobby.size(); b.time.run(12_000)
    expect(late.connected()).toBe(true); expect(b.ask(good)).toMatchObject({ phase: 'match' })
    b.lobby.rest(); b.time.run(200); b.lobby.halt(b.time.now()); b.time.run(200)
    expect(faults).toContain(`${part} is broken`); expect(b.lobby.matches([bad], b.time.now())).toEqual([null])
    b.time.run(4000); expect(b.ask(good)).toMatchObject({ phase: 'over', receipt: { why: 'restart' } }); for (const p of others) expect(p.overs).toMatchObject([{ why: 'restart' }])
    broken.part = ''
  })
}
