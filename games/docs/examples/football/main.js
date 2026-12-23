import { clamp, defineGame, humanoid } from '@coinop/engine'
import manifest from './manifest.json'

const KITS = [{ main: '#2f7fd0', trim: '#ffffff' }, { main: '#ffc02e', trim: '#26324a' }, { main: '#2a2d38', trim: '#ff5aa0' }, { main: '#3aa76d', trim: '#ffffff' }]
const RIVAL = { main: '#d8432f', trim: '#2a2333' }
let site, half, p, ball, mates, rivals, all, owner, score, power, still, cooldown, clock

export default defineGame({
  manifest,
  view: { from: [15, 8, -25], look: [0, 1, 2] },
  setup(ctx) {
    site = ctx.world.place('stadium', { size: 62, kind: 'football' })
    half = Math.abs(site.spots.goals[0].at[2])
    ctx.balls.ground = 'grass'
    // The player attacks +Z.
    for (const s of [1, -1]) ctx.balls.goal({ at: [0, 0, s * half], turn: s > 0 ? Math.PI : 0, size: [5.4, 2.45], onScore: () => goal(ctx, s > 0) })
    ctx.audio.music('funky', 0.5)
  },
  startRun(ctx) {
    const { coin } = ctx, kit = KITS[coin.bonus('skin') % KITS.length], person = (colors, skin) => humanoid({ look: 'footballer', colors: { ...colors, skin } })
    score = [0, 0]; power = 0; clock = ctx.num('matchSeconds')
    p = ctx.topDown({ body: person(kit, '#c98d62'), camera: { height: 17, angle: 1.08, lead: 3 }, aim: 'move', health: 1, walk: 5.8 * coin.effect('speed'), run: 7.4 * coin.effect('speed'), dodge: false })
    p.onHurt = () => false
    ball = ctx.balls.add({ look: 'football' })
    const add = (team, role, colors, skin) => ctx.mobs.add({ kind: role, body: person(colors, skin), at: [0, 0, 0], speed: ctx.num('rivalSpeed'), health: 999, think: (m) => play(ctx, m, team, role) })
    mates = [add(1, 'wing', kit, '#f0c39a'), add(1, 'keeper', kit, '#8a5a3c')]
    rivals = [add(-1, 'front', RIVAL, '#e0a97c'), add(-1, 'wing', RIVAL, '#8a5a3c'), add(-1, 'keeper', RIVAL, '#f0c39a')]
    all = [p, ...mates, ...rivals]
    ctx.input.bind('fire', { touch: 'Shoot', big: true }).bind('interact', { touch: 'Pass' }).bind('dodge', { keys: ['Space'], touch: 'Tackle' }).bind('sprint', { touch: 'Sprint' })
    const crowd = ctx.run.own(ctx.audio.loop('crowd', 0.35)); crowd.volume(0.35)
    kickOff(ctx, 1)
  },
  update(dt, ctx) {
    const { input, hud } = ctx
    cooldown -= dt; still -= dt
    p.enabled = still <= 0
    // Whoever is closest and has not just lost it keeps the ball.
    owner = still > 0 || cooldown > 0 ? null : all.filter((a) => (a.lost ?? 0) < ctx.time.now && ball.reach(a, 0.7)).sort((a, b) => a.position.distanceToSquared(ball.position) - b.position.distanceToSquared(ball.position))[0] ?? null
    if (owner) ball.dribble(owner === p ? { position: p.position, velocity: p.velocity, radius: p.radius, yaw: p.facing } : owner)
    if (owner === p) {
      if (input.down('fire')) power = Math.min(1, power + dt * 1.6)
      if (input.released('fire') || (power >= 1 && !input.down('fire'))) shoot(ctx, p, 1, 0.55 + power * 0.65)
      if (input.pressed('interact')) pass(ctx, p, mates[0])
    } else { power = 0; if (owner === mates[0] && input.pressed('interact')) pass(ctx, mates[0], p) }
    if (input.pressed('dodge') && p.rooted <= 0) {
      p.lunge(11, 0.35); p.rooted = 0.6; p.body.play('slide', { seconds: 0.6 }); ctx.fx.dust(p.position, 2)
      if (owner && owner !== p && !mates.includes(owner) && p.position.distanceTo(owner.position) < 3.2) { owner.lost = ctx.time.now + 1.2; owner.stun(0.7); ctx.run.add(50); ctx.hud.toast('Clean tackle', { tone: 'good' }) }
    }
    hud.meter('power', 'Shot', power > 0 ? power : null, { icon: 'boot' })
    if (still <= 0) clock -= dt
    hud.scoreboard([{ name: 'You', score: score[0], color: '#2f7fd0', me: true }, { name: 'Reds', score: score[1], color: '#d8432f' }], Math.max(0, clock))
    hud.marker('ball', owner === p ? null : ball.position.clone().setY(ball.position.y + 0.9), { icon: 'ball' })
    if (clock <= 0) finish(ctx)
  },
  bot(ctx) {
    if (owner !== p) { ctx.bot.goTo(ball.position); if (owner && ctx.time.now % 1.5 < 0.02) ctx.bot.press('dodge'); return }
    ctx.bot.goTo({ x: rivals[2].position.x > 0 ? -2 : 2, z: half }); ctx.bot.hold('fire', half - p.position.z > 9)
  },
})

/** Computer players. team 1 attacks +Z, team -1 attacks -Z. */
function play(ctx, m, team, role) {
  if (still > 0) return m.steer(0, 0)
  const b = ball.position, goalZ = team * half, own = -goalZ, mine = owner && (team > 0 ? owner === p || mates.includes(owner) : rivals.includes(owner))
  if (role === 'keeper') {
    m.seek({ x: clamp(b.x * 0.35, -2.2, 2.2), z: own + team * 1.3 }, { stop: 0.15, speed: 6 }); m.face(b)
    if (owner === m && m.wait('throw', 0.5)) kick(ctx, m, { x: m.position.x * 3, z: own + team * 20 }, 16, 0.4)
    else if (b.distanceTo(m.position) < 1.7 && ball.speed > 7 && m.every('save', 0.8) && ctx.rng.chance(1.4 - ball.speed / 26)) { m.body.play('cheer'); ball.kick({ x: Math.sign(b.x || 1) * 9, z: own + team * 9 }, 9, { lift: 0.4 }); cooldown = 0.35; ctx.audio.play('impact', { at: b }); if (team < 0) ctx.hud.toast('Saved') }
    return
  }
  if (owner === m) {
    const left = Math.abs(goalZ - m.position.z), foe = team > 0 ? ctx.mobs.nearest(m.position, 2.2, (o) => rivals.includes(o)) : p.position.distanceTo(m.position) < 2.2 ? p : null
    m.seek({ x: m.data.lane ??= ctx.rng.range(-6, 6), z: goalZ }, { speed: 5.2 })
    if (left < 12 && m.every('shot', 0.7, 0.3)) shoot(ctx, m, team, ctx.num('rivalSkill') + ctx.rng.range(0.2, 0.5))
    else if (foe && m.every('pass', 1.4, 0.6)) pass(ctx, m, team > 0 ? p : rivals[role === 'front' ? 1 : 0])
    return
  }
  // One goes for the ball, the other keeps space.
  const chaser = team > 0 ? !mine && p.position.distanceTo(b) > m.position.distanceTo(b) : (role === 'front') === (rivals[0].position.distanceTo(b) < rivals[1].position.distanceTo(b))
  if (chaser && !mine) m.seek({ x: b.x + ball.velocity.x * 0.25, z: b.z + ball.velocity.z * 0.25 }, { stop: 0.2 })
  else m.seek({ x: b.x > 0 ? -6 : 6, z: clamp(b.z + team * (mine ? 7 : -5), -half + 5, half - 5) }, { stop: 0.8 })
}

function kick(ctx, who, to, speed, lift) {
  ;(who.body).play('kick', { seconds: 0.4 }); ball.kick(to, speed, { lift, by: who })
  owner = null; cooldown = 0.12; who.lost = ctx.time.now + 0.45; ctx.audio.play('kick', { at: ball.position })
}
function shoot(ctx, who, team, force) {
  const keeper = team > 0 ? rivals[2] : mates[1], side = who === p && Math.abs(p.velocity.x) > 1.5 ? -Math.sign(-p.velocity.x) : keeper.position.x > 0 ? -1 : 1
  kick(ctx, who, { x: side * ctx.rng.range(1.2, 2.3), z: team * half }, ctx.num('shotSpeed') * force * (who === p ? ctx.coin.effect('damage') : 1), 0.1 + force * 0.08); power = 0
}
function pass(ctx, from, to) { if (from === p) ctx.run.add(10); const v = to.velocity, d = from.position.distanceTo(to.position); kick(ctx, from, { x: to.position.x + v.x * 0.5, z: to.position.z + v.z * 0.5 }, clamp(d * 1.5, 9, 17), 0.06) }
function goal(ctx, ours) {
  if (still > 0) return
  score[ours ? 0 : 1]++; still = 2.4
  ctx.hud.banner(ours ? 'Goal' : 'They score', `${score[0]} : ${score[1]}`, 2); ctx.audio.play(ours ? 'goal' : 'whistle'); site.props.scoreboards?.forEach((s) => s.show(`${score[0]} : ${score[1]}`))
  if (ours) { ctx.run.add(1000); ctx.time.slow(0.35, 0.8); ctx.fx.burst({ at: ball.position, count: 60, color: ctx.theme.accent, color2: ctx.theme.primary, speed: 9, gravity: 7, life: 1.2, shape: 'star' }); p.body.play('cheer') }
  ctx.time.after(2, () => kickOff(ctx, ours ? -1 : 1))
}
function kickOff(ctx, team) {
  const spots = [[0, -2.6 - (team < 0 ? 4 : 0)], [6, -6], [0, -half + 1.4], [0, 3 + (team > 0 ? 4 : 0)], [-6, 7], [0, half - 1.4]]
  all.forEach((a, i) => { const at = [spots[i][0], 0, spots[i][1]]; if (a === p) p.teleport(at, 0); else { a.position.set(...at); a.velocity.set(0, 0, 0) } })
  ball.place([0, 0.2, 0]); owner = null; still = 0.8; cooldown = 0; ctx.audio.play('whistle')
}
function finish(ctx) {
  const won = score[0] > score[1]
  if (won) ctx.run.add(2000)
  ctx.run.end({ title: won ? 'You win the cage' : score[0] === score[1] ? 'A draw' : 'The Reds win', facts: { Result: `${score[0]} : ${score[1]}` } })
}
