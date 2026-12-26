# Night match (football)

Football, five against five, on a small pitch under floodlights with boards all around, so the ball never goes out. You steer one figure, always the one at the ball or nearest to it: pass, shoot, long ball, sprint, tackle, slide. The keepers dive by themselves. Alone it is a cup: up to six matches of two halves against sides that get better each time. A lost match ends the run. With others it is one match, 1 against 1 up to 5 against 5, with computers for everybody nobody steers.

Good for: football, soccer, futsal, a street or beach cup, penalties, and other games of two sides with one ball: handball, hockey on foot, basketball with a low hoop. Not for cars and a ball: that is `carball`. Works without changes, so keep it running after every edit.

Guides: ball, real-footballer, real, real-stadium, real-effects
Engine: players, physics

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, theme, controls, scoring limits, `params`, `match` | rename, recolour, tune |
| `main.js` | puts the parts together: seats, ball, coin effects, what one picture shows, test bot | change who plays |
| `match.js` | `POINTS`, `RIVALS`, the cup, kick-offs, goals, halves, what the screen says | change rules, points, opponents, messages |
| `touch.js` | everything between a figure and the ball: pass, long, shoot, tackle, slide, header, dribble, receive | change how the ball is played |
| `control.js` | the person at the stick: which figure he has, what the buttons mean | change the controls |
| `brains.js` | how computers play: who goes, covers, marks, stands free; shot, pass or run | change how good and how brave they are |
| `keeper.js` | the ones with the gloves: when they see a shot, how wrong they are, which corner they expect | change how they save. No shot may always go in and none never: try it from 6, 10, 14 and 20 metres |
| `figure.js`, `state.js` | one figure as numbers: running, turning, breath; all ten, who steers whom, who has the ball | change how they run |
| `puppet.js` | what of a side travels to the other screens | |
| `arena.js` | `walls`, `inside`, `GOAL`, `kickoffPlace` | change the shape of the pitch |
| `camera.js` | the eye beside the pitch | change the view |
| `people.js`, `look.js` | the ten bodies, `NUMBERS`; shirts, colours of boards and stands | change what they wear |
| `floor.js`, `shell.js`, `posters.js` | grass, lines, ball, marks; boards, nets, goals; the coin on the boards of the engine | change how the ground looks |
| `mood.js`, `feel.js`, `sounds.js`, `replay.js` | cheering; grass, crowd, whistle; every sound; a goal shown once more | change effects |
| `title.js`, `tips.js` | the picture behind the menu; hints for somebody new | |

## Theme

`primary` is the shirt of the player's side when he is alone, its end of the stands and its boards. `secondary` is the first opponent, then each of the `RIVALS` brings his own shirt. `accent` marks the own figure and the power of a shot. Keep the first two far apart. With others the sides wear the colours of the room. The logo of the coin is on every chest and its name runs along the boards.

## Params

All are read at the start of a run, except `pitchSize` and `ballSize`, which shape the ground once when the game loads.

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `matches` | 3 | matches in the cup, alone. 1 is a single match | 1 to 6 |
| `halfMinutes` | 2 | minutes of a half, alone. A draw goes on until somebody scores | 0.5 to 5 |
| `figures` | 5 | figures on each side, the keeper is one of them | 3 to 5 |
| `rivalSkill` | 0.1 | how good the others are in the first match, 0 to 1 | 0.05 to 0.95 |
| `skillStep` | 0.22 | how much better in each match after it | 0 to 0.3 |
| `mateSkill` | 0.6 | computers on the player's side | 0.05 to 0.95 |
| `roomSkill` | 0.5 | computers in a match with others | 0.2 to 0.9 |
| `keeperSkill` | 0.55 | both keepers. Low means many goals | 0.05 to 0.95 |
| `runSpeed` | 6 | metres a second | 4.5 to 8.5 |
| `sprintBoost` | 1.35 | how much faster a sprint is | 1.1 to 1.7 |
| `tiring` | 1 | how fast sprinting takes breath, 0 never | 0 to 3 |
| `shotPower` | 1 | speed of shots. The hardest is about 100 km/h | 0.7 to 1.3 |
| `passHelp` | 0.85 | how exact the player's kicks are, 1 never misses | 0.3 to 1 |
| `slides` | 1 | 0: nobody slides | 0 or 1 |
| `ballSize` | 0.13 | metres from its middle to its skin. A real one has 0.11 | 0.1 to 0.35 |
| `ballBounce` | 0.55 | what ground and boards leave of its speed | 0.3 to 0.82 |
| `gravity` | 1 | for the ball | 0.4 to 1.5 |
| `pitchSize` | 1 | 1 is 46 by 29 metres. The goals stay as they are | 0.8 to 1.3 |

Points are in `POINTS` in `match.js`. A goal is 500, a match won 1,000 and 600 more for each match before it, the cup 2,000. A first cup brings 1,000 to 8,000, a very good one about 25,000. If you raise points or add matches, raise `scoring.maxPerRun` and `scoring.maxPerSecond` with them: a win pays several things in one second.

## Dials and moments

The creator turns the dials in `manifest.json` without a build, and makes rules that wait for its moments. Keep their keys, keep each one read or called in the code, and add new ones for what you add. All moments are in `match.js`.

- `onGoal`: `goal`, `far-goal`, `air-goal`, `assist`, `hat-trick`, `golden-goal`, `let-in`
- `onOver`, alone only: `match-won`, `clean-sheet`, `cup-won`, `match-lost`
- `g.shots`: `shot`; `g.saves`: `save`; `g.won`: `tackle`; `g.passed`: `passes`

## Coin effects the code reads

| Key | Where | What it does |
|---|---|---|
| `speed` | `main.js`, `g.fit` | the figure the player steers runs faster. Keep it at 1.12 or less |
| `damage` | `main.js`, `g.fit` | how hard the player shoots. Keep it at 1.25 or less |
| `health` | `main.js`, `g.fit` | more breath for sprints |
| `skin` | `match.js`, `SEWN` | value 1 to 4 sews stripes, sash, hoops or halves onto the shirts of his side, and other boots for him |
| `gold` (tier unlock) | `main.js`, `boot` | gold boots |
| `lives` | `match.js` | one more try after a lost match |
| `score` | the engine | score multiplier for one run |

Between two matches of a cup the player can go to the dressing room, which is the shop. `g.fit()` reads the first three again afterwards. Any other key does nothing until you read it, in `startRun` or in `g.fit`, with `coin.effect(key)` (multiplies, 1 when not owned), `coin.bonus(key)` (adds, 0 when not owned) or `coin.unlocked(key)`.

## Safe ways to extend

**Other opponents.** Change `RIVALS` in `match.js`: name, shirt, second colour, pattern (`plain`, `stripes`, `sash`, `hoops`, `halves`). Stands and boards follow. Invent the names, never use real clubs, players or leagues.

**New points.** Call `pay(points, 'Why')` in `match.js`, only for something the player's own screen knows for sure: his goal in `onGoal` (`o.by === me.seat`), what his own figure did in `g.won`, `g.passed` or `g.shots`.

```js
// match.js, in onGoal, where the goal is yours: more for a hard shot
if (kmh > 95) { pay(200, 'Hard as a hammer'); ctx.moment('hard-shot') }   // and "hard-shot" in moments
```

**A strange ball.** Heavy, light or huge: `ballSize`, `ballBounce` and `gravity`. Another picture: `buildBall` in `floor.js`, what it returns is moved and turned by the engine. Something that pulls it: `ball.kick` from the figure that does it, never `ball.position`.

**A special shot.** Copy `shoot` in `touch.js`: `plan(f, 'shot', 0.16, 100, fn)` starts the move, and `send(f, x, y, z)` in `fn` is the moment the boot meets the ball. Bind a key in `setup` and ask for it in `control.js`.

**A rule for rough play.** `slide` and `tackle` in `touch.js` know when somebody falls: the event `trip`. For a card or a break give his figure a long `lock` there, on the screen that steers him (`g.mine(f)`).

**Another place.** Street, beach, hall: another `surface` and tint in `floor.js`, other boards in `shell.js`, fewer `rows` or a town instead of `stands` in `main.js`. Everything that moves asks `walls(p, n)` and `inside(o, r)` in `arena.js`. For a new shape write these first, then the picture. They must know nothing but the place, because the ball is played again from the past.

**Animals, robots or other people.** `people.js` makes the bodies with `footballer()`. Any body with `move(vx, vz)` and `update(dt)` can stand there, but only `footballer` kicks, dives and slides, so give another one moves for the names in `ACTS`.

**Another ball game.** Hockey: `GOAL` lower, a flat puck in `buildBall`, high `gravity`. Handball: let figures hold the ball as `keeper.js` does. Do one at a time and play after each.

## With other people

The same code plays alone and with up to 9 others. Read the guide `ball` before you change anything around the ball.

- `g.owner(f)` says which seat steers a figure, `g.mine(f)` whether that is this screen. Only then change where he is, his act or his breath.
- The first person of a side also thinks for the figures nobody has taken. When he leaves, the next one does, and `g.claims()` works that out on every screen alike.
- `Puppet.TRAVELS` names the numbers that travel: seven whole ones for each figure. What changes how he looks to others belongs into `packed` in `figure.js`.
- Kicks go through `send` in `touch.js`. The engine tells the others, and they do not believe a kick from far away.
- Goals, clock and kick-offs come from `room.ball` and `ball.start`. Never count goals yourself.
- Points, texts and moments only for `me`.
- `match` in the manifest lets the creator shape it: sides of 1 to 5, most goals until the time is up or first to so many, halves, overtime. Who has won is said by the engine.

## Keep

- Chance only from `ctx.rng` where it decides something, and nothing that decides may ask a body, the camera or the screen. A run that wins money is played again from its tape and has to come out the same. `Math.random` is for cheering, grass and sounds.
- Figures as numbers in `figure.js` and bodies in `people.js`. The bodies only read.
- The time between `plan` and `send`: without it boots miss the ball in the picture.
- Shirts in the colour of the side.
- `bot(ctx)` in `main.js`. Automatic tests play the game with it.
