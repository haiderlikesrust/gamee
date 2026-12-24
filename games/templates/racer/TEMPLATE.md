# Drift racer (racer)

Hover kart race on a cliff road at golden hour. The player starts sixth against seven rivals and has three laps to reach the front. Holding a drift through a bend charges a boost in three stages. Slipstreams, boost pads, jumps, two short cuts and three gadgets decide the rest. Crossing the line for the last time ends the run.

Good for: karts, cars, bikes, boats, sleds, hoverboards, animals that race, delivery runs, time trials. Works without changes, so keep it running after every edit.

Guides: models, props
Engine: world-pieces, sculpt, players, vehicle

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, theme, controls, scoring limits, `params` | rename, recolour, tune |
| `main.js` | countdown, laps, places, `POINTS`, slipstream, pads, HUD, tips, test bot | change rules, points, messages |
| `kart.js` | `Kart`: steering, drift stages, boost, walls, jumps, spins, chase camera | change how driving feels |
| `track.js` | `POINTS` (the course), `SHORTCUTS`, `RAMPS`, `PADS`, `ITEM_ROWS`, the maths behind them | change the course |
| `rivals.js` | `racingLine`, `pilot` (the driver's brain), `createRivals` (rubber band) | change how rivals drive |
| `gadgets.js` | `GADGETS`, item boxes, what each gadget does | add or change gadgets |
| `racers.js` | `CAST` (eight racers), `SKINS`, `HEADS`, kart and driver models | change the characters and vehicles |
| `roadwork.js` | tarmac, lines, curbs, guard rails, ramps, pads, corner boards, `roadColors(theme)` | change what the road looks like |
| `land.js` | hills, cliffs, sea, the gorge, `HEADS` (flat ground for landmarks) | change the ground |
| `scenery.js`, `landmarks.js` | where the landmarks and plants stand, and how the landmarks are built | change the world |
| `feel.js` | engine and wind sound, sparks, dust, wind lines | change effects |
| `ghost.js` | records and replays the best lap of the session | |
| `title.js` | the starting grid on the title screen and its camera | change the title picture |
| `posters.js` | the coin on boards and flags (`ctx.signs`) | move or add signs |

## Theme

`primary` is the player's kart, curbs, rail stripes, roofs and flags. `secondary` is walls, rails, kart trim and painted lines. `accent` is everything that helps: boost pads, flames, item boxes, arrows, so keep it bright and unlike the road. `ground` colours the grass. `fog` tints the horizon, the verge and the dry grass. `time` works with every value. Dusk and dawn give long shadows, night lights up the windows and the pads.

## Params

All are read at the start of a run, except `trackWidth`, which shapes the world once when the game loads.

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `laps` | 3 | laps in a race, about 32 seconds each | 1 to 5 |
| `rivals` | 7 | other karts. 0 is a time trial without place points | 0 to 7 |
| `topSpeed` | 33 | metres per second without a boost | 24 to 42 |
| `acceleration` | 21 | metres per second gained each second. Brakes are twice as strong | 12 to 35 |
| `steering` | 1.12 | radians per second at full speed, more when slow | 0.8 to 1.6 |
| `driftTurn` | 1.85 | how hard a drift can turn. The hairpins need at least 1.6 | 1.6 to 2.4 |
| `driftCharge` | 1 | how fast a drift charges | 0.6 to 2 |
| `boostPower` | 1.3 | top speed during a boost | 1.15 to 1.6 |
| `offRoad` | 0.6 | top speed on dirt and grass | 0.4 to 0.9 |
| `rivalPace` | 0.95 | top speed of the best rival against the player's | 0.85 to 1.05 |
| `rubberBand` | 0.1 | how much rivals ahead ease off and rivals behind push | 0 to 0.2 |
| `gadgetPower` | 1 | strength of all gadgets | 0.5 to 2 |
| `boxRefill` | 4 | seconds until an item box is back | 1 to 12 |
| `trackWidth` | 13 | metres of tarmac | 11 to 18 |
| `parTime` | 45 | seconds per lap. Every second under it pays | 35 to 60 |
| `lateSeconds` | 25 | time left once all rivals are home | 10 to 60 |

Points are in `POINTS` in `main.js`. A first race brings about 2,000, a clean win 12,000 to 14,000, and a perfect one with every drift, trick and hit stays below 30,000 before tiers and items. If you raise points or add laps, raise `scoring.maxPerRun` and `scoring.maxPerSecond` with them. The place points all arrive in the last second, so the limit per second is about the average over the race.

## Dials and moments

The creator turns the dials in `manifest.json` without a build, and makes rules that wait for its moments. Keep their keys, keep each one read or called in the code, and add new ones for what you add. `gadgetPower` multiplies what every gadget does, so a new gadget reads it through `strength(kart)` in `gadgets.js`.

- `main.js`: the start: `flying-start`; `player.onDrift`: `drift`, `perfect-drift` (the third charge); `player.onTrick`: `trick`; the places: `overtake`, `lead`; the gadget events: `box-taken`, `gadget-hit`; `player` crosses the line: `lap-finished`, `clean-lap` (without a crash), `best-lap` (faster than before); the finish: `podium` (in the top three with others in the race), `race-won` (first with others in the race), `race-finished`

With 0 rivals nobody can win or be overtaken, so those moments stay quiet.

## Coin effects the code reads

| Key | Where | What it does |
|---|---|---|
| `speed` | `main.js`, `kart.js` | multiplies the player's top speed. Keep it at 1.1 or less |
| `damage` | `gadgets.js` | multiplies the strength of the player's gadgets |
| `health` | `main.js` | each point makes a spin one percent shorter |
| `skin` | `racers.js` | value 1 to 9 picks kart colours from `SKINS` |
| `gold` (tier unlock) | `racers.js` | gold trim on the kart |
| `lives` | `main.js` | a spare kart: skips one spin, or one long wait after falling into the gorge |
| `score` | the engine | score multiplier for one run |

Any other key does nothing until you read it. To support a new one, read it in `startRun` with `coin.effect(key)` (multiplies, 1 when not owned), `coin.bonus(key)` (adds, 0 when not owned) or `coin.unlocked(key)`.

## Places on the course

`s` is metres along the course from the start line. `side` is metres from the middle of the road, left is positive. A key is a place written as a point number: 3.5 is half way between `POINTS[3]` and `POINTS[4]`. `track.s(key)` turns a key into metres, `track.point(s, side)` into a position, `track.heading(s)` into a direction.

## Safe ways to extend

**Move or add pads, boxes, ramps.** Add a line to `PADS`, `ITEM_ROWS` or `RAMPS` in `track.js`. Rivals and the test bot see them by themselves.

```js
export const PADS = [{ key: 2.2, side: -3 }, { key: 6.4, side: 0 }]
```

**New bend.** Move a point in `POINTS`: x, height, z, soft ground left, soft ground right. Keep 26 m between two parts of the road, slopes under 0.2 and at least 18 m of radius. Moving points is safe. Adding or removing one shifts every key after it, in `track.js` and in `scenery.js`. Exactly one ramp must keep its `gap`, the gorge and the sun ring follow it.

**New racer.** Change an entry in `CAST` in `racers.js`. `head` is a function in `HEADS`, `fin` is one of `sail, twin, hoop`, `nerve` is 0 (careful) to 1 (daring). The first entry is the player.

```js
{ id: 'fig', name: 'Fig', head: 'pear', main: '#7c5cd6', trim: '#fff1cf', coat: '#39525e', skin: '#c9d15a', fin: 'hoop', nerve: 0.5 },
// and in HEADS: the neck is at the origin, forward is +Z
pear(s, c, t) { s.lathe([[0, 0], [0.32, 0.1], [0.3, 0.3], [0.14, 0.55], [0, 0.62]], { color: c }); goggles(s, t, 0.36) },
```

**Other vehicles.** Replace the body of `hull` in `racers.js`. Forward is +Z, the origin is the ground under the kart, about 2.6 m long and 1.5 m wide. The driver sits at the origin. Leave the flame and `exhausts` in `buildKart`.

**New gadget.** Add it to `GADGETS`, give it a model in `models`, a weight in `roll` and a function in `actions`. Things that spin a kart call `k.spinOut(seconds)`, things that push add to `k.shove`, and `tell(kind, from, to)` pays the player for a hit. An action runs on every screen. What only the one who uses it knows, like a target or a place, goes through `aims` as numbers.

```js
// GADGETS
gust: { name: 'Gust', hint: 'A long push from behind' },
// models: draw it about half a metre wide, then add gust to the object that is returned
const gust = sculpt().ball(0.26, { color: glow, glow: 1.2 })
return (art = { gust: shared(gust.mesh()), box, hook: shared(hook.mesh()), /* the rest stays */ })
// roll
ctx.rng.weighted({ gust: 1.2, hook: ..., buoy: ..., squall: 1.5 })
// actions
gust(k) { k.boost(2.2 * strength(k), 1.1) },
```

**New rule.** What you add has to hold with other people too, see below. The race is a small state machine in `main.js`: `count`, `race`, `done`. Put new state in `g` in `startRun`, step it in `update`, show it with `ctx.hud.stat`, pay with `pay(ctx, points, 'Why')`, and finish with `ctx.run.end({ title })`. For an elimination race, set the last kart's `enabled` to false at the end of each lap.

**New place.** Swap the landmarks in `scenery.js` first. Every corner needs one thing that no other corner has. `by(key, side)` gives a spot beside the road. Scenery never collides, the guard rails keep karts on the course.

## With other people

`rooms` in the manifest lists a race for up to 8. It is the same code: every seat of `ctx.room` has a kart, alone all others are computers.

- Each browser drives its own kart, the host also those of computers. Ask `room.mine(k)` before you change the way, the pace or the spin of a kart that is not `player`.
- `Kart.TRAVELS` names the numbers that travel with a kart. A new one that changes how it drives or looks belongs in there.
- What one kart does to others goes through `room.send` and `room.on`: `gadget`, `hit` and `home` (over the line).
- Points, texts and moments only for `player`. The rubber band is off, and the grid is drawn by lot.
- `match` in the manifest lets the creator shape the race: free for all, or sides of 2 to 4 whose first driver or whose places together count. The engine deals the sides and counts, `sided(ctx)` says whether there are any. Who has won is said by the engine, so give `run.end()` no title then.

## Keep

- `track.settle` as the only thing that moves a kart back onto the road. Do not add physics colliders on the course.
- `Kart` instead of `ctx.vehicle`. The stock vehicle has no banked road and one drift stage.
- The rubber band as a cap on speed, never a teleport. Passing someone has to count.
- `k.guard` after a spin, or one kart gets hit again and again.
- Models from `buildKart` share geometry. Clone them, never dispose them.
- `bot(ctx)` in `main.js`. Automatic tests play the game with it.
