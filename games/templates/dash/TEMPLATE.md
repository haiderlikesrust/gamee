# Night run over the rooftops (dash)

Endless run in three lanes, seen from behind the runner. A courier crosses rooftops, a freight yard and a loading hall, in rain at night unless the theme says otherwise. He jumps, slides, changes lanes, runs along walls and takes ramps to a high road that pays more. Four power-ups, three small goals at a time, a speed that keeps rising. A drone follows him: the first mistake brings it close, the next one ends the run.

Good for: endless runners, chases, escapes, parkour, couriers, trains and freight, neon or rainy cities, delivery games, "how far can you get". Works without changes, so keep it running after every edit.

Guides: models
Engine: sculpt, players, physics

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, theme, controls, scoring limits, `params` | rename, recolour, tune |
| `main.js` | connects the parts, points, best distance, weather | change rules and points |
| `rows.js` | the sections: `start` (the first roof, the same in every run), `roof`, `yard`, `hall`, `gap`, `wallGap`, `upper`, `express`, `row` | change what comes and in which order |
| `course.js` | the course as plain data and the calls that add to it | add a new kind of piece |
| `place.js` | turns data into models: `LOOKS`, what stands beside the way | give a district other obstacles or scenery |
| `looks-roof.js`, `looks-yard.js` | every model, `jumpMark` and `duckMark` | change how things look |
| `colors.js` | lamps, jacket, steel and floors from the theme | nothing |
| `dasher.js` | `Dasher`: moves, mistakes, camera | change moves |
| `poses.js` | the run cycle and `POSES` | change the animation |
| `body.js` | the figure, `JACKETS` | change the character |
| `powers.js`, `gear.js` | what power-ups do, `POWERS` and their models | add a power-up |
| `missions.js` | `GOALS`, in the order in which everybody gets them, three at a time | add goals |
| `chaser.js` | the drone and its search light | change who follows |
| `display.js` | goals, bars, `TIPS` for new players, `PLACES` on the screen | change words and layout |
| `feel.js` | sounds, sparks and shaking for every move | change how a move feels |
| `sky.js` | `TIMES` and `AIR`: light for every time of day and every weather | change the mood |
| `city.js`, `rain.js`, `lights.js` | houses and skyline, rain, snow and embers, lamps | change the world around the way |
| `title.js` | the title picture, the machine that sells for the coin, `stand()` | change the title |
| `wet.js`, `paint.js`, `stock.js` | mirror floor, photographs on every model, many copies in one draw | nothing |
| `bot.js` | plays the game in automatic tests | teach it a new move |
| `match.js`, `others.js`, `looks-goal.js` | playing together: rules, figures and computers, the goal | see "With other people" |
| `posters.js` | the coin on boards, on the first roof and on the gantries (`ctx.signs`) | move or add signs |

## Theme

`accent` is every lamp, the fuses and the lit edges of ramps and walls. It sets the mood of the whole picture. Keep it unlike red (jump), white (slide) and light blue (cells of the high road). `primary` is the first jacket, a very dark one is lifted a little so the runner stays visible. `secondary` is painted steel: cranes, shunters, conveyors. `ground` is the roof, a little of it goes into the other floors. `sky` and `fog` colour the night, `fog` also tints the far city.

`time` and `weather` all work, from the manifest, from the creator and from a rule in the middle of a run: `night`, `dawn`, `day`, `dusk` and `clear`, `fog`, `rain`, `snow`, `embers`. `sky.js` turns each pair into light, haze, wet or white floors, lamps and lit windows, and glides from one to the next. The game was made for `night` and `rain`. By day the lamps are pale, so keep the lit marks on obstacles bright. Read `ctx.sky.time` and `ctx.sky.weather`, never the theme, when something has to follow them.

## Params

Change them in `manifest.json`. Nothing else needs an edit.

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `startSpeed`, `fullSpeed` | 11.5, 23 | metres per second at the start and later | 8 to 15, 16 to 28 |
| `speedMetres`, `speedCreep` | 1150, 0.0011 | how soon the speed comes, and what every further metre adds | 600 to 2500, 0 to 0.002 |
| `rowSecondsEasy`, `rowSecondsHard`, `hardAtMetres` | 1.3, 0.84, 2600 | seconds between two rows, at first and from that distance on | 1 to 1.8, 0.76 to 1.3, 800 to 6000 |
| `laneSnap` | 15 | how fast a lane change is | 10 to 20 |
| `jumpHeight` | 1.5 | metres | 1.2 to 2.2 |
| `airSeconds`, `airSecondsFast` | 0.7, 0.58 | time of a jump, slow and at full speed | 0.55 to 0.85, 0.5 to 0.7 |
| `slideSeconds` | 0.68 | time of a slide | 0.5 to 0.9 |
| `wallHeight` | 1.55 | metres above the edge on a wall | 1.2 to 1.8 |
| `leadFull`, `leadPerSecond` | 100, 6 | distance to the drone and how fast it grows again | 80 to 300, 2 to 25 |
| `tripCost`, `bumpCost`, `crashCost`, `fallCost` | 55, 34, 70, 70 | what a mistake costs. Two that add up to more than `leadFull` end the run | 20 to 100 |
| `metrePoints`, `fusePoints`, `cellPoints`, `closePoints`, `missionPoints` | 1, 10, 50, 25, 500 | points | `fusePoints` 0 to 20, `missionPoints` 0 to 1000 |
| `closeSeconds` | 0.28 | a lane change this late counts as a last moment dodge | 0.2 to 0.4 |
| `multiplierMax` | 5 | three goals done add one, up to this | 1 to 6 |
| `fuseReach` | 1.05 | metres from which a fuse is picked up | 0.9 to 1.6 |
| `powerEveryMetres` | 210 | metres between two power-ups | 120 to 600 |
| `magnetSeconds`, `doubleSeconds`, `jetSeconds`, `shieldSeconds` | 9, 11, 5.5, 16 | how long they last | 4 to 20, `jetSeconds` 3 to 8 |
| `magnetReach`, `jetHeight` | 11, 6 | metres. Under a roof a jet flies at 4.2 (`INDOORS` in `course.js`) | 6 to 16, 5 to 7 |
| `roofBlocks`, `yardMetres`, `hallMetres` | 3, 270, 170 | length of the districts | 1 to 8, 120 to 500, 100 to 400 |
| `teach` | true | hints for a new player. Each one goes away once the player has made that move. They are words only, the way is the same with and without them | |
| `seed` | 0 | 0 lays a new course every run, any other number always the same course and goals | whole numbers |
| `raceMetres` | 1200 | how long a race with others is | 600 to 3000 |
| `cameraBack`, `cameraHeight` | 5.7, 3.2 | metres behind and above the runner | 4.5 to 7.5, 2.6 to 4 |
| `wetness` | 1 | water on the floors in rain | 0 to 1.3 |

Rows, gaps and walls are worked out from the speed and the time of a jump, so there is always a way through when you change them.

The limits in `scoring` are worked out for a perfect run with every dial at its widest, double points, all items and the best tier (1.9 together): about 180 points a second before multipliers. If you raise a point value, the end of a dial or the speed, raise `scoring.maxPerSecond` by the same factor.

## Every run that counts starts the same

A run can count in a contest, so nothing from an earlier run may help there. It begins with no multiplier, the first three goals of `GOALS` and the first roof that `start()` in `rows.js` lays, where the drone catches nobody. `save.start` in `main.js` holds the multiplier and how far the goals have come: the engine empties it for a run that counts, and fills it for whoever presses "Continue", whose run counts nowhere. `save.keep` holds the best distance and the hints a player no longer needs, and neither changes a run. What the player owns and the tier are the coin's part and stay. If you add something that grows, a level, a purse or a map, put it into `start` of `ctx.save`, never into a variable of your own.

Everybody gets the same luck too. What brings points or takes time comes out of a bag: `c.deal('climb', [1, 1, 1, 0, 0])` in `rows.js` gives a climb three times out of five, never five times without one. Use `c.deal(name, answers)` for whatever you add there, and `rng` only for what does not matter for the score. With `rng.chance()` everywhere the luckiest courses were worth two and a half times the unluckiest.

## Dials and moments

The creator turns the dials in `manifest.json` without a build, and makes rules that wait for its moments. Keep their keys, keep each one read or called in the code, and add new ones for what you add.

- `startRun` in `main.js`: `fuse-chain`, `blue-cell`, `power-up`, `jet-flight`, `goal-done`, `goals-done`
- `score` in `main.js`: `high-road`, `half-kilometre`, `flawless-stretch`, `train-passed`, `yard-reached`, `hall-reached`, `drone-near`, `drone-shaken`
- `heard` in `main.js`: `wall-run`, `shield-save`, `close-dodge`, `mistake`, `edge-caught`

What a rule does here: `speed` makes the runner faster (`hurry` in `dasher.js`, jumps and slides get shorter by the same). `heal` gives lead on the drone back, through `ctx.onHeal` in `setup`. A life puts him back on his feet with a full lead. `damage` is in `without`: nobody is hit in this game. If you add somebody who can be hit, use `ctx.run.boost('damage')` there and take the word out of `without`.

A rule in words often asks for a power-up or for lead on the drone:

```js
// setup in main.js. The ids are in the task.
ctx.onRule('free-magnet', () => powers.take('magnet', true))  // 'magnet', 'double', 'jet' or 'shield'. true: a gift is not the moment power-up
ctx.onRule('head-start', () => { runner.gain(0.5); ctx.hud.toast('Half of your lead is back', { tone: 'good' }) })
```

## With other people

Up to 8 run over the same roofs, laid from the same dice (`course.js` is plain data, so every screen and every computer has the same). The game alone is untouched: everything for a match is in `match.js`, `others.js` and `looks-goal.js`, and `match` in `main.js` is null alone.

- `race`: first at the goal, `raceMetres` away. `last`: the lead comes back slower and slower, then it shrinks, so the drone gets everybody in about 150 seconds or in the minutes the creator has set. `fight`: most points when the time is up, with the goals of the game.
- Only in `last` somebody is out. Else `runner.stays` in `match.js` lets the drone hold him for two seconds, and he runs on. Whoever is out watches: `watch()` in `main.js` lays the roofs where the others are.
- Fuses, power-ups and the drone are everybody's own, each on his own screen. Nobody can push or stop somebody else. What one runner should do to others goes through `room.send` and `room.on`.
- The others wear the jacket of their seat (`jacketOf`). `figure` in `others.js` shows them: `POSE` and `room.hands` say whether somebody flies, runs along a wall, slides or stumbles. A new move needs a number there and a line in `figure`.
- `mind` in `others.js` runs computers along `c.go`. A new section without `c.go` lets them run through everything.
- `c.goal` ends the way of a race: `finish()` in `rows.js` lays the last roof. Chance in `rows.js` only from `rng` and `c.deal`, and never ask there who plays, or two screens have two courses.
- What somebody has bought changes only his jacket here. In a match against each other our page leaves strength out.

## Card packs

Only when the task has a section about them. A runner passes everything in a second, so the menu and the moment after a run are the good places.

**After a run.** `over` in `main.js` is where a run ends. The offer has to come before `ctx.run.end`.

```js
function over(ctx, title) { ctx.offerPack('after-run'); ctx.run.end({ title, hold: 1.7, slow: 0.85 }) }
```

In the middle of a run a card with two keys costs somebody the run. If the task wants one there, take `jet-flight`: he is safe in the air for five seconds.

**A stand.** It stands beside the start. In the title picture a click on it opens the shop, where its pack is listed. In a run the player is in reach of it for about half a second, and he starts a little slower for it (`warmUp`).

```js
// setup, after createTitle
title.stand(ctx.spot('roof-stand', { at: [2.1, 0, 2.8], turn: 3.5, scale: 1.2 }))
```

It closes the left lane there by itself. Do not put a stand further along the way.

## Coin effects the code reads

| Key | Where | What it does |
|---|---|---|
| `speed` | `main.js` | multiplies the speed, which also brings more points. Held between 0.7 and 1.4. Gaps grow with it |
| `damage` | `powers.js` | power-ups last longer and the magnet reaches further. Name the item for that: "Fresh batteries", never a weapon |
| `health` | `dasher.js` | adds to `leadFull`, so there is room for one more mistake |
| `skin` | `body.js` | picks a jacket from `JACKETS` |
| `gold` (tier unlock) | `body.js` | gold trim on jacket, shoes and pack |
| `lives`, `score` | the engine | a spare life puts the runner back on his feet, score multiplier for one run |

Any other key does nothing until you read it. Use `coin.effect(key)` (multiplies, 1 when not owned), `coin.bonus(key)` (adds, 0 when not owned) or `coin.unlocked(key)` in `startRun` or in a `create...` function.

The coin is spent in the shop between two runs. The machine in the title picture shows its symbol, and a click or tap on it opens the shop. If you move it (`at` in `title.js`) or change `view` in `main.js`, keep it in the picture on a wide screen and on a phone held upright.

## Safe ways to extend

**New section.** Write a function in `rows.js` and queue it in `plan()`. Add pieces from `c.z` on, move `c.z` forward and call `c.go(z, lane, act)` for the safe way, or the test player runs into it.

```js
/** A long roof where only the middle is free, then a wall of low things. */
function alley() {
  c.open('roof'); c.z += c.rowGap(c.z)
  for (const lane of [-1, 1]) c.bar('full', lane, c.z + 3, 6)
  c.fuseLine(0, c.z, c.z + 6); c.go(c.z, 0)
  c.z += c.rowGap(c.z)
  for (const lane of LANES) c.bar('low', lane, c.z, 0.9)
  c.go(c.z, 0, 'jump'); c.fuseArc(0, c.z)
  c.z += c.rowGap(c.z)
  gap()
}
// in plan(), before tour++
if (tour === 2) queue.push(alley)
```

Calls: `c.bar(kind, lane, z, long)` with `low` (jump), `high` (slide) or `full` (another lane), `c.fuse`, `c.fuseLine(lane, z0, z1)`, `c.fuseArc(lane, z)`, `c.deck(lane, z0, z1)` for a high road, `c.wall(side, z0, z1)`, `c.floor(z0, z1, lane)` for a plank over a gap, `c.power(lane, z)`. Lanes are -1 (left), 0 and 1. A section starts with `c.open('roof' | 'yard' | 'hall')` and ends with `gap()`.

**New obstacle.** Draw it in a looks file and name it in `LOOKS` in `place.js`. It fills one lane (2.3 m) and stands at height 0, its front toward -Z. Low things end at 0.9 m and get `jumpMark`, high things leave 1.1 m free and get `duckMark`, full ones are 2.6 m high.

```js
// looks-roof.js
stock.model('bench', 20, (s) => {
  s.box([2.2, 0.12, 0.6], { at: [0, 0.7, 0], surface: 'planks', color: '#6a5a48' })
  s.mirror((k) => s.box([0.1, 0.66, 0.5], { at: [k * 0.9, 0.33, 0], surface: 'steel', color: '#59616a', metal: 0.6 }))
  jumpMark(s, 2.1, [0, 0.84, -0.3])
})
// place.js
roof: { low: ['duct', 'condenser', 'bench'], ...
```

The number is how many can exist at once. `surface` is a photograph from `PICTURES` in `paint.js`, a name with `*` takes the colour of the copy.

**New goal.** Add an entry to `GOALS` and count a field with the same id in `stats` in `main.js`. Its place in the list says when it comes, and everybody gets the goals in the same order. Leave the first three, they teach the game.

```js
{ id: 'shields', say: 'Pick up shields', of: [1, 2, 4, 6, 8] },          // missions.js
stats.powers++; if (kind === 'shield') stats.shields++ // power() in main.js, start it at 0 in stats
```

**New power-up.** Add an entry to `POWERS` and a model with the same name in `gear.js`, and a param `<name>Seconds`. It then lies on the way, runs out and has its bar. Ask `powers.left.<name> > 0` where it should do something.

```js
boots: { label: 'Soft boots', color: '#ff9fd0', icon: 'boot', say: 'The drone hears nothing' },           // gear.js, POWERS
stock.model('boots', 3, (s) => s.box([0.3, 0.22, 0.5], { color: '#ff9fd0', glow: 1.2 }), small)        // gear.js, gearLooks
if (powers.left.boots > 0) runner.lead = Math.min(runner.leadFull, runner.lead + 30 * dt)              // main.js, update
```

**New district.** Copy a function in `rows.js`, then add its name to `LOOKS`, `WIDE`, `STEP` and `lay` in `place.js` and to `FLOORS` in `wet.js`. If it has a roof, name it in `COVERED` in `lanes.js` too. Another place, such as a harbour or a space dock, needs new models in the looks files and new `FRONTS` in `city.js`. The rules stay.

**Another pursuer.** Change the model in `chaser.js`. Keep `near`, 0 to 1, which moves it toward the runner, and the two places it takes at the end: before a caught runner, and below the edge after a fall. The camera in `frame` of `dasher.js` is made for them.

**Another character.** Change `buildRunner` in `body.js`. Keep the height near 1.75 m and the names of the bones, then every pose still fits.

**New jacket.** Add an entry to `JACKETS`. A shop item with the key `skin` and the value of its place in the list wears it.

## Keep

- A red bar of light means jump, a white frame means slide, two red corner lamps stand on what only another lane avoids. Players read the light long before the shape, and the hints in `TIPS` use the same words.
- `c.go` for every row, and one lane that stays possible.
- Points are fuses and metres. Never call them by the name of the coin.
- `heard` in `main.js` and `events` in `feel.js`: every move passes there once.
- `place.drop` and `c.step`. The course has no end, so what is behind must go.
- The free floor on the left, one to five metres ahead of the start. A card stand may stand there.
- The fair start: see "Every run that counts starts the same".
- `runner.onOver` in `main.js` and `finished` in `endRun`. The end of a run and its camera hang on them.
- `bot.js`. Automatic tests play the game with it.
