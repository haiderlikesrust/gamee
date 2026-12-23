import { CELLS } from './grid.js'

// Every tray is one line. What can stand on it:
//   name    engraved on the back rail
//   moves   how many swaps you get
//   shapes  how many kinds of gem are dealt, 4 (easy) to 6 (hard)
//   goal    everything in it has to be done: { score, ice: true, rough: true, keys: 2, gems: { ruby: 20 } }
//   ice, rough, plates   where they lie: the name of a picture from PICTURES, or eight rows of your own
//                        such as '11111111/......../...'. 1 is one layer, 2 is two.
//   note    one short sentence for the card, only when something is new
//   stars   points for the second and the third star, only where the rule in starsAt does not suit

export const TRAYS = [
  { name: 'First light', moves: 14, shapes: 4, goal: { score: 2000 }, note: 'Swap two neighbours. Line up three alike.' },
  { name: 'Four alike', moves: 20, shapes: 5, goal: { gems: { sapphire: 18, ruby: 18 } }, note: 'Four in a row make a stone that clears a whole row or column.' },
  { name: 'Morning frost', moves: 18, shapes: 5, goal: { ice: true }, ice: 'middle', note: 'Make lines on the ice to clear it.' },
  { name: 'Corner stones', moves: 20, shapes: 5, goal: { score: 5000, gems: { emerald: 18 } }, note: 'Five in an L or a T make a stone that clears all around it.' },
  { name: 'The brass key', moves: 25, shapes: 5, goal: { keys: 1 }, note: 'Clear the stones under the key. It has to reach the near edge.' },
  { name: 'Cold corners', moves: 30, shapes: 5, goal: { ice: true }, ice: 'corners' },
  { name: 'Straight from the mine', moves: 20, shapes: 5, goal: { rough: true }, rough: 'scatter', note: 'Make a line right beside a rough stone to split it.' },
  { name: 'Citrine order', moves: 22, shapes: 5, goal: { gems: { citrine: 30 } }, plates: 'notches', note: 'Five in a row make an opal. It takes all of one kind.' },
  { name: 'Frozen cross', moves: 26, shapes: 5, goal: { ice: true }, ice: 'cross' },
  { name: 'Two keys', moves: 30, shapes: 5, stars: [17000, 22000], goal: { keys: 2 }, plates: 'waist' },
  { name: 'Window frame', moves: 34, shapes: 5, goal: { ice: true }, ice: 'frame' },
  { name: 'Good company', moves: 22, shapes: 5, goal: { score: 9000 }, note: 'Swap two special stones with each other for a bigger blast.' },
  { name: 'Under the shelf', moves: 34, shapes: 5, stars: [17500, 22500], goal: { ice: true, keys: 1 }, ice: 'sill', plates: 'shelf' },
  { name: 'Gravel', moves: 18, shapes: 5, goal: { rough: true, score: 8000 }, rough: 'rows' },
  { name: 'Red and white', moves: 24, shapes: 6, goal: { gems: { ruby: 20, diamond: 20 } } },
  { name: 'Thick ice', moves: 26, shapes: 5, goal: { ice: true }, ice: 'deep' },
  { name: 'Four pillars', moves: 31, shapes: 5, stars: [15500, 19500], goal: { score: 6000, keys: 1 }, plates: 'pillars' },
  { name: 'Hard stone', moves: 23, shapes: 5, goal: { rough: true }, rough: 'hard' },
  { name: 'Diamond drill', moves: 26, shapes: 5, goal: { ice: true, gems: { diamond: 20 } }, ice: 'lozenge' },
  { name: 'Three keys', moves: 33, shapes: 5, goal: { keys: 3 }, rough: 'belt' },
  { name: 'Chessboard', moves: 31, shapes: 5, goal: { ice: true }, ice: 'checks' },
  { name: 'Violet hour', moves: 27, shapes: 6, goal: { gems: { amethyst: 24, sapphire: 24 } }, plates: 'notches' },
  { name: 'Cold shelf', moves: 32, shapes: 5, goal: { ice: true, rough: true }, ice: 'floor', rough: 'belt' },
  { name: 'The big order', moves: 27, shapes: 5, goal: { score: 13000 } },
  { name: 'Ice house', moves: 34, shapes: 5, goal: { ice: true }, ice: 'all' },
  { name: 'Locked room', moves: 37, shapes: 5, stars: [18500, 23000], goal: { keys: 2, ice: true }, ice: 'middle', plates: 'pillars' },
  { name: 'Quarry', moves: 19, shapes: 5, goal: { rough: true, gems: { emerald: 26 } }, rough: 'walls' },
  { name: 'Deep window', moves: 31, shapes: 5, goal: { ice: true, keys: 1 }, ice: 'deepframe' },
  { name: 'Six cuts', moves: 25, shapes: 6, goal: { gems: { sapphire: 18, emerald: 18, citrine: 18, ruby: 18, diamond: 18, amethyst: 18 } } },
  { name: 'Table cut', moves: 37, shapes: 5, goal: { ice: true, rough: true, keys: 1 }, ice: 'lozenge', rough: 'corners', note: 'The last one. After it they never stop.' },
]

/** Where ice, rough stones and plates lie. A dot is nothing, 1 is one layer, 2 is two. */
export const PICTURES = {
  middle: '......../......../..1111../..1111../..1111../..1111../......../........',
  corners: '11....11/11....11/......../......../......../......../11....11/11....11',
  cross: '...11.../...11.../...11.../11111111/11111111/...11.../...11.../...11...',
  frame: '11111111/1......1/1......1/1......1/1......1/1......1/1......1/11111111',
  floor: '......../......../......../......../......../11111111/11111111/11111111',
  sill: '......../......../......../......../......../......../11111111/11111111',
  deep: '......../......../.222222./.222222./.222222./......../......../........',
  lozenge: '...11.../..1111../.111111./11111111/11111111/.111111./..1111../...11...',
  checks: '1.1.1.1./.1.1.1.1/1.1.1.1./.1.1.1.1/1.1.1.1./.1.1.1.1/1.1.1.1./.1.1.1.1',
  all: '11111111/11111111/11111111/11111111/11111111/11111111/11111111/11111111',
  deepframe: '......../.222222./.2....2./.2....2./.2....2./.2....2./.222222./........',
  scatter: '......../..1..1../......../.1.22.1./......../.1.11.1./......../..1..1..',
  rows: '......../......../......../1.1.1.1./......../.1.1.1.1/......../........',
  belt: '......../......../......../......../.1.11.1./......../......../........',
  hard: '......../.2....2./......../..2..2../......../.2....2./......../..2..2..',
  walls: '......../1......1/1......1/1......1/1......1/1......1/......../........',
  notches: '......../......../......../1......1/1......1/......../......../........',
  waist: '......../......../......../11....11/......../......../......../........',
  shelf: '......../......../......../......../..1111../......../......../........',
  pillars: '......../......../..1..1../......../......../..1..1../......../........',
}

/** 64 numbers from a picture. */
export function lay(picture) {
  if (!picture) return new Array(CELLS).fill(0)
  const rows = (PICTURES[picture] ?? picture).split('/').join('')
  return Array.from({ length: CELLS }, (_, i) => Number(rows[i]) || 0)
}

// After the last line the trays are put together from the parts above. The same number is always the same tray.
const ENDLESS = [
  (n) => ({ name: 'Open order', goal: { score: 11000 + n * 500 } }),
  (n) => ({ name: 'Night frost', goal: { ice: true }, ice: ['cross', 'checks', 'lozenge', 'all'][n % 4] }),
  (n) => ({ name: 'Keyring', moves: Math.max(28, 35 - n), stars: [17000, 21500], goal: { keys: 2 + (n % 2) }, plates: ['pillars', 'waist', 'notches'][n % 3] }),
  (n) => ({ name: 'New load', goal: { rough: true, ice: true }, rough: ['walls', 'rows', 'hard', 'scatter'][n % 4], ice: 'middle' }),
  (n) => ({ name: 'Deep cold', goal: { ice: true }, ice: ['deep', 'deepframe'][n % 2] }),
]

/** Tray number n, counted from 1. */
export function trayAt(n) {
  const line = TRAYS[n - 1]
  if (line) return line
  const k = n - TRAYS.length - 1, round = Math.floor(k / ENDLESS.length)
  return { shapes: k % 10 === 5 ? 6 : 5, moves: Math.max(20, 28 - round), ...ENDLESS[k % ENDLESS.length](round) }
}

/** Swaps on a tray. The param moveShare gives more or fewer on all of them. */
export const movesFor = (tray, params) => Math.max(6, Math.round(tray.moves * params.moveShare))

/** What things pay on a tray. Few kinds of gem make long chains by themselves, so there each stone pays less. */
export function valuesFor(tray, params) {
  const k = { 4: 0.25, 6: 1.75 }[tray.shapes] ?? 1, pay = (name) => Math.max(5, Math.round((params[name] * k) / 5) * 5)
  return { gem: pay('gemPoints'), blast: pay('blastPoints'), line: pay('linePoints'), star: pay('starPoints'), opal: pay('opalPoints'), ice: params.icePoints, rough: params.roughPoints }
}

/** Points for the second and the third star. A good player gets the second one on most trays and the third one now and then. */
export function starsAt(tray, params) {
  // Most of the points come from stones and from the moves that are left, so the marks follow what those pay.
  // How much of the points on a tray comes from what, and how much more there is with more moves. Measured over thousands of trays.
  const k = (0.18 + 0.28 * (params.movePoints / 500) + 0.38 * (params.gemPoints / 20) + 0.16 * (params.blastPoints / 30)) * (tray.shapes === 4 ? 0.88 : 1) * (0.3 + 0.7 * params.moveShare)
  return (tray.stars ?? [tray.moves * 620, tray.moves * 820]).map((n) => Math.max(1, Math.round((n * k) / 100)) * 100)
}
