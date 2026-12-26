import { clamp } from '@ploot/engine'
import { kickoffPlace, way } from './arena.js'
import { kitOf } from './look.js'

// The rules around the ball: a cup alone, one match with others, what is worth points, and what the screen says about it.

export const POINTS = { goal: 500, setUp: 120, shot: 40, far: 150, air: 200, hat: 400, save: 80, ball: 30, passes: 100, clean: 400, win: 1000, winMore: 600, cup: 2000 }
/** Who waits in the cup, one after the other: name, shirt, second colour and pattern. All of them are invented. */
export const RIVALS = [['Harbour', '#2458b8', '#f2f2ee', 'plain'], ['Quarry', '#e0b21c', '#16181d', 'stripes'], ['Nightshift', '#5b3a9c', '#e9e4f5', 'sash'], ['Greenway', '#0f8a4a', '#f4f4f0', 'hoops'], ['Northwind', '#e8ebee', '#20262e', 'halves'], ['Old Mill', '#15171c', '#e2572b', 'stripes']]
/** What a bought look sews onto the shirts of the own side. Their colour stays, so that everybody knows who is who. */
const SEWN = ['stripes', 'sash', 'hoops', 'halves']
const PARTS = { first: 'First half', second: 'Second half', extra: 'Golden goal. The next one wins', whole: '' }

export function createMatch(ctx, g) {
  const { hud, run, room } = ctx, { ball, figs, me } = g, alone = !room.together, mine = me.seat.side, s = way(mine), score = ball.score
  const cup = { n: 0, of: alone ? Math.max(1, Math.round(ctx.num('matches'))) : 1, goals: 0, saves: 0, tackles: 0, passes: 0, won: 0, scored: 0, best: 0 }
  const names = {}, colors = {}
  let over = false, was = 0, shown = '', row = 0, from = 0, kind = '', setUp = -99, beep = 0
  const pay = (points, why, big = false) => {
    if (!g.here()) return
    const got = run.add(points), say = () => hud.toast(`${why} +${Math.round(got)}`, { tone: 'good', seconds: big ? 2.2 : 1.4 }); if (got <= 0) return
    // While the word stands over the pitch, nothing is written across it.
    if (score.phase === 'goal') ctx.time.after(2.7, say); else say()
  }

  const begin = (again = false) => {
    if (!again) cup.n++
    const rival = RIVALS[(cup.n - 1) % RIVALS.length], badge = ctx.signs?.picture('logo') ?? null, kits = []
    names[mine] = alone ? 'You' : room.sideName(mine); colors[mine] = g.colorOf(mine); names[1 - mine] = alone ? rival[0] : room.sideName(1 - mine); colors[1 - mine] = alone ? rival[1] : g.colorOf(1 - mine)
    // Two shirts of nearly the same colour: the others change theirs.
    if (alone && g.alike(colors[0], colors[1])) colors[1 - mine] = g.alike(colors[mine], '#f1f1ee') ? '#1b1e24' : '#f1f1ee'
    const sewn = (side) => { const k = Math.max(0, ...g.puppets.filter((p) => p.seat.side === side && p.seat.there).map((p) => Math.round(p.seat.look('skin')))); return k > 0 ? SEWN[(k - 1) % SEWN.length] : 'plain' }
    kits[mine] = kitOf(colors[mine], null, sewn(mine), badge); kits[1 - mine] = alone ? kitOf(colors[1 - mine], colors[1 - mine] === rival[1] ? rival[2] : null, rival[3], badge) : kitOf(colors[1 - mine], null, sewn(1 - mine), badge)
    if (alone) { const q = clamp(ctx.num('rivalSkill') + ctx.num('skillStep') * (cup.n - 1), 0, 1); g.tune.skills[1 - mine] = q; g.tune.paces[1 - mine] = clamp(0.87 + q * 0.24, 0.87, 1); g.tune.keepers[1 - mine] = clamp(ctx.num('keeperSkill') - 0.12 + q * 0.4, 0, 1); for (const p of g.puppets) if (p !== me) p.seat.called = { name: rival[0], color: colors[1 - mine] } }
    g.repaint(colors, kits); cup.scored = 0; over = false; g.part = null; for (const team of figs) team[0].learns = team[0].habit = 0
    ball.start({ minutes: ctx.num('halfMinutes') * 2, halves: true, extra: true, count: 2, cheer: 5, onKickoff, onGoal, onNet, onWhistle, onOver })
  }

  function onKickoff({ part, first }) {
    const last = score.list.at(-1), first_ = part !== g.part ? (part === 'second' ? 1 : 0) : last ? 1 - last.side : 0
    g.kicks = first_; g.opened = false; g.kicked = ctx.time.now + 2; g.pass = null; g.holder = null; g.last = null; g.lastOf = [null, null]; row = 0
    // The first one is part of startRun, so every screen puts everybody in his place. Later each only his own.
    for (const team of figs) for (const f of team) { if (!first && !g.mine(f)) continue; const k = kickoffPlace(g.arena, f.side, f.i, f.side === first_); f.put(k.x, k.z, k.yaw); if (first) f.breath = 1; else f.breath = Math.min(1, f.breath + 0.4) }
    g.control.reset(); if (!room.together || me.seat.there) g.control.take(figs[mine][figs[mine].length - 1]); g.brains.clear(); g.mood.clear(); g.replay.clear(); g.people.jump(figs); was = 9; g.net = null; g.camera.show = null; g.camera.reset()
    if (first) hud.banner(alone ? (cup.of > 1 ? (cup.n === cup.of ? 'Final' : `Match ${cup.n} of ${cup.of}`) : 'Kick-off') : 'Kick-off', alone ? `Against ${names[1 - mine]}` : PARTS[part] || 'Most goals win', 2)
    else if (part !== g.part && PARTS[part]) hud.banner(PARTS[part], '', 2)
    g.part = part
  }
  function onNet(side) { g.net = { side, at: ball.position.clone(), v: ball.velocity.clone(), w: ball.spin.clone(), t: ctx.time.now }; g.feel.net(side, ball.position, ball.velocity) }
  function onGoal(o) {
    const ours = o.side === mine, by = o.by, here = g.here(), my = by === me.seat && here, f = g.lastOf[o.side], kmh = Math.round(o.speed * 3.6)
    g.mood.goal(o.side, f ?? figs[o.side].at(-1)); g.feel.goal(o.side)
    // The points for it stand in the banner: a line above it would lie across the word.
    const got = my && ours ? Math.round(run.add(POINTS.goal)) : 0
    hud.banner(!by ? 'Own goal' : ours ? (my ? 'Goal' : `Goal by ${by.name}`) : alone ? `${names[o.side]} score` : `Goal by ${by.name}`, `${kmh} km/h${o.assist ? `, set up by ${o.assist === me.seat ? 'you' : o.assist.name}` : ''}${got ? `, +${got}` : ''}`, 2.6)
    ctx.time.after(1.9, () => { if (score.phase === 'goal') g.replay.start(1 - o.side, 2.7) })
    if (my && ours) {
      cup.goals++; cup.scored++; cup.best = Math.max(cup.best, kmh); ctx.moment('goal', cup.goals)
      if (Math.abs(from - s * g.arena.HL) > 19 && from) { pay(POINTS.far, 'From far away'); ctx.moment('far-goal') }
      if (kind === 'header' || kind === 'volley') { pay(POINTS.air, 'Out of the air'); ctx.moment('air-goal') }
      if (alone && ctx.time.now - setUp < 7) { pay(POINTS.setUp, 'Well set up'); ctx.moment('assist') }
      if (cup.scored === 3) { pay(POINTS.hat, 'Three goals in a match', true); ctx.moment('hat-trick') }
    } else if (o.assist === me.seat && ours && here) { pay(POINTS.setUp * 2, 'Assist', true); ctx.moment('assist') } else if (ours) pay(100, 'Your side scores')
    else ctx.moment('let-in')
    if (score.part === 'extra' && ours && here) ctx.moment('golden-goal')
  }
  function onWhistle(part) { hud.banner(part === 'first' ? 'Half-time' : score.of(mine) === score.of(1 - mine) ? 'Golden goal' : 'Full time', part === 'first' || score.of(mine) !== score.of(1 - mine) ? `${score.of(mine)} : ${score.of(1 - mine)}` : 'The next one wins', 2.4); g.feel.whistle(true) }
  function onOver({ winner }) {
    g.mood.over(winner)
    if (!alone || over) return
    over = true
    const ours = score.of(mine), theirs = score.of(1 - mine)
    if (winner === mine) {
      cup.won++; pay(POINTS.win + POINTS.winMore * (cup.n - 1), 'Match won', true); ctx.moment('match-won', cup.n)
      if (!theirs) { pay(POINTS.clean, 'Nothing let in'); ctx.moment('clean-sheet') }
      const last = cup.n >= cup.of
      hud.banner(last && cup.of > 1 ? 'The cup is yours' : 'You win', `${ours} : ${theirs}`, 3.2); ctx.audio.play('win'); g.feel.won()
      if (last) { if (cup.of > 1) { pay(POINTS.cup, 'Cup won', true); ctx.moment('cup-won') } ctx.time.after(3, () => run.end({ title: cup.of > 1 ? 'You won the cup' : 'You won the match' })) } else ctx.time.after(3.8, () => between())
      return
    }
    ctx.moment('match-lost'); g.feel.lost()
    if (run.useLife()) { hud.banner('Lost, but not out', `One more try against ${names[1 - mine]}. ${run.lives ? `${run.lives} left` : 'That was the last one'}`, 3.4); ctx.time.after(4, () => begin(true)); return }
    hud.banner(`${names[1 - mine]} win`, `${ours} : ${theirs}`, 3); ctx.audio.play('lose')
    ctx.time.after(2.8, () => run.end({ title: cup.of > 1 ? (cup.n === cup.of ? 'Lost in the final' : `Out in match ${cup.n}`) : 'Lost' }))
  }

  /** Between two matches of the cup there is time for the changing room, where the coin of the game is spent. */
  function between() {
    const next = RIVALS[cup.n % RIVALS.length][0], go = () => { g.fit(); begin() }
    if (!hud.hasShop) return go()
    hud.choose({
      title: `${cup.won} of ${cup.of} won`, sub: cup.n + 1 === cup.of ? `${next} wait in the final` : `${next} are next`,
      cards: [{ name: 'Next match', text: `Against ${next}`, icon: 'flag' }, { name: 'Changing room', text: `Spend ${ctx.coin.symbol} on your player`, icon: 'cart' }],
      onPick: (_, i) => { if (!i || !hud.openShop(go)) go() },
    })
  }

  /** A figure of this side has shot. */
  g.shots = (f) => {
    if (f.side !== mine || g.owner(f) !== me || !g.here()) return
    kind = f.kick ?? ''; from = f.z; g.tips.did('shot'); const c = g.touch.crossing(1 - mine)
    if (c && Math.abs(c.x) < g.arena.GW && c.y < g.arena.GH) { pay(POINTS.shot, 'Shot on goal'); ctx.moment('shot') }
  }
  /** The ball has reached the mate it was meant for. */
  g.passed = (f) => { if (f.side !== mine || g.owner(f) !== me || !g.here()) return; cup.passes++; row++; setUp = ctx.time.now; g.tips.did('pass'); if (row === 5) { pay(POINTS.passes, 'Five passes in a row'); ctx.moment('passes') } }
  g.won = (f) => { if (f !== me.fig || !g.mine(f)) return; cup.tackles++; g.tips.did('tackle'); pay(POINTS.ball, 'Ball won'); ctx.moment('tackle') }
  g.saves = (f, v, held) => { g.feel.save(held); if (f.side === mine && g.owner(f) === me && v > 11 && g.here()) { cup.saves++; pay(POINTS.save, 'Your keeper saves'); ctx.moment('save', cup.saves) } }

  function show() {
    if (score.phase === 'count') { const c = Math.ceil(score.starts); if (c !== was && c <= 2 && c > 0) was = c } else if (was > 0) { was = 0; g.feel.whistle() }
    const t = score.clock, clock = score.part === 'extra' ? `+${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : score.counts ? Math.ceil(t) : Math.floor(t), key = `${clock}|${score.of(0)}|${score.of(1)}|${names[0]}`
    if (key !== shown) { shown = key; hud.scoreboard([mine, 1 - mine].map((x) => ({ name: names[x], score: score.of(x), me: x === mine, color: colors[x] })), clock) }
    if (score.counts && score.phase === 'play' && t < 5.02 && t > 0 && Math.ceil(t) !== beep) { beep = Math.ceil(t); ctx.audio.tone({ note: 67, seconds: 0.07, volume: 0.3, type: 'triangle' }) }
  }
  const facts = () => ({ Goals: cup.goals, Passes: cup.passes, 'Balls won': cup.tackles, Saves: cup.saves, ...(alone && cup.of > 1 ? { 'Matches won': `${cup.won} of ${cup.of}` } : {}), 'Hardest goal': cup.best ? `${cup.best} km/h` : 'None' })
  return { begin, show, facts, pay, cup, lost() { row = 0 }, get over() { return over } }
}
