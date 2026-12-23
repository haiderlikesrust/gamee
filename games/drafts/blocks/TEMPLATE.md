# Block frontier (blocks)

First person block world, 160 by 160 blocks, with forest, desert, snow, a lake, mines and ores. The player digs, makes tools, builds, eats and fights what comes at night. Four beacons stand in four lands and each takes better things to light. With all four burning the old beacon in the camp calls the beast, and beating it wins. On the seventh night it comes by itself. A second button in the menu, "Build in peace", gives every block, no creatures and no points.

Good for: mining and building, survival, crafting, exploring, islands, space colonies, farms, peaceful builders, anything with a world the player can change. Works without changes, so keep it running after every edit.

Guides: blocky

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, theme, controls, scoring limits, `params` | rename, tune |
| `main.js` | connects the parts, what E does with a block, chests, end facts | add a block that does something |
| `land.js` | `LANDS` (the beacons and what they need), `LOOT`, `SIGNS`, `PALETTE` (own blocks), the camp and the sites, what stays between runs | change the place, add blocks |
| `beacons.js` | `createBeacons`: needs, lighting, fires | change what a beacon is |
| `make.js` | `recipes`, `items`, which pick an ore needs, the order of the quick button | add things to make |
| `quest.js` | `createQuest`: the next step on screen and its marker | change the goal or the hints |
| `nights.js` | `createNights`: creatures by day and night, the beast, how a run ends | change the danger |
| `hero.js` | `createHero`: both views, digging, hitting, placing, eating, skins, keys | change how it plays |
| `points.js` | `POINTS`: everything that counts | change the score |
| `calm.js` | the unranked building mode and its blocks | change the builder |
| `title.js` | `VIEW`, `titleCast`: the picture behind the menu | change the title |
| `bot.js`, `walk.js` | plays the game for automatic tests | keep |

## Theme

The world has its own colours: they are painted into the blocks. `accent` colours buttons and markers of the interface. The colours of the four lands are in `LANDS`. To give the world another mood paint blocks again in `PALETTE` in `land.js` (a name that exists is replaced, so `grass: { ...}` changes all grass).

## Params

All but the first two are read at the start of a run.

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `worldSeed` | 7 | another number is another island | any whole number. Look at the camp and the four sites after a change |
| `viewDistance` | 130 | metres until the land is lost in haze | 70 to 160 |
| `dayMinutes`, `nightMinutes` | 3.4, 2.2 | real minutes of light and of dark | 1.5 to 10, 1 to 5 |
| `nights` | 7 | the night the beast comes | 2 to 12 |
| `startHour` | 6.4 | time of day at the start, 6 is dawn, 18 is dusk | 6 to 16 |
| `playerHealth`, `playerRegen` | 100, 1.2 | starting health, health per second after a quiet while | 60 to 250, 0 to 5 |
| `walkSpeed`, `runSpeed`, `jumpPower` | 4.6, 6.8, 7.8 | below 6.8 a jump does not reach the next block | 3.5 to 6, 5 to 9, 7.4 to 10 |
| `reach` | 5 | metres the hand reaches | 4 to 7 |
| `digSpeed` | 1.15 | speed of all digging | 0.8 to 3 |
| `hitDamage`, `hitRate` | 1, 2.4 | multiplies the damage of the thing in the hand, hits per second | 0.5 to 3, 1.5 to 4 |
| `fallDamage` | 6 | damage per metre a second above a safe fall. 0 is none | 0 to 12 |
| `animals`, `nightCreatures`, `caveCreatures` | 8, 4, 3 | how many live near the player at one time | 0 to 14, 0 to 8, 0 to 6 |
| `nightGrowth` | 0.8 | more creatures with every night, never more than 10 | 0 to 1.5 |
| `creaturePower`, `powerGrowth` | 0.8, 0.12 | multiplies health and damage of creatures, added every day | 0.4 to 2, 0 to 0.3 |
| `beastHealth`, `beastHide` | 520, 0.12 | health of the beast, share of a hit that goes through while a beacon is cold | 200 to 2000, 0.05 to 1 |
| `beaconHealth` | 15 | more health with every beacon | 0 to 40 |
| `forestStone`, `forestCoal`, `desertCopper`, `desertCoal`, `snowIron`, `snowCopper`, `peakGold`, `peakAzure` | 10, 4, 8, 6, 8, 6, 6, 4 | what the beacons take | 2 to 30 |
| `appleChance`, `wheatChance` | 0.1, 0.16 | food from leaves and high grass | 0 to 0.5 |

Points are in `POINTS` in `points.js`. A perfect run is worth about 50,000 points, times 1.9 for the best tier and score item. If you raise points, add nights or make creatures more, raise `scoring` too. The limits must hold for a perfect player.

## Coin effects the code reads

| Key | Where | What it does |
|---|---|---|
| `damage` | `hero.js` | multiplies every hit and also how fast blocks break |
| `speed` | `hero.js` | multiplies all movement |
| `health` | `hero.js` | adds points to the starting health |
| `skin` | `hero.js` | value 1 to 6 picks a body from `LOOKS` and the sleeve of the first person arm |
| `gold` (tier unlock) | `hero.js` | golden sleeve and suit |
| `lives`, `score` | the engine | spare lives, score multiplier for one run |

Any other key does nothing until you read it with `ctx.coin.effect(key)` (multiplies, 1 when not owned), `ctx.coin.bonus(key)` (adds, 0 when not owned) or `ctx.coin.unlocked(key)`. Good ideas: `luck` for `appleChance`, a start bag `ctx.coin.bonus('torches')` in `inventory(ctx, { start })`. Never put a material of a beacon behind the coin: everybody must be able to finish.

## How it works

- `world` has cells with whole numbers, the rest of the game has metres. `world.cellAt(p)` and `world.center(x, y, z)` go from one to the other.
- `land.open(mode)` puts the world in place at the start of a run and `land.close(mode)` keeps what the player built for the next run of this visit. Trees, ores, chests and beacons come back every time.
- `quest.js` looks at the bag three times a second and picks one step: wood, pick, stone, better pick, what the next beacon needs, go there, light it. It finds the nearest tree or ore by itself, so a new need in `LANDS` gets its hint and its marker without more code, as long as an ore or a block of that name exists. `FROM` in `quest.js` says which ore gives which thing.
- F (Make on a phone) makes the first thing of `wanted()` in `make.js` that can be made, with planks and sticks on the way.
- Light keeps night creatures away: they never appear where a torch shines.

## Safe ways to extend

**New block.** Add a row to `PALETTE` in `land.js`. `paint` draws 16 by 16 pixels. It can be placed as soon as the player has it in the bag.

```js
moon_rock: { paint: (p) => p.grain(ramp('#a9a6b8', 5, 0.05), { sx: 2, rough: 0.6 }), hard: 1.4, tool: 'pick', sound: 'stone' },
crystal: { paint: (p) => p.grain(ramp('#7fe9ff', 5, 0.08)).glow(8, 8, 1), hard: 0.8, tool: 'pick', sound: 'glass', light: 9 },
```

Put it into the land after the camp is made: `world.fill([x0, y0, z0], [x1, y1, z1], 'moon_rock')`. Add it to `BLOCKS` in `calm.js` for the builder.

**A block that does something.** One line in `use()` in `main.js`, before the beacons, and one in `hint()`.

```js
if (name === 'crystal') { hero.p.heal(30); ctx.fx.heal(hero.p.position); land.world.set(land.world.aimed.x, land.world.aimed.y, land.world.aimed.z, null); return true }
```

**New recipe and new thing.** In `make.js`. A thing that is no block needs a row in `items`.

```js
export const items = { ruby_ring: { name: 'Ruby ring', text: 'Worth a lot.', stack: 1, paint: (p) => p.rect(5, 6, 6, 6, '#d9a53a').rect(7, 3, 3, 3, '#e03050') } }
export const recipes = [...RECIPES.filter((r) => !NO_USE.test(r.make)), { make: 'ruby_ring', from: { gold: 2, azure: 1 }, at: 'workbench' }]
```

`at` is `workbench`, `furnace` or nothing. Give it points in `POINTS.first`.

**New creature.** `defineBeast` and `defineMind` as shown in the guide, then name it in `opts` in `nights.js` and give it points in `POINTS.beaten`.

```js
kinds: { night: ['duster', 'trudger', 'springer'] },
```

**Other needs or another land.** A row in `LANDS` plus its two params. The `id` of a new land needs a sign in `SIGNS`, a ground in `SKIN`, points in `POINTS.beacon` and a line `place('plains', '', 0, 0, [1, 2, 1, 3])` in `land.js`. Without the name of a place it stands on open ground of the biome with that id: `plains`, `forest`, `desert`, `snow`, `mountain`, `beach` or `lake`.

**Other goal.** End a run with `ctx.run.end({ title: 'You made it' })`. A peaceful game: set `nightCreatures` and `caveCreatures` to 0, call `ctx.run.end` in `use()` when the last beacon burns, and take `wake()` out of `sky.onNight`.

**Three quick changes of setting.**
1. Space colony: paint `grass`, `dirt`, `sand` and `leaves` again in grey, rust and violet, set `theme.sky`, rename the lands and the things, use the skins `pilot` and `clockwork`.
2. Island survival: `nights` 3, more `animals` and `appleChance`, one land in `LANDS` with a need of planks, call it the signal fire.
3. Peaceful builder: start with the calm mode only. In `startRun` of `main.js` set `mode` to `'calm'` and count `hero.placed` as points.

**Pack stand.** Free floor is beside the start: `ctx.spot('packs', { at: land.stand, turn: land.standTurn })` in `setup`. Nothing grows there.

## Keep

- `blockWorld` in `setup` with `keep: true`. Making the land takes about a second, so never do it in `startRun`.
- `land.close(...)` in `endRun`. It keeps what the player built.
- One marker and one short list at a time. The top centre of the screen stays free.
- The camp: level ground around the start, a tree and the mine in sight. The first tool has to come within a minute.
- `beacons.near` before anything else that uses E without a block in sight.
- `mark()` in `quest.js` in place of `hud.marker`. It keeps markers above the bar.
- `p.onRevive` in `hero.js`. It clears space after a spare life.
- `bot.js`, `walk.js` and `quest.goal`. Automatic tests play the game with them.
