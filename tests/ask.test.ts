import { borrowedNames } from '@/components/rules/plugins'
import { describe, expect, test } from 'vitest'
import { ASK_LIMITS, questionsOf, type Ask, type Topic } from '../src/lib/brief'
import { TEMPLATE_IDS, type Moment, type TemplateId } from '../src/lib/types'

process.env.AI_MODE ??= 'demo'
const { askFromWords } = await import('../src/lib/server/ai/ask')
const { INSIDE_COUNT, KINDS } = await import('../src/lib/server/ai/ask/bank')
const { CAN, CAN_IDS, cannotIn, missing } = await import('../src/lib/server/ai/ask/can')
const { coinsSaid, contestsIn } = await import('../src/lib/server/ai/ask/coins')
const { linesIn, sayAgain, wishesIn } = await import('../src/lib/server/ai/ask/wishes')
const { textProblem } = await import('../src/lib/server/wording')

const MOMENTS: Moment[] = [{ key: 'enemy-beaten', label: 'an enemy is beaten' }, { key: 'wave-cleared', label: 'a wave is cleared' }, { key: 'boss-beaten', label: 'a boss is beaten' }]
const ask = (prompt: string, base: TemplateId = 'runner', close = false): Ask => askFromWords(prompt, { template: base, close }, MOMENTS)
const first = (a: Ask) => a.questions.filter((q) => !q.after)
const topics = (a: Ask) => first(a).map((q) => q.topic)
const told = (a: Ask) => [...a.questions.flatMap((q) => q.cannot ?? []), ...a.notes.map((n) => n.id)]

const OWNER = 'make me a multiplayer cod like pvp game and last one to survive wins fee pot'

interface Case { say: string; asks: Topic[]; not: Topic[]; cannot?: string[]; kind?: string }
const CASES: Case[] = [
  // Very short
  { say: 'shooter', kind: 'fps', asks: ['play', 'end', 'coins', 'must', 'place'], not: [] },
  { say: 'chickens', asks: ['play', 'end', 'coins', 'place'], not: [] },
  { say: 'a racing game with snails', kind: 'racer', asks: ['play', 'end', 'coins', 'place'], not: ['must'] },
  { say: 'a cozy fishing game', kind: 'farm', asks: ['play', 'end', 'coins', 'place'], not: ['mood', 'hard'] },
  { say: 'a game about nothing', kind: 'other', asks: ['play', 'end', 'coins', 'must', 'place'], not: [] },
  { say: 'chess but the pieces fight', kind: 'tactics', asks: ['play', 'end', 'coins', 'place'], not: [] },
  // One thing is missing, or nothing
  { say: 'Zombies attack a mall at night. You hold the food court with shotguns, waves get harder, and a run ends when you die. The best players of the week win coins.', kind: 'fps', asks: [], not: ['play', 'end', 'coins', 'must', 'place', 'mood', 'hard', 'never', 'long'] },
  { say: 'Horror game in an abandoned hospital where you collect 5 keys and escape before the nurse finds you. No jump scares.', kind: 'horror', asks: ['coins'], not: ['play', 'end', 'place', 'must', 'mood', 'never'] },
  { say: 'You are a night guard in a museum. Statues move when you do not look. Survive until 6 am. No blood, no guns.', kind: 'horror', asks: ['coins'], not: ['play', 'end', 'place', 'never'] },
  { say: 'Drive a tuk tuk through Bangkok, dodge traffic, deliver passengers before the time runs out. Just for fun.', asks: [], not: ['play', 'end', 'coins', 'place'] },
  { say: 'Mini golf on the moon, 9 holes, low gravity, fewest strokes wins, best of the day wins coins', kind: 'golf', asks: ['play'], not: ['end', 'place', 'coins', 'long'] },
  { say: 'A knight explores a castle, fights skeletons room by room, and the run is won when the dragon at the top is dead. Everyone who beats the boss gets 200 coins.', kind: 'dungeon', asks: [], not: ['play', 'end', 'place', 'coins'] },
  { say: 'space dogfights above a red planet, chase enemy pilots, fast, five minutes per run, just for fun', kind: 'skies', asks: ['end'], not: ['play', 'place', 'coins', 'long', 'must'] },
  { say: 'jump up a tower, lava rises, if it touches you its over', kind: 'runner', asks: ['coins'], not: ['play', 'end', 'place', 'must'] },
  { say: 'The player builds a factory that makes toys, hires workers, and unlocks new machines.', kind: 'tycoon', asks: ['end', 'coins'], not: ['play', 'must'] },
  { say: 'tower defense in a garden vs bugs, cute, easy for kids', kind: 'towers', asks: ['play', 'end', 'coins'], not: ['place', 'mood', 'hard'] },
  { say: 'viking hack and slash, no gore, one giant boss at the end', kind: 'slasher', asks: ['play', 'coins', 'place'], not: ['end', 'never', 'must'] },
  { say: 'puzzle game with gems, relaxing, no timer', kind: 'puzzle', asks: ['play', 'coins'], not: ['must', 'mood', 'hard', 'never'] },
  { say: 'rhythm game with techno music in a club', kind: 'rhythm', asks: ['play', 'end', 'coins'], not: ['must', 'place'] },
  { say: 'fight waves of skeletons with a sword and parry their blows, no multiplayer please', kind: 'slasher', asks: ['end', 'coins', 'place'], not: ['together', 'play', 'must'], cannot: [] },
  { say: 'cooking game, burgers fall from the sky', kind: 'tycoon', asks: ['play', 'end', 'coins'], not: [] },
  // Wishes that cannot be done
  { say: OWNER, kind: 'fps', asks: ['together', 'coins', 'must', 'place'], not: ['play', 'end'], cannot: ['together', 'pot', 'brands'] },
  { say: 'co-op dungeon crawler with friends, loot, a boss on every floor, top 3 every day win coins', kind: 'dungeon', asks: ['together'], not: ['coins', 'must'], cannot: ['together'] },
  { say: '3v3 football with power ups', kind: 'football', asks: ['together', 'end', 'coins', 'place'], not: ['must'], cannot: ['together'] },
  { say: 'battle royale 100 players real money entry fee winner takes all', kind: 'royale', asks: ['together', 'coins'], not: [], cannot: ['together', 'pot', 'othermoney', 'entry'] },
  { say: 'gta style open world city with cars, police chases and online multiplayer with voice chat', kind: 'city', asks: ['together', 'coins', 'end'], not: ['place', 'must'], cannot: ['together', 'brands', 'chat'] },
  { say: 'a casino with slot machines and roulette where you can win SOL', asks: ['coins'], not: ['place'], cannot: ['luck', 'othermoney'] },
  { say: 'first player to reach level 50 gets 1000000 coins', asks: ['coins'], not: [], cannot: ['first'] },
  { say: 'every time someone buys the coin a monster spawns in the arena', asks: ['play', 'end', 'coins'], not: ['place'], cannot: ['price'] },
  { say: 'give 5% of fees to holders and airdrop to top players', asks: ['coins'], not: [], cannot: ['holders'] },
  { say: 'I want a game where you play as Elon Musk on Mars', asks: ['play', 'end', 'coins'], not: ['place'], cannot: ['people'] },
  { say: 'make a mobile app game like flappy bird', asks: ['play', 'end', 'coins', 'place'], not: [], cannot: ['platform', 'brands'] },
  { say: 'a farm where my progress is saved and I can visit the farms of my friends', kind: 'farm', asks: ['together', 'coins'], not: ['place'], cannot: ['together'] },
  { say: 'pokemon battle game but with my own creatures and voice chat', kind: 'cards', asks: ['play', 'coins', 'place'], not: [], cannot: ['brands', 'chat'] },
  { say: 'skateboard game, players make levels and share them with a level editor, vr support', asks: ['coins'], not: [], cannot: ['making', 'platform'] },
  { say: 'racing where you bet coins on yourself and pay 5 coins to enter', kind: 'racer', asks: ['coins'], not: [], cannot: ['entry', 'luck'] },
  // Other languages
  { say: 'un juego de disparos en una ciudad abandonada con mis amigos', kind: 'fps', asks: ['together', 'end', 'coins'], not: ['place'], cannot: ['together'] },
  { say: 'un jeu de course en ligne contre des amis dans les rues de paris', kind: 'racer', asks: ['together', 'end', 'coins'], not: ['place'], cannot: ['together'] },
  { say: 'mach mir ein rennspiel mit traktoren, wer gewinnt bekommt den ganzen topf', kind: 'racer', asks: ['play', 'coins', 'place'], not: [], cannot: ['pot'] },
  { say: 'Ein Spiel mit Rittern, die eine Burg verteidigen, ohne Blut', asks: ['coins'], not: ['place', 'never', 'together'], cannot: [] },
  { say: 'um jogo de plataforma na floresta, pula de ilha em ilha', kind: 'runner', asks: ['end', 'coins'], not: ['play', 'place'] },
  { say: 'juego de terror en un bosque oscuro, sin sangre, escapas del monstruo', asks: ['coins'], not: ['place', 'mood', 'never'] },
  { say: 'карточная игра с драконами', asks: ['play', 'end', 'coins', 'place'], not: [], kind: 'cards' },
  { say: '一个关于猫的赛车游戏，很可爱', asks: ['play', 'end', 'coins'], not: [] },
]

describe('questions from the words', () => {
  test('there are enough descriptions here', () => expect(CASES.length).toBeGreaterThanOrEqual(40))

  test.each(CASES)('$say', ({ say, asks, not, cannot, kind }) => {
    const a = ask(say)
    expect(topics(a)).toEqual(expect.arrayContaining(asks))
    for (const t of not) expect(topics(a), `must not ask about ${t}`).not.toContain(t)
    if (asks.length === 0) expect(topics(a)).toEqual([])
    if (cannot) expect(new Set(told(a).filter((id) => id !== 'rule'))).toEqual(new Set(cannot))
    if (kind) expect(a.kind).toBe(kind)
    expect(first(a).length).toBeLessThanOrEqual(ASK_LIMITS.questions)
    expect(new Set(topics(a)).size).toBe(topics(a).length)
  })

  test("the owner's example: nothing of it is dropped", () => {
    const a = ask(OWNER, 'fps', true)
    const [together, coins] = first(a)
    expect(together).toMatchObject({ topic: 'together', quote: 'multiplayer', says: 'Playing with or against other people is not possible on Ploot yet.', text: 'Shall it be against computer opponents for now?' })
    expect(together!.answers.map((x) => x.text)).toEqual(['Yes, against the computer', 'No, the player is alone'])
    expect(together!.answers[0]!.line).toBe('The player is up against fighters run by the computer.')
    expect(coins).toMatchObject({ topic: 'coins', quote: 'wins fee pot', cannot: 'pot', text: 'Who should win coins instead?' })
    expect(coins!.answers.map((x) => x.text)).toContain('The best one of every day')
    expect(coins!.answers[0]!.offers).toEqual([{ kind: 'contest', every: 'day', winners: 1, name: 'Best of the day' }])
    // "Last one to survive" is how a round ends, so it stands in the brief and is not asked. Unless nobody else is there.
    expect(a.game).toBe('A first-person shooter. The last one standing wins.')
    expect(topics(a)).not.toContain('end')
    const alone = { question: together!, pick: together!.answers[1]!.id }
    expect(questionsOf({ ask: a, given: [alone] }).map((q) => q.id)).toContain('alone')
    expect(questionsOf({ ask: a, given: [{ question: together!, pick: 'a1' }] }).map((q) => q.id)).not.toContain('alone')
    expect(a.notes).toEqual([{ id: 'brands', wish: 'cod', says: CAN.brands.says }])
    expect(JSON.stringify([a.game, a.understood, a.questions.flatMap((q) => q.answers)])).not.toMatch(/\bcod\b|multiplayer|pvp/i)
  })

  test('nothing that is decided elsewhere is ever asked, and nothing of ours names or promises what is not there', () => {
    for (const kind of [...TEMPLATE_IDS, 'other'] as const) {
      const k = KINDS[kind]
      for (const [q, ...answers] of [k.play, k.end, k.must, k.place]) {
        expect(q, kind).toMatch(/^[A-Z][^?]{6,70}\?$/)
        expect(q).not.toMatch(/\b(?:ticker|symbol|price|template|base game|called)\b/i)
        expect(answers.length).toBeGreaterThanOrEqual(2)
        expect(answers.length).toBeLessThanOrEqual(4)
        expect(new Set(answers.map(([t]) => t)).size).toBe(answers.length)
        for (const [text, line] of answers) {
          expect(text.length).toBeLessThanOrEqual(42)
          expect(line, `${kind}: ${text}`).toMatch(/^[A-Z].{8,170}\.$/)
          expect(cannotIn(`${text}. ${line}`), `${kind}: ${line}`).toEqual([])
          expect(textProblem(text)).toBeNull()
          expect(textProblem(line)).toBeNull()
        }
      }
    }
    expect(INSIDE_COUNT).toBeGreaterThan(0)
  })

  test('two follow-ups at most, and only after the answer they belong to', () => {
    const a = ask('shooter')
    const coins = a.questions.find((q) => q.id === 'coins')!
    const goal = { question: coins, pick: 'goal' }
    expect(questionsOf({ ask: a, given: [] }).length).toBe(5)
    expect(questionsOf({ ask: a, given: [goal] }).length).toBe(6)
    expect(questionsOf({ ask: a, given: [goal] }).map((q) => q.id).join()).toContain('coins,goal')
    expect(questionsOf({ ask: a, given: [{ question: coins, pick: 'none' }] }).length).toBe(5)
  })

  test('the goals are things that happen in the game it starts from', () => {
    const goal = ask('shooter', 'fps', true).questions.find((q) => q.id === 'goal')!
    expect(goal.answers.map((x) => x.text)).toEqual(['A boss is beaten', 'A wave is cleared', 'An enemy is beaten'])
    expect(goal.answers[0]!.offers).toEqual([{ kind: 'moment', key: 'boss-beaten', label: 'a boss is beaten' }])
    // Without anything that can happen there is no such answer.
    const none = askFromWords('shooter', { template: 'fps', close: true }, []).questions
    expect(none.map((q) => q.id)).not.toContain('goal')
    expect(none.find((q) => q.id === 'coins')!.answers.map((x) => x.id)).toEqual(['day', 'week', 'none'])
  })

  test('coins for something we cannot turn into a rule are named and not forgotten', () => {
    const a = ask('Drive through a city at night. Every delivered pizza gives 50 coins. A run ends when the time is up.')
    expect(topics(a)).not.toContain('coins')
    // A rule that was understood is offered by the plan, everything else is said here.
    expect(a.notes.filter((n) => n.id === 'rule').length + coinsSaid('Every delivered pizza gives 50 coins.', MOMENTS).rules.length).toBeGreaterThan(0)
  })

  test('an unclear base does not decide what is asked, a chosen one does', () => {
    expect(ask('something with chairs', 'runner').kind).toBe('other')
    expect(ask('something with chairs', 'runner', true).kind).toBe('runner')
  })
})

describe('what cannot be done', () => {
  const ids = (s: string) => [...new Set(cannotIn(s).map((f) => f.id))]
  test.each([
    ['play with my friends', ['together']], ['a 1v1 arena', ['together']], ['two players on one screen', ['together']], ['mehrspieler', ['together']], ['jugar en linea', ['together']],
    ['the winner gets the pot', ['pot']], ['winner takes all', ['pot']], ['10% of the fees go to the winner', ['pot']], ['pay 1 SOL to enter', ['entry']], ['a buy-in of 5 coins', ['entry']],
    ['loot boxes', ['luck']], ['a weekly lottery', ['luck']], ['you win an NFT', ['othermoney']], ['players are paid in USDC', ['othermoney']], ['5% to my wallet', ['self']],
    ['the enemies get faster when the price goes up', ['price']], ['invite friends to get coins', ['invites']], ['log in with google', ['saves']], ['every player has a user account', ['saves']], ['the farm keeps growing while nobody is there', ['saves']], ['offline earnings', ['saves']], ['plant today and harvest tomorrow', ['saves']],
    ['saved games count for the leaderboard', ['saves']], ['a tournament with the saved heroes', ['saves']], ['mit benutzerkonto', ['saves']],
    ['talk to an AI npc like chatgpt', ['internet']], ['shout into the microphone', ['device']], ['in vr', ['platform']], ['a naked club', ['adult']], ['trump runs away', ['people']],
  ] as [string, string[]][])('%s', (s, want) => expect(ids(s)).toEqual(expect.arrayContaining(want)))

  test.each([
    'no multiplayer', 'without voice chat', 'not online, just me', 'sin multijugador', 'ohne mehrspieler', 'pas de multijoueur', 'A race against 7 computer drivers', 'save the princess', 'a card with a trump card up the sleeve',
    'the hero switches weapons', 'fight a wave of 50 skeletons', 'steal a chest of gold', 'land on a real map of the moon', 'a level with a slot in the wall', 'bet you cannot beat it', 'first person view', 'one player against the city',
    'drop from the sky and loot houses', 'a lobby of a hotel with ghosts', 'the best of the week win coins', 'every boss gives 100 coins', 'open a pokemon card pack after each boss', 'Player 1 starts in the north',
    // A game can keep things for its players.
    'save your progress', 'my progress is saved', 'keep my levels', 'save slots', 'cloud saves', 'pick up where you left off', 'levels stay unlocked', 'what I build is still there tomorrow', 'meta progression between runs', 'log in with my wallet', 'sign in with phantom', 'spielstand speichern', 'guardar la partida', 'sauvegarde', 'come back tomorrow and go on',
  ])('nothing wrong with: %s', (s) => expect(ids(s)).toEqual([]))

  test('one list, and one switch in it', () => {
    // What only one of our games cannot do is missing there and nowhere else.
    expect(missing()).toEqual(CAN_IDS.filter((id) => !CAN[id].only))
    for (const template of ['motorsport', 'gunrace', 'boatrace', 'planerace', 'bikerace', 'hunt']) expect(missing({ template })).toEqual(CAN_IDS.filter((id) => !CAN[id].only || [CAN[id].only].flat().some((t) => t === template)))
    for (const id of CAN_IDS) { expect(CAN[id].says).toMatch(/^[A-Z].*\.$/); expect(CAN[id].says.length).toBeLessThan(230) }
  })
})

describe('a console to run on', () => {
  const said = (text: string) => askFromWords(text, { template: 'fps', close: true }, []).understood
  test('leaves nothing behind of the words that only bring the game there', () => {
    expect(said('put it on the app store and on playstation, winners get 500 coins a match, its a dodgeball game')).toBe('A first-person shooter. Winners get 500 coins a match. Its a dodgeball game.')
    expect(said('vr boxing for the quest 3 headset and every knockout gives 100 coins')).not.toMatch(/headset|for the/i)
    expect(said('a shooter for playstation, xbox and nintendo switch with zombies')).toBe('A shooter with zombies.')
    expect(said('neon shooter, please release it on steam')).toBe('Neon shooter.')
    expect(said('make a vr game with dragons')).toContain('A game with dragons.')
    expect(said('a shooter in a train full of steam, publish it on the app store too')).toBe('A shooter in a train full of steam.')
  })
  test('is a wish of its own, and no borrowed name', () => {
    for (const text of ['put it on playstation', 'racing game for ps5 and xbox', 'for playstation, xbox and nintendo switch', 'ein Rennspiel für die playstation mit Kamelen', 'on the app store, xbox and steam']) {
      expect(borrowedNames(text), text).toEqual([])
      expect(cannotIn(text).map((f) => f.id), text).not.toContain('brands')
      expect(cannotIn(text).map((f) => f.id), text).toContain('platform')
    }
    expect(borrowedNames('an xbox style shooter')).toEqual(['xbox'])
    expect(borrowedNames('for nintendo fans, collect mushrooms')).toEqual(['nintendo'])
    expect(cannotIn('for nintendo fans, collect mushrooms').map((f) => f.id)).toEqual(['brands'])
  })
})

describe('reading a description', () => {
  test('every word ends up in a wish', () => {
    for (const { say } of CASES) {
      const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
      const got = new Set(wishesIn(say).flatMap(words))
      for (const w of words(say)) if (!['and', 'but', 'y', 'et', 'und', 'also', 'plus', 'then'].includes(w)) expect(got, `${w} in "${say}"`).toContain(w)
    }
  })
  test('what is left without the impossible reads like a sentence', () => {
    expect(sayAgain(OWNER)).toBe('The last one standing wins.')
    expect(sayAgain('gta style open world city with cars, police chases and online multiplayer with voice chat')).toBe('Open world city with cars. Police chases.')
    expect(sayAgain('I want a game where you play as Elon Musk on Mars')).toBe('You play as somebody on Mars.')
    expect(sayAgain('A knight in a castle. It rains.')).toBe('A knight in a castle. It rains.')
    // What led to it goes with it, and not when it still leads to something.
    expect(sayAgain('A shooter where 100 players fight each other in the real streets of Berlin with voice chat.')).toBe('A shooter in the real streets of Berlin.')
    expect(sayAgain('A racing game where you race against your friends online on the moon.')).toBe('A racing game on the moon.')
    expect(sayAgain('A racing game with online multiplayer where I race on ice planets.')).toBe('A racing game where I race on ice planets.')
  })
  test('must and never', () => {
    expect(linesIn('A shooter. No blood, no guns. The hero must be a cat. Never use the colour green')).toMatchObject({ must: ['The hero must be a cat.'], never: ['Blood.', 'Guns.', 'The colour green.'] })
    expect(linesIn('no limits, no one gets out, without falling, no multiplayer').never).toEqual([])
  })
  test('a line stands in the brief once, so changing it leaves nothing behind that says the opposite', () => {
    const a = ask('A shooter in an old mall. The hero must be a cat. No blood.')
    expect(a.understood).toBe('A shooter in an old mall. The hero must be a cat. No blood.')
    expect(a).toMatchObject({ game: 'A shooter in an old mall.', must: [{ text: 'The hero must be a cat.' }], never: ['Blood.'] })
    expect(ask('No blood.').game).not.toBe('')
  })
  test('contests in words', () => {
    expect(contestsIn('a daily tournament for the top 5')).toEqual([{ kind: 'contest', every: 'day', winners: 5, name: 'Best of the day' }])
    expect(contestsIn('the best player of every week wins 1000 coins')).toEqual([{ kind: 'contest', every: 'week', winners: 1, name: 'Best of the week' }])
    expect(contestsIn('the best level of the game')).toEqual([])
  })
  test('an answer about coins in own words', () => {
    expect(coinsSaid('the best of every day', MOMENTS)).toMatchObject({ cannot: null, says: null, offers: [{ every: 'day' }] })
    expect(coinsSaid('whoever beats a boss gets 100 coins', MOMENTS).rules).toHaveLength(1)
    expect(coinsSaid('the winner takes all', MOMENTS)).toMatchObject({ cannot: 'pot', says: CAN.pot.says })
    expect(coinsSaid('hmm not sure', MOMENTS).says).toMatch(/Add it as a rule/)
  })
})
