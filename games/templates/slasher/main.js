import { clamp, defineGame, flatDistance, openWorld } from '@ploot/engine'
import { createDuel } from './duel.js'
import { createFoes } from './foes.js'
import { buildLevel, COURTS, createWorks, SPAWN } from './level.js'
import manifest from './manifest.json'
import { createMates } from './mates.js'
import { beside, createOthers } from './others.js'
import { createPlayer } from './player.js'
import { createQuest } from './quest.js'
import { titleCast, VIEW } from './title.js'

// Third person axe fighter. Three courts, two gates, one golem, then a harder
// winter. This file connects the parts and keeps the score. Up to four go the same
// way together, see others.js, mates.js and the steps in quest.js. Up to eight fight
// each other in one of the courts, see duel.js.

const POINTS = { husk: 100, bearer: 250, beast: 1500, golem: 6000, parry: 75, crystal: 400, court: 500 }
let works, cast, hero, foes, quest, combo, tally, others = null, mates = null, duel = null, owed = []

export default defineGame({
  manifest,
  view: VIEW,

  setup(ctx) {
    // Posts and thin trees between the camera and the hero open up. The hero is made in another file, so the engine has to be told.
    openWorld()
    buildLevel(ctx)
    works = createWorks(ctx)
    cast = titleCast(ctx)
    // The walking grid is made with the gates down, so it runs through all three courts.
    works.clear()
    ctx.nav({ area: [-24, -15, 24, 114], cell: 1, radius: 0.5 })
    works.reset()
    // Sparks and hit stop show a hit here. The marker belongs to a crosshair.
    ctx.hud.hitMarker = () => {}
    ctx.audio.music('dark', 0.25)
  },

  startRun(ctx) {
    cast.show(false)
    combo = { hits: 0, left: 0, best: 0 }; tally = { kills: 0, close: -9 }; owed = []
    const { room } = ctx
    // Somebody alone goes through the winters, or fights computers in the same match when the creator wants that.
    if (!room.together && ctx.num('aloneMatch') > 0) room.alone(ctx.num('aloneMatch') > 1 ? 'fight' : 'last', ctx.num('matchMinutes'))
    const band = room.together || room.fights, against = room.fights
    // Computers take empty places, so two people have somebody at their side.
    if (band && !against) room.fill(Math.min(ctx.num('bandSeats'), room.most))
    /** Whether something was done by the player here. */
    const mine = (seat) => !band || seat === room.me.n
    const rules = {
      court: () => COURTS[quest?.court ?? 0],
      onHit() { combo.hits++; combo.left = ctx.num('comboSeconds'); combo.best = Math.max(combo.best, combo.hits); if (combo.hits % 20 === 0) ctx.moment('chain-twenty', combo.hits) },
      onHurt() { combo.hits = Math.floor(combo.hits / 2) },
      onKill(m, hit) {
        if (band) { fallen(ctx, m, hit, mine(m.by)); return }
        ctx.moment('enemy-beaten', m.kind)
        if (hit?.axe) ctx.moment('axe-kill', m.kind)
        if (m.kind === 'beast') ctx.moment('beast-beaten'); else if (m.kind === 'golem') ctx.moment('golem-beaten', quest.winter)
        tally.kills++; hero.addRage(m.kind === 'husk' ? 6 : 12)
        points(ctx, m.kind, m.center().setY(m.position.y + m.height + 0.3))
        if (m.kind === 'bearer' || (m.kind === 'husk' && ctx.rng.chance(ctx.num('healDropChance')))) if (hero.p.health < hero.p.maxHealth) heart(ctx, m.position)
      },
      onParry() { if (duel) { ctx.moment('parry'); return } combo.left = ctx.num('comboSeconds'); points(ctx, 'parry', hero.p.eye.clone().setY(hero.p.position.y + 2.2)); ctx.moment('parry') },
      onCloseCall() { hero.closeCall(); if (ctx.time.now - tally.close > 0.6) ctx.moment('close-call'); tally.close = ctx.time.now },
      onRage() { ctx.moment('rage') },
      onCrystal(at, seat) { if (!mine(seat)) return; points(ctx, 'crystal', at.clone()); ctx.moment('crystal-broken') },
      // Only with others: all crystals were broken in time, or one was left and they have grown back.
      onKneel() { ctx.hud.banner('It kneels', 'Now, all of you', 2) },
      onMend(count) { ctx.hud.toast(`The crystals have grown back. Break ${count === 1 ? 'it' : count === 2 ? 'both' : `all ${count}`} at once`) },
      onCalm() { ctx.audio.intensity(0.7) },
    }
    foes = createFoes(ctx, rules); quest = null
    duel = against ? createDuel(ctx, { works, foes }) : null
    others = band ? createOthers(ctx, foes) : null
    hero = createPlayer(ctx, foes, rules, duel ? duel.start.at : band ? beside(SPAWN, room.me.n) : SPAWN, others, duel)
    if (duel) {
      mates = createMates(ctx, { foes, quest, others, duel })
      // What the hardest blow of an axe can do, and how far one flies. Whoever claims more is not believed.
      room.knows(Math.max(ctx.num('heavyDamage') * 1.45 * 1.08, ctx.num('axeThrowDamage')) * ctx.num('axePower') * ctx.num('rageDamage'), ctx.num('axeThrowRange') + 2)
    } else quest = createQuest(ctx, {
      works, foes, hero,
      onCourt(court, winter, said = `${COURTS[court].name} is clear`) { const got = ctx.run.add(POINTS.court * winter); ctx.hud.toast(`${said}, ${got} points`, { tone: 'good' }); hero.p.heal(hero.p.maxHealth * ctx.num('healPerArena')); ctx.moment('court-cleared', COURTS[court].name) },
      onWinter(winter) { ctx.hud.toast(`Winter ${winter}. They are stronger now.`); ctx.moment('winter', winter) },
      onWin(title = 'The long winter is over') { ctx.moment('won'); ctx.run.end({ title }) },
    })
    if (band && !duel) mates = createMates(ctx, { foes, quest, others }); else if (!band) mates = null
    // Somebody's blow was turned away: he stands open for a moment, on every screen.
    if (band) room.on('reel', (n, from) => { const s = room.seats.find((q) => q.n === n); if (s?.me && from.player && from.player.position.distanceTo(hero.p.position) < 7) hero.reeled(); else if (s?.bot && room.host) mates.reel(s) })
    // The last one lies in the snow. The host ends it, and this is what everybody reads.
    if (band && !duel) room.on('beaten', () => { if (room.seats.every((s) => s.bot || s.gone || !s.player || s.player.dead)) ctx.run.end({ title: 'The fire has gone out' }) })
    // A spare life: everybody near is thrown back.
    hero.p.onRevive = () => { if (duel) return; for (const m of ctx.mobs.list) if (!m.dead && flatDistance(m.position, hero.p.position) < 7) foes.land(m, 20, { name: 'up', from: hero.p.position, knock: 12, stagger: 1.6, breaks: true }) }
  },

  update(dt, ctx) {
    hero.update(dt)
    if (others) { foes.update(dt); others.update(dt); mates.update(dt); for (const pay of owed.splice(0)) pay() }
    if (duel) duel.update(dt); else quest.update(dt)
    works.update(dt, (ctx.room.watched?.player ?? hero.p).position)
    combo.left -= dt
    if (combo.left <= 0) combo.hits = 0
    if (!duel) ctx.hud.combo(multiplier(ctx), clamp(combo.left / ctx.num('comboSeconds')))
  },

  // Shown on the last screen.
  endRun: () => (duel ? { ...duel.facts(), 'Longest chain': combo.best } : { Winter: quest.winter, Beaten: tally.kills, 'Longest chain': combo.best }),

  idle(dt) { cast.update(dt); works.update(dt, null) },

  bot,
})

/** Half a point more for every ten hits in a row. */
const multiplier = (ctx) => Math.min(ctx.num('comboMax'), 1 + Math.floor(combo.hits / 10) * 0.5)
function points(ctx, what, at) { const k = multiplier(ctx), got = ctx.run.add(POINTS[what] * k * (quest?.winter ?? 1)); ctx.fx.number(at, `+${got}`, { color: '#ffe2ae', big: POINTS[what] >= 400 }) }
/** The same with others. It runs on every screen: whoever has struck the last blow is paid, a beast and the golem pay all of them, and everybody has the same dice. */
function fallen(ctx, m, hit, own) {
  const { rng, room } = ctx, big = m.kind === 'beast' || m.kind === 'golem', at = m.center().setY(m.position.y + m.height + 0.3)
  if (own) {
    ctx.moment('enemy-beaten', m.kind); tally.kills++; hero.addRage(m.kind === 'husk' ? 6 : 12)
    if (hit?.cause?.startsWith('axe')) ctx.moment('axe-kill', m.kind)
    if (!big) points(ctx, m.kind, at)
  }
  // Paid in the next update, because here it still is the kill of one of them.
  if (big) owed.push(() => { points(ctx, m.kind, at); ctx.moment(`${m.kind}-beaten`, m.kind === 'golem' ? quest.winter : undefined) })
  const many = room.seats.filter((s) => !s.gone).length
  if (m.kind === 'bearer' || (m.kind === 'husk' && rng.chance(ctx.num('healDropChance') * (1 + 0.25 * (many - 1))))) heart(ctx, m.position)
}
function heart(ctx, at) { ctx.pickups.add({ kind: 'health', at: [at.x, 0, at.z], life: 16, magnet: 3, color: '#ff8a5c', scale: 0.8, onTake: () => { if (hero.p.health >= hero.p.maxHealth) return false; hero.p.heal(25) } }) }

// ---- Test player ------------------------------------------------------------

const memo = { next: 0, chain: 0, side: 1, x: 0, z: 0, stuck: 0 }
/** What to do right now: roll, parry or nothing. */
function alarmOf(ctx, from) {
  const { zones } = foes, { now } = ctx.time
  while (zones.length && zones[0].when < now - 1) zones.shift()
  for (const z of zones) if (z.when > now && z.when - now < 0.32 && flatDistance(z.at, from) < z.radius + 0.5) return { act: 'roll', from: z.at }
  const near = (w) => { const d = flatDistance(from, w.at); return w.amount && !w.done.includes(ctx.player) && w.r < d && d - w.r < 2.2 }
  for (const m of ctx.mobs.list) if (!m.dead && m.data.golem?.waves.some(near)) return { act: 'roll', from: m.position, through: true }
  const m = foes.threat(from, 5), left = m ? m.data.threat - m.age : 9
  return left > 0 && left < 0.18 ? { act: 'parry', from: m.position } : null
}
/** Fights the nearest enemy, rolls out of red circles, parries what glints, and walks on when a gate opens. */
function bot(ctx) {
  const b = ctx.bot, p = ctx.player, t = ctx.time.now
  if (!p || !hero || p.dead) return
  if (t < memo.next - 3) memo.next = 0
  const foe = foes.pick(p.position, p.yaw, duel ? 13 : 60), alarm = alarmOf(ctx, p.position), z = duel && ctx.room.zone
  b.hold('sprint', false); b.hold('block', false)
  if (alarm?.act === 'roll' && p.dodging <= 0) {
    const away = Math.atan2(p.position.x - alarm.from.x, p.position.z - alarm.from.z) + (alarm.through ? Math.PI : 0)
    b.goTo({ x: p.position.x + Math.sin(away) * 5, z: p.position.z + Math.cos(away) * 5 }); b.press('dodge'); return
  }
  if (z && Math.hypot(p.position.x - z.x, p.position.z - z.z) > z.r * 0.88) { b.goTo(duel.goal(p.position, ctx.room.me.side)); b.hold('sprint', true); return }
  if (alarm?.act === 'parry' && !hero.guarding && !(duel && Math.random() > 0.3)) { b.press('block'); b.move(0, 0); return }
  if (hero.rage >= 100 && !hero.raging && foe?.distance(p.position) < 5) b.press('ability')
  // A friend on the ground comes first, unless somebody stands in the way.
  const lies = others && ctx.room.seats.find((s) => !s.me && !s.gone && !s.out && s.player?.dead && (ctx.room.way === 'team' || (s.side === ctx.room.me.side && ctx.room.format?.beaten.help)) && flatDistance(s.player.position, p.position) < 30)
  if (lies && !(foe?.distance(p.position) < 3 && !foe.data.golem)) {
    b.aimAt({ x: lies.player.position.x, y: p.eye.y - 1.2, z: lies.player.position.z }, 0.05)
    if (flatDistance(lies.player.position, p.position) > 1.6) b.goTo(lies.player.position); else { b.move(0, 0); b.hold('interact', true) }
    return
  }
  b.hold('interact', false)
  if (!foe) {
    const go = duel ? duel.goal(p.position, ctx.room.me.side) : quest.goal(); b.goTo(go); b.hold('sprint', true)
    b.aimAt({ x: go.x, y: p.eye.y - 1.2, z: go.z + 4 }, 0.04)
    // Something in the way: step around it.
    if (t > memo.next) { memo.next = t + 0.5; memo.stuck = Math.hypot(p.position.x - memo.x, p.position.z - memo.z) < 0.7 ? 1 : 0; memo.x = p.position.x; memo.z = p.position.z; if (memo.stuck) memo.side = -memo.side }
    if (memo.stuck) b.move(memo.side, 0.2)
    return
  }
  const yaw = Math.atan2(foe.position.x - p.position.x, foe.position.z - p.position.z)
  b.aimAt({ x: p.eye.x + Math.sin(yaw) * 8, y: p.eye.y - (foe.data.golem ? 1 : 2), z: p.eye.z + Math.cos(yaw) * 8 }, 0.06)
  const d = foe.distance(p.position) - foe.radius
  if (d > 1.9 || p.rooted > 0) b.goTo(foe.position); else b.move(0, 0)
  if (hero.flight) { if (hero.flight.state === 'stuck') b.press('throw') } else if ((d > 6 || foe.data.golem?.aim(p.position)?.y > 3.2) && t > memo.next && foe.age > 1) { memo.next = t + 1.6; b.press('throw'); return }
  if (d < 2.6 && !hero.attack) { memo.chain++; b.press(foe.data.guard > 0 || memo.chain % 4 === 3 ? 'heavy' : 'attack') }
}
