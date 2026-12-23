// The six people at the table, first to last. One object each, all data.
//
//   health   where they start. You start with params.health
//   deck     card ids from cards.js with counts, 20 in total
//   style    how they think, explained in ai.js
//   house    their own rule: start (creatures on the table), candles (extra ones), dawn (effects
//            at the start of each of their turns), power (attack multiplier)
//   rule     the same in one short sentence for the player
//   look     how they are drawn, see patron.js

export const LADDER = [
  {
    id: 'tam', name: 'Tam', trade: 'stable hand', health: 60, rule: 'Plays whatever he holds.',
    hello: 'Sit down. I only just learned this myself.', win: 'Did I win? I think I won.', lose: 'Well played. Ilse will want a word with you.',
    style: { board: 1, fear: 0.7, face: 0.9, skin: 0.6, slip: 0.45 }, house: {},
    deck: { 'coal-hound': 3, 'gutter-rat': 2, 'moss-hare': 2, 'orchard-ram': 3, 'alley-cat': 2, 'hedge-hog': 2, 'grey-wolf': 2, 'meadow-lark': 2, 'furnace-bear': 1, 'bramble-bear': 1 },
    look: { coat: '#5a4630', shirt: '#a89878', hat: 'cap', hatColor: '#4a4238', hair: '#6b4a2a', build: 0.94, skin: '#c79a76', iris: '#4a5a3a', face: { jaw: 0.94, nose: 0.92, hollow: 0.6, age: 0, stubble: 0.12 } },
  },
  {
    id: 'ilse', name: 'Ilse', trade: 'herbalist', health: 55, rule: 'Heals 5 at the start of each of her turns.',
    hello: 'Take your time. I always do.', win: 'Patience is a card too.', lose: 'You found the gap. Careful with the next one.',
    style: { board: 1.1, fear: 1, face: 0.7, skin: 1.1, slip: 0.25 }, house: { dawn: [{ do: 'heal', who: 'me', n: 5 }] },
    deck: { 'moss-hare': 3, 'hedge-hog': 2, 'meadow-lark': 3, 'linden-tea': 1, 'deep-roots': 1, 'old-snail': 2, 'orchard-ram': 3, 'hollow-stag': 1, 'bramble-bear': 1, 'coal-hound': 2, 'marsh-adder': 1 },
    look: { coat: '#39452e', shirt: '#8f8668', hat: 'scarf', hatColor: '#6b3a2c', hair: '#8b8378', build: 0.88, skin: '#c99c7c', iris: '#5a6a72', face: { jaw: 0.86, nose: 0.96, brow: 0.6, hollow: 1.1, age: 0.95 } },
  },
  {
    id: 'corvin', name: 'Corvin', trade: 'smuggler', health: 75, rule: 'Starts with a Night Owl on the table.',
    hello: 'We never met. Now deal.', win: 'You were watching the wrong hand.', lose: 'I will want that back one day.',
    style: { board: 0.9, fear: 0.9, face: 1.15, skin: 0.8, slip: 0.18 }, house: { start: ['night-owl'] },
    deck: { 'gutter-rat': 2, 'spark-moth': 2, 'lantern-bat': 2, 'alley-cat': 2, 'marsh-adder': 2, snuff: 1, 'river-fog': 1, 'night-owl': 1, 'ash-raven': 2, 'cellar-spider': 1, 'pale-heron': 2, 'grey-wolf': 1, 'drowned-eel': 1 },
    look: { coat: '#20242e', shirt: '#4a4a52', hat: 'brim', hatColor: '#15161b', hair: '#1c1a1a', build: 0.98, skin: '#b98a68', iris: '#2c3a40', beard: 0.55, face: { nose: 1.12, hollow: 1.5, age: 0.4 } },
  },
  {
    id: 'brannoch', name: 'Brannoch', trade: 'smith', health: 80, rule: 'Starts with a Coal Hound on the table.',
    hello: 'Quick game. The forge is still hot.', win: 'Strike first. That is all there is to it.', lose: 'Ha. You hit harder than you look.',
    style: { board: 0.9, fear: 0.75, face: 1.3, skin: 0.6, slip: 0.22 }, house: { start: ['coal-hound'] },
    deck: { 'cinder-fox': 2, 'spark-moth': 1, firebrand: 2, 'coal-hound': 2, 'forge-beetle': 2, stoke: 1, 'kiln-boar': 2, 'ash-raven': 2, 'chimney-bats': 1, 'furnace-bear': 2, 'iron-bull': 2, 'ember-drake': 1 },
    look: { coat: '#4a2a1c', shirt: '#77604a', hat: 'none', hatColor: '#000000', hair: '#3a2418', build: 1.16, skin: '#b5805a', iris: '#4a3018', beard: 1.25, face: { jaw: 1.2, nose: 1.2, brow: 1.4, hollow: 0.5, age: 0.6 } },
  },
  {
    id: 'veyra', name: 'Veyra', trade: 'magistrate', health: 85, rule: 'Opens with one card more than you.',
    hello: 'You may begin. I have read about you.', win: 'The verdict was never in doubt.', lose: 'I will note this down. Reluctantly.',
    style: { board: 1.05, fear: 1.35, face: 0.8, skin: 1, slip: 0.05 }, house: { opening: 1 },
    deck: { 'hedge-hog': 2, 'marsh-adder': 2, snuff: 2, 'night-owl': 2, 'cellar-spider': 2, 'river-fog': 1, wildfire: 2, 'grey-wolf': 2, 'last-light': 2, 'hollow-stag': 1, 'drowned-eel': 1, 'pale-horse': 1 },
    look: { coat: '#241c2c', shirt: '#b9ae98', hat: 'high', hatColor: '#17141c', hair: '#a9a29a', build: 0.92, skin: '#c8a286', iris: '#6a7a86', face: { jaw: 0.92, nose: 1.06, brow: 0.9, hollow: 1.6, age: 0.7 } },
  },
  {
    id: 'stranger', name: 'The Stranger', trade: 'nobody knows', health: 95, rule: 'Lights one candle more than you.',
    hello: 'I have been waiting for you all night.', win: 'The night is long. Come again.', lose: 'So it is morning after all.',
    style: { board: 1, fear: 1.15, face: 1.1, skin: 0.9, slip: 0 }, house: { candles: 1 },
    deck: { 'marsh-adder': 2, 'lantern-bat': 2, 'night-owl': 2, 'cellar-spider': 1, 'kiln-boar': 2, 'grey-wolf': 2, 'hollow-stag': 1, 'pale-heron': 1, 'last-light': 1, 'iron-bull': 1, 'bramble-bear': 1, 'pale-horse': 1, 'mother-oak': 1, 'ember-drake': 1, 'fog-whale': 1 },
    look: { coat: '#16181c', shirt: '#2a2c32', hat: 'hood', hatColor: '#14161a', hair: '#000000', build: 1.04, skin: '#6e5a4c', eyes: '#ffb45a', face: { jaw: 1.05, hollow: 1.7, age: 0.8, nose: 1.1, stubble: 0.5 } },
  },
]
