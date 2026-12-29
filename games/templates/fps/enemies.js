import { STYLES, fighter, fighterOf, gun, mindOf, person, prepareBodies, prepareSquad, way } from '@ploot/engine'

// Everybody who shoots back. One line per kind. How they think is the job of
// fighter() in the engine: cover, bursts, going around, holding down, throwing
// grenades, falling back, shouting. These numbers decide how good they are at it.

/**
 * health, damage and skill are multiplied by the params of the same name, points is for the score.
 * side(men) dresses one kind differently from the men around him: desert, urban, winter, night.
 * person: { style: 'leather' } is a man in plain clothes who fights just as well, {} mixes all clothes.
 * An enemy that is no soldier has `body(seed)` and `think(m, damage)` in place of role and gun.
 */
export const ENEMIES = {
  rifleman: { role: 'rifleman', gun: 'rifle', health: 90, damage: 5.5, skill: 1, points: 100, grenades: 1 },
  runner: { role: 'scout', gun: 'smg', health: 70, damage: 4, skill: 0.95, points: 110, speed: 6, range: 12 },
  breacher: { role: 'rifleman', gun: 'shotgun', health: 100, damage: 4.5, skill: 1, points: 120, range: 8 },
  gunner: { role: 'heavy', gun: 'lmg', health: 130, damage: 4.5, skill: 0.9, points: 150, speed: 4.2 },
  grenadier: { role: 'officer', gun: 'rifle', health: 90, damage: 5.5, skill: 0.95, points: 140, grenades: 4 },
  marksman: { role: 'marksman', gun: 'marksman', health: 70, damage: 16, skill: 1.35, points: 200, window: true },
  heavy: { role: 'heavy', gun: 'lmg', damage: 4, skill: 0.85, points: 900, speed: 2.5, armour: true, march: true, range: 10, height: 2.04, side: (men) => (men === 'night' ? 'desert' : 'night'), boss: 'Armoured gunner' },
}
export const KINDS = Object.keys(ENEMIES)

/** Makes the bodies and guns once, so nobody causes a hitch when he walks in. */
export function prepareEnemies(ctx, sides) {
  const men = KINDS.map((k) => ENEMIES[k]).filter((e) => e.gun && !e.person), plain = KINDS.map((k) => ENEMIES[k]).filter((e) => e.gun && e.person), own = KINDS.map((k) => ENEMIES[k]).filter((e) => e.body)
  for (const side of new Set([...sides, ...men.flatMap((e) => (e.side ? sides.map(e.side) : []))])) prepareSquad(ctx, { side, roles: men.map((e) => e.role), guns: men.map((e) => e.gun) })
  prepareBodies(ctx, [...own.map((e) => e.body(1)), ...plain.flatMap((e) => (e.person.style ? [e.person.style] : STYLES).map((style) => person({ ...e.person, style, seed: 1 }).hold(gun(e.gun))))])
}

/** place: cover, posts and named as buildPlace gives them, from and zones as in missions.js and place.js. on.fall(mob, hit), on.armour(mob), on.come(mob) for a man of a stage. hit.crit is a head shot, hit.cause says 'grenade' or 'strike'. */
export function createEnemies(ctx, place, on) {
  const { num, rng } = ctx, used = new Set(); let seed = rng.int(1, 9000), side = 'desert', hard = 0
  // Thumbs aim slower than a mouse.
  const fair = ctx.input.touch ? 0.7 : 1
  mindOf(ctx).pace = 1 / num('enemyPace')

  // Only windows a man can leave again, and where the player can go and get him.
  const paths = way(ctx), V = ctx.player.position.clone(); for (let i = 0; i < 3; i++) paths.aim(ctx.player.position, 1)
  const windows = place.posts.filter((p) => p.at[1] > 2 && paths.reaches(V.set(...p.at)))
  /** Window of a house on the way to the goal that looks at the player, not too close and not taken. */
  const window = (at, goal, z) => {
    const gx = goal[0] - at[0], gz = goal[1] - at[1]
    const list = windows.filter((p) => { const dx = at[0] - p.at[0], dz = at[1] - p.at[2], d = Math.hypot(dx, dz); return d > 12 && d < 55 && (!z || (p.at[0] > z[0] - 1 && p.at[0] < z[2] + 1 && p.at[2] > z[1] && p.at[2] < z[3])) && !used.has(p) && -dx * gx - dz * gz > 0 && Math.sin(p.turn) * dx + Math.cos(p.turn) * dz > d * 0.55 })
    const p = list.length ? rng.pick(list) : null
    if (p) used.add(p)
    return p
  }
  /** kind from ENEMIES, at [x, y, z], more goes to fighter(). */
  function spawn(kind, at, extra = {}) {
    const { goal, ...more } = extra, e = ENEMIES[kind] ?? ENEMIES.rifleman, p = ctx.player
    const post = e.window && p && !more.post ? window([p.position.x, p.position.z], goal ?? [at[0], at[2]], more.zone) : null
    return make(kind, at, more, p ? Math.atan2(p.position.x - at[0], p.position.z - at[2]) : 0, post)
  }
  /** Makes him. With others this runs on every screen with the same dice, so nothing in here may ask where this player stands. */
  const build = (kind, at, extra, yaw, post) => {
    const { ease = 1, op, ...more } = extra, e = ENEMIES[kind] ?? ENEMIES.rifleman, tough = num('enemyHealth') * (1 + hard * num('roundHarder'))
    const health = (e.health ?? num('heavyHealth')) * tough, damage = e.damage * num('enemyDamage') * ease * (1 + hard * num('roundHarder') * 0.6)
    const m = e.body ? ctx.mobs.add({ kind: 'enemy', body: e.body((seed += 7)), at, yaw: more.yaw, health, speed: e.speed ?? 3, headshot: 1, onDeath: on.fall, think: (mob) => mob.target && e.think(mob, damage) }) : fighter(ctx, {
      ...(post ? { at: post.at, post, patience: 10 } : { at }), side: e.side?.(side) ?? side, role: e.role, person: e.person && { ...e.person, seed: seed + 7 }, gun: e.gun, seed: (seed += 7), speed: e.speed, range: e.range, march: e.march, height: e.height, cover: place.cover, yaw,
      health, armour: e.armour && num('heavyArmour') * tough, damage, skill: Math.min(1, num('enemySkill') * fair * ease * e.skill * (1 + hard * num('roundHarder') * 0.5)),
      grenades: rng.chance(num('grenadeChance') * (e.grenades ?? 0)) ? Math.max(1, e.grenades - 1) : 0, onDeath: on.fall, onArmour: on.armour, ...more,
    })
    m.data.kind = kind; m.data.points = e.points; m.data.boss = e.boss
    if (op) on.come?.(m)
    return m
  }
  const { room } = ctx, tell = room.together && room.shared('man', build)
  const plain = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))
  const make = tell ? (kind, at, extra, yaw, post) => tell(kind, at, plain(extra), yaw, post && { at: post.at, turn: post.turn }) : build
  const floor = (x, z, y = 1.4) => Math.max(0, ctx.physics.groundAt(x, z, y))
  return {
    spawn, boss: (who) => !!ENEMIES[who]?.boss,
    /** Side and strength of the men that come from now on. */
    of(mission) { side = mission.side ?? 'desert'; hard = mission.hard ?? 0; used.clear() },
    /** They run away and are gone once nobody looks. */
    fallBack(men) { const p = ctx.player.position, far = Object.values(place.from).flat(); for (const m of men) { if (m.dead) continue; const [x, z] = far.filter((q) => Math.hypot(q[0] - p.x, q[1] - p.z) > 18).reduce((a, b) => (Math.hypot(a[0] - m.position.x, a[1] - m.position.z) < Math.hypot(b[0] - m.position.x, b[1] - m.position.z) ? a : b)); fighterOf(ctx, m)?.leave({ x, y: floor(x, z), z }) } },
    /** Turns a group of a mission into calls that make one man each. */
    group(g, stage) {
      const zone = Array.isArray(stage.zone) ? stage.zone : place.zones[stage.zone], op = room.together || undefined, extra = Math.round(g.who.length * (num('enemyCount') * (stage.count ?? 1) - 1)), who = [...g.who]
      for (let i = 0; i < extra; i++) who.push(rng.pick(['rifleman', 'runner', 'breacher']))
      if (extra < 0) for (let i = 0; i > extra && who.length > 1; i--) who.splice(who.findIndex((k) => !ENEMIES[k].boss), 1)
      if (g.rooms !== undefined) {
        const h = place.named[stage.house], low = h.at[1] + g.rooms * 3 - 0.6, rooms = rng.shuffle(h.rooms.filter((r) => r.at[1] > low && r.at[1] < low + 2))
        return who.map((k, i) => () => { const r = rooms[i % rooms.length], p = h.doors[0]?.at ?? h.at, turn = Math.atan2(p[0] - r.at[0], p[2] - r.at[2]); return spawn(k, r.at, { op, ease: stage.ease, post: { at: r.at, turn }, yaw: turn, calm: 11, patience: 5 + i * 3 }) })
      }
      const list = g.at ?? place.from[g.from]
      return who.map((k, i) => () => {
        const [x, z] = list[i % list.length], lap = Math.floor(i / list.length)
        return spawn(k, [x + lap * 0.9, floor(x, z), z + lap * 0.7], { op, zone, ease: stage.ease, goal: stage.at, calm: g.calm, yaw: g.turn, beat: g.beat?.map(([a, b]) => ({ at: [a, floor(a, b), b] })) })
      })
    },
  }
}
