# Life in a world of blocks

Box people, beasts, day and night, drops and a bag with a workbench. They go with `blockWorld` (blocky-world.md) and work without options.

```js
import { blockDrops, blockHerd, blockSky, blockTool, blockWorld, boxBody, defineGame, inventory } from '@coinop/engine'
import manifest from './manifest.json'

let world, sky, p, body, bag, drops, herd, held, next

export default defineGame({
  manifest,
  setup(ctx) {
    world = blockWorld(ctx, { seed: 7 })
    sky = blockSky(ctx)
  },
  startRun(ctx) {
    sky.hour = 8; sky.day = 1; held = undefined; next = 0
    body = boxBody({ look: ctx.coin.tier > 2 ? 'gold' : 'miner' })
    p = ctx.thirdPerson({ body, at: world.start.at.toArray(), yaw: world.start.yaw, walk: 4.3, run: 6, distance: 5 })
    bag = inventory(ctx, { start: { wood_pick: 1, wood_sword: 1, torch: 8, bread: 3 } })
    drops = blockDrops(ctx, { bag })
    herd = blockHerd(ctx, { sky, drops, onBeaten: () => ctx.run.add(50) })
    ctx.input.bind('fire', { touch: 'Hit', big: true }).bind('build', { keys: ['Mouse2', 'KeyF'], pad: [6], touch: 'Use' }).bind('jump', { touch: 'Jump' })
    ctx.hud.crosshair('dot')
  },
  update(dt, ctx) {
    const fire = ctx.input.down('fire'), foe = herd.ahead(), name = bag.held
    if (name !== held) { held = name; world.tool = name; body.hold(name ? blockTool(name) : null) }
    if (fire && ctx.time.now > next) {
      next = ctx.time.now + 0.42; body.play('slash')
      if (foe) { herd.strike(bag.info(name ?? '').damage ?? 4); bag.wear() }
    }
    if (drops.dug(world.dig(fire && !foe ? dt : 0, 7))) { ctx.run.add(1); bag.wear() }
    if (ctx.input.pressed('build')) {
      const block = world.aim(7)?.name
      if (block === 'workbench' || block === 'furnace') bag.open(block)
      else if (!bag.eat() && name && world.build(name, 7)) bag.take(name)
    }
  },
  bot(ctx) { ctx.bot.move(0, 1); ctx.bot.hold('fire'); ctx.bot.look(0.004, -0.4 - p.pitch) },
})
```

Make world and sky in `setup`, the rest in `startRun`.

## boxBody({ kind, look, seed, height })

A `Character` made of boxes: `hold`, `play`, `crouch`, `flash`. Give it to `ctx.thirdPerson`, `ctx.mobs.add` or `ctx.add`.

- `look`: miner, scout, smith, pilot, farmer, polar, clockwork, gold. Gold is for top holders of the coin.
- `kind: 'villager', seed: 7`: 64 different neighbours. `height: 1.25` is a child.

## blockSky(ctx, { minutes: 8, start: 8, view: 78, clouds: 64, cover: 0.42, dark: 0.4 })

`minutes` is a full day, 0 stops the clock. `view` is where fog ends the world. `dark` 1 is almost black. `top`, `horizon` are colours.

`sky.start(hour)` in `startRun`. `sky.hour` can be set. `sky.part` is how much of this day or night is over. `sky.day` counts from 1. `sky.night` is true from 18:24 to 5:45. `sky.light` is 0 to 1. `sky.onNight = (day) => {}`, `sky.onDay = (day) => {}`.

**Light and weather of the creator.** The weather comes by itself: fog, rain, snow and embers lie over the colours of the hour, and nothing falls under a roof. A light the creator picked stands still while the clock goes on. Then `sky.still` is that light, else it is null. `sky.late` tells whether the clock has night, `sky.night` whether it is dark: with a light that stands still these two differ. Count nights with `late`, let creatures out with `night`. A rule that changes the time moves the clock, so `onNight` and `onDay` run as always.

## blockHerd(ctx, options)

Keeps beasts around the player. Every one is a normal mob of `ctx.mobs`.

| Kind | Is |
| --- | --- |
| woolly, rootling, clucker, longear | peaceful, give wool, meat, feathers, leather |
| trudger | night, slow, strikes with both arms |
| springer | night, crouches, then leaps |
| lampling | night, throws fire at a marked spot |
| lurker | caves, looks like a rock, hates torches |
| mossback | finale in three parts: stamps, throws rocks, charges, breaks walls |

All warn before they hit, and no blow goes through a wall. Night creatures burn at sunrise. Torches keep new ones away.

- `sky`, `drops`, `day: 8`, `night: 6`, `cave: 4` (how many live near), `kinds: { night: ['trudger'] }`, `power: 1` or `() => 0.8 + sky.day * 0.2`, `onBeaten(kind, mob)`, `names: { mossback: 'The Old One' }`.
- `herd.spawn(kind, at, { yaw, health, speed })` returns the mob.
- `herd.ahead(reach = 3)`: nearest one in front, or null. `herd.strike(damage, reach = 3)` hits it.

The finale never comes by itself: `herd.spawn('mossback', world.spawnSpots({ min: 18, max: 30 })[0])`.

`defineMind('trudger', { health: 40, speed: 2, damage: 8, loot: [['iron', 0, 2]] })` changes a kind. Its own `think(herd, mob, body, dt)` uses `herd.reaches(mob)` (a free line to the player), `herd.chase(mob, 1)` and `herd.hit(mob, reach, halfAngle, knock)`.

## blockDrops(ctx, { bag, onTake, reach: 2.4, life: 240 })

- `drops.dug(world.dig(…))`: what the block leaves jumps out. Returns the name.
- `drops.pop(name, at, count = 1)`, `drops.toss(name, count)`, `drops.clear()`.
- `onTake(name, count)` returns true when the game used the thing itself: `(n, c) => n === 'coin' && (ctx.run.add(c * 10), true)`.

`paintItem('ruby', (p) => p.rect(5, 5, 6, 6, '#e03050'))` draws a new thing, 16 by 16.

## inventory(ctx, { slots: 32, start, items, recipes, key: 'KeyE', near: 5 })

Draws the bar with eight slots (seven on a phone), binds the key, pad and touch button, stops the game while open.

| Call | Does |
| --- | --- |
| `held`, `selected`, `select(i)` | name in the hand, place 0 to 7 |
| `add(name, n)` | returns how many did not fit |
| `take(name, n)` | false when there are not enough |
| `count(name)`, `can(name)`, `make(name)` | `can` and `make` look at recipes and a near workbench or furnace |
| `wear(n)`, `eat()` | uses up the tool in the hand, eats what is in it |
| `info(name)` | `{ name, text, stack, uses, food, damage }` |
| `open(station)`, `close()`, `save()`, `load(data)`, `onChange` | |

Ready recipes cover planks, sticks, torches, tools of five materials, furniture, food and wool. Add some:

```js
inventory(ctx, {
  items: { ruby: { name: 'Ruby', paint: (p) => p.rect(5, 5, 6, 6, '#e03050') } },
  recipes: [...RECIPES, { make: 'ruby', count: 1, from: { opal: 2, plank: 1 }, at: 'workbench' }],
})
```

`plank`, `wood` and `wool` stand for every kind.

## Mistakes

- `hud.bar` or an own `bag` key next to `inventory`. It does both.
- `bag` or `herd` in `setup`. They belong to a run.
- Forgetting `world.tool = bag.held`. Then every tool digs like a hand.
- `ctx.sky.set` with `blockSky`. It is overwritten.
- A real light for torches. The blocks light bodies by themselves.
