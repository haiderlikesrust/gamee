import { CELLS } from './grid.js'

// Every tray is one line. What can stand on it:
//   name    engraved on the back rail
//   moves   how many swaps you get
//   shapes  how many kinds of gem are dealt, 4 (easy) to 6 (hard)
//   goal    everything in it has to be done: { score, ice: true, rough: true, keys: 2, gems: { ruby: 20 } }
//   ice, rough, plates   where they lie: the name of a picture from PICTURES, or eight rows of your own
//                        such as '11111111/......../...'. 1 is one layer, 2 is two.
//   note    one short sentence for the card, only when something is new

export const TRAYS = [
  { name: 'First light', moves: 12, shapes: 4, goal: { score: 1200 }, note: 'Swap two neighbours. Three alike in a line go.' },
  { name: 'Four alike', moves: 15, shapes: 4, goal: { gems: { sapphire: 16, ruby: 16 } }, note: 'Four in a line make a cat\'s eye.' },
  { name: 'Morning frost', moves: 18, shapes: 5, goal: { ice: true }, ice: 'middle', note: 'Make lines on the ice to clear it.' },
  { name: 'Corner stones', moves: 20, shapes: 5, goal: { score: 5000, gems: { emerald: 18 } }, note: 'A corner or a T makes a star stone.' },
  { name: 'The brass key', moves: 22, shapes: 5, goal: { keys: 1 }, note: 'Bring the key down to the near edge.' },
  { name: 'Cold corners', moves: 26, shapes: 5, goal: { ice: true }, ice: 'corners' },
  { name: 'Straight from the mine', moves: 15, shapes: 5, goal: { rough: true }, rough: 'scatter', note: 'Lines beside a rough stone split it open.' },
  { name: 'Citrine order', moves: 22, shapes: 5, goal: { gems: { citrine: 30 } }, plates: 'notches', note: 'Five in a line make an opal.' },
  { name: 'Frozen cross', moves: 24, shapes: 5, goal: { ice: true }, ice: 'cross' },
  { name: 'Two keys', moves: 24, shapes: 5, goal: { keys: 2 }, plates: 'waist' },
  { name: 'Window frame', moves: 29, shapes: 5, goal: { ice: true }, ice: 'frame' },
  { name: 'Good company', moves: 22, shapes: 5, goal: { score: 9000 }, note: 'Swap two special stones with each other.' },
  { name: 'Under the shelf', moves: 32, shapes: 5, goal: { ice: true, keys: 1 }, ice: 'floor', plates: 'shelf' },
  { name: 'Gravel', moves: 18, shapes: 5, goal: { rough: true, score: 8000 }, rough: 'rows' },
  { name: 'Red and white', moves: 24, shapes: 6, goal: { gems: { ruby: 20, diamond: 20 } } },
  { name: 'Thick ice', moves: 26, shapes: 5, goal: { ice: true }, ice: 'deep' },
  { name: 'Four pillars', moves: 26, shapes: 5, goal: { score: 6000, keys: 1 }, plates: 'pillars' },
  { name: 'Hard stone', moves: 17, shapes: 5, goal: { rough: true }, rough: 'hard' },
  { name: 'Diamond drill', moves: 26, shapes: 5, goal: { ice: true, gems: { diamond: 20 } }, ice: 'lozenge' },
  { name: 'Three keys', moves: 30, shapes: 5, goal: { keys: 3 }, rough: 'belt' },
  { name: 'Chessboard', moves: 28, shapes: 5, goal: { ice: true }, ice: 'checks' },
  { name: 'Violet hour', moves: 27, shapes: 6, goal: { gems: { amethyst: 24, sapphire: 24 } }, plates: 'notches' },
  { name: 'Cold shelf', moves: 28, shapes: 5, goal: { ice: true, rough: true }, ice: 'floor', rough: 'belt' },
  { name: 'The big order', moves: 26, shapes: 5, goal: { score: 14000 } },
  { name: 'Ice house', moves: 30, shapes: 5, goal: { ice: true }, ice: 'all' },
  { name: 'Locked room', moves: 32, shapes: 5, goal: { keys: 2, ice: true }, ice: 'middle', plates: 'pillars' },
  { name: 'Quarry', moves: 19, shapes: 5, goal: { rough: true, gems: { emerald: 26 } }, rough: 'walls' },
  { name: 'Deep window', moves: 28, shapes: 5, goal: { ice: true, keys: 1 }, ice: 'deepframe' },
  { name: 'Six cuts', moves: 25, shapes: 6, goal: { gems: { sapphire: 18, emerald: 18, citrine: 18, ruby: 18, diamond: 18, amethyst: 18 } } },
  { name: 'Table cut', moves: 34, shapes: 5, goal: { ice: true, rough: true, keys: 1 }, ice: 'lozenge', rough: 'corners', note: 'The last tray of the order. After it they never stop.' },
]

/** Where ice, rough stones and plates lie. A dot is nothing, 1 is one layer, 2 is two. */
export const PICTURES = {
  middle: '......../......../..1111../..1111../..1111../..1111../......../........',
  corners: '111..111/11....11/1......1/......../......../1......1/11....11/111..111',
  cross: '...11.../...11.../...11.../11111111/11111111/...11.../...11.../...11...',
  frame: '11111111/1......1/1......1/1......1/1......1/1......1/1......1/11111111',
  floor: '......../......../......../......../......../11111111/11111111/11111111',
  deep: '......../......../.222222./.222222./.222222./......../......../........',
  lozenge: '...11.../..1111../.111111./11111111/11111111/.111111./..1111../...11...',
  checks: '1.1.1.1./.1.1.1.1/1.1.1.1./.1.1.1.1/1.1.1.1./.1.1.1.1/1.1.1.1./.1.1.1.1',
  all: '11111111/11111111/11111111/11111111/11111111/11111111/11111111/11111111',
  deepframe: '......../.222222./.2....2./.2....2./.2....2./.2....2./.222222./........',
  scatter: '......../..1..1../......../.1....1./......../..1..1../......../...11...',
  rows: '......../......../......../1.1.1.1./......../.1.1.1.1/......../........',
  belt: '......../......../......../......../.1.11.1./......../......../........',
  hard: '......../.2....2./......../..2..2../......../.2....2./......../........',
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
  (n) => ({ name: 'Keyring', goal: { keys: 2 + (n % 2) }, plates: ['pillars', 'waist', 'notches'][n % 3] }),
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

/** What things pay on a tray. Few kinds of gem make long chains by themselves, so there each stone pays less. */
export function valuesFor(tray, p) {
  const k = { 4: 0.25, 6: 1.75 }[tray.shapes] ?? 1, pay = (name) => Math.max(5, Math.round((p[name] * k) / 5) * 5)
  return { gem: pay('gemPoints'), blast: pay('blastPoints'), line: pay('linePoints'), star: pay('starPoints'), opal: pay('opalPoints'), ice: p.icePoints, rough: p.roughPoints }
}

/** Points for the second and the third star, from what a good player gets out of one move. */
export const starsAt = (tray) => [tray.moves * 400, tray.moves * 620].map((n) => Math.round(n / 100) * 100)
