# A world of blocks

`blockWorld(ctx)` makes an island of one metre blocks that looks good without options: plains, forest, desert, snow, a mountain with a mine, a lake, three ruins. The engine draws, lights and updates it. Player, mobs, balls and rays collide with it.

```js
import { blockHand, blockSky, blockWorld, defineGame } from '@ploot/engine'
import manifest from './manifest.json'

const VALUE = { coal: 10, copper: 20, iron: 35, gold: 80, opal: 150 }
let world, sky, p, hand, things

export default defineGame({
  manifest,
  setup(ctx) {
    world = blockWorld(ctx, { seed: 7 })
    sky = blockSky(ctx, { minutes: 8 })
  },
  startRun(ctx) {
    p = ctx.firstPerson({ at: world.start.at.toArray(), yaw: world.start.yaw })
    hand = blockHand(ctx); sky.start(8)
    things = [{ id: 'iron_pick', name: 'Pick', icon: 'pickaxe' }, { id: 'cobble', name: 'Stone', icon: 'stone', count: 20 }, { id: 'torch', name: 'Torch', icon: 'fire', count: 8 }]
    ctx.input.bind('fire', { touch: 'Dig', big: true }).bind('build', { keys: ['Mouse2', 'KeyF'], touch: 'Place' }).bind('jump', { touch: 'Jump' })
    ctx.hud.crosshair('dot')
  },
  update(dt, ctx) {
    const thing = ctx.hud.bar(things, { keep: true, wheel: true }), digging = ctx.input.down('fire')
    hand.hold(thing.id); hand.work(digging)
    const found = world.dig(digging ? dt : 0)
    if (found) for (const { name, count } of world.items(found)) if (VALUE[name]) ctx.run.add(VALUE[name] * count)
    if (ctx.input.pressed('build') && thing.count && world.build(thing.id)) { thing.count--; hand.swing() }
  },
  bot(ctx) { ctx.bot.hold('fire'); ctx.bot.move(0, ctx.time.now % 3 < 1 ? 1 : 0); ctx.bot.look(0.004, (-0.8 - p.pitch) * 0.2) },
})
```

## blockWorld(ctx, options)

Make it in `setup`. Every run starts fresh.

- `size: [160, 64, 160]`, small `[96, 48, 96]`, at most 256 by 128 by 256. `at`: middle of the underside. `seed`. `sea: 24`, 0 is dry.
- `land`: `'island'`, `'flat'` or `'empty'`. `regions: ['mountain', 'snow', 'forest', 'lake', 'desert']`, `hills: 1`, `ores: 1`. `caves`, `trees`, `plants`, `ruins`: true or false.
- `generate(x, y, z)` returns a name or null and replaces the land.
- `colors: { grass: '#c9873a', leaves: '#d2552a' }` recolours ready blocks.
- `palette: { ruby_ore: { color: '#e03050', pattern: 'ore', hard: 2, tool: 'pick', light: 5, drops: ['ruby', 2] } }` adds blocks. Also `top`, `pattern: 'brick' | 'boards'`, `falls`, `paint(pen)`.
- `keep: true` keeps changes for the next run. Only for a mode where nothing counts: yesterday's tunnels are a head start.

Cells are whole numbers from a corner. Points are metres.

| Call | Does |
| --- | --- |
| `cellAt(point)`, `center(x, y, z)` | point to `[x, y, z]` and back |
| `get(x, y, z)`, `solid(x, y, z)`, `count(name)` | read |
| `set(x, y, z, name)`, `fill([a], [b], name)`, `blast(point, radius)` | change blocks, null is air |
| `dig(seconds, reach = 5)` | digs the aimed block, returns its name when it breaks |
| `build(name, reach = 5)` | on the aimed side, false where somebody stands |
| `aim(reach)`, `ray(from, along, reach)` | `{ x, y, z, name, nx, ny, nz, distance, point }` or null |
| `use()` | opens a door, returns the aimed name, for chests |
| `breakAt(x, y, z)` | with pieces and sound |
| `top(x, z)` | point on the ground |
| `items(name)` | `[{ name, count }]` a block leaves |
| `biomeAt(x, z)` | plains, forest, desert, snow, mountain, beach, lake or sea |
| `lightAt(point)` | `{ sky, block }`, 0 to 1 |
| `inLiquid(point)` | water or lava |
| `spawnSpots({ count, near, min, max, dark, cave, biome })` | free places to stand |
| `pack()`, `unpack(text)` | changes as a short text for `ctx.save`, 10 KB after 5,000 blocks. `load()` makes the world new again |

`world.start` is `{ at, yaw }`. `world.places` has points: `cave` (mouth of the mine), `hall` (its end, with ore), `den` (a wild cave), `tower`, `gate`, `ring`, `lake`. Small lands lack some. `world.onChange = (x, y, z, now, was) => {}`.

By itself: sand and gravel fall, water flows into holes, plants and torches need support, cactus and lava hurt, breath runs out under water (`breath: 16`, 0 for ever), ladders climb, jump swims up and goes on while it is held, mobs hop up single blocks and find their way.

## Blocks

grass dirt stone slate cobble moss_cobble sand sandstone snow snowy_grass ice gravel clay core, wood birch_wood pine_wood plank birch_plank pine_plank leaves birch_leaves pine_leaves cactus, coal_ore copper_ore iron_ore gold_ore opal_ore, brick stone_brick glass lamp torch workbench furnace chest ladder door fence, wool red_wool blue_wool yellow_wool green_wool, farmland wheat tall_grass dry_bush red_flower yellow_flower blue_flower mushroom, water lava. `set(x, y, z, 'wheat', 3)` is ripe. `core` never breaks.

## The hand

`blockHand(ctx, { skin, sleeve })` in `startRun`, after `ctx.firstPerson`. `hold(name)` takes a block or thing: `pick axe shovel sword hoe` with `wood_ stone_ copper_ iron_ opal_` before it, `bread bucket water_bucket stick coal copper iron gold opal wheat seeds apple meat roast leather bone feather coin`. `work(true)` keeps swinging, `swing()` strokes once. The right tool digs two to seven times faster. Stone and ore need a pick: `world.yields(name)` is false when nothing would be left. A torch in the hand lights the way.

For a body: `body.hold(blockTool('iron_sword'))`. `blockPicture(name, 48)` is an `<img src>` for your own interface. A mesh of your own takes `thingMaterial()`: it has the light of its place when you call `relight(material, position, dt)` in every update. Its shape needs `color`, `aPx` (zeros) and `aTile` (`-1, 0, 0` for every corner).

`pixels('flag', (p) => p.fill('#a33').rect(2, 2, 4, 4, '#fff'))` makes a texture for your own meshes.

## Mistakes

- `dig` only while the button is down. Call it every update, else with 0.
- Guessed heights. The ground is near y 28: ask `world.start.at` or `world.top(x, z)`.
- Keeping the result of `aim`, `ray` or `lightAt`. The next call reuses it.
- Making the world in `startRun`. It is built again every run.
- Lamps from three.js. `torch` and `lamp` blocks cost nothing.
- Thousands of changes every frame. Hundreds are fine.
