# Guide: wide land, parachutes, a map, computers that search and fight

For games on several hundred metres of open land: a last one standing on an island, a raid on a valley, a hunt. All of it works alone, together and when a run is played again. `games/templates/royale` uses every call on this page.

## Order

```js
// setup: the land first, then what stands on it, then the ways, then the map
const land = terrain(ctx, { size: 560, height, flats, roads, water: 0, bounds: false, horizon: false, view: 1500 })
water(ctx, { terrain: land, kind: 'sea', level: 0 })
const houses = HOUSES.map((h) => building(ctx, h)); forest(ctx, { terrain: land, kinds: { oak: 3, birch: 2, timber: 2, bush: 3 }, count: 1100, avoid })
const ways = wide(ctx, { size: 470, from: [-40, 44], avoid: (x, z) => inSea(x, z) })
const map = landMap(ctx, { size: 500, water: 0, roads, houses: [...], places: [...] })
ctx.light.set({ mood: 'noon', haze: 0.45 }) // a wide view needs clearer air than a street
```

`fbm(x, z, 4, seed)` and `noise(x, z, seed)` make hills that are the same on every screen. Level the ground under houses with `flats: [{ at: [x, z], radius, height }]`. A place is 40 to 90 metres across and 100 to 150 from the next one, with a road between them and cover every 25 metres along it.

## Ways: `wide(ctx, options)`

`ctx.nav` floods a small place with all its floors. `wide` is for the ground floor of a large one and never makes more than one search in an update. Call it once in setup after everything solid stands, later `wide(ctx)` gives the same one.

| Call | Does |
|---|---|
| `wide(ctx, { size, from: [x, z], avoid?, steep? })` | `from` is somewhere on the main land, what cannot be reached from there is no goal |
| `ways.step()` | once an update, for everybody |
| `ways.free(x, z)`, `ways.near(x, z, 6)` | whether somebody can stand there, and the closest place where he can |
| `ways.point(rng, x, z, least, most)` | a random place around another one, or null |
| `ways.put(x, z, r)` | something solid stands there now. Call what it returns to take it away again |
| `const r = wideWay(ctx); r.aim(at, dt); r.dir(null, out)` | the way for the test player |

Rooms above the ground floor are for people only. What lies up there gets `free: false`, so no computer runs below it.

## Aircraft and parachutes

```js
const plane = flight(ctx, { from: [-250, 40], to: [230, -20], height: 170, speed: 38 })  // from the match clock, the same on every screen
const p = ctx.firstPerson({ at: [-250, 170, 40], health: 100, slide: true })
const fall = jump(ctx, p, { flight: plane, body: soldier({ side: 'urban' }), home, on: (what) => { /* 'jump', 'canopy', 'land' */ } })
const canopies = new Canopies(ctx, fall, { color: '#e08a3c' })
// update: plane.update(dt); canopies.update(dt)
```

`jump` holds the player until he stands and shows him from behind. `fall.state` is `aboard`, `fall`, `canopy` or `down`: keep the guns away until `down`. Somebody who is out before he has landed (he has loaded the page again) goes to `down` without the call `land`. Canopies open by themselves 58 metres above the ground. `home(x, z)` returns a direction for whoever is over the sea, or null. Everybody else hangs under a canopy without a message: a body that sinks slowly with nothing under its feet has one.

## Computers: `contenders(ctx, options)`

Call it in `startRun` after `ctx.room.fill(n)`. They fight like `rivals` (see real-combat) and do everything else a person would: leave the aircraft over a place, come down, search, put on armour, treat themselves, start early for the ring, go where shots are heard and stay with their side. People of a side lead, computers follow.

| Option | Meaning |
|---|---|
| `flight` | the aircraft. Without one they stand where you put them |
| `places: [{ x, z, r, worth }]` | where they come down, the higher the worth the more of them |
| `finds: (seat, at) => [{ x, y, z, worth }]` | what lies around and is worth something to this one. 0 nothing, 1 useful, 3 worth a long way |
| `numbers: (seat) => stats` | the numbers of the gun it holds, when guns of one kind differ |
| `treat: (seat) => 45` | it wants to treat itself: how much health it gets, 0 when it has nothing |
| `among: () => 1` | how hard computers hit each other. Lower it while too few are left, so that the end stays good |
| `peace: 12` | seconds after his landing in which computers leave a person alone, until he hits one. 0 for a hard game |
| `guns: ['knife'], skill, damage, stats` | as for `rivals` |

A computer takes something when your code says so: `room.send('take', i, { as: seat })`, see `loot.js` of the royale template.

## Guns that are found: `guns.carry(kind, options)`

`loadout(ctx, ['knife'], ...)` starts with a blade. `carry('rifle', { stats, ammo, left, note })` puts a found gun into the hands. Two at most, then the one he holds is given back so that you can lay it on the ground. `note` keeps what you want to know about it, like how rare it is. Tell `loadout` the most a rare gun multiplies damage with `hardest: 1.26`, or others do not believe the hit.

## The map: `landMap(ctx, options)`

A small map in the corner and a large one on M, drawn once from the land. `map.update(dt)` every update of a match, `map.hide()` in the menu. `map.flight = plane` draws its way. `map.marks = [{ x, z, kind: 'box', color, label, edge: true }]` whenever something changes, `kind` is `dot`, `box` or `coin`. `map.line` is said under the large one. The ring, the next ring, friends and the direction of shots within 130 metres are on it by themselves.

## The ring on uneven land

`room.ground(x, z, r, (x, z) => ways.free(x, z))`: the last argument says where the ring may close, so it never ends in the sea. Its smoke follows the hills by itself. A first ring wider than 120 metres shows no smoke until it hurts.

## What keeps it fast

Things that lie around are instances, one draw call for each kind, and only within 46 metres: `Looks` in `loot.js`. 1100 trees, 34 houses, 24 people and grass run at 140 pictures a second on a PC. Weak computers draw the same land with less grass and nearer pictures of trees, the engine does that by itself. Never ask `ctx.renderer.quality` how many trees, rocks or houses there are: they stop bullets and hide people, so friends would play different matches and a run would not come out the same on our side.
