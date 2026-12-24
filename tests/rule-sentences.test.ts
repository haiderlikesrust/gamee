import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { blankEconomy, describeRule, type Terms } from '../src/lib/rules'
import { readRule } from '../src/lib/server/ai/read'
import { rulesInPrompt } from '../src/lib/server/ai/read/prompt'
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
/** A shooter with waves and drones. Games like it were built from the first shooter and are still online, and a new one can become one. */
const WAVES = Object.entries({
  'enemy-beaten': 'an enemy is beaten', headshot: 'an enemy is beaten with a headshot', 'drone-down': 'a drone is shot down', 'barrel-kill': 'a barrel blows up an enemy', 'chain-ten': 'ten enemies are beaten without a break',
  'wave-cleared': 'a wave is cleared', 'clean-wave': 'a wave is cleared without a scratch', 'boss-comes': 'a boss arrives', 'boss-beaten': 'a boss is beaten', 'shotgun-found': 'the shotgun is picked up', 'health-taken': 'a health pack is picked up',
}).map(([key, label]) => ({ key, label }))
const terms = {
  ...Object.fromEntries(['fps', 'slasher', 'racer', 'runner'].map((t) => [t, {
    symbol: 'MOSS', economy, moments: manifestSchema.parse(JSON.parse(readFileSync(`games/templates/${t}/manifest.json`, 'utf8'))).moments,
  }])), waves: { symbol: 'MOSS', economy, moments: WAVES },
} as unknown as Record<'fps' | 'waves' | 'slasher' | 'racer' | 'runner', Terms>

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
  ['waves', 'When someone beats the boss, give them 500 points', 'boss-beaten > points 500 20/run'],
  ['waves', 'every headshot gives 50 points', 'headshot > points 50 100/run'],
  ['waves', 'Give 5k coins for beating the boss', 'boss-beaten > coins 5000 1/day'],
  ['waves', '10 headshots = double score for 10 seconds', 'headshot*10 > score 2 10s 1/run'],
  ['waves', 'every 10 headshots double score for 10 seconds', 'headshot*10 > score 2 10s 100/run'],
  ['waves', 'If a player survives 3 minutes, heal them fully', '180s > heal 100 1/run'],
  ['waves', 'make it night when the boss arrives', 'boss-comes > look night 20/run'],
  ['waves', 'Whoever reaches 10,000 points gets the badge "Sharpshooter"', 'score 10000 > badge "Sharpshooter" 1/ever'],
  ['waves', 'when a wave is cleared, 1 extra life', 'wave-cleared > life 1 20/run'],
  ['waves', 'clearing a wave without getting hit gives 1.5m points', 'clean-wave > points 1000000 20/run'],
  ['waves', 'after every boss players can rip a pack', 'boss-beaten > pack 100/run'],
  ['waves', 'When a run starts say "Good luck out there"', 'start > say "Good luck out there" 1/run'],
  ['waves', 'Silver and above get double points for 20 seconds when a run starts', 'start > score 2 20s @silver 1/run'],
  ['waves', 'when the boss dies it starts to snow', 'boss-beaten > look snow 20/run'],
  ['waves', 'When a drone is shot down the pilot parachutes out and waves', 'drone-down > "the pilot parachutes out and waves" 20/run'],
  ['waves', 'when someone finds the hidden cave, give 2000 points', '"someone finds the hidden cave" > points 2000 20/run'],
  ['waves', 'only once: beating the boss gives the badge Boss Slayer', 'boss-beaten > badge "Boss Slayer" 1/ever'],
  ['waves', 'players who play 7 days in a row get 10000 MOSS', 'streak 7 > coins 10000 1/day'],
  ['waves', '7 day streak: free health potion', 'streak 7 > item potion 1/day'],
  ['waves', 'when somebody buys the Golden Kart, show "Nice ride"', 'buy gold-kart > say "Nice ride" 1/run'],
  ['waves', 'When a player opens a pack, it snows for everyone', 'pack > look snow 1/run'],
  ['waves', 'kill the boss -> 3 lives', 'boss-beaten > life 3 20/run'],
  ['waves', 'when a player gets a headshot they move faster for 5 seconds', 'headshot > speed 1.3 5s 20/run'],
  ['waves', 'after 10 minutes 50% more damage for 1 minute', '600s > damage 1.5 60s 1/run'],
  ['waves', 'every time someone picks up a health pack, 25 points and 20% health', 'health-taken > points 25 + heal 20 100/run'],
  ['waves', 'At 50k points turn it to night with rain', 'score 50000 > look night rain 1/run'],
  ['waves', 'Give early fans 1000 coins once a day when they beat a boss', 'boss-beaten > coins 1000 @early 1/day'],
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
  ['waves', 'after the first boss, open a pack', 'boss-beaten > pack 1/run'],
  ['waves', 'every boss drops a pack', 'boss-beaten > pack 100/run'],
  ['waves', 'I want that when you kill 5 enemies you get 1 life', 'enemy-beaten*5 > life 1 1/run'],
  ['waves', 'at the start give everyone double damage for 30 sec', 'start > damage 2 30s 1/run'],
  ['waves', 'score goes 2x when a wave is cleared', 'wave-cleared > score 2 20s 20/run'],
  ['waves', 'whoever survives wave 10 gets a badge', 'wave-cleared*10 > badge "Wave cleared" 1/ever'],
  ['waves', 'give a free Golden Kart to players that play 3 days in a row', 'streak 3 > item gold-kart 1/day'],
  ['racer', 'the winner of the race gets 5000 coins', 'race-won > coins 5000 1/day'],
  ['racer', 'each time you overtake somebody your speed goes up by 10% for 5 seconds', 'overtake > speed 1.1 5s 100/run'],
  ['racer', 'when it is the last lap it gets dark', '"it is the last lap" > look night 20/run'],
  ['runner', 'when you reach the fifth camp snow starts to fall', 'camp-five > look snow 20/run'],
  ['racer', 'finish first, get 2000 coins a day', 'race-won > coins 2000 1/day'],
  ['waves', 'first boss kill of the day gives 200 coins', 'boss-beaten > coins 200 1/day'],
  ['waves', 'after the run, offer a card pack', 'end > pack 1/run'],
  ['waves', 'Beating 3 bosses in one run unlocks the badge "Legend"', 'boss-beaten*3 > badge "Legend" 1/ever'],
  ['waves', 'shoot down a drone for 50 points', 'drone-down > points 50 20/run'],
  ['waves', 'an extra life for 5000 points', 'score 5000 > life 1 1/run'],
  ['waves', 'make it rain', 'start > look rain 1/run'],
]
/** The operation shooter: positions, a house, a counter attack, an armoured gunner. */
const OPERATION: Case[] = [
  ['fps', 'When someone beats the boss, give them 500 points', 'boss-beaten > points 500 20/run'],
  ['fps', 'every headshot gives 50 points', 'headshot > points 50 100/run'],
  ['fps', '10 headshots = double score for 10 seconds', 'headshot*10 > score 2 10s 1/run'],
  ['fps', 'make it night when the boss arrives', 'boss-comes > look night 20/run'],
  ['fps', 'whoever wins the mission gets 2000 coins once a day', 'mission-cleared > coins 2000 1/day'],
  ['fps', 'Whenever the player clears a mission, it starts to snow and the player gets 500 points', 'mission-cleared > look snow + points 500 100/run'],
  ['fps', 'cuando completa una mision, 500 puntos', 'mission-cleared > points 500 20/run'],
  ['fps', '4 kills in a row = double score for 10 seconds', 'chain-four > score 2 10s 20/run'],
  ['fps', 'when they kill an enemy with a grenade, 100 points', 'grenade-hit > points 100 20/run'],
  ['fps', 'when they kill a soldier with a headshot, 100 points', 'headshot > points 100 20/run'],
  ['fps', 'when they find a weapon, 50 points', 'gun-found > points 50 20/run'],
  ['fps', 'when a position is taken, 10% health', 'position-taken > heal 10 20/run'],
  ['fps', 'when the counter attack starts, say "Hold the yard"', 'counter-attack > say "Hold the yard" 20/run'],
  ['fps', 'when the house is cleared, open a pack', 'house-cleared > pack 20/run'],
  ['fps', 'after 5 grenade hits, double damage for 20 seconds', 'grenade-hit*5 > damage 2 20s 1/run'],
  ['fps', 'when a spare life is used, heal 50%', 'life-lost > heal 50 20/run'],
  ['fps', 'kill 20 enemies and get the badge "Street cleaner"', 'enemy-beaten*20 > badge "Street cleaner" 1/ever'],
  ['fps', 'cada disparo en la cabeza da 50 puntos', 'headshot > points 50 100/run'],
  ['fps', 'Wenn jemand den Boss besiegt, bekommt er 500 Punkte', 'boss-beaten > points 500 20/run'],
  ['fps', 'the first person to beat the boss gets 10000 coins', 'A rule counts for every player on their own, so nobody can be the first. In Players you can make a group of the first players who finished a run.'],
  ['fps', 'when a wave is cleared, 1 extra life', '"a wave is cleared" > life 1 20/run'],
]
const CLUMSY: Case[] = [
  ['waves', 'when u kill the boss u get 500 coins', 'boss-beaten > coins 500 1/day'],
  ['waves', 'ppl who beat the boss get 500 coins once a day', 'boss-beaten > coins 500 1/day'],
  ['waves', 'when boss dies 500 coins to killer', 'boss-beaten > coins 500 1/day'],
  ['waves', 'headshots give double xp', 'headshot > score 2 20s 20/run'],
  ['waves', 'when somebody wins they open a pokemon pack', '"somebody wins" > pack 20/run'],
  ['waves', 'give the badge Harbor rat to everybody who clears 3 waves', 'wave-cleared*3 > badge "Harbor rat" 1/ever'],
  ['waves', 'when someone clears a wave give a badge called night owl', 'wave-cleared > badge "night owl" 1/ever'],
  ['waves', 'when the boss dies, a badge called Toast King and 100 points', 'boss-beaten > badge "Toast King" + points 100 1/day'],
  ['waves', 'the 5th time in a run that a wave is cleared, 200 points', 'wave-cleared*5 > points 200 1/run'],
  ['racer', 'when you race 5 days in a row you get the badge Baker', 'streak 5 > badge "Baker" 1/ever'],
  ['slasher', 'if they show up and fight 3 days straight give 100 coins', 'streak 3 > coins 100 1/day'],
]
const OTHERS: Case[] = [
  ['waves', 'Cuando alguien mata al jefe, dale 500 puntos', 'boss-beaten > points 500 20/run'],
  ['waves', 'cada disparo en la cabeza da 50 puntos', 'headshot > points 50 100/run'],
  ['waves', 'si un jugador sobrevive 3 minutos, dale una vida extra', '180s > life 1 1/run'],
  ['waves', 'después de cada jefe pueden abrir un sobre', 'boss-beaten > pack 100/run'],
  ['racer', 'quien gana la carrera recibe 5.000 monedas una vez al día', 'race-won > coins 5000 1/day'],
  ['waves', 'cuando empieza la partida, que sea de noche', 'start > look night 1/run'],
  ['waves', '7 días seguidos: 10 mil MOSS', 'streak 7 > coins 10000 1/day'],
  ['waves', "Quand quelqu'un bat le boss, donne 500 points", 'boss-beaten > points 500 20/run'],
  ['waves', 'chaque tir dans la tête donne 50 points', 'headshot > points 50 100/run'],
  ['racer', 'à chaque tour terminé, 10 % de vie', 'lap-finished > heal 10 100/run'],
  ['waves', 'après 2 minutes, score doublé pendant 10 secondes', '120s > score 2 10s 1/run'],
  ['waves', 'quand la partie commence, il neige', 'start > look snow 1/run'],
  ['racer', 'celui qui gagne la course reçoit 5000 pièces une fois par jour', 'race-won > coins 5000 1/day'],
  ['waves', 'Wenn jemand den Boss besiegt, bekommt er 500 Punkte', 'boss-beaten > points 500 20/run'],
  ['waves', 'jeder Kopfschuss gibt 50 Punkte', 'headshot > points 50 100/run'],
  ['waves', 'nach jedem Boss ein Kartenpack öffnen', 'boss-beaten > pack 100/run'],
  ['racer', 'Wer das Rennen gewinnt, bekommt 5.000 Münzen, einmal am Tag', 'race-won > coins 5000 1/day'],
  ['waves', 'wenn das Spiel startet, soll es regnen', 'start > look rain 1/run'],
  ['waves', 'Wer 3 Minuten überlebt, bekommt ein Extraleben', '180s > life 1 1/run'],
  ['waves', 'Quando alguém derrota o chefe, ganha 500 pontos', 'boss-beaten > points 500 20/run'],
  ['slasher', 'cada vez que matas a un enemigo, 10 puntos', 'enemy-beaten > points 10 100/run'],
  ['waves', 'cuando compres algo en la tienda di "Gracias"', 'buy > say "Gracias" 1/run'],
  ['waves', 'alle 5 Kopfschüsse ein Leben', 'headshot*5 > life 1 100/run'],
  ['waves', 'cada tiro na cabeça dá 50 pontos', 'headshot > points 50 100/run'],
  ['racer', 'quem vence a corrida recebe 5000 moedas uma vez por dia', 'race-won > coins 5000 1/day'],
  ['waves', 'depois de cada chefe pode abrir um pacote de cartas', 'boss-beaten > pack 100/run'],
  ['waves', 'ao chegar a 10 mil pontos fica de noite', 'score 10000 > look night 1/run'],
  ['racer', 'cada vuelta limpia 200 puntos', 'clean-lap > points 200 100/run'],
  ['racer', 'si ganas la carrera te llevas 1000 monedas', 'race-won > coins 1000 1/day'],
  ['racer', 'pro Runde 100 Punkte', 'lap-finished > points 100 20/run'],
  ['waves', 'wenn der Boss vom Spieler besiegt wird, 10 Punkte', 'boss-beaten > points 10 20/run'],
  ['runner', 'quand on attrape une gemme on gagne 100 points', 'gem-found > points 100 20/run'],
]

/** Close to something the reader knows, but not the same. A guess would do something the creator never said. */
const NO_GUESS: Case[] = [
  ['waves', 'headshots with the shotgun give 100 points', '"headshots with the shotgun" > points 100 20/run'],
  ['waves', 'when nobody beats the boss, everyone gets 100 points', '"nobody beats the boss" > points 100 20/run'],
  ['waves', 'when no boss is beaten in a run, give 100 points', '"no boss is beaten in a run" > points 100 20/run'],
  ['waves', 'when a player beats the boss without shooting, 5000 points', '"a player beats the boss without shooting" > points 5000 20/run'],
  ['waves', 'if someone beats the boss in under 2 minutes, one extra life', '"someone beats the boss in under 2 minutes" > life 1 20/run'],
  ['waves', 'every 1000 points give an extra life', '"every 1000 points" > life 1 100/run'],
  ['waves', 'at wave 5, double score for 30 seconds', '"wave 5" > score 2 30s 20/run'],
  ['waves', 'when someone gets a headshot or beats the boss, 10 points', '"someone gets a headshot or beats the boss" > points 10 20/run'],
  ['waves', 'when a player gets shot, take away 50 points', '"a player gets shot" > "take away 50 points" 20/run'],
  ['waves', 'when the boss is beaten, -50 points', 'boss-beaten > "-50 points" 20/run'],
  ['waves', 'when the boss arrives, enemies move faster for 10 seconds', 'boss-comes > "enemies move faster for 10 seconds" 20/run'],
  ['waves', 'when the boss is beaten, a 50% chance of 1000 points', 'boss-beaten > "a 50% chance of 1000 points" 20/run'],
  ['waves', 'when the boss is beaten, give 100 points and a dancing cat', 'boss-beaten > "give 100 points and a dancing cat" 20/run'],
  ['racer', 'when someone wins without a crash, 900 points', '"someone wins without a crash" > points 900 20/run'],
  ['racer', 'when two players crash into each other, say "Ouch"', '"two players crash into each other" > say "Ouch" 20/run'],
  ['runner', 'when a critter eats a coin, make it foggy', '"a critter eats a coin" > look fog 20/run'],
  ['waves', 'when the boss is beaten − 50 points', 'boss-beaten > "− 50 points" 20/run'],
  ['waves', 'when you get a headshot 10% chance to get a life', 'headshot > "10% chance to get a life" 20/run'],
  ['waves', 'when the boss arrives the boss gets double damage', 'boss-comes > "the boss gets double damage" 20/run'],
  // The game does it to the player.
  ['waves', 'when a player is killed by the boss, say "Ouch"', '"a player is killed by the boss" > say "Ouch" 20/run'],
  ['slasher', 'when the golem kills a player, make it night', '"the golem kills a player" > look night 20/run'],
  ['waves', 'when an enemy kills you, lose a life', '"an enemy kills you" > "lose a life" 20/run'],
  ['racer', 'when you get overtaken, 5 points', '"you get overtaken" > points 5 20/run'],
  ['waves', 'cuando el jefe te mata, 10 puntos', '"el jefe te mata" > points 10 20/run'],
  ['waves', 'quand le boss te tue, 10 points', '"le boss te tue" > points 10 20/run'],
  ['waves', 'wenn der Boss dich tötet, 10 Punkte', '"der Boss dich tötet" > points 10 20/run'],
  ['waves', 'quando o chefe te derrota, 10 pontos', '"o chefe te derrota" > points 10 20/run'],
]
/** No rule comes out of these, and the answer says what to do. */
const PROBLEMS: Case[] = [
  ['waves', 'make the game more fun', 'Say when it happens and what players get, for example "when someone beats the boss, give them 500 points".'],
  ['waves', 'when someone beats the boss', 'Say what should happen then, for example "give them 500 points".'],
  ['waves', 'when health is low make the screen red', 'Put a comma between when it happens and what happens then.'],
  ['waves', 'give 5 % of the treasury to the winner', 'A rule can pay coins from the prize pot, for example "give them 500 MOSS". It can do nothing else with money.'],
  ['waves', 'when a player buys a pack, 100 points', 'Opening a pack can change how things look, but never the score, the strength or a prize.'],
  ['waves', 'when the boss kills you lose a life', 'Put a comma between when it happens and what happens then.'],
  ['waves', 'every 30 seconds 50 points', 'Put a comma between when it happens and what happens then.'],
  ['racer', 'if it rains all rivals slow down', 'Put a comma between when it happens and what happens then.'],
  ['racer', 'when someone wins the race, send them 1 SOL', 'A rule can pay coins from the prize pot, for example "give them 500 MOSS". It can do nothing else with money.'],
  ['waves', 'when somebody buys the Golden Kart, give 500 coins', 'Buying something cannot pay coins back.'],
  ['waves', 'when a player opens a pack, give 500 points', 'Opening a pack can change how things look, but never the score, the strength or a prize.'],
  ['waves', 'when the run ends, one extra life', 'No run is going at that moment. Pick something the player keeps, a line of text or a pack.'],
  ['waves', 'kill boss get coins', 'Say how many coins, for example "give them 500 MOSS".'],
  ['waves', 'when the boss dies, 500 coins and a dancing cat', 'Only the prize pot can pay coins, so they need a rule of their own, for example "give them 500 MOSS". Put the rest into a second rule.'],
  ['waves', 'the first person to beat the boss gets 10000 coins', 'A rule counts for every player on their own, so nobody can be the first. In Players you can make a group of the first players who finished a run.'],
  ['waves', 'top 3 of the day get 1000 coins', 'That is a contest. The best players of a round share what is in the prize pot, and a round lasts from 10 minutes to 4 weeks. You find contests in Money.'],
  ['waves', 'whoever holds 1 million moss gets double score', 'What somebody gets for holding MOSS is in Players, as a step on the ladder. After that, a rule can be just for them.'],
  ['waves', 'pay holders every day', 'Nobody is paid for holding MOSS. Holders can get more score, extra lives or lower prices. That is in Players.'],
  ['waves', 'send 10% of the fees to me', 'The wallet of the creator gets nothing from the treasury. What the money is for is decided in Money.'],
  ['waves', 'daily login bonus 100 coins', 'Opening the page is not enough to get something. Write what they have to do, for example "when a run ends, give them 100 MOSS once a day".'],
  ['waves', 'if the price goes up give everyone 100 coins', 'A game does not know the price of its coin, so no rule can depend on it.'],
  ['waves', '...', 'Say when it happens and what players get, for example "when someone beats the boss, give them 500 points".'],
]
const read = (game: Case[0], sentence: string) => { const r = readRule(sentence, terms[game]); return r.rule ? short(r.rule) : r.problem }

describe('rules in the description of a game', () => {
  test.each<[Case[0], string, string[]]>([
    ['waves', 'make me a shooting game where toast fights butter and when u kill the boss u get a pokemon pack and 500 coins', ['boss-beaten > coins 500 1/day']],
    ['racer', 'Drift a noodle cart at night. When you win you get 1000 coins, and every perfect drift gives 50 points.', ['race-won > coins 1000 1/day', 'perfect-drift > points 50 100/run']],
    ['runner', 'a lamplighter climbs lamp posts. when you light 10 lamps u get 300 coins. if you fall the game ends', ['"you light 10 lamps" > coins 300 1/day']],
    // Creators write their own ticker. Health and other capitals are no coins.
    ['waves', 'When the boss is beaten, give 200 LAMP once a day.', ['boss-beaten > coins 200 1/day']],
    ['waves', 'When a run ends, give $LAMP to them. When the boss is beaten, give 50 HP.', ['boss-beaten > heal 50 20/run']],
    // The AI wires card packs from the same words, so they are no rule to add.
    ['racer', 'if u win the race u get a pokemon pack. after every lap open a card pack', []],
    ['waves', 'give them 50 points when the boss is beaten', ['boss-beaten > points 50 20/run']],
    ['waves', 'It is always night. Each wave the fog gets thicker, and the lamp needs fuel. If you kill the duck fast you win. Holders get double score.', []],
  ])('%s: %s', (game, prompt, rules) => expect(rulesInPrompt(prompt, terms[game].moments).map(short)).toEqual(rules))
  test('a long description is not read for ever', () => {
    const began = performance.now()
    rulesInPrompt('when a player of the team and the other one gets the thing, '.repeat(33), terms.waves.moments)
    expect(performance.now() - began).toBeLessThan(1500)
  })
})

describe('a rule out of a sentence', () => {
  test.each(ENGLISH)('%s: %s', (game, sentence, rule) => expect(read(game, sentence)).toBe(rule))
  test.each(OPERATION)('the operation shooter, %s: %s', (game, sentence, rule) => expect(read(game, sentence)).toBe(rule))
  test.each(CLUMSY)('the way people type, %s: %s', (game, sentence, rule) => expect(read(game, sentence)).toBe(rule))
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
      { when: { on: 'moment', key: 'wave-cleared', nth: 5 }, then: [{ do: 'points', points: 200 }], limit: { times: 1, per: 'run' } },
      { when: { on: 'buy', item: 'gold-kart' }, then: [{ do: 'pack' }], limit: { times: 1, per: 'run' } },
      { when: { on: 'end' }, then: [{ do: 'say', text: 'See you tomorrow' }], limit: { times: 1, per: 'run' } },
    ].map((r) => ruleSchema.parse({ id: 'r', ...r }))
    for (const r of rules) { const back = readRule(describeRule(r, terms.waves), terms.waves); expect(back.rule && short(back.rule), describeRule(r, terms.waves)).toBe(short(r)) }
  })
  test('what is filled in is said', () => {
    expect(readRule('double score when a run starts', terms.waves).notes).toEqual(['You did not say how long the score boost lasts, so it is 20 seconds.'])
    expect(readRule('give everyone 100 points', terms.waves).notes).toEqual(['You did not say when, so it happens when a run starts.'])
    expect(readRule('give 10 lives when the boss is beaten', terms.waves).notes).toEqual(['A rule can give 3 lives at most.'])
  })
  test('nothing in a sentence can break it', () => {
    for (const s of ['', ' ', '\u0000', '((((', 'when when when when', '"""', '§§ -1 points', 'a'.repeat(400), 'wenn '.repeat(80), '1e999 points when a run starts', '\u202Ewhen, then', '<script>, <script>', '[a-z]+ (.*)+$, \\d+', '🎮 when 🎮, 🎮'])
      expect(() => readRule(s, terms.waves)).not.toThrow()
    const began = performance.now()
    readRule('when a player of the team and the other one '.repeat(9), terms.waves)
    expect(performance.now() - began).toBeLessThan(300)
  })
  test('numbers', () => {
    for (const [s, n] of [['5k', 5000], ['1.5m', 1_500_000], ['10,000', 10_000], ['10.000', 10_000], ['1,5 mio', 1_500_000], ['2.5', 2.5], ['10 mil', 10_000], ['ten', 10], ['half a million', 500_000], ['1,234,567.5', 1_234_567.5], ['funf', 5]] as const) expect(toNumber(s), s).toBe(n)
  })
})
