// Every card in the game is one line of data here. Nothing else has to change to add one:
// the rules text on the card, the picture and the figure are made from this line.
//
//   id       own short name, used by decks in decks.js and ladder.js
//   temper   'ember', 'root' or 'dusk'
//   cost     candles, 1 to 8
//   attack, health   steps of 5. A plain creature has about 10 points per candle plus 5 in total
//   words    'guard', 'swift', 'winged', 'drain', 'venom' (explained in words.js)
//   tale     a line in italics for a card without words or effects
//   figure   a shape from figures.js, with optional size and colors in look
//   target   what the player points at first: 'beast' (rival creature), 'foe' (rival creature or
//            rival), 'friend' (own creature)
//   arrive, parting, dawn, kin, cast   lists of effects: when it is played, when it falls, at the
//            start of its owner's turn, when it follows a card of the same temper, a spell's effect
//
// Effects: { do: 'hurt', who, n }, { do: 'heal', who, n }, { do: 'grow', who, attack, health },
//   { do: 'draw', n }, { do: 'call', card, n }, { do: 'sleep', who }, { do: 'destroy', who },
//   { do: 'back', who }, { do: 'give', who, word }, { do: 'light', n }
// who: 'target', 'self', 'me', 'rival', 'friends', 'beasts'

const EMBER = [
  { id: 'cinder-fox', name: 'Cinder Fox', cost: 1, attack: 10, health: 5, words: ['swift'], figure: 'fox' },
  { id: 'spark-moth', name: 'Spark Moth', cost: 1, attack: 5, health: 5, words: ['winged'], parting: [{ do: 'hurt', who: 'rival', n: 5 }], figure: 'moth' },
  { id: 'firebrand', name: 'Firebrand', cost: 1, spell: true, target: 'foe', cast: [{ do: 'hurt', who: 'target', n: 10 }], figure: 'torch' },
  { id: 'coal-hound', name: 'Coal Hound', cost: 2, attack: 15, health: 10, tale: 'It sleeps in the ashes and wakes up hungry.', figure: 'hound' },
  { id: 'forge-beetle', name: 'Forge Beetle', cost: 2, attack: 10, health: 10, target: 'beast', arrive: [{ do: 'hurt', who: 'target', n: 5 }], figure: 'beetle' },
  { id: 'stoke', name: 'Stoke the Fire', cost: 2, spell: true, cast: [{ do: 'grow', who: 'friends', attack: 5, health: 0 }], figure: 'bellows' },
  { id: 'kiln-boar', name: 'Kiln Boar', cost: 3, attack: 20, health: 10, words: ['swift'], figure: 'boar' },
  { id: 'ash-raven', name: 'Ash Raven', cost: 3, attack: 15, health: 10, words: ['winged'], arrive: [{ do: 'hurt', who: 'rival', n: 5 }], figure: 'raven' },
  { id: 'chimney-bats', name: 'Chimney Bats', cost: 4, attack: 10, health: 10, words: ['winged'], arrive: [{ do: 'call', card: 'small-bat', n: 2 }], figure: 'bat' },
  { id: 'furnace-bear', name: 'Furnace Bear', cost: 4, attack: 20, health: 25, kin: [{ do: 'grow', who: 'self', attack: 10, health: 0 }], figure: 'bear' },
  { id: 'wildfire', name: 'Wildfire', cost: 4, spell: true, cast: [{ do: 'hurt', who: 'beasts', n: 15 }], figure: 'pyre' },
  { id: 'iron-bull', name: 'Iron Bull', cost: 5, attack: 30, health: 20, words: ['swift'], figure: 'bull' },
  { id: 'ember-drake', name: 'Ember Drake', cost: 7, attack: 35, health: 30, words: ['winged'], arrive: [{ do: 'hurt', who: 'beasts', n: 10 }], figure: 'drake' },
]

const ROOT = [
  { id: 'moss-hare', name: 'Moss Hare', cost: 1, attack: 5, health: 5, dawn: [{ do: 'grow', who: 'self', attack: 5, health: 5 }], figure: 'hare' },
  { id: 'linden-tea', name: 'Linden Tea', cost: 1, spell: true, cast: [{ do: 'heal', who: 'me', n: 10 }, { do: 'draw', n: 1 }], figure: 'teapot' },
  { id: 'hedge-hog', name: 'Hedgehog', cost: 2, attack: 5, health: 20, words: ['guard'], figure: 'hedgehog' },
  { id: 'meadow-lark', name: 'Meadow Lark', cost: 2, attack: 10, health: 10, words: ['winged'], arrive: [{ do: 'heal', who: 'me', n: 5 }], figure: 'lark' },
  { id: 'deep-roots', name: 'Deep Roots', cost: 2, spell: true, target: 'friend', cast: [{ do: 'grow', who: 'target', attack: 10, health: 15 }], figure: 'stump' },
  { id: 'old-snail', name: 'Old Snail', cost: 3, attack: 10, health: 30, words: ['guard'], figure: 'snail' },
  { id: 'orchard-ram', name: 'Orchard Ram', cost: 3, attack: 15, health: 20, kin: [{ do: 'grow', who: 'self', attack: 5, health: 10 }], figure: 'ram' },
  { id: 'hollow-stag', name: 'Hollow Stag', cost: 4, attack: 20, health: 25, arrive: [{ do: 'heal', who: 'me', n: 15 }], figure: 'stag' },
  { id: 'harvest', name: 'Harvest Supper', cost: 4, spell: true, cast: [{ do: 'grow', who: 'friends', attack: 5, health: 10 }, { do: 'heal', who: 'me', n: 10 }], figure: 'sheaf' },
  { id: 'bramble-bear', name: 'Bramble Bear', cost: 5, attack: 25, health: 35, words: ['guard'], figure: 'bear' },
  { id: 'mother-oak', name: 'Mother Oak', cost: 6, attack: 20, health: 50, words: ['guard'], dawn: [{ do: 'heal', who: 'me', n: 5 }], figure: 'oak' },
  { id: 'moss-tortoise', name: 'Hill Tortoise', cost: 6, attack: 30, health: 40, parting: [{ do: 'call', card: 'moss-hare', n: 2 }], figure: 'tortoise' },
  { id: 'elder-bull', name: 'Elder Bison', cost: 7, attack: 40, health: 45, tale: 'Older than the road, and in nobody\'s way.', figure: 'bison' },
]

const DUSK = [
  { id: 'gutter-rat', name: 'Gutter Rat', cost: 1, attack: 5, health: 5, parting: [{ do: 'draw', n: 1 }], figure: 'rat' },
  { id: 'marsh-adder', name: 'Marsh Adder', cost: 2, attack: 5, health: 10, words: ['venom'], figure: 'adder' },
  { id: 'lantern-bat', name: 'Lantern Bat', cost: 2, attack: 10, health: 10, words: ['winged', 'drain'], figure: 'bat' },
  { id: 'alley-cat', name: 'Alley Cat', cost: 2, attack: 15, health: 5, kin: [{ do: 'draw', n: 1 }], figure: 'cat' },
  { id: 'snuff', name: 'Snuffer', cost: 1, spell: true, target: 'beast', cast: [{ do: 'sleep', who: 'target' }, { do: 'hurt', who: 'target', n: 5 }], figure: 'snuffer' },
  { id: 'river-fog', name: 'River Fog', cost: 2, spell: true, target: 'beast', cast: [{ do: 'back', who: 'target' }], figure: 'boat' },
  { id: 'night-owl', name: 'Night Owl', cost: 3, attack: 10, health: 15, words: ['winged'], arrive: [{ do: 'draw', n: 1 }], figure: 'owl' },
  { id: 'cellar-spider', name: 'Cellar Spider', cost: 3, attack: 15, health: 20, target: 'beast', arrive: [{ do: 'sleep', who: 'target' }], figure: 'spider' },
  { id: 'grey-wolf', name: 'Grey Wolf', cost: 4, attack: 25, health: 20, kin: [{ do: 'give', who: 'self', word: 'swift' }], figure: 'wolf' },
  { id: 'pale-heron', name: 'Pale Heron', cost: 4, attack: 20, health: 15, words: ['winged'], figure: 'heron' },
  { id: 'last-light', name: 'Last Light', cost: 5, spell: true, target: 'beast', cast: [{ do: 'destroy', who: 'target' }], figure: 'candle' },
  { id: 'drowned-eel', name: 'Drowned Eel', cost: 5, attack: 25, health: 25, words: ['drain'], figure: 'eel' },
  { id: 'pale-horse', name: 'Pale Horse', cost: 6, attack: 30, health: 30, parting: [{ do: 'draw', n: 2 }], figure: 'horse' },
  { id: 'fog-whale', name: 'Fog Whale', cost: 8, attack: 40, health: 50, words: ['winged'], figure: 'whale' },
]

/** Creatures that other cards call. They are never dealt or offered. */
const CALLED = [
  { id: 'small-bat', name: 'Small Bat', temper: 'ember', cost: 1, attack: 5, health: 5, words: ['winged'], figure: 'bat', look: { size: 0.72 }, called: true },
]

const of = (temper, list) => list.map((c) => ({ temper, words: [], ...c }))
export const CARDS = [...of('ember', EMBER), ...of('root', ROOT), ...of('dusk', DUSK)]
const ALL = new Map([...CARDS, ...of('', CALLED)].map((c) => [c.id, c]))

export function card(id) {
  const c = ALL.get(id)
  if (!c) throw new Error(`There is no card "${id}" in cards.js`)
  return c
}
