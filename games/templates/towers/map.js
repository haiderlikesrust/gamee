import { clamp, noise, smooth } from '@coinop/engine'

// The valley as numbers: where the road runs, how the land lies, where a post may stand.
// Metres, +X toward the gate, +Z toward the camera. Everything else reads from here.

const HEAD = [[-29, -7], [-18.6, -7.2], [-14.2, -3.4]]
const TAIL = [[13.8, 0.8], [17.6, 0.8], [23.4, 0.8]]
/** The road splits after HEAD and joins again before TAIL. */
export const ROADS = {
  upper: [...HEAD, [-8.8, -7.9], [-3.4, -8.1], [-1.4, -3], [4, -2.8], [6.6, -7.9], [11.8, -7.2], ...TAIL],
  lower: [...HEAD, [-14.6, 3.6], [-10, 8.6], [-4.8, 7.6], [-3.4, 2.9], [2, 2.6], [4.6, 8.2], [10, 8.2], ...TAIL],
}
/** False when both roads are the same: then no sign speaks of roads. */
export const FORKED = String(ROADS.upper) !== String(ROADS.lower)
/** Flyers cross the valley in one sweep. */
export const SKY = [[-29, -7], [-18, -5.5], [-7, -1.5], [4, 1.8], [13, 0.4], [23.4, 0.8]]

export const ROAD_WIDTH = 2.3
export const GATE = { x: 23.4, z: 0.8 }
export const HEAD_AT = { x: -27, z: -7.1 }
/** The first lesson builds near this x: close to the fork, so the first shot falls soon. */
export const FIRST_X = -9
export const WAGON = { x: 19.4, z: 6.4, turn: -2.3 }
/** Free ground beside the gate for a card stand, seen on every screen. tall: an upright phone looks from the gate. */
export const standAt = (tall) => ({ at: [20.2, height(20.2, -8.2), -8.2], turn: tall ? Math.PI / 2 : 0, scale: 1.5 })
export const STREAM = [[-20.4, -17], [-21.2, -11], [-21.8, -7.1], [-23.4, -1], [-21.4, 6], [-23.2, 12], [-22, 26]]
export const BOARD = { cols: 16, rows: 9, cell: 2.4 }

const line = (points) => (x, z) => {
  let best = Infinity
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], dx = bx - ax, dz = bz - az
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z))
  }
  return best
}
/** Rounds the corners of a polyline the way the walkers do. */
function round(points, r = 2.6) {
  const out = [points[0]]
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i], cut = (q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]), k = Math.min(r, l / 2) / l; return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k] }
    const a = cut(points[i - 1]), b = cut(points[i + 1])
    for (let k = 0; k <= 6; k++) { const t = k / 6, u = 1 - t; out.push([a[0] * u * u + 2 * p[0] * u * t + b[0] * t * t, a[1] * u * u + 2 * p[1] * u * t + b[1] * t * t]) }
  }
  out.push(points.at(-1))
  return out
}
const upper = line(round(ROADS.upper)), lower = line(round(ROADS.lower)), stream = line(round(STREAM, 3.5))
/** Metres to the middle of the nearest road, and to the middle of the stream. */
export const toRoad = (x, z) => Math.min(upper(x, z), lower(x, z))
export const toStream = stream

/** 0 on the valley floor, 1 and more up on the slopes. */
export function slopeAt(x, z) {
  const bend = Math.sin(x * 0.13 + 0.6) * 1.1
  const north = (-z - 11.6 + bend) / 13, south = (z - 12.2 + bend * 0.6) / 17
  const west = x < -24 ? Math.min((-x - 24) / 9, (Math.abs(z + 7) - 3.6) / 6) : 0
  const east = (x - 40) / 16
  return Math.max(0, north, south, west, east)
}
const bumps = (x, z) => (noise(x * 0.09, z * 0.09, 3) - 0.5) * 1.1 + (noise(x * 0.31, z * 0.31, 8) - 0.5) * 0.28

/** Height of the bare land. */
export function height(x, z) {
  const up = slopeAt(x, z), flat = 1 - clamp(up * 3)
  let y = 1.5 * smooth((-x - 5) / 20)
  y += 0.55 * smooth(1 - Math.hypot((x - 4.4) / 6, (z - 0.4) / 4.2))
  y += bumps(x, z) * (0.35 + 0.65 * (1 - flat))
  const crag = noise(x * 0.16 + 4, z * 0.16, 5), fine = noise(x * 0.42, z * 0.42 + 9, 6)
  // High cliffs on the far side, low banks toward the camera and toward the sun.
  const tall = x < -24 ? 6.5 : z > 0 ? 7 : 14, ledge = Math.abs(noise(x * 0.11 + 30, z * 0.05, 14) - 0.5) * 2
  y += up ** 1.3 * tall * (0.5 + crag * 0.55 + ledge * 0.45) + Math.min(1, up) * (fine - 0.5) * 2.6
  // The road is worn into the ground, the stream has cut a bed.
  const r = toRoad(x, z)
  if (r < 3.4) y -= 0.16 * smooth(1 - (r - 0.9) / 1.6)
  const s = stream(x, z)
  if (s < 4.2) { const bed = smooth(1 - (s - 0.9) / 2.2); y = y * (1 - bed) - 0.2 * bed }
  return y
}
export const WATER = 0.5

/** Marks the cells where nothing can stand. */
export function block(board) {
  for (const c of board.cells) {
    const wagon = Math.hypot(c.x - WAGON.x, c.z - WAGON.z) < 2.6
    c.blocked = toRoad(c.x, c.z) < ROAD_WIDTH / 2 + 0.95 || stream(c.x, c.z) < 3.4 || slopeAt(c.x, c.z) > 0.03 || c.x > 18.2 || wagon
  }
}
