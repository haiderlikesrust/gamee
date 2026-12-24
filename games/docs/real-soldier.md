# Real people: soldiers, civilians, moving, falling

Adults with photographed clothes and gear, feet that stay where they step and bodies that collapse under their own weight. Use them wherever `humanoid()` goes: `ctx.thirdPerson({ body })`, `ctx.mobs.add({ body })`, `ctx.add(body, { at })`.

```js
soldier({ side = 'desert', role = 'rifleman', face, dirt, height, seed }) // → body
person({ style, face, height, seed })                                     // → body
skinModel(geometry, material, { height, turn, joints })                   // → body
prepareBodies(ctx, [body, body, ...])                                     // in setup
```

## A whole game

```js game
import { defineGame, gun, person, prepareBodies, realLight, soldier } from '@ploot/engine'
import manifest from './manifest.json'

const ROLES = ['rifleman', 'scout', 'heavy']
let player, hero, waves, wait

export default defineGame({
  manifest,
  view: { from: [2, 1.7, -4], look: [0, 1.2, 3] },
  setup(ctx) {
    realLight(ctx, { mood: 'overcast' })
    ctx.world.ground({ size: 160, surface: 'concrete' })
    ctx.nav({ area: 26 })
    // One of every kind that turns up later, with its gun, so nobody causes a hitch.
    prepareBodies(ctx, [soldier().hold(gun('rifle')), person({ seed: 1 }), ...ROLES.map((role) => soldier({ side: 'urban', role }).hold(gun('smg')))])
  },
  startRun(ctx) {
    wait = 0
    hero = soldier({ side: 'desert' }).hold(gun('rifle'))
    player = ctx.thirdPerson({ body: hero, at: [0, 0, -4], health: 140, strafe: true, shoulder: 0.6, distance: 3.2, dodge: false })
    ctx.input.bind('fire', { touch: 'Fire', big: true }).bind('reload', { touch: 'Reload' })
    ctx.add(person({ seed: 1 }), { at: [3, 0, 4], turn: Math.PI })
    waves = ctx.waves({ plan: (n) => ({ spawn: { enemy: 2 + n } }), spawn: () => enemy(ctx) })
  },
  update(dt, ctx) {
    waves.update(dt); wait -= dt
    hero.raise = ctx.input.down('fire') ? 2 : 1
    if (ctx.input.pressed('reload')) hero.play('reload')
    if (!ctx.input.down('fire') || wait > 0 || hero.isPlaying('reload')) return
    wait = 0.11
    hero.play('shoot'); ctx.audio.play('rifle')
    const hit = ctx.physics.raycast(player.eye, player.forward, 80, { layers: ['world', 'enemy'] })
    hit?.owner?.hurt?.(18, { from: player.position, point: hit.point, crit: hit.tag === 'head' })
  },
  bot(ctx) {
    const foe = ctx.mobs.nearest(player.position)
    if (!foe) return ctx.bot.move(0, 0)
    const off = ctx.bot.aimAt({ x: foe.position.x, y: foe.position.y + 1.2, z: foe.position.z }, 0.4)
    ctx.bot.hold('fire', off < 0.15)
  },
})

function enemy(ctx) {
  const body = soldier({ side: 'urban', role: ctx.rng.pick(ROLES) }).hold(gun('smg')), a = ctx.rng.range(-1, 1)
  return ctx.mobs.add({
    kind: 'enemy', body, at: [Math.sin(a) * 18, 0, Math.cos(a) * 18], health: 70, speed: 3.4, headshot: 1,
    think(m) {
      if (!m.target) return
      body.raise = m.distance() < 14 ? 2 : 1
      if (m.distance() > 9) return void m.seek()
      m.face(m.target.position)
      if (m.every('shot', 1.2, 0.4) && m.claim('fire', 2, 0.6)) { body.play('shoot'); m.target.hurt(4, { from: m.position }) }
    },
    onDeath: () => ctx.run.add(100),
  })
}
```

## Soldiers

`SIDES`: `desert` tan, scarf; `urban` blue grey, headset; `winter` white; `night` black, night goggles. Give two teams two sides.

`ROLES`: `rifleman` (backpack), `heavy` (backpack, thick collar, shoulder plates), `scout` (light), `marksman` (ragged net), `officer` (cap, bare face).

`face: 0..7` shows a face under the helmet. `dirt`: 0 clean, 1 caked. Same `seed`, same man.

## Civilians

`STYLES`: `hoodie leather suit blazer tshirt sporty worker denim flannel coat`. Left out, everything is mixed.
Faces: 0 dark-haired man, 1 woman with a bun, 2 grey-bearded man, 3 woman with a bob, 4 young man, 5 woman with short curls, 6 old man, 7 older blonde woman.

```js
// startRun
walkers = Array.from({ length: 40 }, (_, i) => ctx.add(person({ seed: i }), { at: [i % 8, 0, i] }))
// update: move the position and they walk
for (const w of walkers) { w.object.position.z += 1.3 * dt; w.object.rotation.y = 0 }
```

## Pose

| Field | Meaning |
| --- | --- |
| `raise` | 0 gun low and relaxed, 1 at the shoulder with the barrel down (default), 2 aimed. `play('shoot')` aims by itself |
| `aimPitch` | up is positive, radians. `thirdPerson({ strafe: true })` sets it |
| `crouch` | 0 to 1 |
| `lean` | out of cover: -1 right, 1 left |
| `lookYaw`, `lookPitch` | head only |
| `ground` | `(x, z) => height`, for feet on slopes and stairs |

```js
guard.crouch = 1; guard.lean = -1; guard.raise = 2
```

## Actions

`body.play(name, { seconds, onHit, onEnd })` returns seconds.

- With a gun: `shoot`, `reload`, `melee` (butt stroke), `throw` (free hand; show the grenade with `holdLeft(gun('grenade'))`).
- Always: `hit` (away from the push), `stagger`, `vault`, `death`.
- All clips of `humanoid`, such as `punch wave talk sit kneel`.

```js
hero.play('throw', { onHit: () => ctx.mobs.blast(spot, 4, 80, { knock: 8 }) })
```

`death` lets the body fall in the direction it was moving or pushed. `stop()` puts it back on its feet.

Tell the body where a bullet went in, right before `hurt`. It then gives way at that spot, turns with the push and falls differently every time. `loadout`, `squad` and grenades do this for you.

```js
m.body.wound(hit.point, player.forward, 1)   // 0.7 pistol, 1 rifle, 1.9 shotgun up close, over 2.2 throws him
m.hurt(30, { from: player.position, point: hit.point })
```

`wound` belongs to `soldier`, `person` and `skinModel` only.

## Your own model

`skinModel` gives a finished mesh a skeleton. It must stand upright, arms held away from the body, legs apart, one geometry, one material. `turn` makes it face +Z.

```js
const alien = skinModel(mesh.geometry, mesh.material, { height: 2.1, turn: Math.PI })
```

## Speed

Detail follows distance by itself. Twelve soldiers close by or sixty civilians are fine. Kinds missing from `prepareBodies` are built during play and look coarse for a moment.

## Mistakes

1. Calling `prepareBodies` with the bodies you play with. They stay hidden. Make new ones.
2. Setting `body.object.scale`. Use `height`.
3. Animating `bones` by hand while the body updates. Use `play` or `define`.
4. Moving a body yourself that a controller or `mobs.add` owns.
5. Old lighting. These clothes need `realLight(ctx)`.
6. `play('reload')` without a gun does nothing.
