import { readdirSync, readFileSync } from 'node:fs'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import { Talk } from '../src/app/create/talk'
import type { TalkView } from '../src/app/create/use-talk'
import { coinLinesOf, hear, looseOf, moveOn, readTalk, type Ask } from '../src/lib/brief'
import { openIn } from '../src/lib/lock'
import { blankEconomy } from '../src/lib/rules'
import { manifestSchema } from '../src/lib/types'
import { kit } from './kit'
import { OLD_SHOOTER } from './old-shooter'

// The last net behind the reader: words about coins that no rule, contest, note or question came from are said back.
// It never speaks about a price, a story or a payment that was denied, and it never holds up a launch.

vi.mock('../src/components/wallet', () => ({ useWallet: () => ({ session: null, connecting: false }) }))
vi.mock('../src/components/ui', async (real) => ({ ...await real<object>(), useToast: () => () => undefined }))

await kit('earn-net')
const { readPrompt } = await import('../src/lib/server/ai/read/prompt')
const { askFromWords } = await import('../src/lib/server/ai/ask')
const { withLocks } = await import('../src/lib/server/ai/ask/locks')
const templates = Object.fromEntries(readdirSync('games/templates').map((t) => [t, manifestSchema.parse(JSON.parse(readFileSync(`games/templates/${t}/manifest.json`, 'utf8')))]))
/** With the first shooter, where nothing says that a run is won. */
const games = { ...templates, waves: { ...templates.fps!, moments: OLD_SHOOTER } } as typeof templates
const read = (game: string, text: string): Ask => { const m = games[game]!, made = { look: m.look, without: m.without }; return withLocks(askFromWords(text, { template: (game === 'waves' ? 'fps' : game) as never, close: true }, m.moments, made), text, { made }) }
const rules = (game: string, text: string) => readPrompt(text, games[game]!.moments, games[game]!.without).said.map((s) => s.rule)
const net = (game: string, text: string) => read(game, text).loose.map((l) => [l.words, l.coins])

describe('what is said about coins and became nothing', () => {
  test.each<[string, string, string, number | undefined]>([
    ['fps', 'zombie mall. 10 coins a head', '10 coins a head', 10],
    ['racer', 'every overtake pays. 8 coins', 'every overtake pays. 8 coins', 8],
    ['racer', 'i want ppl to come back. race 7 days in a row n u get 1500', 'race 7 days in a row and you get 1500', 1500],
    ['dash', 'not 500 coins per run, just 50 for a new personal goal reached', 'just 50 for a new personal goal reached', 50],
    ['blocks', 'survival world. light a beacon 85 coins, all of them lit 2000 coins', 'all of them lit 2000 coins', 2000],
    ['blocks', 'wood should not pay any coins, only opal, 60 coins', 'only opal, 60 coins', 60],
    ['slasher', 'cut down a guard and 4 coins fall out for you', 'cut down a guard and 4 coins fall out for you', 4],
    ['towers', 'keep the picnic alive till the end for 500 coins', 'keep the picnic alive until the end for 500 coins', 500],
    // Without the word coins, or with two numbers of which nobody can say which one is meant.
    ['fps', 'arena winner gets 1.5k loser gets nothing', 'arena winner gets 1.5k loser gets nothing', 1500],
    ['puzzle', 'quiz game 10 questions. all right 1000 coins, one wrong = zero', 'all right 1000 coins, one wrong = zero', 1000],
    // A thing and coins side by side, and nothing that can be bought: somebody meant something by it.
    ['racer', 'perfect launch 25 coins', 'perfect launch 25 coins', 25],
    ['slasher', 'beat 10 guys without getting hit = jackpot 3000 coins', 'beat 10 guys without getting hit = jackpot 3000 coins', 3000],
    ['puzzle', 'S rank = 250 coins A rank = 100 B rank = 25', 'S rank = 250 coins A rank = 100 B rank = 25', 250],
    ['dash', 'catch falling croissants. 50 caught croissants equal 1 coin.', '50 caught croissants equal 1 coin', 1],
    ['fps', 'laser tag, 10 coins per hit', 'laser tag, 10 coins per hit', 10],
    ['dash', 'für jeden Steinpilz 5 Münzen, Fliegenpilz kostet dich ein Leben', 'für jeden Steinpilz 5 Münzen, Fliegenpilz kostet dich ein Leben', 5],
    ['slasher', 'el que gana se lleva 150 monedas y el que pierde 10 por el esfuerzo', 'el que pierde 10 por el esfuerzo', 10],
    ['slasher', 'western duels at noon, lets say 220 coins a duel', 'western duels at noon, lets say 220 coins a duel', 220],
    ['dash', 'name the right murderer for 800 coins', 'name the right murderer for 800 coins', 800],
    ['dash', 'gold 300 silver 200 bronze 100 (coins)', 'gold 300 silver 200 bronze 100 (coins)', 100],
    ['dash', 'pro Tor 10 Münzen und bei nem Hattrick 100 obendrauf', 'bei nem Hattrick 100 obendrauf', 100],
    ['slasher', 'archery on horseback. bullseye while galloping 30 coins', 'bullseye while galloping 30 coins', 30],
    ['slasher', 'knock out the farmer without losing a feather and theres 333 coins in it for you', 'knock out the farmer without losing a feather and theres 333 coins in it for you', 333],
    ['slasher', 'crossbow vs vampires. stake through the heart: 14 coins', 'stake through the heart: 14 coins', 14],
    ['blocks', 'a beaver builds a dam before the flood comes. dam holds? 90 coins. dam breaks? try again', 'dam holds? 90 coins', 90],
    ['dash', 'plumber in space, 6 coins a leak and 60 if the station never loses air', 'plumber in space, 6 coins a leak and 60 if the station never loses air', 6],
    ['dash', 'snowboard, land a backflip = 12, land a double backflip = 40 coins', 'snowboard, land a backflip = 12', 12],
    ['racer', 'the first gets 2000 coins, second 1000, third 500', 'second 1000, third 500', undefined],
    ['racer', 'the winner gets 2000 coins, second place 1000, third place 500', 'second place 1000, third place 500', undefined],
    ['dash', 'passenger ko time pe chhoda to 40 coin, late hua to kuch nahi', 'passenger ko time pe chhoda to 40 coin, late hua to kuch nahi', 40],
    ['racer', 'coins for every overtake but not many', 'coins for every overtake but not many', undefined],
    // How many is not said, so no number is offered.
    ['fps', 'a boss gives between 100 and 500 coins', 'a boss gives between 100 and 500 coins', undefined],
    ['fps', 'a boss gives 10% more coins', 'a boss gives 10% more coins', undefined],
  ])('%s: %s', (game, text, words, coins) => expect(net(game, text)).toEqual([[words, coins]]))

  test.each<[string, string]>([
    ['cards', 'new card back = 250 coins, golden table = 900 coins'], ['fps', 'a new gun is 500 coins'], ['fps', 'for 100 coins u get a golden gun'], ['racer', 'every new track costs 100 coins to open'],
    ['fps', 'the gang took 50000 coins from the casino'], ['slasher', 'the beast ate 500 coins and now his belly glows'], ['fps', 'the final boss sits on 1 million coins like a dragon'], ['slasher', 'he owes the king 300 coins and thats why he fights'],
    ['fps', 'no coins for kills please, that only brings bots'], ['runner', 'reaching a camp gives u nothing, not even 1 coin'], ['fps', 'survive 7 nights or lose all ur 700 coins'], ['fps', 'zombies explode into 20 coins but its just an effect'],
    ['fps', 'every headshot gives 50 points and a combo of 5 doubles them'], ['fps', 'Survive 15 waves in a burning library. 3 types of monster, 2 bosses, 8 guns.'],
    ['fps', 'revive for 50 coins, new map 1k coins, camo paint 250'], ['dash', 'a combo of 100 gives a star, 5 stars open the next song'], ['racer', 'for 50 coins you can start a race'], ['dash', 'want a new hat? 90 coins'], ['fps', 'a gun = 40, a rocket = 90 coins'], ['slasher', 'a night in the hotel is 20 coins'], ['racer', 'carrera de caracoles, el casco nuevo vale 60 monedas y las ruedas 80'],
    ['racer', 'damage: every crash 10 coins repair'], ['cards', 'ante is 10 coins a duel'], ['racer', 'nitro for 5 coins, tires for 15 coins'], ['fps', '1000 coins is all he has left after the war'], ['fps', '500 coins max can be paid per day'],
    ['blocks', 'u can melt 3 gold into 10 coins at the furnace'], ['slasher', "le monstre porte un sac avec 500 pièces sur le dos, c'est juste pour le style"],
  ])('nothing for a price, a story or what is denied, %s: %s', (game, text) => expect(net(game, text)).toEqual([]))

  test('a payment that is no rule yet has the button that makes one, and no note that sends people looking for it', () => {
    for (const [text, coins] of [['Players get 500 coins.', 500], ['put it on the app store, winners get 500 coins a match, its a dodgeball game', 500]] as const) {
      const a = read('waves', text)
      expect(a.notes.filter((n) => n.id === 'rule'), text).toEqual([])
      expect(a.loose.map((l) => l.coins), text).toEqual([coins])
    }
  })
  test('what became a rule, a contest, a note or a question is not said a second time', () => {
    expect(net('fps', '5 coins per headshot')).toEqual([])
    expect(net('fps', 'every 10 minutes the best 3 share 5% of the prize pot')).toEqual([])
    const noted = read('fps', 'The best player of the week gets 500 coins.')
    expect([noted.loose, noted.notes.map((n) => n.id)]).toEqual([[], ['rule']])
    const locked = read('fps', 'you have to pay 100 coins to enter and the winner of the bet gets 200 coins')
    expect(locked.questions.some((q) => q.cannot)).toBe(true)
    expect(locked.loose).toEqual([])
  })
  test('a sentence that only says in general that there is something to earn is left to the question about it', () => {
    const a = read('racer', 'A race on ice. The longer you run the more coins you get.')
    expect([a.loose, a.questions.some((q) => q.topic === 'coins')]).toEqual([[], true])
  })

  test('"each one" stands for the thing in front of it, and is never a condition of its own', () => {
    for (const [text, key] of [['headshots only game lol. each one drops 5 of my coin into ur wallet', 'headshot'], ['zombies everywhere. each one gives 3 coins', 'enemy-beaten'], ['a forest with goblins, every single one of them drops 2 coins', 'enemy-beaten']] as const) {
      expect(rules('fps', text).map((r) => [r.when, r.limit]), text).toEqual([[{ on: 'moment', key, nth: 1 }, { times: 5, per: 'day' }]])
    }
    // Without the word coins it is no rule, and it is said back.
    expect(net('fps', 'Headshots only game. each one drops 5')).toEqual([['Headshots only game. each one drops 5', 5]])
    expect(rules('fps', 'it has a lake. each one pays 5 coins')).toEqual([])
  })
  test('the last number of "between 5 and 20" is not offered as a rule', () => {
    for (const text of ['between 5 and 20 coins per kill', '5 to 20 coins per kill', '5-20 coins per kill', '5 or 20 coins per kill']) expect([rules('fps', text), net('fps', text).map(([, n]) => n)], text).toEqual([[], [undefined]])
  })

  test('it never holds up a launch, and is gone once they answered it', () => {
    const text = 'A shooter in a zombie mall. 10 coins a head.', ask = read('fps', text), t = moveOn(null, text, ask)
    expect([openIn(ask, {}), looseOf(t).map((l) => l.words)]).toEqual([[], ['10 coins a head']])
    expect(coinLinesOf(t)).toEqual(['10 coins a head'])
    const heard = hear(t, '10 coins a head')
    expect([looseOf(heard), coinLinesOf(heard)]).toEqual([[], []])
    // It stays answered when something else changes and when the page is opened again.
    expect(looseOf(moveOn(heard, `${text} It rains.`, read('fps', `${text} It rains.`)))).toEqual([])
    expect(looseOf(readTalk(JSON.parse(JSON.stringify(heard)))!)).toEqual([])
  })

  test('the page says it before the first question, when the questions are skipped, and in the brief, and only once', () => {
    const text = 'A shooter in a zombie mall. 10 coins a head.', t = moveOn(null, text, read('fps', text))
    const shown = (talk: typeof t) => renderToStaticMarkup(h(Talk, { view: { talk, busy: false, stale: false, failed: false, template: 'fps', waits: false, open: [], signIn: null, set: () => {}, read: () => {}, retry: () => {} } as TalkView, config: undefined, typed: true, held: false, money: { economy: blankEconomy(), symbol: 'MALL', onEconomy: () => {} }, onRule: () => {} }))
    const brief = { ...t, extra: [{ key: '+1', side: 'must' as const, text: 'Neon signs.' }], skipped: true }
    for (const [name, talk] of [['question', t], ['skipped', { ...t, skipped: true }], ['brief', brief]] as const) {
      const html = shown(talk)
      expect(html.match(/Nobody earns anything for/g), name).toHaveLength(1)
      expect(html.match(/“10 coins a head”/g), name).toHaveLength(1)
      expect([html.includes('Make a rule'), html.includes('Not meant that way')], name).toEqual([true, true])
      expect(shown(hear(talk, '10 coins a head')), name).not.toContain('10 coins a head”')
    }
  })
})
