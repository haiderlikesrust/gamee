# Real combat: player guns, thinking soldiers, a quarter from data

What the shooter base `fps` is made of. Metres, facing -Z right is +X, `turn` 0 looks along +Z.

## A whole game

```js game
import { defineGame, fighter, loadout, mindOf, prepareGuns, prepareSquad, quarter, way } from '@ploot/engine'
import manifest from './manifest.json'

const GOAL = { x: 0, y: 0, z: -34 }, FROM = [[-3, -20], [3, -24], [0, -32], [4, -38]], CHEST = { x: -4.6, z: 12 }
let place, guns, path, left, step, full

export default defineGame({
  manifest,
  look: { mood: 'overcast' },
  view: { from: [1.5, 1.8, 30], look: [0, 1.6, 0] },
  setup(ctx) {
    place = quarter(ctx, {
      seed: 3, area: [-14, -46, 14, 40], start: { at: [0, 34], turn: Math.PI },
      streets: [{ at: [0, -3], length: 90 }],
      rows: [{ from: [6.5, -48], turn: -Math.PI / 2, length: 90, enter: 2 }, { from: [-6.5, 42], turn: Math.PI / 2, length: 90, enter: 2 }, { from: [-11, -49], turn: 0, length: 22, back: true }, { from: [11, 43], turn: Math.PI, length: 22, back: true }],
      props: [{ kind: 'sandbags', at: [1.5, 18], length: 3 }, { kind: 'barrier', at: [-2, 6] }, { kind: 'crate', at: [2, -8], count: 2 }, { kind: 'sandbags', at: [-1, -22], length: 3 }, { kind: 'ammo', at: [-4.6, 12], turn: Math.PI / 2 }],
      wrecks: [[-1.8, -14, 0.4]],
    })
    ctx.nav(place.nav)                                              // after everything solid stands
    prepareSquad(ctx, { side: 'desert', roles: ['rifleman', 'scout'], guns: ['rifle', 'smg'] })
    prepareGuns(ctx, ['rifle', 'pistol'])
  },
  startRun(ctx) {
    ctx.firstPerson({ at: place.spawn.at, turn: place.spawn.turn, health: 100, regen: 10 })
    guns = loadout(ctx, ['rifle', 'pistol'], { grenades: 2, onHit: (m, damage, head) => head && ctx.hud.toast('Head shot') })
    path = way(ctx); left = 0; full = true; step = ctx.player.position.clone()
    mindOf(ctx).pace = 1.3                                          // slower orders for an easier start
    for (const [x, z] of FROM) {
      left++
      fighter(ctx, { at: [x, 0, z], side: 'desert', role: left % 2 ? 'rifleman' : 'scout', gun: left % 2 ? 'rifle' : 'smg', cover: place.cover, skill: 0.35, damage: 6, calm: 24, grenades: left === 1 ? 2 : 0, onDeath: (m, hit) => { left--; ctx.run.add(hit.crit ? 150 : 100) } })
    }
  },
  update(dt, ctx) {
    guns.update(dt)
    if (full && Math.hypot(ctx.player.position.x - CHEST.x, ctx.player.position.z - CHEST.z) < 1.8 && guns.addAmmo(1)) { full = false; ctx.hud.toast('Ammunition taken') }
    ctx.hud.wave(left ? `Clear the street · ${left}` : 'Reach the end')
    if (!left && Math.hypot(ctx.player.position.x - GOAL.x, ctx.player.position.z - GOAL.z) < 4) ctx.run.end({ title: 'Street taken' })
  },
  bot(ctx) {
    const p = ctx.player, foe = ctx.mobs.nearest(p.position, 60), sees = foe && ctx.physics.sees(p.eye, foe.center())
    path.aim(foe ? foe.position : GOAL, 1 / 60)
    if (path.dir(p.position, step) && !sees) { ctx.bot.goTo({ x: p.position.x + step.x * 3, z: p.position.z + step.z * 3 }); ctx.bot.aimAt({ x: p.eye.x + step.x * 5, y: p.eye.y, z: p.eye.z + step.z * 5 }, 0.1) } else ctx.bot.move(0, 0)
    ctx.bot.hold('fire', !!sees && ctx.bot.aimAt(foe.center(), 0.15) < 0.05)
  },
})
```

## The player's guns

`loadout(ctx, kinds, options)` in `startRun` after `ctx.firstPerson`, `update(dt)` in `update`. It fires, aims down the sight, reloads, changes with 1 to 4 and the wheel, throws, strikes, counts and draws the ammunition, brings up the next gun when one is empty, and makes the touch buttons.

Options: `grenades`, `damage` (multiplies every gun, for `ctx.coin.effect('damage')`), `spare` (share of the spare rounds), `head` (2.4), `stats: { rifle: { damage: 30, rate: 11 } }` (fields of `GUN_STATS`), `look` (paint and gloves, see real-guns), `onShot(kind)`, `onHit(mob, damage, head)`.

| Call or field | Does |
|---|---|
| `addAmmo(share, kind?)` | adds spare rounds, 1 fills up. False when he was full |
| `give(kind)` | one more gun for good |
| `grab(kind, magazines = 2)` | takes a gun off the ground into the one place for found guns. The found gun before it is gone. Rounds when he carries that kind already |
| `take(slot or kind)`, `reload()` | changes, reloads |
| `dress(look)` | new paint and sleeves at once, for something bought in the middle of a run |
| `kind ammo left stats full reloading` | what he holds. `full` is the share of all spare rounds that is left |
| `grenades`, `shots`, `hits`, `enabled` | `shots` and `hits` are trigger pulls, for a precision score |

Actions: `fire aim reload ability special next prev slot1` to `slot4`. `ability` throws, `special` strikes, both break off a reload. Aiming or firing ends a sprint. On a phone a touch on Aim keeps the sights up until the next one. Without a mouse the arrow keys look, Enter fires and Q aims, so do not bind those to something else. Change the keys with `ctx.input.bind('ability', { keys: ['KeyG'], pad: [5], touch: 'Grenade' })`.

`grenade(ctx, { from, to, hits: 'player' })` and `grenade(ctx, { from, dir, rocket: true })` fly on their own. Soldiers near a live grenade run.

## Soldiers that think

`fighter(ctx, options)` is one man, `squad(ctx, { at: places, count, guns, roles, ...options })` several. Both give mobs: `ctx.mobs.count('enemy')`, `m.hurt()`, `m.data`. Men take cover, come up for short bursts, share turns, reload in cover, and as a team hold down, go around, throw, push and fall back. Nobody sees through thick smoke, so `smoke(ctx, { look: 'screen' })` covers a dash. They shout in made-up sounds, so nobody has to translate anything.

| Option | Meaning |
|---|---|
| `at`, `yaw`, `side`, `role`, `gun`, `seed`, `height`, `person` | who he is, see real-soldier. `person: { style: 'leather' }` is a gangster instead of a soldier |
| `health`, `speed`, `damage`, `skill` | `skill` 0.2 easy, 0.4 normal, 0.7 hard. The first shots of a man always go wide |
| `cover`, `zone: [x0, z0, x1, z1]`, `range` | `place.cover`, the part of the map he looks for cover in, metres he likes to fight at |
| `calm: 20`, `beat: [{ at }, { at }]` | has noticed nobody: stands or walks his round until he sees somebody closer than this, is hit or hears a shot. For stealth |
| `post: { at, turn }`, `patience: 10` | stays at a window or a corner. With `patience` he leaves it after so many seconds without a sight of anybody |
| `march: true`, `armour: 600`, `onArmour` | walks at the player without cover, plates take that much damage first. The heavy of a game |
| `grenades`, `team: 'player'` | what he carries. `'player'` makes him a comrade |
| `onDeath(m, hit)`, `onShot(m)` | `hit.crit` was a head shot |

```js
const sniper = place.posts.find((p) => p.at[1] > 2.5 && path.reaches({ x: p.at[0], y: p.at[1], z: p.at[2] }))   // a window with stairs
if (sniper) fighter(ctx, { at: sniper.at, post: sniper, patience: 10, role: 'marksman', gun: 'marksman', damage: 16 })
fighter(ctx, { at: [0, 0, -30], march: true, armour: 600, health: 500, gun: 'lmg', role: 'heavy', speed: 2.5, height: 1.96 })
```

The team as a whole:

- `mindOf(ctx).pace` 0.5 is a fast team, 2 a slow one. `.hidden` seconds since anybody saw the player, `.last` where that was.
- `alarm(ctx, at, 40)` wakes calm men. Shots and blasts of the player do it by themselves.
- `watched(ctx)` how many men have the player in sight right now. 0 means he is hidden, for stealth and for health that comes back.
- `fighterOf(ctx, m)` is the man behind a mob: `.obey('flank' | 'suppress' | 'push' | 'retreat', seconds)`, `.leave({ x, y, z })` runs away and is gone once nobody looks, `.state`, `.calm`.

## A way of one's own

`ctx.navGrid` always leads to the player. `way(ctx)` leads anywhere, for bots, comrades, carts. Make it once.

```js
path.aim(goal, dt)                              // every update, cheap while the goal stays
if (path.dir(p.position, step)) { }             // step is a Vector3: direction of the next metre. False: no way
path.distance(p.position); path.reaches(goal)   // metres to walk, whether he can get there at all
```

## A quarter from data

`quarter(ctx, options)` builds a place of your own out of rows of houses. It returns what every town returns (see real-town) and `named` houses. Order of thinking: streets, rows along them, one house to enter, cover every 6 to 10 m.

| Field | Entries |
|---|---|
| `area`, `start`, `seed`, `damage` | `[x0, z0, x1, z1]` that is played on, `{ at: [x, z], turn }` |
| `streets` | `{ at, length, turn, width: 8, pavement: 2.4, crossings, lamps }`. `turn: 0` runs along Z, `Math.PI / 2` along X |
| `rows` | `{ from, turn, length, floors: [2, 4], enter, gaps, collapse, damage, depth, width, back }` |
| `houses` | `{ name, at, size: [w, d], turn, style, floors, enter: 2 }`, a single house. `place.named.bank.rooms`, `place.inside('bank', position)` gives the floor or -1 |
| `yards` | `[x0, z0, x1, z1, 'cobble']` |
| `walls` | `{ from, to, height: 2.4, gaps: [[metres, width]] }` |
| `props` | `{ kind, at, turn, ...options of prop }`. New kinds: `ammo`, an open chest of ammunition, and `supply`, a field store |
| `wrecks trees litter wires clutter tower skyline fill` | dressing, see `place.js` of the base `fps` |

A row begins at its left end as seen from the street in front of it, and `turn` is where its fronts look:

| Side of a street along Z | `from` | `turn` |
|---|---|---|
| east (x > 0) | `[6.5, northern end]` | `-Math.PI / 2` |
| west (x < 0) | `[-6.5, southern end]` | `Math.PI / 2` |
| across the north end | `[-10, z]` | `0` |
| across the south end | `[10, z]` | `Math.PI` |

6.5 is half the street and its pavement. `back: true` marks a row nobody walks behind, it is cheaper. Close every end with a row, a `wall` or a `container`, or players walk out into the field.

## Missions from data

`operation(ctx, { missions, zones, place, enemies, on })` plays goals one after the other: take, clear, hold, reach and kinds of your own. `trooper(ctx, { guns, cover, goal })` is a test player for `bot`. Both are used in `main.js` of the base `fps`, and its `missions.js` shows the data.

## People against each other

The rules stand in the guide together.md. With the look `real` other people are soldiers by themselves: they walk, duck, aim, fire, reload and fall as their player does, with the gun he holds. `loadout` hits them like any enemy.

```js
prepareCompany(ctx)                                  // setup: the soldiers of up to 8 seats
room.fill(8)                                         // startRun: computers on the empty seats
rivals(ctx, { guns: ['rifle', 'smg'], skill: 0.35, damage: 0.55, cover: place.cover, loot: (seat) => places })
equip(ctx, seat, 'shotgun')                          // the gun of a computer that this browser runs. Without a kind: what he holds
```

`skill` 0.1 is easy, 0.8 very hard. `loot` gives places worth a way, like guns on the ground. Computers see only what is in front of them and hear shots. `versus.js` of the base `fps` is a whole match with guns to pick up.

## Making it fair

- The first men should be `calm` and 15 to 25 m away. That gives ten seconds to look around.
- Six men at once is a fight, ten the limit, also for speed. Let the next group come when two are left.
- Bring men in at least 14 m away and where `ctx.physics.sees(ctx.player.eye, { x, y: 1.5, z })` is false.
- Damage: a rifleman 5 to 7 a bullet, a shotgun counts all pellets together, a marksman 15 to 25.
- A stage that asks for the last man needs a way out when he hides: `patience`, or `fighterOf(ctx, m)?.leave(...)` after a while.

## Common mistakes

- `loadout` in `setup`. The player does not exist there.
- Guns or roles that `prepareSquad` and `prepareGuns` never saw: the first one stops the game for a moment. Name found guns too.
- Your own `think` on a fighter, or `m.seek()` from outside. Use `obey`.
- `mob.health` set by hand. Use `hurt`.
- Places inside things. `place.free(x, z, 0.6)` tells, `way.reaches` tells more.
- A second `ctx.firstPerson` or `loadout` for a new round. Move the player with `teleport` and fill up with `addAmmo(1)`.
