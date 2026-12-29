// What stands around on the island: [kind, x, z, turn, more]. Metres as in land.js.
// Cover for those who fight, and what makes one place look different from the next.

const E = Math.PI / 2, W = -E
export const THINGS = [
  // Saltmere: the square with its stalls, walls and carts.
  ['stall', -98, 33, 0.3], ['stall', -93, 30.5, -0.1], ['stall', -87, 42, 3.0], ['crate', -90.4, 31.4, 0.4, { count: 2 }], ['bench', -84, 33.6, 0.2], ['bench', -100.4, 40, E], ['barrier', -76, 35.4, E], ['sandbags', -103, 28.6, 0.7, { length: 3.4 }],
  ['sandbags', -70, 39.6, E, { length: 3.4, bend: 0.6 }], ['drum', -101.6, 46, 0, { count: 3 }], ['pallet', -72.4, 47.6, 0.2, { count: 4 }], ['spool', -113, 51.6, 0.4], ['dumpster', -66, 33.2, 0], ['bricks', -96, 12, 0.5], ['bin', -78, 30.6, 0], ['tyres', -86.4, 9.4, 0, { count: 4 }],
  // North Quay: containers two deep, what waits for a ship.
  ['container', 176, 0, 0.02], ['container', 183.4, 6.5, E, { open: true }], ['container', 176, 4, 0], ['container', 176, 27, 0.04], ['container', 176, 30.2, -0.02], ['container', 184, 33, E], ['container', 166, 20.6, 0.5, { open: true }], ['container', 168.4, 9, 1.2],
  ['crate', 172, 14, 0.3, { count: 3 }], ['crate', 179.6, 17.6, 0.8, { count: 2 }], ['pallet', 170, 24.6, 0.1, { count: 5 }], ['drum', 181.6, 24, 0, { count: 4 }], ['spool', 163, 15.6, 0.2], ['barrier', 158.6, 14.6, E], ['barrier', 158.6, 22, E], ['sandbags', 182, 14, E, { length: 3.6 }],
  // Chalk Pit: spoil, blocks, a scaffold at the wall.
  ['rubble', 24, -128, 0.2, { area: [4, 3], height: 2 }], ['rubble', 47, -138, 0.9, { area: [3.4, 2.6], height: 1.6 }], ['rubble', 14, -139, 0.4, { area: [3, 3], height: 1.7 }], ['cube', 32, -136, 0.4], ['cube', 34.4, -137.6, 1.1], ['cube', 40.6, -128.6, 0.2], ['slab', 28, -144, 0.4],
  ['scaffold', 36, -159.6, 0, { count: 3 }], ['bricks', 26, -146.4, 0.3], ['drum', 21, -143, 0, { count: 3 }], ['generator', 38.6, -146.2, W], ['pallet', 34, -148, 0.2, { count: 3 }], ['sandbags', 41.2, -122.7, 0.5, { length: 3.4 }], ['container', 56, -139, E], ['tyres', 30, -127, 0, { count: 5 }],
  // Miller Farm.
  ['pallet', 44, 124, 0.3, { count: 5 }], ['crate', 36, 126.6, 0.1, { count: 2 }], ['barricade', 47.6, 144, 0.2], ['drum', 33.6, 141, 0, { count: 2 }], ['tyres', 44.4, 146.4, 0, { count: 4 }], ['stall', 20, 128, E], ['spool', 39, 146, 0.3], ['sandbags', 34.6, 131.6, 0.6, { length: 3 }],
  // Pine Camp.
  ['tent', -127, -90.4, 0.4], ['tent', -121, -88.6, -0.2], ['pallet', -126.6, -101.4, 0.3, { count: 4 }], ['crate', -124.6, -103, 0.9, { count: 2 }], ['bench', -127.4, -96.4, 0.8], ['generator', -132.6, -98.6, E], ['sandbags', -117, -97.4, E, { length: 3.4 }],
  // Signal Hill: held once, with walls of bags all around.
  ['sandbags', 3.8, -21, 0.9, { length: 4.4, bend: 0.9 }], ['sandbags', 15.9, -14, 2.4, { length: 4.4, bend: 0.9 }], ['sandbags', 8, -5.4, -0.4, { length: 3.6 }], ['basket', 20, -19.4, E, { count: 2 }], ['generator', 4.6, -13.2, 0.2], ['crate', 15, -11.6, 0.3, { count: 2 }], ['supply', 9.4, -10.4, 0.5], ['razor', 12, -27.6, 0, { length: 9 }],
  // The Depot: a fenced yard of steel.
  ['container', -104, 156, 0], ['container', -106.6, 159.2, 0.03], ['container', -111, 152, E, { open: true }], ['container', -99, 140, 0.05], ['container', -99, 143, 0], ['crate', -92, 148, 0.4, { count: 3 }], ['drum', -88, 152, 0, { count: 4 }], ['spool', -95, 153.6, 0.9], ['pallet', -81.2, 155.2, 0.2, { count: 5 }], ['tyres', -80, 144, 0, { count: 6 }],
  ['fence', -76.4, 142, E, { length: 12 }], ['fence', -76.4, 160, E, { length: 10 }], ['fence', -122, 156, E, { length: 14 }], ['barrier', -78, 150, E], ['dumpster', -106, 136, 0.2],
  // Coast Post.
  ['sandbags', 114.6, -88.4, 0.8, { length: 3.6, bend: 0.8 }], ['crate', 121, -98.4, 0.4, { count: 2 }], ['basket', 116, -100, 0.1, { count: 2 }], ['drum', 131, -96.8, 0, { count: 2 }],
  // Along the roads, so nobody crosses an empty field without a chance.
  ['barrier', -36, 41, 0.2], ['cube', -18, 54.6, 0.6], ['sandbags', 28, 66.6, 0.1, { length: 3.2 }], ['barrier', 88, 49, 0.4], ['crate', 118, 25, 0.3, { count: 2 }], ['container', 134, 31, 0.3], ['barricade', -106, 98, 0.1], ['sandbags', -84, 156.6, 0.2, { length: 3 }],
  ['cube', -30, 161, 0.3], ['pallet', 6, 156.6, 0.4, { count: 3 }], ['barrier', 66, 122, 1.0], ['sandbags', 78, -102, -0.3, { length: 3.2 }], ['cube', -14, -116.4, 0.8], ['crate', -66, -114.6, 0.2, { count: 2 }], ['sandbags', 151, -24, E, { length: 3.4 }], ['drum', 144, -44, 0, { count: 3 }], ['barrier', -114, -44, 0.5], ['cube', 43, 16, 0],
]
/** Cars that were left behind: [kind, x, z, turn, wreck]. */
export const CARS = [['pickup', -80, 40.4, 1.2], ['van', 154, 26.4, 0.2], ['pickup', 47, 121.4, 2.6], ['van', -96, 134.6, 1.4, true], ['pickup', 4, 60.4, 1.75, true], ['saloon', -44, 46, 1.3, true]]
/** Bales of straw on the fields of the farm. */
export const BALES = [[12, 118, 0.3], [8, 126, 1.1], [2, 116, 0.6], [16, 108, 2], [70, 146, 0.4], [76, 140, 1.4], [66, 154, 0.9], [80, 152, 0.2], [24, 104, 1.7], [-4, 128, 0.1]]
/** Where the coin is spent in the middle of a match: [x, z, turn]. */
export const POSTS = [[-83.9, 45, 3.0], [160.6, 27.6, 0.2], [-89, 146.4, 0.2]]
