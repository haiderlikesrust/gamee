// Every number of the driving. One table for each kind; what the creator, the shop and the race change is worked in here and nowhere else.
// Metres, kilograms, newtons, seconds, radians. Local axes: x left, y up, z forward, from the centre of mass.

export const STEP = 1 / 60, G = 9.81

export const CAR = {
  mass: 1380, spin: [1850, 2050, 560], // against pitching, turning round and rolling
  high: 0.42, axles: [1.56, -1.19], tracks: [0.868, 0.828], radius: 0.36,
  /** Where the centre of mass lies in the model, which counts from the ground between the axles. */
  origin: [0, 0.42, -0.185],
  // Springs for each wheel, damping in and out, bars between left and right. The body has 6 cm to the ground and the arches 4 cm to the tyre.
  spring: [60e3, 66e3], damp: [4300, 4900], bar: [27e3, 17e3], droop: 0.05, stop: 0.03, stopper: 42e4,
  /** Share of the pitching and rolling that the arms of the wheels leave to the springs. */ arms: 0.86,
  /** Newtons for (m/s)^2 on both wheels of an axle, and how much of it the springs feel. */ lift: [0.36, 0.56], sink: 0.35,
  // Tyres: grip, steepness, shape, loss for more load, slip angle with the most grip.
  mu: [1.28, 1.36], stiff: 11, shape: 1.45, tired: 0.06, best: 0.172,
  drag: 0.55, roll: 0.013, /** So much harder it rolls beside the road. */ loose: 9, /** What gravel or grass take from a car at 45 m/s with all wheels, and a rail as long as it touches, m/s^2. */ deep: 1.9, rail: 4.5, power: 430e3, force: 12600, coast: 480,
  /** How much of what the tyres give to the side is missing for the drive. 1 would be all of it. */ mix: 0.72,
  /** Share of the grip in the first moment of a start that was not on the light. */ cold: 0.9, /** How much more the back goes down under power than the arms alone would let it. */ squat: 1.65,
  brakes: 19500, front: 0.6, hand: 2600,
  /** Speed at the red line, m/s, and the pause of a shift. */ gears: [21, 31, 42, 54, 67, 80, 95], gap: 0.08,
  reverse: 8, lock: 0.56, reach: 1.35, extra: 0.135, turning: [3.4, 1.15], helping: 0.75, round: 1.25,
  /** Balls that touch other cars and rails: along the car, and their size. */ balls: [1.82, 0.93, 0.04, -0.86], ball: 1, box: [1.02, 0.68, 2.8, -1.84],
  /** What the computers trust it to do, of what it can. */ trust: { side: 0.92, brake: 0.76, gas: 0.94, top: 82 },
}
export const TABLES = { car: CAR }

/**
 * dials: power, grip 0.85 to 1.15, assist, contact, damage, draft 0 to 1, and speed for what the shop gives (1 to 1.12, against people 1).
 * damage is 0 until dents can be seen and repaired.
 * Gives a table of its own that a craft, the plan and the computers read.
 */
export function tune(kind, dials = {}) {
  const base = TABLES[kind]; if (!base) throw new Error(`There is no table for ${kind} in tune.js`)
  const d = { power: 1, grip: 1, assist: 1, contact: 1, damage: 0, draft: 1, speed: 1, ...dials }, push = d.power * Math.min(1.12, Math.max(1, d.speed)), t = { ...base, dials: d }
  t.power = base.power * push; t.force = base.force * Math.sqrt(push); t.mu = base.mu.map((v) => v * d.grip)
  const long = base.axles[0] - base.axles[1], share = [-base.axles[1] / long, base.axles[0] / long]
  t.long = long; t.stand = share.map((s) => (s * base.mass * G) / 2); t.sag = t.stand.map((n, i) => n / base.spring[i])
  return t
}
/** Radians the front wheels turn for a held key: as much as the tyres can use at this speed. */
export const lockAt = (t, v) => Math.min(t.lock, (t.long * t.reach * G) / Math.max(v * v, 30) + t.extra)
/** In a slide the wheels go against it by themselves. beta: angle between the nose and the way, + when it goes to the left of the nose. */
export const against = (beta, t) => { const b = Math.abs(beta); return b < 0.05 ? 0 : Math.sign(beta) * Math.min(b, 0.6) * t.helping * Math.min(1, (b - 0.05) * 8) }
