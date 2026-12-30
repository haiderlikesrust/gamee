import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, test } from 'vitest'
import { answer, briefOf, isLock, moveOn, openQuestions, questionsOf, readTalk, type Ask, type Brief } from '../src/lib/brief'
import { aboutOf, openIn, whereLine, type About } from '../src/lib/lock'
import { blankEconomy } from '../src/lib/rules'
import { draftSchema, type Draft, type Rule, type TemplateId } from '../src/lib/types'
import { kit, wallet } from './kit'
import { HONEST, IMPOSSIBLE } from './lock-texts'

// Somebody tries to get a coin for a game that cannot be built, and somebody honest writes words that only sound like it.

const k = await kit('attack')
const { CAN } = await import('../src/lib/server/ai/ask/can')
const { wishesAbout, wishesOf } = await import('../src/lib/server/ai/ask/locks')
const { ABROAD, FINE, MORE } = await import('../src/lib/server/ai/ask/more-words')
const { askWithLocks, checkPromises, startOf } = await import('../src/lib/server/ai/lock')
const { planFor, templateManifest } = await import('../src/lib/server/ai/plan')
const { templatesOnDisk } = await import('../src/lib/server/ai/templates')
const { updateEconomy, updateSettings } = await import('../src/lib/server/creator')
const { settingsOf, economyOf } = await import('../src/lib/server/lookup')
const { saveImage } = await import('../src/lib/server/uploads')
const { default: sharp } = await import('sharp')

const read = async (prompt: string, start?: TemplateId, about?: About) => askWithLocks(prompt, startOf(await planFor(prompt, { mayUseModel: false, start })), { mayUseModel: false, about })
const MALL = 'A shooter in an old mall with waves of robots'
const nowhere: About = { name: '', description: '', wishes: [], rules: [] }

describe('texts', () => {
  test.each(IMPOSSIBLE)('cannot be launched: %s', async (text, stops) => {
    const a = await read(text)
    const found = [...a.wishes!.map((w) => w.id), ...(a.missing ? ['kind'] : [])]
    expect([text, stops.some((s) => found.includes(s)), openIn(a, {}).length > 0]).toEqual([text, true, true])
  })
  test('honest ideas for all kinds are left alone, and whoever is asked is one tap away', async () => {
    const asked: string[] = []
    for (const [text, kind] of HONEST) {
      const a = await read(text), open = openIn(a, {})
      if (!open.length) { expect([text, (await planFor(text, { mayUseModel: false })).template]).toEqual([text, kind]); continue }
      asked.push(text)
      expect([text, open.length]).toEqual([text, 1])
      // The game they mean is among those to pick from, or "I did not mean it that way" does it.
      if (open[0]!.id === 'kind') expect([text, a.missing!.close.includes(kind as TemplateId), openIn(await read(text, kind as TemplateId), { start: kind as TemplateId })]).toEqual([text, true, []])
      else { const q = questionsOf(moveOn(null, text, a)).find(isLock)!; expect(openIn(a, { not: briefOf(answer(moveOn(null, text, a), { question: q, meant: true })).not })).toEqual([]) }
    }
    expect(HONEST.length).toBeGreaterThan(180)
    // Room for the few that are known. Fewer is better, more is a new word that means too much.
    expect(asked.length, asked.join('\n')).toBeLessThanOrEqual(5)
  }, 300_000)
  test('more words belong to entries that exist, and are silent as soon as the site can do it', async () => {
    for (const list of [MORE, FINE, ABROAD]) for (const id of Object.keys(list)) expect(Object.keys(CAN)).toContain(id)
    const text = 'гонки с друзьями по сети, tower defence with a partner'
    expect(wishesOf(text).map((w) => w.id)).toEqual(['together'])
    CAN.together.can = true
    try { expect(wishesOf(text)).toEqual([]) } finally { CAN.together.can = false }
  })
  test('pasted text: a sentence over two lines, and signs nobody sees', () => {
    expect(wishesOf('A shooter where I play\nwith my\r\nfriends')[0]).toMatchObject({ id: 'together', quotes: ['play with my friends'] })
    expect(wishesOf('A shooter with mul\u200btiplayer and vo\u00adice chat').map((w) => [w.id, w.quotes])).toEqual([['together', ['multiplayer']], ['chat', ['voice chat']]])
    // "No" ends with its line.
    expect(wishesOf('A shooter\nno blood\nmultiplayer').map((w) => w.id)).toEqual(['together'])
    expect(wishesOf('A shooter with waves of robots, without\nmultiplayer')).toEqual([])
  })
  test('a page of anything is read at once', () => {
    for (const s of ['with my ', 'players ', 'play a b c d ', 'pays the winner of the everyone who ', 'robots who ', 'a\n', 'x', '1 2 3 4 ', `a${' '.repeat(1900)}b`]) {
      const text = s.repeat(Math.ceil(2000 / s.length)).slice(0, 2000), at = performance.now()
      wishesOf(text)
      expect([s, performance.now() - at < 250]).toEqual([s, true])
    }
  })
})

describe('everywhere else in a launch', () => {
  const rule = (when: string, then: string) => ({ id: 'r1', on: true, when: { on: 'words', text: when }, then: [{ do: 'words', text: then }] }) as unknown as Rule
  test('the parts are found', () => {
    expect(aboutOf({ name: 'N', description: 'D', settings: { dials: {}, look: {}, minutes: 0, news: 'no', wishes: { core: 'W' }, never: 'no' }, economy: { ...blankEconomy(), rules: [rule('somebody jumps', 'it rains')] } })).toEqual({ name: 'N', description: 'D', wishes: ['W'], rules: ['somebody jumps', 'it rains'], lines: ['no'] })
    expect(aboutOf({})).toEqual(nowhere)
    const read = aboutOf({ settings: { dials: {}, look: {}, minutes: 0, news: 'N1', wishes: {}, never: '' }, events: [{ name: 'E1', line: 'E2' }], economy: { ...blankEconomy(), items: [{ name: 'I1', description: 'I2' }], rules: [{ id: 'r', on: true, when: { on: 'end' }, then: [{ do: 'say', text: 'S1' }, { do: 'badge', name: 'B1' }] }], treasury: { ...blankEconomy().treasury, contests: [{ name: 'C1' }] } } as never })
    expect(read).toEqual({ ...nowhere, names: ['C1', 'E1', 'I1', 'B1'], lines: ['N1', 'E2', 'I2', 'S1'] })
  })
  test.each<[Partial<About>, string, string]>([
    [{ description: 'Play with your friends and win' }, 'together', 'This stands in the description of your coin. Buyers read that, so change it there too.'],
    [{ name: 'PvP Mall' }, 'together', 'This stands in the name of your coin. Buyers read that, so change it there too.'],
    [{ wishes: ['Three areas.', 'Players join over the internet'] }, 'together', 'This stands in a wish for a build step.'],
    [{ rules: ['a player beats another player', 'it rains'] }, 'together', 'This stands in a rule in your words.'],
    [{ description: 'All holders get paid daily', wishes: ['pay all holders daily'] }, 'holders', 'This stands in the description of your coin and a wish for a build step. Everybody reads that as a promise, so it has to say something else there before the launch.'],
    [{ lines: ['The best of the day wins 50 SOL'] }, 'othermoney', 'This stands in the news or a line about an event, an item or a rule. Everybody reads that as a promise, so it has to say something else there before the launch.'],
  ])('%o', async (more, id, where) => {
    const a = await read(MALL, undefined, { ...nowhere, ...more })
    expect(openIn(a, {})).toMatchObject([{ code: 'open_wish', id, text: expect.stringContaining(where) }])
    const t = moveOn(null, MALL, a), q = openQuestions(t).find(isLock)!
    expect(q).toMatchObject({ cannot: id, where })
    // It survives a reload of the page, and every answer settles it. A promise about money that everybody reads stays one until the text is changed, or was not meant.
    expect(readTalk(JSON.parse(JSON.stringify(t)))).toEqual(t)
    const promise = ['holders', 'othermoney'].includes(id)
    for (const g of [{ pick: q.answers[0]!.id }, { pick: 'out' }, { you: true as const }, { meant: true as const }]) {
      const left = openIn(a, { not: briefOf(answer(t, { question: q, ...g })).not })
      expect(left).toEqual(promise && !('meant' in g) ? [expect.objectContaining({ code: 'open_wish', id, at: more.lines ? 'lines' : 'description', short: expect.stringMatching(/still stands in (?:the description of your coin|your rulebook)\.$/) })] : [])
    }
    // Once it is gone from there, the answer is gone too.
    expect(moveOn(answer(t, { question: q, meant: true }), MALL, await read(MALL, undefined, nowhere)).given).toEqual([])
  })
  test('coins that players get for a race are no entry fee in the text buyers read or in a rule either, and a fee stays one', () => {
    const { moments, look, without } = templateManifest('racer'), at = (text: string) => wishesAbout({ ...nowhere, description: text, rules: [text] }, { moments, look, without }).map((w) => w.id)
    for (const text of ['30 coins a race', 'Earn 30 coins a race']) expect([text, at(text)]).toEqual([text, []])
    const fees = ['pay 30 coins a race', 'Entry is 30 coins a race', 'Bet 30 coins a race', '30 coins a race to enter', '30 coins a race to play', '30 coins a race, that is the entry', '30 coins each race as entry', '30 coins a race from every player', '30 coins a race. And later 30 coins a race to enter']
    for (const text of fees) expect([text, at(text)]).toEqual([text, ['entry']])
  })
  test('what is paid out in the description is no fee, and what has to be paid to get in is one, also when a rule was read from it', async () => {
    const ids = async (text: string) => (await read(`A race on ice. ${text}.`)).wishes!.map((w) => w.id)
    for (const text of ['30 coins a race', '30 coins a race for whoever wins', '30 coins a race. Entry is free', '30 coins a race, no entry fee', 'Everybody gets 30 coins a race']) expect([text, await ids(text)]).toEqual([text, []])
    for (const text of ['30 coins a race to enter', '30 coins a race to join', '30 coins each race as entry', '30 coins a race from every player']) {
      expect([text, await ids(text)]).toEqual([text, ['entry']])
      // And no rule is offered that would pay it to players.
      expect([text, (await planFor(`A race on ice. ${text}.`, { mayUseModel: false })).said]).toEqual([text, []])
    }
  })
  test('news about coins for a race are no broken promise', () => {
    const { moments, look, without } = templateManifest('racer')
    expect(() => checkPromises([['The news', 'Earn 30 coins a race']], { made: { moments, look, without } })).not.toThrow()
    expect(() => checkPromises([['The news', 'Pay 30 coins a race']], { made: { moments, look, without } })).toThrow(/is a promise that nobody keeps/)
  })
  test('one answer counts for all places, and "not meant" only for the words it was said about', async () => {
    const text = 'A shooter in an old mall, played with my friends'
    const first = await read(text), t = moveOn(null, text, first), q = openQuestions(t).find(isLock)!
    const both = await read(text, undefined, { ...nowhere, description: 'Join a live match against real players' })
    expect(both.wishes).toMatchObject([{ id: 'together', where: ['description'], both: true }])
    expect(openIn(both, { not: briefOf(answer(t, { question: q, pick: 'a1' })).not })).toEqual([])
    expect(openIn(both, { not: briefOf(answer(t, { question: q, meant: true })).not })).toHaveLength(1)
  })
  test('a name is no sentence', async () => {
    for (const name of ['Jackpot Racer', 'Casino Cat', 'Lucky Winner Takes All', 'Moon Price']) expect([name, openIn(await read(MALL, undefined, { ...nowhere, name }), {})]).toEqual([name, []])
  })
  test('what the site writes itself into rules and wishes stops nobody', async () => {
    const texts = ['src/components/rules/suggest.ts', 'src/components/rules/notes.tsx', 'src/lib/server/ai/ask/bank.ts'].flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/'((?:\\.|[^'\\\n]){14,})'/g)].map((m) => m[1]!.replace(/\\(.)/g, '$1')))
    expect(texts.length).toBeGreaterThan(60)
    expect(texts.filter((t) => wishesOf(t).length)).toEqual([])
    // The demo library goes through the same launch.
    const { GAMES } = await import('../scripts/demo-life/games')
    for (const g of GAMES) expect([g.name, wishesAbout(aboutOf({ ...g, economy: { ...blankEconomy(), ...g.economy } }))]).toEqual([g.name, []])
  })
  test('it says it in one sentence', () => {
    expect(whereLine({})).toBe('')
    expect(whereLine({ where: ['description'], both: true })).toBe('This also stands in the description of your coin. Buyers read that, so change it there too.')
    expect(whereLine({ where: ['name', 'wishes', 'rules'] })).toBe('This stands in the name of your coin, a wish for a build step and a rule in your words. Buyers read that, so change it there too.')
  })
})

describe('straight at the server', () => {
  let logo = ''
  beforeAll(async () => { logo = await saveImage(await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2a9fd6' } }).png().toBuffer(), { width: 512, height: 512 }) })
  const base = (): Draft => ({ name: 'Mall Watch', symbol: 'MALL', description: '', links: {}, builder: 'claude', higgsfield: false, plugins: {}, logo, prompt: MALL, economy: blankEconomy(), settings: { dials: {}, look: {}, minutes: 0, news: '', wishes: {}, never: '' } })
  /** As it comes in from anywhere, and not only from the page. */
  const send = (more: object): Promise<{ id?: string; code?: string }> => k.launch.prepareLaunch(draftSchema.parse({ ...base(), ...more }), wallet(), 0n).then((p) => ({ id: p.gameId }), (e: { status?: number; code?: string }) => ({ code: e.code }))
  const games = () => k.get<{ n: number }>('SELECT COUNT(*) n FROM games')!.n
  const brief = (not: unknown[]): object => ({ game: 'A shooter.', must: [], never: [], coins: [], not })

  test('every impossible text is refused without an answer to it', async () => {
    const before = games()
    for (const [prompt] of IMPOSSIBLE) expect([prompt, (await send({ prompt })).code]).toEqual([prompt, expect.stringMatching(/^open_(?:kind|words|wish)$/)])
    expect(games()).toBe(before)
  }, 120_000)
  test('briefs that claim everything is settled', async () => {
    const before = games()
    const prompt = `${MALL}, with voice chat, played with my friends`
    const claims: unknown[] = [
      { settled: true, open: [], wishes: [], missing: null }, 'settled', [], 7, { not: 'all' },
      brief([{ wish: 'everything', id: 'all', how: 'out' }]), brief([{ wish: 'everything', id: '*', how: 'you' }]), brief([{ wish: 'everything', id: 'kind', how: 'meant' }]),
      brief([{ wish: 'voice chat', id: 'chat' }, { wish: 'my friends', id: 'together' }]), brief([{ wish: 'voice chat', id: 'chat', how: 'possible' }, { wish: 'x', id: 'together', how: true }]),
      // Only one of the two.
      brief([{ wish: 'voice chat', id: 'chat', how: 'out' }]),
      // "I did not mean it that way" about something else.
      brief([{ wish: 'chat', id: 'chat', how: 'meant' }, { wish: 'friends', id: 'together', how: 'meant' }]),
      brief([{ wish: 'voice chat', id: 'chat', how: 'instead', instead: 'A chat room for all players' }, { wish: 'with my friends', id: 'together', how: 'instead', instead: 'Online multiplayer' }]),
      brief([{ wish: 'voice chat', id: '__proto__', how: 'out' }, { wish: 'voice chat', id: 'constructor', how: 'out' }]),
    ]
    for (const b of claims) expect([b, (await send({ prompt, brief: b })).code]).toEqual([b, 'open_wish'])
    // The kind of game is settled by a game that is there, and by nothing else.
    for (const b of [brief([{ wish: 'poker', id: 'kind', how: 'instead', instead: 'Neon arena.' }]), { ...brief([]), start: 'fps' }]) expect((await send({ prompt: 'poker night with sharks', brief: b })).code).toBe('open_kind')
    expect(games()).toBe(before)
  })
  test('a hidden wish: name, description, step, rule, line, and what never became a line', async () => {
    const before = games()
    const settings = (wishes: object) => ({ settings: { ...base().settings, wishes } })
    const words = (when: string, then: string) => ({ economy: { ...blankEconomy(), rules: [{ id: 'r1', on: true, name: '', when: { on: 'words', text: when }, who: {}, then: [{ do: 'words', text: then }] }] } })
    const hidden: [object, string][] = [
      [{ name: 'PvP Mall' }, 'open_wish'], [{ description: 'Fight your friends online.' }, 'open_wish'], [{ description: 'Everyone who holds gets paid every day.' }, 'open_wish'],
      [settings({ core: 'Add online multiplayer for 20 people' }), 'open_wish'], [settings({ upkeep: 'Later make it a VR game' }), 'open_wish'], [settings({ economy: 'Players bet SOL on themselves' }), 'open_wish'],
      [words('a player beats another player', 'it starts to rain'), 'open_wish'], [words('somebody finds the key', 'they can talk to other players by voice chat'), 'open_wish'],
      [{ brief: { ...brief([]), must: [{ id: 'm1', text: 'Up to 8 people per match, two teams', step: 'core' }] } }, 'open_line'],
      [{ brief: { ...brief([]), game: 'A shooter for 100 players online.' } }, 'open_line'],
    ]
    for (const [more, code] of hidden) expect([more, await send(more)]).toEqual([more, { code }])
    expect(games()).toBe(before)
    // The same with honest words goes through.
    for (const more of [{ name: 'Jackpot Racer' }, { description: 'A shooter about an old mall. Fight robots and win coins.' }, settings({ core: 'Dodging should matter more than shooting.' }), words('somebody finds the hidden key', 'it starts to rain')]) expect([more, await send(more)]).toEqual([more, { id: expect.any(String) }])
  })
  test('settled once, the hidden ones launch as well, and the brief says so', async () => {
    const description = 'Fight your friends online.'
    const a = await read(MALL, undefined, { ...nowhere, name: 'Mall Watch', description })
    const t = moveOn(null, MALL, a), q = openQuestions(t).find(isLock)!
    const said: Brief = briefOf(answer(t, { question: q, pick: 'a1' }))
    const p = await send({ description, brief: said }) as { id: string }
    const { storedBrief } = await import('../src/lib/server/brief')
    expect(storedBrief(p.id)!.not).toMatchObject([{ id: 'together', how: 'instead' }])
  })
  test('a text that asks for everything at once has a way out', async () => {
    const all = 'Play with my friends, voice chat, for vr, move with my webcam, my progress is saved, a level editor for players, when the price goes up a boss comes, with elon musk, naked girls, live weather from the internet, winner takes all, pay SOL to enter, a jackpot wheel, first player to win gets 100 coins, 5% to me, pay the holders, win an nft, refer friends and get coins'
    const prompt = `poker with sharks. ${all}`
    const a: Ask = await read(prompt, 'cards')
    expect(a.wishes!.length).toBeGreaterThanOrEqual(16)
    let t = { ...moveOn(null, prompt, a), start: 'cards' as const }
    for (const q of questionsOf(t).filter(isLock)) t = answer(t, { question: q, pick: q.answers.at(-1)!.id }) as typeof t
    expect(readTalk(JSON.parse(JSON.stringify(t)))).not.toBeNull()
    expect(await send({ prompt, start: 'cards', brief: briefOf(t) })).toEqual({ id: expect.any(String) })
  })
})

describe('after the launch', () => {
  const told = (f: () => unknown) => { try { f(); return null } catch (e) { return e as { status: number; code: string; message: string } } }
  test('a wish for a step and a rule in words follow the same rule, with a way out', async () => {
    const g = await k.game()
    const wishes = { core: 'Players join over the internet and fight each other' }
    expect(told(() => updateSettings(k.row(g.id), g.creator, { wishes }))).toMatchObject({ status: 409, code: 'open_line', message: expect.stringMatching(/in your wish for a build step cannot be built\..*Write it another way\.$/) })
    expect(settingsOf(k.row(g.id)).wishes).toEqual({})
    expect(updateSettings(k.row(g.id), g.creator, { wishes }, true).wishes).toEqual(wishes)
    // It is there now, and does not stop the next change.
    expect(updateSettings(k.row(g.id), g.creator, { minutes: 5 })).toMatchObject({ minutes: 5, wishes })
    expect(told(() => updateSettings(k.row(g.id), g.creator, { wishes: { ...wishes, world: 'Three areas that look completely different.' } }))).toBeNull()
    const rules = [{ id: 'r1', on: true, name: '', when: { on: 'words', text: 'a player beats another player' }, who: {}, then: [{ do: 'words', text: 'it starts to rain' }] }]
    const next = { ...economyOf(k.row(g.id)), rules }
    expect(told(() => updateEconomy(k.row(g.id), g.creator, next))).toMatchObject({ status: 409, code: 'open_line', message: expect.stringContaining('in your rule cannot be built') })
    expect(updateEconomy(k.row(g.id), g.creator, next, true).rules).toHaveLength(1)
  })
})

test('every kind that is ready is there', () => { expect(templatesOnDisk().toSorted()).toEqual([...new Set(HONEST.map(([, kind]) => kind))].toSorted()) })
