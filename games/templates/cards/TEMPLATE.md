# Card duel by lamplight (cards)

A card duel at a heavy oak table in an old inn, by the light of an oil lamp. You choose one of three tempers, get a deck of 20 and play six people, one after the other. Creatures rise from their cards as small carved figures, candles pay for cards and one more is lit every turn. After each win you take one of three cards and may visit the shop. Beating the last rival wins the run, losing a duel without a fresh start ends it.

Good for: card games, deck builders, trading card games, creature and monster duels, wizard duels, turn based battles, board games with a figure per piece, anything where two sides take turns at a table. Works without changes, so keep it running after every edit.

Guides: models
Engine: sculpt, bodies

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, theme, controls, scoring limits, `params` | rename, recolour, tune |
| `cards.js` | all 40 cards, one line of data each | add, change or remove cards |
| `ladder.js` | the six rivals: name, health, deck, own rule, way to play, words, look | change who you meet |
| `decks.js` | starting decks, `DUELS` for two people, shuffling, the three cards offered after a win | change decks and rewards |
| `words.js` | the three tempers, the keywords, the sentences written on cards | rename or add keywords |
| `rules.js` | the whole duel without a picture: `newDuel`, `doMove`, `endTurn`, effects | change the rules |
| `ai.js` | how rivals think. They only get `glimpse()`, never your hand. Also the test player | make them smarter or simpler |
| `night.js` | the evening: choose, meet, duel, reward, points, moments, coin effects | change the flow and the points |
| `versus.js` | the duel against another person: choice of the deck, moves that travel, turn clock, the computer at an empty place, the end | change the match |
| `stage.js` | shows the duel. `STEPS` has one function per event of `rules.js` | change how things look and sound when they happen |
| `play.js` | mouse, touch, keys and gamepad become moves | change the controls |
| `unit.js`, `hand.js`, `pieces.js` | a creature on the table, your cards, then decks, candles, glow and the target line | change the pieces |
| `signs.js`, `reader.js`, `choice.js` | plates and slips of paper, the large card with the first hints, the choice of three with the shop sign | change texts and signs |
| `faces.js`, `backs.js`, `engraver.js`, `printer.js` | the printed cards and their backs. The picture is an ink engraving made from the 3D figure | change the look of the cards |
| `figures.js`, `beasts.js`, `flyers.js`, `crawlers.js` | the figures: which exist, how each is drawn, the objects on spell cards | add animals and objects |
| `patron.js` | the people across the table: bodies, hats, faces | change who sits there |
| `room.js`, `light.js` | the inn with its window, the lamp, the fire and the four times of day | change the place |
| `layout.js` | where everything lies on wide and tall screens, the two camera places, a free place for a card stand | change the table plan |
| `sounds.js`, `main.js` | own sounds and music moods, the start, the table behind the title | |
| `posters.js` | the coin on boards and flags (`ctx.signs`) | move or add signs |

## Theme

The look comes from materials and light, not from the theme colours: oak, plaster, iron, one oil lamp, a fire, blue night in the window. `fog` and `sky` are the dark behind it. `accent` colours the menus. The three tempers have their colours in `TEMPERS` in `words.js` (`ink` for frames, `glow` for eyes and sparks). The walls are in `room.js`.

`time` is real here: `TIMES` in `light.js` has a line for night, dawn, day and dusk, and the window, the light on the table and the strength of the lamp follow it. A rule of the creator can change it in the middle of a duel. Weather is not there, nobody would see it, so the manifest says `"without": ["weather"]`. Take that line out only when you build a place where weather shows. Keep one warm light over the table and dark corners, so that cards and figures stay the brightest things.

## Params

All are read when a run or a duel starts.

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `health` | 100 | your health in the first duel. All health and attack go in steps of 5 | 40 to 300 |
| `restHealth` | 10 | more health after every win | 0 to 50 |
| `rivals` | 6 | how many people you have to beat. 1 is a single duel | 1 to 6, or as many as `LADDER` has |
| `rivalHealth` | 1 | multiplies the health of every rival. Points per damage shrink with it | 0.4 to 2.5 |
| `rivalSkill` | 1 | how often a rival takes only its second best idea. 0 is a beginner, 1 as written in `ladder.js`, 2 never | 0 to 2 |
| `openingCards` | 4 | cards both sides begin with | 2 to 7 |
| `cardsPerTurn` | 1 | cards both sides draw each turn | 1 to 3 |
| `firstCandles`, `maxCandles` | 2, 8 | what you can spend in the first turn, and the most you can have. One more is lit every turn | 1 to 8, 5 to 10 |
| `nightDamage` | 10 | damage for the first draw from an empty deck, twice that for the second and so on. Ends long duels | 5 to 50 |
| `rivalThinkSeconds` | 0.55 | pause before a rival moves | 0.2 to 1.5 |
| `showRivalCardSeconds` | 0.95 | how long a card played by a rival is held up | 0.6 to 2 |
| `pace` | 1 | speed of everything that happens on the table | 0.7 to 2 |
| `lampPower` | 1 | light of the lamp | 0.6 to 1.5 |
| `turnSeconds` | 45 | only with others: seconds for a turn. Three turns in a row that nobody ends lose the duel | 15 to 120 |
| `firstRival` | 1 | rival the run starts with, 1 to 6. For testing. Leave it at 1 | |

Health, decks and rules of the rivals are in `ladder.js`. Points are in `POINTS` in `night.js`: 5 for every point of damage, 25 for a fallen creature, 500 to 3000 for the win, 5 for every percent of health left, 50 for every round under twelve. A good night with all six rivals is worth about 19,000. With every dial at its easiest all six fall in about two minutes, and a run with one rival is over in ten seconds with 1800 points. The highest tier with a score item is worth 4.5 times that, and the limits in `scoring` hold it. If you raise points, add rivals or let the run begin at a later one, raise `scoring` too.

## Dials and moments

The creator turns the dials in `manifest.json` without a build, and makes rules that wait for its moments. Keep their keys, keep each one read or called in the code, and add new ones for what you add. All moments are in `night.js`. They come at the instant the player sees them, because the stage calls `hooks()` when it shows an event, not when the rules decide it.

- `meet`: `rival-sits`. `goOn`: `fresh-start`, `card-taken`
- `hooks`: `creature-played`, `spell`, `kindred`, `full-table`, `creature-beaten`, `guard-beaten`, `table-cleared`, `creature-lost`, `big-blow` (`BIG`), `late-round` (`LATE`)
- `finished`: `duel-won`, `quick-win` (`QUICK`), `close-win`, `full-health-win`, `last-rival`, `duel-lost`

What a rule gives, the game carries out like this. Health goes to the person at the table: at once in a duel, and between duels it is kept for the next one (`heal`). More damage raises the attack of your creatures while it lasts, and the numbers on the cards show it. More speed moves the table faster and draws one more card each turn (both in `boosts`). A spare life is a fresh start.

## Coin effects the code reads

| Key | Where | What it does |
|---|---|---|
| `damage` | `night.js`, `rules.js` | multiplies the attack of all your creatures. The numbers on your cards show it |
| `speed` | `night.js` | the table moves faster, and every 0.1 above 1 is one more card at the start of a duel, three at most |
| `health` | `night.js` | more health in every duel |
| `skin` | `backs.js` | value 1 to 9 picks the backs of your cards from `BACKS`, each with a colour, a pattern and a sign of its own |
| `gold` (tier unlock) | `backs.js`, `figures.js`, `light.js` | gilded card backs, figures and lamp |
| `lives`, `score` | the engine, `night.js` | a lost duel is played again, score multiplier for one run |

`equip()` in `night.js` reads them before every duel, because the sign beside the three cards after a win opens the shop. Any other key does nothing until you read it with `ctx.coin.effect(key)` (multiplies, 1 when not owned), `ctx.coin.bonus(key)` (adds, 0 when not owned) or `ctx.coin.unlocked(key)`.

## With other people

`rooms` in the manifest lists one way: two people, one duel, `as: 'turns'`. When nobody comes, a computer sits there, and it makes room as soon as somebody does. `night.start()` asks `ctx.room.together` and hands over to `Match` in `versus.js`. Alone nothing changes.

- **Nobody holds the cards of the other one.** `room.deal` lets the program between the browsers shuffle. The cards of the other side are `{ uid, id: null }` on this screen until they are played, and the deck is a list of nulls. So never write code that needs `d.sides[1].hand[i].id`, and never send the name of a card.
- `rules.js` runs on both screens with the same moves in the same order. A move is only sent when you make it, and it happens when it comes back, in `Match.move`. There it is checked again: whose turn it is, whether the card really lies where the program says, whether `doMove` allows it. Whatever does not fit does nothing.
- On each screen its own player is side 0. `turned(uid)` changes the numbers of the two name plates for the other side.
- A new card, keyword or effect works in a match by itself, as long as all chance in `rules.js` is gone once the cards are dealt. An effect that needs dice, or that looks into the hand or deck of a side, needs a card that everybody may see.
- The turn clock stands on the sign that ends the turn. When it is over the own screen says so, and ten seconds later the other one may.
- When the connection of the other one is gone, his plate says so and the turns run on. Nobody plays for him. After a minute, or at once when he leaves, the engine ends the duel and whoever stayed has won.
- `DUELS` in `decks.js` are three decks that win about as often against each other, 48 to 52 of 100 when computers play them. Whoever goes second lights one candle more, or the first would win nearly nine of ten. If you change cards or decks, let computers play a few thousand duels with `newDuel`, `ponder` and `doMove` and look at both numbers again.
- Points: 5 for every point of damage, 25 for a fallen creature, 1000 and more for the win. When the time of the whole match is up, the most points win.
- Perks, boosts, more health and stronger creatures count only alone. In a match only the look of the cards does.

## How a duel works

- `rules.js` changes plain data and reports every change as an event, for example `{ t: 'hurt', side, uid, n, left }`. `stage.js` plays the events one after the other and never decides anything. Side 0 is the player. Creatures have a `uid` above 0, the two people are -1 and -2.
- A move is `{ play: uid, target }` or `{ strike: uid, target }`. `moves()` lists all that are allowed. The rivals, the test bot and the player all go through `doMove()`.
- The text on a card is written from its data by `describe()` in `words.js`, so it is always true. Never type rules text by hand.
- Shuffling is the only chance in the game. Nothing random is sold.

## Safe ways to extend

**New card.** One line in `cards.js`, in the list of its temper. It is printed, offered after wins and understood by the rivals at once. The top of the file explains every field. A plain creature has about 10 points of attack and health per candle, plus 5.

```js
{ id: 'salt-crow', name: 'Salt Crow', cost: 3, attack: 15, health: 10, words: ['winged'], parting: [{ do: 'draw', n: 1 }], figure: 'raven' },
{ id: 'hail', name: 'Hail', cost: 3, spell: true, cast: [{ do: 'hurt', who: 'beasts', n: 10 }], figure: 'stump' },
```

**New animal.** An entry in `BEASTS` in `beasts.js` is a list of rings for body, neck, head and legs. Copy the closest one, change the numbers and add its name and size to `SHAPES` in `figures.js`. Animals of the engine need no drawing.

```js
// SHAPES in figures.js
crab: { kind: 'crab', size: 0.7 },
```

**New object on a spell card.** A function in `STILLS` in `figures.js`. It gets a sculptor. Stand the object at y = 0 and keep it below 0.75, or the picture cuts it off.

```js
key(s) { s.torus(0.14, 0.033, { at: [0, 0.56, 0], rot: [Math.PI / 2, 0, 0], color: BRASS }); s.capsule(0.033, 0.38, { at: [0, 0.24, 0], color: BRASS }); s.box([0.16, 0.06, 0.05], { at: [0.09, 0.1, 0], color: BRASS }) },
```

**New rival.** An object in `LADDER`. The deck must have 20 cards, `style` is explained in `ai.js`, `look` in `patron.js`. Add a win value to `POINTS.win` in `night.js` and a mood to `MOODS` in `sounds.js` for every rival beyond the sixth.

```js
house: { start: ['old-snail'], candles: 1, dawn: [{ do: 'heal', who: 'me', n: 5 }], opening: 1, power: 1.2 }, // any of these
```

**New keyword.** A name and one sentence in `WORDS` in `words.js`, the rule in `rules.js`, a value in `EXTRA` in `ai.js` and a small sign in `sign()` in `faces.js`. Without a sign of its own the card on the table shows a dot. For example armour, in `wound()`:

```js
if (to.words.includes('shell')) n = Math.max(0, n - 5)
```

**New effect.** A branch in `effect()` in `rules.js` that pushes an event, a sentence in `phrase()` in `words.js`, a function in `STEPS` in `stage.js` that returns how long the next event waits.

**Other setting.** Rename the tempers, cards and people first. Then the place: `room.js` (walls, window, table), `light.js` (lamp and times of day), `patron.js` (coats and hats) and `COATS` in `figures.js` (what the figures seem to be made of). Candles are any resource: change `Candles` in `pieces.js`, `flame` in `faces.js` and the word in `whyNot()` in `rules.js` and in `HINTS` in `reader.js`.

**A card stand.** Only when the task has a pack place in the world. `layout.stand` is a free place on the table on every screen shape. Put it there once at the end of `setTable` in `main.js`, and again in `animate` in `night.js` when the window has changed, both with the id of the task:

```js
// last line of setTable(night)
night.ctx.spot('packs', night.layout.stand)
// night.js, in animate(dt), inside the braces after this.layout.measure()
this.ctx.spot('packs', this.layout.stand)
```

A quiet second for an offer (`moment`) is right after a card was taken: `ctx.offerPack(id)` beside `ctx.moment('card-taken')` in `goOn`.

**One long duel or other goals.** `rivals` at 1 is a single duel. `goOn()` in `night.js` decides what follows a duel, `finished()` what a win is worth. `close(title)` ends the run.

**More to save.** `this.keep` in `night.js` comes from `ctx.save`. It holds whether the first lesson was seen and which rivals were beaten. A deck or health that a player brings along from an earlier night helps him, so it belongs into `start` and never into `keep`.

## Keep

- `ai.js` works on `glimpse()`. A rival that sees your hand feels unfair within minutes.
- `ponder()` yields every few ideas and is called once per update. Thinking in one go stops the picture.
- `printer.warm()` prints one card per picture. Printing all at once stops the game for a second.
- `stage.busy`: no side moves while something still has to be seen. `play.next` keeps an early move of the player.
- `nightDamage`, and `LATE` in `rules.js`: from that round on a full hand no longer saves you from drawing. Together they are the reason no duel lasts for ever.
- The iron frame and the shield of a guard in `drawTile()` in `faces.js`. The hint about guards in `reader.js` speaks of the frame, change both together.
- `layout.js` is the only place with positions. It has values for wide and for tall screens. Check both after a change, with five creatures on each side and eight cards in the hand.
- `hud.openShop()` for the shop sign in `choice.js`. It stops the table and leads back to the three cards.
- `createBot` in `ai.js`. Automatic tests play the game with it.
