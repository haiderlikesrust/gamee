import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { blankEconomy, describeRule, type Terms } from '../src/lib/rules'
import { readRule } from '../src/lib/server/ai/read'
import { toNumber } from '../src/lib/server/ai/read/words'
import { manifestSchema, ruleSchema, type Rule } from '../src/lib/types'

// Sentences the way creators write them, and the rule each one has to become. What
// stands in quotes on the right stays in the creator's words and waits for the AI.

const perks = { items: [], scoreTimes: 1, shopOff: 0 }
const base = blankEconomy()
const economy = {
  ...base,
  items: [{ id: 'gold-kart', name: 'Golden Kart' }, { id: 'potion', name: 'Health Potion' }] as Terms['economy']['items'],
  tiers: [...base.tiers, { id: 'silver', name: 'Silver', minHold: 1000, perks }, { id: 'whale', name: 'Whale', minHold: 1_000_000, perks }] as Terms['economy']['tiers'],
  groups: [{ id: 'early', name: 'Early fans', perks }] as unknown as Terms['economy']['groups'],
}
const terms = Object.fromEntries(['fps', 'slasher', 'racer', 'runner'].map((t) => [t, {
  symbol: 'MOSS', economy, moments: manifestSchema.parse(JSON.parse(readFileSync(`games/templates/${t}/manifest.json`, 'utf8'))).moments,
}])) as unknown as Record<'fps' | 'slasher' | 'racer' | 'runner', Terms>

function short(r: Rule): string {
  const w = r.when
  const when = w.on === 'moment' ? w.key + (w.nth > 1 ? `*${w.nth}` : '') : w.on === 'score' ? `score ${w.points}` : w.on === 'seconds' ? `${w.seconds}s` : w.on === 'streak' ? `streak ${w.days}` : w.on === 'buy' ? `buy${w.item ? ` ${w.item}` : ''}` : w.on === 'words' ? `"${w.text}"` : w.on
  const then = r.then.map((t) => {
    switch (t.do) {
      case 'points': return `points ${t.points}`
      case 'score': return `score ${t.times} ${t.seconds}s`
      case 'life': return `life ${t.lives}`
      case 'heal': return `heal ${t.percent}`
      case 'boost': return `${t.what} ${t.times} ${t.seconds}s`
      case 'say': return `say "${t.text}"`
      case 'look': return `look ${[t.time, t.weather].filter(Boolean).join(' ')}`
      case 'item': return `item ${t.item}`
      case 'badge': return `badge "${t.name}"`
      case 'coins': return `coins ${t.coins}`
      case 'words': return `"${t.text}"`
      case 'pack': return 'pack'
    }
  }).join(' + ')
  return `${when} > ${then}${r.who.tier ? ` @${r.who.tier}` : ''}${r.who.group ? ` @${r.who.group}` : ''} ${r.limit.times}/${r.limit.per}`
}

type Case = [game: keyof typeof terms, sentence: string, rule: string]
const ENGLISH: Case[] = [
  ['fps', 'When someone beats the boss, give them 500 points', 'boss-beaten > points 500 20/run'],
  ['fps', 'every headshot gives 50 points', 'headshot > points 50 100/run'],
  ['fps', 'Give 5k coins for beating the boss', 'boss-beaten > coins 5000 1/day'],
  ['fps', '10 headshots = double score for 10 seconds', 'headshot*10 > score 2 10s 1/run'],
  ['fps', 'every 10 headshots double score for 10 seconds', 'headshot*10 > score 2 10s 100/run'],
  ['fps', 'If a player survives 3 minutes, heal them fully', '180s > heal 100 1/run'],
  ['fps', 'make it night when the boss arrives', 'boss-comes > look night 20/run'],
  ['fps', 'Whoever reaches 10,000 points gets the badge "Sharpshooter"', 'score 10000 > badge "Sharpshooter" 1/ever'],
  ['fps', 'when a wave is cleared, 1 extra life', 'wave-cleared > life 1 20/run'],
  ['fps', 'clearing a wave without getting hit gives 1.5m points', 'clean-wave > points 1000000 20/run'],
  ['fps', 'after every boss players can rip a pack', 'boss-beaten > pack 100/run'],
  ['fps', 'When a run starts say "Good luck out there"', 'start > say "Good luck out there" 1/run'],
  ['fps', 'Silver and above get double points for 20 seconds when a run starts', 'start > score 2 20s @silver 1/run'],
  ['fps', 'when the boss dies it starts to snow', 'boss-beaten > look snow 20/run'],
  ['fps', 'When a drone is shot down the pilot parachutes out and waves', 'drone-down > "the pilot parachutes out and waves" 20/run'],
  ['fps', 'when someone finds the hidden cave, give 2000 points', '"someone finds the hidden cave" > points 2000 20/run'],
  ['fps', 'only once: beating the boss gives the badge Boss Slayer', 'boss-beaten > badge "Boss Slayer" 1/ever'],
  ['fps', 'players who play 7 days in a row get 10000 MOSS', 'streak 7 > coins 10000 1/day'],
  ['fps', '7 day streak: free health potion', 'streak 7 > item potion 1/day'],
  ['fps', 'when somebody buys the Golden Kart, show "Nice ride"', 'buy gold-kart > say "Nice ride" 1/run'],
  ['fps', 'When a player opens a pack, it snows for everyone', 'pack > look snow 1/run'],
  ['fps', 'kill the boss -> 3 lives', 'boss-beaten > life 3 20/run'],
  ['fps', 'when a player gets a headshot they move faster for 5 seconds', 'headshot > speed 1.3 5s 20/run'],
  ['fps', 'after 10 minutes 50% more damage for 1 minute', '600s > damage 1.5 60s 1/run'],
  ['fps', 'every time someone picks up a health pack, 25 points and 20% health', 'health-taken > points 25 + heal 20 100/run'],
  ['fps', 'At 50k points turn it to night with rain', 'score 50000 > look night rain 1/run'],
  ['fps', 'Give early fans 1000 coins once a day when they beat a boss', 'boss-beaten > coins 1000 @early 1/day'],
  ['racer', 'whoever wins the race gets 5,000 coins, once a day', 'race-won > coins 5000 1/day'],
  ['racer', 'perfect drift = 250 points', 'perfect-drift > points 250 20/run'],
  ['racer', 'each clean lap gives a speed boost for 8 seconds', 'clean-lap > speed 1.3 8s 100/run'],
  ['racer', 'finishing on the podium 1000 points', 'podium > points 1000 20/run'],
  ['racer', 'when you take the lead say "In front"', 'lead > say "In front" 20/run'],
  ['racer', 'overtake 5 cars and get 300 points', 'overtake*5 > points 300 1/run'],
  ['racer', 'every third lap triple score for 15 seconds', 'lap-finished*3 > score 3 15s 100/run'],
  ['racer', 'the first time someone wins a race they get the badge "First win"', 'race-won > badge "First win" 1/ever'],
  ['racer', 'whales get the golden kart when they win a race', 'race-won > item gold-kart @whale 1/day'],
  ['racer', 'if it rains, all rivals slow down', '"it rains" > "all rivals slow down" 20/run'],
  ['runner', 'every gem gives 100 points', 'gem-found > points 100 100/run'],
  ['runner', 'when a player falls off, say "Up you get"', 'fall > say "Up you get" 20/run'],
  ['runner', '50 coins picked up: 1 life', 'coin-taken*50 > life 1 1/run'],
  ['runner', 'reaching a camp heals half of the health', 'camp-reached > heal 50 20/run'],
  ['slasher', 'when the golem is beaten the sun comes up', 'golem-beaten > look dawn 20/run'],
  ['slasher', 'every parry gives 2x damage for 6 seconds', 'parry > damage 2 6s 100/run'],
  ['slasher', 'if you catch the axe you get 40 points', 'axe-caught > points 40 20/run'],
  ['slasher', 'after 20 hits in a row, 500 points', 'chain-twenty > points 500 20/run'],
  ['slasher', 'when you parry you heal 10%', 'parry > heal 10 20/run'],
  ['fps', 'after the first boss, open a pack', 'boss-beaten > pack 1/run'],
  ['fps', 'every boss drops a pack', 'boss-beaten > pack 100/run'],
  ['fps', 'I want that when you kill 5 enemies you get 1 life', 'enemy-beaten*5 > life 1 1/run'],
  ['fps', 'at the start give everyone double damage for 30 sec', 'start > damage 2 30s 1/run'],
  ['fps', 'score goes 2x when a wave is cleared', 'wave-cleared > score 2 20s 20/run'],
  ['fps', 'whoever survives wave 10 gets a badge', 'wave-cleared*10 > badge "Wave cleared" 1/ever'],
  ['fps', 'give a free Golden Kart to players that play 3 days in a row', 'streak 3 > item gold-kart 1/day'],
  ['racer', 'the winner of the race gets 5000 coins', 'race-won > coins 5000 1/day'],
  ['racer', 'each time you overtake somebody your speed goes up by 10% for 5 seconds', 'overtake > speed 1.1 5s 100/run'],
  ['racer', 'when it is the last lap it gets dark', '"it is the last lap" > look night 20/run'],
  ['runner', 'when you reach the fifth camp snow starts to fall', 'camp-five > look snow 20/run'],
]
const OTHERS: Case[] = [
  ['fps', 'Cuando alguien mata al jefe, dale 500 puntos', 'boss-beaten > points 500 20/run'],
  ['fps', 'cada disparo en la cabeza da 50 puntos', 'headshot > points 50 100/run'],
  ['fps', 'si un jugador sobrevive 3 minutos, dale una vida extra', '180s > life 1 1/run'],
  ['fps', 'después de cada jefe pueden abrir un sobre', 'boss-beaten > pack 100/run'],
  ['racer', 'quien gana la carrera recibe 5.000 monedas una vez al día', 'race-won > coins 5000 1/day'],
  ['fps', 'cuando empieza la partida, que sea de noche', 'start > look night 1/run'],
  ['fps', '7 días seguidos: 10 mil MOSS', 'streak 7 > coins 10000 1/day'],
  ['fps', "Quand quelqu'un bat le boss, donne 500 points", 'boss-beaten > points 500 20/run'],
  ['fps', 'chaque tir dans la tête donne 50 points', 'headshot > points 50 100/run'],
  ['racer', 'à chaque tour terminé, 10 % de vie', 'lap-finished > heal 10 100/run'],
  ['fps', 'après 2 minutes, score doublé pendant 10 secondes', '120s > score 2 10s 1/run'],
  ['fps', 'quand la partie commence, il neige', 'start > look snow 1/run'],
  ['racer', 'celui qui gagne la course reçoit 5000 pièces une fois par jour', 'race-won > coins 5000 1/day'],
  ['fps', 'Wenn jemand den Boss besiegt, bekommt er 500 Punkte', 'boss-beaten > points 500 20/run'],
  ['fps', 'jeder Kopfschuss gibt 50 Punkte', 'headshot > points 50 100/run'],
  ['fps', 'nach jedem Boss ein Kartenpack öffnen', 'boss-beaten > pack 100/run'],
  ['racer', 'Wer das Rennen gewinnt, bekommt 5.000 Münzen, einmal am Tag', 'race-won > coins 5000 1/day'],
  ['fps', 'wenn das Spiel startet, soll es regnen', 'start > look rain 1/run'],
  ['fps', 'Wer 3 Minuten überlebt, bekommt ein Extraleben', '180s > life 1 1/run'],
  ['fps', 'Quando alguém derrota o chefe, ganha 500 pontos', 'boss-beaten > points 500 20/run'],
  ['slasher', 'cada vez que matas a un enemigo, 10 puntos', 'enemy-beaten > points 10 100/run'],
  ['fps', 'cuando compres algo en la tienda di "Gracias"', 'buy > say "Gracias" 1/run'],
  ['fps', 'alle 5 Kopfschüsse ein Leben', 'headshot*5 > life 1 100/run'],
  ['fps', 'cada tiro na cabeça dá 50 pontos', 'headshot > points 50 100/run'],
  ['racer', 'quem vence a corrida recebe 5000 moedas uma vez por dia', 'race-won > coins 5000 1/day'],
  ['fps', 'depois de cada chefe pode abrir um pacote de cartas', 'boss-beaten > pack 100/run'],
  ['fps', 'ao chegar a 10 mil pontos fica de noite', 'score 10000 > look night 1/run'],
]

/** Close to something the reader knows, but not the same. A guess would do something the creator never said. */
const NO_GUESS: Case[] = [
  ['fps', 'headshots with the shotgun give 100 points', '"headshots with the shotgun" > points 100 20/run'],
  ['fps', 'when nobody beats the boss, everyone gets 100 points', '"nobody beats the boss" > points 100 20/run'],
  ['fps', 'when no boss is beaten in a run, give 100 points', '"no boss is beaten in a run" > points 100 20/run'],
  ['fps', 'when a player beats the boss without shooting, 5000 points', '"a player beats the boss without shooting" > points 5000 20/run'],
  ['fps', 'if someone beats the boss in under 2 minutes, one extra life', '"someone beats the boss in under 2 minutes" > life 1 20/run'],
  ['fps', 'every 1000 points give an extra life', '"every 1000 points" > life 1 100/run'],
  ['fps', 'at wave 5, double score for 30 seconds', '"wave 5" > score 2 30s 20/run'],
  ['fps', 'when someone gets a headshot or beats the boss, 10 points', '"someone gets a headshot or beats the boss" > points 10 20/run'],
  ['fps', 'when a player gets shot, take away 50 points', '"a player gets shot" > "take away 50 points" 20/run'],
  ['fps', 'when the boss is beaten, -50 points', 'boss-beaten > "50 points" 20/run'],
  ['fps', 'when the boss arrives, enemies move faster for 10 seconds', 'boss-comes > "enemies move faster for 10 seconds" 20/run'],
  ['fps', 'when the boss is beaten, a 50% chance of 1000 points', 'boss-beaten > "a 50% chance of 1000 points" 20/run'],
  ['fps', 'when the boss is beaten, give 100 points and a dancing cat', 'boss-beaten > "give 100 points and a dancing cat" 20/run'],
  ['racer', 'when someone wins without a crash, 900 points', '"someone wins without a crash" > points 900 20/run'],
  ['racer', 'when two players crash into each other, say "Ouch"', '"two players crash into each other" > say "Ouch" 20/run'],
  ['runner', 'when a critter eats a coin, make it foggy', '"a critter eats a coin" > look fog 20/run'],
]
/** No rule comes out of these, and the answer says what to do. */
const PROBLEMS: Case[] = [
  ['fps', 'make the game more fun', 'Say when it happens and what players get, for example "when someone beats the boss, give them 500 points".'],
  ['fps', 'when someone beats the boss', 'Say what should happen then, for example "give them 500 points".'],
  ['fps', 'when health is low make the screen red', 'Put a comma between when it happens and what happens then.'],
  ['fps', 'give 5 % of the treasury to the winner', 'A rule can pay coins from the prize pot, for example "give them 500 MOSS". It can do nothing else with money.'],
  ['racer', 'if it rains all rivals slow down', 'Put a comma between when it happens and what happens then.'],
  ['racer', 'when someone wins the race, send them 1 SOL', 'A rule can pay coins from the prize pot, for example "give them 500 MOSS". It can do nothing else with money.'],
  ['fps', 'when somebody buys the Golden Kart, give 500 coins', 'Buying something cannot pay coins back.'],
  ['fps', 'when a player opens a pack, give 500 points', 'Opening a pack can change how things look, but never the score, the strength or a prize.'],
  ['fps', 'when the run ends, one extra life', 'No run is going at that moment. Pick something the player keeps, a line of text or a pack.'],
  ['fps', '...', 'Say when it happens and what players get, for example "when someone beats the boss, give them 500 points".'],
]
const read = (game: Case[0], sentence: string) => { const r = readRule(sentence, terms[game]); return r.rule ? short(r.rule) : r.problem }

describe('a rule out of a sentence', () => {
  test.each(ENGLISH)('%s: %s', (game, sentence, rule) => expect(read(game, sentence)).toBe(rule))
  test.each(OTHERS)('%s: %s', (game, sentence, rule) => expect(read(game, sentence)).toBe(rule))
  test.each(NO_GUESS)('stays in words, %s: %s', (game, sentence, rule) => expect(read(game, sentence)).toBe(rule))
  test.each(PROBLEMS)('no rule, %s: %s', (game, sentence, problem) => expect(read(game, sentence)).toBe(problem))

  test('the sentence the site writes can be read back', () => {
    const rules = [
      { when: { on: 'moment', key: 'headshot', nth: 3 }, then: [{ do: 'points', points: 1500 }], limit: { times: 20, per: 'run' } },
      { when: { on: 'moment', key: 'boss-beaten' }, who: { tier: 'silver' }, then: [{ do: 'coins', coins: 5000 }, { do: 'badge', name: 'Boss Slayer' }], limit: { times: 1, per: 'day' } },
      { when: { on: 'start' }, who: { group: 'early' }, then: [{ do: 'score', times: 1.5, seconds: 60 }, { do: 'boost', what: 'speed', times: 1.25, seconds: 20 }], limit: { times: 1, per: 'run' } },
      { when: { on: 'seconds', seconds: 180 }, then: [{ do: 'life', lives: 2 }, { do: 'heal', percent: 40 }], limit: { times: 1, per: 'run' } },
      { when: { on: 'score', points: 25_000 }, then: [{ do: 'look', time: 'night', weather: 'rain' }, { do: 'say', text: 'Watch out, it gets dark' }], limit: { times: 1, per: 'run' } },
      { when: { on: 'streak', days: 7 }, then: [{ do: 'item', item: 'potion' }], limit: { times: 1, per: 'day' } },
      { when: { on: 'buy', item: 'gold-kart' }, then: [{ do: 'pack' }], limit: { times: 1, per: 'run' } },
      { when: { on: 'end' }, then: [{ do: 'say', text: 'See you tomorrow' }], limit: { times: 1, per: 'run' } },
    ].map((r) => ruleSchema.parse({ id: 'r', ...r }))
    for (const r of rules) { const back = readRule(describeRule(r, terms.fps), terms.fps); expect(back.rule && short(back.rule), describeRule(r, terms.fps)).toBe(short(r)) }
  })
  test('what is filled in is said', () => {
    expect(readRule('double score when a run starts', terms.fps).notes).toEqual(['You did not say how long the score boost lasts, so it is 20 seconds.'])
    expect(readRule('give everyone 100 points', terms.fps).notes).toEqual(['You did not say when, so it happens when a run starts.'])
    expect(readRule('give 10 lives when the boss is beaten', terms.fps).notes).toEqual(['A rule can give 3 lives at most.'])
  })
  test('nothing in a sentence can break it', () => {
    for (const s of ['', ' ', '\u0000', '((((', 'when when when when', '"""', '§§ -1 points', 'a'.repeat(400), 'wenn '.repeat(80), '1e999 points when a run starts', '\u202Ewhen, then', '<script>, <script>', '[a-z]+ (.*)+$, \\d+', '🎮 when 🎮, 🎮'])
      expect(() => readRule(s, terms.fps)).not.toThrow()
    const began = performance.now()
    readRule('when a player of the team and the other one '.repeat(9), terms.fps)
    expect(performance.now() - began).toBeLessThan(300)
  })
  test('numbers', () => {
    for (const [s, n] of [['5k', 5000], ['1.5m', 1_500_000], ['10,000', 10_000], ['10.000', 10_000], ['1,5 mio', 1_500_000], ['2.5', 2.5], ['10 mil', 10_000], ['ten', 10], ['half a million', 500_000], ['1,234,567.5', 1_234_567.5], ['funf', 5]] as const) expect(toNumber(s), s).toBe(n)
  })
})
