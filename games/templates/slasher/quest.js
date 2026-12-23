import { flatDistance, THREE } from '@coinop/engine'
import { COURTS, GATES } from './level.js'

// The run: fight in a court, the gate sinks, walk on, fight again. After the
// golem the stone ring opens and leads into the next, harder winter.

/** What comes in each court, pack after pack. The next pack climbs out when the last one is gone. */
export function planCourt(ctx, court, winter) {
  const first = ctx.num('firstPack'), more = Math.round((winter - 1) * ctx.num('packGrowth'))
  if (court === 0) return [{ husk: first + more }, { husk: Math.max(1, first - 1 + more), bearer: winter }]
  if (court === 1) return [{ husk: first + more, bearer: 1 }, { bearer: 2 + more, husk: 2 }, { beast: 1, husk: more }]
  return [{ golem: 1 }]
}

export function createQuest(ctx, { works, foes, hero, onCourt, onWinter, onWin }) {
  const { hud, mobs, rng, audio, time } = ctx, p = hero.p, at = new THREE.Vector3()
  let winter = 1, court = 0, phase = 'fight', packs = [], pack = -1, queue = [], total = 0, wait = 0, golem = null

  const title = () => (ctx.num('winters') > 1 ? `Winter ${winter}, ${COURTS[court].name}` : COURTS[court].name)
  const begin = (n) => {
    court = n; phase = 'fight'; packs = planCourt(ctx, n, winter); pack = -1; queue = []; wait = n === 0 && winter === 1 ? 0.5 : 1.2
    if (n > 0) works.gate(n - 1, false)
    if (n === 2) { golem ??= foes.spawn('golem', [COURTS[2].at[0], 0, COURTS[2].at[1]]); wait = 1e9; time.after(0.8, () => { if (!golem.dead) golem.data.golem.wake() }) }
    if (n || winter > 1) hud.banner(COURTS[n].name, n === 1 ? 'Something hunts between the pillars' : n === 2 ? 'It has been asleep for a very long time' : `Winter ${winter}`, 2.4)
    audio.play('wave', { volume: 0.7 }); audio.intensity(n === 2 ? 1 : 0.6 + n * 0.15)
  }
  const nextPack = () => { pack++; const list = packs[pack]; queue = rng.shuffle(Object.entries(list).flatMap(([kind, count]) => Array(Math.max(0, Math.round(count))).fill(kind))); if (list.beast) queue.sort((a) => (a === 'beast' ? -1 : 1)); total = queue.length; wait = 0 }
  /** A free spot in this court, in view for the first pack. */
  const spot = (kind) => {
    const c = COURTS[court]
    if (kind === 'beast') return [c.at[0] + rng.range(-3, 3), 0, Math.min(c.at[1] + c.radius - 4, p.position.z + 9)]
    for (let i = 0; i < 40; i++) {
      const a = i < 24 ? p.yaw + rng.range(-1, 1) : rng.range(0, 6.28), d = rng.range(4.6, 9), x = p.position.x + Math.sin(a) * d, z = p.position.z + Math.cos(a) * d
      at.set(x, 0.9, z)
      if (Math.hypot(x - c.at[0], z - c.at[1]) < c.radius - 2.6 && !ctx.physics.sphereContact(at, 0.6) && mobs.list.every((m) => m.dead || flatDistance(m.position, at) > 1.6)) return [x, 0, z]
    }
    return [c.at[0], 0, c.at[1]]
  }
  const clear = () => {
    works.fires(court); onCourt(court, winter); audio.play('win', { volume: 0.7 }); audio.intensity(0.25)
    if (court === 2) {
      if (winter >= ctx.num('winters')) { phase = 'won'; time.after(3.2, () => onWin()); return }
      phase = 'ring'; time.after(2, () => { works.openRing(); hud.banner('The ring is open', 'Walk through into the next winter', 3) }); return
    }
    phase = 'walk'; works.gate(court, true); hud.banner('The way is open', '', 2)
    // It sleeps in plain sight behind the second gate.
    if (court === 1) golem = foes.spawn('golem', [COURTS[2].at[0], 0, COURTS[2].at[1]])
  }
  const travel = () => {
    winter++; golem = null; foes.setWinter(winter); works.reset(); for (const m of [...mobs.list]) m.remove()
    ctx.fx.tint('#ffffff', 1, 1.2); audio.play('powerup'); hero.place([0, 0, -6.5]); p.heal(p.maxHealth * 0.5); onWinter(winter); begin(0)
  }

  works.reset(); foes.setWinter(1)
  // startArena skips ahead, for testing the later courts.
  const from = Math.min(3, Math.max(1, Math.round(ctx.num('startArena')))) - 1
  for (let i = 0; i < from; i++) { works.fires(i); works.gate(i, true, true) }
  if (from) hero.place([0, 0, COURTS[from].at[1] - COURTS[from].radius + 4.5])
  begin(from)

  return {
    get winter() { return winter }, get court() { return court }, get phase() { return phase },
    /** Where to walk when nobody is left. */
    goal() { return phase === 'walk' ? { x: 0, z: p.position.z < GATES[court][1] - 5 && Math.abs(p.position.x) > 2 ? GATES[court][1] - 5 : COURTS[court + 1].at[1] - 6 } : phase === 'ring' ? works.ringAt : COURTS[court] && { x: 0, z: COURTS[court].at[1] } },
    update(dt) {
      wait -= dt
      if (phase === 'fight') {
        const alive = mobs.count()
        if (queue.length && wait <= 0 && alive < 9) { const kind = queue.shift(); foes.spawn(kind, spot(kind)); wait = 0.28 } else if (!queue.length && !alive && wait <= 0) { if (pack + 1 < packs.length) { if (pack >= 0 && wait > -0.9) return; nextPack() } else if (pack >= 0) clear() }
        // The golem starts its own fight. It counts as the only pack.
        if (court === 2 && golem?.dead) { wait = 0; pack = 0; clear() }
        const size = packs.length || 1, done = pack < 0 ? 0 : (pack + (total ? 1 - Math.min(total, queue.length + alive) / total : 0)) / size
        hud.wave(title(), court === 2 ? 1 - (golem ? golem.health / golem.maxHealth : 1) : done)
      } else {
        hud.wave(title(), 1)
        if (phase === 'walk') { const [x, z] = GATES[court]; hud.marker('way', at.set(x, 3, z), { label: 'Go on', color: ctx.theme.accent }); const next = COURTS[court + 1]; if (p.position.z > next.at[1] - next.radius + 3.6) begin(court + 1) }
        if (phase === 'ring') { hud.marker('way', at.copy(works.ringAt).setY(4), { label: 'Next winter', color: ctx.theme.accent }); if (time.now > 0 && flatDistance(p.position, works.ringAt) < 2.6) travel() }
      }
    },
  }
}
