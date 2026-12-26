# Playing together: ctx.room

Up to 8 people in one match, and up to 24 where `match` in the manifest says so. The page finds them, draws names, the countdown, who is here and the result. The engine carries figures, enemies, shots, pickups and points from screen to screen. **There is one way through the code**: alone, `ctx.room` is a room with one seat and everything below works the same. Do not write a second game for others.

## manifest.json

```json
"rooms": [
  { "way": "versus", "as": "race", "most": 8, "line": "Up to {n} drivers in one race.", "bots": true },
  { "way": "team", "most": 4, "line": "Up to {n} hold the gate together.", "bots": false }
]
```

- `way`: `team` (one goal, everybody helps) or `versus`. `as`, only for versus: `race` (first at the goal), `fight` (points until the time is up), `last` (whoever is beaten is out, one is left), `turns` (two at a table, `most: 2`).
- `side: 2`, only for `last`: people win in pairs. `line` is for the page, `{n}` becomes the number. `bots: true` when computers can fill empty places.
- List only what is built. Each way is played by two of the game's own bots before the version goes live, so `bot(ctx)` has to move, fight and score.

## Matches that the creator shapes

Next to `rooms` a game can say what its matches can be made of. Then the creator puts own ways to play together from it: duo against duo, three sides of four, best of five, one strong one against all.

```json
"match": { "most": 8, "side": 4, "goals": [{ "is": "last" }, { "is": "most" }, { "is": "first" }], "beaten": ["out", "back"], "has": ["bots", "help", "ring", "rounds", "uneven", "roles"] }
```

- `most`: people in one match. `side`: so many of one side have room beside each other at the start. `goals`: `last` (left over), `most` (points or beaten rivals when the time is up), `first` (so many of them first), `finish` (first at the goal), `game` (together against the computer), `waves` (so many of them together, `room.format.goal.n`), `boss` (together against one). The last three the game ends itself, with `run.end()` of the host. `beaten`: `out`, `back`.
- `has`: `bots`, `help` (friends help each other up), `ring`, `rounds`, `uneven` (one against all), `roles`, `find` and `climb` (weapons to find, or a better one for everybody beaten), `all` (in a race the places of a whole side count), `goals` (`most` and `first` count goals of `room.ball`).
- The engine does it for figures on foot: sides, colours, who can be hurt, coming back, lives, helping up, rounds, health and strength of a role, counting and the end. Vehicles are yours: give a kart `seat.color`, and do not let somebody hit `seat.side` of his own.
- `room.format` is null in a match nobody has shaped. Else read from it only what the game itself has to do: `room.format.kit` and `room.format.goal`. `seat.side`, `seat.role`, `seat.beats`, `room.round` and `room.won` say the rest.
- **Every round is a new startRun** in the same match, with other dice. What a round leaves behind has to go there.
- List only what works. Two small matches of it are played before the version goes live: rounds, and sides to the end.

## Four rules

1. **startRun makes the same world on every screen.** Chance only from `ctx.rng`, never a different number of calls for different players. What depends on `room.me` (the own start, the own weapon) comes last.
2. **Everybody moves only himself.** The host's browser also moves enemies and computers. `room.mine(thing or seat)` says whether this browser may.
3. **What appears** comes from startRun, `ctx.waves`, `room.on` or a function of `room.shared`. `mobs.add` or `pickups.add` anywhere else is an error, because only one screen would have it.
4. **What happens to others** goes through `room.send` and is changed in `room.on`, on every screen in the same order.

`on, shared, bind, body, fill, ground` belong into startRun. A new match runs startRun again, so reset every variable of the module there.

## What works by itself

- `ctx.firstPerson`, `ctx.thirdPerson`, `ctx.runner` and `ctx.vehicle` are seen by everybody. A person on foot gets a figure from the engine, or yours: `room.body((seat) => humanoid({ color: seat.color }))`.
- `ctx.mobs`, `ctx.waves` and `ctx.pickups`: every screen has them, the host thinks for them, and `m.target` is the nearest person. `m.hurt()` works on every screen, and points for a kill go to whoever did it.
- **People against you are mobs too** in `fight` and `last`: they stand in `ctx.mobs.list` (`m.seat` is theirs), so rays, `fx.shoot` with `hits: 'enemy'` and `m.hurt(20, { from })` hit them. Friends are never hit.
- Beaten: in `fight` you stand up again after 3 seconds, as a team a friend helps you up, in `last` you are out and watch. Never move, heal or revive a beaten player yourself.
- `last` has a ring that closes. In startRun say where: `room.ground(x, z, radius)`. The engine draws it, hurts whoever is outside, and ends the match. `room.zone` has `{ x, z, r }` for your bot. A game that ends the match itself, with a storm or a chase, says `room.ground(0, 0, Infinity)` and has no ring.
- `hud.choose, dialog, inventory` do not stop the others. After 15 seconds the first choice is taken.

Not yet with others: `ctx.topDown, flyer, armor, duel, crowd, path, balls`. With `room.inStep` also `ctx.path` and `ctx.crowd`.

## The calls

- `room.together`: false alone. `room.host`: this browser runs enemies and computers. It can change at any moment, so never keep it in a variable.
- `room.seats`, `room.me`: `{ n, name, color, me, bot, out, side, score, player }`. `n` is 0 to 23 and no place in a list. Whoever has the same `side` is a friend. `player` is the figure or vehicle.
- `room.comeBack({ after: 5, at: (seat) => place, while: (seat) => heart[seat.side] > 0 })`: whoever is beaten comes back by himself, in every way to play. `at`: where, else far from the others. While `while` says no he is out in `last`. It has to say the same on every screen, so count what it asks for in `room.on`.
- `room.carry((w) => { w.u8(phase) }, (r) => { phase = r.u8() })`: for somebody who comes late, what stands now instead of everything that has happened. `w.u8, u16, u32`, read back in the same order. For a world people change all the time. What it covers is sent with `brief: true`.
- `room.doubt(seat)`: he keeps something that all others have counted as gone. Whoever more than half of the others doubt cannot win. Say it only after some seconds.
- `room.lastSeconds`: how long a `last` can take, 0 elsewhere. `room.ground(x, z, r, { from: 0.6, middle: true })`: the ring stays quiet for that share of it, and closes on this very place.
- `room.fill(n)`: adds computers up to n seats and returns all seats, the same list everywhere. On foot the engine plays them. Vehicles you drive yourself: `if (seat.bot && room.mine(seat)) kart.control(...)`. Somebody can leave or take over a computer's place in the middle of a match, so ask again in every update.
- `room.starts([{ at: [x, y, z], turn }, ...])`: deals the places out, far from each other, gives back yours and brings people back there. At least 8. In a shaped match a side starts beside each other, so leave 3 m around each.
- `room.hands` on foot without a weapon: `{ raise: 0 to 3, slide: 0 or 1, act: 0 to 3, acts: 0 to 7 }` are free for what your own figure does, like gliding or cheering. The others read them in `seat.player.pose`. `room.lateOf(seat)`: so many seconds ago is what you see of him.
- `room.settingMinutes`: what the creator has set, 0 when nothing. `room.lasting(2.5)` in startRun: so long a `fight` takes when he has set nothing. `player.onPlaced = (at) => { ... }` runs when somebody comes late and takes the place of a computer: put him there.
- `room.alone('last', minutes, 2)`, or `'fight'`, first in startRun: somebody alone plays the same match against computers at once, here with two on each side. 0 minutes: the game ends it itself. `seat.called = { name, color }` gives a computer a name of your game. Together both do nothing.
- `room.bind(thing, seat, ['stage', 'drift'])`: this vehicle or figure belongs to that seat. The names are own numbers and booleans that travel with it.
- `room.ball({ radius, mesh, walls, goals })`: one ball for everybody, with goals, clock, kick-offs and overtime. Everybody sees it in the same place and hits it at once. All about it is in ball.md. Without a ball of yours in a match, `most` counts points.
- `room.brain((seat, me) => ({ step(dt) { ... } }))`: a computer on foot thinks what your game says, instead of what the engine says. Move `me.position` and `me.yaw` (`ctx.physics.moveCharacter`), hit with `m.hurt(20, { from, by: seat.n })`. It runs on the host only. `room.helps(seat, friend, dt)` in every step while it kneels beside a friend who lies there.
- `room.send(name, data, { as, to, now })`: small data, numbers and short ids like `'red-key'`, never sentences. `as: seat` speaks for a computer, only on the host. `now: true` runs here at once, for things only this player can do. `brief: true`: nobody who comes later needs it, a swing or a roll. Without it everything you send is told again to whoever comes late, so use it for what happens all the time.
- `room.count((seat) => points)`, in startRun: when every screen can count what everybody has, because it sees all moves in `room.on`. Then `seat.score` and the places come from it, and nobody is believed about his own points. With `{ shown: true }` behind it the engine leaves out its line with the points of the sides, because the game shows them itself.
- `room.at`, in `room.on`: the second of the match at which it was said, the same on every screen. Ask this whenever a time decides, because `ctx.time.now` stands still in a tab nobody looks at.
- `room.on(name, (data, from) => { ... })`: runs on every screen. Points, sounds and texts for one player: `if (from.me)`. The engine calls `'left'` and `'joined'` with the seat as `from`, and `'beaten'` with `(by, who)`: `by` is a number of a seat or null.
- `const open = room.shared('open', (n) => { ... })`: the host calls `open(3)`, it runs everywhere with the same dice. Elsewhere it does nothing. Outside startRun and `room.on` it returns null, so keep what it makes in a variable inside the function. `{ brief: true }` as third argument as with send.
- `room.state.gate = 80`: what the host counts in update, at most 4 KB. Only `if (room.host)`. Never change it inside `room.on`.

## In step: hundreds of walkers, only orders travel

For tower defence and everything else where people give orders and an army walks by itself. Every screen counts the whole game in the same steps of 1/60 second. Only what somebody orders is sent, and it counts on every screen in the same step, about a third of a second after the press, so show at once that it was ordered. Alone it runs at once.

```js
// in startRun
world = ctx.room.inStep({
  paths: [road],
  step(dt) { waves(dt); towers(dt) },
  orders: { build: ([c, r], by) => { const cell = map.get(c, r); if (cell && !cell.blocked && gold[by.n] >= 70) { gold[by.n] -= 70; put(cell, by.n) } }, joined: (_, by) => { gold[by.n] ??= 200 }, left: (_, by) => {} },
  save: () => ({ gold, towers: towers.map((t) => [t.c, t.r, t.owner, t.cool]), foes: road.walkers.map((w) => [w.data.kind, ...w.state]) }),
  load(d) { /* clear everything, then build it from d. For a walker: road.send(kind).state = state */ },
})
// in update
world.run()
if (pressed) world.order('build', [cell.c, cell.r])
```

- In `step` and `orders` everything has to come out the same everywhere: chance from `ctx.rng`, time from `dt` or `world.at` (steps so far), nothing that depends on `room.me`, on the camera or on `ctx.time`. What is only seen or heard may depend on `by.me`.
- Together the engine does not move the walkers of `paths`: call `road.walk(dt)` first in `step` when `room.together`.
- Orders come from other browsers. Check every number, and take the price in the order, not at the press. Two want the same place: the first gets it.
- `save` gives everything that counts, as plain numbers, short ids and lists of at most 255, and `load` builds it again. Somebody who comes late gets it. `settle()` can end what cannot be saved, like shots in the air. The engine compares all screens every ten seconds. What most of them have is right, and with two the host, and whoever has something else gets the state again.
- `world.waits`: the state has not come yet. Say so and take no presses.
- Do not mix it with `mobs`, `waves`, `pickups`, `room.shared` or `room.state`. Example: `crew.js` in `towers`.

## The end

- `ctx.run.add` and the score are each player's own.
- `race`: at the goal every player calls `ctx.run.end({ time: seconds })`. The shorter time wins, without `time` the higher score. The others drive on. `room.arrived = (seat, seconds) => ...` in startRun says whether this screen believes somebody else: false when he was never seen near the goal, or was faster than anybody can be. When a computer comes in, write `seat.came = seconds`, so the list at the end shows it too.
- `fight`: ends when the time is up, the most points win. For "first to 20" call `run.end()` in `room.on`, so every screen says it. In a shaped match the engine counts that and ends it, so ask `if (!room.format)` first.
- `last`: never call `run.end`. `team`: only the host's `run.end()` counts, for all.
- `turns`: `ctx.run.end({ won: true })`, on the other screen `false`. `null` is a draw. Nobody plays for a person whose connection is gone, or his rival could: `seat.bot` stays false, and `room.on('left')` and `room.on('joined')` say when to show it. After a minute the engine ends the duel, and whoever stayed has won, whatever the points say.

## Example: a fight, also with computers

```js
import { defineGame, Mob } from '@ploot/engine'
import manifest from './manifest.json'
let player, gun, wait, chests
export default defineGame({
  manifest,
  setup(ctx) { ctx.world.ground({ size: 90 }); ctx.nav({ area: 40 }) },
  startRun(ctx) {
    const { room, rng, pickups } = ctx
    room.fill(6)
    room.ground(0, 0, 38)
    chests = Array.from({ length: 5 }, () => ({ at: [rng.range(-20, 20), 0, rng.range(-20, 20)], open: false }))
    room.on('chest', (i, from) => {
      if (chests[i].open) return
      chests[i].open = true // the first one in the common order has it
      pickups.add({ kind: 'heart', at: chests[i].at, onTake: () => player.heal(40) })
      if (from.me) ctx.run.add(25)
    })
    room.on('beaten', (by) => { if (by === room.me.n) ctx.run.add(100) })
    const a = (room.me.n / 8) * Math.PI * 2
    player = ctx.firstPerson({ at: [Math.sin(a) * 26, 0, Math.cos(a) * 26], yaw: a + Math.PI, health: 100 })
    gun = ctx.viewModel('rifle'); wait = 0
  },
  update(dt, ctx) {
    const { room, input } = ctx
    chests.forEach((c, i) => { if (!c.open && Math.hypot(player.position.x - c.at[0], player.position.z - c.at[2]) < 1.5) room.send('chest', i) })
    wait -= dt
    if (!player.dead && wait <= 0 && input.down('fire')) {
      wait = 0.12; gun.kick(0.8); ctx.audio.play('rifle')
      const hit = ctx.physics.raycast(player.eye, player.forward, 80, { layers: ['world', 'prop', 'enemy'] })
      if (hit?.owner instanceof Mob) hit.owner.hurt(14, { from: player.position, point: hit.point })
    }
    gun.update(dt, { speed: player.speed, grounded: player.grounded, aim: 0, lookX: player.turned.x, lookY: player.turned.y })
  },
})
```

Cards: `room.deal([deck, deck], { cards: 3, least: 1, of: ['1', '2'] })` shuffles one pile per seat where nobody can look. `room.on('dealt', (piles) => ...)` gives your own pile with names and the other one as nulls. Play card 4 of your pile with `room.send('play', 4, { open: 4 })`, and every screen gets its name and its real place: `room.on('play', (i, seat, card, place) => ...)`. Compare that place with the card he should have drawn, or a changed browser plays one from the bottom. Up to 500 different names. `room.turn(seat, 30)` shows whose turn it is, `room.on('timeup', ...)` runs on that player's screen. Shuffle nothing with `ctx.rng`: everybody can count along. A whole game like this: `cards/versus.js`.

## Mistakes

1. Something changes in `update` for everybody although only one screen saw the reason. Send it.
2. Points in `room.on` without `if (from.me)`: then all get them.
3. A player holds a flag or sits in a car and leaves. Free it in `room.on('left', (_, seat) => ...)`.
4. A list of names, a countdown, a waiting room, a chat, a "you won against" text: the page and the engine have them. In a match Enter opens the chat of the page, so give your own actions other keys. A game that binds Enter keeps it, and the chat takes T.
5. `Math.random`, `Date.now`, or `ctx.rng` in an effect only one player sees. For looks take `Math.random`, for the world `ctx.rng`.
