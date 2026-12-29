import { fbm, noise, smooth } from '@ploot/engine'

// The island as numbers: how high the land is, where the roads run and what stands where.
// Metres, [x, z]. The middle is 0, 0. East is +x, south is +z, so -z is up on the map.
// turn is the way a front looks: 0 = south, Math.PI = north, Math.PI / 2 = east.

export const SIZE = 560
/** Height of the sea. */
export const SEA = 0

const S = 0, N = Math.PI, E = Math.PI / 2, W = -Math.PI / 2
const hump = (x, z, cx, cz, r) => Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (2 * r * r))

/** Bays that the sea has cut into the land: x, z, metres. The one in the east is the harbour. */
const BAYS = [[218, 44, 40], [-196, -36, 46], [-10, 222, 44], [84, -206, 40], [-168, 122, 26], [150, 158, 34]]
/** Metres to the beach, negative in the sea. */
export function inland(x, z) {
  const d = Math.hypot(x, z) || 1, a = x / d, b = z / d
  let k = 212 + noise(a * 1.4 + 5, b * 1.4 + 2, 31) * 24 + noise(a * 4 + 9, b * 4, 32) * 13 + noise(x / 21, z / 21, 33) * 3 - d
  for (const [bx, bz, r] of BAYS) { const q = Math.hypot(x - bx, z - bz) - r, h = Math.max(0, 1 - Math.abs(k - q) / 26); k = Math.min(k, q) - h * h * 5 }
  return k
}
/** The pit of the quarry: 1 on its floor, 0 outside. */
const pit = (x, z) => { const d = Math.hypot((x - 34) / 1.25, z + 138) + noise(x / 14, z / 14, 40) * 3.5; return 1 - smooth((d - 25) / 7) }

/** Metres above the sea. */
export function height(x, z) {
  const k = inland(x, z)
  if (k < 0) return Math.max(-9, k * 0.13)
  const shore = 2.1 * smooth(k / 16), deep = smooth((k - 12) / 70)
  let y = shore + deep * (3.2 + fbm(x / 120 + 3, z / 120, 4, 12) * 7.5 + fbm(x / 34, z / 34, 3, 14) * 1.3)
  // Signal Hill in the middle, a long ridge in the north-west, the rim of the quarry.
  y += 21 * hump(x, z, 12, -14, 31) + 10 * hump(x, z, -128, -88, 40) + 9 * hump(x, z, 34, -138, 40) * deep
  const q = pit(x, z)
  return Math.max(0.4 * Math.min(1, k / 4), y * (1 - q) + 3.4 * q)
}

/** Level ground under the places. */
export const FLATS = [
  { at: [-92, 34], radius: 44, height: 6.2 }, { at: [163, 18], radius: 30, height: 2.3, soft: 8.6 }, { at: [40, 134], radius: 32, height: 5.4 },
  { at: [-126, -96], radius: 21, height: 13.5 }, { at: [12, -14], radius: 13, height: 26 }, { at: [-104, 148], radius: 27, height: 4.6 }, { at: [122, -92], radius: 13, height: 6.5 },
]
export const ROADS = [
  // Round the island, through the places, and over the middle.
  { points: [[-92, 34], [-40, 44], [10, 62], [62, 58], [112, 34], [150, 20], [172, 18]], width: 6.5 },
  { points: [[-92, 34], [-104, 84], [-104, 140], [-60, 160], [0, 152], [40, 134], [84, 100], [112, 34]], width: 5.6 },
  { points: [[-92, 34], [-108, -14], [-126, -92]], width: 3.6, kind: 'track' },
  { points: [[-126, -92], [-70, -110], [-20, -112], [22, -104], [34, -122], [36, -140]], width: 4, kind: 'track' },
  { points: [[22, -104], [80, -98], [122, -88], [148, -50], [150, 20]], width: 4.4, kind: 'track' },
  { points: [[10, 62], [36, 30], [40, 0], [22, -12]], width: 3.8, kind: 'track' },
  // Bare ground where people work: the floor of the pit, the yards of the farm, the camp and the depot, the square of the village, the quay.
  { points: [[14, -140], [30, -139], [54, -137]], width: 30, kind: 'track' }, { points: [[34, 132], [48, 138]], width: 16, kind: 'track' }, { points: [[-130, -96], [-122, -97]], width: 15, kind: 'track' },
  { points: [[-108, 150], [-84, 151]], width: 17, lines: false }, { points: [[-96, 38], [-86, 36]], width: 17, lines: false }, { points: [[172, -8], [176, 34]], width: 20, lines: false },
]

/** Ploughed fields around the farm: [x, z, turn, across the rows, along the rows]. They give the land a pattern that is seen from the aircraft. */
export const FIELDS = [[20, 92, 0.14, 50, 27], [121, 82, 0.4, 32, 46], [-66, 116, 0.06, 38, 46]]
/** Metres into a field, negative outside of all of them, and how far across the rows. */
export function field(x, z) {
  let best = [-99, 0]
  for (const [fx, fz, turn, w, d] of FIELDS) { const s = Math.sin(turn), c = Math.cos(turn), a = (x - fx) * c - (z - fz) * s, b = (x - fx) * s + (z - fz) * c, k = Math.min(w / 2 - Math.abs(a), d / 2 - Math.abs(b)); if (k > best[0]) best = [k, a] }
  return best
}

/** Places people jump for. worth: how good the things there are, 0 to 1. The better ones lie where nobody is alone for long. */
export const PLACES = [
  { id: 'village', name: 'Saltmere', at: [-92, 34], radius: 48, worth: 0.45 },
  { id: 'harbour', name: 'North Quay', at: [172, 14], radius: 40, worth: 0.6 },
  { id: 'quarry', name: 'Chalk Pit', at: [34, -138], radius: 36, worth: 0.75 },
  { id: 'farm', name: 'Miller Farm', at: [40, 134], radius: 38, worth: 0.3 },
  { id: 'camp', name: 'Pine Camp', at: [-126, -96], radius: 28, worth: 0.35 },
  { id: 'hill', name: 'Signal Hill', at: [12, -14], radius: 24, worth: 1 },
  { id: 'depot', name: 'The Depot', at: [-104, 148], radius: 32, worth: 0.5 },
  { id: 'post', name: 'Coast Post', at: [122, -92], radius: 18, worth: 0.4 },
]

/** Houses: [style, x, z, turn, width, depth, floors, floors with rooms, more]. */
export const HOUSES = [
  // Saltmere: two rows along the road and a square.
  ['oldtown', -74, 24, S, 12, 9, 2, 2], ['oldtown', -60, 27, S, 10, 9, 2, 1], ['oldtown', -108, 20, E, 11, 9, 3, 2], ['oldtown', -80, 52, N, 11, 9, 2, 2], ['oldtown', -66, 55, N, 11, 8.5, 2, 1], ['farm', -52, 57, N, 10, 7.5, 1, 1],
  ['oldtown', -112, 40, E, 12, 9, 2, 2], ['farm', -88, 72, W, 11, 7.5, 2, 1], ['oldtown', -118, 62, E, 10, 9, 2, 1], ['farm', -122, 4, S, 10, 7.5, 1, 1], ['garage', -92, 6, S, 9, 7, 1, 1], ['farm', -70, 2, S, 11, 7.5, 2, 1],
  // North Quay.
  ['warehouse', 160, -2, S, 20, 14, 2, 1], ['warehouse', 162, 42, N, 20, 14, 2, 1], ['block', 146, 38, N, 10, 9, 2, 2], ['garage', 142, 2, S, 10, 7.5, 1, 1],
  // Chalk Pit.
  ['garage', 18, -150, E, 10, 8, 1, 1], ['warehouse', 46, -154, S, 16, 12, 2, 1], ['checkpoint', 52, -126, W, 5, 4, 1, 1],
  // Miller Farm.
  ['farm', 30, 118, S, 13, 8, 2, 2], ['warehouse', 58, 130, W, 18, 12, 2, 1], ['farm', 24, 146, N, 10, 7.5, 1, 1], ['garage', 52, 152, N, 9, 7, 1, 1],
  // Pine Camp.
  ['farm', -134, -104, S, 10, 7.5, 1, 1], ['farm', -118, -108, S, 9, 7, 1, 1], ['garage', -138, -88, E, 9, 7, 1, 1],
  // Signal Hill.
  ['block', 12, -20, S, 12, 9, 2, 2], ['checkpoint', 3, -8, E, 5, 4, 1, 1],
  // The Depot.
  ['block', -118, 142, E, 14, 10, 2, 2], ['warehouse', -92, 164, N, 20, 13, 2, 1], ['garage', -86, 138, W, 12, 8, 1, 1],
  // Coast Post, and houses on their own between the places.
  ['checkpoint', 118, -96, S, 5, 4, 1, 1], ['farm', 128, -90, W, 10, 7.5, 1, 1], ['farm', 74, 20, S, 10, 7.5, 1, 1], ['farm', -28, 100, E, 10, 7.5, 2, 1], ['farm', -46, -52, S, 10, 7.5, 1, 1], ['garage', 92, -34, W, 9, 7, 1, 1],
]
