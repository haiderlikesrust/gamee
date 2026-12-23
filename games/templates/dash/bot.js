import { laneX } from './lanes.js'

// Plays the game in tests. It follows the safe way the course plans (course.way)
// and reads the lanes itself when a mistake has thrown it off.

export function createBot(ctx, course, runner) {
  let wait = 0
  const press = (a) => { ctx.bot.press(a); wait = 0.09 }
  /** First thing in a lane that stops a runner on the ground, as distance. */
  const block = (lane, z) => { let d = 99; for (const b of course.bars) if (!b.gone && b.lane === lane && b.kind === 'full' && b.z1 > z) d = Math.min(d, b.z0 - z); if (runner.position.y < 2) for (const k of course.decks) if (!k.ramp && k.lane === lane && k.z1 > z && !course.decks.some((r) => r.ramp && r.lane === lane && r.z1 > z && r.z1 <= k.z0 + 0.2)) d = Math.min(d, k.z0 - z); return d }

  /** Something low or high right beside the runner: changing over now would hit it. */
  const beside = (lane, z, v) => runner.position.y < 2 && course.bars.some((b) => !b.gone && b.lane === lane && b.z1 > z - 0.4 && b.z0 < z + v * 0.12)

  return () => {
    const z = runner.position.z, v = Math.max(6, runner.speed), air = runner.air
    wait -= 1 / 60
    if (wait > 0 || runner.dead) return
    const next = course.way.find((w) => w.z > z + 0.2)
    let goal = next && next.z - z < v * 2.4 ? next.lane : runner.lane
    if (block(goal, z) < v * 0.5 && !runner.jetting) goal = [0, -1, 1].reduce((a, b) => (block(b, z) > block(a, z) ? b : a), runner.lane)
    if (goal !== runner.lane && !runner.wall) {
      const to = runner.lane + Math.sign(goal - runner.lane)
      if (runner.jetting || (!runner.blocked(to, z) && !runner.blocked(to, z + v * 0.12) && !beside(to, z, v))) { press(goal > runner.lane ? 'right' : 'left'); return }
    }
    if (runner.jetting || !runner.grounded) return
    // Low and high things ahead in this lane, holes, and the wall.
    for (const b of course.bars) {
      if (b.gone || b.hit || Math.abs(laneX(b.lane) - runner.position.x) > 1.1 || b.z1 < z || runner.position.y > 1) continue
      const d = b.z0 - z
      if (b.kind === 'low' && d < v * air * 0.36) { press('jump'); return }
      if (b.kind === 'high' && d < v * 0.24 && !runner.sliding) { press('down'); return }
    }
    if (next?.act === 'wall' && next.z - z < v * 0.2) { press('jump'); return }
    const edge = v * 0.13
    if (course.ground(runner.position.x, z + edge, runner.position.y) === null || (runner.position.y > 2 && (course.ground(runner.position.x, z + edge, runner.position.y) ?? 0) < 1 && next?.act === 'jump')) press('jump')
  }
}
