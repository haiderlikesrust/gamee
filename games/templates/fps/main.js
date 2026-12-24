import { defineGame, operation as play, trooper } from '@ploot/engine'
import { createEnemies, ENEMIES, prepareEnemies } from './enemies.js'
import { createGuns, GUNS, prepare } from './guns.js'
import manifest from './manifest.json'
import { KINDS, MISSIONS } from './missions.js'
import { buildPlace, setMood, ZONES } from './place.js'
import { createPlayer } from './player.js'
import { createScore } from './score.js'
import { createSupplies } from './supplies.js'
import { titleCast, VIEW } from './title.js'

// A small operation in a town at war. This file connects the parts and says what
// happens when something happens. What it is about stands in missions.js.

let place, cast, player, guns, enemies, operation, score, supplies, bot, boss, bossSeen, streak

/** Says so when the goal is on another floor. */
const floor = (up) => (up > 2 ? ' upstairs' : up < -2 ? ' downstairs' : '')

export default defineGame({
  manifest, view: VIEW,

  // Building all this takes a few seconds. Between the steps the loading screen says how far it is.
  async setup(ctx) {
    await ctx.loading('Building the town', 0.1)
    // First, because their pictures come in while the town is built.
    prepareEnemies(ctx, [...new Set(MISSIONS.map((m) => m.side))])
    place = buildPlace(ctx)
    setMood(ctx, MISSIONS[0].mood)
    await ctx.loading('Getting the men and the guns ready', 0.45)
    cast = titleCast(ctx)
    prepare(ctx)
    ctx.audio.music('tense', 0.14)
    await ctx.loading('Light, dust and smoke', 0.75)
  },

  startRun(ctx) {
    cast.show(false); boss = null; streak = []; bossSeen = null
    player = createPlayer(ctx, place, MISSIONS[0].start, () => (operation.stage?.kind === 'hold' ? operation.stage.box : null))
    guns = createGuns(ctx, () => {})
    enemies = createEnemies(ctx, place, { fall: (mob, hit) => fall(ctx, mob, hit), armour: () => { ctx.moment('armour-broken'); ctx.hud.toast('His plates are gone', { tone: 'good' }) } })
    operation = play(ctx, { missions: MISSIONS, kinds: KINDS, zones: ZONES, place, enemies, rounds: ctx.num('rounds'), count: ctx.num('enemyCount'), hold: ctx.num('holdSeconds'), atOnce: ctx.renderer.quality ? 9 : 6, on: events(ctx) })
    score = createScore(ctx, operation); supplies = createSupplies(ctx, guns)
    bot = ctx.bot.active ? trooper(ctx, { guns, cover: place.cover, goal: () => operation.goal(), holds: () => operation.stage?.kind === 'hold' }) : null
    player.body.onDeath = () => ctx.run.end({ title: operation.where() })
    operation.begin(0)
    // What the player has earned here goes on the sleeve.
    const marks = [...ctx.coin.badges, ...ctx.coin.groups]
    if (marks.length) ctx.hud.toast(`On your sleeve: ${marks.slice(0, 3).join(', ')}${marks.length > 3 ? ` and ${marks.length - 3} more` : ''}`, { seconds: 4 })
  },

  update(dt, ctx) {
    operation.update(dt); player.update(dt); supplies.update(dt); guns.update(dt); score.update(dt, guns)
    const { hud } = ctx, goal = operation.goal(), s = operation.stage
    if (goal && !(s.kind === 'hold' && s.near && s.clock > 0)) {
      const p = ctx.player.position, far = Math.hypot(goal.x - p.x, goal.z - p.z)
      // Higher with the distance, so it hangs above the crosshair and not on it.
      hud.marker('goal', { x: goal.x, y: goal.y + (s.kind === 'reach' ? 2.6 : 1.9) + far * 0.06, z: goal.z }, { label: `${Math.round(far)} m${floor(goal.y - p.y)}`, color: '#e8c15a' })
    }
    boss = s?.alive.find((m) => m.data.boss && !m.dead) ?? null
    hud.boss(boss && boss.data.boss, boss ? boss.health / boss.maxHealth : 0)
    if (boss && boss !== bossSeen) { bossSeen = boss; ctx.moment('boss-comes', boss.data.boss); hud.banner(boss.data.boss, 'Break his plates, or aim for the head', 2.4); ctx.audio.intensity(1) }
  },

  endRun() { return { Precision: `${Math.round(score.aim * 100)}%`, 'Head shots': score.heads, 'Best streak': `x${score.best}`, Positions: operation.taken } },

  // Behind the menu, before the first run and after the last one.
  idle(dt, ctx) { cast.show(ctx.hud.screen === 'title'); cast.update(dt) },
  // Nobody is asked about a card pack in the middle of a fight.
  calm: () => { const s = operation.stage; return !boss && (!s || (player.quiet > 4 && !(s.kind === 'hold' && s.arrived))) },
  bot() { bot?.() },
})

function fall(ctx, mob, hit) {
  const head = !!hit.crit
  score.fall(mob, head)
  const now = ctx.time.now, kind = ENEMIES[mob.data.kind]
  streak = [...streak.filter((t) => now - t < 9), now]
  ctx.moment('enemy-beaten', mob.data.kind)
  if (head) ctx.moment('headshot', mob.data.kind)
  if (hit.cause === 'grenade') ctx.moment('grenade-hit', mob.data.kind)
  if (hit.cause === 'strike') ctx.moment('melee-kill', mob.data.kind)
  if (streak.length === 4) ctx.moment('chain-four')
  if (kind.boss) { ctx.moment('boss-beaten', kind.boss); ctx.hud.toast(`${kind.boss} is down`, { tone: 'good' }); ctx.audio.intensity(0.6) }
  if (GUNS[kind.gun]) supplies.leave(mob, kind.gun, GUNS[kind.gun].name)
}

/** A creator who picked the time of day gets a mission name that says nothing about the light. */
const nameOf = (ctx, m) => (ctx.sky.fixed && m.plain) || m.name

/** What the operation tells the rest of the game. */
const events = (ctx) => ({
  mission(m, n) {
    const { hud, fx } = ctx, p = player.body, name = nameOf(ctx, m)
    if (n > 0) { ctx.mobs.clear(); p.teleport([m.start.at[0], 0.1, m.start.at[1]], m.start.turn); p.heal(p.maxHealth); guns.addAmmo(0.5); guns.grenades = Math.max(guns.grenades, ctx.num('grenades')); player.spare(1) }
    setMood(ctx, m.mood); fx.tint('#000000', 1, 1.6)
    hud.banner(name, m.stages[0].say, 3)
    ctx.audio.intensity(0.5)
  },
  stage(s) { score.mark(guns); if (operation.i > 0) ctx.hud.banner(s.say, '', 2) },
  hold() { ctx.moment('counter-attack'); ctx.hud.banner('They are coming back', 'Hold until the time is up', 2.4); ctx.audio.play('wave'); ctx.audio.intensity(0.9) },
  done(s, seconds) {
    const lines = score.stage(s, seconds, guns)
    ctx.moment('position-taken', s.name)
    if (s.kind === 'clear') ctx.moment('house-cleared')
    if (s.kind === 'hold') ctx.moment('counter-beaten')
    ctx.hud.banner(s.done, lines[0] ?? '', 2.2); if (lines[1]) ctx.hud.toast(lines[1], { tone: 'good' })
    ctx.audio.play('win', { volume: 0.5 }); ctx.audio.intensity(0.45)
  },
  won(m, n) { const got = ctx.run.add(ctx.num('winPoints') * (n + 1)); ctx.moment('mission-cleared', n + 1); ctx.hud.toast(`${nameOf(ctx, m)}: mission complete, ${got} points`, { tone: 'good', seconds: 4 }) },
  over() { ctx.moment('won'); ctx.time.after(2.2, () => ctx.run.end({ title: 'Operation complete' })) },
})
