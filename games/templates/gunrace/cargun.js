import { clamp } from '@ploot/engine'

// The guns of a car: two barrels beside the bonnet that fire along its nose. No picture, no sound and no chance in here, because our
// server plays every race again without anybody who looks. Whether a round hits is worked out from where the cars are and from the road.

/** The machine gun of the shooter, on a car. */
export const GUN = {
  /** What a round takes from the armour, and rounds a second. */ damage: 34, rate: 11,
  /** Metres it reaches, metres up to which a round does all of its damage, and the share that is left at the end. */ far: 120, full: 45, weak: 0.45,
  /** How far a rival may be beside the nose: radians, and never less than so many metres. */ cone: 0.13, wide: 2.3,
}
/** Gates between two places where the guns are filled up. A lap has 24, so that is four times a lap. */
export const FILL = 6
/** Metres between two places where the line of a shot is compared with the road, and how high over the road it has to stay. */
const LOOK = 10, OVER = 0.12

/** power: 1 is the gun as it is. rounds: how many fit in. */
export function createGuns(ctx, race, { power = 1, rounds = 110 } = {}) {
  const { course } = race, spot = { i: -1, s: 0, side: 0, y: 0, yaw: 0, bend: 0, nx: 0, ny: 1, nz: 0, ground: 0, grip: 1 }, all = new Map(), long = (FILL * course.length) / course.gates.length
  const of = (e) => { let g = all.get(e); if (!g) all.set(e, (g = { left: rounds, wait: 0, shots: 0, mark: null, far: 0 })); return g }

  /** Nothing of the land is between the two: the straight line stays between the edges of the road, and over it. */
  function clear(a, b) {
    const p = a.position, q = b.position, x = q.x - p.x, y = q.y - p.y, z = q.z - p.z, d = Math.sqrt(x * x + z * z); spot.i = a.spot.i
    for (let m = LOOK; m < d - 2; m += LOOK) {
      const k = m / d; course.at(p.x + x * k, p.z + z * k, spot); const i = Math.max(0, spot.i)
      if (Math.abs(spot.side) > (spot.side > 0 ? course.faceL : course.faceR)[i] + 0.6 || p.y + 0.5 + y * k < spot.y + OVER) return false
    }
    return true
  }

  return {
    rounds, power, of, clear,
    /** Whom the guns of e are on, or null. list: who may be hit, reach and wide: shares of the usual ones. Whoever is marked stays it a little longer. */
    aim(e, list, reach = 1, wide = 1) {
      const g = of(e), c = e.craft, p = c.position, f = c.forward, n = Math.sqrt(f.x * f.x + f.z * f.z) || 1, fx = f.x / n, fz = f.z / n; let best = null, least = 1.6, far = 0
      for (const t of list) {
        if (t === e) continue; const q = t.craft.position, x = q.x - p.x, z = q.z - p.z, along = x * fx + z * fz; if (along < 3 || along > GUN.far * reach) continue
        const most = Math.max(GUN.wide, along * GUN.cone) * wide * (g.mark === t ? 1.25 : 1), aside = Math.abs(x * fz - z * fx); if (aside > most) continue
        const worse = aside / most + (along / GUN.far) * 0.6 - (g.mark === t ? 0.2 : 0); if (worse < least && clear(c, t.craft)) { best = t; least = worse; far = along }
      }
      g.far = far; return (g.mark = best)
    },
    /** Once a step for whoever holds the trigger. True when a round has left. The barrels take turns: shots counts them. */
    fire(e, dt, endless = false) {
      const g = of(e); g.wait = Math.max(g.wait - dt, -dt); if (g.wait > 0 || (!endless && g.left <= 0)) return false
      g.wait += 1 / GUN.rate; g.shots++; if (!endless) g.left--; return true
    },
    rest(e, dt) { const g = of(e); g.wait = Math.max(0, g.wait - dt) },
    /** What a round does to somebody so many metres away. */
    damage: (far) => GUN.damage * power * (1 - (1 - GUN.weak) * clamp((far - GUN.full) / (GUN.far - GUN.full))),
    fill(e) { of(e).left = rounds },
    /** Metres until the guns are filled up again. */
    togo: (e) => long - (((e.way % long) + long) % long),
    /** For the picture: where the nose points, so many metres ahead. */
    ahead(e, m, out) { const { position: p, forward: f } = e.craft; return out.set(p.x + f.x * m, p.y + 0.5 + f.y * m, p.z + f.z * m) },
  }
}
