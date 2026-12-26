import { clamp, flatDistance, THREE } from '@ploot/engine'
import { COURTS, GATES } from './level.js'
import { beside } from './others.js'

// The run: fight in a court, the gate sinks, walk on, fight again. After the
// golem the stone ring opens and leads into the next, harder winter.
// With others it is the same way. The host says when the next step comes, and every
// screen takes it: court, pack, spawn, clear, travel. So all have the same enemies,
// somebody who comes late gets the steps told again, and another host just goes on.

/** What comes in each court, pack after pack. The next pack climbs out when the last one is gone. many: how many fight, more than one only with others. */
export function planCourt(ctx, court, winter, many = 1) {
  const first = ctx.num('firstPack'), more = Math.round((winter - 1) * ctx.num('packGrowth'))
  if (many > 1) return crowd(first, more, court, winter, many)
  if (court === 0) return [{ husk: first + more }, { husk: Math.max(1, first - 1 + more), bearer: winter }]
  if (court === 1) return [{ husk: first + more, bearer: 1 }, { bearer: 2 + more, husk: 2 }, { beast: 1, husk: more }]
  return [{ golem: 1 }]
}

/** The same courts for more people: more small ones, a shield more for every second one, and the big ones hold out longer. */
function crowd(first, more, court, winter, many) {
  const husks = (k) => Math.round((k + more) * (1 + 0.5 * (many - 1))), shields = Math.floor(many / 2)
  if (court === 0) return [{ husk: husks(first) }, { husk: husks(Math.max(1, first - 1)), bearer: winter + shields }]
  if (court === 1) return [{ husk: husks(first), bearer: 1 + shields }, { bearer: 2 + shields + more, husk: husks(1) }, { beast: 1, husk: husks(1) }]
  return [{ golem: 1 }]
}
/** "Survive n waves": all in one court, each wave a little larger. Shields come from the third on, and every fourth brings a beast. */
export function planWaves(ctx, n, many = 1) {
  const first = ctx.num('firstPack')
  return Array.from({ length: n }, (_, i) => ({ husk: Math.round(Math.min(first + i * 0.7, first + 6) * (0.7 + 0.35 * (many - 1))), ...(i > 1 && { bearer: Math.min(1 + Math.floor((i - 2) / 3), 1 + many) }), ...(i % 4 === 3 && { beast: 1 }) }))
}
/** So many times as tough with so many people. Small ones stay small, because beating them is the fun of it. */
const tougher = { husk: () => 1, bearer: (many) => 1 + 0.15 * (many - 1), beast: (many) => 1 + 0.6 * (many - 1), golem: (many) => 1 + 0.55 * (many - 1) }

export function createQuest(ctx, { works, foes, hero, onCourt, onWinter, onWin }) {
  const { hud, mobs, rng, audio, time, room } = ctx, band = room.together, goal = band ? room.format?.goal : null, waves = goal?.is === 'waves' ? goal.n : 0, raid = goal?.is === 'boss', p = hero.p, at = new THREE.Vector3()
  let winter = 1, court = 0, phase = 'fight', packs = [], pack = -1, queue = [], total = 0, wait = 0, golem = null, many = 1, asked = 0, first = 0

  /** Everybody who can fight, computers too. Alone it is the player. */
  const folk = () => (band ? room.seats.filter((s) => s.player && !s.gone).map((s) => s.player) : [p]), standing = () => folk().filter((q) => !q.dead)
  /** A step of the way: alone it happens at once, with others the host calls it and it runs on every screen. One step at a time. */
  const step = (name, fn) => {
    if (!band) return fn
    const go = room.shared(name, (...a) => { asked = 0; fn(...a) })
    return (...a) => { if (!room.host || asked > 0) return; asked = 2; go(...a) }
  }

  const title = () => (waves ? `Wave ${Math.max(1, pack + 1)} of ${waves}` : raid ? COURTS[court].name : ctx.num('winters') > 1 ? `Winter ${winter}, ${COURTS[court].name}` : COURTS[court].name)
  const begin = (n, people = 1) => {
    many = people; first = 0
    court = n; phase = 'fight'; packs = waves ? planWaves(ctx, waves, many) : planCourt(ctx, n, winter, many); pack = -1; queue = []; wait = n === 0 && winter === 1 ? 0.5 : 1.2
    if (n > 0) works.gate(n - 1, false)
    if (n === 2) { golem ??= sleeper(); wait = 1e9; time.after(0.8, () => { if (!golem.dead) golem.data.golem.wake() }) }
    if (band && n === 0 && winter === 1) hud.banner(COURTS[0].name, 'Stay together. Whoever falls can be helped up', 3)
    if (waves) hud.banner('Hold out', `${waves} waves. Help up whoever falls`, 3)
    else if (n || winter > 1) hud.banner(COURTS[n].name, n === 1 ? 'Something hunts between the pillars' : n === 2 ? 'It has been asleep for a very long time' : `Winter ${winter}`, 2.4)
    audio.play('wave', { volume: 0.7 }); audio.intensity(n === 2 ? 1 : 0.6 + n * 0.15)
  }
  /** It sleeps in plain sight behind the second gate. */
  const sleeper = () => { foes.spawn('golem', [COURTS[2].at[0], 0, COURTS[2].at[1]], tougher.golem(many) * (raid ? 1.4 : 1)); return mobs.list.findLast((m) => m.kind === 'golem') }
  const nextPack = () => {
    pack++; const list = packs[pack]
    if (waves) {
      // Every fourth wave they come back harder. In between everybody gets his breath.
      foes.setWinter(1 + Math.floor(pack / 3)); audio.play('wave', { volume: 0.7 })
      if (pack) { hud.banner(pack === waves - 1 ? 'The last wave' : `Wave ${pack + 1}`, '', 1.8); if (!p.dead) p.heal(p.maxHealth * 0.25) }
    }
    queue = rng.shuffle(Object.entries(list).flatMap(([kind, count]) => Array(Math.max(0, Math.round(count))).fill(kind))); if (list.beast) queue.sort((a) => (a === 'beast' ? -1 : 1)); total = queue.length; wait = 0
  }
  /** The next one of the pack climbs out. */
  const come = (kind, at) => { queue.shift(); foes.spawn(kind, at, band ? tougher[kind](many) : 1); wait = band ? 0.18 : 0.28 }
  /** A free spot in this court, in view for the first pack. With others near one of them. */
  const spot = (kind) => {
    const c = COURTS[court], p = band ? rng.pick(standing().length ? standing() : folk()) : hero.p
    if (kind === 'beast') return [c.at[0] + rng.range(-3, 3), 0, Math.min(c.at[1] + c.radius - 4, p.position.z + 9)]
    for (let i = 0; i < 40; i++) {
      const a = i < 24 ? p.yaw + rng.range(-1, 1) : rng.range(0, 6.28), d = rng.range(4.6, 9), x = p.position.x + Math.sin(a) * d, z = p.position.z + Math.cos(a) * d
      at.set(x, 0.9, z)
      if (Math.hypot(x - c.at[0], z - c.at[1]) < c.radius - 2.6 && !ctx.physics.sphereContact(at, 0.6) && mobs.list.every((m) => m.dead || flatDistance(m.position, at) > 1.6)) return [x, 0, z]
    }
    return [c.at[0], 0, c.at[1]]
  }
  const clear = () => {
    works.fires(court); onCourt(court, winter, waves ? 'The last wave is over' : undefined); audio.play('win', { volume: 0.7 }); audio.intensity(0.25)
    if (waves) { phase = 'won'; wait = 0; return }
    if (court === 2) {
      if (raid || winter >= ctx.num('winters')) { phase = 'won'; wait = 0; if (!band) time.after(3.2, () => onWin()); return }
      phase = 'ring'; time.after(2, () => { works.openRing(); hud.banner('The ring is open', 'Walk through into the next winter', 3) }); return
    }
    phase = 'walk'; works.gate(court, true); hud.banner('The way is open', '', 2)
    if (court === 1) golem = sleeper()
  }
  const travel = () => {
    winter++; golem = null; foes.setWinter(winter); works.reset(); for (const m of [...mobs.list]) m.remove()
    ctx.fx.tint('#ffffff', 1, 1.2); audio.play('powerup'); if (!band) hero.place([0, 0, -6.5]); else if (!p.dead) hero.place(beside([0, 0, -6.5], room.me.n)); if (!p.dead) p.heal(p.maxHealth * 0.5); onWinter(winter); begin(0, many)
  }

  // ---- The steps ------------------------------------------------------------------

  const steps = { begin: step('court', begin), pack: step('pack', nextPack), come: step('come', come), clear: step('clear', clear), travel: step('travel', travel) }
  const people = () => clamp(room.seats.filter((s) => !s.gone).length, 1, 4)
  /** Past the gate of the next court. */
  const inside = (q, next) => q.position.z > next.at[1] - next.radius + 3.6
  /** The gate closes behind all who can walk. The first one inside waits for the others for a while, and who is still outside then is brought in. */
  const gathered = (next, dt) => { const all = standing(), here = all.filter((q) => inside(q, next)).length; if (here) first += dt; return here > 0 && (here === all.length || first > 9) }
  /** Whether somebody stands behind a closed gate: he came late, got up again where the others have left, or was too slow. */
  const lost = (q, c) => !q.dead && (q.position.z < c.at[1] - c.radius - (phase === 'fight' ? 0.5 : 3) || (phase === 'fight' && q.position.z > c.at[1] + c.radius + 0.5))
  /** He is brought to the others. Everybody sees to himself, and the host to the computers. */
  const fetch = () => {
    const c = COURTS[court]
    if (time.now < 0.2) return
    for (const s of room.seats) {
      const q = s.player
      if (!q || !(s.me || (s.bot && room.host)) || !lost(q, c)) continue
      const near = standing().find((o) => o !== q && !lost(o, c))?.position ?? { x: 0, z: c.at[1] - c.radius + 6 }, at = beside([clamp(near.x, -4, 4), 0, clamp(near.z - 1, c.at[1] - c.radius + 4.5, c.at[1] + c.radius - 4)], s.n)
      if (s.me) hero.place(at); else q.teleport(at)
      q.safe = Math.max(q.safe, 1.5)
    }
  }

  works.reset(); foes.setWinter(1)
  // startArena skips ahead, for testing the later courts.
  const from = waves ? 1 : raid ? 2 : Math.min(3, Math.max(1, Math.round(ctx.num('startArena')))) - 1
  for (let i = 0; i < from; i++) { works.fires(i); works.gate(i, !waves, true) }
  if (from) hero.place(band ? beside([0, 0, COURTS[from].at[1] - COURTS[from].radius + 5.5], room.me.n) : [0, 0, COURTS[from].at[1] - COURTS[from].radius + 4.5])
  // With others the host begins, because only he knows how many are here.
  if (band) phase = 'start'; else begin(from)

  return {
    get winter() { return winter }, get court() { return court }, get phase() { return phase }, get golem() { return golem && !golem.dead && !golem.data.asleep ? golem : null },
    /** Where to walk when nobody is left. */
    goal() { return phase === 'walk' ? { x: 0, z: p.position.z < GATES[court][1] - 5 && Math.abs(p.position.x) > 2 ? GATES[court][1] - 5 : COURTS[court + 1].at[1] - 6 } : phase === 'ring' ? works.ringAt : COURTS[court] && { x: 0, z: COURTS[court].at[1] } },
    update(dt) {
      wait -= dt; asked -= dt
      if (band) fetch()
      if (phase === 'start') { steps.begin(from, people()); return }
      if (phase === 'fight') {
        const alive = mobs.count()
        if (!room.host) { /* It waits for the word of the host. */ }
        else if (queue.length && wait <= 0 && alive < 7 + 2 * many) steps.come(queue[0], spot(queue[0])); else if (!queue.length && !alive && wait <= 0) { if (pack + 1 < packs.length) { if (pack >= 0 && wait > (waves ? -3 : -0.9)) return; steps.pack() } else if (pack >= 0) steps.clear() }
        // The golem starts its own fight. It counts as the only pack.
        if (court === 2 && golem?.dead && phase === 'fight') { wait = 0; pack = 0; steps.clear() }
        const size = packs.length || 1, done = pack < 0 ? 0 : (pack + (total ? 1 - Math.min(total, queue.length + alive) / total : 0)) / size
        hud.wave(title(), court === 2 ? 1 - (golem ? golem.health / golem.maxHealth : 1) : done)
      } else {
        hud.wave(title(), 1)
        if (phase === 'walk') { const [x, z] = GATES[court]; hud.marker('way', at.set(x, 3, z), { label: 'Go on', color: ctx.theme.accent }); const next = COURTS[court + 1]; if (band ? room.host && gathered(next, dt) : inside(p, next)) steps.begin(court + 1, people()) }
        if (phase === 'ring') { hud.marker('way', at.copy(works.ringAt).setY(4), { label: 'Next winter', color: ctx.theme.accent }); if (time.now > 0 && (band ? standing() : [p]).some((q) => flatDistance(q.position, works.ringAt) < 2.6)) steps.travel() }
        // With others only the host can end it, and not while he lies on the ground.
        if (phase === 'won' && band && wait < (room.host ? -3.4 : -3)) { wait = 0; onWin(waves ? `You held out for ${waves} waves` : raid ? 'The golem has fallen' : undefined) }
      }
    },
  }
}
