# Real guns: weapons, gloved hands, recoil, reloads

Ten original weapons with a real look. Metres, +Z is the muzzle.

Kinds (`GUN_KINDS`): `pistol smg rifle marksman shotgun sniper lmg launcher knife grenade`.

## Start

```js
setup(ctx) {
  realLight(ctx, { mood: 'overcast' })          // first: the guns are lit by it
  prepareGuns(ctx, ['rifle', 'pistol'])         // builds shapes and shaders, 0.1 to 0.2 s per gun
},
startRun(ctx) {
  player = ctx.firstPerson({ at: [0, 0, 0], yaw: 0, health: 100 })
  view = viewGun(ctx, 'rifle')
  player.aimFov = view.stats.aimFov             // zoom that fits the sight
},
update(dt, ctx) { view.update(dt) }             // reads ctx.player by itself
```

`prepareGuns(ctx, kinds?, look?)`. Without it the first gun costs about a second in the middle of play.

## The gun in the hands

`viewGun(ctx, kind, look?) → ViewGun`. It adds itself to the camera, replaces the gun before it and goes away at the end of the run.

| Call | Does |
| --- | --- |
| `fire({ strength?, last?, quiet? })` | recoil, climbing view, flash, smoke, empty case, sound. `last: true` leaves the bolt open |
| `kick(strength = 1, last?)` | only the recoil and the moving bolt, when your game makes its own flash and sound |
| `dry()` | empty click |
| `reload(seconds?, { empty?, shells? }) → seconds` | full reload. `empty` works the bolt too. `shells` loads a shotgun one by one |
| `cancel()` | stops a reload or a look |
| `attack({ seconds?, onHit? }) → seconds` | knife: cut, back cut, stab in turn. Grenade: pin and throw. Gun: kick |
| `melee({ seconds?, onHit? }) → seconds` | strike with the gun |
| `inspect(seconds = 3.6)` | turns the gun over |
| `holster(then?, seconds?)` | lowers the gun, then calls `then` |
| `update(dt, state?)` | every update. `state`: speed, grounded, aim, lookX, lookY, sliding, sprinting, crouching, side, rise |

Also `kind`, `stats`, `object`, `weapon.tip` (muzzle), `busy` (`'reload' | 'cycle' | 'melee' | 'throw' | 'inspect' | 'raise' | 'lower' | null`).

`onHit` runs when the blow lands or the grenade leaves the hand. Sway, bob, breathing, strafe tilt, landing dip and sprint pose come from `update`. The pump and the bolt work by themselves after a shot. The scope shows a real magnified picture, the red dot stays on the target.

Look: `{ coat, coatAmount, wear, dust, wet, glove, palm, guard, sleeve, sleeveColor, sounds }`. `coat` is paint over the gun, `wear` 0 to 2, `dust` and `wet` 0 to 1, `sleeve` is `'camo' | 'cloth' | 'black'`. `sounds: true` plays magazine, bolt and click.

```js
view = viewGun(ctx, 'marksman', { coat: '#6b6a58', wear: 1.5, sleeve: 'black', sounds: true })
```

## Shooting

`GUN_STATS[kind]`: name, auto, rate (shots a second), magazine, spare, damage, pellets, range, spread, aimSpread (radians), reload (per shell for the shotgun), emptyReload, aimFov, aimTime. Use them or your own.

```js
const s = GUN_STATS[view.kind], fire = ctx.input
wait -= dt; busy = Math.max(0, busy - dt)
if ((s.auto ? fire.down('fire') : fire.pressed('fire')) && wait <= 0 && !busy) {
  wait = 1 / s.rate
  if (ammo <= 0) view.dry()
  else {
    ammo--; view.fire({ last: ammo === 0 })
    const hit = ctx.physics.raycast(player.eye, player.forward, s.range, { layers: ['world', 'prop', 'enemy'] })
    if (hit) impact(ctx, { at: hit.point, normal: hit.normal })
  }
}
if (fire.pressed('reload') && !busy && ammo < s.magazine) {
  busy = view.reload(undefined, { empty: ammo === 0, shells: s.magazine - ammo }); ammo = s.magazine
}
```

## Changing guns

```js
view.holster(() => { view = viewGun(ctx, 'shotgun'); player.aimFov = view.stats.aimFov })
```

The new gun comes up by itself.

## Throwing and cutting

```js
view = viewGun(ctx, 'grenade')
view.attack({ onHit: () => throwIt(player.eye, player.forward) })   // your own flying grenade
```

## Soldiers and pickups

`gun(kind, { fine? }) → Weapon`, 600 to 5,600 triangles, all sharing one material. `fine: true` is the model from the player's hands, 8,000 to 37,000 triangles, for one gun close to the camera.

```js
const man = soldier({ side: 'desert', seed: 3 }); man.hold(gun('rifle')); ctx.scene.add(man.object)
const w = gun('sniper'); w.object.position.set(0, 0.9, 4); ctx.scene.add(w.object)
```

## An existing shooter

Same calls as the plain gun, so two lines change:

```js
prepareGuns(ctx, ['rifle', 'pistol', 'shotgun'])     // setup, new
view = viewGun(ctx, kind, look)                      // was ctx.viewModel(kind, look)
```

Keep `view.kick()`, `view.reload(seconds)`, `view.update(dt, state)` and `view.weapon.tip`. Flash and sounds of the old game keep working. `look.main` paints the gun, `trim` and `glow` are ignored.

## Common mistakes

- `fire()` together with `ctx.fx.muzzle`, `ctx.audio.play('rifle')`, `muzzle()` or `shot()`: everything twice. `fire()` has it all.
- Building a gun in `update` on every shot. Make it once per weapon change.
- Forgetting `view.update(dt)`: the gun hangs still at the bottom of the picture.
- Leaving `player.aimFov` as it was: a scope then looks like a toy.
- Making the next gun before `holster` has called back: it pops up at once.
- `gun()` in the player's hands. It is the light model. Use `viewGun`.
- `ctx.viewModel` next to `viewGun`: two guns on the camera.
- A brighter `coat` to make a gun stand out: every colour ends as worn paint. Change the hue instead.
- Waiting for `busy === 'raise'` to end is not needed: firing cuts it short.
