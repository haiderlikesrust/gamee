# Realistic land, plants, water and cars

For open worlds and driving. Call the first block in `setup`, in this order: light, land, then what stands on it.

```js
import { defineGame, realLight, terrain, forest, rocks, foliage, water, prepareCars, car, traffic, parked } from '@ploot/engine'
// setup(ctx)
realLight(ctx, { mood: 'overcast' })
g.land = terrain(ctx, {
  seed: 4, hills: 16, water: 2,
  roads: [
    { points: [[-450, -300], [-60, -330], [380, -260], [420, 120], [-260, 330]], closed: true },
    { points: [[-60, -330], [0, 0], [40, 260]], kind: 'track' },
  ],
  flats: [{ at: [60, 40], radius: 30 }],
})
forest(ctx, { terrain: g.land }); rocks(ctx, { terrain: g.land }); foliage(ctx, { terrain: g.land }); water(ctx, { terrain: g.land })
prepareCars(ctx)
```

## terrain(ctx, options): Terrain

Options: `size` 1200, `seed`, `hills` 26 (metres, 0 is flat), `height(x, z)` (your own land), `look: 'temperate' | 'dry' | 'desert' | 'winter'`, `roads: [{ points: [[x, z], ...], width 7, kind: 'asphalt' | 'track', closed, lines }]`, `rivers: [{ points, width 8, depth 1.5 }]`, `flats: [{ at, radius, height }]`, `water` (level), `bounds` true, `horizon` true, `view` 1100. Asphalt with `lines: false` is a yard: old tar with worn soil in it and no hard rim. A track wider than 9.5 m is a work yard with dust and wheel marks.

It has colliders. Roads cut through slopes and may cross.

- `land.height(x, z)`, `land.slope(x, z)`, `land.normal(x, z)`, `land.toRoad(x, z)` (metres).
- `land.free(x, z, { slope, road, shore })`: true where something may stand.
- `land.clear((x, z) => boolean | share)`: bare soil, no grass. Use it under houses. A share from 0 to 1 thins the grass out, so an edge can be soft.
- `land.plough([{ at: [x, z], size: [across, along], turn, gap: 0.8 }])`: furrows on up to 4 fields. Only a picture, the ground stays as it is.
- `land.roads[0]`: `point(u, side)` gives `[x, y, z]`, `heading(u)` the turn, `nearest(x, z)` gives `{ u, distance, side }`, `length`. `u` runs from 0 to 1, positive `side` is left.

### Streaming

```js
g.land.stream({ tile: 80, radius: 160, load(t) {
  const y = g.land.height(t.x, t.z)
  t.keep(ctx.physics.add({ kind: 'box', at: [t.x, y, t.z], size: [2, 2, 2] }))   // goes away with the tile
}, unload(t) {} })
```

`t.seed` is the same each time a tile returns. `stream(ctx, options)` works without a terrain. Trees and grass need no streaming.

## Plants and stones

- `forest(ctx, { terrain, kinds: { oak: 3, pine: 1 }, count 4500, at, radius, clumps 0.75, avoid(x, z), road 4, size, solid true, snow, litter: true | { avoid(x, z) } })`. `litter` lays twigs, low logs, stumps and driftwood, all without colliders. Kinds follow the look of the land. Kinds: `oak, pine, timber (a pine without low branches: woods where people fight or drive), birch, palm, cypress, dead, bush, hedge`.
- `plant(ctx, [{ kind: 'oak', x: 4, z: 9, turn, size, tint }])`: exact places. For a hedge put one every 2 m.
- `tree('birch', { seed, size })`: one Group, for a handful only. No collider.
- `foliage(ctx, { terrain, density 1, height 1, mix: { green, dry, seeds, weeds, daisies, buttercups, ferns, reeds }, avoid, reach })`: grass around the camera, bent by wind, feet and wheels. Call it once. Without terrain give `at` and `radius`, after the floor.
- `rocks(ctx, { terrain, count 160, size: [0.4, 2.2] })`, `log({ length 4, radius, kind: 'oak' })` (a Group).

## Water

- `water(ctx, { terrain, kind: 'lake' | 'sea', level, waves 1, deep, shallow, clear 2.2, mirror })`. `mirror: false` in heavy scenes. It fills rivers too. Sea has surf: let the land fall below `water` at one edge.
- `w.height(x, z)` with waves, for boats. `w.depth(x, z)` is 0 on land.
- Pool without terrain: `water(ctx, { at: [0, 0], radius: 12, level: 0 })`.
- `puddle(ctx, { at: [x, y, z], size: 2 })` on level ground.

## car(kind, options): Car

Kinds: `hatchback, saloon, pickup, van, sports, truck, bus, military`. Options: `color, seed, dirt 0.35, dents, wreck, driver`.

```js
// startRun(ctx)
const road = g.land.roads[0], model = car('military', { seed: 3 })
g.truck = ctx.vehicle({ model, at: road.point(0.05, -1.75), yaw: road.heading(0.05), topSpeed: 24, acceleration: 9, radius: model.radius, height: model.height })
ctx.player = g.truck
model.driver = true
model.lights = true
g.truck.onBump = (strength) => model.dent('front', strength)
```

- A real driver: `model.seat.add(body.object); body.play('drive')`. The car fits him under the roof. Update the body each step.
- With `ctx.drive` the closed car hides the player. Show a figure: `ctx.drive.onEnter = (v) => { v.model.driver = true }`, and false in `onLeave`.
- `model.lights`, `model.indicator` (-1 right, 1 left, 2 both), `model.paint('#445')`, `model.dent('front' | 'rear' | 'left' | 'right' | point, 0 to 1)`, `model.repair()`. Brake lamps work by themselves.

## traffic and parked cars

```js
// startRun(ctx)
g.cars = ctx.run.own(traffic(ctx, { roads: g.land.roads, count: 30 }))
g.cars.onCrash = (c, strength) => ctx.run.add(Math.round(strength))
ctx.run.own(parked(ctx, [{ kind: 'van', at: [60, 40], turn: 1 }, { at: [66, 40], wreck: true }]))
```

Traffic options: `kinds: { saloon: 3, bus: 1 }, speed 13, side 'right' | 'left', signals true, lamps, seed`. `roads` also takes `{ from, to, width }`. Drivers stop at red lights, for people and for vehicles, and turn at crossings. Cars can be shot (`hurt`) and shoved. `g.cars.nearest(position, range)`, `g.cars.remove(c)`, `onWrecked(c)`.

## Common mistakes

- Land, forest or water in `startRun`: they belong to `setup`. Cars, traffic and parked belong to `startRun`, wrapped in `ctx.run.own`.
- No `prepareCars` in `setup`: the first car stops the picture for seconds. Name the kinds you use to save time: `prepareCars(ctx, ['military', 'saloon'])`.
- Heights by guess: use `land.height(x, z)`.
- `foliage` or `forest` before `terrain`, or houses without `land.clear` or `flats`.
- New lights during a run: three.js then rebuilds every shader and the game stands still. Lamps already brighten the road. For a real beam on one car: `prepareCars(ctx, kinds, { beams: true })` in `setup` and `car('van', { beams: true })`.
- Bright toy colours for cars. Leave `color` out.
