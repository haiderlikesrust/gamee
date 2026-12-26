# Jeweller's trays (puzzle)

Match three on a tray of 8 by 8 cut stones under one lamp. Every tray is an order on a paper card: points, stones of one kind, ice to clear, rough stones to split, brass keys to bring down. Four, five or a corner make special stones, two of them together make big moves, and what falls in makes chains that pay more with every wave. Thirty trays, then an endless mode. Every move that is left when an order is filled pays, so a quick solution is a good one. A tray gives one to three stars and can be played again for more, but only what is above the best try counts. A run ends when the moves and the spare trays are gone. The next run goes on at the same tray.

Good for: match three, gems, sweets, fruit, tiles, brain games, calm puzzles, anything with a grid and turns. The rules live in one file without any graphics, so other grid games such as merging, sliding or sorting can use the same tray, card and input. Works without changes, so keep it running after every edit.

Guides: board, screens
Engine: sculpt

There is no sky over this table, no time of day, no weather and no health. The manifest says so in `without`, and the site then offers none of it. If you build a window with a sky or somebody with health, take the word out of the list and make it work.

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, theme, controls, scoring limits, `params` | rename, recolour, tune |
| `trays.js` | `TRAYS`, one line per tray, `PICTURES` of ice, rough stones and plates, `ENDLESS`, `movesFor`, `starsAt` | add or change levels |
| `grid.js` | the rules: lines, special stones, falling, keys, shuffle. No drawing, no sound | change the rules |
| `order.js` | what a tray asks for, how much is done, what is missing in words, how much a swap would help | add a goal |
| `round.js` | one tray from the first stone to the last: swaps, waves, points, finale | change the flow of a tray |
| `game.js` | a run: tray after tray, spare trays, moments, shop, sounds, what is saved | change the run, texts, rewards |
| `hands.js` | mouse, finger, keys and gamepad | change how a swap is made |
| `stage.js`, `ripple.js` | moves the stones and shows every event, rings of light | change animation and effects |
| `pieces.js` | models of opals, keys, rough stones and settings | change how those look |
| `cuts.js` | the six shapes, each a list of numbers | change the shape of a stone |
| `gems.js` | the stone shader, `SETS` of colours for the skins | change the colours |
| `card.js`, `ink.js`, `slip.js` | order card, drawing on paper, the sheet with buttons between trays | change what is written |
| `flight.js` | stones that fly to the card when they count | nothing |
| `tray.js`, `bench.js`, `colors.js` | the tray with ice and plates, the room, materials from the theme | change the place |
| `layout.js` | camera, place of the card and of a stand for card packs, for every screen shape | nothing, unless the tray gets another size |
| `versus.js`, `board.js`, `scores.js` | the match with others: its flow, a tray without a picture that every screen counts with, the paper with the points of all | change the match |
| `sounds.js`, `title.js`, `bot.js` | own sounds, title picture, test player | |
| `posters.js` | the coin on boards and flags (`ctx.signs`) | move or add signs |

## Theme

`primary` is the leather of the bench, `secondary` the paper of the cards, `accent` all metal, the plates and the buttons, `ground` the wood of the tray and the cabinet. `sky` tints the cold light from the right, `fog` is the wall in the dark. `colors.js` settles these first: leather, wood and wall are never brighter than one lamp allows, metal keeps half of the brass, loud paper becomes paper again. So a loud theme gives a deep colour and not a toy. For a bright table raise the numbers next to `settle`. Ink and engraving turn light by themselves when the paper or the brass is dark, so take them from `colors.js` and never write a colour for text by hand. The colours of the stones are in `SETS` in `gems.js`: three numbers per stone say how much red, green and blue light gets through. Keep one number near 1 and one near 0, or the stone looks grey.

## Params

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `moveShare` | 1 | moves on every tray, as a share of the number in `trays.js` | 0.8 to 1.6 |
| `firstTray` | 1 | tray a run starts with | 1 to 30 |
| `spareTrays`, `spareMoves` | 1, 5 | spare trays per run, moves each of them gives | 0 to 5, 2 to 12 |
| `mercyMoves`, `mercyTimes` | 2, 3 | extra moves for every time a tray went wrong, and how often they add up | 0 to 5, 1 to 5 |
| `hintSeconds` | 6 | quiet seconds before a good swap is shown | 2 to 30 |
| `pace` | 1 | speed of everything on the tray | 0.6 to 1.8 |
| `fallPull`, `fallTop` | 46, 17 | how fast stones speed up while falling, and their top speed | 25 to 80, 10 to 30 |
| `lampPower` | 1 | brightness of the lamp | 0.5 to 2 |
| `healthPerMove` | 20 | points of the `health` effect that make one extra move | 10 to 50 |
| `gemPoints` | 20 | a line of three pays 3 times this, four 8 times, five 15 times | 10 to 30 |
| `linePoints`, `starPoints`, `opalPoints` | 60, 120, 200 | for making a special stone | 20 to 300 |
| `blastPoints` | 30 | for each stone a special stone takes | 10 to 50 |
| `icePoints`, `roughPoints`, `keyPoints` | 60, 120, 600 | for a layer of ice, a split stone, a key | |
| `maxStep` | 6 | the highest wave multiplier | 2 to 8 |
| `movePoints` | 500 | for each move that is left when the order is filled | 100 to 800 |
| `orderPoints`, `rivalPace` | 5000, 1 | only with others: points for a filled tray, and how fast computers swap | 1000 to 10000, 0.5 to 2 |

The limits in `scoring` fit the highest values in this table with all items, the best tier and a rule that doubles special stones. If you go above them, raise `scoring.maxPerSecond` by the same factor. The marks for the second and third star come from `starsAt` in `trays.js` and follow `moveShare`, `gemPoints`, `blastPoints` and `movePoints`. A played move brings in about 650 points, one that is left about 900: `movePoints`, paid the moment the order is filled, and what its stone takes with it. Keep it in that order, or a slow solution is worth more than a quick one.

## Dials and moments

The creator turns the dials in `manifest.json` without a build, and makes rules that wait for its moments. Keep their keys, keep each one read or called in the code, and add new ones for what you add.

- `game.js`, `report(e)`, straight from the events of the tray: `line-made` (with how many stones), `four-alike`, `star-stone`, `opal-made`, `stones-paired` (two special stones swapped with each other), `chain-reaction` (the fourth wave of one swap), `ice-cleared` (the last layer of a cell), `rough-split`, `key-delivered`
- `game.js`, `won()`: `tray-done` (with its number), `three-stars`, `last-move`, `order-finished` (tray 30). Playing a tray again gives no `tray-done`, and `three-stars` only once per run and tray, so nobody plays an easy tray over and over for a rule
- `game.js`, `out()`: `spare-tray`

Rules work like this here. Points and a higher score are done by the engine. An extra life is one more spare tray. More damage makes special stones pay more and break two layers, more speed makes everything move faster, both from the next swap on.

A rule in words often asks for moves or for special stones. `round.grant(n)` gives moves, `round.charge(n, cut)` turns plain stones into special ones as soon as nothing moves. `cut` is `'row'`, `'col'` or `'star'`.

```js
// game.js, at the end of the constructor. The ids are in the task.
ctx.onRule('two-more-moves', () => { if (this.round?.grant(2)) this.say('Two more moves.') })
ctx.onRule('free-star-stone', () => { this.round?.charge(1, 'star'); this.say('A star stone for you.') })
```

## Coin effects the code reads

| Key | Where | What it does |
|---|---|---|
| `damage` | `round.js`, `grid.js` | what special stones take pays more, and now and then they break two layers at once, in a warmer and wider light. From 1.2 on they always do |
| `speed` | `round.js` | stones move and fall faster |
| `health` | `game.js` | extra moves on every tray, one per `healthPerMove` |
| `skin` | `gems.js` | value 1 to 9 picks one of nine rows of `SETS`, on the tray, the bench and the card |
| `gold` (tier unlock) | `tray.js` | the whole tray is gilded |
| `lives`, `score` | the engine | each life is one more spare tray, score multiplier for one run |

`damage` and `speed` are read at every swap, together with `ctx.run.boost` from a rule. Moves, stones and gold are read when a tray is laid out, so something bought in the shop between two trays counts at once. At the start of a run the card says what a player owns. The stars on the card count points without the multiplier, so they are fair for everybody. The shop button on the sheet after a tray opens the shop of the engine.

Without any of this every tray can be set: a new player sets about two of three trays at the first try, and whoever continues at a tray that went wrong gets more moves there (`mercyMoves`).

## With other people

`rooms` in the manifest lists a match for up to 8. All get the same tray and the same stones after it, each on a board of his own, and the most points win when the time is up. There are no spare trays and no moves to run out of: a filled order pays `orderPoints` and the next tray comes at once. `main.js` and `game.js` ask `ctx.room.together` and hand over to `Match` in `versus.js`. Alone nothing changes.

- Only swaps travel, as `[number, cells, second]`. `Board` in `board.js` plays them again with the rules of `grid.js`, so every screen counts the same points for everybody, and nobody is believed about himself. `room.count` tells the engine these points.
- So whatever changes points belongs into `grid.js`, `order.js` or `Board.play`, never only into `round.js`. What a round pays and what a board pays have to be the same: `tests/room-puzzle.test.ts` compares them.
- `deal(seed, n, params)` in `board.js` makes tray n for everybody. `BOOK` there says which lines of `trays.js` a match can draw, harder ones later. Put the number of a new line in it. Trays with keys stay out, because where a key falls is luck.
- The others are felt and never in the way: a swap above `BIG` points sends a wave of light from their line on the paper, with a sound and the points. Keep it to light. Nothing may cover the tray or stop a hand.
- Without a connection the tray waits after `LOST` seconds. What was swapped in the dark would count for nobody.
- `match` in the manifest says what the creator can shape: free for all, or sides of up to 4 whose points count together. `room.count` and `seat.side` are enough for that.
- Computers fill the table up to four. `KINDS` in `versus.js` makes them differ, so there is one to beat and one to chase: somebody who swaps every three to four seconds comes in between them. Measure that again when you change it.
- Coin effects and rules do not change a match, only the look of the stones does.

## How a swap works

1. `hands.js` calls `round.swap(a, b)`. Cells are numbers from 0 to 63, row by row, row 0 is far away.
2. `grid.wave()` changes the grid and returns events with a time: `line`, `blast`, `hit`, `make`, `ice`, `split`, `turn`.
3. `stage.play(events)` shows them. At that moment `round.heard` pays the points and counts the order, and `game.heard` plays the sound.
4. When nothing moves, `grid.fall()` fills the tray and the next wave starts with a higher `step`. When no wave comes, `round.settle` decides: keys, finished, out of moves, shuffle, or the next swap.

## Safe ways to extend

**New tray.** Add a line to `TRAYS`. Goals can be combined. Eight rows of your own work in place of the name of a picture.

```js
{ name: 'Lucky bend', moves: 26, shapes: 5, goal: { keys: 1, gems: { ruby: 15 } }, plates: '......../......../11....11/......../......../11....11/......../........', note: 'The way down gets narrow.' },
```

`shapes` 4 is easy and makes long chains, 5 is normal, 6 is hard. A good player needs about half of the moves. Never close a whole row with plates. Ice in corners and at the rim takes about twice as many moves as ice in the middle. Leave out `stars` unless players get one star or three stars nearly every time. A new line in the middle of the list moves all later trays by one, and the tagline in `manifest.json` names the number of trays.

**Another theme.** Other stones: change the outlines in `cuts.js`, `SETS` in `gems.js` and the names in `GEMS` in `order.js`, which the goals use. For sweets, fruit or tiles, which are not cut stone, change `Pieces` in `pieces.js`:

```js
// top, one drawing for every shape. Six of them.
const FRUIT = [
  (s) => s.ball(0.38, { color: '#c2382c' }).cylinder(0.03, 0.02, 0.16, { at: [0, 0.4, 0], color: '#5a3b22' }),
  (s) => s.ball([0.28, 0.3, 0.42], { color: '#e3b23c' }),
  // ...
]
// in the constructor
this.fruit = FRUIT.map((draw) => ctx.copies(draw, { max: 90 }))
// first line of show(p, at)
if (p.kind === 'gem') return { copy: this.fruit[p.shape].add({ at }), ring: this.ring(p, at) }
// first line of light(copy, p, glow)
if (p.kind === 'gem') return void copy.color.setScalar(1 + glow)
```

Draw each one 0.85 wide with its middle at height 0. The card draws its own small pictures, in `picture()` in `ink.js`. The loose stones on the bench come from `tools()` in `bench.js`.

**New goal.** Five small additions. This one asks for star stones.

```js
// trays.js, in the line of a tray
goal: { starstones: 3 }
// order.js, WORDS: one and many, for the sheet that says what was missing
starstones: ['star stone', 'star stones'],
// order.js, constructor
if (g.starstones) this.lines.push({ kind: 'starstones', need: g.starstones, have: 0 })
// order.js, one(e)
if (e.type === 'make' && e.cut === 'star') return this.add('starstones', 1)
// order.js, worth(), in the loop over the events, so that the hint and the bot go for it
if (e.type === 'make' && e.cut === 'star' && this.open('starstones')) sum += 25
// ink.js, picture(), before the last else: what the card shows, 0.9 big around 0, 0
} else if (what === 'starstones') { star(g, 0, 0, 0.44, '#f7e3b0', '#5a3d10')
```

**New special stone.** Name its `cut` in `Grid.lines`, say what it takes in `blast` inside `Grid.wave`, draw its light in `Stage.blast`, its mark in `BANDS` and the shader in `gems.js`, its setting in `Pieces.ring`.

**Help that can be used up**, such as a hammer from the shop. A run is `game`, a tray is `game.round`.

```js
// game.js, start()
ctx.input.bind('special', { touch: 'Hammer' })
// game.js, update(), after this.hands.update(dt, round)
const tool = this.ctx.coin.consumables('hammer')[0], cell = this.hands.held
if (tool && cell >= 0 && round.ready && this.ctx.input.pressed('special') && this.ctx.coin.use(tool.id)) { this.hands.reset(); round.wave([cell]) }
```

**Another button on the sheet.** `slip.ask` takes up to three buttons, `{ label, small, act }`. The first one is the largest.

**Card packs.** Only when the task asks for them. The menu and the shop show their places by themselves. The bench has a free spot for a stand on every screen shape, `layout.stand`. A quiet second for an offer is when a tray is set.

```js
// manifest.json
"packs": [{ "id": "counter", "place": "world", "title": "Card stand", "line": "" }, { "id": "tray-gift", "place": "moment", "title": "Card packs", "line": "" }],
// game.js, last line of arrange(), so that the stand moves along when a phone is turned
this.ctx.spot('counter', this.layout.stand).object.rotation.x = -0.7
// game.js, won(), before this.slip.ask
ctx.offerPack('tray-gift')
```

**Saving.** `this.save` in `game.js` is the only thing that outlives a run, see `ctx.save`. The tray reached and the failed tries are in `start`: "Continue" goes on there, and a run that counts begins at `firstTray`. The stars are in `keep`.

## Keep

- `Round.pay`. A tray that is played again only brings in points above the best try. Without that one easy tray could be played for ever.
- Swaps that come too early are kept in `round.wish`. A swap that does not fit costs nothing and shows why.
- `grid.js` free of graphics. The hint and the bot try swaps on a copy of it.
- Outlines that differ. Players who do not see colours well need the six shapes.
- `Grid.shuffle` and the check in `Round.settle`. They make sure that there is always a swap.
- `v.shown` in `stage.js`. The grid is a whole wave ahead of the picture, so draw a stone from what it was, not from `piece`.
- `power()` and `pace()` of a round as functions. A rule changes them in the middle of a tray.
- `CALM`, `CALM_FINALE` and `HURRY` in `round.js`. Without them a lucky chain on a tray of four shapes goes on for half a minute.
- `ctx.rng` for everything that is dealt. `Math.random` only for looks.
- The free strip at the top centre of the screen, and the solver in `layout.js`. It fits every screen from a small phone to an ultrawide one.
- `bot()` in `main.js`. Automatic tests play the game with it.
