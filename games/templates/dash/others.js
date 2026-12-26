import { angleDelta, clamp, damp, Rng, THREE, toColor } from '@ploot/engine'
import { buildRunner, JACKETS } from './body.js'
import { createCourse } from './course.js'
import { createJet } from './gear.js'
import { LANE, LANES, laneX, WALL_IN } from './lanes.js'
import { Mover } from './poses.js'

// The others in a match: how they look, and how a computer runs along. The engine says where they are.

/** What a runner says to the other screens about his body. The engine carries these numbers, see room.hands. 1 is how everybody starts. */
export const POSE = { jet: 0, run: 1, wall: 2, still: 3 }
/** With POSE.still: held by the drone, or happy behind the goal. */
export const STILL = { caught: 0, happy: 1 }

// ---- Figures ---------------------------------------------------------------------------

const built = []
/** The jacket of a seat: its colour, a little darker than on a card, so it fits the night, and its trim shines in it. */
export function jacketOf(seat) {
  const n = JACKETS.length, own = JACKETS[((Math.round(seat.look('skin')) % n) + n) % n]
  return { ...own, jacket: `#${toColor(seat.color).multiplyScalar(0.62).getHexString()}`, trim: seat.color }
}
/** Bodies are made once and used again in the next match. Never one for two: everybody on a side has the same jacket. */
function bodyFor(seat) {
  const look = jacketOf(seat), key = `${look.jacket} ${look.legs} ${look.pack}`
  let b = built.find((x) => x.key === key && !x.worn)
  if (!b) built.push((b = Object.assign(buildRunner(look), { key })))
  b.worn = true
  return b
}

/** A runner in the colour of his seat. mine(): the runner of this screen, or null. */
export function figure(ctx, seat, mine) {
  const f = bodyFor(seat), jet = (f.jet ??= createJet(f.bones.chest)), mover = new Mover(f), o = f.object, told = [], none = () => {}
  let pose = null, turn = 0, roll = 0, side = 0, falls = null, vx = 0, vz = 0
  mover.go('stand'); mover.update(0); jet.show(0)
  // Two in one lane do not run in each other. Everybody else is a little beside the middle of his lane.
  const beside = [0.62, -0.62, 0.34, -0.34][(seat.n - ctx.room.me.n + ctx.room.most) % 4]
  const body = {
    object: o, crouch: 0, grounded: true, rise: 0, aimPitch: 0, play: none, stop: none, flash: none, hold: none, attack: none, die: none,
    move(x, z) { vx = x; vz = z },
    update(dt) {
      const p = seat.player, own = mine(), { camera, time, room } = ctx
      if (!p?.pose || !own) { o.visible = false; return }
      // He is shown where he was a moment ago, so what his body does waits for that moment as well.
      const { raise, slide, act, acts } = p.pose, last = told.at(-1), late = room.mine(seat) ? 0 : room.lateOf(seat)
      if (!last || last.raise !== raise || last.slide !== slide || last.act !== act || last.acts !== acts) told.push({ t: time.now + late, raise, slide, act, acts })
      while (told.length > 1 && told[1].t <= time.now) told.shift()
      if (told[0].t <= time.now) pose = told[0]
      // Behind the view and where this screen has no course nobody is seen.
      const ahead = p.position.z - camera.position.z
      o.visible = ahead > 0.4 && ahead < 160 && !(p.dead && p.position.y < -3); if (!o.visible) return
      if (pose && falls !== null && falls !== pose.acts) mover.trip = 0.62
      falls = pose?.acts ?? falls
      const lane = Math.round(clamp(-p.position.x / LANE, -1, 1)), wall = pose?.raise === POSE.wall ? lane : 0, still = p.dead || pose?.raise === POSE.still, up = body.rise, happy = still && !p.dead && pose.act === STILL.happy
      mover.go(happy ? 'cheer' : still ? 'caught' : pose?.raise === POSE.jet ? 'jet' : pose?.slide ? 'slide' : wall || body.grounded ? (vz > 0.8 ? 'run' : 'ready') : up > 0 ? 'rise' : 'fall')
      side = damp(side, wall || still ? 0 : beside, 6, dt)
      const lean = clamp(vx / 16, -1, 1)
      roll = damp(roll, wall ? -wall * 0.72 : -lean * 0.2, 14, dt); turn = damp(turn, still ? 2.6 : lean * 0.3 + wall * 0.12, still ? 6 : 14, dt)
      mover.update(dt, vz, clamp((vz - 9) / 15), mover.name === 'slide' ? 24 : 14)
      jet.show(pose?.raise === POSE.jet ? 1 : 0)
      o.position.x += side; o.rotation.set(0, turn, roll, 'YXZ')
    },
    dispose() { o.removeFromParent(); f.worn = false },
  }
  return body
}

/** Everybody has a place of his own behind the goal. */
export const podium = (end, seat) => ({ x: ((seat.n % 4) - 1.5) * 1.9, z: end.z + 27 + (Math.floor(seat.n / 4) % 2) * 2.4 })

// ---- Computers ----------------------------------------------------------------------------

/**
 * Moves one computer along the safe way of the course, like a person who sees it coming: it changes lanes, jumps, slides and
 * runs along walls, and now and then it stumbles. It has a plain course of its own, so another browser can go on with it.
 *   lay(way)            a plain course that writes the safe way into that list, or null as long as there is none
 *   rules.skill(seat)   0 to 1, rules.slips(seat) how often a move goes wrong, rules.hurry(me) how much faster it is now
 *   rules.trips(me)     a mistake, true: the drone has it. rules.step(me, dt) after every step
 */
export function mind(ctx, me, lay, rules) {
  const { seat, position: p, velocity: v } = me, n = ctx.num, way = []
  let c = null, rng = null, lane = 0, pace = 1, held = 0, jump = false, slide = 0, seen = null, ahead = 0, t = 0
  const trip = (much) => { pace = Math.min(pace, much); me.pose.acts = (me.pose.acts + 1) & 7; if (rules.trips(me)) { held = 2.4; pace = 0.5 } }
  return {
    step(dt) {
      if (!c) {
        if (!(c = lay(way))) return
        rng = new Rng(seat.n * 6151 + ctx.room.match * 17 + 5); lane = Math.round(clamp(-p.x / LANE, -1, 1)); c.step(p.z)
      }
      t += dt; ahead -= dt
      if (ahead <= 0) { ahead = 0.4; while (!c.end && c.z < p.z + 120) c.step(p.z); c.step(p.z) }
      const { end } = c, x = p.x, z = p.z
      if (end && z > end.z) {
        // Through the goal: out of the way of the next one, and glad.
        const at = podium(end, seat), speed = clamp((at.z - z) * 1.5, 0, 17)
        p.z += speed * dt; p.x = damp(p.x, at.x, 3, dt); p.y = Math.max(0, p.y - 8 * dt); me.grounded = true
        me.pose.raise = speed < 1 ? POSE.still : POSE.run; me.pose.act = STILL.happy; me.pose.slide = 0
      } else if (held > 0) {
        held -= dt; me.pose.raise = POSE.still; me.pose.act = STILL.caught; me.pose.slide = 0; p.y = Math.max(0, p.y - 6 * dt)
      } else {
        pace = damp(pace, 1, 1.9, dt)
        const speed = c.speedAt(z) * (0.93 + rules.skill(seat) * 0.08) * pace * rules.hurry(me) * Math.min(1, 0.35 + t * 0.9), air = c.airAt(z), g = (8 * n('jumpHeight')) / air ** 2
        p.z += speed * dt
        const next = way.find((w) => w.z > p.z)
        // As late as it can be, because something long may still stand in that lane.
        if (next && next.z - p.z < speed * 0.62 && lane !== next.lane && !jump) lane += Math.sign(next.lane - lane)
        if (next && next !== seen && next.z - p.z < speed * 0.3) { seen = next; if (rng.chance(rules.slips(seat))) trip(next.act === 'jump' ? 0.5 : 0.7); if (next.act === 'slide') slide = n('slideSeconds') }
        const wall = c.wallAt(lane, p.z + 1), floor = c.ground(p.x, p.z, p.y)
        if (wall && !jump && p.z > wall.z0 + 3 && p.z < wall.z1 - 1.5 && next?.lane === lane) { p.y = damp(p.y, n('wallHeight'), 10, dt); v.y = 0; me.pose.raise = POSE.wall; me.grounded = false } else {
          me.pose.raise = POSE.run
          if (!jump && next?.act === 'jump' && next.lane === lane && next.z - p.z < speed * air * 0.5) { jump = true; v.y = (4 * n('jumpHeight')) / air; slide = 0 }
          if (jump || floor === null || p.y > floor + 0.05) {
            v.y -= g * dt; const y = p.y + v.y * dt, under = c.ground(p.x, p.z, p.y + 0.02)
            // Over a hole with no jump left it stays up: it is only shown, and nobody loses anything by it.
            if (v.y <= 0 && (under !== null ? y <= under : y < 0)) { p.y = under ?? 0; v.y = 0; jump = false } else p.y = y
          } else { p.y = floor; v.y = 0 }
          me.grounded = !jump && v.y === 0
        }
        slide = Math.max(0, slide - dt); me.pose.slide = slide > 0 && me.grounded ? 1 : 0
        p.x = damp(p.x, laneX(lane) - (me.pose.raise === POSE.wall ? lane * WALL_IN : 0), n('laneSnap') * 0.8, dt)
      }
      v.x = (p.x - x) / dt; v.z = (p.z - z) / dt; me.yaw += angleDelta(me.yaw, 0) * 0.2
      rules.step(me, dt)
    },
  }
}
