# Sky-island platformer (runner)

Third person platformer without an end. The explorer climbs from island to island over a sea of clouds. Coins and bopped critters build a chain that multiplies points. Camps heal, pay and push the storm down. The storm rises faster over time, so every run ends.

Good for: platformers, parkour, obby courses, climbing games, runners, sky and space islands, candy or toy worlds, lava below instead of clouds. Works without changes, so keep it running after every edit.

Guides: models, props
Engine: world-pieces, sculpt, bodies, players, third-person, physics, enemies

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, theme, controls, scoring limits, `params` | rename, recolour, tune |
| `main.js` | connects the parts, points, chain, storm, falls, title character | change rules, points, goals |
| `sections.js` | `SECTIONS` recipes and the handmade `opening` | add or change stretches of the course |
| `course.js` | builder `b` used by the recipes, coins, way ahead and clean-up behind | add a builder call for a new piece |
| `pieces.js` | what each platform does | add a platform |
| `looks.js` | `addLooks`: the model of every platform and prop, `flyingCap` | change how things look |
| `player.js` | `Explorer`: moves, camera, looks, glider | change moves or the character |
| `moves.js` | the maths of a jump | nothing, unless you change gravity rules in `player.js` |
| `critters.js` | `KINDS` and what happens on contact | add critters |
| `scenery.js` | cloud sea, far islands, `SKIES`, the first camp | change the world around the course |
| `stock.js` | draws many copies of a model cheaply | nothing |
| `bot.js` | plays the game in automatic tests | teach it a new kind of platform |
| `match.js`, `others.js` | playing together: rules, figures, computers | see below |
| `posters.js` | the coin on boards and flags (`ctx.signs`) | move or add signs |

## Theme

`primary` is flowers, flags, the scarf, the glider and the arrows to kick from. `secondary` is the shirt, posts and cloth stripes. `accent` is everything that moves: rafts, wheels, updrafts, gems, goggles. Keep it unlike `ground` and `sky`. `ground` is grass and leaves. `sky` and `fog` make the first sky, `fog` is its horizon. Fixed colours such as stone, wood and gold are in `colors()` in `looks.js`.

## Params

Change them in `manifest.json`. Nothing else needs an edit.

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `playerHealth`, `fallDamage` | 100, 25 | health, and what a fall costs | 40 to 200, 10 to 50 |
| `runSpeed` | 7.6 | metres per second | 6 to 11 |
| `gravity`, `jumpPower` | 24, 10 | a full jump rises jumpPower² / (2 × gravity), here 2.1 m | 14 to 32, 8 to 13 |
| `airJumps`, `airJumpPower` | 1, 9.2 | jumps in the air and their speed | 0 to 2, 6 to 11 |
| `coyoteSeconds`, `bufferSeconds` | 0.13, 0.15 | a jump still counts this long after an edge or before a landing | 0.05 to 0.25 |
| `dashSpeed`, `dashSeconds` | 18, 0.2 | dash, once per jump | 12 to 26, 0.1 to 0.3 |
| `glideFall`, `glideSeconds` | 2, 1.8 | falling speed and time with the glider. 0 seconds removes it | 1 to 4, 0 to 5 |
| `wallKickUp`, `wallKickAway` | 10, 8.5 | speed of a wall kick | 8 to 12, 6 to 11 |
| `bouncePower` | 16.5 | launch speed of a flower | 13 to 20 |
| `updraftSpeed` | 9.5 | climbing speed in rising air | 6 to 13 |
| `cameraDistance` | 6.6 | metres behind the explorer | 5 to 9 |
| `seed` | 0 | 0 lays a new course every run, any other number always the same | whole numbers |
| `skyChange` | true | every camp changes the time of day | |
| `rampSections` | 22 | sections until the course is at its hardest | 5 to 40 |
| `gapEasy`, `gapHard` | 0.42, 0.72 | gap size as a part of the longest safe jump. The code stops at 0.8 | 0.3 to 0.8 |
| `campEvery` | 4 | a camp on every n-th section | 2 to 8 |
| `campHeal` | 30 | health from a camp | 0 to 100 |
| `coinPoints`, `gemPoints`, `heightPoints` | 10, 100, 5 | points, height per metre | |
| `bopPoints`, `campPoints` | 50, 200 | points | |
| `comboSeconds`, `comboStep`, `comboMax` | 3.2, 6, 5 | time to keep the chain, links for one more, highest multiplier | 2 to 6, 3 to 10, 2 to 8 |
| `coinReach` | 1.25 | metres from which a coin is picked up | 0.9 to 3 |
| `critterSpeed`, `critterDamage` | 1.7, 15 | walking speed and damage on contact | 0.5 to 3, 5 to 40 |
| `sawDamage`, `sawPeriod` | 20, 3.4 | damage, seconds to slide there and back | 5 to 50, 2 to 6 |
| `stormGap`, `stormMaxGap` | 20, 26 | metres below at the start, and at most | 10 to 30, 15 to 50 |
| `stormSpeed`, `stormSpeedMax`, `stormRampSeconds` | 0.65, 1.5, 180 | rise in metres per second at first and after the ramp | 0.2 to 2 |
| `stormGrowth` | 0.12 | added to the rise every minute after the ramp | 0.05 to 0.5 |
| `stormDamage` | 14 | per hit inside the storm | 5 to 40 |

Gaps are worked out from `runSpeed`, `gravity`, the jumps and `bouncePower`, so the course stays possible when you change them.

The limits in `scoring` fit these points with a full chain, all items and the best tier. If you raise points, `comboMax`, `runSpeed` or the number of coins, raise `scoring.maxPerSecond` by the same factor.

## Dials and moments

The creator turns the dials in `manifest.json` without a build, and makes rules that wait for its moments. Keep their keys, keep each one read or called in the code, and add new ones for what you add. `dangerDamage` and `stormPace` are 1 and multiply what every danger takes and how fast the storm climbs. A new danger has to use `dangerDamage`.

- `main.js`: the camps: `camp-reached`, `camp-five` (at the fifth); `update`: `ten-metres`; the coins: `coin-taken`, `gem-found`; `critters.onBop`: `critter-bopped`; `chain()`: `chain-ten`; `player.onKick`: `wall-kick`; the fall: `fall`
- `pieces.js`: the flower: `flower-bounce`

## Coin effects the code reads

| Key | Where | What it does |
|---|---|---|
| `speed` | `player.js` | multiplies running and, less, dashing. Held between 0.7 and 1.6 |
| `damage` | `critters.js` | bops reach further and pay more. Held between 0.5 and 2 |
| `health` | `player.js` | adds points to the starting health |
| `skin` | `player.js` | value 1 to 9 picks an outfit from `SKINS` |
| `gold` (tier unlock) | `player.js` | gold scarf and glider |
| `lives`, `score` | the engine | spare lives, score multiplier for one run |

Any other key does nothing until you read it. Use `coin.effect(key)` (multiplies, 1 when not owned), `coin.bonus(key)` (adds, 0 when not owned) or `coin.unlocked(key)` in `startRun` or in a `create...` function.

## With other people

Alone `match` in `main.js` is null. `race`: first at the gate after `raceMetres`. `last`: one storm for all, over in two minutes. `fight`: most points. Coins and critters are everybody's own. A new move needs a number in `POSE` and a line in `figure`. Pieces that move go by `room.clock()` and need `predict`.

## Safe ways to extend

**New section.** Add an entry to `SECTIONS`. It appears after `from` sections, more often with a higher `weight`. Start from the last piece, place pieces with `b.*`, end with `b.rest()`, which is where a fall brings the player back.

```js
towers: {
  from: 3, weight: 2,
  build(b) {
    for (let i = 0; i < 2; i++) { b.bloom({ how: 'hop', dy: -0.3 }); b.pad({ r: b.ease(1.8, 1.3), how: b.last.power, rise: [0.4, 0.55] }); b.trail(3, 2) }
    b.rest()
  },
},
```

Builder calls: `isle, pad, raft, crumble, bloom, wheel, bridge, draft, chimney, rest`, then `trail(count)` for coins along the last jump, `ring(count, radius)`, `along(count)` for a raft, `critters(count)`. Options: `how` is `'hop'`, `'double'` or `b.last.power` after a flower. `up: [low, high]` or `dy` is metres up, `rise: [low, high]` is a part of the highest jump. `side` turns off the path in radians. Leave out `gap` and the builder picks a safe one.

**New platform.** Write a function in `pieces.js`, return it at the end of `createPieces`, add a builder call in `course.js`, then use it in a section. `land(player)` runs on touchdown, `step(t, dt)` every update. A platform that moves needs `predict` too, or the test player misses it.

```js
// pieces.js
/** Safe stone that heals once. */
function spring(x, y, z, r) {
  const p = pad(x, y, z, r)
  let full = true
  p.land = (player) => { if (full) { full = false; player.heal(20); fx.ring(player.position, { color: theme.accent, radius: r * 1.6 }); audio.play('heal') } }
  return p
}
// course.js, next to pad
spring(o = {}) { const r = o.r ?? 1.5, [x, y, z] = b.next(o, r); return put(pieces.spring(x, y, z, r)) },
```

**New look.** Change a drawing in `addLooks` and keep its size: the comment above each says how big it is, and the top is at height 0. A new model is `add('name', most, (s) => { ... })`, then `add(p, 'name', x, y, z, turn, scale)` in `pieces.js`. `most` is how many can exist at once. The game says so when it is too low.

**New critter.** Add an entry to `KINDS` and, for ears or a shell, to `WEAR` in `critters.js`, then pick its name in `add`. Keep `bounce` at 11 or more, so a bop always feels good.

**New sky.** Add an entry to `SKIES`. Every camp moves on to the next one.

```js
{ time: 'dusk', sky: '#3f7f8f', horizon: '#ffd38a', sunHeight: 0.3, sunTurn: 1.8, cloud: '#ffe9c4' },
```

**Lava, water or sand instead of clouds.** Change the colour in the first `cloud(...)` drawings and `stormy` in `scenery.js`, and the storm texts in `main.js`.

**Another character.** Change `explorerBody` in `player.js`. Keep the height near 1.4 m and define the clips `flip`, `dash` and `glide`.

**New goal.** Put its state next to `combo` in `main.js`, reset it in `startRun`, step it in `update`, show it with `ctx.hud.stat`, and finish with `ctx.run.end({ title })`.

## Keep

- Every section ends on an island. Without one a fall sends the player far back.
- `player.leap` and `player.bounce` for everything that throws the player up. They give back the air moves.
- The spot under the feet and the long coyote and buffer times. They make jumps feel fair.
- `course.clear`, `pieces.remove` and `critters.leave`. The course has no end, so what is behind must go.
- `titleCast` and `view` in `main.js`. The menu card covers the left third of the title picture.
- `bot()` in `main.js`. Automatic tests play the game with it.
