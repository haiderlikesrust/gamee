# Card duel by lamplight (cards)

A card duel at a heavy wooden table in an old inn at night. You choose one of three tempers, get a deck of 20 and play six people, one after the other. Creatures rise from their cards as small carved figures, candles pay for cards and one more is lit every turn. After each win you take one of three cards. Beating the sixth rival wins the run, losing a duel ends it.

Good for: card games, deck builders, trading card games, creature and monster duels, wizard duels, turn based battles, board games with a figure per piece, anything where two sides take turns at a table. Works without changes, so keep it running after every edit.

Guides: models

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, theme, controls, scoring limits, `params` | rename, recolour, tune |
| `cards.js` | all 40 cards, one line of data each | add, change or remove cards |
| `ladder.js` | the six rivals: name, health, deck, own rule, way to play, words, look | change who you meet |
| `decks.js` | starting decks, shuffling, the three cards offered after a win | change decks and rewards |
| `words.js` | the three tempers, the keywords, the sentences written on cards | rename or add keywords |
| `rules.js` | the whole duel without a picture: `newDuel`, `doMove`, `endTurn`, effects | change the rules |
| `ai.js` | how rivals think. They only get `glimpse()`, never your hand | make them smarter or simpler |
| `night.js` | the evening: choose, meet, duel, reward, points, coin effects | change the flow and the points |
| `stage.js` | shows the duel. `STEPS` has one function per event of `rules.js` | change how things look and sound when they happen |
| `play.js` | mouse, touch, keys and gamepad become moves | change the controls |
| `unit.js`, `hand.js`, `packs.js`, `pieces.js` | a creature on the table, your cards, decks, candles, glow, target line | change the pieces |
| `signs.js`, `reader.js`, `choice.js`, `tutor.js` | plates, slips of paper, the large card, the choice of three with the shop sign, the first hints | change texts and signs |
| `faces.js`, `engraver.js`, `printer.js` | the printed cards. The picture is an ink engraving made from the 3D figure | change the look of the cards |
| `figures.js`, `beasts.js`, `flyers.js`, `crawlers.js`, `stills.js` | the figures: which exist, how each is drawn, the objects on spell cards | add animals and objects |
| `patron.js`, `head.js` | the people across the table | change bodies, hats and faces |
| `room.js`, `title.js` | the inn, its light, the table behind the title | change the place |
| `layout.js`, `camera.js` | where everything lies on wide and tall screens, the two camera places | change the table plan |
| `sounds.js`, `bot.js`, `main.js` | own sounds and music moods, the test player, the start | |

## Theme

The look comes from materials and light, not from the theme colours: oak, plaster, iron, one oil lamp, a fire, blue night in the window. `fog` and `sky` are the dark behind it. `accent` colours the menus. The three tempers have their colours in `TEMPERS` in `words.js` (`ink` for frames, `glow` for eyes and sparks). Rooms and light are in `makeRoom` in `room.js`. Keep one warm light over the table and dark corners, so that cards and figures stay the brightest things.

## Params

All are read when a run or a duel starts.

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `health` | 100 | your health in the first duel. All health and attack go in steps of 5 | 60 to 200 |
| `restHealth` | 10 | more health after every win | 0 to 25 |
| `openingCards` | 4 | cards both sides begin with | 3 to 6 |
| `firstCandles`, `maxCandles` | 2, 8 | what you can spend in the first turn, and the most you can have. One more is lit every turn | 1 to 4, 5 to 10 |
| `nightDamage` | 10 | damage for the first draw from an empty deck, twice that for the second and so on. Ends long duels | 5 to 20 |
| `rivalThinkSeconds` | 0.55 | pause before a rival moves | 0.2 to 1.5 |
| `showRivalCardSeconds` | 0.95 | how long a card played by a rival is held up | 0.6 to 2 |
| `pace` | 1 | speed of everything that happens on the table | 0.7 to 1.6 |
| `lampPower` | 1 | light of the lamp | 0.6 to 1.5 |
| `firstRival` | 1 | rival the run starts with, 1 to 6. For testing. Leave it at 1 | |

Health, decks and rules of the rivals are in `ladder.js`. Points are in `POINTS` in `night.js`: 5 for every point of damage, 25 for a fallen creature, 500 to 3000 for the win, 5 for every health left, 50 for every round under twelve. If you raise points or add rivals, raise `scoring` too. The limits must hold for a perfect player: all points of the night times 1.9 for the best tier and score item, and the same divided by the seconds of a very fast night.

## Coin effects the code reads

| Key | Where | What it does |
|---|---|---|
| `damage` | `night.js`, `rules.js` | multiplies the attack of all your creatures. The numbers on your cards show it |
| `speed` | `night.js` | the table moves faster, and every 0.1 above 1 is one more card at the start of a duel, two at most |
| `health` | `night.js` | more health in every duel |
| `skin` | `faces.js` | value 1 to 9 picks the backs of your cards from `BACKS` |
| `gold` (tier unlock) | `faces.js`, `figures.js`, `room.js` | gilded card backs, figures and lamp |
| `lives`, `score` | the engine, `night.js` | a lost duel is played again, score multiplier for one run |

`equip()` in `night.js` reads them before every duel, because the sign beside the three cards after a win opens the shop. Any other key does nothing until you read it with `ctx.coin.effect(key)` (multiplies, 1 when not owned), `ctx.coin.bonus(key)` (adds, 0 when not owned) or `ctx.coin.unlocked(key)`.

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

**New object on a spell card.** A function in `STILLS` in `stills.js`. It gets a sculptor. Stand the object at y = 0 and keep it below 0.75, or the picture cuts it off.

```js
key(s) { s.torus(0.14, 0.033, { at: [0, 0.56, 0], rot: [Math.PI / 2, 0, 0], color: BRASS }); s.capsule(0.033, 0.38, { at: [0, 0.24, 0], color: BRASS }); s.box([0.16, 0.06, 0.05], { at: [0.09, 0.1, 0], color: BRASS }) },
```

**New rival.** An object in `LADDER`. The deck must have 20 cards, `style` is explained in `ai.js`, `look` in `patron.js`. Add a win value to `POINTS.win` in `night.js` and a mood to `MOODS` in `sounds.js` for every rival beyond the sixth.

```js
house: { start: ['old-snail'], candles: 1, dawn: [{ do: 'heal', who: 'me', n: 5 }], opening: 1, power: 1.2 }, // any of these
```

**New keyword.** A name and one sentence in `WORDS` in `words.js`, the rule in `rules.js`, a value in `EXTRA` in `ai.js`. For example armour, in `wound()`:

```js
if (to.words.includes('shell')) n = Math.max(0, n - 5)
```

**New effect.** A branch in `effect()` in `rules.js` that pushes an event, a sentence in `phrase()` in `words.js`, a function in `STEPS` in `stage.js` that returns how long the next event waits.

**Other setting.** Rename the tempers, cards and people first. Then the place: `room.js` (walls, window, lamp, table), `patron.js` (coats and hats) and `COATS` in `figures.js` (what the figures seem to be made of). Candles are any resource: change `Candles` in `pieces.js`, `flame` in `faces.js` and the word in `whyNot()` and `tutor.js`.

**One long duel or other goals.** `goOn()` in `night.js` decides what follows a duel, `finished()` what a win is worth. `close(title)` ends the run.

## Keep

- `ai.js` works on `glimpse()`. A rival that sees your hand feels unfair within minutes.
- `ponder()` yields every few ideas and is called once per update. Thinking in one go stops the picture.
- `printer.warm()` prints one card per picture. Printing all at once stops the game for a second.
- `stage.busy`: no side moves while something still has to be seen. `play.next` keeps an early move of the player.
- `nightDamage`. It is the reason no duel lasts for ever.
- `camera.aspect` in `camera.js`. Without it the picture is squeezed after a phone is turned.
- `layout.js` is the only place with positions. It has values for wide and for tall screens. Check both after a change, with five creatures on each side and eight cards in the hand.
- The short wait in `openShop()` in `choice.js`. Without it the finger that opens the shop presses a button in it.
- `bot(ctx)` in `bot.js`. Automatic tests play the game with it.
