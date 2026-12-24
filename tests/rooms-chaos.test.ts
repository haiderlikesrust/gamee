import { describe, expect, it } from 'vitest'
import { createBench, factsOf, KINDS, type Bench, type Kind } from '../rooms/kit/bench'
import { last } from '../rooms/kit/games'
import { chance } from '../rooms/kit/time'
import { TIMES } from '../src/lib/rooms'

// People do what they want: come, leave, lose their connection, load again, hide the window, stop saying anything, press
// everything. Whatever happens, every match ends, every receipt can be read by the site, whoever was connected all the
// time saw the same as the others, and in the end the program has forgotten everything.

/** ROOMS_EVENINGS=200 for a long look. */
const EVENINGS = Number(process.env.ROOMS_EVENINGS ?? 12)
type P = ReturnType<Bench['join']>

function evening(seed: number, kind: Kind) {
  const r = chance(seed * 7919), any = <T>(list: readonly T[]) => list[Math.floor(r() * list.length)]!
  const b = createBench({ seed, wire: { ping: any([20, 50, 150, 300]), loss: any([0, 0.01, 0.03]), jitter: 0.2 } })
  const met = any(['open', 'link'] as const), facts = factsOf(kind, { minutes: any([0, 1, 1, 2]), bots: any([true, false]), side: kind === 'last' ? any([1, 1, 2]) : 1 })
  const people: P[] = [], calm = new Map<P, number>(), ids = new Set<string>()
  let code: string | null = null
  const come = () => {
    const p = b.join({ kind, facts, met, room: met === 'link' ? code : null, wire: { ping: any([20, 50, 150, 300, 600]), loss: any([0, 0.02]), jitter: 0.3 }, loads: 200 + r() * 4000, ...(kind === 'last' && r() < 0.1 ? { game: last({ liar: true }) } : {}) })
    people.push(p)
    return p
  }
  const first = come()
  b.time.until(() => first.code !== null, 5000); code = first.code
  for (let i = 0; i < 40; i++) {
    b.time.run(r() * 6000)
    const here = people.filter((p) => p.connected()), p = here.length ? any(here) : null, what = r()
    for (const x of people) for (const a of x.asks) ids.add(a.match)
    if (what < 0.3 && here.length < 9) come()
    else if (!p) come()
    else if (what < 0.45) p.say({ t: 'start' })
    else {
      // What he saw until now can still be compared.
      if (!calm.has(p)) calm.set(p, p.overs.length)
      if (what < 0.55) p.cut(r() * 15_000)
      else if (what < 0.62) p.reload()
      else if (what < 0.68) p.leave()
      else if (what < 0.72) p.close()
      else if (what < 0.8) { p.hide(true); b.time.after(r() * 80_000, () => p.hide(false)) }
      else if (what < 0.85) { p.freeze(); b.time.after(r() * 8000, () => p.freeze(false)) }
      else if (what < 0.9) p.slow(r() < 0.5)
      else if (what < 0.93) p.say({ t: 'over', era: p.room?.era ?? 1 })
      else if (what < 0.96) p.hands.done()
      else p.say({ t: 'way', way: 'team' })
    }
  }
  return { b, people, calm, ids }
}

describe('An evening in which everybody does what he wants', () => {
  for (const kind of KINDS) it(`${kind}: every match ends, every receipt can be read, and the screens agree`, () => {
    let matches = 0, compared = 0
    for (let seed = 1; seed <= EVENINGS; seed++) {
      const { b, people, calm, ids } = evening(seed, kind)
      // Who was never disturbed has the same end of each match on his screen as the others who were not.
      const ends = new Map<string, Set<string>>()
      for (const p of people) for (const o of p.overs.slice(0, calm.get(p))) {
        const id = `${p.code} ${o.match}`
        if (o.digest !== null) { const s = ends.get(id) ?? new Set(); s.add(o.digest); ends.set(id, s); compared++ }
      }
      for (const [id, s] of ends) expect(s.size, `seed ${seed}, match ${id}`).toBe(1)
      for (const p of people) { p.close(); for (const a of p.asks) ids.add(a.match) }
      // The longest match ends after half an hour. ask() reads every answer with the parser of the site.
      expect(b.time.until(() => b.lobby.size().matches === 0, TIMES.match + 10_000), `seed ${seed}`).toBe(true)
      const now = [...ids].map((id) => b.ask(id))
      for (const m of now) if (m) { expect(m.phase, `seed ${seed}`).toBe('over'); expect(m.receipt!.seats.length).toBeGreaterThan(0); matches++ }
      b.sleep(TIMES.receipt + 100_000)
      expect(b.lobby.size(), `seed ${seed}`).toEqual({ people: 0, rooms: 0, matches: 0 })
      expect([...ids].map((id) => b.ask(id)).every((m) => m === null)).toBe(true)
    }
    expect(matches).toBeGreaterThan(EVENINGS); expect(compared).toBeGreaterThan(EVENINGS / 4)
  }, 600_000)
})
