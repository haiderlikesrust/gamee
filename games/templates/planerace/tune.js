import { PLANE } from '@ploot/engine'

// Every number of the flying. What the creator, the shop and the race change is worked in here and nowhere else.
// Metres, kilograms, newtons, seconds, radians. Local axes: x left, y up, z forward.

export const STEP = 1 / 60, G = 9.81

export const RACER = {
  mass: PLANE.mass, spin: [900, 1500, 700], high: 0,
  /** The plane in the air, see PlaneMove of the engine. A race engine gives a little more than the one in the films. */ air: { ...PLANE, power: 300e3, thrust: 5900 },
  /** Metres beside the line after which it is brought back. */ far: 260,
  /** Seconds with a weak engine after a missed gate and after a pylon, and the share of the push that is left. */ miss: 2.5, pole: 1.6, weak: 0.25,
  /** What the computers trust it to do: g in a bend, metres a second^2 without gas, top speed, and speed in the formation before the start. */ trust: { side: 7.6, slow: 5, top: 124, form: 96 },
}
export const TABLES = { plane: RACER }

/**
 * dials: power, assist 0 or 1, gusts 0 to 1.5, and speed for what the shop gives (1 to 1.12, against people 1).
 * Gives a table of its own that a plane, the plan and the computers read.
 */
export function tune(kind, dials = {}) {
  const base = TABLES[kind]; if (!base) throw new Error(`There is no table for ${kind} in tune.js`)
  const d = { power: 1, assist: 1, damage: 0, gusts: 0.6, speed: 1, ...dials }, push = d.power * Math.min(1.12, Math.max(1, d.speed))
  return { ...base, dials: d, air: { ...base.air, power: base.air.power * push, thrust: base.air.thrust * Math.sqrt(push) }, trust: { ...base.trust, top: base.trust.top * Math.cbrt(push) } }
}
/** Tightest bend at this speed as a turn a second, rad/s. */
export const turning = (t, v) => (t.trust.side * G) / Math.max(v, 40)
