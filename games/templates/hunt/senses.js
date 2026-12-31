import { clamp } from '@ploot/engine'
import { SENSE } from './tune.js'
import { sees } from './places.js'

const ALIKE = {}
// What an animal notices of a man: it sees him, hears his steps and smells him down the wind. Three numbers that add up to its alarm.
// Everything the player does to come nearer works in here: going slowly, crouching, trunks and hills, waiting until the heads are down,
// and coming against the wind.

/** air: x, z the way the wind blows to, wind 0 to 1. man: x, z, pace 0..3, low 0..2, louder: loudness of the ground. beast: x, z, down: head in the grass, keen: { see, hear, smell } beside a deer. Alarm a second. */
export function sense(land, beast, man, air, out = {}) {
  const dx = man.x - beast.x, dz = man.z - beast.z, d = Math.hypot(dx, dz) || 0.01, keen = beast.keen ?? ALIKE
  let sight = 0; const Rs = SENSE.see * (keen.see ?? 1) * SENSE.shows[man.pace] * SENSE.low[man.low] * (beast.down ? SENSE.grazing : 1)
  if (d < Rs) {
    // Behind it, it sees little.
    const ahead = (dx * Math.sin(beast.yaw) + dz * Math.cos(beast.yaw)) / d, turn = ahead < -0.75 ? 0.25 : 1, high = [1.55, 1.05, 0.85][man.low]
    if (sees(land, beast.x, beast.down ? 0.8 : 1.6, beast.z, man.x, high, man.z)) sight = 2.2 * (1 - d / Rs) * Math.exp(-0.6 * d * land.cover((beast.x + man.x) / 2, (beast.z + man.z) / 2)) * turn
  }
  const Rh = SENSE.hear * (keen.hear ?? 1) * SENSE.sounds[man.pace] * (man.louder ?? 1) * (1 - 0.3 * air.wind), hear = d < Rh ? 2 * (1 - d / Rh) : 0
  // Along the wind from him to the animal, and beside it.
  const along = -dx * air.x - dz * air.z, side = Math.abs(dx * air.z - dz * air.x), Rn = SENSE.smell * (keen.smell ?? 1) * (0.45 + 0.55 * air.wind), smell = along > 0 && along < Rn ? 1.8 * (1 - along / Rn) * Math.exp(-((side / (4 + 0.25 * along)) ** 2)) : 0
  out.sight = sight; out.hear = hear; out.smell = smell; out.all = sight + hear + smell; out.why = smell >= sight && smell >= hear ? 'smell' : sight >= hear ? 'sight' : 'hear'; return out
}
/** Moves an alarm of 0 to 1.05 on by dt. */
export const alarmed = (alarm, all, dt, shy = 1) => (all > 0.05 ? Math.min(1.05, alarm + all * shy * dt) : Math.max(0, alarm - (alarm > 0.5 ? SENSE.calmStiff : SENSE.calm) * dt))
/** What gave him away, in one line. */
export const WHY = { smell: 'The wind carried your scent', sight: 'It saw you', hear: 'It heard your steps', shot: 'The shot scared them', herd: 'The others ran', wolves: 'Wolves are after them' }
/** Wind that turns slowly through a run. base: its way at the start. */
export function blow(air, base, t) { const a = base + 0.32 * Math.sin(t * 0.021 + base) + 0.1 * Math.sin(t * 0.083); air.yaw = a; air.x = Math.sin(a); air.z = Math.cos(a); air.wind = clamp(0.55 + 0.22 * Math.sin(t * 0.047 + base * 3) + 0.12 * Math.sin(t * 0.19), 0.15, 1); return air }
