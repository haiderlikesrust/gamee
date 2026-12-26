# Valley defence (towers)

Tower defence in a mountain valley. Empty suits of armour come out of a barrow, cross a bridge and take one of two winding roads to the gate of a town. The player puts six kinds of tower on the grass (the files call them posts), each with two branches of three steps, drops a rockfall, blows a horn and calls the next wave early for more supplies. A boss leads every eighth wave. After wave 25 the valley is safe, or the player goes on without an end.

Good for: tower defence, castle or base defence, hold the line, lane defence with a fork, siege, garden or colony against swarms, anything where the player builds and an army walks. Works without changes, so keep it running after every edit.

Guides: board, movers, screens, models
Engine: world-pieces, sculpt, bodies

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, theme, controls, scoring limits, `params` | rename, recolour, tune |
| `main.js` | sky and light, the view, the state `g`, money, the course of a run, moments | change rules, points, the end |
| `towers.js` | `TOWERS`: every number and every word of the towers and their branches | tune, rename, add a tower |
| `tower-looks.js` | `TOWER_LOOKS`: the models of the posts, banners, trim, `SKINS` | change how posts look |
| `fight.js` | `FIRE`: what each kind of post does, `Shots`: what flies through the air, burning ground | change or add an attack |
| `posts.js` | building, improving, selling, drums, models that turn | nothing for most games |
| `foes.js` | `FOES`: numbers of the army, `Army`: armour, healing, bosses | tune, add a foe |
| `foe-looks.js` | the models of the army | change who marches |
| `waves.js` | the groups of every wave, waves after the last one, the countdown | change who comes when |
| `powers.js` | rockfall and horn | change or add a power |
| `gifts.js` | the three cards after every fifth wave | add a card |
| `crew.js` | playing with others: a camp for each person, the orders that travel, the valley for somebody who comes late | add an order |
| `panel.js` | the bar, taps, signs in the valley, the first lesson | change what the player reads |
| `map.js` | roads, stream, gate, the shape of the land, where posts can stand, `standAt`: a free place for a card stand, `FIRST_X`: near which x the first hint is | draw another valley |
| `scenery.js` | wall, gatehouse with two doors, town, bridge, barrow, wagon, watch posts. `knock`, `fall` and `mend` move the doors | change the place |
| `ground.js`, `plants.js`, `photo.js` | land with grass, road and rock, trees, grass, stones, photographs behind the surface names | change the season |
| `weather.js` | rain, snow and embers over the valley, `LYING`: how wet or white the ground is | change the weather |
| `tone.js` | how the theme moves the colours of the valley, `ink` for pictures on the bar | nothing |
| `sounds.js` | sounds made for this game | add one with `audio.define` |
| `rings.js`, `spots.js` | circle that shows a reach, how good a place is | nothing |
| `title.js` | the fight behind the title, and the last second and a half of a run | choose other posts for the picture |
| `bot.js` | plays the game in automatic tests | teach it a new post |
| `posters.js` | the coin on boards and flags (`ctx.signs`) | move or add signs |

## Theme

`accent` is the button for the next wave and the first hint. `sky`, `fog` and `time` change the sky and the light, `ground` changes grass, bushes and trees: a blue grey ground at night is a cold pass, an ochre ground by day a dry one. The valley was coloured for its photographs with the theme it came with, and `tone.js` moves it as far as the new theme is from that one, so small steps are safe and strong colours stay muted. `primary` and `secondary` colour the pages around the game. Road, rock and earth keep their colours: the last lines of `makeGround` in `ground.js`. Keep foes lighter than the road, or they are lost from above.

`time` and `weather` are real here, also when a rule of the creator changes them in the middle of a run: `light()` in `main.js` runs each time. Rain makes the ground dark, snow lies on grass and trees after a few seconds.

## Params

Change them in `manifest.json`. They are read at the start of a run or while it goes on, nothing else needs an edit.

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `supplies` | 240 | supplies at the start, enough for three posts | 140 to 600 |
| `gateHealth` | 100 | what the gate stands. A husk takes 5, a shield 9, a boss 50 to 75 | 40 to 300 |
| `firstWave`, `wavePause` | 7, 9 | seconds before the first wave and between two | 6 to 15, 4 to 30 |
| `waves` | 25 | waves until the valley is safe. Beyond 25 they are made up | 5 to 40 |
| `foeHealth`, `foeSpeed`, `foeNumber` | 1, 1, 1 | multiply the whole army | 0.5 to 2, 0.6 to 1.5, 0.5 to 1.6 |
| `healthGrowth` | 0.15 | health added per wave, on top of the wave before. The main dial for difficulty | 0.12 to 0.2 |
| `killSupplies` | 1 | multiplies what a foe leaves behind | 0.5 to 2 |
| `waveSupplies` | 48 | paid for a held wave, plus 4 for each wave so far. With `killSupplies` it decides how often there is something to buy, now about three times a minute | 30 to 80 |
| `earlyBonus` | 4 | supplies for every second saved by calling early | 2 to 7 |
| `towerPrice`, `towerDamage`, `towerReach` | 1, 1, 1 | multiply all posts at once | 0.7 to 1.5, 0.6 to 2, 0.8 to 1.4 |
| `sellShare` | 0.7 | share of the price that comes back later in the run | 0.4 to 1 |
| `fullRefundWaves` | 5 | until this wave is over a post gives back its full price | 3 to 10 |
| `rockfallWait`, `rockfallDamage` | 34, 210 | seconds until ready, damage in the middle at wave 1. It grows with the army | 10 to 60, 100 to 400 |
| `hornWait`, `hornSeconds` | 48, 7 | seconds until ready, seconds that posts work twice as fast | 25 to 80, 4 to 20 |
| `giftEvery` | 5 | a choice of three gifts after every n-th wave | 3 to 8 |
| `fastest` | 3 | highest step of the fast forward button | 1 to 4 |
| `endless` | true | after the last wave the player may go on | true or false |

The limits in `scoring` were measured. A won run of 25 waves makes about 25,000 points. The widest one, with every dial at its richest, 46 finished posts from the first second, fastest pace and every wave called early, makes 75,000 points in the 6 minutes to wave 40 (206 a second) and about 110,000 if it holds on until the road wins. The highest tier with a score item is worth 4.5 times that, and the limits hold it. If you raise points, `foeNumber` or `fastest`, raise both limits by the same factor.

Simulated players set the difficulty: newcomers who build at random fall in waves 5 to 9 after three to seven minutes, careful ones hold about 24 waves, and about half of those win without a single item. Change `healthGrowth` in steps of 0.01.

The engine carries 300 foes of one kind. `CROWD` and `FULL` in `waves.js` hold the next wave back long before that, so keep `army.count` in the way of anything that sends many foes at once.

## Dials and moments

The creator turns the dials in `manifest.json` without a build, and makes rules that wait for its moments. Keep their keys, keep each one read or called in the code, and add new ones for what you add.

- `main.js`: `waveStarts`: `wave-comes`, `boss-comes`; `waveCleared`: `wave-beaten`, `clean-wave`, `gift-taken`; `early`: `called-early`; `fell`: `foe-beaten`, `kite-down`, `boss-beaten`; `build`, `improve`, `sell`: `tower-built`, `tower-upgraded`, `tower-full`, `tower-sold`; `leak`: `gate-hit`, `gate-low`, `spare-gate`; `win`: `won`
- `powers.js`: `rocks-fall`, `rocks-hit`, `horn-blown`

A tower that is taken down gives its price back, so building it again is no new moment: `most` and `grown` in a camp (`campOf` in `posts.js`) remember the most towers and steps that ever stood.

What a rule gives, the game carries out like this. Health goes to the gate, never to one that has fallen (`repair`). More damage counts for every hit, also for fire and mist (`wear` in `foes.js`), more speed for every tower (`step` in `posts.js`). A spare life is a spare gate.

## Playing together

Up to four people hold one valley (`rooms` in `manifest.json`). Each has his own supplies, gifts, rockfall, horn and colour, and a tower belongs to whoever built it. The others see his name on it, and give him 50 supplies by pressing on it. A foe pays everybody a share. More people bring a larger, tougher army: `CREW` in `foes.js`. More than half have to call the next wave. There is no fast forward and no "hold on" after the last wave. When somebody leaves, his towers stay, and whoever improves one takes it over. Somebody who comes late gets 85% of what everybody has got so far, less what his seat had already (`joined` in `crew.js`). Whoever does nothing for 90 seconds, or for his first 25, does not count and gets no points until he moves again (`rest` in `crew.js`). To play only alone, make `rooms` an empty list.

**Every screen counts the whole valley itself, step by step, and only orders travel** (`ctx.room.inStep`, see the guide `together`). So the same steps have to come out alike everywhere. This holds for `fight` in `main.js` and everything it calls: `waves.js`, `foes.js`, `posts.js`, `fight.js`, `powers.js`, `fell`, `leak`, `waveCleared`.

- Chance only from `ctx.rng`, the same number of calls for everybody. Time only from `dt`: no `ctx.time.after`, no `ctx.time.now` that decides something.
- Whose supplies, gifts or towers: `by` (a camp), `t.owner` or `army.by`, never "the player". `camp.me` may only decide what is shown or told: a toast, a sound, `ctx.moment`, points.
- Supplies for everybody go through `all(n)` in `main.js`, points through `score(n)`, never `earn` or `ctx.run.add`.
- What a player does is an order: `g.crew.order('build', [id, c, r])`, carried out in `actions` in `crew.js` with `c` as his camp. Check every number there, a browser can send anything.
- A new number that lasts longer than a step and changes the fight has to stand in `save` and `load` in `crew.js`, at the same place.

A new wave, foe, tower, branch or gift works together if it follows the first two points. A new power needs an order beside `rock` and `horn`.

## Coin effects the code reads

| Key | Where | What it does |
|---|---|---|
| `damage` | `posts.js`, `preview` | multiplies the damage of every post |
| `speed` | `posts.js`, `preview` | every post works faster |
| `health` | `main.js`, `startRun` | adds points to the gate |
| `skin` | `posts.js`, `dress` | value 1 to 9 picks the colour of all banners from `SKINS`, also on the gate |
| `gold` (tier unlock) | `posts.js`, `dress` | gold bands around the posts |
| `lives` | `main.js`, `leak` | a spare gate goes up and the army is thrown back |
| `score` | the engine | score multiplier for one run |

What is bought while a run is paused counts at once, because `dress` runs on `coin.on('change')`. Between waves the merchant's wagon beside the gate opens the shop with `hud.openShop()`. Supplies are the money of a run and are never sold for the coin.

## Safe ways to extend

**New wave or other order.** One entry in `WAVES` in `waves.js`, a list of groups like `{ kind: 'husk', many: 9, every: 1.25, road: 'upper', after: 0 }`. The file says what each word means. The sign at the bridge and the bot read it by themselves.

```js
[['shield', 6, 1.8, 'upper', 0], ['kite', 8, 0.9, 'both', 4]],
```

**New foe.** A look in `foe-looks.js`, its numbers in `FOES`, its name in `CROWDS` so it is ready before the first wave, and a line in `NEWS` in `main.js` that says what helps against it. `armour`, `heals`, `splits`, `calls`, `silences`, `air` and `boss` work for any foe. Do not use the names `grunt, runner, brute, beetle, flyer`: the engine has its own.

```js
// foe-looks.js
look('digger', { height: 1.7, colors: { main: '#8f8a7c', glow: '#ffd98a' } }, (k) => { const { C } = k; k.torso(C.cloth).arms({ sleeve: C.cloth, glove: DARK }).legs(C.cloth).boots(DARK); plates(k, C.main); helmet(k, C.main) })
// foes.js, in FOES, and 'digger' in CROWDS
digger: { name: 'Digger', icon: 'pickaxe', health: 60, speed: 2.2, armour: 3, supplies: 10, points: 15, leak: 6, scale: 1.4 },
```

**New branch step or other numbers.** `TOWERS` in `towers.js`. A step names only what changes. The text before paying is written from the numbers.

**New tower.** An entry in `TOWERS`, a model with `base`, `a` and `b` in `TOWER_LOOKS`, a function with the same `id` in `FIRE`. The seventh and later ones have a key of their own and make the bar longer, so on a phone it is better to replace one than to add many. `first(posts, t, army)` gives the foe closest to the gate, `army.strike(w, damage, { pierce })` does the damage.

```js
// towers.js, in TOWERS
{
  id: 'mortar', name: 'Mortar', icon: 'bomb', cost: 130, color: '#8f8a84', good: 'far crowds', weak: 'what stands close',
  base: { damage: 44, every: 3, reach: 10, splash: 2.4 },
  a: { name: 'Big kettle', icon: 'fire', text: 'A wider blast', good: 'crowds', cost: [120, 200, 320], steps: [{ splash: 3 }, { splash: 3.4, damage: 80 }, { splash: 3.8, damage: 140 }] },
  b: { name: 'Twin kettle', icon: 'refresh', text: 'Twice as often', good: 'whole waves', cost: [120, 200, 320], steps: [{ every: 1.6 }, { every: 1.5, damage: 76 }, { every: 1.4, damage: 130 }] },
},
// tower-looks.js, above TOWER_LOOKS. pivot: height where the top turns, muzzle: where a shot leaves the top
const kettle = (n) => ({ pivot: 1.1, muzzle: [0, 0.5, 0.3], body: (s) => { footing(s); drumOf(s, 1, 0.7) }, top: (s) => { for (let i = 0; i < n; i++) s.cylinder(0.3, 0.36, 0.8, { at: [(i - (n - 1) / 2) * 0.7, 0.3, 0], rot: [0.5, 0, 0], ...IRON }) } })
// tower-looks.js, in TOWER_LOOKS
mortar: { base: kettle(1), a: kettle(1), b: kettle(2) },
// fight.js, in FIRE
mortar(posts, t, army) {
  const w = first(posts, t, army, { least: 3 }); if (!w || t.cool > 0) return
  t.cool = t.v.every
  posts.shots.throw('stone', posts.mouth(t), w, 1.2, 6, (at) => { splash(army, at, t.v); posts.ctx.fx.explosion(at, { size: 1 }) })
},
```

**New gift.** One entry in `GIFTS` with `use(g)`. Gifts are free and picked from three.

```js
{ name: 'Sharp eyes', text: 'Every tower reaches 10% farther.', icon: 'eye', use: (g) => (g.posts.gifts.reach *= 1.1) },
```

**A card stand.** Only when the task has a pack place in the world. There is a free place beside the gate on every screen shape. Put it there in the last line of `look` in `main.js`, with the id of the task, so it turns with the view:

```js
ctx.spot('packs', standAt(tall))
```

A quiet second for an offer (`moment`) is when a wave is held: `ctx.offerPack(id)` at the end of `waveCleared`, not in a wave with a gift.

**Another valley.** Change `HEAD`, the two roads and `TAIL` in `map.js`. Land, road picture, stones, plants, free cells, hints and the bot follow. Keep the first two points and the last one, or move the bridge, the barrow and the gate in `scenery.js` too. `VALLEY` in `main.js` is the ground the view shows. For one road give `upper` and `lower` the same points.

**Another world.** Swap `foe-looks.js`, `tower-looks.js` and `scenery.js`, then the words in `towers.js`, `foes.js` and `gifts.js`. The rules can stay.

**More to save.** `g.save` in `main.js` is made with `ctx.save`. It holds the most waves held and whether the first lesson was seen. Something that makes a run easier, for example better towers from an earlier day, belongs into `start` and never into `keep`.

## Keep

- The first wave within 15 seconds, the first hint, and the full price back until `fullRefundWaves`. They make the first minutes easy to read and mistakes cheap.
- What a post does, its reach and what it is good against stay visible before paying.
- `army.strike` for every hit, or armour and frost stop working. `army.wear` for damage every step.
- Models in `setup`. A model made during a wave stops the picture for a moment.
- The road free of panels on a phone. Upright, the wave stands in the row above the round buttons and the health of the gate beside the gate, see `layout` in `panel.js`. `margin` in `look` keeps the valley clear of the buttons.
- 96 by 32 pixels free at the top centre of the screen. That is why waves are a number at the left and bosses carry their own bar.
- The army money is called supplies, never the name of the coin.
