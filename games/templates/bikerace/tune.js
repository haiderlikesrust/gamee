import { BIKE } from '@ploot/engine'

// Every number of the riding. What the creator, the shop and the race change is worked in here and nowhere else.
// Metres, kilograms, watts, seconds, radians. BIKE itself, the table of the superbike, stands in the engine (bikemove.ts).

export const STEP = 1 / 60, G = 9.81

/** How fast a held key becomes a whole lean and goes back, 1/s. */
export const KEY = { on: 3.4, off: 6 }
/** Without help: how far he may lean, rad, and the fall that comes from braking hard down there: from which brake and lean on, and after how many seconds. */
export const FREE = { lean: 0.94, brake: 0.55, deep: 0.62, long: 0.4 }
/**
 * Help for people. A bike that is told how far to lean falls to and fro under a beginner, so with help a key says where to: over: m/s sideways that a held key asks for,
 * quick: how fast it gets there, calm: the same when no key is held, lag: seconds that a lean needs to come, most: m/s2 that a key may ask for beside the bend. shy: how much weaker it holds whoever has not touched a key for a while, see: seconds it looks ahead for the edge, room: metres that it keeps from it, back: how hard it is held on the road.
 * pace: share of the speed of a perfect lap at which it brakes by itself, wide: less of that for each metre beside the best line, idle: and for whoever has not changed a key for a while (seconds, share), but not on a straight.
 */
export const AID = { over: 5, quick: 1.7, calm: 1.1, lag: 0.5, most: 7.5, shy: 0.6, see: 1.4, room: 1.6, back: 3, pace: 0.97, wide: 0.022, idle: [2.5, 0.74] }
/** Balls that touch other bikes: along the bike, and their size. Rails and rock are the business of the ride itself. */
const BODY = { at: [0.62, -0.55], ball: 0.36 }

/**
 * dials: power, grip 0.85 to 1.15, assist 1 or 0, contact, damage, draft 0 to 1, and speed for what the shop gives (1 to 1.12, against people 1).
 * Gives a table of its own that a craft, the plan and the computers read.
 */
export function tune(kind, dials = {}) {
  if (kind !== 'bike') throw new Error(`There is no table for ${kind} in tune.js`)
  const d = { power: 1, grip: 1, assist: 1, contact: 1, damage: 0, draft: 1, speed: 1, ...dials }, push = d.power * Math.min(1.12, Math.max(1, d.speed))
  return { dials: d, mass: BIKE.mass, high: 0, gap: 0.045, body: BODY, ride: { ...BIKE, power: BIKE.power * push, mu: BIKE.mu.map((v) => v * d.grip) } }
}
