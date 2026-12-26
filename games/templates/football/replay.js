import { clamp, THREE } from '@ploot/engine'

// The goal once more, slower, from a camera behind the goal line. The last seconds are kept as the numbers of all figures, and the
// same bodies play them again while the match waits for the next kick-off. Pictures only: the match itself does not know about it.

const SECONDS = 4.4, RATE = 30, KEEP = Math.ceil(SECONDS * RATE), ONE = 9
const turned = (a) => Math.atan2(Math.sin(a), Math.cos(a))

export function createReplay(ctx, g) {
  const size = 3 + g.all.length * ONE, tape = new Float32Array(KEEP * size), eye = { from: new THREE.Vector3(), look: new THREE.Vector3(), fov: 40 }, ball = new THREE.Vector3()
  const ghosts = g.figs.map((team) => team.map((f) => ({ side: f.side, i: f.i, x: 0, z: 0, vx: 0, vz: 0, yaw: 0, act: 0, count: 0, b: 0, ready: false, holding: false })))
  const flat = ghosts.flat()
  let n = 0, due = 0, plays = -1, from = 0, until = 0, speed = 1
  const at = (i) => (((i % KEEP) + KEEP) % KEEP) * size
  const write = (p) => { let k = at(n); tape[k++] = p.x; tape[k++] = p.y; tape[k++] = p.z; for (const f of g.all) { tape[k++] = f.x; tape[k++] = f.z; tape[k++] = f.vx; tape[k++] = f.vz; tape[k++] = f.yaw; tape[k++] = f.act; tape[k++] = f.count; tape[k++] = f.b; tape[k++] = (f.ready ? 1 : 0) + (f.holding ? 2 : 0) } n++ }
  const read = (f) => {
    let i = at(Math.floor(f)), j = at(Math.floor(f) + 1); const k = f % 1, mix = (a, b) => a + (b - a) * k
    ball.set(mix(tape[i], tape[j]), mix(tape[i + 1], tape[j + 1]), mix(tape[i + 2], tape[j + 2])); i += 3; j += 3
    for (const o of flat) { o.x = mix(tape[i], tape[j]); o.z = mix(tape[i + 1], tape[j + 1]); o.vx = mix(tape[i + 2], tape[j + 2]) * speed; o.vz = mix(tape[i + 3], tape[j + 3]) * speed; o.yaw = tape[i + 4] + turned(tape[j + 4] - tape[i + 4]) * k; o.act = tape[i + 5]; o.count = tape[i + 6]; o.b = tape[i + 7]; o.ready = (tape[i + 8] & 1) > 0; o.holding = (tape[i + 8] & 2) > 0; i += ONE; j += ONE }
  }
  return {
    ghosts, ball,
    get on() { return plays >= 0 }, get speed() { return speed },
    clear() { n = 0; if (plays >= 0) this.stop() },
    /** Shows how it came to this goal. */
    start(goalSide, seconds) {
      if (n < RATE * 1.2 || ctx.renderer.quality === 0) return
      ctx.hud.wave(ctx.room.together || ctx.input.device === 'touch' ? 'Replay' : ctx.input.device === 'pad' ? 'Replay. A goes on' : 'Replay. Space goes on')
      const long = Math.min(n - 2, KEEP - 2, Math.round(RATE * 2.5)); until = n - 2; from = until - long; plays = 0; speed = long / RATE / seconds
      const s = goalSide ? 1 : -1, x = g.net && g.net.at.x > 0 ? -1 : 1, a = g.arena; eye.from.set(x * (a.GW + 6.2), 2.3, s * (a.HL - 5)); read(from); eye.look.copy(ball); eye.fov = 40; g.people.jump(ghosts)
      eye.from.x = clamp(eye.from.x, -a.HW + 1.5, a.HW - 1.5)
    },
    stop() { plays = -1; speed = 1; g.people.jump(g.figs); g.camera.show = null; g.camera.first = true; ctx.hud.wave(null) },
    /** Every picture, after everything has moved. live: the ball is being played, or has just gone in. */
    frame(dt, live, p) {
      if (live) { due += dt; if (due > 1 / RATE) { due = Math.min(due - 1 / RATE, 0.02); write(p) } }
      if (plays < 0) return
      plays += dt * speed * RATE; read(Math.min(until, from + plays))
      // The eye follows the ball the way a person does: a little late.
      eye.look.lerp(ball, plays < 2 ? 1 : 1 - Math.exp(-dt * 5)); eye.look.y = Math.max(0.7, eye.look.y); const d = eye.from.distanceTo(ball); eye.fov = clamp(430 / (d + 4), 20, 58); g.camera.show = eye
      if (plays > until - from + RATE * 0.3) this.stop()
    },
  }
}
