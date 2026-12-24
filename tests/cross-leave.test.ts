import { describe, expect, it } from 'vitest'
import { createBench, formatFacts, type Bench } from '../rooms/kit/bench'
import type { MakeGame } from '../rooms/kit/games'
import { settle, type MatchFormat } from '../src/lib/match'
import { judge, type Known } from '../src/lib/matches'

// What the real program writes down about somebody who leaves, read by the real judge. Each of them was tested with
// pretend words of the other one before.

type P = ReturnType<Bench['join']>
const calm: MakeGame = (s) => ({ on() {}, think() {}, state: () => new Uint8Array(28), seen() {}, score: () => 0, places: () => Array.from({ length: 24 }, (_, i) => (s.seats.includes(i) ? 1 : 0)), digest: () => '' })
const equal = (of: number, rounds: number): MatchFormat => settle({ id: 'duel', name: 'Duel', sides: { as: 'equal', of, count: 2 }, goal: { is: 'last' }, people: { least: 2, most: of * 2 }, rounds: { of: rounds, win: 'best', swap: false }, fill: 0, time: { minutes: 1, up: 'best' } }).format, duel = (of: number) => equal(1, of)
const known = (n: number): Known[] => Array.from({ length: n }, (_, i) => ({ wallet: `w${i}`, from: `1.${i}`, holds: true, barred: false }))
const runs = (b: Bench, ps: P[]) => expect(b.time.until(() => ps.every((p) => p.room?.phase === 'match'), 30_000)).toBe(true)
const strangers = (b: Bench, f: MatchFormat, n: number) => Array.from({ length: n }, () => { const p = b.join({ facts: formatFacts([f]), game: calm }); b.time.run(200); return p })
const sideOf = (p: P) => p.more!.sides![p.seats.indexOf(p.seat)]!
const fall = (p: P) => { p.hands.send('fell'); p.hands.done() }

/** Two strangers in a match of rounds. The first one wins `ahead` rounds, the other one `behind`, and then the first one goes. */
function whoWins(of: number, ahead: number, behind: number) {
  const b = createBench({ seed: 11 }), ps = strangers(b, duel(of), 2) as [P, P]
  runs(b, ps)
  const id = ps[0].asks[0]!.match
  for (let i = 0; i < ahead + behind; i++) { b.time.run(12_000); fall(ps[i < ahead ? 1 : 0]); expect(b.time.until(() => ps.every((p) => p.more!.round === i + 1), 5000)).toBe(true); runs(b, ps) }
  b.time.run(12_000)
  ps[0].say({ t: 'leave' })
  b.time.run(12_000)
  const r = b.receipt(id), j = judge(r, known(2)), stayed = r.seats.findIndex((s) => s.seat === ps[1].seat)
  return { r, won: j.won.map((i) => (i === stayed ? 'stayed' : 'left')) }
}

describe('somebody leaves a match of rounds', () => {
  it('ahead by one round: whoever stays has won', () => { expect(whoWins(3, 1, 0).won).toEqual(['stayed']) })
  it('ahead by two rounds: nobody wins by going in the second in which he is ahead', () => { expect(whoWins(5, 2, 0).won).toEqual(['stayed']); expect(whoWins(7, 3, 1).won).toEqual(['stayed']) })
  it('behind: the same', () => { expect(whoWins(5, 0, 1).won).toEqual(['stayed']) })
})

describe('somebody leaves a side', () => {
  /** Two against two. Returns whether the one who goes and the one who stays beside him have won. */
  function pair(rounds: number, goes: 'standing' | 'beaten', later: number) {
    const b = createBench({ seed: 12 }), ps = strangers(b, equal(2, rounds), 4); runs(b, ps)
    const id = ps[0]!.asks[0]!.match, [a, mate] = ps.filter((p) => sideOf(p) === 0) as [P, P], others = ps.filter((p) => sideOf(p) === 1)
    b.time.run(20_000); if (goes === 'beaten') { fall(a); b.time.run(3000) } a.say({ t: 'leave' }); b.time.run(15_000)
    for (let i = 0; i <= later; i++) { for (const p of others) fall(p); b.time.run(15_000) }
    const r = b.receipt(id), j = judge(r, known(4)), won = (p: P) => j.won.some((i) => r.seats[i]!.seat === p.seat)
    return { went: won(a), stayed: won(mate), any: j.won.length }
  }
  it('while he stood: his friend wins without him', () => { expect(pair(1, 'standing', 0)).toEqual({ went: false, stayed: true, any: 1 }) })
  it('beaten first: he has won with his side, and the page can be closed', () => { expect(pair(1, 'beaten', 0)).toEqual({ went: true, stayed: true, any: 2 }) })
  it('beaten in the first of several rounds: he was not in the others', () => { expect(pair(3, 'beaten', 1)).toEqual({ went: false, stayed: true, any: 1 }) })
})
