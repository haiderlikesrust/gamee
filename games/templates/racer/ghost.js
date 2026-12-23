import { angleDelta, clamp, lerp } from '@coinop/engine'
import { buildGhost } from './racers.js'

// Your best lap drives with you as a see-through kart. It lasts while the page is
// open, so the next run starts against it.

const RATE = 1 / 15
let best = null

export const bestLap = () => best?.time ?? null

export function createGhost(ctx, racer) {
  const model = buildGhost(racer, ctx.theme), o = model.object
  let tape = [], t = 0, wait = 0, racing = false
  ctx.scene.add(o); ctx.smooth(o); ctx.run.own({ dispose: () => o.removeFromParent() })
  const now = [0, 0, 0, 0, 0]
  const read = (rec, time) => {
    const f = clamp(time / RATE, 0, rec.length / 5 - 1.001), i = Math.floor(f), q = f - i
    for (let j = 0; j < 5; j++) { const a = rec[i * 5 + j], b = rec[i * 5 + 5 + j]; now[j] = j === 3 ? a + angleDelta(a, b) * q : lerp(a, b, q) }
  }
  return {
    /** Starts a new lap. time is the lap that just ended, null at the start of a race. It is kept when it was the fastest. */
    lap(time) {
      const record = time !== null && (!best || time < best.time)
      if (record && tape.length > 20) best = { time, rec: tape }
      tape = []; t = wait = 0; racing = true
      return record
    },
    stop() { racing = false; o.visible = false },
    update(dt, kart) {
      if (!racing) return
      if ((wait -= dt) <= 0) { wait += RATE; const p = kart.position; tape.push(p.x, p.y, p.z, kart.yaw, kart.steerNow) }
      t += dt
      const show = best !== null && t < best.time
      if (show) {
        read(best.rec, t)
        o.position.set(now[0], now[1], now[2]); o.rotation.y = now[3]
        model.update(dt, { speed: 1, turn: now[4] })
        // Fades out of the way when it sits on top of the player.
        const d = Math.hypot(now[0] - kart.position.x, now[2] - kart.position.z)
        o.visible = d > 2.6 && d < 160
      } else o.visible = false
    },
  }
}
