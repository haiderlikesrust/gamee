import { clamp, THREE } from '@ploot/engine'
import { kickoffPlace } from './arena.js'

// The rules around the ball: a cup alone, one match with others, what is worth points, and what the screen says about it.

export const POINTS = { goal: 500, assist: 200, save: 250, shot: 60, far: 150, high: 250, hat: 400, wreck: 100, first: 40, clean: 400, win: 1000, winMore: 600, cup: 2000 }
/** Who waits in the cup, one after the other. The colour is the paint of their cars. */
export const RIVALS = [['Harbour', '#2f6fb5'], ['Quarry', '#c79a2e'], ['Nightshift', '#6b4fa3'], ['Rust Valley', '#9a5a2c'], ['Northwind', '#2f8f86'], ['Overtime', '#a8a9ad']]
const HALVES = { first: 'First half', second: 'Second half', extra: 'Overtime. The next goal wins', whole: '' }
const P = new THREE.Vector3(), V = new THREE.Vector3(), W = new THREE.Vector3()

export function createMatch(ctx, g) {
  const { hud, run, room } = ctx, { ball, arena, cars, player } = g, alone = !room.together, mine = player.home
  const cup = { n: 0, of: alone ? Math.max(1, Math.round(ctx.num('matches'))) : 1, goals: 0, saves: 0, assists: 0, won: 0, scored: 0, kicks: 0, best: 0 }
  let lastTouch = null, over = false, was = 0, shown = '', fast = 0
  const score = ball.score, names = {}, colors = {}
  /** Without a reason in words the points only run up in the corner: a message for every small thing would lie over the ball. */
  const pay = (points, why, big = false) => { const got = run.add(points); if (got > 0 && why) hud.toast(`${why} +${Math.round(got)}`, { tone: 'good', seconds: big ? 2.2 : 1.5 }) }

  const begin = (again = false) => {
    if (!again) cup.n++
    const rival = RIVALS[(cup.n - 1) % RIVALS.length]
    names[mine] = alone ? 'You' : room.sideName(mine); colors[mine] = g.colorOf(mine)
    for (const s of score.sides) if (s !== mine) { names[s] = alone ? rival[0] : room.sideName(s); colors[s] = alone ? rival[1] : g.colorOf(s) }
    if (alone) for (const c of cars) { if (c.home !== mine) { c.model.paint(rival[1]); c.mind.skill = clamp(ctx.num('rivalSkill') + ctx.num('skillStep') * (cup.n - 1), 0, 1) } }
    if (alone) for (const c of cars) if (c !== player) c.seat.called = { name: c.home === mine ? 'Team' : rival[0], color: colors[c.home] }
    g.repaint?.(colors); g.pads.reset(); cup.scored = 0; over = false
    ball.start({ minutes: ctx.num('matchMinutes'), halves: false, count: 3, cheer: 4.6, onKickoff, onGoal, onNet, onWhistle, onOver })
  }

  function onKickoff({ part, first }) {
    // The first one is part of startRun, so every screen puts everybody in his place. Later each only his own.
    const n = {}, of = {}; for (const c of cars) of[c.home] = (of[c.home] ?? 0) + 1
    for (const c of cars) { const i = (n[c.home] = (n[c.home] ?? 0) + 1) - 1, k = kickoffPlace(arena, c.home, i, of[c.home], cup.kicks); c.place = i; if (!first && !room.mine(c.seat)) continue; c.put(k, k.yaw); c.wrecked = 0; c.fuel = Math.max(c.fuel, Math.min(c.most, ctx.num('boostStart'))); if (first) c.fuel = Math.min(c.most, ctx.num('boostStart')) }
    cup.kicks++; lastTouch = null; g.replay?.clear(); was = 9; g.net = null; player.camera?.reset(); player.camera && (player.camera.show = null)
    if (first) hud.banner(alone ? (cup.of > 1 ? (cup.n === cup.of ? 'Final' : `Match ${cup.n} of ${cup.of}`) : 'Kick-off') : 'Kick-off', alone ? `Against ${names[1 - mine]}` : HALVES[part] || 'Most goals win', 2)
    else if (part !== g.part && HALVES[part]) hud.banner(HALVES[part], '', 2)
    g.part = part; g.feel?.kickoff()
  }
  function onNet(side) { g.net = { side, at: ball.position.clone(), t: ctx.time.now, speed: ball.speed }; g.feel?.net(side, ball.position, ball.velocity) }
  function onGoal(o) {
    const ours = o.side === mine, by = o.by, me = by === player.seat, says = me ? 'Goal' : !by ? 'Own goal' : ours ? `Goal by ${by.name}` : `${names[o.side]} score`
    /** What was special about it stands under the word, not beside it. */
    const extras = []
    if (me) { const t = lastTouch; if (t?.me && Math.abs(t.z - (mine ? -1 : 1) * arena.HL) > 75) extras.push('from far away'); if (t?.me && t.y > 6.5 && !t.floor) extras.push('out of the air'); if (cup.scored === 2) extras.push('three in this match') }
    g.scoredAt = ctx.time.now; hud.banner(says, `${[`${Math.round(o.speed * 3.6)} km/h`, ...extras].join(', ')}${o.assist ? `, set up by ${o.assist === player.seat ? 'you' : o.assist.name}` : ''}`, 2.6)
    g.feel?.goal(o); ctx.time.after(1.5, () => { if (score.phase === 'goal') g.replay?.start(1 - o.side, 2.9) })
    if (me) {
      cup.goals++; cup.scored++; cup.best = Math.max(cup.best, Math.round(o.speed * 3.6)); ctx.moment('goal', cup.goals)
      pay(POINTS.goal)
      const t = lastTouch
      if (t?.me) { if (Math.abs(t.z - (mine ? -1 : 1) * arena.HL) > 75) { pay(POINTS.far); ctx.moment('far-goal') } if (t.y > 6.5 && !t.floor) { pay(POINTS.high); ctx.moment('air-goal') } }
      if (cup.scored === 3) { pay(POINTS.hat); ctx.moment('hat-trick') }
    } else if (o.assist === player.seat && ours) { cup.assists++; pay(POINTS.assist); ctx.moment('assist') } else if (ours) pay(100)
    else ctx.moment('let-in')
    if (score.part === 'extra' && ours) ctx.moment('golden-goal')
  }
  function onWhistle(part) { hud.banner(part === 'first' ? 'Half-time' : score.of(mine) === score.of(1 - mine) ? 'Overtime' : 'Full time', part === 'first' ? '' : `${score.of(mine)} : ${score.of(1 - mine)}`, 2.4); g.feel?.whistle() }
  function onOver({ winner }) {
    if (!alone || over) return
    over = true
    const ours = score.of(mine), theirs = score.of(1 - mine)
    if (winner === mine) {
      cup.won++; pay(POINTS.win + POINTS.winMore * (cup.n - 1), 'Match won', true); ctx.moment('match-won', cup.n)
      if (!theirs) { pay(POINTS.clean, 'Nothing let in'); ctx.moment('clean-sheet') }
      const last = cup.n >= cup.of
      hud.banner(last && cup.of > 1 ? 'The cup is yours' : 'You win', `${ours} : ${theirs}`, 3.2); ctx.audio.play('win'); g.feel?.won()
      if (last) { if (cup.of > 1) { pay(POINTS.cup, 'Cup won', true); ctx.moment('cup-won') } ctx.time.after(2.6, () => run.end({ title: cup.of > 1 ? 'You won the cup' : 'You won the match' })) } else ctx.time.after(3.4, () => between())
      return
    }
    ctx.moment('match-lost'); g.feel?.lost()
    if (run.useLife()) { hud.banner('Lost, but not out', `One more try against ${names[1 - mine]}. ${run.lives ? `${run.lives} left` : 'That was the last one'}`, 3.4); ctx.time.after(4, () => begin(true)); return }
    hud.banner(`${names[1 - mine]} win`, `${ours} : ${theirs}`, 3); ctx.audio.play('lose')
    ctx.time.after(2.4, () => run.end({ title: cup.of > 1 ? (cup.n === cup.of ? 'Lost in the final' : `Out in match ${cup.n}`) : 'Lost' }))
  }

  /** Between two matches of the cup there is time for the pit, where the coin of the game is spent. */
  function between() {
    const next = RIVALS[cup.n % RIVALS.length][0], go = () => { g.fit(); begin() }
    if (!hud.hasShop) return go()
    hud.choose({
      title: `${cup.won} of ${cup.of} won`, sub: cup.n + 1 === cup.of ? `${next} wait in the final` : `${next} are next`,
      cards: [{ name: 'Next match', text: `Against ${next}`, icon: 'flag' }, { name: 'To the pit', text: `Spend ${ctx.coin.symbol} on your car`, icon: 'cart' }],
      onPick: (_, i) => { if (!i || !hud.openShop(go)) go() },
    })
  }

  /** Whether a ball with this speed goes into the goal of a side when nobody touches it any more. */
  const heads = (p, v, w, side) => {
    P.fromArray(p); V.fromArray(v); W.fromArray(w)
    const z = side ? 1 : -1; if (V.z * z < 2) return false
    for (let i = 0; i < 150; i++) { ball.line.fly(P, V, W); if (P.z * z > arena.HL + 0.5) return true; if (V.z * z < 0) return false }
    return false
  }
  /** My own car has hit the ball. */
  function touched(h) {
    const t = ball.line.touches.at(-1); if (!t) return
    const me = h.by === player.seat
    if (h.sure || me) lastTouch = { me, y: h.at.y, z: player.position.z, floor: player.grounded && player.normal.y > 0.8 }
    if (!me || t.seat !== player.seat.n || score.phase !== 'play') return
    fast = Math.max(fast, Math.hypot(...t.v))
    if (!g.touchedOnce) { g.touchedOnce = true; if (!cup.first) { cup.first = true; pay(POINTS.first) } }
    if (heads(t.p, t.u, t.w, mine) && !heads(t.p, t.v, t.w, mine) && ctx.time.now - (g.saved ?? -9) > 3) { g.saved = ctx.time.now; cup.saves++; pay(POINTS.save, 'Saved', true); ctx.moment('save', cup.saves); g.feel?.save() }
    else if (heads(t.p, t.v, t.w, 1 - mine) && ctx.time.now - (g.shot ?? -9) > 2.5) { g.shot = ctx.time.now; pay(POINTS.shot); ctx.moment('shot') }
  }

  function show() {
    // Three, two, one. The engine of every car is already running.
    if (score.phase === 'count') { const s = Math.ceil(score.starts); if (s !== was && s <= 3 && s > 0) { was = s; if (s < 3) hud.banner(String(s), '', 0.8); ctx.audio.tone({ note: 60, seconds: 0.12, volume: 0.4, type: 'triangle' }) } } else if (was > 0) { was = 0; hud.banner('Go', '', 0.6); ctx.audio.tone({ note: 72, seconds: 0.3, volume: 0.5, type: 'triangle' }); g.touchedOnce = false }
    const t = score.clock, clock = score.part === 'extra' ? `+${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : score.counts ? Math.ceil(t) : Math.floor(t), key = `${clock}|${score.of(0)}|${score.of(1)}|${names[0]}`
    if (key !== shown) { shown = key; hud.scoreboard([mine, 1 - mine].map((s) => ({ name: names[s], score: score.of(s), me: s === mine, color: colors[s] })), clock) }
    if (score.counts && score.phase === 'play' && t < 10.02 && t > 0 && Math.ceil(t) !== g.beep) { g.beep = Math.ceil(t); ctx.audio.tone({ note: 67, seconds: 0.07, volume: 0.35, type: 'triangle' }) }
  }
  const facts = () => ({ Goals: cup.goals, Saves: cup.saves, Assists: cup.assists, ...(alone && cup.of > 1 ? { 'Matches won': `${cup.won} of ${cup.of}` } : {}), 'Hardest shot': fast ? `${Math.round(fast * 3.6)} km/h` : 'None' })
  return { begin, touched, show, facts, pay, cup, get mine() { return mine }, get over() { return over } }
}
