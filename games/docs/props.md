# Props: whole places, ready objects, surfaces

A hundred and sixty objects and eleven places, each made with one call. They use the theme colours, bring their own colliders, and are merged or instanced by themselves. Fronts look along +Z.

## A whole place

`ctx.world.place(name, { size, seed, at, ...options })` builds ground, scenery and horizon, and returns where everything is. Call it once in `setup`, without `world.ground()`.

```js game
import { creature, defineGame, humanoid } from '@coinop/engine'
import manifest from './manifest.json'

let site, player, chests

export default defineGame({
  manifest,
  setup(ctx) {
    site = ctx.world.place('dungeon', { size: 72, seed: 4 })
    ctx.nav({ area: site.area, cell: 0.5 })
    chests = site.props.chest ?? []
  },
  startRun(ctx) {
    player = ctx.thirdPerson({ body: humanoid({ look: 'knight' }), at: site.spawn.at, yaw: site.spawn.turn, health: 100 })
    ctx.input.bind('use', { keys: ['KeyE'], touch: 'Open' })
    for (const s of site.spawns.slice(4, 12)) ctx.mobs.add({ body: creature({ kind: 'crawler' }), at: s.at, health: 30, speed: 3, think: (m) => { if (m.distance() < 14) m.seek() } })
  },
  update(dt, ctx) {
    const near = chests.find((c) => !c.isOpen && c.position.distanceTo(player.position) < 2)
    ctx.hud.prompt(near ? 'E' : null, 'Open')
    if (near && ctx.input.pressed('use')) { near.open(); ctx.run.add(100) }
  },
})
```

Every place returns `{ area, spawn, spawns, doors, rooms, roads, spots, props, free(x, z, radius) }`. A spot is `{ name, at, turn, size? }`. `area` fits `ctx.nav`. `spawns` are clear points all over. `roads` are `{ from, to, width }`: streets, corridors, trails. `props.<name>` lists props to use. All spots are on floor that can be reached on foot.

| Place (size) | What it is | `spots` | Options |
|---|---|---|---|
| town (120) | streets, shops, flats, park, cars | crossings, lots, parks, yards | road 10, block 30 |
| streets | only roads and empty lots | lots, crossings | same |
| rooftops (90) | roofs joined by planks | roofs | |
| farm (90) | barn, house, fields, pond, pier | fields, plots, meadow, fishing | crops: false = bare soil |
| dungeon (72) | rooms and corridors by seed | boss, torches | color, roof: true, doors: false |
| mansion (40) | nine furnished rooms, garden | windows, entrance | roof: true, doors: false |
| space (100) | moon base | pads, crystals | kind: 'belt' |
| stadium (90) | pitch, stands, crowd | goals, corners, center, home, away | kind: 'football', 'court', 'arena'; crowd 0.85 |
| island (110) | beach, jungle, lagoon, huts | lagoon, camp, fishing, treasure | volcano: true |
| forest (100) | clearings, stream, trails | clearings, bridges, fishing | |
| canyon (110) | gorge with ledges | path, ledges, climb, bridges, camp | color |

- Dungeon room names: start, lair, treasure, library, crypt, store, shrine, traps, prison. Mansion: hall, gallery, dining, living, kitchen, library, bedroom, bathroom, music.
- `space` with `kind: 'belt', size: 300, rocks: 90, rings: 8` has no floor: for ships. `spots.rings`, `props.rings`.
- Leave roofs off when the camera is above.
- Theme `time: 'night'` suits dungeon and space, `'dusk'` mansion.

## One object

`ctx.world.prop('set/name', { at, turn, scale, color, trim, collide, light, open, dynamic, ...options })`

```js
// top
let gate, board
// setup
const { world } = ctx
world.ground({ size: 80, surface: 'turf' })
world.prop('city/bench', { at: [2, 0, 4], turn: Math.PI / 2 })
world.prop('home/door', { at: [0, 0, 8], auto: 2.5 }) // opens for anyone within 2.5 m
world.prop('toy/hammer', { at: [0, 0, 16], speed: 2 }) // throws whoever it hits
world.prop('dungeon/spikes', { at: [6, 0, 6], every: 2, damage: 20 }) // up and down every 2 s
gate = world.prop('dungeon/gate', { at: [12, 0, 0] })
world.prop('dungeon/plate', { at: [12, 0, 6], onPress: (on) => gate.open(on) })
board = world.prop('sport/scoreboard', { at: [0, 0, -20] })
board.show('2 : 1', 'Round 3')
```

Returned: `position, parts, isOpen, open(yes), close(), toggle(), touches(point, pad), show(...lines), picture(texture)`. With `dynamic: true` also `move(x, y, z, turn)`, `remove()`, `set({ ...options })`.

- Dangerous and springy props act alone, on players and mobs. Change them with `damage`, `knock` or `onTouch: (who, prop) => {}`, which replaces the effect.
- Doors, chests and gates start each run as they were made.
- `light: true` adds a real lamp. Six in a level at most.

Things made during a run, such as gems, crops and cards, need `dynamic: true` and `run.own`. Hundreds are cheap:

```js
// top
let gems
// startRun
gems = Array.from({ length: 64 }, (_, i) => ctx.run.own(ctx.world.prop('toy/gem', { at: [i % 8, 0, i >> 3], kind: i % 6, dynamic: true })))
gems[0].set({ kind: 'star' })
gems[1].move(1, 2, 0)
gems[2].remove()
```

## Names

Numbers are defaults. `size` is `[width, height, depth]`. (a, b) are the values of `kind`, the first is the default. **o** opens.

**city/** bench, bin, hydrant, lamp, traffic-light (green, amber, red; every), bus-stop, billboard, shop 8×7.2×7, apartment 10×15×9, tower 12×34×12, car (hatch, saloon, van, pickup), tree, hedge 3×0.9×0.8, fountain, crossing, sidewalk 4×0.16×12, road (straight, corner, tee, cross, end), water-tank, vent (box, pipe), barrier, washing, skylight

**farm/** barn, house, silo, windmill, plot (wet: true), field 8×0.1×10 (crop, stage), wheat corn carrot tomato pumpkin sunflower (each stage 0-3), hay (bale, round; stack), well, coop, trough (water, hay), scarecrow, pier (length 9), boat, greenhouse, gate **o**, cart (empty, hay, pumpkins), hive, mailbox

**dungeon/** door **o** 2.2 wide, gate **o**, chest **o**, torch, brazier, altar, pillar (height 4), spikes, plate, cage **o**, bones, bookshelf, barrels (amount), stairs, trap (swinging blade), portal (onTouch), statue, banner, crystal

**home/** bed, table (square, round), chair, sofa (width), cupboard **o** (tall, low), clock, painting (seed), lamp (floor, table, ceiling), stove, fridge **o**, sink, bath, window, curtain **o**, staircase 1.8×3×4.2, fireplace, door **o**, piano, rug (square, round), plant

**space/** asteroid (size, seed, spin), planet (rock, ocean, lava, ice, gas; radius, ring: true, far: true = in the sky), giant, module (tube, dome, tower), pad, antenna, solar, crate, console (show), airlock **o**, crater, crystals, tank, beacon, satellite, ring (radius 4, onTouch), rocket

**sport/** goal (big, small; `goal.touches(ball)`), net, hoop, flag (pin, corner, finish), hole, bumper, ramp, stands (width, rows, crowd), floodlight, scoreboard (show), lane, pin, pins, cone, hurdle, fairway (straight, end, corner, open), podium, trophy

**nature/** waterfall, bridge (plank, rope, stone; length 8, runs along Z), cave (onTouch), arch, spire, mushroom (bounce: 13), cactus (tall, round, pads; damage), coral (branch, brain, fan, tubes), seaweed, vines, log (solid, hollow), stump, campfire, tent (ridge, dome), lily (one, many), volcano, iceberg (berg, floe), fern, reeds, bigtree, wreck, hut, sign

**toy/** hammer, spinner (arms, high: true = second bar), pendulum (every), seesaw, conveyor (speed 2.5, along +Z), trampoline (power 13), slide, candy (lollipop, cane, gumdrop, donut, wrapped, bean, cupcake, mint), gear (teeth, speed), domino **o**, balloon (round, heart, long), gift **o**, block (cube, arch, roof, post, plank, half), gem (diamond, square, round, triangle, star, heart), card (face, back; cost, picture), note (pad, note, hold), die (value), arch (onTouch: checkpoints), target **o** (falls over)

`propNames()` and `siteNames()` list them in code.

## Surfaces

For every `surface` option, besides `concrete, grass, sand, rock, metal, wood`: `brick cobble snow ice lava dirt mud leaves bark marble tiles asphalt planks roof plaster carpet fabric hay moss dungeon panel circuit rust turf`. `lava` and `circuit` glow. They tint your colour. `SURFACES.brick.color` is the natural one.

```js
// setup
ctx.world.box({ at: [0, 0, 5], size: [6, 3, 0.4], surface: 'brick', color: SURFACES.brick.color })
```

Shapes for your own models, drawn into a sculpt: `bar(s, w, h, d, o)`, `rod(s, r0, r1, h, o)`, `extrude(s, points, depth, { hole })`, `plate(s, w, h, depth, o)`, `fire(s, size, at)`.

## Common mistakes

1. `turn: 90`. Use `Math.PI / 2`.
2. Static props in `startRun`: they pile up. Put them in `setup`, or use `dynamic: true` with `run.own`.
3. `move`, `remove` or `set` on a prop without `dynamic: true` stops with an error. `set` also refuses props with moving parts.
4. `ctx.nav()` before the place exists. Inside houses and dungeons use `cell: 0.5`.
5. `sky.set({ ... })` after `place('space')` brings clouds back: add `clouds: 0`.
6. Asteroids, planets and balls of `space/` have `at` in their middle.
7. Two places in one level. Use one, and add props where `site.free(x, z, 3)` is true.
