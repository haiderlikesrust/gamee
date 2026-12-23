# Valley defence (towers)

Tower defence in a mountain valley. Empty suits of armour come out of a barrow, cross a bridge and take one of two winding roads to the gate of a town. The player puts six kinds of post on the grass, each with two branches of three steps, drops a rockfall, blows a horn and calls the next wave early for more supplies. A boss leads every eighth wave. After wave 25 the valley is safe, or the player goes on without an end.

Good for: tower defence, castle or base defence, hold the line, lane defence with a fork, siege, garden or colony against swarms, anything where the player builds and an army walks. Works without changes, so keep it running after every edit.

Guides: board, movers, screens, models

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, theme, controls, scoring limits, `params` | rename, recolour, tune |
| `main.js` | sky and light, the state `g`, money, the course of a run, what the coin does | change rules, points, the end |
| `towers.js` | `TOWERS`: every number and every word of the posts and their branches | tune, rename, add a post |
| `tower-looks.js` | `TOWER_LOOKS`: the models of the posts, banners, trim, `SKINS` | change how posts look |
| `fight.js` | `FIRE`: what each kind of post does, `Shots`: what flies through the air, burning ground | change or add an attack |
| `posts.js` | building, improving, selling, drums, models that turn | nothing for most games |
| `foes.js` | `FOES`: numbers of the army, `Army`: armour, healing, bosses | tune, add a foe |
| `foe-looks.js` | the models of the army | change who marches |
| `waves.js` | one line per wave, waves after the last one, the countdown | change who comes when |
| `powers.js` | rockfall and horn | change or add a power |
| `gifts.js` | the three cards after every fifth wave | add a card |
| `panel.js` | the bar, taps, signs in the valley, the first lesson | change what the player reads |
| `map.js` | roads, stream, gate, the shape of the land, where posts can stand, `FIRST_X`: near which x the first hint is | draw another valley |
| `scenery.js` | wall, gatehouse with two doors, town, bridge, barrow, wagon, watch posts. `knock`, `fall` and `mend` move the doors | change the place |
| `ground.js`, `plants.js`, `photo.js` | land with grass, road and rock, trees, grass, stones, photographs behind the surface names | change the season |
| `tone.js` | how the theme moves the colours of the valley, `ink` for pictures on the bar | nothing |
| `sounds.js` | sounds made for this game | add one with `audio.define` |
| `rings.js`, `spots.js` | circle that shows a reach, how good a place is | nothing |
| `title.js` | the fight behind the title, and the last second and a half of a run | choose other posts for the picture |
| `bot.js` | plays the game in automatic tests | teach it a new post |

## Theme

`accent` is the button for the next wave and the first hint. `sky`, `fog` and `time` change the sky and the light, `ground` changes grass, bushes and trees: a blue grey ground at night is a cold pass, an ochre ground by day a dry one. The valley was coloured for its photographs with the theme it came with, and `tone.js` moves it as far as the new theme is from that one, so small steps are safe and strong colours stay muted. `primary` and `secondary` colour the pages around the game. Road, rock and earth keep their colours: the last lines of `makeGround` in `ground.js`. Keep foes lighter than the road, or they are lost from above.

## Params

Change them in `manifest.json`. They are read at the start of a run or while it goes on, nothing else needs an edit.

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `supplies` | 240 | supplies at the start, enough for three posts | 150 to 500 |
| `gateHealth` | 100 | what the gate stands. A husk takes 5, a shield 9, a boss 50 to 75 | 60 to 200 |
| `firstWave`, `wavePause` | 10, 11 | seconds before the first wave and between two | 6 to 15, 5 to 25 |
| `waves` | 25 | waves until the valley is safe. Beyond 25 they are made up | 8 to 40 |
| `foeHealth`, `foeSpeed`, `foeNumber` | 1, 1, 1 | multiply the whole army | 0.6 to 1.8, 0.7 to 1.4, 0.6 to 1.6 |
| `healthGrowth` | 0.15 | health added per wave, on top of the wave before. The main dial for difficulty | 0.12 to 0.2 |
| `killSupplies` | 1 | multiplies what a foe leaves behind | 0.6 to 1.5 |
| `waveSupplies` | 34 | paid for a held wave, plus 4 for each wave so far | 20 to 70 |
| `earlyBonus` | 4 | supplies for every second saved by calling early | 2 to 7 |
| `towerPrice`, `towerDamage`, `towerReach` | 1, 1, 1 | multiply all posts at once | 0.7 to 1.5, 0.6 to 2, 0.8 to 1.3 |
| `sellShare` | 0.7 | share of the price that comes back later in the run | 0.4 to 1 |
| `fullRefundWaves` | 5 | until this wave is over a post gives back its full price | 3 to 10 |
| `rockfallWait`, `rockfallDamage` | 34, 210 | seconds until ready, damage in the middle at wave 1. It grows with the army | 15 to 60, 100 to 400 |
| `hornWait`, `hornSeconds` | 48, 7 | seconds until ready, seconds that posts work twice as fast | 25 to 80, 4 to 12 |
| `giftEvery` | 5 | a choice of three gifts after every n-th wave | 3 to 8 |
| `fastest` | 3 | highest step of the fast forward button | 1 to 4 |
| `endless` | true | after the last wave the player may go on | true or false |

The limits in `scoring` were measured. A good run to wave 25 makes 24,000 points in twenty minutes, 33,000 with items. Sixty finished posts from the first second, all items, the score item, fastest pace and every wave called early make 109,000 points in fifteen minutes, 121 a second on average and 490 a second in the best nine seconds. If you raise points, `foeNumber` or `fastest`, raise both limits by the same factor.

The engine carries 300 foes of one kind. `CROWD` and `FULL` in `waves.js` hold the next wave back long before that, so keep `army.count` in the way of anything that sends many foes at once.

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

What is bought while a run is paused counts at once, because `dress` runs on `coin.on('change')`. Between waves the merchant's wagon beside the gate opens the shop. Supplies are the money of a run and are never sold for the coin.

## Safe ways to extend

**New wave or other order.** One line in `W` in `waves.js`: kind, how many, seconds between two, road, seconds after the horn. The sign at the bridge and the bot read it by themselves.

```js
[['shield', 6, 1.8, 'upper', 0], ['kite', 8, 0.9, 'both', 4]],
```

**New foe.** A look in `foe-looks.js`, its numbers in `FOES`, its name in `CROWDS` so it is ready before the first wave, and a line in `NEWS` in `main.js` that says what helps against it. `armour`, `heals`, `splits`, `calls`, `silences`, `air` and `boss` work for any foe. Do not use the names `grunt, runner, brute, beetle, flyer`: the engine has its own.

```js
// foe-looks.js
look('digger', { height: 1.7, colors: { main: '#8f8a7c', glow: '#ffd98a' } }, (k) => { const { C } = k; k.torso(C.cloth).arms({ sleeve: C.cloth, glove: DARK }).legs(C.cloth).boots(DARK); plates(k, C.main); helmet(k, C.main) })
// foes.js, in FOES, and 'digger' in CROWDS
digger: { name: 'Digger', icon: 'pickaxe', health: 60, speed: 1.9, armour: 3, supplies: 7, points: 15, leak: 6, scale: 1.4 },
```

**New branch step or other numbers.** `TOWERS` in `towers.js`. A step names only what changes. The text before paying is written from the numbers.

**New post.** An entry in `TOWERS`, a model with `base`, `a` and `b` in `TOWER_LOOKS`, a function with the same `id` in `FIRE`. `first(posts, t, army)` gives the foe closest to the gate, `army.strike(w, damage, { pierce })` does the damage.

```js
// fight.js, in FIRE
mortar(posts, t, army) {
  const w = first(posts, t, army, { least: 3 }); if (!w || t.cool > 0) return
  t.cool = t.v.every
  posts.shots.throw('stone', posts.mouth(t), w, 1.2, 6, (at) => { splash(army, at, t.v); posts.ctx.fx.explosion(at, { size: 1 }) })
},
```

**New gift.** One entry in `GIFTS` with `use(g)`. Gifts are free and picked from three.

```js
{ name: 'Sharp eyes', text: 'Every post reaches 10% farther.', icon: 'eye', use: (g) => (g.posts.gifts.reach *= 1.1) },
```

**Another valley.** Change `HEAD`, the two roads and `TAIL` in `map.js`. Land, road picture, stones, plants, free cells, hints and the bot follow. Keep the first two points and the last one, or move the bridge, the barrow and the gate in `scenery.js` too. For one road give `upper` and `lower` the same points.

**Another world.** Swap `foe-looks.js`, `tower-looks.js` and `scenery.js`, then the words in `towers.js`, `foes.js` and `gifts.js`. The rules can stay.

## Keep

- The first wave within 15 seconds, the first hint, and the full price back until `fullRefundWaves`. They make the first minutes easy to read and mistakes cheap.
- What a post does, its reach and what it is good against stay visible before paying.
- `army.strike` for every hit, or armour and frost stop working. `army.wear` for damage every step.
- Models in `setup`. A model made during a wave stops the picture for a moment.
- 96 by 32 pixels free at the top centre of the screen. That is why waves are a number at the left and bosses carry their own bar.
- The army money is called supplies, never the name of the coin.
