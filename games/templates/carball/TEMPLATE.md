# Floodlight cup (carball)

Football with cars in a closed arena at night, under floodlight. Cars boost, jump, flip, fly and drive up the walls, and push one big ball into the goal of the others. Alone it is a cup: up to six short matches against computers that get better each time, two cars on each side. A lost match ends the run. With others it is one match, 1 against 1 up to 4 against 4, with computers in the empty places.

Good for: cars and a ball, car football, hockey or basketball with vehicles, bumper cars with a goal, robots or ships that push something into a gate. Works without changes, so keep it running after every edit.

Guides: ball, real, real-stadium, real-effects
Engine: players, vehicle, physics

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, theme, controls, scoring limits, `params`, `match` | rename, recolour, tune |
| `main.js` | puts the parts together: who drives, who bumps into whom, fuel, wrecks, coin effects, test bot | change who plays and what cars do to each other |
| `match.js` | `POINTS`, `RIVALS`, the cup, kick-offs, goals, saves, what the screen says | change rules, points, opponents, messages |
| `car.js` | `Car`: driving on any wall, boost, jump, flip, flying, `bump` | change how driving feels |
| `pilots.js` | `share` (who goes, waits, keeps), `drive` (the driver's brain) | change how computers play |
| `arena.js` | `walls`, `GOAL`, `kickoffPlace`, `backPlace` | change the shape |
| `pads.js` | `PAD`, the fields with fuel | move or add fields |
| `camera.js` | the eye behind the car, on the ball or on the road | change the view |
| `shell.js`, `floor.js`, `look.js` | walls, glass, nets, running boards, goals, wet floor with its lines, ball; the colours of the two ends | change how the hall looks |
| `posters.js` | the coin on boards of the engine, when there are any | |
| `dress.js`, `skins.js` | nozzles, fire, wings, `SKINS` | change what cars wear |
| `feel.js`, `sounds.js` | sparks, the bang of a goal, steam, crowd, horn; every sound | change effects |
| `streaks.js` | thin lines of light behind fast cars and the ball | change how speed looks |
| `replay.js` | shows a goal once more. Alone the jump button goes on, see `score.goOn()` | |
| `title.js`, `tips.js` | the picture behind the menu; hints for somebody new | |

## Theme

`primary` is the player's side when he is alone: cars, his end of the hall, boards and fans. `secondary` is the other side before the first match, then each of the `RIVALS` brings his own colour. `accent` is fuel: fields, meter, arrow to the ball. Keep the first two far apart. `ground` and `fog` hardly show. The hall is always lit by its lamps, whatever time of day or weather a rule brings: see `ctx.light.set` in `main.js`. Without a graphics card there is another `exposure`, so look at both when you change the light.

## Params

All are read at the start of a run, except `arenaSize` and `ballSize`, which shape the hall once when the game loads.

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `matches` | 3 | matches in the cup, alone. 1 is a single match | 1 to 6 |
| `matchMinutes` | 2.5 | minutes of a match, alone. A draw goes on until somebody scores | 1 to 6 |
| `teamSize` | 2 | cars on each side, alone | 1 to 4 |
| `rivalSkill` | 0.2 | how good the others are in the first match, 0 to 1 | 0.05 to 0.95 |
| `skillStep` | 0.17 | how much better in each match after it | 0 to 0.3 |
| `mateSkill` | 0.55 | computers on the player's side | 0.05 to 0.95 |
| `roomSkill` | 0.5 | computers in a match with others | 0.2 to 0.9 |
| `topSpeed` | 36 | metres a second without boost. With it 60 percent more | 26 to 46 |
| `acceleration` | 34 | metres a second gained each second from standing | 20 to 50 |
| `boostPower` | 30 | push of the boost. Gravity on cars is 22, so under 24 nobody flies | 18 to 45 |
| `boostUse` | 30 | fuel a second, a full tank is 100 | 5 to 60 |
| `boostStart` | 40 | fuel everybody has at least at a kick-off | 0 to 100 |
| `jumpPower` | 10.5 | metres a second upward | 7 to 16 |
| `gravity` | 1 | for cars and ball | 0.4 to 1.5 |
| `ballSize` | 2.4 | metres from its middle to its skin | 1.4 to 4 |
| `ballBounce` | 0.62 | what a wall leaves of its speed | 0.3 to 0.88 |
| `hitPower` | 1 | how much harder than physics a car hits | 0.3 to 2.2 |
| `arenaSize` | 1 | 1 is 180 by 120 metres. The goals stay as they are | 0.75 to 1.3 |
| `wrecks` | 1 | 1: a hit far above top speed takes a car out for three seconds | 0 or 1 |

Points are in `POINTS` in `match.js`. A goal is 500, a match won 1,000 and 600 more for each match before it, the cup 2,000. A first cup brings 1,000 to 7,000, a very good one about 25,000. If you raise points or add matches, raise `scoring.maxPerRun` and `scoring.maxPerSecond` with them. A win pays several things in one second.

## Dials and moments

The creator turns the dials in `manifest.json` without a build, and makes rules that wait for its moments. Keep their keys, keep each one read or called in the code, and add new ones for what you add.

- `match.js`, `onGoal`: `goal`, `far-goal`, `air-goal`, `hat-trick`, `assist`, `let-in`, `golden-goal`; `touched`: `save`, `shot`; `onOver`, alone only: `match-won`, `clean-sheet`, `cup-won`, `match-lost`
- `main.js`: `tank-filled` (a big field), `wreck`, `wrecked`

## Coin effects the code reads

| Key | Where | What it does |
|---|---|---|
| `speed` | `main.js`, `g.fit` | multiplies the player's top speed. Keep it at 1.1 or less |
| `damage` | `main.js`, `g.fit` | how hard the player's car hits the ball. Keep it at 1.3 or less |
| `health` | `main.js`, `g.fit` | a larger tank: 100 plus the bonus, 250 at most |
| `skin` | `skins.js` | value 1 to 9 picks wing, roof, metal and colour of the fire from `SKINS` |
| `gold` (tier unlock) | `dress.js` | gold nozzles |
| `lives` | `match.js` | one more try after a lost match |
| `score` | the engine | score multiplier for one run |

Between two matches of a cup the player can go to the pit, which is the shop. `g.fit()` reads the first three again afterwards. Any other key does nothing until you read it, in `startRun` or in `g.fit`, with `coin.effect(key)` (multiplies, 1 when not owned), `coin.bonus(key)` (adds, 0 when not owned) or `coin.unlocked(key)`.

## Safe ways to extend

**Other opponents.** Change `RIVALS` in `match.js`: a name and the paint of their cars. The hall takes the colour by itself. Invent the names, never use real clubs.

**New points.** Call `pay(points, 'Why')` in `match.js`, only for something the player's own screen knows for sure: his goal in `onGoal` (`o.by === player.seat`), his touch in `touched`.

```js
// match.js, in onGoal, where the goal is yours: more for a hard shot
if (o.speed > 45) { pay(200, 'Hard as a hammer'); ctx.moment('hard-shot') }   // and "hard-shot" in moments
```

**More fuel fields.** One line in `createPads` in `pads.js`. `add(kind, x, z)` puts it in all four corners, 0 keeps it on the middle line. Picture and computers follow.

**A puck instead of a ball.** Keep the physics round and change only the picture in `buildBall` in `floor.js`: what it returns as `mesh` is moved and turned by the engine. For a flat puck raise `gravity` in `room.ball` in `main.js` and lower `ballBounce`, so it stays down.

**Other vehicles.** `carModel('sports', { color, dirt })` in `main.js` takes the kinds of the guide real-nature. The body that touches the ball stays the box `HALF` in `car.js`, whatever it looks like. With another shape seat the parts of `dress.js` anew.

**Another hall.** Everything asks `walls(p, n)` in `arena.js`: cars, ball, camera, trails and the picture in `shell.js`. Change the numbers `HW, HL, H, R, C` or `GOAL` and all follow. For a new shape write the function first, then the picture. It must know nothing but the place, because the ball is played again from the past.

**A new rule.** The state of the cup is `cup` in `match.js`, that of the parts is `g`. For something that lies on the pitch and is taken, copy how `pad` works in `main.js`: `room.send` by whoever takes it, and `room.on` on every screen.

## With other people

The same code plays alone and with up to 7 others. Read the guide `ball` before you change anything around the ball.

- Each browser drives its own car, the host also those of computers. Ask `room.mine(c.seat)` before you change where a car is, its speed or its fuel.
- `Car.TRAVELS` names the numbers that travel with a car. What changes how it drives or looks to others belongs in there.
- Goals, clock and kick-offs come from `room.ball` and `ball.start`. Goals are believed when the side that takes them says so. Never count goals yourself.
- Points, texts and moments only for `player`.
- `match` in the manifest lets the creator shape it: sides of 1 to 4, most goals until the time is up or first to so many, halves, overtime. `room.sideName` and `seat.color` name and paint the sides. Who has won is said by the engine.

## Keep

- `Car` instead of `ctx.vehicle`. The stock vehicle knows no walls, jumps or flying.
- Chance only from `ctx.rng` where it decides something. A run that wins money is played again from its tape and has to come out the same. `Math.random` is for sparks and sounds.
- `solid` and `struck` in `car.js`: through them the ball knows the car.
- Paint of the body for the side. A skin changes the rest, so that friend and rival can be told apart.
- `bot(ctx)` in `main.js`. Automatic tests play the game with it.
