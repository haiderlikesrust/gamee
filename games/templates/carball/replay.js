import { clamp, THREE } from '@ploot/engine'

// The goal once more, from a camera beside the net. The last seconds are kept as poses, and shown with copies of the ball and
// the real cars while the match waits for the next kick-off. Pictures only: the match itself does not know about it.

const SECONDS = 4.2, RATE = 30, KEEP = Math.ceil(SECONDS * RATE), SIZE = 8
const P = new THREE.Vector3(), Q = new THREE.Quaternion(), R = new THREE.Quaternion(), S = new THREE.Vector3()

export function createReplay(ctx, g) {
  const things = [g.ball.mesh, ...g.cars.map((c) => c.model.object)], tape = things.map(() => new Float32Array(KEEP * SIZE)), ghost = g.ball.mesh.clone(), eye = { from: new THREE.Vector3(), look: new THREE.Vector3(), fov: 40 }
  ghost.visible = false; ghost.name = 'replay'; ctx.scene.add(ghost); ctx.run.own({ stop() { ghost.removeFromParent() } })
  let n = 0, due = 0, plays = -1, from = 0, until = 0, side = 0, back = []
  const at = (i, k) => (((i % KEEP) + KEEP) % KEEP) * SIZE + k
  const write = () => { things.forEach((o, t) => { const d = tape[t], i = at(n, 0); d[i] = o.position.x; d[i + 1] = o.position.y; d[i + 2] = o.position.z; d[i + 3] = o.quaternion.x; d[i + 4] = o.quaternion.y; d[i + 5] = o.quaternion.z; d[i + 6] = o.quaternion.w; d[i + 7] = t && g.cars[t - 1].burning ? 1 : 0 }); n++ }
  /** Where a thing was at a moment of the tape. */
  const read = (t, f, o) => { const d = tape[t], i = at(Math.floor(f), 0), j = at(Math.floor(f) + 1, 0), k = f % 1; P.fromArray(d, i); S.fromArray(d, j); if (P.distanceToSquared(S) < 60) P.lerp(S, k); Q.fromArray(d, i + 3); R.fromArray(d, j + 3); o.position.copy(P); o.quaternion.copy(Q.slerp(R, k)); return d[i + 7] > 0 }
  return {
    get on() { return plays >= 0 },
    clear() { n = 0; if (plays >= 0) this.stop() },
    /** Shows how it came to this goal. */
    start(goalSide, seconds) {
      if (n < RATE * 1.2) return
      ctx.hud.wave(ctx.room.together ? 'Replay' : `Replay. ${{ pad: 'A', touch: 'Jump' }[ctx.input.device] ?? 'Space'} goes on`)
      const long = Math.min(n - 1, KEEP - 1, Math.round(RATE * 2.7)); until = n - 1; from = until - long; side = goalSide; plays = 0; this.speed = long / RATE / seconds
      const s = side ? 1 : -1, x = g.ball.position.x > 0 ? -1 : 1, a = g.arena; eye.from.set(x * (a.GW + 9), 3.1, s * (a.HL - 5.5)); eye.look.set(0, 2, s * a.HL * 0.6); eye.fov = 40
      back = g.cars.map((c) => c.model.object.visible)
    },
    stop() { plays = -1; ghost.visible = false; g.cars.forEach((c, i) => { c.model.object.visible = back[i] ?? true; c.pose() }); if (g.player.camera) { g.player.camera.show = null; g.player.camera.first = true } ctx.hud.wave(null) },
    /** Every picture, after everything has moved. live: the ball is being played. */
    frame(dt, live) {
      if (live) { due += dt; if (due > 1 / RATE) { due = Math.min(due - 1 / RATE, 0.02); write() } }
      if (plays < 0) return
      plays += dt * this.speed * RATE; const f = Math.min(until, from + plays)
      ghost.visible = true; read(0, f, ghost); things.forEach((o, t) => { if (t) { const hot = read(t, f, o), c = g.cars[t - 1]; o.visible = o.position.y > -5; c.gear.flames.forEach((x) => { x.visible = hot }); if (hot) c.gear.flames[0].scale.z = c.gear.flames[2].scale.z = 1.5 + Math.random() * 0.5 } })
      // The camera follows the ball the way a person does: a little late.
      const k = 1 - Math.exp(-dt * 5.5); eye.look.lerp(ghost.position, plays < 2 ? 1 : k); const d = eye.from.distanceTo(ghost.position); eye.fov = clamp(1500 / (d + 14), 20, 56)
      g.player.camera.show = eye
      if (plays > until - from + RATE * 0.35) this.stop()
    },
  }
}
