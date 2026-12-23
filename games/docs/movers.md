# Movers: top-down heroes, planes, tanks, boats, one-on-one fights, getting in

Each call makes `ctx.player` and brings its own camera, keys, gamepad and touch controls. Call one in `startRun`, never in `setup`. What ENGINE.md says about all players holds here too: `position, velocity, health, hurt(), heal(), push(), teleport(), enabled, speedScale, onHurt, onRevive, onDeath`, spare lives, health display.

Shared options: `at, yaw, health (100), regen, grace, radius, height`.

## ctx.topDown(options): hero under a high camera

For hordes, dungeons, farms and shops. Walls and roofs in front of the hero open by themselves.

```js
// top
let p, next
// startRun
p = ctx.topDown({ body: humanoid({ look: 'soldier' }).hold(weapon('rifle')) })
next = 0
ctx.input.bind('fire', { touch: 'Fire', big: true })
// update
if (ctx.input.down('fire') && ctx.time.now >= next) {
  next = ctx.time.now + 0.12
  const from = p.body.weapon.tip.getWorldPosition(p.eye.clone())
  ctx.fx.muzzle(from, p.forward)
  p.body.play('shoot')
  ctx.fx.shoot({ from, dir: p.forward, speed: 45, hits: 'enemy', owner: p, onHit: (h) => h.owner?.hurt?.(12, { from: p.position, point: h.point }) })
}
```

Options: `body` (needed), `walk 5.6, run 7.8, jump 0, dodge true, reach 1.8, autoRange 13, window 2.6` (size of the opening in walls), and:
- `camera`: `'high'` (default), `'iso'`, `'top'` or `{ height, angle, turn, fov, lead, zoom }`. `zoom: true` allows the wheel.
- `aim`: `'mouse'` (default; right stick on a pad, nearest enemy on touch), `'auto'` nearest enemy always, `'move'` where it walks.
- `strafe`: body faces the aim. On when it holds a gun.
- `click: true`: click the ground to walk there, click an enemy to walk up to it, then `onReach(foe)` fires.

Use: `p.forward` (shot direction), `p.aimYaw, p.aimPoint, p.target` (enemy aimed at), `p.facing`, `p.face(point)`, `p.lunge(speed, seconds)`, `p.rooted = 0.3` (stands still), `p.punch()` (camera kick), `p.walkTo(point), p.stopWalking(), p.goal, p.onArrive, p.onDodge, p.zoom`. Keys: Q or Space dodge, Shift run.

Melee with clicks:

```js
// top
let p
function swing(ctx) {
  if (p.body.isPlaying('slash')) return
  p.lunge(6, 0.15)
  p.rooted = 0.35
  p.body.play('slash', { onHit: () => { for (const m of ctx.mobs.inArc(p.position, p.facing, 1.9)) m.hurt(15, { from: p.position, knock: 5 }) } })
}
// setup
ctx.nav({ area: 20 })
// startRun
p = ctx.topDown({ body: humanoid({ look: 'knight' }).hold(weapon('sword')), camera: 'iso', click: true })
p.onReach = () => swing(ctx)
ctx.mobs.add({ body: creature({ kind: 'slime' }), at: [5, 0, 5], health: 30, speed: 2, think: (m) => m.seek() })
```

Farm or shop: `ctx.topDown({ body, aim: 'move', click: true, health: 1, camera: { height: 9, zoom: true } })`.

## Machines: ctx.flyer(options) and ctx.armor(options)

`player: false` makes one for the computer. It lives in `ctx.vehicles` and hurts only the other team (`team: 'friend' | 'foe'`, computers are foes). Shared:

- `m.fire({ every, damage 10, speed, blast 0, gravity 0, color, spread, sound, name, onHit })`: call it every update while firing, it keeps the rhythm. `every` is in seconds, 0.11 for bullets, 1.4 for shells. `blast` (metres) makes it a shell or rocket. `name` gives a second gun its own clock.
- `m.hunt(target?, { skill 0.6, range, keep })`: steers and aims for this update. Default target: nearest enemy. Returns true when a shot would hit.
- `m.control(throttle, turn)`, `m.nearestFoe()`. `turn` 1 is right. Flyers also take `climb, boost`.
- `m.onDeath`, `m.dead`, `m.speed`, `m.maxHealth`, `m.remove()`.

```js
// top
let p, foes
// setup
ctx.sky.set({ fog: 0.003 }) // flying needs a far view
// startRun
p = ctx.flyer({ model: vehicle('plane'), at: [0, 50, 0], area: 300 })
foes = [-60, 0, 60].map((x) => ctx.flyer({ model: vehicle('jet', { main: '#c43d3d' }), at: [x, 60, 160], yaw: Math.PI, player: false, health: 40, area: 300 }))
for (const f of foes) f.onDeath = () => ctx.run.add(100)
// update
if (ctx.input.down('fire')) p.fire({ damage: 6 })
for (const f of foes) if (!f.dead && f.hunt(p, { skill: 0.4 })) f.fire({ damage: 2, every: 0.2, color: '#ff5a3c' })
```

**Flyer** `mode`: `'plane'` (always moves on), `'space'` (can stop), `'hover'` (helicopter, drone). Options: `speed, top` (boost), `turn, area` (half size or `[x0, z0, x1, z1]`, turns back at the edge), `ceiling, floor, assist 0.6, gauges true, camera { distance, height, fov }, trail`. Mouse or stick steers, W S speed, Shift boost, Q or Space rolls and dodges shots. Target brackets and the lead ring appear by themselves. Hitting the ground costs health, so start planes 40 m or more above it. Also `flyTo(point)`, `barrelRoll(side)`, `target, fuel (0-1), onRoll`.

**Armor** `kind`: `'tank'` (turns on the spot), `'wheels'`, `'boat'`. Options: `speed, turn, turretSpeed, tilt [min, max], water 0, tracks, camera { distance, height, fov, zoom }`. The camera aims the turret, a small ring shows where the barrel points until it catches up. Right mouse zooms. It crushes mobs. Also `driveTo(point, { stop })`, `aimAt(point), aimError, turretYaw, heading`.

```js
// top
let p, foe
// setup
ctx.nav({ area: 80, cell: 1.6, radius: 1.6 }) // wide, for tanks
// startRun
p = ctx.armor({ model: vehicle('tank'), health: 150 })
foe = ctx.armor({ model: vehicle('tank', { main: '#b8463c' }), at: [0, 1, 50], yaw: Math.PI, player: false })
// update
if (ctx.input.down('fire')) p.fire({ damage: 45, blast: 5, every: 1.3, gravity: 9 })
if (!foe.dead && foe.hunt()) foe.fire({ damage: 10, blast: 4, every: 2.6, gravity: 9 })
```

Tanks stop at the edge of the ground. Boats: add `ctx.world.water({ at: [0, 0, 0] })` and use `ctx.armor({ model: vehicle('speedboat'), kind: 'boat', water: 0 })`. Ground above the water is shore.

## ctx.duel(options): one-on-one fight from the side

Rounds, health bars, clock, camera and the opponent run by themselves. Do not add `hud.versus`.

```js
// top
let d
// startRun
d = ctx.duel({
  left: { body: humanoid({ look: 'adventurer' }), name: 'Ash', special: 'rise' },
  right: { body: humanoid({ look: 'raider' }), name: 'Brann', special: 'bolt', skill: 0.3 },
})
d.onHit = (e) => { if (e.by === d.left) ctx.run.add(e.damage * 10) }
d.onMatch = (won) => {
  if (!won) return ctx.run.end({ title: 'Defeated' })
  d.next({ body: humanoid({ look: 'knight' }), name: 'Next', skill: Math.min(1, d.skill + 0.15) })
}
```

Fighter: `body, name, health 100, power 1, speed 1, color, special: 'bolt' | 'rush' | 'rise', style`. A body holding a melee weapon fights with it. Duel: `at, half 6.5` (stage half width along X), `wins 2, time 60` (0 no clock), `camera { distance, fov, height }`. The camera stands on the +Z side: put scenery at negative Z.

`skill`: 0 beginner, 0.3 easy, 0.5 even, 0.8 hard, 1 very hard. It learns repeated moves, and gets kinder after a lost round. `onHit({ by, to, move, damage, combo, blocked, counter, ko })`, `onRound(won, round)`. Without `onMatch` the run ends. `d.left, d.right` have `health, meter, combo, state`.

Rules for the controls text: A D walk, W jump, S crouch, J hit, K kick, G special (needs meter), H throw, L or walking back blocks. Light flows into kick, kick into special. Low kicks must be blocked crouching, jump attacks standing. Crouching ducks punches. Throws beat blocking.

## ctx.drive: getting in and out

Works with `ctx.vehicle`, `ctx.flyer` and `ctx.armor` made with `player: false`.

```js
// startRun
ctx.thirdPerson({ body: humanoid({ look: 'adventurer' }) })
ctx.vehicle({ model: vehicle('sports'), at: [4, 0, 3], player: false })
ctx.armor({ model: vehicle('tank'), at: [-6, 0, 3], player: false, team: 'friend' })
// update
ctx.drive.update(dt)
```

`update(dt, { range 2, text 'Drive', allow(v) })` shows the E prompt and returns `'enter'`, `'leave'` or null. By hand: `drive.enter(v)`, `drive.leave({ force })`, `drive.near(range)`, `drive.vehicle` (null on foot), `drive.walker`, `onEnter(v), onLeave(v)`. `ctx.player` is the machine while driving and the person on foot, so read the player's place from there.

## Bots

Without `bot` the engine plays: flyers, armor and duels fight. In your own: `ctx.bot.hold('fire', p.hunt())`, `d.play(0.6)`, `ctx.bot.aimAt(point)`, `p.walkTo(point)`.

## Common mistakes

1. Using `p.yaw` as the aim in top-down. It is the camera. Use `p.forward` or `p.aimYaw`.
2. `click: true` together with `input.pressed('attack')`: both are the left button. Hit from `onReach`.
3. Making your own shots for machines. `fire()` knows barrel, team, recoil and speed.
4. `hunt()` once. It steers one update, call it every update.
5. Keeping dead machines: check `m.dead`, they remove themselves.
6. A friendly parked tank without `team: 'friend'` is an enemy target.
7. Walls over 5 m around a top-down hero, or a level without an edge.
8. Moving fighters yourself. Change `health`, `power`, `speed` or `skill`.
