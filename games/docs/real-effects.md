# Real effects: smoke, dirt, light and sound of a fight

Photographic effects lit by the sun and sky of the level. Short calls, strong defaults. Metres, `at` = `[x, y, z]` or Vector3. They only show and sound: damage stays with your game.

## Start

Call `effects` in `setup`, after `realLight`. It loads pictures, sounds and shaders, so the first shot does not stutter.

```js
effects(ctx, { wind: [0.7, 0, 0.35] })          // wind in m/s moves all smoke
sounds(ctx, { place: 'street' })                // echo: street, room, open. Leave place out to measure the walls
```

## Shots

`shot(ctx, { at, dir, gun?, own?, quiet?, by?, hit?, to?, kind?, on?, eject?, sound? }) → Hit | null`

Flash, light, barrel smoke, tracer, empty case, impact, hole, echo and near miss in one call. `at` is the muzzle. Guns: pistol, smg, rifle, marksman, shotgun, sniper, lmg, launcher.

```js
const hit = shot(ctx, { at: [0, 1.4, 4], dir: [0, 0, -1], gun: 'rifle', by: ctx.player })
if (hit) ctx.hud.toast(`Hit at ${hit.distance.toFixed(0)} m`)
```

- `own: true` for the player's gun: smaller flash. With `viewGun`, call `gun.fire()` for the gun and `impact()` for the hit instead of `shot()`.
- Pass `hit` when you already have a raycast. `null` means it hit nothing.
- Parts: `muzzle(ctx, { at, dir, gun, own, quiet })`, `casing(ctx, at, dir, { gun, ground })`, `tracer(ctx, from, to, { color })`, `nearMiss(ctx, from, to)`. The last three take Vector3 only.

## Impacts

`impact(ctx, { at, normal?, kind?, on?, size?, color?, mark?, sound? })`

Kinds: concrete, metal, wood, dirt, glass, fabric, flesh (cloth dust, never blood), water, snow. `on` takes a surface name, material or mesh instead: plaster and brick get their own holes.

```js
impact(ctx, { at: [0, 1.5, -5.7], normal: [0, 0, 1], on: 'plaster' })
impact(ctx, { at: [1, 0, 0], kind: 'dirt', size: 1.6 })   // 0.7 pistol, 1 rifle, 1.6 sniper
```

Set `mark: false` on things that move. A burst into one spot raises less dust with every round, so the target stays in sight.

## Explosions

`blastFx(ctx, { at, size?, scale?, dust?, debris?, sound?, shake?, mark? })`

Sizes: `grenade` (dust, almost no fire), `vehicle` (rolling fireball, black column, scrap), `building` (wall of dust, flying bricks). Shake fades with distance and follows the player's setting.

```js
blastFx(ctx, { at: [0, 0.1, -2], size: 'vehicle', dust: '#8b7f6d' })
ctx.mobs.blast([0, 0.1, -2], 6, 100)            // the damage, next to it
```

## Things that go on

Each returns `{ strength, running, stop() }`. Made in `setup` they run in every run, made in a run they end with it.

```js
smoke(ctx, { at: [4, 0, -3], look: 'white', size: 0.3 })   // white, grey, black, dust, screen
smoke(ctx, { at: [-3, 0, 0], look: 'screen', seconds: 18 }) // smoke grenade
const fire = burning(ctx, { at: [-4, 0, -4], size: 1.2 })  // 0.4 barrel, 1.2 engine, 2 car
fire.strength = 0.5
smokeColumn(ctx, { at: [60, 0, -180], height: 85 })        // horizon, 80 to 300 m out
embers(ctx); driftDust(ctx, { color: '#a8987e' }); ash(ctx)
rain(ctx, { amount: 1 })                                   // with realLight mood 'storm'
```

Own one: `standing(ctx, at, (dt, me) => { ... })`.

## Sound

`air(ctx, { wind?, battle?, city?, birds?, radio?, place? }) → { set(), stop() }`, layers from 0 to 1. Call it in `startRun`.

```js
const place = air(ctx, { wind: 0.6, battle: 0.7 })
place.set({ battle: 0.2, radio: 0.4 })
footstep(ctx, 'gravel', undefined, { run: true })          // give a Vector3 for other people
gunSound(ctx, 'rifle', new THREE.Vector3(40, 1, -90))      // far away: late and dull
sound(ctx, 'reload-rifle', { volume: 0.8 })
```

`sound(ctx, name, { at?, volume?, pitch?, vary? })`. Names:

- guns: gun-pistol, gun-smg, gun-rifle, gun-marksman, gun-lmg, gun-shotgun, gun-sniper, gun-launcher, gun-quiet, tail-street, tail-room, tail-open, far-rifle, far-heavy
- bullets: snap, whizz, ricochet, casing-hard, casing-soft, hull
- handling: mag-out, mag-in, bolt, reload-rifle, reload-pistol, shell-in, pump, dry-fire, grenade-pin, cloth, gear
- hit-: concrete, metal, wood, dirt, glass, fabric, body, water, snow
- blast-: grenade, vehicle, building, far. Then debris-fall
- step-: concrete, metal, wood, dirt, gravel, grass, sand, snow, mud, water, glass, fabric. Then land
- shout-: contact, flank, suppress, grenade, reload, push, retreat, down, pain, heavy. Made-up voices without words, `fighter` uses them by itself
- loops for `soundLoop(ctx, name, volume)`, which returns `{ volume(), pitch(), stop() }`: air-wind, air-city, air-battle, air-birds, air-radio, air-fire, air-rain

## Own debris and sparks

```js
bits(ctx).add('brick', 0, 2, 0, { size: 0.2, vx: 2, vy: 4, vz: 0, color: '#85604f' })
sparks(ctx, new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0), 20)
```

Bits: chip, brick, splinter, shard, scrap, brass, hull.

## Common mistakes

- Making `burning`, `smoke` or `rain` in `update`. Each call adds another one that stays. Make it once, change `strength`.
- `shot()` plus `impact()` or `gunSound()` for the same bullet. `shot` has both.
- `blastFx` without `ctx.mobs.blast`: a big bang that hurts nobody.
- Bright dust colours. Take the colour of the ground, a little lighter.
- More than about four fires in one view. Far smoke does the same job.
- Colliders without a tag count as concrete. Tag them `metal`, `wood`, `dirt` or with a surface name. `car`, `rail`, `tree` and `rubber` work too.
- `ctx.fx.explosion` and `ctx.fx.smoke` belong to the cartoon look. Do not mix.
