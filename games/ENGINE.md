# Ploot engine v1

A small 3D engine for browser games. Renderer, sky, world, characters, controls, physics, enemies, effects, sound, menus and the coin shop are there. You write only what makes this game different.

```js
import { defineGame, humanoid, weapon } from '@ploot/engine'
```

That is the only package. `THREE` (three.js 0.188) is exported from it too.

More is in guides: you get those your genre uses, and `read_guide` gives you the others.

<!-- part guide-list -->
| Guide | Holds |
|---|---|
| `docs/movers.md` | hero under a high camera, planes and spaceships, tanks and boats, one-on-one fights, traffic, getting in and out of vehicles |
| `docs/board.md` | pointer and table camera, square and hex grids, paths for walkers, block worlds, balls |
| `docs/models.md` | all animals, monsters, people, clothes, vehicles, weapons and tools, crowds of hundreds, your own kinds |
| `docs/props.md` | 160 ready objects such as doors, houses, traps and crops, eleven complete places, more surfaces |
| `docs/screens.md` | build bars, card hands, choices, dialogue, bags, turns, teams, meters, rhythm songs, icons, more sounds and moods |

<!-- end -->
Short examples show lines to add. `// top` is the top of the file, `// setup`, `// startRun` and `// update` are the functions. Import what you use.

## 1. A complete game

`main.js` default-exports `defineGame({ ... })`. `manifest.json` holds the name, theme and tuning. Never write HTML, and never call `boot` yourself.

<!-- part example: a complete small game in one file -->
```js game
import { creature, defineGame, humanoid, weapon } from '@ploot/engine'
import manifest from './manifest.json'

let player, hero, waves, combo

export default defineGame({
  manifest,
  // Title screen camera. Optional: phone: { from, look } for tall screens.
  view: { from: [0, 3, 12], look: [0, 1.6, 0] },

  // Once, when the page opens. Everything that stays: level, sky, walking grid.
  setup(ctx) {
    ctx.world.ground({ size: 160, surface: 'grass' })
    ctx.world.scatter('pine', { count: 60, area: [-50, -50, 50, 50], gap: 4, avoid: (x, z) => Math.hypot(x, z) < 22 })
    ctx.world.ruin({ at: [-8, 0, -6], kind: 'arch' })
    ctx.world.horizon({ kind: 'mountains' })
    ctx.nav({ area: 24 })
    ctx.audio.music('heroic')
  },

  // Every time a run starts. Players, enemies, pickups and timers of the last run are already gone.
  startRun(ctx) {
    combo = 0
    hero = humanoid({ look: 'warrior' }).hold(weapon('axe'))
    player = ctx.thirdPerson({ body: hero, at: [0, 0, 0], health: 100 + ctx.coin.bonus('health') })
    player.speedScale = ctx.coin.effect('speed')
    ctx.input.bind('attack', { touch: 'Hit', big: true }).bind('dodge', { touch: 'Dodge' })
    waves = ctx.waves({ plan: (n) => ({ spawn: { hound: 2 + n } }), spawn: () => hound(ctx) })
  },

  // 60 times per second while playing. dt is always 1/60.
  update(dt, ctx) {
    waves.update(dt)
    if (ctx.input.pressed('attack') && !player.dodging && player.rooted <= 0.1) swing(ctx)
  },

  // Extra lines for the result screen.
  endRun: () => ({ Wave: waves.n }),

  // Plays the game in automatic tests.
  bot(ctx) {
    const foe = ctx.mobs.nearest(ctx.player.position)
    if (!foe) return ctx.bot.move(0, 0)
    ctx.bot.goTo(foe.position)
    if (foe.distance() < 2.4 && ctx.time.now % 0.5 < 0.02) ctx.bot.press('attack')
  },
})

function swing(ctx) {
  const near = ctx.mobs.nearest(player.position, 4)
  if (near) player.face(near.position)
  player.lunge(6, 0.18)
  player.rooted = hero.play(combo++ % 2 ? 'slash2' : 'slash', {
    onHit() {
      ctx.audio.play('swing')
      for (const m of ctx.mobs.inArc(player.position, player.facing, 2.6)) {
        m.hurt(25 * ctx.coin.effect('damage'), { from: player.position, knock: 7 })
        ctx.time.hitStop(0.05)
      }
    },
  })
}

function hound(ctx) {
  const a = ctx.rng.range(0, 6.28)
  return ctx.mobs.add({
    kind: 'hound', body: creature({ kind: 'hound' }), at: [Math.sin(a) * 18, 0, Math.cos(a) * 18], health: 40, speed: 5,
    think(m) {
      if (m.seek(null, { stop: 1.6 }) < 2 && m.every('bite', 1.2)) m.body.attack(0.4, () => { if (m.distance() < 2.2) m.target?.hurt(8, { from: m.position, knock: 4 }) })
    },
    onDeath: () => ctx.run.add(100),
  })
}
```

Two more functions are optional: `idle(dt, ctx)` runs on the title and behind the result card, so walkers, water and lamps you move yourself do not stand still there. `calm(ctx)` is false in the middle of a fight: offers of card packs wait for it.

`setup` may be `async`. If it takes longer than a second, `await ctx.loading('Building the town', 0.4)` between the steps shows the words and how far it is.

<!-- end -->
## 2. Rules of the space

- Metres, seconds, radians. Y is up. A person is 1.8 m tall. A door is 2.4 m.
- Forward is **+Z**. Yaw 0 looks along +Z and grows to the left. Facing +Z, left is +X and right is -X.
- `at: [x, y, z]` is the middle of the underside of a thing. `turn` is its yaw.
- Colours are `'#rrggbb'`, numbers or `THREE.Color`. Leave them out to use the theme.
- `update(dt)` runs at a fixed 60 steps per second. The engine blends positions between steps, so motion is smooth on every screen. Objects you move by hand need `ctx.smooth(object)` once.

## 3. manifest.json

<!-- part example: a complete small game in one file -->
```json
{
  "engine": 1, "template": "fps", "title": "Red Canyon Salvo", "tagline": "Hold the canyon.",
  "controls": [{ "keys": "W A S D", "action": "Move" }, { "keys": "Mouse", "action": "Look and fire" }],
  "scoring": { "label": "Score", "maxPerSecond": 2500, "maxPerRun": 2000000 },
  "theme": { "primary": "#2f8f86", "secondary": "#f1dcc0", "accent": "#ff9a2e", "sky": "#5fb4ea", "ground": "#c8623f", "fog": "#f0d3b4", "time": "day", "weather": "clear" },
  "params": { "playerHealth": 100, "waveGrowth": 1.7 },
  "dials": [{ "key": "waveGrowth", "label": "More enemies every wave", "min": 0.5, "max": 5, "step": 0.5, "hint": "" }],
  "moments": [{ "key": "wave-cleared", "label": "a wave is cleared" }],
  "packs": [], "look": "soft"
}
```

<!-- end -->
Keep the `template` and `look` values the game came with. `look` is `soft`, `real` or `blocky` and says which build of this engine the page loads: a `blocky` or `real` game uses parts that only its own build has. `time`: dawn, day, dusk, night. `weather`: clear, fog, rain, snow, embers. The theme colours the sky, light, fog, world pieces and menus. `primary` is main objects, `secondary` is walls and trim, `accent` glows and marks what matters, so keep it bright. Put every tuning number in `params` and read it with `ctx.num('playerHealth')`. Up to 12 controls. Keep `keys` short, separate keys with spaces for a group or commas for several.

`scoring.maxPerSecond` and `maxPerRun` are limits. The server refuses a score above them, multipliers included, so leave room for a great run. Points from rules come on top and need no room.

**Dials** are the numbers a creator can turn without a build. Each one is a param with a number in it, so `key` is its name in `params`. The engine puts the creator's value into `params` before `setup`, and `ctx.num` reads it. Offer 8 to 14 (16 at most). The label is for somebody who never plays games: "How tough enemies are", not "enemyHealthMult". Play both ends of the range. If one of them is no fun or breaks something, make the range smaller. One dial can stand for many params: multiply them by it, like `ctx.num('droneHealth') * ctx.num('enemyHealth')`. `hint` is one short line under the label, or empty.

**without** is for a game that lacks something a rule of the creator can change: `"without": ["time", "weather"]` in a game at a table under a lamp. The words are `time`, `weather`, `life`, `heal`, `damage` and `speed`. The creator is then not offered it, and the engine leaves it alone. Everything that is not on the list has to do something a player notices, so make it work first and use this only for what makes no sense.

**Moments** are what can start a rule. See 16. **Packs** are places for card packs. See 15.

## 4. ctx

Every callback gets the same `ctx`:

| Field | What it is |
|---|---|
| `world`, `sky`, `scene`, `camera`, `renderer` | the picture (5, 6) |
| `add(model, { at, turn, on })`, `crowd()` | shows and animates models (7) |
| `player`, `firstPerson()`, `thirdPerson()`, `vehicle()`, `runner()`, `viewModel()` | controllers (8) |
| `topDown()`, `flyer()`, `armor()`, `duel()`, `drive` | more controllers (movers) |
| `commander()`, `pointer`, `board()`, `path()`, `voxels()`, `balls`, `copies()`, `barOver()` | tables, grids, blocks, balls (board) |
| `input` | actions (9) |
| `physics` | rays, floors, colliders (10) |
| `mobs`, `nav()`, `waves()`, `pickups` | enemies and items (11) |
| `fx`, `audio`, `hud` | feedback (12, 13, 14) |
| `coin`, `signs`, `spot()`, `offerPack()`, `onPack()` | coin, shop, tiers, posters, card packs (15) |
| `moment()`, `onRule()`, `onHeal()` | what the creator's rules start from (16) |
| `run`, `time`, `rng`, `params`, `theme`, `num(name)` | state (17) |
| `save({ start, keep })` | what a player keeps until next time (17) |
| `bot` | test player (18) |
| `smooth(object)`, `texture('assets/x.webp', { repeat, times, turn })` | helpers |

## 5. World

<!-- part world-pieces: ground, boxes, walls, trees, scatter, terrain, water, roads, moving pieces -->
Static pieces are merged into a few meshes, so use as many as you like. They collide unless `collide: false`. Common options: `at, turn, scale, color, trim, collide, dynamic, seed`.

```js
// setup
const { world } = ctx
world.ground({ size: 200, surface: 'sand' }) // or [width, depth]
world.box({ at: [0, 0, 8], size: [6, 1.2, 3], surface: 'concrete' }) // width, height, depth
world.ramp({ at: [0, 0, 4.5], size: [3, 1.2, 4] }) // rises toward its own +Z
world.stairs({ at: [6, 0, 6], size: [3, 2, 4] }) // same, as steps
world.wall({ from: [-10, 0], to: [-10, 12], height: 2.5, thick: 0.6 })
world.crate({ at: [3, 0, 0], size: 1.5, turn: 0.3 })
world.barrel({ at: [5, 0, 0] })
world.pillar({ at: [-3, 0, 0], height: 4, radius: 0.45, broken: true })
world.arch({ at: [0, 0, 14], width: 7, height: 5 }) // walk through along Z
world.tower({ at: [-14, 0, 14], height: 9, radius: 2 })
world.building({ at: [16, 0, 14], size: [8, 7, 7], roof: 'dome' }) // flat, pitched, dome
world.lamp({ at: [2, 0, 12], height: 3.6, light: true }) // at most 6 with light: true
world.fence({ from: [10, -4], to: [18, -4], style: 'wood' }) // wood, rail
world.pipe({ at: [-12, 0, 0], points: [[0, 0, 0], [0, 2, 0], [0, 2, 6]], radius: 0.3 }) // no collision
world.banner({ at: [-2, 0, 13], height: 4 })
world.tree({ at: [12, 0, 4], kind: 'round', height: 5 }) // round, pine, palm, dead
world.bush({ at: [10, 0, 5], size: 1.2 })
world.rock({ at: [-6, 0, 6], size: 2 }) // or [w, h, d]
world.cliff({ from: [-30, 30], to: [30, 30], height: 10, depth: 5 })
world.ruin({ at: [-16, 0, -6], kind: 'wall', size: 4 }) // wall, arch, columns, corner
world.island({ at: [40, 6, 0], radius: 6, plants: 4 }) // at is the middle of the TOP
```

Doors, houses, furniture, traps, crops: `world.prop('farm/barn', { at })`. A whole town, dungeon, farm or stadium: `world.place('town')`. Names are in docs/props.md.

Many copies of one thing go through `scatter`. It is instanced and stays off walls and crates by itself. Kinds: tree, pine, palm, bush, rock, pebbles, flower, mushroom, crystal, or your own function. It costs one draw call per variant and 40 m square, so keep `variants` low on big maps. For `terrain`, `detail` is the number of squares per side, and `height` and `paint` count x and z from the middle of the terrain, not of the world.

```js
// setup
ctx.world.terrain({ size: 200, height: (x, z) => Math.sin(x * 0.05) * 2 + Math.cos(z * 0.04) * 2, surface: 'grass' })
ctx.world.scatter('tree', { count: 80, area: [-60, -60, 60, 60], gap: 3, scale: [0.8, 1.4], avoid: (x, z) => Math.hypot(x, z) < 15 })
ctx.world.scatter((s, seed) => s.cylinder(0.3, 0.25, 0.6, { at: [0, 0.3, 0], color: '#8a5a3a' }), { count: 20, area: [-30, -30, 30, 30], variants: 1 })
ctx.world.grass({ count: 900, area: [-25, -25, 25, 25], height: 0.5 })
ctx.world.water({ size: 400, at: [0, -1.5, 0] }) // looks only, check player.position.y yourself
ctx.world.horizon({ kind: 'mountains', distance: 150, height: 38 }) // mesas, mountains, hills, city, islands
```

`World.hills(height, width, seed, flat)` returns a ready height function. `flat` keeps a level disc of that radius in the middle.

Surfaces: `concrete, grass, sand, rock, metal, wood, brick, cobble, snow, tiles, asphalt, planks` (textured, more in docs/props.md), `plain`, `leaf` (sways), `glass`. `world.palette` has `main, trim, glow, ground, rock, leaf, bark, dark`.

**Moving and custom pieces.** `dynamic: true` returns a prop you can move or remove. `world.piece(name, draw, shapes, place)` builds anything from shapes and gives it colliders.

```js
// top
let door, t = 0
// setup
door = ctx.world.box({ at: [0, 0, 6], size: [3, 3, 0.4], dynamic: true })
ctx.world.piece('totem', (s) => {
  s.cylinder(0.5, 0.4, 2, { at: [0, 1, 0], color: ctx.theme.secondary, surface: 'rock' })
  s.ball(0.6, { at: [0, 2.4, 0], color: ctx.theme.primary })
  s.mirror((k) => s.ball(0.12, { at: [k * 0.25, 2.5, 0.5], color: ctx.theme.accent, glow: 3 }))
}, [{ size: [1, 3, 1] }], { at: [5, 0, 5], turn: Math.PI })
// update
t += dt
door.move(0, Math.sin(t) * 1.5 + 1.5, 6) // colliders follow. door.remove() takes it away
```

Shapes for colliders: `{ size: [w, h, d] }`, `{ kind: 'ramp', size }`, `{ kind: 'cylinder', radius, height }`, `{ kind: 'sphere', radius }`, each with optional `at`, `turn`.

**Roads.** `world.road({ points, width, closed, curbs, rails, line })` draws a track you can drive on and returns `{ length, width, point(u, side), heading(u), nearest(x, z) }`. `u` runs 0 to 1. `nearest` gives `{ progress, side, distance, y }`: `distance > width / 2` means off the road.

<!-- end -->
**Sky.** `ctx.sky.set({ time, weather, sky, horizon, fog, sunHeight, sunTurn, clouds })`, every field optional. `fog: 0.005` is clear, `0.02` is thick. `drops: false` when you draw rain and snow yourself. `ctx.renderer.post` has `bloom` (0.55), `outline` (0, try 0.6 for a cartoon look), `vignette`, `exposure`, `saturation`, `contrast`, `ao`.

<!-- part sculpt: models made from shapes -->
## 6. Shapes: Sculpt

`sculpt()` starts a model. Chain shapes, then `.mesh()` returns a `THREE.Group` with one draw call per surface. Shape options: `at, rot, scale, color, surface, rough (0-1), metal (0-1), glow (above 1.5 it blooms), shade`.

```js
// top
let gem
// setup
gem = sculpt({ color: '#6fd3ff', glow: 1.8 }).loft([{ at: [0, -0.5, 0], w: 0.05 }, { at: [0, 0, 0], w: 0.4, n: 1.2 }, { at: [0, 0.35, 0], w: 0.12 }], { seg: 6 })
  .paint({ glow: 0 }).torus(0.5, 0.05, { color: '#f1dcc0' }).mesh()
gem.position.set(0, 1.5, 5)
ctx.scene.add(gem)
ctx.smooth(gem)
// update
gem.rotation.y += dt
```

`box(size, { round })`, `cylinder(rBottom, rTop, height)`, `ball(r or [x, y, z])`, `capsule(r, length)`, `torus(r, tube, { arc })`, `lathe([[radius, y], ...])`, `loft(rings)`, `tube(points, radius)`, `rock(size, { seed })`, `puff(size, { seed })` for foliage and clouds, `geometry(threeGeometry)`, `group({ at, rot, scale }, fn)`, `mirror(fn)`, `paint(look)`.

`loft` is the tool for bodies, blades and car shells: a smooth skin over rings `{ at, w, d, n }`, where `w` and `d` are half sizes and `n` is the outline (1 diamond, 2 round, 4 soft square). Round everything. Avoid bare boxes as heroes or enemies.

<!-- end -->
<!-- part bodies: people, creatures, held things and vehicles made in code, their clips -->
## 7. Characters, weapons, vehicles

**People:** `humanoid({ look, height, heads, bulk, colors, cape, scarf, head, hair, beard, pack })`. Looks: `trooper, mech, warrior, knight, adventurer, racer, raider, golem, skeleton`, and 19 more such as `farmer, soldier, wizard, zombie`. Colors: `main, trim, dark, skin, hair, glow, metal, cloth`. Heads: `robot, face, helmet, knight, horned, skull, golem`.

**Creatures:** `creature({ kind, size, colors })`. Kinds: `drone, hound, crawler, blob`, and 28 more such as `wolf, bear, spider, slime, dragon, cow`.

**Weapons:** `weapon(kind, colors)`. Kinds: `rifle, pistol, shotgun, launcher, sword, axe, hammer, spear, shield`, and 30 more such as `bow, dagger, staff, pickaxe`. `w.tip` and `w.root` are objects at the point and the middle of the blade.

**Vehicles:** `vehicle(kind, colors)`. Kinds: `kart, hover, buggy`, and 22 more such as `car, tank, plane, helicopter, boat`. A driver sits in `v.seat`: `ctx.add(driver, { on: v.seat }).play('drive')`.

All names are in docs/models.md. A wrong name throws an error that lists the right ones.

Controllers and `mobs.add` show and animate their body. Everything else goes through `ctx.add`: it puts the model into the scene and animates it from then on. Move `object.position` and it walks or rolls by itself. Made in `setup` it stays, made in a run it goes with the run.

```js
// top
let guard, cow
// setup
guard = ctx.add(humanoid({ look: 'knight', height: 2, cape: '#8a2f3a' }).hold(weapon('sword')).holdLeft(weapon('shield')), { at: [0, 0, 5], turn: Math.PI })
cow = ctx.add(creature({ kind: 'cow' }), { at: [4, 0, 5] })
// update
cow.object.position.z += dt
guard.lookYaw = Math.sin(ctx.time.now)
if (ctx.time.now % 3 < dt) guard.play('overhead', { onHit: () => ctx.fx.dust(guard.object.position, 2) })
```

- `play(name, { seconds, onHit, onEnd })` returns the length in seconds. Clips: `slash, slash2, overhead, thrust, spin, punch, smash, sweep, throw, cast, shoot, hit, stagger, roll, cheer, block, drive, death`, and 38 more such as `kick, dance, sit, wave, dig`. `block`, `drive` and `death` hold until `stop()`.
- Also: `hold(weapon)`, `holdLeft`, `flash(color, seconds)`, `isPlaying(name)`, `striking` (true while the blow lands), `jointPosition('handR')`, `crouch`, `aimPitch`, `lookYaw`, `lookPitch`, `dispose()`.
- Creatures have `attack(seconds, onHit), flash, die`.
- Blade trail: `const t = ctx.run.own(ctx.fx.trail(w.root, { to: w.tip, color }))`, then `t.on = hero.isPlaying('slash')` every update. `t.stop()` ends it for good.
- Your own clip: joints are `hips, spine, chest, neck, head, armL/R, foreL/R, handL/R, legL/R, shinL/R, footL/R`, each `[x, y, z]` radians. `root` is an offset in metres. For arms and legs, positive x swings forward.

```js
// startRun
const h = ctx.add(humanoid({ look: 'adventurer' }), { at: [0, 0, 4] })
h.define('salute', { seconds: 1.2, keys: [{ t: 0, pose: {} }, { t: 0.3, pose: { armR: [2.8, 0.3], foreR: [0.4] } }, { t: 0.7, pose: { armR: [2.8, 0.3], foreR: [0.7] } }, { t: 1, pose: {} }] })
h.play('salute')
```

For a horde, a herd or an audience use `ctx.crowd('zombie', 200)` from docs/models.md: hundreds in one draw call. With `enemy: true` everything that hits mobs hits them too: `fx.shoot`, rays, `mobs.nearest`, `inArc`, `blast`.

<!-- end -->
## 8. Controllers

<!-- part players: what every hero and vehicle shares -->
Create one in `startRun`. It becomes `ctx.player`, reads the input, moves the camera, collides, shows health and hides itself when the run is over. All share: `position` (feet), `velocity`, `forward`, `eye`, `yaw`, `pitch`, `grounded`, `health`, `maxHealth`, `shield`, `speedScale`, `enabled`, `safe` (seconds without damage), `dead`.

Shared options: `at, yaw, health, regen (per second after 5 quiet seconds), grace (seconds safe after a hit), radius, height`. `health: 1` shows no health bar.

- `hurt(amount, { from, knock })` does everything: shield, red arc, sound, shake, spare lives, end of the run.
- `heal(n)`, `die()`, `teleport(at, yaw)`, `push(x, y, z)`.
- Hooks: `onHurt(amount, info)` (return false to ignore), `onDeath` (replaces the default end of run), `onRevive`, `onLand(speed)`, `onJump`, `onStep`.

<!-- end -->
<!-- part first-person: a hero who sees through his own eyes -->
**First person:** `ctx.firstPerson({ walk: 5.4, sprint: 8.2, jump: 7.6, slide: true, airJumps: 0, fov: 74 })`. Read `speed, sprinting, sliding, crouching, turned`. Set `aim` (0-1) and `aimFov` for aiming down sights. `recoil(up, side)` in radians, 0.013 for a rifle.
<!-- end -->
<!-- part first-person-gun: a gun in the hands of a first person hero, made by hand -->
Show a gun with `ctx.viewModel('rifle', { main, trim, glow, sleeve })`:

```js
// top
let p, gun, wait
// startRun
p = ctx.firstPerson({ at: [0, 0, 0] })
gun = ctx.viewModel('rifle')
wait = 0
ctx.hud.crosshair('cross')
ctx.input.bind('fire', { touch: 'Fire', big: true })
// update
wait -= dt
if (ctx.input.down('fire') && wait <= 0) {
  wait = 0.1
  const hit = ctx.physics.raycast(p.eye, p.forward, 90, { layers: ['world', 'prop', 'enemy'] })
  const end = hit ? hit.point : p.eye.clone().addScaledVector(p.forward, 90)
  const tip = gun.weapon.tip.getWorldPosition(new THREE.Vector3())
  ctx.fx.tracer(tip, end, ctx.theme.accent)
  ctx.fx.muzzle(tip, p.forward, ctx.theme.accent)
  if (hit?.owner?.hurt) hit.owner.hurt(hit.tag === 'head' ? 26 : 13, { from: p.position, point: hit.point, crit: hit.tag === 'head' })
  else if (hit) ctx.fx.impact(hit.point, hit.normal)
  ctx.audio.play('rifle')
  gun.kick()
  p.recoil(0.013, (Math.random() - 0.5) * 0.01)
}
gun.update(dt, { speed: p.speed, grounded: p.grounded, aim: p.aim, lookX: p.turned.x, lookY: p.turned.y, sprinting: p.sprinting, sliding: p.sliding })
```

<!-- end -->
<!-- part third-person: a hero seen from behind -->
**Third person:** `ctx.thirdPerson({ body, walk: 5.2, run: 7.6, jump: 8.4, distance: 5.6, shoulder: 0, strafe: false, dodge: true })`. The camera avoids walls. `facing` is the body's yaw, `yaw` is the camera's. `lunge(speed, seconds)`, `face(point)`, `rooted = seconds` (no walking), `dodging`, `target = { x, y, z }` (lock the camera on a boss), `punch()` (camera jolt). A dodge makes the player safe for its first half. With `jump: 0`, Space dodges too. Thin posts and trunks (up to 0.75 m) between camera and hero open up and do not pull the camera in. If you create the hero in another file than `setup` and `startRun`, call `openWorld()` (an export) first in `setup`, or posts count as walls.

<!-- end -->
<!-- part vehicle: a car to drive, and rivals -->
**Vehicle:** `ctx.vehicle({ model: vehicle('kart'), at, yaw, topSpeed: 30, acceleration: 17, steer: 1.75, grip: 8.5 })`. Holding drift charges a boost. `speed, drifting, charge, boosting, boost(seconds)`, `surface = 0.55` slows it on grass, `onBump(strength, other)`, `onBoost`. Rivals: `player: false` and `control(throttle, turn, drift)` each update, where turn to the right is positive:

```js
// top
let track, car
// setup
track = ctx.world.road({ closed: true, width: 11, rails: true, points: [[0, 0.3, -40], [45, 0.3, -30], [50, 0.3, 20], [0, 0.3, 45], [-45, 0.3, 10]] })
// startRun
const at = track.point(0.02)
car = ctx.vehicle({ model: vehicle('kart'), at: [at.x, at.y + 0.2, at.z], yaw: track.heading(0.02), topSpeed: 24, player: false })
// update. Steers toward a point 14 m ahead on the road
const now = track.nearest(car.position.x, car.position.z)
car.control(1, clamp(-angleDelta(car.yaw, yawTo(car.position, track.point(now.progress + 14 / track.length))) * 2.2, -1, 1))
car.surface = now.distance > track.width / 2 ? 0.55 : 1
```

<!-- end -->
<!-- part runner: a hero who runs by himself or seen from the side -->
**Runner:** `ctx.runner({ body, mode, speed, jump, airJumps: 1 })`. `mode: 'side'` is a side view platformer along X on `baseZ`. `mode: 'lanes'` runs along +Z by itself, with `lanes: 3, laneWidth: 2.4`. Right lanes are at -X: lane centre is `startX - lane * laneWidth`. `lane`, `sliding`, `dashing`, `blocked`. For an endless run build pieces with `dynamic: true` about 90 m ahead in `update` and `remove()` them behind the player.

<!-- end -->
## 9. Input

Ask about actions, never about keys: `input.down(a)`, `pressed(a)` (one update), `released(a)`, `input.move` (x right, y forward). Keyboard, mouse, gamepad and touch all work.

Ready actions: `fire` (left mouse), `aim` (right mouse), `attack` (left mouse, J), `heavy` (right mouse, K), `jump` (Space), `sprint` (Shift), `crouch` (C), `dodge` (Q), `reload` (R), `interact` (E), `ability` (F), `special` (G), `block` (L), `boost` (Shift, J), `drift` (Space), `slot1` to `slot4`, `next`, `prev` (wheel), `up`, `down`, `left`, `right`.

Phones show a stick and only the buttons that have a `touch` label, so label what the game needs: `ctx.input.bind('jump', { touch: 'Jump' })`. New action: `ctx.input.bind('grapple', { keys: ['KeyT'], pad: [4], touch: 'Hook' })`. Avoid Ctrl, Escape, P and Tab. Six touch buttons at most.

No figure to walk with? `input.thumbStick = false` takes the stick away. `input.swipes({ left: 'left', right: 'right', up: 'jump', down: 'crouch', tap: 'fire' })` lets swipes press actions and hides the stick too. Say it on the Controls page with `hud.touchHelp = [['Swipe', 'Change lane, jump, slide']]` (or one sentence). Without it the page speaks of a stick and of looking around. All three belong in `setup`.

<!-- part physics: rays, floors, colliders, zones -->
## 10. Physics

```js
// update
const { physics, player } = ctx
const hit = physics.raycast(player.eye, player.forward, 50, { layers: ['world', 'enemy'], ignore: player })
if (hit) ctx.hud.stat('look', hit.tag || hit.collider.layer, hit.distance.toFixed(1)) // point, normal, distance, owner, tag
const floor = physics.groundAt(player.position.x, player.position.z, player.position.y + 1) // -Infinity over a gap
if (floor === -Infinity) ctx.hud.toast('Mind the gap')
for (const c of physics.overlap(player.position, 3, 'enemy')) c.owner.stun(0.5)
```

`physics.sees(a, b)` is a clear line. `physics.add({ kind, at, size, radius, height, layer, solid, owner, tag })` makes a collider with `move(x, y, z, turn)` and `remove()`. Trigger zones: `solid: false` and `overlap`. Layers: `world, prop, enemy, player, pickup`. `moveBall(pos, vel, radius, dt, bounce)` is for grenades. Set `collider.velocity` on moving platforms and `collider.spin` (radians per second) on turning ones, so riders are carried.

<!-- end -->
<!-- part enemies: mobs, walking grid, waves, shots, pickups -->
## 11. Enemies, waves, pickups

`ctx.nav({ area: 30 })` or `[xMin, zMin, xMax, zMax]` in `setup`, after the level. It finds floors, ramps and bridges.

`ctx.mobs.add({ body, at, kind, health, speed, turn, fly, headshot, weight, radius, height, color, think, absorb, onHurt, onDeath })` returns a `Mob`. The engine moves and animates it, finds paths, keeps mobs apart, and shows hits and deaths. `absorb(m, amount, hit)` returns the damage that gets through: for shields, armour, weak spots. `think(m, dt)` decides:

```js
// setup
ctx.nav({ area: 25 })
// startRun
for (let i = 0; i < 3; i++) ctx.mobs.add({
  kind: 'guard', body: humanoid({ look: 'raider' }).hold(weapon('sword')), at: [i * 4 - 4, 0, 16], health: 80, speed: 4, headshot: 1,
  think(m) {
    const p = m.target // the living player, or null
    if (!p) return
    if (m.distance() > 3) return void m.seek() // along the nav grid. seek(point) goes straight there
    m.face(p.position)
    m.strafe(p.position, m.data.side ??= ctx.rng.sign(), 2.6, 0.5) // circle at 2.6 m, half speed
    // every: this mob's own clock. claim: at most 2 attack at a time, each turn lasts 1.2 s.
    if (m.every('attack', 1.6, 0.3) && m.claim('melee', 2, 1.2)) {
      m.body.flash('#ffffff', 0.2)
      m.body.play('overhead', { onHit: () => { if (m.distance() < 2.6 && m.offAngle(p.position) < 0.8) p.hurt(15, { from: m.position, knock: 5 }) } })
    }
  },
  onDeath: (m, hit) => ctx.run.add(hit.crit ? 150 : 100),
})
```

- Moving: `seek(point?, { speed, stop })`, `strafe(point, side, distance, speed)`, `steer(vx, vz)`, `face(point)`, `jump(up, vx, vz)`. Without `face` it looks where it walks.
- Knowing: `distance(p?)`, `sees(p?)`, `offAngle(p)`, `age`, `grounded`, `center(out)`, `eye(out)`, `data` (yours), `every(name, seconds, spread)`, `wait(name, seconds)`, `claim(name, slots, seconds)`.
- `hurt(amount, { from, point, crit, knock })` shows the number, hit marker, sparks and flash. `stun(seconds)`, `remove()`.
- `fly: 3` makes it hover at that height. `weight: 1` cannot be pushed. `headshot: 1` adds a head collider with `tag 'head'`.
- `ctx.mobs`: `list`, `count(kind?)`, `nearest(p, range, filter)`, `inArc(p, yaw, reach, halfAngle)`, `blast(at, radius, damage, { knock })`.

Fair enemies show what they will do about 0.4 s before it hurts: a flash, `fx.warn(at, radius, seconds)` on the ground, or a sound.

**Waves:** `ctx.waves({ plan(n) => ({ spawn: { kind: count }, note }), spawn(kind, n) => Mob, atOnce, gap, rest, onStart(n), onClear(n) })`. Call `waves.update(dt)`. `n`, `left`, `next()`, `stop()`.

**Shots that can be dodged:** `fx.shoot({ from, dir, speed: 20, radius: 0.12, color, gravity: 0, hits: 'player', owner: m, trail, onHit(hit) })`. For the player's bullets use `raycast` and `fx.tracer`.

**Pickups:** `ctx.pickups.add({ kind, at, onTake, respawn, life, magnet, color, scale })`. Kinds: `health, ammo, shield, power, coin, star, gem`. Return false from `onTake` to leave it there.

```js
// startRun
ctx.pickups.add({ kind: 'health', at: [2, 0, 4], respawn: 20, onTake: () => { if (ctx.player.health >= ctx.player.maxHealth) return false; ctx.player.heal(30) } })
for (let i = 0; i < 6; i++) ctx.pickups.add({ kind: 'coin', at: [0, 0, 6 + i * 2], magnet: 2, onTake: () => ctx.run.add(10) })
```

<!-- end -->
## 12. Effects

All pooled. Call them freely.

```js
// startRun
const { fx } = ctx, at = new THREE.Vector3(0, 1, 6), up = new THREE.Vector3(0, 1, 0)
ctx.time.every(1, () => {
  fx.explosion(at, { size: 1, color: ctx.theme.accent, shake: 0.4 }) // smoke: a colour, or false for none
  fx.debris(at, { count: 10, size: 0.2, speed: 6, color: ctx.theme.primary })
  fx.ring(at.clone().setY(0.05), { radius: 4, life: 0.5, color: ctx.theme.accent }) // width: 0.3 for a thin line
  fx.burst({ at, count: 20, color: '#ffd36b', color2: '#ff6a3c', speed: 5, dir: up, spread: 0.4, size: 0.2, life: 0.6, gravity: 9, glow: 2, shape: 'spark' })
  fx.decal(new THREE.Vector3(0, 0.02, 6), up, { size: 2, life: 8 })
})
```

Also: `beam(a, b, { color, width, life })`, `sparks(at, color, count)`, `smoke(at)`, `dust(at, amount)`, `heal(at)`, `pickup(at, color)`, `number(at, text, { color, big })`, `flashLight(at, color, power, seconds)`, `warn(at, radius, seconds, color)`, `trail(object, { to, color, width, life })`, `shake(0.1 tap, 0.4 hit, 1 quake)`, `tint(color, strength, seconds)` for the screen edge. Particle shapes: `soft, spark, smoke, ring, star, dot`.

Weight comes from stacking: `time.hitStop(0.05)`, `fx.shake`, a sound, a flash and knockback in the same step.

## 13. Sound

Everything is synthesised. No files. `audio.play(name, { at, volume, pitch })`, where `at` places it in the world.

Names: `rifle pistol shotgun cannon laser reload empty impact hit headshot kill explosion swing slash clang step jump land dash boost hurt death heal pickup coin powerup click buy deny warn alarm wave win lose roar splash`.

`audio.music(mood, intensity)`: `tense, heroic, drive, bright, calm, dark`, or null. `audio.intensity(0-1)` adds bass, drums and lead as things heat up. `audio.tone({ note: 60, seconds: 0.2 })` for quick scales. Loops: `const l = ctx.run.own(ctx.audio.loop('engine'))` with `l.volume(v)`, `l.pitch(v)`. Loop names: `engine skid wind rain hum fire`.

Your own sound: `audio.define('zap', 0.3, () => (t) => Math.sin(t * 6000 * (1 - t)) * Math.exp(-t * 12))`, then `audio.play('zap')`.

A sound is worked out before its first play, which can take 20 ms. `audio.prepare(['explosion', 'win', 'thunder'])` in `setup` does it early, a little per frame. Name the long ones a run uses. Your own sounds, loops and the music do it by themselves.

## 14. HUD

The title, pause, settings, shop, controls and result screens are built in and take their look from the theme. Do not build your own menus. During play you push values:

```js
// update
const { hud, player } = ctx
hud.ammo(24, 96, 'Rifle') // null hides it
hud.slots(['Rifle', 'Pistol'], 0) // shown from two entries on, hidden on phones: they need a touch button
hud.wave('Lap 1 of 3', 0.4)
hud.boss('Foreman', 0.7) // null hides it
hud.combo(2.5, 0.6) // multiplier, time left 0 to 1
hud.stat('speed', 'Speed', Math.round(player.velocity.length() * 10))
hud.marker('goal', new THREE.Vector3(0, 2, 10), { label: 'Gate', icon: 'flag' }) // call every update to keep it, null hides it
hud.minimap(30)
hud.blips = [{ x: 0, z: 10, color: ctx.theme.accent }]
hud.prompt(player.position.length() < 3 ? 'E' : null, 'Open')
```

Health, shield, lives and score show by themselves. `hud.banner(title, sub, seconds)` is the big centre line, `hud.toast(text, { tone: 'good' | 'bad' })` a short note, `hud.crosshair('cross' | 'dot' | 'circle' | null)`, `hud.spread(px)`, `hud.hitMarker('hit' | 'crit' | 'kill')`. `ctx.barOver(point, 0.6)` is a small health bar in the world. Copy is short and plain. Text overlays are fine, but anything in the 3D world is better.

Bars of things to build, choices, dialogue, card hands, goals and meters are ready in docs/screens.md.

The title card shows up to six lines of `controls` from the manifest, or five and "2 more under Controls". Put the most important first. More for `setup`:

- `hud.modes = [{ id: 'calm', label: 'No enemies' }]` adds ways to play under the Play button, on the title and the result. `run.mode` is that id in `startRun`, or `''`. `on: ['title']` limits it. `casual: true` is for a way without a contest: no points, no rules of the creator, no time limit, and no item is used up.
- `hud.layout({ prompt: 0.3, messages: 0.8, banner: 0.12 })` moves these three. Shares of the height, from the top. For a hero seen from behind, or a table in the middle.
- `hud.lifeAs = { icon: 'flag', one: 'flag', many: 'flags' }` gives spare lives another name and picture.

`hud.openShop(onClose)` opens the shop during a run, for a base or between rounds. The game waits, and closing it leads straight back. It returns false when there is no shop, so ask `hud.hasShop` before you show a door to it.

## 15. The coin

The engine talks to the page, shows the shop and handles purchases. The game reads what the player owns.

```js
// startRun
const { coin } = ctx
const damage = 20 * coin.effect('damage') // product of owned items with this key, 1 when none
const health = 100 + coin.bonus('health') // sum of owned values, 0 when none
if (coin.unlocked('gold')) ctx.hud.toast(`Gold trim for ${coin.tier.name} holders`) // owned effect key or a tier unlock
const looks = ['#f1dcc0', '#e2483d', '#7f8cff'], skin = looks[Math.round(coin.bonus('skin')) % looks.length]
ctx.firstPerson({ health })
ctx.viewModel('rifle', { main: skin })
ctx.hud.stat('dmg', 'Damage', Math.round(damage))
```

The effect keys that items sell:

| Key | Value | How to read it |
|---|---|---|
| `damage` | 1.05 to 1.5 | `coin.effect('damage')` times damage |
| `speed` | 1.05 to 1.3 | `player.speedScale = coin.effect('speed')` |
| `health` | 10 to 100 points | `health: base + coin.bonus('health')` |
| `skin` | 1 to 9 | `coin.bonus('skin')` picks a colour set |
| `lives` | 1 to 3, used up at the start of a run, or at once when bought in one | done by the engine |
| `score` | 1.05 to 1.5, used up at the start of a run, or at once for the whole run | done by the engine |

Read all of the first four. The shop gives these keys their own pictures. The engine also applies the holder tier's score multiplier and extra lives. Unknown keys are harmless. Read items in `startRun`, so a purchase counts from the next run.

Consumables of your own, such as bombs or potions, are gone once used, also for the next run. `coin.consumables(key)` lists those in stock, `coin.count(id)` is how many are left, `coin.use(id)` takes one. Call it when it takes effect:

```js
// startRun
ctx.input.bind('special', { touch: 'Bomb' })
// update
const bomb = ctx.coin.consumables('bomb')[0]
ctx.hud.stat('bombs', 'Bombs', bomb ? ctx.coin.count(bomb.id) : null)
if (bomb && ctx.input.pressed('special') && ctx.coin.use(bomb.id)) {
  ctx.fx.explosion(ctx.player.position, { size: 2 })
  ctx.mobs.blast(ctx.player.position, 8, 100, { knock: 10 })
}
```

Also: `coin.symbol, balance, tier, items, practice, hosted, has(id), price(item), buy(id), open('trade'), on('change', fn)`. Never require a purchase to play or finish.

<!-- part card-packs: places for card packs -->
**Card packs.** Only when the task has a section about them. A pack holds real collectible cards. The page sells it, and the game only has a place for it in `manifest.packs`: `{ "id": "camp-stand", "place": "world", "title": "Card stand", "line": "" }`. The line comes from a short list in the task or stays empty.

| place | What you do |
|---|---|
| `menu`, `shop` | nothing, the engine shows it |
| `moment` | `ctx.offerPack(id)` right after something good or in a quiet second. A card asks "Open a pack" or "Not now" and goes away by itself. The engine shows one a minute and five a run at most |
| `world` | `ctx.spot(id, { at: [6, 0, -4], turn: 0 })` in `setup`, before `ctx.nav` |

A stand in the world is a card stand 1.3 m wide with its front along +Z, and calling it again moves the stand. Put it on the floor three to six metres from where the player starts, ahead and to one side so it is in view, off the way to the goal, with two metres of free floor in front and its front turned to the start. The engine shows a player on foot which key opens it, and the page around the game does the rest. The shop lists the place as well. The playtest says whether a player can use it. Never build your own.

Where nobody walks, a valley seen from above or a table, a player presses the stand itself with the mouse or a finger. Put it where the camera sees it, off the places a player builds on or drags across, and give `scale` when the scene needs it larger or smaller. From high above only its roof shows, so lean it back: `ctx.spot(id, { at }).object.rotation.x = -0.7`. When the only thing a player steers is a car, leave the stand out.

```js
// setup
ctx.onPack((card) => ctx.hud.toast(`${card.name} goes on the shelf`))
// update
if (ctx.run.seconds > 60) ctx.offerPack()
```

`ctx.onPack` hears the `name` and `rarity` of a card the player has opened. It may change how things look and what is said. It never gives points, health, strength or items, and never makes a run longer. Points and moments called from inside it do nothing. Write no price, chance or brand anywhere. Players who may not buy packs never see any of this, so a game must be complete without it.

<!-- end -->
<!-- part signs: posters and flags with the coin on them -->
**The coin on posters and flags.** `ctx.signs` hangs the logo, the ticker and the name of this coin into the world. The page says what stands on them, the engine paints them in the look of the game, and you only say where. Call it in `setup`:

```js
ctx.signs.board({ at: [12, 0, 30], turn: Math.PI, width: 8 }) // a billboard on legs, looking at who comes from -Z
ctx.signs.poster({ at: [3, 1.2, -9.9], width: 1.4 })          // paper on a wall that looks along +Z
```

| Call | What it is |
|---|---|
| `poster({ width: 1.2, design: 1, lit })` | paper on a wall, one and a half times as high as wide. `design: 2` is a second one for a row of them. `lit` makes it a light box |
| `board({ width: 6, posts: 2.6, lit, show })` | a billboard, half as high as wide, on legs of this length. `posts: 0` hangs it on a wall. `show: 'ticker'` is a long low board over a gate or a goal |
| `flag({ height: 6 })` | a pole with cloth that moves in the wind |
| `band({ path, closed, height: 0.9, speed: 1.4, posts, lit })` | running light along points like `[[0, 0, 0], [20, 0, 0]]`, as around a pitch or on the edge of a roof. Instead of `path`: `width` for a straight one, `radius` for a ring that looks inwards, with `out: true` outwards. A closed path looks inwards too, an open one to the right of the way along it. Height is that of the letters |
| `mark({ size: 0.6, show: 'logo', flat, normal, color })` | printed or painted on something: a crate, a door, a floor (`flat: true`), the hood of a car. `show` is `'logo'`, `'ticker'` or `'name'` |
| `picture('logo')` | a texture for something of your own, like a screen or a shield. Also `'ticker'` and `'name'` |

All take `at` (the middle of the underside, for a mark the middle), `turn` in radians (0 looks along +Z) and `on`, an object it hangs on and moves with. They return `{ object, remove() }`. Nobody bumps into a sign, so put a collider of your own where a leg stands in the way.

- Hang a sign 2 to 5 cm in front of the wall, never inside it. Its lower edge is at 1.2 to 1.6 m for a poster and above head height for a board.
- Size: it is read when it fills a fifth of the picture. A poster 1.2 m wide works up to 8 m away, a board 8 m wide up to 50 m.
- Turn the front to where players come from. From high above, lay marks on the floor or lean a board back with `object.rotation.x = -0.5`.
- Three to eight in a whole level are plenty, one of them in view from the start. Repeat a wall of posters or a band where a real place would: the entrance, the stands, the bus stop.
- They cost one or two draw calls each. For something that is made again and again, make a few in `setup` and move `object`.
- Signs are looks only. No points, no aim, no hint for the run may come from them, and the game cannot read what stands on them. A creator can switch them off, so nothing may depend on them.
- Never write a price, "buy" or a promise next to them, and never draw the logo yourself.

<!-- end -->
## 16. Moments and rules

A creator writes rules such as "when a boss is beaten, the player gets 500 points" or "every third perfect drift gives 20% more speed for 10 seconds". The engine watches and carries them out in every game: points, a higher score for a while, lives, health, more damage or speed for a while, a line of text, light and weather, card packs. You never write a rule. You say what happens:

```js
// startRun
ctx.moment('wave-cleared', 1)
```

- `ctx.moment(key, value?)` at the very instant, once each time. The key stands in `manifest.moments` with a label that ends the sentence "When ...": "a wave is cleared", "a drift is perfect". Give 6 to 14 (24 at most), the common ones and the rare ones. A player must be able to tell that it happened. The value is optional, for example the wave.
- Every moment in the manifest is called somewhere in the code, and every key in the code is in the manifest. A build where that is not so is refused, and so is one that drops a moment or a dial that a saved rule or setting uses.
- Start, end, score and time of a run need no moment.
- **Health that is not the health of `ctx.player`**, a gate or a person at a table, is healed by you: `ctx.onHeal((share) => { gate = Math.min(gateMax, gate + gateMax * share) })` in `setup`. `share` is 0 to 1 of full health.

**Rules in the creator's own words** need you. The task lists them with their id. For a "when" in words, add the moment `rule-<id>` and call it where that happens. For a "then" in words, say what to do:

```js
// setup
ctx.onRule('lamps-out', ({ value }) => {
  ctx.sky.look({ time: 'night' })
  ctx.time.after(20, () => ctx.sky.look(null))
  ctx.hud.banner('The lamps go out', value ? `Wave ${value}` : '')
})
```

The function runs each time the rule comes true and gets `{ rule, what, value }`. Do something a player sees and feels. What it starts must also end, at the latest with the run.

**Boosts work by themselves** if you read these the usual way: damage through `m.hurt` and the other `hurt` calls of the engine, speed through `player.speedScale`. Set `speedScale` whenever you like, but never multiply it by itself, because it reads higher while a rule makes the player faster. Where your code has a damage or a speed of its own, multiply it by `ctx.run.boost('damage')` or `ctx.run.boost('speed')` in the moment it is used. Both are 1 when no rule is at work.

The light, the weather and the longest run can also be the creator's. The engine has them before `setup`, and `ctx.theme` already holds the final values. A game with light of its own on top of the sky, a room or a cave, sets `ctx.sky.onChange = () => { ... }` and puts its light on again there: it runs each time the sky or a rule has changed the light. It shows the clock and ends the run. Keep the middle of the top edge free: the page has a button there, 96 by 32 pixels.

## 17. Run, time, random, math

- `run.add(points)` adds points times the multiplier and returns what was added. `run.score, seconds, lives, multiplier`. `run.end({ title, facts, hold, slow })` ends it: `hold` is the seconds until the result shows (1.5), `slow` the speed of the game until then (0.35, 1 is normal). Give a fall or a last blow the time it needs. `run.own(x)` cleans up `x` (object, trail, loop, dynamic prop) when the next run starts. `ctx.add` does it for you.
- `time.now` is seconds in this run. `time.after(s, fn)` and `time.every(s, fn)` return a cancel function, stop while paused and are cleared for every run. Never use `setTimeout` for the game: it goes on while paused. `time.slow(0.3, 0.8)`, `time.hitStop(0.05)`.
- `rng.range(a, b)`, `int(a, b)`, `chance(p)`, `pick(list)`, `sign()`, `weighted({ a: 3, b: 1 })`, `shuffle(list)`. What brings points comes from a shuffled bag, filled again when it is empty, not from `chance()`. So every run has as much of it as any other.
- Exports: `clamp, lerp, remap, invLerp, smooth, easeIn, easeOut, damp(from, to, rate, dt), dampAngle, approach, angleDelta(from, to), yawTo(from, to), direction(yaw, pitch), flatDistance(a, b), toVec, toColor, mix(a, b, t), shade(color, amount), hex, noise(x, y, seed), fbm(x, y, octaves, seed), noise3, TAU, Rng`.
- Lower level exports: `surface(name)` (shared material), `glowMaterial(color, strength)`, `clayMaterial()`, `loadTexture`, `pickupModel(kind)`, `disposeTree(object)`, and the classes for `instanceof`, such as `Mob, Player, Vehicle, Prop`.

**Until next time.** `ctx.save` keeps things for a player, also for another day:

```js
// setup
save = ctx.save({ start: { level: 1, unlocked: {} }, keep: { bestWave: 0, knowsDash: false } })
// startRun
open(Math.min(LEVELS.length, save.start.level))
// update
if (cleared) save.start.level = Math.max(save.start.level, level + 1)
```

Call it once, with every value and its default. Then just change what you got: the engine writes it down. When `start` is above its defaults the title offers "Continue" and "From the start (ranked)", so build no buttons for it. Whatever helps a run goes in `start`. Read it in `startRun`, keep no copy: a ranked run has the defaults in it, and so has a room. `keep` is there in every run, for records, looks and hints a player has seen. Anybody can edit his save, so keep numbers inside their limits. 32 KB at most, no growing lists. New meaning, new name. Never coins, items or tiers.

**The same run twice.** Ploot plays winning runs again. What decides points or the end of a run is read only through `ctx.input` and `hud`, never measured on the page, and waits for no promise and no picture. Fresh chance reaches `rng` every 20 seconds, so nobody can work a run out before it: draw a few seconds ahead, never the whole run in `startRun`.

## 18. Bot

Tests open the game, let `bot(ctx)` play for 20 seconds and fail it on any error, an empty picture or an impossible score. The same test runs with the creator's dials and lets every rule happen once. Write a bot that reaches real gameplay, and as many moments as it can. `bot.goTo(point)`, `bot.move(right, forward)`, `bot.aimAt(point, 0.4)` returns the angle left, `bot.look(right, up)`, `bot.hold(action, on)` (starting to hold also counts as one press, as on a keyboard), `bot.press(action)`.

Players never get the bot, or it would play for prizes. So use `ctx.bot` only inside `bot(ctx)` and in functions or classes that only `bot` calls, and put what only the bot needs behind `if (ctx.bot.active)`. A build that uses it elsewhere is refused.

## 19. Budgets

| | Aim | Limit |
|---|---|---|
| Draw calls | under 150 | 300 |
| Triangles, shadows included | under 800,000 | 1,500,000 |
| Mobs alive (a crowd counts as one) | 12 | 25 |
| Lights besides the sun | 3 | 6 |
| Time in update | 2 ms | 6 ms |
| Files | under 400 lines each | 40 files, 400 KB of code |

Your part: static pieces static (`dynamic` costs a draw call each), repeats through `scatter`, `crowd` or `copies`, no `new` inside `update` for things that happen every step, `m.every(...)` for expensive checks such as `sees`.

## 20. Common mistakes

1. Building the level in `startRun`, again for every run. Use `setup`.
2. Keeping state from the last run. Reset every module variable in `startRun`.
3. Calling `ctx.nav` before the level exists, or forgetting it. Then walkers go straight at the player.
4. Dealing damage when the swing starts. Use `onHit`, and check distance and angle there.
5. Moving a static prop. Create it with `dynamic: true`.
6. Swapped sides. Right is -X when facing +Z. `Math.atan2(dx, dz)` is a yaw, in that order.
7. Changing `player.position` directly. Use `teleport` or `push`.
8. Changing a shared material from `surface()`. Use `flash()` or build with other colours.
9. Making crowds in `startRun`. The first of a kind is slow, so make them in `setup`.
10. Forgetting `ctx.add` or `scene.add` for a model you made. Models given to a controller or `mobs.add` need neither.
11. Dark or same-coloured enemies. Give them `accent` glow and a silhouette that stands out from the ground.
12. An empty edge of the world. End every level with cliffs, trees or water and add `world.horizon`.
13. `Math.random()` for level layout. Use `rng` or a fixed seed, so the level is the same every time.
14. Using `window`, `fetch`, `localStorage` (take `ctx.save`) or anything of `document`. They are blocked, except `document.createElement('canvas')` for a texture you draw or write on, with `new THREE.CanvasTexture(canvas)`.
15. Setting `camera.aspect`. The engine does it.
