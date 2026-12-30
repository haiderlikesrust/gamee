import { BOAT } from '@ploot/engine'

// Every number of the driving. What the creator, the shop and the race change is worked in here and nowhere else.
// Metres, kilograms, newtons, seconds, radians. Local axes: x left, y up, z forward, from the middle of the hull on its waterline.

export const STEP = 1 / 60, G = 9.81

export const RACER = {
  mass: BOAT.mass, spin: [BOAT.spin[0], 98e3, BOAT.spin[1]], high: 0,
  /** Balls that touch other boats and rock: along the hull, and their size. */ balls: [5.1, 1.9, -1.6, -5.1], ball: 1.85,
  /** The hull in the water, see BoatMove of the engine. A race boat pulls harder than the one in the films. */ hull: { ...BOAT, thrust: 62e3, power: 2.05e6, grip: 1.08 },
  /** Metres beside the line after which it is brought back. */ far: 75,
  /** Backwards, m/s, and how fast it gets there. */ reverse: 5, astern: 3.2,
  /** Seconds with throttled engines after a missed buoy, and the share of the push that is left. */ miss: 2.5, weak: 0.3,
  /** What the wake of another one saves. */ tow: 0.1,
  /** What the computers trust it to do: share of the side grip, metres a second^2 without gas, top speed. */ trust: { side: 0.8, slow: 3.2, top: 50.5 },
}
export const TABLES = { boat: RACER }

/** Lines of the hull, every 25 cm from the stem: heights of keel and chine, half the width. The same numbers as in the model, so that a race needs no model. */
const keel = [1.607, 1.352, 1.106, 0.871, 0.646, 0.434, 0.234, 0.048, -0.124, -0.279, -0.416, -0.536, -0.64, -0.726, -0.797, -0.851, -0.888, -0.911, -0.927, -0.94, -0.95, -0.956, -0.96, -0.962, -0.962, -0.961, -0.958, -0.954, -0.95, -0.945, -0.939, -0.932, -0.925, -0.918, -0.91, -0.901, -0.892, -0.883, -0.874, -0.865, -0.856, -0.847, -0.838, -0.829, -0.82, -0.811, -0.802, -0.793, -0.783, -0.773, -0.763, -0.754, -0.745, -0.736, -0.727, -0.722, -0.722]
const chine = [1.644, 1.591, 1.533, 1.469, 1.405, 1.339, 1.267, 1.19, 1.113, 1.037, 0.963, 0.889, 0.819, 0.751, 0.686, 0.626, 0.57, 0.518, 0.47, 0.424, 0.382, 0.343, 0.307, 0.274, 0.243, 0.215, 0.189, 0.166, 0.145, 0.126, 0.109, 0.094, 0.081, 0.068, 0.056, 0.044, 0.034, 0.025, 0.017, 0.011, 0.007, 0.005, 0.006, 0.009, 0.013, 0.018, 0.026, 0.041, 0.064, 0.095, 0.13, 0.17, 0.212, 0.257, 0.302, 0.33, 0.33]
const width = [0.01, 0.243, 0.456, 0.647, 0.82, 0.974, 1.112, 1.235, 1.343, 1.438, 1.52, 1.592, 1.653, 1.705, 1.748, 1.784, 1.814, 1.837, 1.856, 1.87, 1.881, 1.888, 1.893, 1.897, 1.899, 1.899, 1.9, 1.9, 1.9, 1.9, 1.9, 1.899, 1.898, 1.897, 1.894, 1.892, 1.889, 1.885, 1.881, 1.876, 1.876, 1.878, 1.88, 1.881, 1.877, 1.869, 1.859, 1.847, 1.831, 1.814, 1.795, 1.775, 1.755, 1.735, 1.717, 1.706, 1.706]
export const LINES = { keel, chine, width, t: keel.map((_, i) => i * 0.25) }

/**
 * dials: power, grip 0.85 to 1.15, assist, contact, damage, draft 0 to 1, and speed for what the shop gives (1 to 1.12, against people 1).
 * Gives a table of its own that a craft, the plan and the computers read.
 */
export function tune(kind, dials = {}) {
  const base = TABLES[kind]; if (!base) throw new Error(`There is no table for ${kind} in tune.js`)
  const d = { power: 1, grip: 1, assist: 1, contact: 1, damage: 0, draft: 1, speed: 1, ...dials }, push = d.power * Math.min(1.12, Math.max(1, d.speed))
  return { ...base, dials: d, power: base.hull.power * push, force: base.hull.thrust * Math.sqrt(push), hull: { ...base.hull, power: base.hull.power * push, thrust: base.hull.thrust * Math.sqrt(push), grip: base.hull.grip * d.grip } }
}
/** Most turning at this speed, rad/s. */
export const turning = (t, v) => Math.min(t.hull.yaw, (t.hull.grip * G) / Math.max(v, 7))
