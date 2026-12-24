import { describe, expect, test } from 'vitest'
import { buybackLines, openBuyback, withBuyback } from '../src/components/rules/buyback-said'
import { blankEconomy, runsByItself, type Terms } from '../src/lib/rules'
import { economySchema } from '../src/lib/types'
import { templateManifest } from '../src/lib/server/ai/plan'
import { buybackInPrompt, buybackRead, withoutBuybacks } from '../src/lib/server/ai/read/buyback'
import { withWords } from '../src/lib/server/ai/read/moments'
import { templateMoments } from '../src/lib/server/ai/templates'

// The worst that can happen with words: money goes to buybacks although the creator said no, a piece of the game is taken for
// one and the AI that builds never reads it, or something that was asked for is dropped without a word.

const g: Terms = { symbol: 'GOW', economy: blankEconomy(), moments: withWords(templateManifest('fps').moments, templateMoments('fps')), without: [] }
const START = 'A zombie shooter. '
/** What a launch does with it: percent of the fees for buybacks, when, and whether the page says that something was not understood. */
const launched = (text: string, matches = false) => {
  const { said } = buybackInPrompt(text, g, matches), e = runsByItself(blankEconomy(), false, said)
  expect(economySchema.safeParse(e).success).toBe(true)
  return [e.treasury.fees.burn, [...(e.treasury.buybacks ?? []).map((b) => `${b.on} ${b.every}`), ...(said?.rule ? ['rule'] : [])].join(', '), !!said?.note]
}

describe('whoever says no gets none', () => {
  test.each([
    'No buybacks.', 'no buyback', 'No buybacks please, all fees go to prizes.', 'With no buybacks and no burns.', 'Do not burn tokens.', "We don't burn tokens.", 'dont do any buybacks', 'I do not want buybacks.',
    'I dont want any buybacks or burns, give everything to players.', 'We will never ever do a buyback.', 'Buybacks: no', 'Buybacks: none.', 'Buybacks off.', 'buyback 0%', '0% buybacks, 100% prizes.', 'Zero percent for buybacks.',
    'Instead of buybacks, all fees go to the players.', 'All fees go to the players instead of buybacks.', 'Skip the buybacks.', 'Please disable buybacks.', 'Buybacks are not wanted.', 'Buybacks are stupid, do not do them.', 'Avoid buybacks.',
    'No automatic token burns.', 'No need for buybacks.', 'The treasury should not be used for buybacks.', 'Fees are not for buybacks but for prizes.', "Don't use the fees for buybacks.", "Don't ever use any of the fees to buy back tokens.",
    'Never burn coins, never buy back.', 'Nothing goes to buybacks.', 'Not a single coin is burned.', 'No money for buybacks.', 'I hate buybacks.', 'Buybacks? No thanks.', 'No to buybacks.', "We won't do buybacks.", 'There wont be any buybacks.',
    'No buyback, no burn, only prizes for players.', 'I do not want contests, events or buybacks.', 'no bybacks', 'without buy backs', 'w/o buybacks', 'Everything to players rather than buybacks.', 'NO BUYBACKS',
    'I am not a fan of buybacks.', 'Buybacks we do not need.', 'Turn off buybacks.', 'Buybacks should never happen.', 'zero buybacks', 'No daily buybacks', 'no buybacks every hour, that is boring',
    'Kein Buyback bitte.', 'Ohne Rückkauf.', 'Bitte keine Buybacks machen.', 'Wir wollen keinen Rückkauf der Coins.', 'Es soll nicht zurückgekauft werden, buybacks nein.', 'Buybacks brauchen wir nicht.', 'Niemals Tokens verbrennen.',
    'Sin recompras.', 'No quiero recompras de tokens.', 'Nada de buybacks.', 'No hacer recompra.', 'Sans rachat.', 'Pas de rachat de tokens.', 'Je ne veux pas de buybacks.', 'Sem recompra.', 'Não quero recompras.',
    "Buybacks aren't my thing.", 'Please leave out buybacks.', 'Set buybacks to zero.', 'Set buybacks to 0%.', 'Give 100% to players, 0 to buybacks.', 'nobuyback', 'Keine Verbrennung von Tokens.', 'No me gustan las recompras.', 'Prizes yes, buybacks no.', 'Just prizes. Buyback = 0', 'The coin should not be bought back.', 'Nobody wants buybacks.', "I don't think buybacks are a good idea.", 'No burn, no tax.', 'Do we need buybacks? No.',
  ])('%s', (text) => {
    expect(launched(START + text)).toEqual([0, '', false])
    // The AI that builds the game loses nothing.
    expect(withoutBuybacks(START + text)).toBe(START + text)
  })
  test('and the pages say so, also in the line for rules and in a live game', () => {
    const { buyback } = buybackRead('no buybacks please', g)!
    expect([buyback!.percent, buybackLines(buyback!, g)]).toEqual([0, ['Nothing goes to buybacks.']])
    const mine = { ...blankEconomy(), treasury: { ...blankEconomy().treasury, fees: { prizes: 60, events: 0, build: 0, burn: 40 }, buybacks: [{ id: 'a', on: 'minutes' as const, every: 60, share: 100 }] } }
    const after = withBuyback(mine, buyback!, true)
    expect([after.treasury.fees, after.treasury.buybacks, openBuyback(buyback, after)]).toEqual([{ prizes: 100, events: 0, build: 0, burn: 0 }, undefined, null])
  })
  test('a no that ends some day is no for now, and the page says that the rest was not understood', () => {
    for (const text of ['No buybacks until 1000 players.', 'No buyback when the price is high.']) expect(launched(START + text)).toEqual([0, '', true])
  })
  test('yes and no together: what was asked for counts, and the page asks to look at it', () => {
    expect(launched(START + "Don't burn tokens, just buy back every hour.")).toEqual([50, 'minutes 60', true])
    expect(launched('No buybacks for this one. Buy back every hour.')).toEqual([50, 'minutes 60', true])
  })
  test.each([
    ["Don't forget buybacks every hour!", 50, 'minutes 60'], ['Not only buybacks every day but also prizes.', 50, 'minutes 1440'], ['No contests, only buybacks every hour.', 50, 'minutes 60'], ['A shooter with no ads and buybacks every hour.', 50, 'minutes 60'],
    ['Never stop the buybacks, one every hour.', 50, 'minutes 60'], ['No less than 30% for buybacks.', 30, ''], ['Instead of prizes do buybacks every hour.', 50, 'minutes 60'],
  ])('it is no "no": %s', (text, percent, when) => { expect(launched(START + text).slice(0, 2)).toEqual([percent, when]) })
})

describe('a piece of the game stays a piece of the game', () => {
  test.each([
    'Players burn coins to light torches in a dark cave.', 'Collect coins and burn them in the furnace to power your ship.', 'Burn the zombies with a flamethrower.', 'Throw fire tokens at enemies, each token burns them for 5 damage.',
    'Burn them all! A dragon game where you burn villages.', 'You are a dragon. Burn them.', 'Burn it all down: a chaos game.', 'A pyromaniac game: burn it every 10 seconds before it grows.', 'Each headshot burns them.',
    'Every 10 kills the zombies burn, burn them faster with fuel.', 'You can buy it back at the pawn shop.', 'If you die you must buy back in for 50 coins.', 'A poker game with a buy back option.', 'A pawn shop simulator: sell items and buy them back later.',
    'A shop where you sell loot and buy it back for more.', 'Buyback your hero like in dota for gold.', 'A MOBA with hero buyback every 5 minutes.', 'A MOBA with buyback.', 'The supply burns when the base is hit.', 'Defend the supply. If the supply burns you lose.',
    'The burn rate of fuel is high, manage your rocket.', 'Rocket game where burn rate matters.', 'Mine crypto tokens and burn tokens to forge weapons.', 'Drop coins on enemies to burn them.', 'Kill the boss and he drops burning coins.',
    'Set them on fire and burn them every 5 minutes.', 'The lava burns them after 10 seconds.', 'Players can buy back their castle after a siege.', 'Buy back your soul from the devil.', 'You can burn tokens for a speed boost.', 'Every shot burns 5 tokens.',
    'Every wave you can buy back a life.', 'A 20% burn chance on every hit.',
    'Each eruption burns coins lying on the ground.', 'The volcano burns tokens every minute.', 'Idle game where you burn coins every hour to keep the fire alive.', 'An economy with a buy phase, and buybacks for lost rounds.', 'A witch burns tokens in her cauldron every day.', 'A game where kings buy back prisoners.', 'A stock market game with buybacks and dividends.', 'A game about a burning supply train every 10 minutes.', 'A candle that does not burn.',
    'Players can never buy back their weapons.', "You can't buy back lives after death.", 'No buying back lost items, death is final.', 'Players can not burn tokens in the lava.', 'No hero buybacks in the last round.',
  ])('%s', (text) => {
    const { said, rest } = buybackInPrompt(text, g)
    expect([said, rest, withoutBuybacks(text)]).toEqual([null, text, text])
  })
  test('beside a real one only the real one is taken out', () => {
    expect(withoutBuybacks('Players burn coins in the forge. Buy back every hour. The forge glows.')).toBe('Players burn coins in the forge. The forge glows.')
    expect(buybackInPrompt('Zombie game every 100 kills buyback and burn', g).rest).toBe('Zombie game')
    expect(withoutBuybacks('A burning city with bosses, buybacks every hour. The boss is big.')).toBe('A burning city with bosses. The boss is big.')
    expect(withoutBuybacks('Players can buy back lives, and there are buybacks every hour.')).toMatch(/^Players can buy back lives/)
  })
})

describe('how much', () => {
  test.each([
    ['use 30% off treasury for buy backs evry hour', 30, 'minutes 60'], ['30 procent for buybacks', 30, ''], ['30 per cent buybacks', 30, ''], ['100% of fees buy back.', 100, ''], ['buyback every hour with 10% of the fees', 10, 'minutes 60'],
    ['70% of the fees go to players, the rest to buybacks.', 30, ''], ['Use half of the money for buybacks.', 50, ''], ['30% buybacks 70% prizes', 30, ''], ['Prizes 80%, buyback 20%.', 20, ''], ['Use fees for buybacks and prizes.', 50, ''], ['Some of the fees go to buybacks.', 50, ''],
    ['Usa el 30% de las comisiones para recompras cada hora.', 30, 'minutes 60'], ['La mitad de las comisiones para recompras.', 50, ''], ['Nutze 30% der Kasse für Buybacks jede Stunde.', 30, 'minutes 60'], ['20% der Gebühren gehen in Rückkäufe.', 20, ''],
    ['two thirds of the fees for buybacks', 67, ''], ['twenty percent of the fees for buybacks', 20, ''], ['Buyback 1/3 of the fees.', 33, ''], ['No prizes, 100% buybacks.', 100, ''], ['half prizes half buybacks', 50, ''], ['20% of revenue: buyback & burn; 80%: players', 20, ''], ['No more than 10% for buybacks.', 10, ''],
    ['30% des frais pour les rachats.', 30, ''], ['Use 30% das taxas para recompra.', 30, ''], ['5% burn, 95% prizes', 5, ''],
  ])('%s', (text, percent, when) => { expect(launched(START + text).slice(0, 2)).toEqual([percent, when]) })
  test.each([
    'Use 150% of the treasury for buybacks.', '200% buybacks!', 'Burn 5% of the supply every week.', 'Buy back 5% of the supply every day.', 'When the price drops 10% buy back.', '1% of every trade is used for buybacks.', 'Spend 1 SOL on buybacks every hour.', 'Buy back $100 every hour.',
    'Buy back 1000 tokens every hour.', 'Burn 1000 tokens every day.', 'Fees split: 40 prizes 40 buyback 20 events', '40/40/20 prizes/buybacks/events', 'burn 2% on every transaction', 'Coins spent in the shop are burned.', 'Burn all coins spent in the shop.',
  ])('cannot be done, so half as by itself, and the page says it: %s', (text) => { const [burn, , note] = launched(START + text); expect([burn, note]).toEqual([50, true]) })
})

describe('when', () => {
  test.each([
    ['Buy back every hour and every 100 matches.', 'minutes 60, matches 100'], ['Alle 100 Spiele ein Buyback.', 'matches 100'], ['Täglich Buybacks.', 'minutes 1440'], ['Burn GOW every day.', 'minutes 1440'], ['Buyback monthly.', 'minutes 40320'],
    ['Buyback every other day.', 'minutes 2880'], ['bybacks every hour', 'minutes 60'], ['buy bak every hour', 'minutes 60'], ['BUY BACK EVERY HOUR', 'minutes 60'], ['Buy tokens with the fees and burn them every hour.', 'minutes 60'], ['Quemar tokens cada día.', 'minutes 1440'],
    ['Jede Stunde Coins zurückkaufen und verbrennen.', 'minutes 60'], ['buyback 3x per day', 'minutes 480'], ['Buy back 4 times a day.', 'minutes 360'], ['With an auto buy back and burn system.', ''],
  ])('%s', (text, when) => { expect(launched(START + text, true)).toEqual([50, when, false]) })
  test.each([
    'Buyback at midnight.', 'Buyback on Fridays.', 'Buyback every second.', 'Buy back when the market cap is under 10k.', 'Buy back whenever a whale sells.', 'Buyback every 10 minutes for the first day.', 'Buy back every hour until bonding.', 'buyback+burn 1h',
    'Every 100 boss kills buy back. Every 50 headshots buy back.',
  ])('not understood, or only a part of it, and the page says so: %s', (text) => { expect(launched(START + text)[2]).toBe(true) })
})

test('a very long description without a full stop is read too, and quickly', () => {
  const at = Date.now(), long = 'a zombie shooter in a mall where you run and jump and collect things, '.repeat(40)
  expect(launched(`${long}no buybacks`)).toEqual([0, '', false])
  expect(launched(`${long}buybacks every hour`)).toEqual([50, 'minutes 60', false])
  expect(Date.now() - at).toBeLessThan(2000)
})

test('nobody can keep the server busy with a strange text', () => {
  const at = Date.now()
  for (const piece of ['buy back ', 'burn the ', 'no ', 'the the ', 'all of the ', 'every ', '30% of the fees ', 'kaufe a b c d ', 'burn coins and ', 'no a, b, c or ', 'buy the coins and ', '(', ' '.repeat(50), '$1,000 ', 'not a ']) for (const tail of ['', 'buyback', ' no buybacks!']) buybackInPrompt((piece.repeat(2000 / piece.length) + tail).slice(0, 2020), g)
  expect(Date.now() - at).toBeLessThan(10_000)
})
