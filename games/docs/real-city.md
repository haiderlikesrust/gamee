# Real city: streets with traffic and people

A city that lives by itself, for open worlds, taxis, getaways and races through town. The page real.md comes first.

## Start

```js
setup(ctx) {
  town = city(ctx, { seed: 3 })
  cars = traffic(ctx, { roads: town.roads, stop: town.stop, count: 24, speed: 10 })
  townLamps(ctx, town); air(ctx, { city: 0.8 }); prepareCars(ctx, ['saloon']); preparePedestrians(ctx)
},
startRun(ctx) {
  ctx.thirdPerson({ body: person({ style: 'leather', seed: 5 }), at: town.spawn.at, turn: town.spawn.turn })
  pedestrians(ctx, { walks: town.walks, count: 40, traffic: cars })
  ctx.vehicle({ model: car('saloon', { color: '#7b1f1c' }), at: [1.7, 0, 24], yaw: Math.PI, player: false })
},
update(dt, ctx) { ctx.drive.update(dt) }   // E gets in and out
```

`city`, `traffic` and `townLamps` belong in `setup`, `pedestrians` and vehicles in `startRun`.

## Pieces

| Call | Gives |
| --- | --- |
| `city(ctx, { blocks: [2, 2], style, seed })` | `style` is `mixed`, `oldtown`, `flats` or `offices`. Gives roads, houses, parked cars, trees and shops. It returns `spawn`, `roads`, `walks`, `stop`, `nav`, `free(x, z, radius)` |
| `traffic(ctx, { roads, stop, count, speed })` | cars that keep their lane, stop at red lights and for people |
| `pedestrians(ctx, { walks, count, traffic })` | people on the pavements who look before they cross |
| `townLamps(ctx, town)` | street lamps that light up at dusk and night |

Common mistakes: more than 40 people or 30 cars at once, and `prepareCars` or `preparePedestrians` left out, so the first one to appear stops the picture.
