import { equip, gun, rivals, trooper } from '@ploot/engine'
import { createGuns, GUNS, START } from './guns.js'
import { AMMO, setMood } from './place.js'

// People against each other, with computers on the empty places. ctx.room does the
// rest: names, hits, who is out, the ring, coming back, the clock and the end. Alone the
// same match is played against computers when the param `aloneMatch` says so.
// This file is the map for it (where people begin, what lies around) and the rules.

const N = Math.PI, E = Math.PI / 2, W = -Math.PI / 2
/** Where people begin and come back: [x, z], turn. Far apart, and out of sight of each other. The engine deals them out. */
export const STARTS = [
  [0.8, 45, N], [-4.8, 18, 0], [4.6, -10.6, 0.2], [-38, 9.5, 2.2], [-18.4, -17, W], [-44, -39.5, E], [-11.5, -37, W], [4.6, -44, 0], [-4.4, -52, 0.3], [3.6, -26, N],
  [-20, 9, W], [5, 36, N], [-29, 2, N], [-26, -40, E], [-12, 0, E], [4.6, 12, N],
]
/** Guns on the ground: kind from GUNS, x, z. One is close to every start, the best ones lie in the middle. */
export const LOOT = [
  ['smg', 2.4, 40.2], ['rifle', -3.4, 26.4], ['shotgun', 3.4, 14.6], ['marksman', 1.6, -6.2], ['smg', -10.4, 1.2], ['rifle', -21.6, 3.2], ['lmg', -28.6, -9.4], ['shotgun', -37, -4.4],
  ['smg', -20.6, -18.6], ['lmg', -27.4, -25.2], ['rifle', -35.2, -38.4], ['shotgun', -20.4, -39.6], ['rifle', 1.4, -28.2], ['smg', -3.6, -41.4], ['marksman', 2.2, -50], ['marksman', -35.4, 7.6],
]
/** What a match is about. guns: in the hands at the start. back: seconds until a taken gun lies there again, 0 is never. */
const RULES = {
  last: { guns: ['pistol'], back: 0, grenades: 1, ring: true },
  fight: { guns: START, back: 25, grenades: 2 },
}
/** What comes into the hands with every rival who is beaten, when the creator wants that. */
const LADDER = ['pistol', 'smg', 'shotgun', 'rifle', 'marksman', 'lmg']
/** The same for a format its creator has shaped. Who is on which side, coming back, helping, rounds and the end are the engine's. */
const rulesOf = ({ goal, kit, ring }) => (kit.climb ? { guns: LADDER.slice(0, 1), all: LADDER, back: 0, grenades: 0, ring: !!ring, climb: true, bare: true }
  : { guns: kit.find ? ['pistol'] : START, back: goal.is === 'last' ? 0 : 25, grenades: kit.find ? 1 : 2, ring: !!ring, bare: goal.is === 'last' && !kit.find })
/** The largest ring: x, z, metres. It covers the whole map. */
const GROUND = [-15, -3, 66], REACH = 2, BOX_REST = 20

export function createVersus(ctx, place) {
  const { room, num, params, hud, run, input } = ctx, rules = room.format ? rulesOf(room.format) : RULES[room.as], only = GUNS[params.onlyGun] || params.onlyGun === 'pistol' ? params.onlyGun : ''
  setMood(ctx, params.matchMood)
  const climbs = rules.climb && !only, mine = only ? [only] : rules.guns, all = only ? [only] : rules.all ?? [...new Set([...rules.guns, ...LOOT.map((l) => l[0])])], floor = (x, z, y = 0) => Math.max(0, ctx.physics.groundAt(x, z, y + 1.4))
  room.fill(Math.min(num('matchSeats'), room.most))
  if (rules.ring) room.ground(GROUND[0], GROUND[1], GROUND[2] * num('ringSize'))
  // With a small ring people begin close to it, so nobody runs for his life before he has seen anybody.
  const out = ([x, z]) => Math.hypot(x - GROUND[0], z - GROUND[1]) > GROUND[2] * num('ringSize'), near = rules.ring ? [...STARTS].sort((a, b) => out(a) - out(b)).slice(0, Math.max(8, STARTS.filter((s) => !out(s)).length)) : STARTS
  const start = room.starts(near.map(([x, z, turn]) => ({ at: [x, floor(x, z) + 0.05, z], turn })))

  // ---- What lies around. The list is the same on every screen, taking something is a message in the common order.
  const things = only || rules.bare ? [] : LOOT.map(([kind, x, z], i) => lay(ctx, kind, x, floor(x, z), z, i))
  const boxes = AMMO.map(([x, z]) => ({ x, z, wait: 0 }))
  const free = (t) => { t.gone = false; t.object.visible = true }
  room.on('take', (i, who) => {
    const t = things[i]
    if (!t || t.gone) return
    t.gone = true; t.object.visible = false
    if (rules.back && !t.once) ctx.time.after(rules.back, () => free(t))
    if (who.me) { guns.grab(t.kind); ctx.audio.play('pickup'); ctx.moment('gun-found', t.kind) } else if (room.mine(who)) equip(ctx, who, t.kind)
  })
  // Whoever is beaten leaves his gun. He says himself which one, so every screen has the same.
  room.on('drop', ([kind, x, y, z], who) => { if (GUNS[kind] && !climbs) { const t = lay(ctx, kind, x, floor(x, z, y), z, things.length); t.once = true; t.high = 1; things.push(t); room.drops(who) } })

  // ---- The own soldier
  const p = ctx.firstPerson({ at: start.at, turn: start.turn, slide: true, health: num('playerHealth'), regen: num('playerHealth') * 0.22 })
  p.speedScale = num('playerSpeed')
  const heads = new Map()
  const guns = createGuns(ctx, (m, damage, head) => { if (m.seat) heads.set(m.seat.n, head) }, { kinds: mine, all, grenades: Math.min(rules.grenades, num('grenades')), power: num('oneHit') ? 99 : num('gunPower') })
  rivals(ctx, { guns: only ? [only] : mine === START ? ['rifle', 'smg', 'rifle', 'shotgun'] : mine, skill: num('rivalSkill'), damage: num('oneHit') ? 99 : 0.55 * num('gunPower'), stats: GUNS, cover: place.cover, loot: (s) => (rules.ring && !only ? things.filter((t) => !t.gone && !t.tried?.has(s.n)).map((t) => t.at) : []) })

  let beaten = 0, streak = [], shown = '', chosen = null, ask = 0
  room.on('beaten', (by, who) => {
    if (who.me) room.send('drop', [guns.kind, ...at(p)])
    else if (room.mine(who) && who.player) room.send('drop', [equip(ctx, who), ...at(who.player)], { as: who })
    if (climbs) {
      const him = room.seats.find((s) => s.n === by), next = him && LADDER[him.beats % LADDER.length]
      if (him?.me) { guns.only(next); if (!p.dead) ctx.audio.play('pickup') } else if (him && room.mine(him) && him.player) equip(ctx, him, next)
    }
    if (by !== room.me.n || (who.side === room.me.side && !who.me)) return
    const now = ctx.time.now, head = heads.get(who.n)
    beaten++; streak = [...streak.filter((t) => now - t < 9), now]
    // A computer is worth half of a person.
    run.add(num('killPoints') * (who.bot ? 0.5 : 1) + (head ? num('headPoints') * 0.5 : 0))
    // The engine writes who beat whom.
    if (head) hud.toast('Head shot', { tone: 'good', seconds: 1.6 })
    hud.stat('beaten', 'Beaten', beaten)
    ctx.moment('enemy-beaten', who.bot ? 'computer' : 'person'); if (head) ctx.moment('headshot', 'person'); if (streak.length === 4) ctx.moment('chain-four')
  })
  p.onRevive = () => { guns.addAmmo(1); guns.grenades = Math.max(guns.grenades, Math.min(rules.grenades, num('grenades'))) }
  hud.stat('beaten', 'Beaten', 0)

  const closest = () => {
    let best = null, far = REACH
    for (const t of things) { if (t.gone || guns.slots.some((s) => s.kind === t.kind)) continue; const d = Math.hypot(t.at.x - p.position.x, t.at.z - p.position.z); if (d < far && Math.abs(t.at.y - p.position.y) < 1.5) { far = d; best = t } }
    return best
  }
  const take = (t) => { if (ask <= 0) { ask = 0.4; room.send('take', things.indexOf(t)) } }
  const bot = ctx.bot.active ? trooper(ctx, { guns, cover: place.cover, goal: () => friend(ctx) || goalOf(ctx, things, guns, rules) }) : null

  return {
    guns, bot,
    get beaten() { return beaten },
    update(dt) {
      guns.update(dt); ask -= dt
      for (const t of things) if (t.high > 0) { t.speed += 9.8 * dt; t.high = Math.max(0, t.high - t.speed * dt); t.object.position.y = t.at.y + 0.045 + t.high; t.object.rotation.x = t.high * 0.7 }
      // Computers take what they walk over.
      for (const s of room.seats) if (s.bot && s.player && !s.player.dead && room.mine(s)) for (const [i, t] of things.entries()) if (!t.gone && !t.tried?.has(s.n) && Math.hypot(t.at.x - s.player.position.x, t.at.z - s.player.position.z) < 1.4) { (t.tried ??= new Set()).add(s.n); if (equip(ctx, s) === 'pistol') room.send('take', i, { as: s }) }
      if (p.dead) { if (shown) { shown = ''; hud.prompt(null); hud.hold(null) } return }
      for (const b of boxes) {
        b.wait -= dt
        if (b.wait > 0 || Math.hypot(b.x - p.position.x, b.z - p.position.z) > 1.7 || p.position.y > 2 || !guns.addAmmo(0.6)) continue
        b.wait = BOX_REST; ctx.audio.play('reload-rifle'); hud.toast('Ammunition taken')
      }
      // Rounds for a gun he has are taken in passing, another gun with E.
      const same = things.find((t) => !t.gone && guns.full < 0.9 && guns.slots.some((s) => s.kind === t.kind) && Math.hypot(t.at.x - p.position.x, t.at.z - p.position.z) < 1.2)
      if (same) take(same)
      chosen = closest()
      const text = chosen ? `Take the ${GUNS[chosen.kind].name.toLowerCase()}` : '', now = text + input.device
      if (now !== shown) { shown = now; if (input.touch) hud.hold(text || null, '', () => chosen && take(chosen)); else hud.prompt(text ? (input.device === 'pad' ? 'X' : 'E') : null, text) }
      if (chosen && input.take('interact')) take(chosen)
      // What lies close is marked, so nobody has to search the ground.
      things.forEach((t, i) => { if (!t.gone && t !== chosen && Math.hypot(t.at.x - p.position.x, t.at.z - p.position.z) < 11 && ctx.physics.sees(p.eye, UP.copy(t.at).setY(t.at.y + 0.4))) hud.marker(`gun${i}`, { x: t.at.x, y: t.at.y + 0.5, z: t.at.z }, { label: GUNS[t.kind].name, color: '#d9c98a', edge: false }) })
      const low = guns.full < 0.25 && !only
      boxes.forEach((b, i) => { if (b.wait <= 0 && (low || guns.full < 0.6) && Math.hypot(b.x - p.position.x, b.z - p.position.z) < (low ? 80 : 25)) hud.marker(`ammo${i}`, { x: b.x, y: 1, z: b.z }, { label: 'Ammunition', color: '#d9c98a', edge: low }) })
    },
    facts: () => ({ Beaten: beaten, Precision: `${Math.round((guns.shots ? Math.min(1, guns.hits / guns.shots) : 0) * 100)}%` }),
  }
}
/** The test player helps a friend who is down. */
export const friend = (ctx) => {
  const { room } = ctx, p = ctx.player.position, far = (s) => s.player.position.distanceTo(p), s = room.seats.filter((q) => !q.me && !q.out && q.down >= 0 && q.player && (room.way === 'team' || (room.format?.beaten.help && q.side === room.me.side)) && far(q) < 45).sort((a, b) => far(a) - far(b))[0]
  ctx.bot.hold('interact', !!s && far(s) < 2)
  return s?.player.position
}
const at = (p) => [p.position.x, p.position.y, p.position.z].map((v) => Math.round(v * 100) / 100)
let UP

/** A gun on the ground. */
function lay(ctx, kind, x, y, z, i) {
  const w = gun(kind), o = w.object
  o.position.set(x, y + 0.045, z); o.rotation.set(0, i * 2.4, N / 2, 'YXZ'); o.traverse((m) => { m.castShadow = m.receiveShadow = true })
  ctx.scene.add(o); ctx.run.own({ dispose: () => o.removeFromParent() })
  UP ??= o.position.clone()
  return { kind, at: { x, y, z }, object: o, gone: false, once: false, tried: null, high: 0, speed: 0 }
}

/** Where the test player goes: into the ring, to a better gun, to whoever is closest. */
function goalOf(ctx, things, guns, rules) {
  const { room, player: p } = ctx, z = room.zone, far = (q) => Math.hypot(q.x - p.position.x, q.z - p.position.z)
  if (z && Math.hypot(p.position.x - z.next.x, p.position.z - z.next.z) > z.next.r * 0.85) return ctx.navGrid?.point({ next: () => 0.5 }, { from: { x: z.next.x, y: 0.1, z: z.next.z }, max: 6 }) ?? { x: z.next.x, y: 0.1, z: z.next.z }
  if (rules.ring && guns.slots.length < 2) { const t = things.filter((q) => !q.gone).sort((a, b) => far(a.at) - far(b.at))[0]; if (t && far(t.at) < 40) { if (far(t.at) < 1.6) ctx.bot.press('interact'); return t.at } }
  const foes = room.seats.filter((s) => !s.me && s.player && !s.player.dead && !s.out && s.side !== room.me.side).sort((a, b) => far(a.player.position) - far(b.player.position))
  return foes[0]?.player.position ?? null
}
