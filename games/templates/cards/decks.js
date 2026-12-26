import { CARDS, card } from './cards.js'

// Decks: what you start with, how it is shuffled and what you may take after a win.

/** { 'cinder-fox': 2 } to a list of ids. */
export const list = (counts) => Object.entries(counts).flatMap(([id, n]) => Array(n).fill(id))

/** One deck of 20 for each temper: 13 cards of its own and 7 from the others. */
export const STARTERS = {
  ember: { 'cinder-fox': 2, 'spark-moth': 2, firebrand: 2, 'coal-hound': 2, 'forge-beetle': 1, 'kiln-boar': 2, 'ash-raven': 1, 'furnace-bear': 1, 'iron-bull': 1, 'gutter-rat': 1, 'marsh-adder': 1, 'hedge-hog': 1, 'meadow-lark': 1, 'grey-wolf': 1, 'orchard-ram': 1 },
  root: { 'moss-hare': 2, 'linden-tea': 1, 'hedge-hog': 2, 'meadow-lark': 2, 'deep-roots': 1, 'old-snail': 1, 'orchard-ram': 2, 'hollow-stag': 1, 'bramble-bear': 1, 'coal-hound': 2, 'gutter-rat': 1, 'night-owl': 1, 'kiln-boar': 1, 'pale-heron': 1, 'mother-oak': 1 },
  dusk: { 'gutter-rat': 1, 'marsh-adder': 1, 'lantern-bat': 2, 'alley-cat': 1, snuff: 1, 'night-owl': 2, 'cellar-spider': 2, 'grey-wolf': 1, 'pale-heron': 1, 'drowned-eel': 1, 'coal-hound': 2, 'hedge-hog': 2, 'old-snail': 1, 'orchard-ram': 1, 'bramble-bear': 1 },
}

/**
 * The same three for a duel between two people. The ones above are written for the ladder, and against each other dusk
 * wins two of three. These are even: 4,000 duels of each pair ended between 48 and 52 to 100. Change one card and measure again.
 */
export const DUELS = {
  ember: { 'cinder-fox': 2, 'spark-moth': 1, firebrand: 2, 'coal-hound': 2, 'forge-beetle': 1, 'kiln-boar': 2, 'ash-raven': 2, 'furnace-bear': 1, 'iron-bull': 1, 'ember-drake': 1, 'marsh-adder': 2, 'grey-wolf': 1, 'hedge-hog': 1, 'meadow-lark': 1 },
  root: { 'moss-hare': 2, 'hedge-hog': 1, 'meadow-lark': 1, 'deep-roots': 1, 'orchard-ram': 2, 'hollow-stag': 1, harvest: 2, 'bramble-bear': 2, 'mother-oak': 1, 'elder-bull': 1, 'coal-hound': 2, 'gutter-rat': 2, 'night-owl': 1, 'kiln-boar': 1 },
  dusk: { 'gutter-rat': 1, 'marsh-adder': 1, 'lantern-bat': 1, 'alley-cat': 2, snuff: 1, 'river-fog': 1, 'night-owl': 2, 'cellar-spider': 1, 'grey-wolf': 1, 'pale-heron': 1, 'drowned-eel': 1, 'pale-horse': 1, 'coal-hound': 2, 'hedge-hog': 1, 'orchard-ram': 1, 'old-snail': 1, 'bramble-bear': 1 },
}

/**
 * Shuffles, then makes sure the opening is playable: at least two cards that cost two
 * candles or less among the first `opening`.
 */
export function shuffled(ids, rng, opening) {
  const d = rng.shuffle([...ids])
  for (let i = 0; i < opening && d.slice(0, opening).filter((id) => card(id).cost <= 2).length < 2; i++) {
    if (card(d[i]).cost <= 2) continue
    const k = d.findIndex((id, j) => j >= opening && card(id).cost <= 2)
    if (k < 0) break
    ;[d[i], d[k]] = [d[k], d[i]]
  }
  return d
}

/** Three cards to choose from after a win, one of each temper. Later wins offer dearer cards. */
export function offer(rung, deck, rng) {
  const low = [0, 2, 3, 3, 4][Math.min(4, rung)]
  return ['ember', 'root', 'dusk'].map((t) => rng.pick(CARDS.filter((c) => c.temper === t && c.cost >= low && deck.filter((id) => id === c.id).length < 2)))
}

/** The card a new one replaces: the cheapest one with the fewest points on it. */
export function plainest(deck) {
  const worth = (c) => c.cost * 10 + (c.spell ? 6 : (c.attack + c.health) / 5) + c.words.length
  return deck.reduce((a, b) => (worth(card(b)) < worth(card(a)) ? b : a))
}
