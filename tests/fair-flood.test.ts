import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Contest, Economy } from '../src/lib/types'
import { fairKit, machine, playAgainHere, resetMachine } from './fair-kit'
import { contest, DAY, fees, plan, SOL, wallet } from './kit'

// Somebody comes with hundreds of free wallets. That must neither keep a player who won from being paid within some minutes nor
// use up the machine, and a player we know is never behind a new wallet. The machine takes as long here as a real one: six
// seconds for a visit, and everything else the worker does goes on beside it.

vi.mock('../src/lib/server/ai/again', async (real) => ({ ...(await real<object>()), playAgain: playAgainHere }))

const k = await fairKit('flood')
const { get, all } = k
const MINUTE = 60_000, SECOND = 1000
const ten = (c: Partial<Contest> = {}): Contest => contest({ id: 'ten', name: 'Ten minutes', every: 'minute', step: 10, share: 5, winners: 3, ...c })
const paying = (contests: Contest[], more: Partial<Economy['treasury']> = {}): Partial<Economy> => ({ treasury: plan({ fees: fees({ prizes: 100 }), contests, ...more }) })
/** FLOOD=300 for the numbers in docs/FAIR-PLAY.md. Fewer show the same and are quicker. */
const MANY = Number(process.env.FLOOD ?? 130)
const address = (n: number) => `50.${Math.floor(n / 65536) % 256}.${Math.floor(n / 256) % 256}.${n % 256}`

/** What the machine played, in its order, and how long that took. */
let played: number[] = [], extra = 0, busy = 0
const real = performance.now.bind(performance)
/** A round that is over, as the worker sees it: it looks every two seconds, also while the machine is at work. takes: seconds for a visit. */
function worker(ids: string[], takes: (score: number) => number = () => 6) {
  const loops = async () => { for (const id of ids) await k.rounds.finishRounds(id); await k.treasury.payPending() }
  vi.spyOn(performance, 'now').mockImplementation(() => real() + extra)
  machine.during = async (scores) => {
    const s = takes(Math.max(...scores))
    played.push(Math.max(...scores)); busy += s
    for (let i = 0; i < s; i += 2) { k.pass(2 * SECOND); extra += 2 * SECOND; await loops() }
  }
  return async (most: number, done: () => boolean) => {
    const from = Date.now()
    while (Date.now() - from < most * MINUTE && !done()) { await loops(); if (done()) break; if (!await k.check.checkTapes()) k.pass(2 * SECOND) }
    return Math.round((Date.now() - from) / 1000)
  }
}
beforeEach(() => { played = []; extra = 0; busy = 0; vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { resetMachine(); vi.restoreAllMocks() })

type Page = Awaited<ReturnType<typeof k.open>>
/** Somebody plays while others do, so the clock goes back to where it was. */
async function beside(id: string, w: string, from: string, how: Parameters<Page['run']>, send = true) {
  const at = Date.now(), p = await k.open(id, w, from)
  await p.run(...how)
  if (send) await p.send()
  vi.setSystemTime(at)
  return p
}
const running = (id: string) => get<{ id: string; ends_at: number }>(`SELECT id, ends_at FROM rounds WHERE game_id = ? AND status = 'running' AND kind = 'contest' ORDER BY ends_at LIMIT 1`, id)!
const toEnd = (id: string) => k.pass(running(id).ends_at + 10 * SECOND - Date.now())
const paid = (id: string, round: string) => k.rewards(id).filter((r) => r.round === round && r.status === 'paid').map((r) => r.wallet)
const settled = (round: string) => get<{ status: string }>('SELECT status FROM rounds WHERE id = ?', round)!.status !== 'running'
const outs = (id: string) => Object.fromEntries(all<{ out: string | null; n: number }>(`SELECT COALESCE(out, again, 'open') out, COUNT(*) n FROM fair_runs WHERE game_id = ? GROUP BY 1`, id).map((x) => [x.out, x.n]))

/** A game with two players who hold the coin, and two who hold none and have shown a run in a round before. */
async function game(c: Partial<Contest> = {}, more: Partial<Economy['treasury']> = {}) {
  k.on()
  const holders = [wallet(), wallet()], shown = [wallet(), wallet()]
  const g = await k.game(paying([ten(c)], more), { buyers: holders })
  k.rounds.openRounds(g.id)
  for (const [i, w] of [...holders, ...shown].entries()) await beside(g.id, w, address(9000 + i), [{ score: 50 - i }])
  k.pass(MINUTE); toEnd(g.id); await k.work(g.id, 2)
  k.rounds.openRounds(g.id)
  k.pass(MINUTE)
  return { g, holders, shown }
}

test('five hundred free wallets with cheap tapes in one round of ten minutes', { timeout: 120_000 }, async () => {
  const { g, holders, shown } = await game(), id = running(g.id).id, fresh = wallet()
  const copied = Array.from({ length: 60 }, (_, i) => 300 + i * 310 + ((i * 7919) % 150))
  for (let i = 0; i < 500; i++) {
    const w = wallet(), from = address(i % 100), score = 1000 + i
    if (i % 5 === 0) await beside(g.id, w, from, [{ score }], false)                                     // no tape at all
    if (i % 5 === 1) await beside(g.id, w, from, [{ score, acts: copied }])                              // one tape for all of them
    if (i % 5 === 2) await beside(g.id, w, from, [{ score, tape: { score: 7 } }])                        // a tape with another score on it
    if (i % 5 === 3) await beside(g.id, w, from, [{ score, seconds: 20 }, { lasts: 90 }])                // a game in slow motion
    if (i % 5 === 4) await beside(g.id, w, from, [{ score }])                                            // a real tape and a made-up result
  }
  machine.say = (r) => (r.score >= 1000 ? 3 : r.score)
  const honest = [...holders, ...shown, fresh]
  for (const [i, w] of honest.entries()) await beside(g.id, w, address(9000 + i), [{ score: 90 - i }])
  k.pass(MINUTE)
  // Rank 501 and still asked for a tape.
  expect(get<{ asked: number }>('SELECT asked FROM fair_runs WHERE wallet = ? ORDER BY rowid DESC LIMIT 1', fresh)!.asked).toBe(1)
  toEnd(g.id)
  const go = worker([g.id]), from = real(), took = await go(20, () => paid(g.id, id).length >= 3), ms = real() - from
  expect(paid(g.id, id).sort()).toEqual(honest.slice(0, 3).sort())
  expect(played.slice(0, 3).every((s) => s < 1000)).toBe(true)
  console.log('cheap flood:', { secondsUntilPaid: took, played: played.length, machineSeconds: busy, realMs: Math.round(ms), ...outs(g.id) })
  expect(took).toBeLessThanOrEqual(6 * 60)
  // Only the hundred with a tape of their own, and one of the copies, can cost the machine anything.
  expect(played.filter((s) => s >= 1000).length).toBeLessThanOrEqual(101)
  await k.walletFits(g.id)
})

test('hundreds of connections with tapes of their own, each played for real: the known ones are paid, and the new one with one press', { timeout: 120_000 }, async () => {
  const { g, holders, shown } = await game(), id = running(g.id).id, fresh = wallet()
  for (let i = 0; i < MANY; i++) await beside(g.id, wallet(), address(i), [{ score: 1000 + i, seconds: 20 }])
  machine.say = (r) => (r.score >= 1000 ? 3 : r.score)
  // The new honest player has played for longer than all of them, so his tape comes behind theirs.
  const honest = [...holders, ...shown]
  for (const [i, w] of honest.entries()) await beside(g.id, w, address(9000 + i), [{ score: 90 - i }])
  await beside(g.id, fresh, address(9100), [{ score: 95, seconds: 60 }])
  k.pass(MINUTE); toEnd(g.id)
  const go = worker([g.id]), took = await go(20, () => paid(g.id, id).length >= 3)
  console.log('real flood:', { secondsUntilPaid: took, played: played.length, machineSeconds: busy })
  expect(took).toBeLessThanOrEqual(5 * 60)
  expect(played.slice(0, 4).every((s) => s < 1000)).toBe(true)
  expect(paid(g.id, id).sort()).toEqual(honest.slice(0, 3).sort())
  // Nothing was locked for the others, and the next rounds go on. The machine still gets to him when nobody else waits.
  const mine = () => { const d = get<{ came: string | null; reasons: string }>('SELECT came, reasons FROM fair_doubts WHERE wallet = ? AND game_id = ?', fresh, g.id); return d && { ...d, reasons: JSON.parse(d.reasons) as string[] } }
  expect(mine()).toMatchObject({ came: null, reasons: ['We did not get to this run in time.'] })
  expect((await k.games.playerState(k.row(g.id), fresh)).back).toMatchObject([{ state: 'open', line: expect.stringContaining('That is our fault') }])
  const later = await go(120, () => mine()?.came === 'same')
  console.log('real flood: known after', later, 'seconds more, lines', k.view.fairView().total)
  expect(mine()).toMatchObject({ came: 'same' })
  expect(k.view.fairView().same.find((s) => s.game.id === g.id)).toMatchObject({ runs: 1 })
  // Those that came out the same stand on top, whatever else is on the list.
  expect(k.view.fairView().doubts.find((d) => d.game.id === g.id)).toMatchObject({ wallet: fresh, came: 'same', now: expect.any(Number) })
  await k.view.fairOrder({ do: 'paySame', game: g.id }, 'owner')
  await k.work(g.id, 2)
  expect(k.rewards(g.id).filter((r) => r.wallet === fresh && r.status === 'paid')).toHaveLength(1)
  // The hundreds that gave another score when we got to them. Our own test of the game is fine, so the owner closes them with one press too.
  await go(120, () => !all(`SELECT 1 FROM fair_doubts WHERE game_id = ? AND state = 'open' AND came IS NULL AND why = 'late'`, g.id).length)
  const at = () => k.view.fairView().games.find((x) => x.game.id === g.id)!, lines = () => all(`SELECT 1 FROM fair_doubts WHERE game_id = ? AND state = 'open'`, g.id).length
  expect(at().unproven.runs).toBe(0)
  k.run('INSERT OR REPLACE INTO fair_versions(game_id, n, code, same, at) VALUES(?,?,?,1,?)', g.id, at().version, 'x', Date.now())
  expect(at()).toMatchObject({ tested: true, unproven: { runs: lines(), wallets: lines() } })
  expect(lines()).toBeGreaterThan(MANY / 2)
  await k.view.fairOrder({ do: 'noGame', game: g.id, version: at().version }, 'owner')
  expect(lines()).toBe(0)
  await k.walletFits(g.id)
})

test('hundreds of wallets that bought a coin a minute ago are behind those who have held one for longer', { timeout: 120_000 }, async () => {
  const { g, holders, shown } = await game(), id = running(g.id).id
  // One coin each, and it costs them next to nothing.
  const bots = Array.from({ length: MANY }, wallet)
  for (const w of bots) await k.trade(g.id, w, 'buy', SOL / 1_000_000n)
  for (const [i, w] of bots.entries()) await beside(g.id, w, address(i), [{ score: 1000 + i }])
  machine.say = (r) => (r.score >= 1000 ? 3 : r.score)
  const honest = [...holders, ...shown]
  for (const [i, w] of honest.entries()) await beside(g.id, w, address(9000 + i), [{ score: 90 - i, seconds: 60 }])
  k.pass(MINUTE); toEnd(g.id)
  const go = worker([g.id]), took = await go(40, () => paid(g.id, id).length >= 3)
  console.log('flood of holders:', { secondsUntilPaid: took, played: played.length, machineSeconds: busy })
  expect(played.slice(0, 4).every((s) => s < 1000)).toBe(true)
  expect(paid(g.id, id).sort()).toEqual(honest.slice(0, 3).sort())
  expect(took).toBeLessThanOrEqual(11 * 60)
  expect(all('SELECT 1 FROM fair_late l JOIN runs r ON r.id = l.run_id WHERE l.round_id = ? AND r.score < 1000', id)).toEqual([])
  await k.walletFits(g.id)
})

test('hundreds of wallets with one coin each are behind a new player who bought some after them', { timeout: 120_000 }, async () => {
  const { g } = await game(), id = running(g.id).id, bots = Array.from({ length: MANY }, wallet), honest = [wallet(), wallet(), wallet()]
  for (const w of bots) await k.trade(g.id, w, 'buy', SOL / 1_000_000n)
  for (const [i, w] of bots.entries()) await beside(g.id, w, address(i), [{ score: 1000 + i, seconds: 40 }])
  machine.say = (r) => (r.score >= 1000 ? 3 : r.score)
  k.pass(MINUTE)
  // Nobody of them has played before, and all of them stand below every made-up score.
  for (const w of honest) await k.trade(g.id, w, 'buy', SOL / 100n)
  for (const [i, w] of honest.entries()) await beside(g.id, w, address(9000 + i), [{ score: 90 - i, seconds: 60 }])
  k.pass(MINUTE); toEnd(g.id)
  const go = worker([g.id]), took = await go(40, () => settled(id))
  console.log('one coin each:', { secondsUntilPaid: took, played: played.length, machineSeconds: busy })
  expect(played.slice(0, 3).every((s) => s < 1000)).toBe(true)
  expect(paid(g.id, id).sort()).toEqual([...honest].sort())
  await k.walletFits(g.id)
})

describe('a flood in one game', () => {
  test('does not keep the winners of another one waiting', { timeout: 120_000 }, async () => {
    const a = await game(), b = await game(), id = running(b.g.id).id
    for (let i = 0; i < MANY; i++) await beside(a.g.id, wallet(), address(i), [{ score: 1000 + i }])
    machine.say = (r) => (r.score >= 1000 ? 3 : r.score)
    const who = [...b.holders, ...b.shown], fresh = wallet()
    for (const [i, w] of [...who, fresh].entries()) await beside(b.g.id, w, address(9000 + i), [{ score: 95 - i }])
    k.pass(MINUTE); toEnd(b.g.id)
    const go = worker([a.g.id, b.g.id]), took = await go(20, () => paid(b.g.id, id).length >= 3)
    console.log('the other game:', { secondsUntilPaid: took, played: played.length })
    expect(took).toBeLessThanOrEqual(90)
    expect(paid(b.g.id, id).sort()).toEqual(who.slice(0, 3).sort())
  })

  test('round after round for two hours: every round is paid, and the machine rests in between', { timeout: 180_000 }, async () => {
    // One and a half percent, because all short rounds together pay a fifth of the pot in a day at most.
    const { g, holders, shown } = await game({ share: 1.5 }), honest = [...holders, ...shown], waits: number[] = [], rounds = 12
    for (let i = 0; i < 5; i++) await k.trade(g.id, wallet(), 'buy', 50n * SOL)
    await k.syncGame(g.id); await k.claimGameFees(g.id, { force: true })
    machine.say = (r) => (r.score >= 1000 ? 3 : r.score)
    const go = worker([g.id]), began = Date.now()
    busy = 0
    for (let n = 0; n < rounds; n++) {
      k.rounds.openRounds(g.id)
      const { id, ends_at } = running(g.id)
      for (let i = 0; i < 40; i++) await beside(g.id, wallet(), address(n * 40 + i), [{ score: 1000 + i }])
      for (const [i, w] of honest.entries()) await beside(g.id, w, address(9000 + i), [{ score: 90 - i }])
      // The machine works on what is not due yet when it has nothing else to do.
      await go((ends_at + 10 * SECOND - Date.now()) / MINUTE, () => false)
      waits.push(await go(20, () => settled(id) && paid(g.id, id).length >= 3))
      expect(paid(g.id, id).sort()).toEqual(honest.slice(0, 3).sort())
    }
    const share = busy / ((Date.now() - began) / 1000)
    console.log('two hours:', { waits, busy: `${Math.round(share * 100)} % of the time`, lines: k.view.fairView().total })
    expect(Math.max(...waits)).toBeLessThanOrEqual(6 * 60)
    await k.walletFits(g.id)
  })
})

test('hundreds of wallets that have shown one run each and then send made-up scores are behind the honest ones from the second time on', { timeout: 120_000 }, async () => {
  const { g, shown, holders } = await game({}), bots = Array.from({ length: 30 }, wallet), honest = [...holders, ...shown]
  for (const [i, w] of bots.entries()) await beside(g.id, w, address(i), [{ score: 20 }])
  for (const [i, w] of honest.entries()) await beside(g.id, w, address(9000 + i), [{ score: 90 - i }])
  k.pass(MINUTE); toEnd(g.id); await k.work(g.id, 2)
  machine.say = (r) => (r.score >= 1000 ? 3 : r.score)
  for (let n = 0; n < 2; n++) for (const [i, w] of bots.entries()) await beside(g.id, w, address(i), [{ score: 1000 + i + n * 100 }])
  k.pass(MINUTE); await k.work(g.id)
  k.rounds.openRounds(g.id)
  for (const [i, w] of bots.entries()) await beside(g.id, w, address(i), [{ score: 2000 + i }])
  for (const [i, w] of honest.entries()) await beside(g.id, w, address(9000 + i), [{ score: 90 - i, seconds: 60 }])
  k.pass(MINUTE); toEnd(g.id)
  worker([g.id]); await k.rounds.finishRounds(g.id); await k.check.checkTapes()
  expect(played.slice(0, 4).every((s) => s < 1000)).toBe(true)
})

test('a player with an earlier run that came out the same is never behind a new wallet, whatever he has used of the machine', async () => {
  const { g, shown } = await game()
  // He has used more than half a minute of it today, and broke it once.
  k.run('UPDATE fair_runs SET spent = 40000 WHERE wallet = ? AND game_id = ?', shown[0]!, g.id)
  for (let i = 0; i < 12; i++) await beside(g.id, wallet(), address(i), [{ score: 1000 + i, seconds: 10 }])
  await beside(g.id, shown[0]!, address(9002), [{ score: 90, seconds: 60 }])
  k.run('UPDATE fair_runs SET tries = 1 WHERE wallet = ? AND again IS NULL', shown[0]!)
  k.pass(MINUTE); toEnd(g.id)
  worker([g.id]); await k.rounds.finishRounds(g.id); await k.check.checkTapes()
  expect(played[0]).toBe(90)
  k.pass(DAY)
})
