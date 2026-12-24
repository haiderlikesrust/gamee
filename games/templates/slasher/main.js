import { clamp, defineGame, flatDistance, openWorld } from '@ploot/engine'
import { createFoes } from './foes.js'
import { buildLevel, COURTS, createWorks, SPAWN } from './level.js'
import manifest from './manifest.json'
import { createPlayer } from './player.js'
import { createQuest } from './quest.js'
import { titleCast, VIEW } from './title.js'

// Third person axe fighter. Three courts, two gates, one golem, then a harder
// winter. This file connects the parts and keeps the score.

const POINTS = { husk: 100, bearer: 250, beast: 1500, golem: 6000, parry: 75, crystal: 400, court: 500 }
let works, cast, hero, foes, quest, combo, tally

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
    combo = { hits: 0, left: 0, best: 0 }; tally = { kills: 0, close: -9 }
    const rules = {
      court: () => COURTS[quest?.court ?? 0],
      onHit() { combo.hits++; combo.left = ctx.num('comboSeconds'); combo.best = Math.max(combo.best, combo.hits); if (combo.hits % 20 === 0) ctx.moment('chain-twenty', combo.hits) },
      onHurt() { combo.hits = Math.floor(combo.hits / 2) },
      onKill(m, hit) {
        ctx.moment('enemy-beaten', m.kind)
        if (hit?.axe) ctx.moment('axe-kill', m.kind)
        if (m.kind === 'beast') ctx.moment('beast-beaten'); else if (m.kind === 'golem') ctx.moment('golem-beaten', quest.winter)
        tally.kills++; hero.addRage(m.kind === 'husk' ? 6 : 12)
        points(ctx, m.kind, m.center().setY(m.position.y + m.height + 0.3))
        if (m.kind === 'bearer' || (m.kind === 'husk' && ctx.rng.chance(ctx.num('healDropChance')))) if (hero.p.health < hero.p.maxHealth) heart(ctx, m.position)
      },
      onParry() { combo.left = ctx.num('comboSeconds'); points(ctx, 'parry', hero.p.eye.clone().setY(hero.p.position.y + 2.2)); ctx.moment('parry') },
      onCloseCall() { hero.closeCall(); if (ctx.time.now - tally.close > 0.6) ctx.moment('close-call'); tally.close = ctx.time.now },
      onRage() { ctx.moment('rage') },
      onCrystal(at) { points(ctx, 'crystal', at.clone()); ctx.moment('crystal-broken') },
      onCalm() { ctx.audio.intensity(0.7) },
    }
    foes = createFoes(ctx, rules)
    hero = createPlayer(ctx, foes, rules, SPAWN)
    quest = null
    quest = createQuest(ctx, {
      works, foes, hero,
      onCourt(court, winter) { const got = ctx.run.add(POINTS.court * winter); ctx.hud.toast(`${COURTS[court].name} is clear, ${got} points`, { tone: 'good' }); hero.p.heal(hero.p.maxHealth * ctx.num('healPerArena')); ctx.moment('court-cleared', COURTS[court].name) },
      onWinter(winter) { ctx.hud.toast(`Winter ${winter}. They are stronger now.`); ctx.moment('winter', winter) },
      onWin() { ctx.moment('won'); ctx.run.end({ title: 'The long winter is over' }) },
    })
    // A spare life: everybody near is thrown back.
    hero.p.onRevive = () => { for (const m of ctx.mobs.list) if (!m.dead && flatDistance(m.position, hero.p.position) < 7) foes.land(m, 20, { from: hero.p.position, knock: 12, stagger: 1.6, breaks: true }) }
  },

  update(dt, ctx) {
    hero.update(dt)
    quest.update(dt)
    works.update(dt, hero.p.position)
    combo.left -= dt
    if (combo.left <= 0) combo.hits = 0
    ctx.hud.combo(multiplier(ctx), clamp(combo.left / ctx.num('comboSeconds')))
  },

  // Shown on the last screen.
  endRun: () => ({ Winter: quest.winter, Beaten: tally.kills, 'Longest chain': combo.best }),

  idle(dt) { cast.update(dt); works.update(dt, null) },

  bot,
})

/** Half a point more for every ten hits in a row. */
const multiplier = (ctx) => Math.min(ctx.num('comboMax'), 1 + Math.floor(combo.hits / 10) * 0.5)
function points(ctx, what, at) { const k = multiplier(ctx), got = ctx.run.add(POINTS[what] * k * (quest?.winter ?? 1)); ctx.fx.number(at, `+${got}`, { color: '#ffe2ae', big: POINTS[what] >= 400 }) }
function heart(ctx, at) { ctx.pickups.add({ kind: 'health', at: [at.x, 0, at.z], life: 16, magnet: 3, color: '#ff8a5c', scale: 0.8, onTake: () => { if (hero.p.health >= hero.p.maxHealth) return false; hero.p.heal(25) } }) }

// ---- Test player ------------------------------------------------------------

const memo = { next: 0, chain: 0, side: 1, x: 0, z: 0, stuck: 0 }
/** What to do right now: roll, parry or nothing. */
function alarmOf(ctx, from) {
  const { zones } = foes, { now } = ctx.time
  while (zones.length && zones[0].when < now - 1) zones.shift()
  for (const z of zones) if (z.when > now && z.when - now < 0.32 && flatDistance(z.at, from) < z.radius + 0.5) return { act: 'roll', from: z.at }
  const near = (w) => { const d = flatDistance(from, w.at); return w.amount && !w.done && w.r < d && d - w.r < 2.2 }
  for (const m of ctx.mobs.list) if (!m.dead && m.data.golem?.waves.some(near)) return { act: 'roll', from: m.position, through: true }
  const m = foes.threat(from, 5), left = m ? m.data.threat - m.age : 9
  return left > 0 && left < 0.18 ? { act: 'parry', from: m.position } : null
}
/** Fights the nearest enemy, rolls out of red circles, parries what glints, and walks on when a gate opens. */
function bot(ctx) {
  const b = ctx.bot, p = ctx.player, t = ctx.time.now
  if (!p || !hero || p.dead) return
  if (t < memo.next - 3) memo.next = 0
  const foe = foes.pick(p.position, p.yaw, 60), alarm = alarmOf(ctx, p.position)
  b.hold('sprint', false); b.hold('block', false)
  if (alarm?.act === 'roll' && p.dodging <= 0) {
    const away = Math.atan2(p.position.x - alarm.from.x, p.position.z - alarm.from.z) + (alarm.through ? Math.PI : 0)
    b.goTo({ x: p.position.x + Math.sin(away) * 5, z: p.position.z + Math.cos(away) * 5 }); b.press('dodge'); return
  }
  if (alarm?.act === 'parry' && !hero.guarding) { b.press('block'); b.move(0, 0); return }
  if (hero.rage >= 100 && !hero.raging && foe?.distance(p.position) < 5) b.press('ability')
  if (!foe) {
    const go = quest.goal(); b.goTo(go); b.hold('sprint', true)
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
