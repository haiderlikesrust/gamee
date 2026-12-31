import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, test } from 'vitest'
import { answer, briefOf, isLock, moveOn, openQuestions, questionsOf, type Ask, type Brief, type Given, type Question, type Talk } from '../src/lib/brief'
import { openIn } from '../src/lib/lock'
import { blankEconomy } from '../src/lib/rules'
import type { Draft, TemplateId } from '../src/lib/types'
import { kit, wallet } from './kit'

// No coin without a game that can be built: what has to be settled before a launch, and that the server asks the same.

const k = await kit('lock')
const { CAN, CAN_IDS, cannotIn } = await import('../src/lib/server/ai/ask/can')
const { LOCKS, wishesOf } = await import('../src/lib/server/ai/ask/locks')
const { missingKind } = await import('../src/lib/server/ai/ask/kinds')
const { askWithLocks, openLines, startOf } = await import('../src/lib/server/ai/lock')
const { planFor } = await import('../src/lib/server/ai/plan')
const { templatesOnDisk } = await import('../src/lib/server/ai/templates')
const B = await import('../src/lib/server/brief')
const { saveImage } = await import('../src/lib/server/uploads')
const { default: sharp } = await import('sharp')

const OWNER = 'make me a multiplayer cod like pvp game and last one to survive wins fee pot'
const read = async (prompt: string, start?: TemplateId) => askWithLocks(prompt, startOf(await planFor(prompt, { mayUseModel: false, start })), { mayUseModel: false })
const locks = (a: Ask) => a.questions.filter(isLock)
/** Answers everything that has to be settled in the same way. */
const settle = (a: Ask, how: (q: Question) => Omit<Given, 'question'>, start?: TemplateId): Talk => {
  let t: Talk = { ...moveOn(null, 'x', a), start }
  for (const q of questionsOf(t).filter(isLock)) t = answer(t, { question: q, ...how(q) })
  return t
}

const TEXTS = [
  OWNER, 'co-op dungeon crawler with friends, loot, a boss on every floor, top 3 every day win coins', '3v3 football with power ups',
  'battle royale 100 players real money entry fee winner takes all', 'gta style open world city with cars, police chases and online multiplayer with voice chat',
  'a casino with slot machines and roulette where you can win SOL', 'first player to reach level 50 gets 1000000 coins', 'every time someone buys the coin a monster spawns in the arena',
  'give 5% of fees to holders and airdrop to top players', 'I want a game where you play as Elon Musk on Mars', 'make a mobile app game like flappy bird',
  'a farm where my progress is saved and I can visit the farms of my friends', 'skateboard game, players make levels and share them with a level editor, vr support',
  'racing where you bet coins on yourself and pay 5 coins to enter', 'un juego de disparos en una ciudad abandonada con mis amigos', 'mach mir ein rennspiel mit traktoren, wer gewinnt bekommt den ganzen topf',
  'a shooter with nude trump, voice chat, saved progress, players bet SOL, refer friends and get coins, first player to win gets 100 coins, 5% to me',
]

describe('which wishes have to be settled', () => {
  test('every entry of can.ts says whether it stops a launch, and why', () => {
    const by = (stops: string | null) => CAN_IDS.filter((id) => LOCKS[id].stops === stops).toSorted()
    expect(by('game')).toEqual(['adult', 'armed-extras', 'armed-gun', 'armed-out', 'bike-extras', 'bike-field', 'bike-ride', 'bike-tune', 'boat-extras', 'boat-field', 'boat-ride', 'boat-sea', 'boat-sky', 'boat-tune', 'chat', 'common', 'device', 'format', 'hunt-arms', 'hunt-extras', 'hunt-land', 'hunt-prey', 'hunt-rivals', 'hunt-size', 'hunt-sky', 'internet', 'making', 'people', 'plane-extras', 'plane-field', 'plane-land', 'plane-ride', 'plane-sky', 'plane-tune', 'platform', 'price', 'race-arms', 'race-damage', 'race-field', 'race-ride', 'race-road', 'race-sky', 'race-tune', 'saves', 'together', 'trade', 'write'])
    expect(by('money')).toEqual(['entry', 'first', 'holders', 'invites', 'luck', 'othermoney', 'pot', 'self'])
    expect(by(null)).toEqual(['admin', 'brands', 'files', 'flat', 'look', 'paying'])
    for (const id of CAN_IDS) expect(LOCKS[id].why.length, id).toBeGreaterThan(20)
  })
  test('what is offered instead can be built', () => {
    for (const id of CAN_IDS) for (const [text, line] of LOCKS[id].ways ?? []) expect([id, wishesOf(text, true), cannotIn(line, true)]).toEqual([id, [], []])
  })
  test('a borrowed name, another look and a rule are told about and stop nobody', async () => {
    for (const text of ['a shooter like call of duty in an old arcade', 'a photorealistic shooter in an old mall', 'a racing game where every win pays 50 coins']) expect([text, openIn(await read(text), {})]).toEqual([text, []])
  })
  test.each(TEXTS)('%s', async (text) => {
    const a = await read(text), start = a.missing ? a.missing.close[0] : undefined
    expect(a.wishes!.length).toBeGreaterThan(0)
    expect(openIn(a, { start }).map((o) => o.id)).toEqual(a.wishes!.map((w) => w.id))
    // Each wish is in exactly one question, with a sentence and the words it is about.
    const about = locks(a).flatMap((q) => [q.cannot!, ...(q.also ?? []).map((n) => n.id)])
    expect(about.toSorted()).toEqual(a.wishes!.map((w) => w.id).toSorted())
    for (const q of locks(a)) expect([q.says!.length > 10, q.quote!.length > 1]).toEqual([true, true])
    // Skipping settles nothing.
    expect(openIn(a, { start, not: briefOf({ ...moveOn(null, text, a), skipped: true }).not })).toHaveLength(a.wishes!.length)
    // Every way out settles all of it, and leaves no line that nobody can build.
    const ways: ((q: Question) => Omit<Given, 'question'>)[] = [(q) => ({ pick: q.answers[0]!.id }), (q) => ({ pick: q.answers.at(-1)!.id }), () => ({ you: true }), () => ({ meant: true })]
    for (const way of ways) {
      const brief = briefOf(settle(a, way, start))
      expect(openIn(a, { start, not: brief.not })).toEqual([])
      expect(openLines(brief, undefined, text)).toEqual([])
    }
  })
  test('"You decide" says in one line what comes instead', async () => {
    const t = settle(await read('A shooter with voice chat, played with my friends'), () => ({ you: true }))
    expect(briefOf(t).not.map((n) => [n.id, n.how, n.instead])).toEqual([
      ['together', 'you', 'Helpers run by the computer are at the side of the player.'], ['chat', 'you', 'Characters run by the computer talk to the player.'],
    ])
  })
  test('new words are a new question, and an answer goes when the wish is gone', async () => {
    const t = settle(await read('A shooter with voice chat'), () => ({ meant: true }))
    const more = moveOn(t, 'y', await read('A shooter with voice chat and a chat room for all players'))
    expect(openQuestions(more).filter(isLock).map((q) => q.cannot)).toContain('write')
    expect(moveOn(t, 'y', await read('A shooter in an old mall')).given).toEqual([])
  })
})

describe('the kind of game', () => {
  const why = async (text: string) => { const m = await missingKind(text); return m && [m.why, m.wish] }
  test.each(['eeee e ee e', 'asdf asdf qwer', 'hello hello hello', '12345678', 'a game about nothing'])('nothing is understood: %s', async (text) => {
    expect(await missingKind(text)).toMatchObject({ why: 'nothing', wish: '' })
    expect(openIn(await read(text), {})[0]).toMatchObject({ code: 'open_words' })
  })
  test.each([['a cozy fishing game', 'A fishing game'], ['Mini golf on the moon, 9 holes, fewest strokes wins', 'A mini golf game'], ['rhythm game with techno music in a club', 'rhythm game'], ['poker night with sharks', 'poker'], ['make a game like flappy bird', 'flappy bird']])('understood and not possible yet: %s', async (text, wish) => {
    const m = (await missingKind(text))!
    expect(m.why).toBe('kind')
    expect(m.wish.toLowerCase()).toBe(wish.toLowerCase())
    expect(m.says).toMatch(/not possible on Ploot yet\.$/)
    expect(m.close.toSorted()).toEqual(templatesOnDisk().toSorted())
  })
  test.each(['A neon arena shooter with waves of robots', 'Drift racing in the rain', 'Run and jump over gaps in the sky', OWNER, 'racing where you bet coins on yourself', 'build a deck of cards and beat monsters with it', 'voxel world where I can build a lighthouse'])('one of ours: %s', async (text) => {
    expect(await why(text)).toBeNull()
  })
  test('a base that was chosen settles it, and nothing else does', async () => {
    const a = await read('a cozy fishing game')
    expect(openIn(a, {}).map((o) => o.code)).toEqual(['open_kind'])
    expect(openIn(a, { start: a.missing!.close[1] })).toEqual([])
    expect(openIn(a, { not: [{ wish: 'A fishing game', id: 'kind', how: 'meant' }] })).toHaveLength(1)
  })
})

test('nothing the site suggests itself runs into the lock', async () => {
  const { ideas } = await import('../src/lib/server/ideas')
  const { GAMES } = await import('../scripts/demo-life/games')
  const own = [...readFileSync('src/app/create/game-step.tsx', 'utf8').matchAll(/ prompt: '((?:\\.|[^'])+)'/g)].map((m) => m[1]!.replace(/\\(.)/g, '$1'))
  expect(own.length).toBeGreaterThanOrEqual(4)
  for (const text of [...ideas(templatesOnDisk()).map((i) => i.text), ...GAMES.map((g) => g.prompt), ...own]) expect([text, openIn(await read(text), {})]).toEqual([text, []])
}, 120_000)

describe('on the server', () => {
  let logo = ''
  beforeAll(async () => { logo = await saveImage(await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2a9fd6' } }).png().toBuffer(), { width: 512, height: 512 }) })
  const draft = (more: Partial<Draft>): Draft => ({ name: 'Mall Watch', symbol: 'MALL', description: '', links: {}, builder: 'claude', higgsfield: false, plugins: {}, logo, prompt: '', economy: blankEconomy(), settings: { dials: {}, look: {}, minutes: 0, news: '', wishes: {}, never: '' }, ...more })
  const BRIEF: Brief = { game: 'A shooter in an old mall.', must: [], never: [], not: [], coins: [] }
  const left = () => ['games', 'versions', 'events', 'briefs', 'intents'].map((t) => k.get<{ n: number }>(`SELECT COUNT(*) n FROM ${t}`)!.n)
  const folders = () => { const at = path.join(k.DATA, 'games'); return existsSync(at) ? readdirSync(at) : [] }
  const refused = async (more: Partial<Draft>) => {
    const [before, dirs] = [left(), folders()]
    const e = await k.launch.prepareLaunch(draft(more), wallet(), 0n).then(() => null, (x: { status: number; code: string; message: string }) => x)
    expect([left(), folders()]).toEqual([before, dirs])
    return e && [e.status, e.code, e.message]
  }

  test('an open wish is named, and nothing is written', async () => {
    expect(await refused({ prompt: 'A shooter in an old mall with voice chat' })).toEqual([409, 'open_wish', `“voice chat”: ${CAN.chat.says} Say what it should be instead.`])
    expect(await refused({ prompt: 'a cozy fishing game' })).toEqual([409, 'open_kind', 'A fishing game is not possible on Ploot yet. Pick the game that comes closest. Your description stays as it is.'])
    expect((await refused({ prompt: 'eeee e ee e' }))![1]).toBe('open_words')
  })
  test('what the browser claims counts for nothing', async () => {
    const prompt = 'A shooter in an old mall with voice chat'
    // Told about, but nobody chose anything.
    expect((await refused({ prompt, brief: { ...BRIEF, not: [{ wish: 'voice chat', id: 'chat' }] } }))![1]).toBe('open_wish')
    // Settled for other words.
    expect((await refused({ prompt, brief: { ...BRIEF, not: [{ wish: 'a chat room', id: 'chat', how: 'meant' }] } }))![1]).toBe('open_wish')
    // One impossible thing in place of another.
    expect((await refused({ prompt, brief: { ...BRIEF, not: [{ wish: 'voice chat', id: 'chat', how: 'instead', instead: 'Players join over the internet.' }] } }))![1]).toBe('open_wish')
    expect((await refused({ prompt: 'a cozy fishing game', brief: { ...BRIEF, not: [{ wish: 'A fishing game', id: 'kind', how: 'instead', instead: 'Nothing.' }] } }))![1]).toBe('open_kind')
    // A line that was written by hand.
    expect(await refused({ prompt: 'A shooter in an old mall', brief: { ...BRIEF, must: [{ id: 'm1', text: 'Players join over the internet with their friends.', step: 'core' }] } })).toMatchObject([409, 'open_line', expect.stringContaining('stands in the brief and cannot be built')])
  })
  test('the page and the server say the same about every text', async () => {
    for (const prompt of [...TEXTS, 'a cozy fishing game', 'eeee e ee e']) {
      const [first] = openIn(await read(prompt), {})
      expect([prompt, await refused({ prompt })]).toEqual([prompt, [409, first!.code, first!.text]])
    }
  })
  test('settled, it launches, and the brief says what became of it', async () => {
    for (const text of TEXTS) {
      const start = (await read(text)).missing?.close[0]
      const t = settle(await read(text, start), (q) => ({ pick: q.answers[0]!.id }), start)
      const p = await k.launch.prepareLaunch(draft({ prompt: text, start, brief: briefOf(t) }), wallet(), 0n)
      const kept = B.storedBrief(p.gameId)!
      for (const w of t.ask.wishes!) expect([text, w.id, kept.not.some((n) => n.id === w.id && !!n.how)]).toEqual([text, w.id, true])
      expect(kept.not.some((n) => n.id === 'kind')).toBe(t.ask.missing?.why === 'kind')
    }
  }, 240_000)
  test('the kind they took is in the brief, also when no questions were answered', async () => {
    const who = wallet()
    const p = await k.launch.prepareLaunch(draft({ prompt: 'a cozy fishing game', start: 'blocks' }), who, 0n)
    expect(B.storedBrief(p.gameId)!.not).toEqual([{ wish: 'A fishing game', id: 'kind', how: 'instead', instead: 'Block frontier.' }])
    await k.launch.settleIntent(p.signable.intent, `demo:${p.signable.intent}`, who)
    expect(B.briefView(k.row(p.gameId)).not).toEqual([expect.objectContaining({ id: 'kind', possible: false, settled: 'Instead: Block frontier.' })])
  })
  test('possible one day: no refusal, and the question is a normal one', async () => {
    const prompt = 'A shooter in an old mall with my friends'
    expect((await refused({ prompt }))![1]).toBe('open_wish')
    CAN.together.can = true
    try {
      const a = await read(prompt)
      expect([a.wishes, openIn(a, {}), locks(a)]).toEqual([[], [], []])
      const p = await k.launch.prepareLaunch(draft({ prompt }), wallet(), 0n)
      expect(k.row(p.gameId).status).toBe('launching')
    } finally { CAN.together.can = false }
  })

  describe('in the studio', () => {
    test('a new line that cannot be built is refused, one that was meant another way is kept', async () => {
      const g = await k.game()
      const row = k.row(g.id)
      B.saveBrief(g.id, BRIEF)
      const line = { id: 'new-1', text: 'There is a chat room for all players.', step: 'core' as const }
      const said = (() => { try { B.updateBrief(row, g.creator, { ...BRIEF, must: [line] }) } catch (e) { return e } })()
      expect(said).toMatchObject({ status: 409, code: 'open_line', message: expect.stringMatching(/chat.*When you mean something else by it, say so\./s) })
      expect(B.storedBrief(g.id)!.must).toEqual([])
      const [wish] = wishesOf(line.text, true)
      const view = B.updateBrief(row, g.creator, { ...BRIEF, must: [line], not: [{ wish: wish!.quotes.join(', '), id: wish!.id, how: 'meant' }] })
      expect(view.must.map((m) => m.text)).toEqual([line.text])
    })
    test('a line from before is put aside with its reason, and does not stop another change', async () => {
      const g = await k.game()
      const old = { ...BRIEF, must: [{ id: 'm1', text: 'There is a chat room for all players.', step: 'core' as const }] }
      k.run('INSERT INTO briefs(game_id, brief, updated_at) VALUES(?,?,?)', g.id, JSON.stringify(old), 1)
      const view = B.updateBrief(k.row(g.id), g.creator, { ...old, never: ['Blood.'] })
      expect([view.must, view.brief.never, view.not.map((n) => n.id)]).toEqual([[], ['Blood.'], ['write']])
    })
  })
})
