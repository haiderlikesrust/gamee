import { flatDistance } from '@ploot/engine'
import { COURTS } from './level.js'

// People against each other, with computers on the empty places: until one is left, or
// for points until the time is up. ctx.room does the rest: names, who hits whom, who is
// out, the ring, coming back, the clock and the end. This file is the place for it.
// The same axe, the same roll and the same parry as against the frozen, see player.js.

/** Which court they fight in. The bowl of the golem is wide enough for a ring that closes, the pillars are good to hide behind. */
const PLACE = { ring: COURTS[2], pillars: COURTS[1] }
/** Points for somebody beaten. A computer is worth half of a person. */
const WORTH = 100

export function createDuel(ctx, { works, foes }) {
  const { room, hud, run, num } = ctx, f = room.format, ring = f ? !!f.ring : room.as === 'last'
  room.fill(Math.min(num('duelSeats'), room.most))
  // With many people the bowl is better even without a ring.
  const place = ring || room.seats.length > 6 ? PLACE.ring : PLACE.pillars, [cx, cz] = place.at
  if (ring) room.ground(cx, cz, place.radius - 1.5)
  const around = Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2 + 0.2, r = place.radius * (i % 2 ? 0.74 : 0.6), x = cx + Math.sin(a) * r, z = cz + Math.cos(a) * r; return { at: [x, 0, z], turn: Math.atan2(cx - x, cz - z) } })
  const free = around.filter(({ at: [x, , z] }) => !ctx.physics.sphereContact({ x, y: 0.9, z }, 0.8)), start = room.starts(free.length > 7 ? free : around)
  works.reset(); for (const i of [0, 1, 2]) works.fires(i)

  let beaten = 0, streak = []
  /** A warm heart for whoever comes first. The host says where, so it lies at the same place for all. */
  const heart = room.shared('heart', (at) => ctx.pickups.add({ kind: 'health', at: [at.x, 0, at.z], life: 14, magnet: 2, color: '#ff8a5c', scale: 0.8, onTake: () => { const p = ctx.player; if (p.health >= p.maxHealth) return false; p.heal(num('duelHeart')) } })), hearts = []
  room.on('beaten', (by, who) => {
    if (who.player) hearts.push(who.player.position.clone())
    if (by !== room.me.n || who.side === room.me.side) return
    const { now } = ctx.time
    beaten++; streak = [...streak.filter((t) => now - t < 9), now]
    run.add(WORTH * (who.bot ? 0.5 : 1)); hud.stat('beaten', 'Beaten', beaten)
    ctx.moment('enemy-beaten', who.bot ? 'computer' : 'person')
  })
  hud.stat('beaten', 'Beaten', 0)

  return {
    start, place, ring,
    get beaten() { return beaten },
    update() {
      for (const at of hearts.splice(0)) heart(at)
      for (const m of ctx.mobs.list) if (m.seat && m.data.threat < m.age) m.data.threat = 0
    },
    /** Where to go when nobody is close: into the ring, else to the nearest rival. */
    goal(from, side) {
      const z = room.zone
      if (z && Math.hypot(from.x - z.next.x, from.z - z.next.z) > z.next.r * 0.8) return { x: z.next.x, z: z.next.z }
      return room.seats.filter((s) => s.side !== side && s.player && !s.player.dead && !s.out && !s.gone).map((s) => s.player.position).sort((a, b) => flatDistance(a, from) - flatDistance(b, from))[0] ?? { x: cx, z: cz }
    },
    facts: () => ({ Beaten: beaten }),
  }
}
