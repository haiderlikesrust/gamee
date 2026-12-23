# Models: animals, monsters, people, vehicles, tools, crowds

Everything is made in code, needs no files and shares one look: soft clay in theme colours. Metres, facing +Z, feet at `y = 0`. An unknown name throws an error that lists every name.

`ctx.add(model, { at, turn, on })` shows a model and animates it. Move `object.position` and it walks or rolls by itself. In `ctx.mobs.add({ body })` and in controllers leave `ctx.add` out.

## Animals and monsters: creature({ kind, size, boss, colors })

- Farm: `cow, sheep, pig, horse, dog, cat, chicken`. Wild: `wolf, bear, dinosaur, spider, crab, frog, snake`.
- Monsters: `slime, spikeslime, magmaslime, kingslime, plant, mushroom, hound, crawler, blob`. Machines: `walker, turret, drone`.
- Flying or swimming, origin in the middle of the body: `bird, bat, dragon, ghost, fish, shark, drone`.

`size` multiplies (1 is natural). `boss: true` is three times the size, darker and spiked. `colors: { main, trim, dark, glow }`. Has `attack(seconds, onHit), flash(color), die(), revive(), radius, height`.

```js
// top
let cow, bat, a = 0
// setup
cow = ctx.add(creature({ kind: 'cow', colors: { dark: '#7a4a2f' } }), { at: [2, 0, 0] })
bat = ctx.add(creature({ kind: 'bat' }))
// update
a += dt * 0.4
cow.object.position.z += dt * 1.2
bat.object.position.set(Math.cos(a) * 5, 2.4, Math.sin(a) * 5)
```

## Vehicles: vehicle(kind, { main, trim, dark, glow })

- Road: `car, sports, pickup, van, bus, truck, patrol, motorbike, tractor, kart, buggy, hover`. Rail: `train, wagon`. War: `tank, hovertank`.
- Air and space: `plane, jet, helicopter, airship, starfighter, freighter`. Water, `y = 0` is the water line: `speedboat, boat, sailship`.

To drive one, give it to a controller: `ctx.vehicle` or the ones in docs/movers.md. `aim(yaw, pitch)` and `fire()` work the gun of `tank`, `hovertank`. `tip, tips, exhausts, seat` are objects to attach things to. `patrol` flashes its lights until you set `siren = false`.

```js
// top
let bike
// startRun
bike = ctx.add(vehicle('motorbike', { main: '#2f8f86' }), { at: [3, 0, -8] })
ctx.add(humanoid({ look: 'soldier' }), { on: bike.seat }).play(bike.seatPose)
// update
bike.object.position.z += 9 * dt
```

Open seats: `motorbike, tractor, plane, speedboat, sailship, kart, buggy, hover`. The others are closed: leave the driver out.

## People: humanoid({ look, wear, colors, height })

Looks: `farmer, chef, wizard, stealth, pirate, astronaut, soldier, brawler, footballer, golfer, dj, shopkeeper, guard, zombie, noble, villager` (child size), `miner, medic, king`, besides those in ENGINE.md.

`wear` replaces what the look has on: `piratehat, cowboyhat, cap, strawhat, tophat, wizardhat, chefhat, beret, beanie, helmet, hardhat, crown, headband, bandana, horns, halo, catears, bunnyears, glasses, sunglasses, goggles, eyepatch, mask, headphones, moustache, flower, apron, backpack, quiver, shoulderpads, tie, bowtie, medal, jetpack, wings`. Colour one with `{ item: 'cap', color: '#d8432f' }`.

```js
// startRun
const guest = ctx.add(humanoid({ look: 'golfer', wear: ['sunglasses', { item: 'beanie', color: '#ff5aa0' }] }), { at: [2, 0, 0], turn: Math.PI })
guest.play('dance2', { seconds: 120 / 124 }) // two beats at 124 bpm
```

Clips beside those in ENGINE.md:
- Fight: `jab, cross, hook, uppercut, kick, roundhouse, guard, stab, spell, summon, dive, slide`
- Work: `chop, dig, water, hammer, castline, reel, pickup, carry`
- Move: `swim, climb, fly, ride`. Rest: `sit, kneel, sleep`
- Social: `wave, celebrate, clap, point, talk, dance, dance2, dance3`. Golf: `putt, swing`

These run until `stop()`: `guard, reel, carry, swim, climb, fly, sit, ride, kneel, sleep, clap, talk, dance, dance2, dance3`.

## Things to hold: weapon(kind, colors)

- Blades and clubs: `dagger, saber, greatsword, mace, bat, scythe, sickle`
- Guns: `sniper, smg, blaster, crossbow`. Bow: `bow`. Magic: `staff, wand`. Thrown: `grenade, bomb`
- Fists: `wraps, gloves`. Light: `torch, lantern, flashlight`
- Tools: `pickaxe, shovel, hoe, wateringcan, rod, net, mic, putter, club`

`body.hold(weapon(kind))` picks the stance. `body.attack({ seconds, onHit })` uses it the right way (slash, dig, throw, shoot) and turns quick calls into a combo. With empty hands it punches. `handheld(object, 'carry')` makes any object of yours holdable. Stances: `upright, torch, point, rod, mic, club, fists, carry, melee, two-hand, pistol, gun`.

```js
// top
let archer, pull
// startRun
archer = ctx.add(humanoid({ look: 'stealth', wear: ['quiver'] }).hold(weapon('bow')), { at: [2, 0, 0] })
archer.aimPitch = 0.1
pull = 0
// update
pull += dt
if (pull > 0 && pull < 1) archer.weapon.draw(pull) // 0 to 1, raises and bends the bow
if (pull > 1.3) {
  archer.attack()
  ctx.fx.shoot({ from: archer.weapon.tip.getWorldPosition(new THREE.Vector3()), dir: { x: 0, y: 0.05, z: 1 }, speed: 40, hits: 'enemy' })
  pull = -0.5
}
```

**First person:** `ctx.viewModel(kind, { sleeve, glove, cuff })` takes all of these too. `hands.attack({ seconds, onHit })` swings, throws, punches or fires, and returns the seconds until the next. `hands.draw(t)` pulls a bow.

```js
// top
let p, hands, wait
// startRun
p = ctx.firstPerson({ at: [0, 0, 0] })
hands = ctx.viewModel('pickaxe', { sleeve: '#c8553d' })
wait = 0
ctx.input.bind('fire', { touch: 'Dig', big: true })
// update
wait -= dt
if (ctx.input.down('fire') && wait <= 0) wait = hands.attack({ onHit() {
  const hit = ctx.physics.raycast(p.eye, p.forward, 3)
  if (hit) ctx.fx.impact(hit.point, hit.normal)
} })
hands.update(dt, { speed: p.speed, grounded: p.grounded, aim: 0, lookX: p.turned.x, lookY: p.turned.y })
```

## Hundreds at once: ctx.crowd(kind, max, options)

Any creature, look or road vehicle in one draw call: hordes, herds, audiences, traffic. Up to about 500 on a computer, 200 on a phone. Make it in `setup`. Use `ctx.mobs` for the few that need their own `think` or a health display.

```js
// top
let horde, hero, next
// setup
ctx.nav({ area: 40 })
horde = ctx.crowd('zombie', 300, { enemy: true, onDeath: () => ctx.run.add(10) })
// startRun
hero = ctx.topDown({ body: humanoid({ look: 'miner' }).hold(weapon('smg')) })
next = 0
// update
if ((next -= dt) < 0) {
  next = 0.2
  const a = ctx.rng.range(0, 6.28)
  horde.add({ at: [Math.cos(a) * 25, 0, Math.sin(a) * 25], health: 3, scale: ctx.rng.range(0.9, 1.1) })
}
horde.chase(dt, hero.position, { speed: 2.6, onReach: (w) => { if (!w.attacking) w.attack(0.8, () => hero.hurt(4, { from: w })) } })
```

- `enemy: true`: shots, rays, blasts, swings and top-down aiming hit them like mobs, and every run starts empty. Without it they are looks only.
- `chase` walks around walls when there is a `ctx.nav`, and keeps them apart. `stop` is how close they come.
- Options: `colors, size, weapon: 'spear', ground: (x, z) => y, shadows, linger`.
- `add({ at, yaw, scale, tint, health })` returns a member, or `null` when full. `tint` multiplies colours, so give `colors: { main: '#ffffff' }` for bright variety.
- Member: change `x, y, z` and it walks, runs and turns by itself. `face` (yaw or null), `position` (a copy), `health, dead, data, attacking, distance(point), attack(seconds, onHit), hurt(amount, { from, knock }), flash(color), die(), remove()`.
- Crowd: `within(point, radius, fn), nearest(point, range), ray(from, direction, far), list, alive, full, clear()`.

## Your own kinds

Register once, above `defineGame`. The name then works everywhere, crowds included.

```js
// top
defineCreature('snail', {
  colors: { main: '#d98e5a', trim: '#8a5a3a', dark: '#3a2a22', glow: '#ffd23f' },
  radius: 0.4, height: 0.7, gait: [1, 5], // steps per second and per metre, in radians
  draw(s, C) {
    s.joint('body', [0, 0.1, 0], null).joint('head', [0, 0.25, 0.35])
    s.loft([{ at: [0, 0.08, -0.5], w: 0.05 }, { at: [0, 0.12, 0], w: 0.2, d: 0.1 }, { at: [0, 0.2, 0.4], w: 0.12 }], { color: C.main, bone: 'body' })
    s.ball([0.18, 0.3, 0.3], { at: [0, 0.4, -0.08], color: C.trim, bone: 'body' })
    s.mirror((q) => s.ball(0.05, { at: [q * 0.07, 0.4, 0.44], color: C.dark, bone: 'head' }))
  },
  pose(m) { m.shift('body', 0, Math.sin(m.phase) * 0.02 - m.dead * 0.1, m.at * 0.2).rot('body', 0, 0, m.dead * 1.5).rot('head', m.hurt * 0.4) },
})
// setup
ctx.add(creature({ kind: 'snail' }), { at: [1, 0, 0] })
```

Every part needs a `bone`. In `pose`: `phase` (steps), `m` (0 still, 1 moving), `run`, `at` (-0.6 winding up, 1 at the blow), `hurt`, `dead`, `t`. Also `defineLook`, `defineVehicle`, `defineWeapon`.

**Four legs:** `drawQuad` draws body, legs and tail, `poseQuad` makes them walk, strike and fall. You add the head and what makes the animal. Joints: `body chest neck head tail tail2`.

```js
// top
const GOAT = {
  y: 0.62, front: 0.24, back: -0.26, x: 0.15, // height of the trunk, where the legs are
  body: [[-0.4, 0, 0.16, 0.18], [-0.1, 0, 0.22, 0.24], [0.2, 0, 0.21, 0.24], [0.38, 0.02, 0.13, 0.16]], // z, up, half width, half height
  neck: [[0.28, 0.1, 0.12, 0.14], [0.46, 0.26, 0.08, 0.1]], neckAt: [0.08, 0.32], headAt: [0.28, 0.48], // up from y, z
  leg: [0.06, 0.045, 0.038], foot: 'hoof', footSize: 0.08, tail: [0.12, -0.44, 0.06, -0.52],
}
defineCreature('goat', {
  colors: { main: '#cfc4b2', trim: '#8d7f6c', dark: '#3b352e', glow: '#ff9a2e' }, radius: 0.45, height: 1.2, gait: [2.4, 3.6],
  draw(s, C) {
    drawQuad(s, GOAT, C)
    s.loft([{ at: [0, 0.94, 0.42], w: 0.07 }, { at: [0, 0.9, 0.56], w: 0.09 }, { at: [0, 0.84, 0.74], w: 0.05 }], { color: C.main, bone: 'head' })
    s.mirror((q) => s.spike([q * 0.05, 0.98, 0.48], [q * 0.12, 1.22, 0.3], 0.028, { color: C.dark, bone: 'head' }))
  },
  pose(m) { poseQuad(m, { y: 0.62 }) },
})
// setup
ctx.add(creature({ kind: 'goat' }), { at: [-1, 0, 2] })
```

`s.spike(from, to, radius)` is a horn or thorn, in every `sculpt()`. `box(size, { round: 0 })` has 12 triangles, a round one over 100: use it for things that are small or many.

**Pictures on surfaces:** `ctx.texture('assets/wood.webp', { times: [2, 1], turn: Math.PI / 2 })`. Each `times` and `turn` is a texture of its own, so two tables can share one file.

## Common mistakes

1. Flying kinds at `y = 0` sink into the ground. Raise them. Swimmers: put `y` at the water line.
2. `putt` and `swing` send the ball to the character's left: `rotation.y = shotYaw - Math.PI / 2`.
3. A torch glows but lights nothing. Add a `THREE.PointLight` to `weapon.tip`, one or two in the whole game.
4. Do not put a look, colours and accessories together so that they form somebody known from a film or another game.
