# Ball: one ball for everybody in a match, goals, clock and kick-offs

`ctx.room.ball()` makes a ball that every screen sees at the same place and everybody can hit at once, also with 150 ms between two people. With `goals` the engine also keeps the score, the clock, kick-offs, halves and overtime. Alone it is the same code. For balls that only one player sees (golf, marbles) take `ctx.balls` from board.md.

How it works: every screen plays the same ball by itself. Whoever hits it does so on his own screen at once and says it with the time of the hit. The others go back to that moment, put the hit in and play forward again. So never move the ball yourself, never send where it is, and never decide a goal by looking where it lies.

## Make it, in startRun

```js
// startRun
ball = room.ball({
  radius: 1.6, mesh: ballModel, gravity: 14, bounce: 0.6, most: 60, walls,
  goals: [{ side: 0, in: (p) => p.z < -HL - 1.6 }, { side: 1, in: (p) => p.z > HL + 1.6 }],
  onHit: (h) => { if (h.sure || h.by.me) ctx.audio.play('kick', { at: h.at, volume: Math.min(1, h.force / 25) }) },
})
```

| Option | Meaning |
|---|---|
| `radius`, `mesh` | metres. The engine moves and turns the mesh, add your own light or shadow to it. |
| `gravity`, `bounce`, `most` | metres per second squared (default 22), what is left of the speed after a wall (0.6), the fastest it can fly (60). |
| `walls(p, n)` | the inside of the arena as one function: writes into `n` the direction away from the nearest wall and returns how far that wall is from `p`, below 0 behind it. Numbers only, no state: it is asked for the past as well. Without it the ball hits the boxes of `ctx.physics`. |
| `hit` | `{ push: 0.5, lift: 0.4, strength: (seatNumber) => 1 }`: how much harder than physics would have it, how much of that goes up, and how strong one player is, for a coin effect. |
| `goals` | `side` is the side that **defends** it, `in(p)` is true when the whole ball is over the line. |
| `onHit({ by, at, normal, force, sure })` | for sounds and sparks. `sure: false` is a guess about somebody else, right nearly always. Give points only when `by.me`. |
| `onWall(at, normal, force)` | the same for walls and the floor. |

Who can hit it: every vehicle or figure that belongs to a seat (`room.bind`, `ctx.vehicle`, `ctx.thirdPerson`). They are boxes. A thing that turns in the air says itself what it is: `solid = { p, q, v, w, half: { x, y, z } }`, and `struck(n, force, stuck)` is called when the ball pushes back.

To read, never to write: `ball.position, velocity, spin, speed`, `ball.held` (lies still before a kick-off), `ball.last` (the seat that hit it last), `ball.touchedBy(step)`, `ball.ahead(0.8)` (where it will be in 0.8 seconds if nobody touches it, for computers and for a mark on the floor).

- `ball.kick([vx, vy, vz], { by: seat, spin })`: a shot by hand, for somebody on foot or a special move. Only the screen of `by` may do it. Ask first whether he stands close enough. A game where the ball is only ever driven into says `kicks: false`: then a changed browser cannot shoot it either. Without that, a kick of somebody else counts from about 4 metres away. For people on foot give `kicks: (by, at, from, late) => Math.hypot(at[0] - from.x, at[2] - from.z) < 2.6 + late * 0.17`: `by` is the seat, `at` where the ball was, `from` where he stood on this screen, `late` up to 12 steps by which that is a guess. Too strict, and honest kicks on a slow line are lost.
- `ball.place([x, y, z], until)`: it lies here until so many seconds of `ctx.time.now`. In startRun or `room.on` only, on every screen. With goals the engine does it.

## The match, once in startRun

```js
// startRun
ball.start({
  minutes: 4, halves: true, extra: true, count: 3, cheer: 3,
  onKickoff: ({ first }) => { for (const c of cars) if (first || room.mine(c.seat)) c.teleport(placeOf(c), c.seat.side ? Math.PI : 0) },
  onGoal: (g) => { if (g.by?.me) { ctx.run.add(500); ctx.moment('goal') } ctx.hud.banner(g.by ? `Goal by ${g.by.name}` : 'Own goal') },
  onOver: ({ winner }) => { if (!room.together) ctx.run.end({ title: winner === room.me.side ? 'You win' : 'Lost' }) },
})
```

- `minutes`, `to` (first to so many goals), `halves`, `extra` (a draw goes on until somebody scores). In a match that a creator has shaped his format decides these, not your numbers.
- `onKickoff`: put everybody in his place when it is the `first` one, because that runs in startRun and has to be the same on every screen. Later put only what `room.mine(seat)` says is yours. Until the countdown is over the ball is `held`, so let nobody drive.
- `onGoal(g)`: `side` that scored, `by` and `assist` (seats or null), `at`, `speed`, `n`. It runs on every screen with the same goal. `onNet(side)` comes a moment earlier, on this screen only: for the net and the crowd, never for points.
- `onWhistle(part)`, `onOver({ winner })`. With others the room ends the match, so call `run.end()` only alone. For a next match alone call `ball.start()` again.
- `ball.score.goOn()`: alone, the next kick-off comes now instead of at the end of `cheer`. For a button that ends a replay. With others it does nothing.
- `ball.score`: `of(side)`, `clock` (seconds left, or played in overtime), `counts` (true when the clock runs down), `phase` (`count, play, goal, break, over`), `starts` (seconds until the kick-off), `part`, `list` of goals.
- Show it: `ctx.hud.scoreboard([{ name, score, color, me }, ...], clock)`. Names and colours of sides: `room.sideName(side)`, `seat.color`.

**A goal is believed when the side that takes it says so.** So nobody can give himself one, and the site can pay prizes for matches with goals. A goal that is given away and that all others have not seen is taken back at the end of `cheer`, so read the score from `ball.score` each time and do not add it up in `onGoal`. The engine does all of that. You only have to leave the ball alone.

## manifest.json

```json
"rooms": [{ "way": "versus", "as": "fight", "most": 8, "line": "Up to {n} players and one ball. Most goals win.", "bots": true }],
"match": { "most": 8, "side": 4, "goals": [{ "is": "most" }, { "is": "first" }], "beaten": ["back"], "has": ["bots", "goals"] }
```

With `"goals"` in it there are two sides in every match, also when the creator has shaped no way to play of his own. `seat.side` is 0 or 1 from the first line of startRun, so put everybody in his place by it.

`"goals"` in `has` says that a match can be won by goals. `most`: the most when the time is up. `first`: so many first.

## Alone

`room.alone('fight', 0, 2)` first in startRun: one person, two on each side. The third number is how many stand beside him. Then `room.fill(4)`. Computers are seats like everybody else, call them what they are in your game with `seat.called = { name: 'Harbour', color: '#2f6fb5' }`. With others that does nothing.

## A whole game

```js
import { clayMaterial, defineGame, vehicle, THREE } from '@ploot/engine'
import manifest from './manifest.json'
const HW = 26, HL = 40, H = 14, GW = 11, GH = 9 // half width, half length, height, half goal, height of a goal
/** A box with a pocket at each end. n points away from the nearest wall. */
function walls(p, n) {
  const z = Math.abs(p.z), s = p.z < 0 ? -1 : 1, x = p.x < 0 ? -1 : 1, mouth = Math.abs(p.x) < GW && p.y < GH
  let d = p.y; n.set(0, 1, 0)
  const near = (far, a, b, c) => { if (far < d) { d = far; n.set(a, b, c) } }
  near(H - p.y, 0, -1, 0); near(HW - Math.abs(p.x), -x, 0, 0)
  if (mouth && z > HL - 2) { near(GW - Math.abs(p.x), -x, 0, 0); near(GH - p.y, 0, -1, 0); near(HL + 5 - z, 0, 0, -s) } else near(HL - z, 0, 0, -s)
  return d
}
let ball, karts
/** Gets behind the ball and pushes it towards the goal of the others: gas and steering, both -1 to 1. */
function drive(k) {
  const at = ball.ahead(Math.min(1.2, k.position.distanceTo(ball.position) / 26)), goal = k.seat.side ? -HL : HL, l = Math.hypot(at.x, at.z - goal) || 1
  const close = Math.hypot(at.x - k.position.x, at.z - k.position.z) < 7, x = close ? at.x : at.x + (at.x / l) * 3, z = close ? at.z : at.z + ((at.z - goal) / l) * 3
  let turn = Math.atan2(x - k.position.x, z - k.position.z) - k.yaw; turn = Math.atan2(Math.sin(turn), Math.cos(turn))
  return ball.held ? [0, 0] : [Math.abs(turn) > 2.2 ? -1 : 1, Math.max(-1, Math.min(1, -turn * 2.2))]
}
export default defineGame({
  manifest,
  setup(ctx) {
    ctx.physics.add({ at: [0, -2, 0], size: [HW * 2 + 20, 2, HL * 2 + 30] })
    for (const s of [1, -1]) {
      ctx.physics.add({ at: [s * (HW + 1), 0, 0], size: [2, H, HL * 2 + 4] }); ctx.physics.add({ at: [0, 0, s * (HL + 6)], size: [GW * 2 + 4, H, 2] })
      for (const x of [1, -1]) ctx.physics.add({ at: [x * (GW + (HW - GW) / 2), 0, s * (HL + 1)], size: [HW - GW, H, 2] })
    }
  },
  startRun(ctx) {
    const { room, run, hud } = ctx
    room.alone('fight', 0, 2)
    karts = room.fill(room.together ? 8 : 4).map((seat, i) => Object.assign(room.bind(ctx.vehicle({ model: vehicle('kart', { main: seat.color }), at: [i * 4 - 8, 0, seat.side ? 30 : -30], yaw: seat.side ? Math.PI : 0, player: seat.me, topSpeed: 26 }), seat), { seat }))
    ball = room.ball({ radius: 1.6, mesh: new THREE.Mesh(new THREE.SphereGeometry(1.6, 32, 20), clayMaterial({ color: '#f4f1ea' })), gravity: 14, walls, goals: [{ side: 0, in: (p) => p.z < -HL - 1.7 }, { side: 1, in: (p) => p.z > HL + 1.7 }] })
    ball.start({
      minutes: 3,
      onKickoff({ first }) { const n = [0, 0]; for (const k of karts) { const i = n[k.seat.side]++, s = k.seat.side ? 1 : -1; if (first || room.mine(k.seat)) k.teleport({ x: (i - 0.5) * 7, y: 0, z: s * (26 + i * 4) }, k.seat.side ? Math.PI : 0) } },
      onGoal(g) { hud.banner(g.by ? `Goal by ${g.by.me ? 'you' : g.by.name}` : 'Own goal'); if (g.by?.me) { run.add(500); ctx.moment('goal') } },
      onOver({ winner }) { if (!room.together) run.end({ title: winner === room.me.side ? 'You win' : winner === null ? 'A draw' : 'Lost' }) },
    })
  },
  update(dt, ctx) {
    const { room, hud } = ctx, { score } = ball
    for (const k of karts) { k.enabled = !ball.held; if (!k.driven && room.mine(k.seat)) k.control(...drive(k)) }
    hud.scoreboard([0, 1].map((s) => ({ name: s === room.me.side ? 'You' : 'They', score: score.of(s), me: s === room.me.side })), Math.ceil(score.clock))
  },
  bot(ctx) { const k = karts?.find((x) => x.driven); if (k && ball) { const [gas, turn] = drive(k); ctx.bot.move(turn, gas) } },
})
```

Cars that jump, fly and drive up walls, a goal shown once more, a pitch and computers that play well: the `carball` template has them. People who pass, dribble and shoot, keepers with gloves, and a side of five steered by one person or by five: the `football` template.

## Mistakes

1. `ball.position.set(...)`: the next hit throws it back. Use `kick`, or `place` on every screen.
2. A second score of your own. Ask `ball.score`, or two screens will say different things.
3. Points in `onGoal` without `if (g.by?.me)`: then all get them.
4. `walls` that asks `ctx.time` or something that moves. The ball is played again from the past, and it has to come out the same.
5. A goal shown and the players still driving into the empty net: stop shooting at it with `ball.score.phase !== 'play'`.
