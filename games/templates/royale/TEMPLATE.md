# Last one ashore (royale)

A battle royale with the look of a modern war game. Two dozen people or computers cross an island in an aircraft, jump where they like, hang under a canopy, land with a knife in the hand and search houses for guns, ammunition, vests, bandages and grenades. A ring of smoke closes in four steps. Supply crates come down where everybody sees them. The last one, pair or squad wins. Alone it is the same match against 23 computers, about four to five minutes long, and it pays for places, people beaten and time.

Good for: last one standing, survival on an island or in a valley, loot and fight, hunts, squads against squads. Works without changes, so keep it running after every edit.

Guides: real-island, real, real-combat, real-nature, real-town, real-soldier
Engine: players, first-person, physics

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, theme, controls, scoring limits, `params`, `dials`, `moments`, `rooms`, `match` | rename, tune |
| `land.js` | the island as numbers: `height`, `BAYS`, `FLATS`, `ROADS`, `PLACES`, `HOUSES` | change the land. Most new games start here |
| `things.js` | `THINGS`, `CARS`, `BALES`, `POSTS`: cover, wrecks, where the coin is spent | change what stands around |
| `marks.js` | mast, lighthouse, pier with a ship, tanks, bales, post | add landmarks |
| `island.js` | builds all of it, woods, ways, map | rarely |
| `loot.js` | `THINGS`, what lies where, who takes it, how it looks | add things to find |
| `guns.js` | `GUNS`, `GRADES`, `LOOKS`, gold look | change guns |
| `match.js` | aircraft, jump, taking, treating, crates, points, computers, the test player | change what a match is |
| `crate.js` | a crate from the sky | change what comes down |
| `sounds.js` | siren of the ring, hiss of the smoke | change what is heard |
| `thumbs.js` | the buttons on a phone, only those that can do something now | add a button |
| `posters.js` | the coin on boards, a flag, the aircraft and the crates (`ctx.signs`) | move or add signs |
| `title.js`, `finale.js` | the picture behind the menu, the picture of whoever wins | change first and last picture |

`ctx.room` does names, hits, who is out, the ring, the clock and the places, alone and together. Never decide in the game who has won.

## Theme and light

`accent` is the play button, the canopies, the crates and their smoke: keep it bright. The first smoke at the end wears `accent`, the second `primary`. The light is the param `mood`: `noon`, `dawn`, `dusk`, `overcast`, `storm`, `night`. `time` and `weather` of the theme only count when the creator or a rule picked them.

## Params

All are read at the start of a run. The dials explain themselves, 1 is normal for the ones that multiply. The others:

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `killPoints`, `headPoints` | 200, 80 | a person who is beaten, and with a hit in the head. A computer is worth half | 50 to 500, 0 to 300 |
| `placePoints` | 20 | for everybody who falls while you stand | 5 to 60 |
| `ringPoints` | 60 | for every step of the ring you live through | 0 to 200 |
| `winPoints` | 1500 | the last one | 500 to 5000 |

If you raise points, raise `scoring` too. The limits must hold for a perfect run, times 1.9 for the best tier and score item.

A match lasts `matchMinutes` until the ring is shut. Below 3 the way from the beach is too long for the first ring. Fewer than 6 `rivals` are lonely on this island: make the first ring smaller as well, `room.ground(0, 0, 226, ...)` in `match.js`.

## Matches: alone, pairs, squads

`rooms` plays the last one standing for up to 8. `match` lets the creator shape it: up to 24, sides of up to 4, friends help each other up. Computers take the empty places and are called computers. A friend is whoever has your `seat.side`: ask that before you mark or name somebody.

| Wish | Change |
|---|---|
| more or fewer computers alone | `rivals` |
| easier for beginners | `rivalSkill` 0.2, `healRate` 6 |
| everybody starts with a gun | `mine({ what: 'pistol', grade: 0 }, true)` where `on('land')` says `Find a gun`, and `guns: ['pistol']` in `contenders` |
| no parachutes | leave `flight` and `jump` out, put `firstPerson` at a place of `ways.point(rng, 0, 0, 150, 190)`, and leave `flight` out of `contenders` |
| only one kind of gun | leave one line in `GUNS` |

Computers hit each other less while fewer are left than `plan()` wants, so three or four are there for the end. Without that they beat each other in the first two minutes.

## Dials and moments

The creator turns the dials without a build and makes rules that wait for the moments. Keep their keys, keep each one read or called in the code, and add new ones for what you add.

- `match.js`: `landed`, `gun-found`, `rare-found`, `vest-on`, `treated`, `enemy-beaten`, `headshot`, `chain-three`, `crate-called`, `crate-opened`, `ring-closes`, `last-ten`, `last-three`, `won`, `nearly-down`, `store-opened`

`calm` is always false: nobody is asked about a card pack in the middle of a match.

## Coin effects the code reads

| Key | Where | What it does |
|---|---|---|
| `damage` | `guns.js` | multiplies the damage of every gun, grenade and strike |
| `speed` | `match.js` | multiplies all movement on the ground |
| `health` | `match.js` | adds points to the health, at once |
| `skin` | `guns.js` | value 1 to 9 picks paint and sleeves from `LOOKS` |
| `gold` (tier unlock) | `guns.js` | gold guns |
| `lives`, `score` | the engine | spare lives and a score multiplier, only alone |

Against each other the engine turns all of them off except looks. The coin is spent at the three posts in `POSTS`, marked on the map. E opens the shop, what is bought works at once.

A card stand has room on the square of Saltmere, `[-94, island.height(-94, 44), 44]`, `turn: 0`. Leave that place free.

## Safe ways to extend

**New island.** Change `height`, `BAYS` and `PLACES` in `land.js`, then the houses and roads. Keep `inland(x, z)`: metres to the beach, negative in the sea. The ring, the woods, the map and the computers ask it. Every place needs a flat, a road and at least two houses with rooms. For a valley return `212 - d` in `inland` without bays and let `height` rise at the edge.

**New place.** One line in `PLACES`, one in `FLATS`, a road that ends there, houses, five to ten `THINGS`. `worth` 0 to 1 says how good the things are, and how many computers jump there.

```js
{ id: 'mill', name: 'Old Mill', at: [70, 60], radius: 24, worth: 0.5 },
```

**New gun or grade.** One line in `GUNS`: `sniper: { name: 'Long rifle', damage: 95, aimFov: 20, value: 2.4, often: 5 }`. Kinds are those of `GUN_STATS` in real-guns. `value` is how much computers want it, `often` how many lie around.

**New thing to find.** One line in `THINGS` of `loot.js`, its place in `BAG`, its shape in `shapeOf`, what it does in `mine()` of `match.js`, whether he can use it in `usable()`.

**Zombies, animals or bandits on the island.** Add them as in real-combat in `startRun`, with places from `ways.point(rng, x, z, least, most)`, and only when somebody plays alone: `if (room.solo)`. Whoever they beat is out like anybody else.

**Another world.** Snow, desert, a ruined town: `palette` of `terrain`, `kinds` of `forest`, other `style` for houses, `mood`. Change the names in `PLACES` and the title with it.

## Keep

- Whoever takes something sends it: `room.send('take', i)`. The first one who grabs it has it on every screen.
- What lies around, the crates and the way of the aircraft come from `ctx.rng` in `startRun`, before anything else asks it. Never ask `ctx.rng` for looks.
- `ways.step()` and `plane.update(dt)` once an update.
- The test player at the end of `match.js` jumps, searches, goes with the ring and fights. Give it whatever a player needs to get on in your version.
- No names of real games, makers of weapons or armies.
