import { expect, test, vi } from 'vitest'
import { contest, fees, plan, rule, tier } from './kit'
import { ROOMS_URL } from './match-real'
import { pretendStage } from './match-stage'
import { matchWorld, PRIZE } from './match-prize-cases'
import { whole, type OurPage } from './together-whole'
import { race } from '../rooms/kit/games'

// One evening of friends who want something out of their private lobby all the same: the real page, the real site and the
// real rooms, every request somebody could send himself, a guest who signs in between, and then on to a public lobby.

const k = await matchWorld('lobby-attack', pretendStage, { ROOMS_URL }), { M, world, worker, rewards, all } = k, W = await whole(k, M), { P: play, R } = W
vi.setConfig({ testTimeout: 90_000 })
const often = { times: 5, per: 'day' } as const
const ECONOMY = {
  tiers: [tier('everyone', 0)],
  rules: [
    rule({ id: 'end', when: { on: 'end' }, then: [{ do: 'coins', coins: 50 }, { do: 'badge', name: 'Was here' }], limit: often }),
    rule({ id: 'far', when: { on: 'score', points: 5 }, then: [{ do: 'coins', coins: 20 }], limit: often }),
    rule({ id: 'won', when: { on: 'won', first: 1 }, then: [{ do: 'coins', coins: 10 }], limit: often }),
  ],
  treasury: plan({ fees: fees({ prizes: 90, burn: 10 }), shop: { prizes: 100, events: 0, burn: 0 }, rulePay: { share: 10, minHold: 0 }, matchPrize: PRIZE, contests: [contest({ id: 'both', name: 'Both', counts: ['alone', 'team', 'versus'] })] }),
}
/** What comes back, or the code of the refusal. */
const answer = (f: () => unknown) => Promise.resolve().then(f).then((x) => x, (e: { code?: string }) => e.code)
const came = (id: string) => ({
  counted: all('SELECT 1 FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.game_id = ? AND s.room = 2 AND r.accepted = 1', id).length,
  hits: all('SELECT 1 FROM rule_hits h JOIN runs r ON r.id = h.ref JOIN sessions s ON s.id = r.session_id WHERE h.game_id = ? AND s.room = 2', id).length,
  gifts: all('SELECT 1 FROM gifts WHERE game_id = ?', id).length, beats: all('SELECT 1 FROM beats WHERE game_id = ?', id).length, prizes: all(`SELECT 1 FROM rounds WHERE game_id = ? AND kind = 'match'`, id).length, rewards: rewards(id).length,
})
const NOTHING = { counted: 0, hits: 0, gifts: 0, beats: 0, prizes: 0, rewards: 0 }

test('friends in a private lobby get nothing out of it, whatever they send, and the same people in public do', async () => {
  const g = await world(4, ECONOMY); W.open(g.id, 'race')
  const row = () => k.row(g.id), page = (w: string | null) => W.page(g.id, { w, kind: 'race', game: race(1500) }), done = (...ps: OurPage[]) => W.pass(150_000, () => ps.every((p) => p.link.view.match?.got?.waits === false))
  const ada = page(g.ws[0]!), bob = page(null)
  ada.link.enter({ want: 'friends' }); await W.pass(5000, () => ada.link.view.step === 'in'); const code = ada.link.view.code!
  bob.link.enter({ want: 'friends', code }); await W.pass(5000, () => bob.link.view.step === 'in'); bob.link.start(); expect(await W.pass(40_000, () => ada.phase() === 'match' && bob.phase() === 'match')).toBe(true)
  const { sessionId, runId } = ada.link.run()!, his = bob.link.run()!
  const asks = {
    end: () => play.endRun(row(), sessionId, runId, { score: 5000 }), start: () => play.startRun(row(), sessionId, g.ws[0]!), seed: () => play.seedFor(row(), sessionId, g.ws[0]!, { visit: 'x'.repeat(24), nth: 1 }),
    use: () => play.consumeItem(row(), sessionId, runId, 'x'), save: () => play.keepSave(row(), g.ws[0]!, '20.0.0.0', { sessionId, rev: 1, text: '{}' }),
    points: () => play.ruleInRun(row(), sessionId, runId, 'far'), won: () => play.ruleInRun(row(), sessionId, runId, 'won'), his: () => play.ruleInRun(row(), his.sessionId, runId, 'far'),
  }
  for (const [what, back] of [['end', 'in_a_match'], ['start', 'in_a_match'], ['seed', {}], ['use', 'in_a_match'], ['save', 'in_a_match'], ['points', { hits: [] }], ['won', { hits: [] }], ['his', 'no_run']] as const) expect(await answer(asks[what]), what).toEqual(back)
  // The guest signs in while it runs. Somebody uses the session of the private lobby to ask for a place in a public one.
  bob.now({ wallet: g.ws[1]! }); bob.link.renew(); await W.pass(1000)
  const other = await R.enterRoom(row(), { want: 'open', sessionId }, g.ws[0]!, ada.from); expect('session' in other && other.session.sessionId).not.toBe(sessionId)
  expect(all('SELECT room FROM sessions WHERE id = ?', sessionId)).toEqual([{ room: 2 }])
  expect(await done(ada, bob)).toBe(true); for (const p of [ada, bob]) expect(p.link.view.match!.got).toEqual({ waits: false, place: null, won: false, prize: 0, lines: [], why: 'link' })
  await worker(g.id); expect(await answer(asks.points)).toBe('run_over'); expect(await answer(asks.end)).toBe('in_a_match'); expect(came(g.id)).toEqual(NOTHING)

  // Now both have a wallet. Half a day later the contest is settled, with nobody in it.
  bob.link.start(); expect(await W.pass(40_000, () => ada.link.view.match?.n === 2 && ada.phase() === 'match')).toBe(true); expect(await done(ada, bob)).toBe(true); await worker(g.id)
  k.pass(13 * 3_600_000); await k.rounds.finishRounds(g.id); await worker(g.id); expect(came(g.id)).toEqual(NOTHING); await k.walletFits(g.id)

  // On to a stranger in a public lobby, together. That counts, and nothing of before counts with it.
  const cat = page(g.ws[2]!); cat.link.enter({ want: 'open' }); await W.pass(3000)
  for (const p of [ada, bob]) { p.link.leave(); p.link.enter({ want: 'any', party: code }) }
  expect(await W.pass(60_000, () => [ada, bob, cat].every((p) => p.phase() === 'match' && p.link.view.code === cat.link.view.code))).toBe(true); expect(ada.link.view.match!.worth).toMatchObject({ counts: 'all' })
  expect(await done(ada, bob, cat)).toBe(true); await worker(g.id)
  const now = came(g.id); expect(now).toMatchObject({ counted: 0, hits: 0, prizes: 1 }); expect(now.gifts).toBeGreaterThanOrEqual(3); expect(now.beats).toBeGreaterThan(0)
  const seat = ada.link.view.session!.sessionId, back = await R.enterRoom(row(), { want: 'friends', sessionId: seat }, g.ws[0]!, ada.from); expect('session' in back && back.session.sessionId).not.toBe(seat)
  await k.walletFits(g.id)
})
