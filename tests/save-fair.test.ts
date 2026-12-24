import { afterEach, expect, test, vi } from 'vitest'
import { fairKit, machine, playAgainHere, resetMachine } from './fair-kit'
import { contest, fees, plan, wallet } from './kit'

// Runs that go on from saved progress, on the same tape as the ranked ones. The machine that plays runs again is a pretend one
// here, and like the real one it says -1 for a run that went on.

vi.mock('../src/lib/server/ai/again', async (real) => ({ ...(await real<object>()), playAgain: playAgainHere }))

const k = await fairKit('save-fair')
const SECOND = 1000
const paying = (winners: number) => ({ treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest({ id: 'ten', name: 'Ten minutes', every: 'minute', step: 20, share: 5, winners })] }) })
const toEnd = (id: string) => { const r = k.get<{ ends_at: number }>(`SELECT ends_at FROM rounds WHERE game_id = ? AND status = 'running' ORDER BY ends_at LIMIT 1`, id)!; k.pass(r.ends_at + 11 * SECOND - Date.now()) }
afterEach(() => { resetMachine(); vi.restoreAllMocks() })

test('a run that went on never comes out the same, whatever it scored', async () => {
  const { parseAgain } = await import('../src/lib/server/ai/again')
  const run = { score: 700, said: 700, apart: null }, of = (...runs: object[]) => parseAgain({ t: 'againEnd', why: 'end', ms: 5, runs })
  expect(of(run, { ...run, carried: true })).toMatchObject({ ok: true, runs: [{ score: 700, said: 700 }, { score: -1, said: 700 }] })
})

test('a ranked run after some that went on is paid as fast as any other, and the game is not at fault', async () => {
  k.on()
  const who = Array.from({ length: 6 }, wallet), g = await k.game(paying(6), { buyers: who })
  k.rounds.openRounds(g.id)
  machine.say = (r) => (r.run === 0 ? -1 : r.score)
  for (const [i, w] of who.entries()) {
    const p = await k.open(g.id, w)
    const on = await p.run({ score: 9000 }, { carried: true })
    // Nobody asks for the tape of a run that counts nowhere.
    expect(on).toMatchObject({ accepted: false, reason: k.play.CARRIED })
    expect(on.tape ?? null).toBeNull()
    expect(await p.run({ score: 600 - i })).toMatchObject({ accepted: true, tape: { upTo: 2 } })
    expect(await p.send()).toBe(2)
    expect(k.get('SELECT score, plain, fair, accepted FROM runs WHERE id = ?', on.runId)).toEqual({ score: null, plain: null, fair: null, accepted: 0 })
  }
  toEnd(g.id)
  await k.work(g.id)
  expect(k.rewards(g.id)).toMatchObject(who.map((w, i) => ({ wallet: w, rank: i + 1, status: 'paid' })))
  expect(k.all('SELECT nth, again, COUNT(*) n FROM fair_runs WHERE game_id = ? GROUP BY nth, again ORDER BY nth', g.id)).toEqual([{ nth: 1, again: null, n: 6 }, { nth: 2, again: 'same', n: 6 }])
  expect(k.view.fairView().games.find((x) => x.game.id === g.id) ?? { other: 0, atFault: false }).toMatchObject({ other: 0, atFault: false })
  expect(k.games.gameDetail(k.row(g.id)).versions[0]).not.toHaveProperty('byHand')
  await k.walletFits(g.id)
})

test('whoever goes on and says that it was from the start has no place, and a person looks at it', async () => {
  k.on()
  const who = Array.from({ length: 4 }, wallet), g = await k.game(paying(4), { buyers: who })
  k.rounds.openRounds(g.id)
  machine.say = (r) => (r.score === 9000 ? -1 : r.score)
  for (const [i, w] of who.entries()) { const p = await k.open(g.id, w); await p.run({ score: i === 0 ? 9000 : 100 - i }); await p.send() }
  toEnd(g.id)
  await k.work(g.id)
  k.pass(120 * SECOND)
  await k.work(g.id)
  expect(k.rewards(g.id).map((r) => [r.wallet, r.status])).toEqual(who.slice(1).map((w) => [w, 'paid']))
  expect(k.view.fairView().doubts.filter((d) => d.game.id === g.id)).toMatchObject([{ wallet: who[0], score: 9000, ours: -1 }])
  await k.walletFits(g.id)
})
