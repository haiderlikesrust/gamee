# Arena shooter (fps)

First person wave shooter. The player holds one arena against waves that come out of three gates. Kills in a row raise a score multiplier. Every few waves a boss walks in. Losing all health ends the run.

Good for: shooters, zombies, aliens, robots, mechs, sci-fi, war, westerns, horror survival. Works without changes, so keep it running after every edit.

Guides: models, props
Engine: world-pieces, sculpt, bodies, players, first-person, first-person-gun, physics, enemies

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, theme, controls, scoring limits, `params` | rename, recolour, tune |
| `main.js` | connects the parts, waves, score, combo, pickups, test bot | change rules, points, objectives |
| `player.js` | `createPlayer(ctx)`: health, speed, touch buttons | change movement, add an ability |
| `weapons.js` | `createWeapons(ctx, player, fuel)`: guns table, looks, firing | add or change guns |
| `enemies.js` | `createEnemies(ctx, onKill)`, `planWave(ctx, wave)` | add enemies, change waves and the boss |
| `level.js` | `buildLevel(ctx)`, `GATES`, `SPOTS`, `SPAWN`, fuel barrels, title characters | change the place |

## Theme

`primary` is trim, crates, sleeves and gun trim. `secondary` is walls, ramps and pillars. `accent` is enemy eyes and shots, tracers, gate lights and barrels, so keep it bright and unlike `ground`. `ground` colours the floor and the cliffs.

## Params

All are read at the start of a run.

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `playerHealth` | 100 | starting health | 40 to 300 |
| `playerRegen` | 6 | health per second after 5 quiet seconds | 0 to 15 |
| `walkSpeed`, `sprintSpeed` | 5.6, 8.6 | metres per second | 4 to 8, 6 to 12 |
| `jumpPower` | 7.8 | 7.8 clears 1.3 m | 5.8 to 13.8 |
| `playerSpeed`, `gunPower` | 1, 1 | times all movement, times the damage of every gun | 0.7 to 1.6, 0.5 to 3 |
| `enemyHealth`, `enemyDamage`, `enemySpeed` | 1, 1, 1 | times the numbers of every enemy | 0.4 to 3, 0.2 to 2.5, 0.6 to 1.6 |
| `rifleDamage`, `pistolDamage`, `shotgunDamage` | 13, 30, 11 | per bullet. The shotgun fires 9 | 5 to 60 |
| `rifleRate`, `pistolRate`, `shotgunRate` | 9.5, 5.5, 1.35 | shots per second | 1 to 15 |
| `rifleMagazine`, `pistolMagazine`, `shotgunMagazine` | 32, 12, 6 | shots before a reload | 2 to 100 |
| `rifleSpread` | 0.016 | radians when not aiming | 0 to 0.05 |
| `headshotMultiplier` | 1.8 | damage on the head | 1 to 4 |
| `recoil` | 1 | 0 is none | 0 to 2 |
| `droneHealth`, `droneDamage`, `droneSpeed` | 42, 9, 4.4 | flying shooter | |
| `trooperHealth`, `trooperDamage`, `trooperSpeed` | 80, 7, 3.9 | flanking rifle, damage per bullet, 3 per burst | |
| `crawlerHealth`, `crawlerDamage`, `crawlerSpeed` | 34, 14, 6.6 | leaps and claws | keep speed under `sprintSpeed` |
| `bossEvery` | 5 | a boss on every n-th wave | 2 to 10 |
| `bossHealth`, `bossDamage` | 1500, 26 | health grows with each boss | |
| `firstWave`, `waveGrowth` | 4, 1.7 | enemies in wave 1, and added per wave | 2 to 10, 0.5 to 4 |
| `healthGrowth` | 0.06 | extra enemy health per wave | 0 to 0.2 |
| `enemiesAtOnce` | 9 | alive together. The code stops at 16 | 4 to 14 |
| `spawnGap`, `waveRest` | 0.9, 5 | seconds between spawns and between waves | |
| `comboSeconds`, `comboMax` | 4.5, 5 | time to keep a combo, highest multiplier | |
| `dropChance` | 0.2 | chance that a kill drops health or ammo | 0 to 0.6 |

Points are in `POINTS` in `main.js`. A cleared wave pays 250 times its number. If you raise points, raise `scoring.maxPerSecond` too: a boss kill with a full combo, a headshot and the best tier must fit in the first seconds of the limit.

## Dials and moments

The creator turns the dials in `manifest.json` without a build, and makes rules that wait for its moments. Keep their keys, keep each one read or called in the code, and add new ones for what you add. `playerSpeed`, `gunPower`, `enemyHealth`, `enemyDamage` and `enemySpeed` are 1 and multiply the numbers of every gun or every enemy, so a new gun or enemy has to use them too: `gunPower` is in `power` in `weapons.js`, the others are `tougher(wave)`, `hard` and `quick` in `enemies.js`.

- `main.js`: `onKill`: `enemy-beaten`, `headshot`, `drone-down`, `chain-ten`, `boss-beaten`; `onClear`: `wave-cleared`, `clean-wave` (when no health was lost); the pickup: `shotgun-found`, `health-taken`
- `level.js`: the fuel barrel: `barrel-kill`
- `enemies.js`: the boss: `boss-comes`

A new enemy that passes `onDeath: died` calls the first ones by itself. Give a special one a moment of its own next to `drone-down`.

## Coin effects the code reads

| Key | Where | What it does |
|---|---|---|
| `damage` | `weapons.js` | multiplies the damage of every gun |
| `speed` | `player.js` | multiplies all movement |
| `health` | `player.js` | adds points to the starting health |
| `skin` | `weapons.js` | value 1 to 9 picks a gun and sleeve colour from `SKINS` |
| `gold` (tier unlock) | `weapons.js` | gold trim on the guns |
| `lives`, `score` | the engine | spare lives, score multiplier for one run |

Any other key does nothing until you read it. To support a new one, read it in `startRun` or in a `create...` function with `coin.effect(key)` (multiplies, 1 when not owned), `coin.bonus(key)` (adds, 0 when not owned) or `coin.unlocked(key)`.

## Safe ways to extend

**New gun.** Add an entry in `guns()` in `weapons.js`. `model` is one of `rifle, pistol, shotgun, launcher`. Then add its id to `slots`, or call `slots.push` from a pickup the way `addShotgun` does.

```js
marksman: { name: 'Marksman', model: 'rifle', sound: 'cannon', auto: false, damage: 90, rate: 1.1, magazine: 5, spare: 30, spread: 0.03, aimSpread: 0, pellets: 1, kick: 0.05, reload: 1.8, zoom: 26, range: 140, keep: 1 },
```

**New enemy.** Write a function in `createEnemies` that returns `mobs.add({ ... })`, add it to `kinds`, give it points in `POINTS`, and put it in `planWave`. Always pass `onDeath: died`, or its kill does not count.

```js
const brute = (wave) => mobs.add({
  kind: 'brute', body: humanoid({ look: 'golem', colors: paint }), at: gate(), health: 260 * tougher(wave), speed: 2.6, weight: 0.8, headshot: 1, color: theme.accent, onDeath: died,
  think(m) {
    const p = m.target
    if (!p) return
    m.seek(undefined, { stop: 1.8 })
    if (m.distance() < 2.8 && m.every('slam', 2.2)) { m.body.flash(theme.accent, 0.4); m.body.play('smash', { onHit: () => { if (!m.dead && m.distance() < 3.4) p.hurt(28, { from: m.position, knock: 8 }) } }) }
  },
})
```

**New waves.** `planWave` returns `{ spawn: { kind: count }, note }`. `note` shows under the wave number. A count of 0 is fine.

**New place.** Replace the body of `buildLevel`. Keep these four true:
1. The floor is open at `SPAWN` and at every point in `GATES`.
2. Walkers can get from every gate to the middle: ramps at most 40 degrees, gaps at least 1.5 m wide.
3. The arena stays inside the `ctx.nav({ area })` in `main.js`, or you change that area with it.
4. The edge is closed all round. Then update `SPOTS`, `FUEL` and the bot's `ROUTE`.

**New goal.** Waves can go on behind any goal: hold a zone, carry something, survive a timer. Put its state next to `combo` in `main.js`, reset it in `startRun`, step it in `update`, show it with `ctx.hud.stat` or `ctx.hud.marker`, and finish with `ctx.run.end({ title })`.

**New look for the title screen.** `titleCast` in `level.js` poses the characters, `view` in `main.js` is the camera and `view.phone` the one for tall screens. Keep the left third of the picture calm, the menu card sits there.

## Keep

- `player.enabled` and `m.dead` checks. Things still run for a moment after a death.
- `m.claim(...)` around ranged attacks. It keeps the fight fair when many enemies are alive.
- The warnings before damage: the drone's glow, `fx.warn` circles, the boss's roar.
- `onRevive` in `player.js`. It clears space after a spare life.
- `bot(ctx)` in `main.js`. Automatic tests play the game with it.
