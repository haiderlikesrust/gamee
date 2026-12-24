import { describe, expect, test, vi } from 'vitest'
import { answer, briefOf, isLock, moveOn, offersOf, openQuestions, type Ask } from '../src/lib/brief'
import { openIn } from '../src/lib/lock'
import { blankEconomy } from '../src/lib/rules'
import type { Draft, GamePlan } from '../src/lib/types'
import { kit, wallet } from './kit'

// The lock of a launch and the contests in minutes and hours were made side by side. A contest or an event that can be
// paid is possible, so it never keeps a coin from being launched. A promise that is bigger than that still does.

const k = await kit('lock-times')
const { CAN, CAN_IDS, canHere, PLAIN } = await import('../src/lib/server/ai/ask/can')
const { missingKind } = await import('../src/lib/server/ai/ask/kinds')
const { isStop, wishesAbout, wishesOf, withLocks } = await import('../src/lib/server/ai/ask/locks')
const { checkAnswer } = await import('../src/lib/server/ai/ask/model')
const { deskFor } = await import('../src/lib/server/ai/ask')
const { askWithLocks, checkAdded, openLines, openRequest, startOf } = await import('../src/lib/server/ai/lock')
const { paidIn } = await import('../src/lib/server/ai/read/prompt')
const { kindSaid, planFor, templateFromWords, templateManifest } = await import('../src/lib/server/ai/plan')
const { POST: planRoute } = await import('../src/app/api/plan/route')
const { saveImage } = await import('../src/lib/server/uploads')
const { default: sharp } = await import('sharp')

const SHOOTER = 'A shooter in an old mall where you hold out against waves of robots.'
const OWNER = 'make me a multiplayer cod like pvp game and last one to survive wins fee pot. every 10 minutes the best 3 share 5% of the prize pot'
const read = async (prompt: string) => askWithLocks(prompt, startOf(await planFor(prompt, { mayUseModel: false })), { mayUseModel: false })

const POSSIBLE = [
  'Weekly leaderboard, top 5 get paid from the pot, sunday reset.', 'Bosses pay 500 coins and on top the 3 best of the day split 10% of the pot.', 'Every day the best 3 get something from the pot.',
  'Every 10 minutes the best 3 share 5% of the prize pot.', 'Every 10 minutes the best 3 players share 5% of the pot.', 'Every hour the top 3 win 5% of the prize pot.', '5% of the pot goes to the best 3 every hour.', 'Every 30 min the best 3 get a part of the prize pot.', 'Every hour the best 3 get 5% of the fee pot.',
  'Top 3 players per hour win coins.', 'The top 10 players in each round win coins.', 'An hourly tournament between all players.', 'A contest every hour where all players compete for 5% of the pot.', 'Every 10 minutes 5 winners share 4% of the prize pot.', 'Every week the best 3 share a third of the pot.',
  '30 minutes after the launch, a tournament for one hour, the top 5 players win 15% of the prize pot.', '2 hours after launch a contest for 30 minutes, best 3 players share 10%.',
  'Jede Stunde gewinnen die besten 3 Spieler 5% vom Topf.', 'Cada hora los mejores 3 jugadores ganan el 5% del bote.', 'Toutes les 30 minutes les 3 meilleurs joueurs gagnent 5% de la cagnotte.', 'A cada hora os 3 melhores jogadores ganham moedas.',
]
/** Possible, only not quite as it stands there. */
const HELD = [
  ['Every 5 minutes the best 3 share 5% of the pot.', 'every 10 minutes'], ['Every hour the best 30 share 5% of the pot.', '10 winners'], ['Every hour the best 3 share the prize pot.', '5% of the prize pot, never all of it'],
  ['30 minutes after the launch a tournament for one hour, the best 5 share the prize pot.', '20% of the prize pot'],
]
const TOO_MUCH = ['Every hour the best 3 share 60% of the prize pot.', 'Every hour the top 3 share a third of the pot.', 'Every 10 minutes the winner takes the pot.', 'Every hour the best 3 share the whole pot.', 'Every hour the best 3 share the trading fees.', '30 minutes after the launch, a tournament for one hour, the winner gets 90% of the prize pot.', 'The best 3 get 5% of the trading fees every day.']

describe('a contest or an event with a time', () => {
  test.each(POSSIBLE)('never locks a launch: %s', async (text) => {
    const a = await read(`${SHOOTER} ${text}`)
    expect([a.wishes, openIn(a, {}), a.missing]).toEqual([[], [], undefined])
    // The same words where buyers read them, and in a rule or a wish for a build step.
    expect(wishesAbout({ name: '', description: text, wishes: [text], rules: [text] })).toEqual([])
  })
  test('also when it is pasted over two lines', () => {
    expect(wishesOf(`${SHOOTER}\nevery 10 minutes the best 3 players\nshare 5% of the prize pot\nand no multiplayer`)).toEqual([])
    expect(wishesOf('A shooter\nevery hour the best 3 share 60%\nof the prize pot').map((w) => w.id)).toEqual(['pot'])
  })
  test.each(HELD)('is held to the limits, and that is said: %s', async (text, says) => {
    const a = await read(`${SHOOTER} ${text}`)
    expect(openIn(a, {})).toEqual([])
    expect(a.offers).toHaveLength(1)
    expect(a.notes).toEqual([{ id: 'rule', wish: text.replace(/\.$/, ''), says: expect.stringContaining(says) }])
  })
  test.each(TOO_MUCH)('a promise nobody can keep still does: %s', async (text) => {
    expect(openIn(await read(`${SHOOTER} ${text}`), {}).map((o) => o.id)).toEqual(['pot'])
  })
  test('other players who are really there are still found beside it', () => {
    for (const text of ['The top 3 players of every hour win, and you play it online with friends', 'Best 10 players per match', '4 players per team fight each other, the best 3 of every hour win', 'Every hour a tournament between teams of players', 'Top 4 players in one lobby']) expect(wishesOf(text).map((w) => w.id), text).toEqual(['together'])
  })
  test('a model that calls it impossible does not lock it either', async () => {
    const prompt = `${SHOOTER} Every 10 minutes the best 3 share 5% of the prize pot.`, { moments, look, without } = templateManifest('fps')
    const d = deskFor(prompt, { template: 'fps', close: true }, moments, { look, without })
    const say = (id: string, n: number) => ({ understood: 'A shooter in an old mall, with waves of robots.', game: 'A shooter in an old mall against waves of robots.', questions: [], wishes: [1, 2].map((i) => ({ n: i, as: i === n ? 'cannot' : 'game', id: i === n ? id : '', line: '' })) })
    const [first, contest] = [SHOOTER.slice(0, -1), 'Every 10 minutes the best 3 share 5% of the prize pot']
    const told = (id: string, n: number) => { const r = checkAnswer(say(id, n), d, [first, contest], [], false); if (!('ok' in r)) throw new Error(r.problems); return withLocks({ ...(r.ok as unknown as Ask), kind: 'fps', offers: [], coins: [], loose: [], settled: [], by: 'model' }, prompt).wishes!.map((w) => [w.id, w.quotes]) }
    expect(told('pot', 2)).toEqual([])
    // What it finds elsewhere counts as before.
    expect(told('saves', 1)).toEqual([['saves', [first]]])
  })
  test('nor does one that calls a rule on the page impossible, as long as nothing more is asked for', () => {
    const { moments, look, without } = templateManifest('fps'), made = { look, without }
    const told = (paid: string, id: string) => {
      const prompt = `${SHOOTER} ${paid}`, d = deskFor(prompt, { template: 'fps', close: true }, moments, made)
      const raw = { understood: 'A shooter in an old mall, with waves of robots.', game: 'A shooter in an old mall against waves of robots.', questions: [], wishes: [1, 2].map((n) => ({ n, as: n === 2 ? 'cannot' : 'game', id: n === 2 ? id : '', line: '' })) }
      const r = checkAnswer(raw, d, [SHOOTER.slice(0, -1), paid.replace(/\.$/, '')], [], false)
      if (!('ok' in r)) throw new Error(r.problems)
      return withLocks({ ...(r.ok as unknown as Ask), kind: 'fps', offers: [], coins: [], loose: [], settled: [], by: 'model' }, prompt, { made, paid: paidIn(prompt, moments, without) }).wishes!.map((w) => w.id)
    }
    for (const id of ['luck', 'othermoney', 'entry', 'pot']) expect(told('Every headshot pays 5 coins.', id), id).toEqual([])
    // The first one to do it is a promise that nobody can win, and other people are no money.
    expect(told('The first player ever who beats the boss gets 5000 coins.', 'first')).toEqual(['first'])
    expect(told('Every headshot pays 5 coins.', 'saves')).toEqual(['saves'])
  })
  test('coins that are paid for a race are no entry fee, and an entry fee still is one', async () => {
    const text = 'mario kart but with shopping carts in a parking garage. 30 coins a race, 150 if u win', a = await askWithLocks(text, { template: 'racer', close: true }, { mayUseModel: false })
    expect([a.wishes!.map((w) => w.id), openIn(a, {})]).toEqual([[], []])
    for (const fee of ['It costs 30 coins a race to enter.', 'Pay 30 coins a race and win 100 coins.']) expect(openIn(await askWithLocks(`A kart race in a garage. ${fee}`, { template: 'racer', close: true }, { mayUseModel: false }), {}).map((o) => o.id), fee).toEqual(['entry'])
  })
  test('the sentence of the owner: two questions, and what they wrote about 10 minutes is on offer', async () => {
    const a = await read(OWNER)
    expect(a.missing).toBeUndefined()
    expect(a.wishes!.map((w) => [w.id, w.quotes])).toEqual([['together', ['multiplayer', 'pvp']], ['pot', ['wins fee pot']]])
    expect(a.coins).toEqual(['every 10 minutes the best 3 share 5% of the prize pot'])
    expect(a.offers).toMatchObject([{ kind: 'contest', every: 'minute', step: 10, winners: 3 }])
    let t = moveOn(null, OWNER, a)
    for (const q of openQuestions(t).filter(isLock)) t = answer(t, { question: q, pick: q.answers.at(-1)!.id })
    expect(openIn(a, { not: briefOf(t).not })).toEqual([])
    expect(offersOf(t).offers).toHaveLength(1)
  })
  test('it launches', async () => {
    const logo = await saveImage(await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2a9fd6' } }).png().toBuffer(), { width: 512, height: 512 })
    const draft = (prompt: string): Draft => ({ name: 'Mall Watch', symbol: 'MALL', description: 'Every hour the best 3 players share 5% of the prize pot.', links: {}, builder: 'claude', higgsfield: false, plugins: {}, logo, prompt, economy: blankEconomy(), settings: { dials: {}, look: {}, minutes: 0, news: '', wishes: {}, never: '' } })
    const p = await k.launch.prepareLaunch(draft(`${SHOOTER} ${POSSIBLE[0]} ${POSSIBLE[12]}`), wallet(), 0n)
    expect(k.row(p.gameId).status).toBe('launching')
    await expect(k.launch.prepareLaunch(draft(`${SHOOTER} ${TOO_MUCH[0]}`), wallet(), 0n)).rejects.toMatchObject({ status: 409, code: 'open_wish' })
  })
})

describe('whether a game of ours fits is decided in one place', () => {
  const plan = async (prompt: string, start?: string) => (await (await planRoute(new Request('http://localhost:3101/api/plan', { method: 'POST', body: JSON.stringify({ prompt, start }), headers: { origin: 'http://localhost:3101' } }), { params: Promise.resolve({}) })).json() as { plan: GamePlan }).plan
  test('words about coins do not make a shooter unclear', async () => {
    for (const text of [OWNER, OWNER.split('.')[0]!, `a cod like game. ${POSSIBLE[12]} ${POSSIBLE[2]}`]) {
      expect(templateFromWords(text), text).toEqual({ template: 'fps', clear: true })
      expect(await plan(text), text).toMatchObject({ template: 'fps', fit: 'good', ours: true })
    }
    // A contest that names a kind of game still says so, and so does what stands around it.
    expect(kindSaid('an hourly drift race for the top 3')).toMatchObject({ template: 'racer', own: true })
    expect(templateFromWords('mini golf on the moon. every hour the best 3 share 5% of the pot')).toEqual(templateFromWords('mini golf on the moon.'))
    expect(kindSaid('every 10 minutes the best 3 share 5% of the prize pot').found).toBe(false)
  })
  test('the page hears what the launch would say', async () => {
    const { TEXTS } = { TEXTS: [OWNER, SHOOTER, 'a cozy fishing game', 'poker night with sharks', 'eeee e ee e', 'racing where you bet coins on yourself', 'a very long evening in an old house at the sea where you walk around, look at pictures, listen to the rain and shoot one ghost', 'something with animals and a hat'] }
    for (const text of TEXTS) expect([text, (await plan(text)).ours]).toEqual([text, await missingKind(text) === null])
  })
})

describe('what a game can do is asked in one place', () => {
  const ALONE = { ...PLAIN, rooms: [] }, WITH_ROOMS = { ...PLAIN, rooms: [{ way: 'versus' as const, most: 8, line: 'Up to {n} people.', bots: true }] }
  const text = 'A shooter with my friends and voice chat'
  test('playing together depends on the game, everything else on the site', () => {
    expect(CAN_IDS.filter((id) => canHere(id, WITH_ROOMS) !== canHere(id))).toEqual(['together', 'write'])
    expect([canHere('together'), canHere('together', ALONE), isStop('together', ALONE), isStop('together', WITH_ROOMS)]).toEqual([false, false, true, false])
    CAN.together.can = true
    try { expect(isStop('together')).toBe(false) } finally { CAN.together.can = false }
  })
  test('every door of the lock goes by it', async () => {
    expect([wishesOf(text), wishesOf(text, false, ALONE), wishesOf(text, false, WITH_ROOMS)].map((w) => w.map((x) => x.id))).toEqual([['together', 'chat'], ['together', 'chat'], ['chat']])
    const ask = await read(text)
    expect(withLocks(ask, text, { made: WITH_ROOMS, about: { name: 'PvP Arena', description: '', wishes: [], rules: [] } }).wishes!.map((w) => w.id)).toEqual(['chat'])
    const brief = { game: 'Players join over the internet with their friends.', must: [], not: [] }
    expect([openLines(brief), openLines(brief, undefined, '', WITH_ROOMS)].map((o) => o.length)).toEqual([1, 0])
    expect([openRequest('Let me play with my friends', [])?.id, openRequest('Let me play with my friends', [], WITH_ROOMS)]).toEqual(['together', undefined])
    const added = { wishes: ['Two players on one screen'], rules: [] }
    expect(() => checkAdded({ wishes: [], rules: [] }, added)).toThrow(/cannot be built/)
    expect(() => checkAdded({ wishes: [], rules: [] }, added, WITH_ROOMS)).not.toThrow()
  })
})

// A circle between these files only shows in the production build, where another file comes first than in the tests.
describe('every file of the planner and the questions can be the first one that is loaded', () => {
  const files = import.meta.glob(['../src/lib/server/ai/{plan,plan-packs,lock}.ts', '../src/lib/server/ai/{ask,read}/*.ts'])
  test.each(Object.keys(files))('%s', async (file) => {
    vi.resetModules()
    await expect(files[file]!()).resolves.toBeTruthy()
  })
})
