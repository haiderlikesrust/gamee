import { clamp, seaPhases, seaWaves, surfaceAt } from '@ploot/engine'

// The sea the boats float on. The picture draws the same waves out of the same numbers and the same clock, so everybody in a race,
// and our server that plays it again without a picture, has the same wave under the same hull.

/** Where the swell runs to, radians. water() in scene.js gets the same. */
export const WIND = 1.1
const SWELL = seaWaves(WIND), PHASES = seaPhases()

/** course: for the depth, because waves die out near the shore. waves: the dial, 0 is a lake and 0.5 rough. now: seconds of the race clock. */
export function createSea(course, waves = 0.4) {
  const one = new Float64Array(2)
  const sea = {
    waves, now: 0,
    calm(x, z) { const k = clamp((-course.ground(x, z) - 0.4) / 6.6); return k * k * (3 - 2 * k) },
    /** Height at a place, and how fast it rises there: out[0], out[1]. */
    both(x, z, t, out) { surfaceAt(SWELL, PHASES, x, z, t, sea.calm(x, z) * sea.waves, out) },
    height(x, z, t = sea.now) { sea.both(x, z, t, one); return one[0] },
    /** For one hull: the depth is asked again only every few metres, which is most of the work. */
    under() { let cx = 1e9, cz = 1e9, calm = 0; return { both(x, z, t, out) { if (Math.abs(x - cx) + Math.abs(z - cz) > 9) { cx = x; cz = z; calm = sea.calm(x, z) } surfaceAt(SWELL, PHASES, x, z, t, calm * sea.waves, out) }, fresh() { cx = 1e9 } } },
  }
  return sea
}
