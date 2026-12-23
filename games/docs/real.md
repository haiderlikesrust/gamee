# Realistic games: one page to start from

`look: 'real'` gives a game photographed light, a camera lens, real smoke, bullet holes, gun sounds, footsteps and a quiet screen design. Then build with the calls below. They already fit each other in size, colour and brightness, so leave their options alone at first.

## A complete shooter

```js
import { air, burning, defineGame, loadout, prepareGuns, prepareSquad, smokeColumn, squad, townLamps, warStreet } from '@coinop/engine'
import manifest from './manifest.json'

const GUNS = ['rifle', 'shotgun', 'marksman']
let town, guns, wave, rest

export default defineGame({
  manifest,
  look: { mood: 'overcast' },             // or just look: 'real'
  view: { from: [-1.5, 2.2, -30], look: [1, 2.4, 10] },
  setup(ctx) {
    town = warStreet(ctx, { seed: 4 })
    burning(ctx, { at: town.spots.wrecks[0].at })
    smokeColumn(ctx, { at: [-46, 0, 70] })
    air(ctx, { wind: 0.6, battle: 0.5 })
    townLamps(ctx, town)                  // only lights up at dusk and night
    ctx.nav(town.nav)                     // after everything solid stands
    prepareSquad(ctx, { guns: ['rifle', 'smg'] }); prepareGuns(ctx, GUNS)
  },
  startRun(ctx) {
    wave = 0; rest = 1
    ctx.firstPerson({ at: town.spawn.at, turn: town.spawn.turn, health: 100, regen: 8 })
    guns = loadout(ctx, GUNS, { grenades: 3 })
  },
  update(dt, ctx) {
    guns.update(dt)
    if (ctx.mobs.count('enemy') || (rest -= dt) > 0) return
    rest = 4; ctx.hud.wave(`Wave ${++wave}`); guns.addAmmo(0.5)
    squad(ctx, {
      at: town.spawns, count: 6, cover: town.cover, guns: ['rifle', 'smg'], skill: 0.3 + wave * 0.05, damage: 6,
      onDeath: (m, hit) => ctx.run.add(hit.crit ? 150 : 100),
    })
  },
  endRun: () => ({ Wave: wave }),
  bot(ctx) {
    const foe = ctx.mobs.nearest(ctx.player.position, 70)
    ctx.bot.hold('fire', !!foe && ctx.bot.aimAt(foe.eye(), 0.2) < 0.05); ctx.bot.move(0, foe ? 0 : 0.6)
  },
})
```

`loadout` brings aiming, recoil, reloading, ammo on screen, touch buttons and keys 1, 2, 3. `squad` men take cover, move up in turns and shoot back. The run ends when the player is dead.

## Light

`look: { mood, weather, wind: [x, y, z] }`. Moods: `overcast` (safest), `noon`, `dusk`, `dawn`, `storm`, `night`. Weather: `'rain'`, `'fog'`, `'snow'`. Change it later with `ctx.light.set({ mood: 'night' })`. Never add hemisphere or ambient lights: the photographed sky does that.

## Places

| Call | Gives |
| --- | --- |
| `warStreet(ctx, { seed, length: 84, enter: 6 })` | damaged street with rooms, wrecks and cover |
| `cityBlock(ctx, { style: 'estate' })` | square: `oldtown`, `estate`, `downtown`, `depot` |
| `city(ctx, { blocks: [2, 2], seed })` | living city with parked cars, trees, shops |
| `terrain(ctx, …)` | open land, see real-nature.md |

All towns return `spawn { at, turn }`, `spawns`, `cover`, `posts` (windows), `spots.wrecks`, `spots.parked`, `nav`, `roads`. Put your own things on these spots, or ask `town.free(x, z, radius)` first. A guessed place is often inside a car or a wall.

## A living city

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

## Single pieces

- `building(ctx, { style: 'oldtown', floors: 3, at, turn, enter: 1, damage: 0.4 })`
- `prop(ctx, 'sandbags', at, { turn })`, `wreck(ctx, 'van', at, { turn, fire: 0.6 })`, `parked(ctx, [{ kind: 'pickup', at, turn }])`
- `plant(ctx, [{ kind: 'oak', x: 4, z: 9 }])` for trees, `foliage(ctx, { at, radius: 30 })` for grass
- `soldier({ side: 'desert', role: 'heavy' })`, `person({ style: 'worker' })` are bodies for `ctx.mobs.add({ body, at, think })`
- `ctx.world.box({ size, at, surface: 'brick' })` is photographed too. For your own meshes: `surface('stone-wall')`, `'concrete'`, `'plaster'`, `'cobble'`, `'metal-rusted'`, `'planks'` and more
- `blastFx(ctx, { at, size: 'grenade' })`, `smoke(ctx, { at, look: 'black' })`, `impact(ctx, { at, normal, on })`, `decal(ctx, { kind: 'scorch', at })`
- `sound(ctx, 'blast-far', { at })`; `ctx.audio.play('gun-rifle')` works too

More: real-light, real-surface, real-town, real-nature, real-soldier, real-guns, real-effects.

## What keeps it looking real

- Muted colours. No bright tints, no glowing outlines, no floating coins or stars. Pickups are crates, bags and guns.
- True sizes in metres: a man is 1.8, a door 2.1, a storey 3.
- Fill the ground: kerbs, rubble, `driftDust(ctx)`. Empty flat ground looks fake first.
- One or two fires or smoke columns, not ten.

## Common mistakes

- Adding a light during a run. It rebuilds every material and the game stops for seconds. Make lamps in `setup` and change `intensity`. At most 8.
- Skipping `prepareSquad`, `prepareGuns`, `prepareCars`, `preparePedestrians`. Then the first one to appear causes a stop.
- `ctx.nav` before the last solid thing stands.
- New objects in `update`. Use `squad`, `impact`, `smoke`.
- Mixing in soft parts such as `humanoid()` or `ctx.world.tree()`: they are made for the clay look.
- `window.` in main.js: the check refuses it.
- More than about 10 soldiers or 40 people at once, or two whole towns.
- Real brands, armies, maps or blood. Hits show dust and cloth.
