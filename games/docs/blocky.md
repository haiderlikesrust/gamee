# A blocky game

A world of one metre blocks with pixel textures, box people, box beasts, day and night, a bag and a workbench. Every part works without options and collides, lights and draws itself. `ctx.fx`, `ctx.audio`, `ctx.hud`, `ctx.mobs` and the players work as always. Use only blocky things in it: smooth models from `ctx.shapes` look foreign. The manifest says `"look": "blocky"`, or these parts do not exist.

```js
import { blockDrops, blockHand, blockHerd, blockSky, blockWorld, defineGame, inventory } from '@ploot/engine'
import manifest from './manifest.json'

const GOAL = 12
let world, sky, p, hand, bag, drops, herd, next

export default defineGame({
  manifest,
  setup(ctx) {
    world = blockWorld(ctx, { seed: 7 })
    sky = blockSky(ctx, { minutes: 8 })
  },
  startRun(ctx) {
    sky.start(8); next = 0
    p = ctx.firstPerson({ at: world.start.at.toArray(), yaw: world.start.yaw, walk: 4.6, sprint: 6.8, slide: false })
    hand = blockHand(ctx)
    bag = inventory(ctx, { key: 'KeyQ', start: { wood_pick: 1, wood_sword: 1, torch: 8, bread: 3 } })
    drops = blockDrops(ctx, { bag })
    herd = blockHerd(ctx, { sky, drops, onBeaten: () => ctx.run.add(50) })
    ctx.input.bind('fire', { touch: 'Dig', big: true }).bind('build', { keys: ['Mouse2', 'KeyR'], pad: [6], touch: 'Place' }).bind('jump', { touch: 'Jump' })
    ctx.hud.crosshair('dot')
  },
  update(dt, ctx) {
    const fire = ctx.input.down('fire'), foe = herd.ahead(), name = bag.held, info = name ? bag.info(name) : null
    hand.hold(name); hand.work(fire && !foe)
    if (fire && foe && ctx.time.now > next) { next = ctx.time.now + 0.42; hand.swing(); herd.strike((info?.damage ?? 4) * ctx.coin.effect('damage')); if (info?.uses) bag.wear() }
    if (drops.dug(world.dig(fire && !foe ? dt : 0))) { ctx.run.add(1); if (info?.uses) bag.wear() }
    if (ctx.input.pressed('build')) {
      const block = world.aim()?.name
      if (block === 'workbench' || block === 'furnace') bag.open(block)
      else if (name && !bag.eat() && world.blocks.has(name) && world.build(name)) { bag.take(name); hand.swing() }
    }
    ctx.hud.objective([{ text: 'Find copper', count: bag.count('copper'), of: GOAL }])
    ctx.hud.marker('mine', world.places.cave, { icon: 'pickaxe', label: 'Mine' })
    if (bag.count('copper') >= GOAL) { ctx.run.add(500); ctx.run.end({ won: true, title: 'Copper for everybody' }) }
  },
  bot(ctx) { ctx.bot.hold('fire'); ctx.bot.move(0, ctx.time.now % 3 < 1 ? 1 : 0); ctx.bot.look(0.004, (-0.8 - p.pitch) * 0.2) },
})
```

World, sky and buildings in `setup`. Hand, bag, drops and herd in `startRun`, after the player.

## blockWorld(ctx, options)

An island with plains, forest, desert, snow, a mountain with a mine, a lake and three ruins.

- `size: [160, 64, 160]`, at most 256 by 128 by 256. `seed`. `sea: 24`, 0 is dry.
- `land`: `'island'`, `'flat'`, `'empty'`. `regions: ['mountain', 'snow', 'forest', 'lake', 'desert']`, `hills: 1`, `ores: 1`. `caves`, `trees`, `plants`, `ruins`: true or false.
- `generate(x, y, z)` returns a block name or null and replaces the land.
- `colors: { grass: '#c9873a', leaves: '#d2552a' }` recolours ready blocks.
- `palette: { ruby_ore: { color: '#e03050', pattern: 'ore', hard: 2, tool: 'pick', light: 5, drops: ['ruby', 2] } }` adds blocks. `pattern` is also `'brick'` or `'boards'`. `paint: (p) => p.fill('#667').rect(4, 4, 8, 8, '#fd8')` paints one yourself, 16 by 16 pixels. `hard: Infinity` never breaks.
- `keep: true`: what a player built stays for the next run. Only for a mode where nothing counts, because yesterday's tunnels are a head start. Without it every run starts fresh.
- `breath: 16`: seconds under water before it hurts, 0 is for ever.

Cells are whole numbers from a corner. Points are metres. The ground is near y 28, so never guess a height.

| Call | Does |
| --- | --- |
| `cellAt(point)`, `center(x, y, z)`, `top(x, z)` | point to `[x, y, z]`, middle of a cell, point on the ground |
| `get(x, y, z)`, `solid(x, y, z)`, `first(x, y, z)` | name or null, true or false, name when the first run began |
| `set(x, y, z, name)`, `fill([a], [b], name)`, `blast(point, radius)` | change blocks, null is air |
| `dig(seconds, reach = 5)` | digs the aimed block, returns its name when it breaks. Every update, with 0 while the button is up |
| `build(name, reach = 5)` | on the aimed side, false when it cannot stand there |
| `aim(reach)`, `ray(from, along, reach)` | `{ x, y, z, name, distance, point }` or null, reused by the next call |
| `yields(name)` | false when nothing would be left of the block with this in the hand: stone and ore need a pick, and take three times as long without one |
| `use()`, `breakAt(x, y, z)` | opens a door, breaks a block with pieces and sound |
| `biomeAt(x, z)`, `lightAt(point)`, `inLiquid(point)` | region, `{ sky, block }` from 0 to 1, water or lava |
| `spawnSpots({ count, near, min, max, dark, cave, biome })` | free places to stand |
| `route(from, to, near = 1.5)` | points to walk along, or null. For a new goal, not in every update. A fourth argument `(name) => cost` lets the way lead through blocks |
| `pack()`, `unpack(text)`, `load()` | changes as a short text and back, and the world new again |

Until next time: `save = ctx.save({ start: { land: '' } }, () => { save.start.land = world.pack() })` in `setup`, `world.unpack(save.start.land)` in `startRun`. The function runs right before it is written. 5,000 blocks of tunnels take 10 KB of the 32.

`world.start` is `{ at, yaw }`. `world.places`: `cave` (mouth of the mine), `hall`, `den`, `tower`, `gate`, `ring`, `lake`. Small lands lack some. `world.onChange = (x, y, z, now, was) => {}`. `world.hurtBy` is what hurt the player last (`'trudger'`, `'lava'`, `'cactus'`, `'water'`), for the title at the end.

By itself: sand falls, water flows, plants and torches need support, cactus and lava hurt, ladders climb, jump swims up and goes on while it is held, breath runs out under water, the camera from behind stays out of walls, mobs hop up blocks and find their way. Markers go around the panels, `hud.toast` with `tone: 'good'` waits in a row at the top right, any other toast is one line under the middle of the view. `world.screen.fill('day', sky.part)` draws a thin bar into a `hud.stat` box.

**Blocks:** grass dirt stone slate cobble moss_cobble sand sandstone snow snowy_grass ice gravel clay core, wood birch_wood pine_wood plank birch_plank pine_plank leaves birch_leaves pine_leaves cactus, coal_ore copper_ore iron_ore gold_ore opal_ore, brick stone_brick glass lamp torch workbench furnace chest ladder door fence, wool red_wool blue_wool yellow_wool green_wool, farmland wheat tall_grass dry_bush red_flower yellow_flower blue_flower mushroom, water lava.

**Things:** `pick axe shovel sword hoe` with `wood_ stone_ copper_ iron_ opal_` before it, bread bucket stick coal copper iron gold opal wheat seeds apple meat roast leather bone feather coin.

## blockSky(ctx, { minutes: 8, start: 8, view: 78 })

`minutes` is a full day, 0 stops the clock. `view` is where fog ends the world, `cover: 0.42` how much of the sky the clouds take. `sky.start(hour)` in `startRun`. `sky.hour` can be set. `sky.part` is how much of this day or night is over. `sky.day`, `sky.night` (18:24 to 5:45), `sky.onNight = (day) => {}`, `sky.onDay`. A light the creator picked stands still while the clock goes on: `sky.still` is that light or null, `sky.late` is night by the clock, `sky.night` is night by the light. The weather comes by itself. Never call `ctx.sky.set` with it.

## Hands and bodies

`blockHand(ctx, { skin, sleeve })`: `hold(name)`, `work(true)` while digging, `swing()` once. The right tool digs two to seven times faster, a torch in the hand lights the way.

From behind: `body = boxBody({ look })`, `ctx.thirdPerson({ body, at, yaw, distance: 5 })`. When the thing in the hand changes: `world.tool = name; body.hold(name ? blockTool(name) : null)`. Dig with reach 7. Looks: miner, scout, smith, pilot, farmer, polar, clockwork, gold. `boxBody({ kind: 'villager', seed: 7 })` is a neighbour.

## inventory(ctx, { key: 'KeyE', pad: 3, start, items, recipes, near: 5 })

Draws the bar (eight places, seven on a phone), binds its key and buttons, stops the game while the bag is open. Do not use `hud.bar` or a `bag` key next to it.

| Call | Does |
| --- | --- |
| `held`, `select(i)`, `hold(name)` | thing in the hand, take a place or a thing into the hand |
| `add(name, n)`, `take(name, n)`, `count(name)` | `take` is false when there are not enough |
| `can(name)`, `make(name)` | look at recipes and a workbench or furnace near by |
| `wear()`, `eat()` | use up the tool, eat what is held |
| `info(name)` | `{ name, text, stack, uses, food, damage }` |
| `open(station)`, `close()`, `save()`, `load(data)`, `slots` | |

Recipes for tools, torches, furniture and food are ready. More: `recipes: [...RECIPES, { make: 'crown', from: { gold: 5, plank: 1 }, at: 'workbench' }]` with `items: { crown: { name: 'Crown', text: 'Shines.', paint: (p) => p.rect(4, 6, 8, 5, '#ffd34d') } }`. `plank`, `wood` and `wool` stand for every kind.

## blockDrops(ctx, { bag, onTake })

`drops.dug(world.dig(…))` lets the pieces jump out and returns the name. `drops.pop(name, at, count)` anywhere. `onTake(name, count)` returns true when the game used the thing itself.

## blockHerd(ctx, options)

Keeps beasts around the player. By day woolly, rootling, clucker, longear. At night trudger (slow), springer (leaps), lampling (throws fire). In caves lurker (looks like a rock). All warn before they hit, never through a wall, burn at sunrise and stay away from torches.

- `sky`, `drops`, `day: 8`, `night: 6`, `cave: 4` (how many near the player, 0 for none), `kinds: { night: ['trudger'] }`, `power: 1` or a function, `onBeaten(kind, mob)`, `names`.
- `herd.spawn(kind, at, { yaw, health, speed })`, `herd.ahead(reach = 3)`, `herd.strike(damage, reach = 3)`. `herd.many('night')` counts a group, `herd.fights(kind)` is false for animals.
- `defineMind(kind, { group: 'friend' })` is for one that belongs to the player: the herd neither counts nor removes it and no blow finds it. `mob.data.own = 1` keeps an animal the same way. In `onBeaten(kind, mob, hit)`, `hit.cause` is what your own `mob.hurt(n, { cause: 'wolf' })` said.
- The finale comes only when called: `herd.spawn('mossback', world.spawnSpots({ min: 18, max: 30 })[0])`. It breaks walls and fights in three parts, faster each time. Its health is 420, give 800 or more for a finale.
- `defineMind('trudger', { health: 40, speed: 2, damage: 8, loot: [['iron', 0, 2]] })` changes a kind.

**A new creature** has a body and a mind. All numbers of a body are pixels, 16 to a metre, measured in the standing body with +Z in front: `bones` are `[parent, x, y, z]`, `add(bone, middle, size, paint)` hangs a box on a bone.

```js
defineBeast('duster', {
  px: 1 / 16, height: 1.15, radius: 0.35, stride: 0.5,
  bones: { root: [null, 0, 0, 0], body: ['root', 0, 5, 0], head: ['body', 0, 11, 1], legL: ['root', 2, 5, 0], legR: ['root', -2, 5, 0] },
  legs: [['legL', 0], ['legR', 0.5]],
  skin(rng, add) {
    add('body', [0, 8, 0], [8, 7, 5], (p) => p.cloth('#7a4f99', 0.12, 0.2))
    add('head', [0, 14.5, 1], [9, 7, 8], (p, side) => { p.cloth('#8f63b0', 0.1); if (side === 'front') p.rect(1, 2, 2, 2, '#ffe08a', 1).rect(6, 2, 2, 2, '#ffe08a', 1) })
    for (const s of [1, -1]) add(s > 0 ? 'legL' : 'legR', [s * 2, 2.5, 0], [3, 5, 4], '#4a2f63')
  },
  pose(b) { b.rot('head', b.lookX * 0.8 + b.strike * 0.4, b.lookY); b.rot('body', b.strike * 0.5) },
})
defineMind('duster', { like: 'trudger', health: 30, damage: 6, loot: [['opal', 0, 1]] })
// blockHerd(ctx, { sky, drops, kinds: { night: ['duster', 'trudger'] } })
```

## A second way to play

`calm = titleButton(ctx, { label: 'Build in peace', casual: true })` in `setup` puts a button under Play. Ask `calm.on` in `startRun`: no herd, all blocks. `casual` means that nothing counts: no points, no rules of the creator, no time limit, no item used up. A run without points is not ranked.

## With other people

One world for a whole match, chests for all and figures of boxes: `shareWorld`, `blockChests`, `blockCompany` and `sky.share()` in the guide blocks-together.

## Rules that make it good

- Something to hold and a clear next step within ten seconds. `hud.objective` for the step, `hud.marker` for the place.
- Say what a tool must be made of before an ore breaks, and tell the player when it is not enough.
- Torches are the light. Never add lamps from three.js.
- Points for finds, tools, beaten creatures and nights, not for every block: digging is endless.
- Hundreds of changed blocks in a frame are fine, thousands are not.
