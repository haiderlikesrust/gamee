import { clamp } from '@ploot/engine'

// What a race is worth. No picture, no chance and nothing that was saved in here: the same drive always gives the same points, also when our server drives it again.
// A lap has 18 gates, and two of them are a sector. Everything is paid for each second that a perfect plane needs there,
// so no part of the course is better than another, and starting again never beats driving on.

/** Gates of one sector. */
export const SECTOR = 2
/** way, pace, clean: points for each second of a perfect plane. finish and place: points a lap, only at the finish. */
export const TABLE = {
  way: 8, pace: 42, clean: 7, finish: 200, place: [1000, 850, 740, 650, 570, 510, 470, 440],
  /** What a place is worth on easy, normal and hard. */ level: [0.35, 0.8, 1],
  /** Way, pace and clean on easy, and without other planes. */ soft: 0.8,
  /** Share of a perfect pace that pays nothing, and what is between that and full pay. */ slow: 0.6, over: 0.38,
  /** Seconds more for the first sector: everybody comes over the line slower than on a lap that flies. */ start: 0.4,
}

/** Seconds that a perfect plane needs for each sector of a lap. */
export function sectorsOf(course, plan) {
  const n = course.gates.length / SECTOR, out = new Float64Array(n)
  for (let i = 0; i < course.count; i++) out[Math.min(n - 1, Math.floor(((i + 0.5) / course.count) * n))] += course.step / Math.max(1, plan.speed[i])
  return out
}

/**
 * level: 0, 1 or 2, the one that is really driven. others: planes besides the own one.
 * sector() after every second gate, home() once at the finish. Both give what was paid.
 */
export function createPoints(ctx, race, { level = 1, others = 7 } = {}) {
  const w = sectorsOf(race.course, race.plan), soft = level < 1 ? TABLE.soft : TABLE.soft + (1 - TABLE.soft) * clamp(others / 7), worth = TABLE.level[level] ?? TABLE.level[1]
  let total = 0, done = 0, home = false, placed = false
  const pay = (n) => { const got = ctx.run.add(Math.round(n)); total += got; return got }
  return {
    get total() { return total },
    /** n: sectors since the start, 0 for the first one. */
    /** flown: a key for the way was pressed in it. The help alone earns nothing. */
    sector(n, seconds, clean, flown = true) {
      // In their order and each one once, whatever is said.
      if (n !== done || home || !(seconds > 0)) return 0
      done++; if (!flown) return 0; const need = w[n % w.length], q = clamp(((need + (n ? 0 : TABLE.start)) / seconds - TABLE.slow) / TABLE.over)
      return pay(soft * need * (TABLE.way + TABLE.pace * q * q + (clean ? TABLE.clean : 0)))
    },
    /** The finish line itself. */
    finish() { if (home) return 0; home = true; return pay(TABLE.finish * race.laps) },
    /** A place among all planes. Alone it is worth nothing. */
    place(p) { if (!home || placed || !(p >= 1)) return 0; placed = true; return pay((TABLE.place[p - 1] ?? 0) * race.laps * worth * clamp(others / 7)) },
  }
}
