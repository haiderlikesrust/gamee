# Block frontier (blocks)

First person block world, 160 by 160 blocks, with forest, desert, snow, a lake, mines and ores. The player digs, makes tools, builds, eats and fights what comes at night. Four beacons stand in four lands and each takes better things to light. With all four burning the old beacon in the camp calls the beast, and beating it wins. On the seventh night it comes by itself. "Build in peace" gives every block, no creatures and no points. "My world" keeps a survival island with nights. Both are unranked.

Good for: mining and building, survival, crafting, exploring, islands, space colonies, farms, peaceful builders, anything with a world the player can change. Works without changes, so keep it running after every edit.

Guides: blocky, blocks-together
Engine: players, first-person, third-person, physics, enemies

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, theme, controls, scoring limits, `params` | rename, tune |
| `main.js` | connects the parts, what E does with a block, chests, end facts | add a block that does something |
| `land.js` | `LANDS` (the beacons and what they need), `LOOT`, `SIGNS`, `PALETTE` (own blocks), the camp and the sites, what stays between runs | change the place, add blocks |
| `boat.js` | skiff, animated oars, buoyancy and wake | tune water travel |
| `farm.js`, `animals.js` | the field clock, campfires, breeding and the wolf | change food, growth and animal behavior |
| `villages.js` | sites, houses, street patrols, trader | change the houses, lines or swaps |
| `caves.js`, `vaults.js`, `wardens.js` | winding ore galleries, three halls and their guards | change tunnels, traps and boss patterns |
| `beacons.js` | `createBeacons`: needs, lighting, fires | change what a beacon is |
| `bow.js`, `armor.js`, `boxes.js` | arrows, wearable coats and painted boxes | tune damage, materials and colors |
| `make.js` | `recipes`, `items`, which pick an ore needs, the order of the quick button | add things to make |
| `quest.js` | `createQuest`: the next step on screen and its marker | change the goal or the hints |
| `nights.js` | `createNights`: creatures by day and night, the beast, how a run ends | change the danger |
| `hero.js` | `createHero`: both views, digging, hitting, placing, eating, skins, keys | change how it plays |
| `points.js` | `POINTS`: everything that counts | change the score |
| `homestead.js` | saved survival | change what My world remembers |
| `calm.js` | the unranked building mode and its blocks | change the builder |
| `crew.js`, `duel.js`, `arena.js`, `rivals.js` | playing with other people | see the guide blocks-together |
| `title.js` | `VIEW`, `titleCast`: the picture behind the menu | change the title |
| `bot.js`, `walk.js`, `duel-bot.js` | plays the game for automatic tests | keep |
| `posters.js` | the coin on boards and flags (`ctx.signs`) | move or add signs |

## Theme

The world has its own colours: they are painted into the blocks. `accent` colours buttons and markers of the interface. `time` is `day`, which means that the sun moves. The weather can be anything the engine knows: rain and snow fall outside only, never in the mine. The colours of the four lands are in `LANDS`. To give the world another mood paint blocks again in `PALETTE` in `land.js` (a name that exists is replaced, so `grass: { ...}` changes all grass).

## Params

World seed, view, caves, wardens and villages are read in setup. Other tuning is read at the start of a run or while playing. Multiply a number of your own by the dial it belongs to, or that dial does less than its text says.

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `worldSeed` | 7 | another number is another island | any whole number. Look at the camp and the four sites after a change |
| `villages` | 1 | add both villages at setup | 0 or 1 |
| `deepCaves` | 5 | extra chambers in the lower galleries | 0 to 8 |
| `briarBoss`, `kilnBoss`, `chimeBoss` | 1 | forest sweep, desert fire fan and snow ice burst. Each can be turned off | 0 or 1 |
| `viewDistance` | 130 | metres until the land is lost in haze | 70 to 160 |
| `dayMinutes`, `nightMinutes` | 3.4, 2.2 | real minutes of light and of dark | 1.5 to 10, 1 to 5 |
| `nights` | 7 | the night the beast comes | 2 to 12 |
| `startHour` | 6.4 | time of day at the start, 6 is dawn, 18 is dusk. After 18.4 the run begins in night 1 | 0 to 24 |
| `playerHealth`, `playerRegen` | 100, 1.2 | starting health, health per second after a quiet while | 60 to 250, 0 to 5 |
| `breath` | 16 | seconds under water before it hurts. 0 is for ever | 0, or 8 to 40 |
| `walkSpeed`, `runSpeed`, `jumpPower` | 4.6, 6.8, 7.8 | below 6.8 a jump does not reach the next block | 3.5 to 6, 5 to 9, 7.4 to 10 |
| `reach` | 5 | metres the hand reaches | 4 to 7 |
| `digSpeed` | 1.15 | speed of all digging | 0.8 to 3 |
| `rowSpeed` | 9 | boat speed before sprint and perks | 6 to 12 |
| `arrowSpeed` | 28 | launch speed in metres per second | 18 to 42 |
| `hitDamage`, `hitRate` | 1, 2.4 | multiplies the damage of the thing in the hand, hits per second | 0.5 to 3, 1.5 to 4 |
| `fallDamage` | 6 | damage per metre a second above a safe fall. 0 is none | 0 to 12 |
| `animals`, `nightCreatures`, `caveCreatures` | 8, 4, 3 | how many live near the player at one time | 0 to 14, 0 to 8, 0 to 6 |
| `nightGrowth` | 0.8 | more creatures with every night, never more than 10 | 0 to 1.5 |
| `creaturePower`, `powerGrowth` | 0.8, 0.12 | multiplies health and damage of creatures, added every day | 0.4 to 2, 0 to 0.3 |
| `beastHealth`, `beastHide` | 1500, 0.12 | health of the beast, share of a hit that goes through while a beacon is cold. 1500 is a fight of one to two minutes with an iron sword | 600 to 3200, 0.05 to 1 |
| `beaconHealth` | 15 | more health with every beacon | 0 to 40 |
| `beaconCost` | 1 | multiplies all needs of the beacons | 0.4 to 2 |
| `forestStone`, `forestCoal`, `desertCopper`, `desertCoal`, `snowIron`, `snowCopper`, `peakGold`, `peakOpal` | 10, 4, 8, 6, 8, 6, 6, 4 | what the beacons take | 2 to 30 |
| `cropSeconds`, `wolfDamage` | 48, 9 | time to ripe wheat, bite damage | 6 to 180, 3 to 15 |
| `appleChance`, `wheatChance` | 0.1, 0.16 | food from leaves and high grass | 0 to 0.5 |
| `duelSeats`, `rivalSkill` | 6, 0.62 | against each other: computers fill up to so many, and how well they fight | 2 to 8, 0.2 to 1 |
| `aloneMatch`, `matchMinutes` | 0, 6 | 1: somebody alone plays the match of hearts against computers, so many minutes | 0 or 1, 3 to 12 |
| `crewPeace` | 0 | 1: friends build in peace, no creatures and no points | 0 or 1 |

Points are in `POINTS` in `points.js`. A run that lights all beacons and beats the beast on the third day is worth about 29,000. Keep the scoring limits. The survival budget checks elapsed time and the run multiplier. The limits must hold for a perfect player with the easiest dials, times 1.9 for the best tier and score item: a win in two minutes for `maxPerSecond`, twelve long nights of fighting for `maxPerRun`.

## Dials and moments

The creator turns the dials in `manifest.json` without a build, and makes rules that wait for its moments. Keep their keys, keep each one read or called in the code, and add new ones for what you add.

- `hero.js`: digging: `wood`, `ore`, `gold`, `opal`; the other hand: `build`; health under a quarter: `low-health`
- `points.js`: first time a thing is made: `made`, `iron-pick`
- `main.js`: `light()`: `beacon`, `all-beacons`; `open()`: `chest`; coming near one of `PLACES`: `place`
- `quest.js`: the first time under the ground: `cave`
- `nights.js`: `night`, `morning` (only up to the last night), `creature` (only kinds that fight, not the wolf's kills), `beast`, `beast-beaten`
- `duel.js`: `heart`, `rival`

"Build in peace" is a `casual` mode: nothing counts there, and its world is saved for the player. No points, no moments, no rule of the creator, no time limit, no item used up.

**Light and weather.** The creator can pick a light. Then it stands still while the clock goes on: `sky.late` says that the clock has night, `sky.still` is the light that was picked or null, and `sky.night` is what counts for creatures. Always night means creatures all the time, always day means none above the ground, and the beast still comes after the last day. A rule that changes the time moves the clock itself, so its night is a real one. Use `sky.late` for everything that counts nights and `sky.night` for everything that needs darkness.

## My world

A solo casual title button. Like peace it has no points, ranked entry, creator rules or consumables. One `ctx.save` call holds two strings in `keep` because the engine resets `start` for all casual buttons. Only My world reads the survival string. Never read either string in a ranked run or a room.

`world.pack()` stores changed blocks and their states. The survival record adds occupied slots and wear, the player, clock, beacon and warden flags, unfinished crops, loose items, the flock, wolf bond and finale. Normal wandering enemies and shots do not persist. After death return at camp with the bag. Finish the last fight or survive the last night to end the run. On reopening, the island stays available for building and surviving. Both worlds together must fit in 32 KiB, and each has its share (`SHARE` in `land.js`): 18,000 characters for peace, the rest for My world. An older save that is larger keeps loading and may stay as large as it is. When the land of My world is full, the bag, health, clock and place are still saved with the last land that fitted. A save from another island or one that cannot be read is never written over by itself: `land.ask()` lets the player begin a new world in its place or keep it.

## On the water

Make a boat from five planks. Hold it at the surface of the lake or sea and press E or Use. Move to row. Jump, reach land or use it again to pack it. It stays in the bag. Teammates see the hull and oars. Block light drives the warm torch pools and cool cave shadows. The ripples, glints and flame flicker are visual only.

## Food and friends

Take seeds and meat from the camp chest. Tall grass drops seeds too. Use seeds on grass, dirt or farmland and use ripe wheat to gather two wheat and two seeds. Up to 96 plants grow at once. Digging early gets a seed back. Use meat on the glowing campfire or make another one with coal and three cobble.

Hold meat near the gray wolf and use it to make a friend. The wolf follows whoever tamed it, also below the ground, and fights nearby enemies. It helps against the beast only while somebody hits that himself, and never bites it last. When they have bitten it enough it lies down for 40 seconds, and after a death it is back in 30. A kill of the wolf leaves loot and earns nothing: no points, no tally, no `creature`. A guard it kills stays away. Without meat in the hand the wolf takes no key, and no sword or arrow finds it. Feed a pair within eight blocks two wheat (woollies or longears), two apples (rootlings) or two seeds (cluckers). Young animals grow for 50 seconds. Animals need a rest between births, and with 12 in the flock there are no more. Fed and born animals are the flock: far from everybody they are only a line in a list, and they come back when somebody is near. `animals.flock()` gives that list for a save, `animals.takeFlock(list)` takes it back in `startRun`. The team shares the wolf, fields and animals: the host decides, and whoever hears no answer has his food back. Set `animals` to 0 to start without animals.

## Villages

Reedbank and Clay Hill each have two houses and a striped stall. Face a person and press E or Use. At the trader hold two wheat for twelve arrows or four gold for iron armor. If the game has a shop, hold an opal to open it. The opal stays in the bag. Patrols use the shared sky clock. The homes also stand in peace, without their residents.

## Equipment

Use a workbench to make a bow from four sticks and wool. Two sticks and one cobble make eight arrows anywhere. Hold Dig to fire and aim above distant targets. Each arrow stops on the first wall or creature. The strongest coat in the bag is worn automatically. Leather, iron and gold block 18%, 32% and 46% of damage. Press V to see the helmet and vest. These recipes are for survival and team play. Hearts keeps its own equipment.

## Below the beacons

Look for the lit ladder arch nine blocks east or west of each of the first three beacons. Let go to descend, hold Jump to climb. Step off bright floor tiles before they fire. Back away from Briar Bell, dodge the fan of Kiln Eye, and keep moving against Glass Chime. They drop gold and opal. The far arches lead to a geode under camp and the old mine. Only Old Mossback ends the hunt.

## With other people

Up to 6 play on one island together (`team`): the same land, beacons, chests, creatures and beast for all. Up to 8 play the match of hearts against each other (`last`): every side protects a heart on its own land, digs for ore, builds around it, and breaks the hearts of the others when the walls of light fall. `aloneMatch` 1 gives that to somebody alone, against computers. Read the guide blocks-together before you change this, or add a block that does something, a creature or a goal: others have to be told.

## Coin effects the code reads

| Key | Where | What it does |
|---|---|---|
| `damage` | `hero.js` | multiplies every hit and also how fast blocks break. A boost from a rule does both too |
| `speed` | `hero.js` | multiplies all movement |
| `health` | `hero.js` | adds points to the starting health |
| `skin` | `hero.js` | value 1 to 6 picks a body from `LOOKS` and the sleeve of the first person arm |
| `gold` (tier unlock) | `hero.js` | golden sleeve and suit |
| `lives`, `score` | the engine | spare lives, score multiplier for one run |

Any other key does nothing until you read it with `ctx.coin.effect(key)` (multiplies, 1 when not owned), `ctx.coin.bonus(key)` (adds, 0 when not owned) or `ctx.coin.unlocked(key)`. Good ideas: `luck` for `appleChance`, a start bag `ctx.coin.bonus('torches')` in `inventory(ctx, { start })`. Never put a material of a beacon behind the coin: everybody must be able to finish.

## How it works

- `world` has cells with whole numbers, the rest of the game has metres. `world.cellAt(p)` and `world.center(x, y, z)` go from one to the other.
- `land.open(mode)` puts the world in place at the start of a run. A run for points always gets the untouched island. What somebody built in peace is saved with `ctx.save` as one text: `land.keep('peace', world.pack())` runs whenever the game is saved, and it is there again next time, also on another day.
- `quest.js` looks at the bag three times a second and picks one step: wood, pick, stone, better pick, what the next beacon needs, go there, light it. It finds the nearest tree or ore by itself, so a new need in `LANDS` gets its hint and its marker without more code, as long as an ore or a block of that name exists. `FROM` in `quest.js` says which ore gives which thing.
- F (Make on a phone) makes the first thing of `wanted()` in `make.js` that can be made, with planks and sticks on the way.
- Animals, the flock and the wolf never take the place of a creature. At most 12 of the night (`NIGHT`), 6 of the caves (`CAVE`) and 12 animals (`STOCK`, or `animals` when that is more) live at one time, also with six people.
- A guard of a hall gives 250 points once in a run and counts under Beaten.
- Light keeps night creatures away: they never appear where a torch shines. Torches in the bag give a little light of their own.
- No blow goes through a wall, neither of a creature nor of the player. A closed hut is safe from everything but the beast, which breaks it.
- Stone and ore need a pick. With anything else they take three times as long and leave nothing.
- `land.world.hurtBy` holds what hurt the player last. `ENDS` in `hero.js` turns it into the title of the end screen, so give a new creature a line there.
- `hud.toast` with `tone: 'good'` waits in a row at the top right. Every other toast is an answer to the player and comes at once under the middle of the view.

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
export const recipes = [...RECIPES.filter((r) => !NO_USE.test(r.make)), { make: 'ruby_ring', from: { gold: 2, opal: 1 }, at: 'workbench' }]
```

`at` is `workbench`, `furnace` or nothing. Give it points in `POINTS.first`.

**New creature.** `defineBeast` and `defineMind` as shown in the guide, then name it in `opts` in `nights.js` and give it points in `POINTS.beaten`. A kind with `damage: 0` counts as an animal: it earns nothing. `group: 'friend'` is for one that belongs to the player: the herd does not count it and no weapon finds it. An animal with `data.own` is not counted or removed either.

```js
kinds: { night: ['duster', 'trudger', 'springer'] },
```

**Other needs or another land.** A row in `LANDS` plus its two params. The `id` of a new land needs a sign in `SIGNS`, a ground in `SKIN`, points in `POINTS.beacon` and a line `place('plains', '', 0, 0, [1, 2, 1, 3])` in `land.js`. Without the name of a place it stands on open ground of the biome with that id: `plains`, `forest`, `desert`, `snow`, `mountain`, `beach` or `lake`.

**Other goal.** End a run with `ctx.run.end({ title: 'You made it' })`. A peaceful game: set `nightCreatures` and `caveCreatures` to 0, call `ctx.run.end` in `use()` when the last beacon burns, and take `wake()` out of `sky.onNight`.

**Three quick changes of setting.**
1. Space colony: paint `grass`, `dirt`, `sand` and `leaves` again in grey, rust and violet, set `theme.sky`, rename the lands and the things, use the skins `pilot` and `clockwork`.
2. Island survival: `nights` 3, more `animals` and `appleChance`, one land in `LANDS` with a need of planks, call it the signal fire.
3. Peaceful builder: start with the calm mode only. In `startRun` of `main.js` set `mode` to `'calm'` and count `hero.placed` as points. The world stays from run to run then.

**Pack stand.** Free floor is beside the start, and nothing grows there. One line in `setup` in `main.js`, after `createLand`. It shows nothing until the creator has packs in the world.

```js
ctx.spot('packs', { at: land.stand, turn: land.standTurn })
```

## Keep

- `blockWorld` in `setup` with `keep: true`. Making the land takes about a second, so never do it in `startRun`.
- `calm.end()` in `endRun`. It saves what the player built in peace. Never save the world of a run for points: tunnels from yesterday would be a head start.
- One marker and one short list at a time. The top centre of the screen stays free.
- The camp: level ground around the start, a tree and the mine in sight. The first tool has to come within a minute.
- `beacons.near` before anything else that uses E without a block in sight.
- `p.onRevive` in `hero.js`. It clears space after a spare life.
- `bot.js`, `walk.js` and `quest.goal`. Automatic tests play the game with them.
