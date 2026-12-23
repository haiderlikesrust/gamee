# Screens: build bars, choices, dialogue, bags, cards, turns, teams, rhythm, more sound

More of `ctx.hud` and `ctx.audio`. Every piece has the look of the theme and works with keyboard, mouse, touch and gamepad. Never build your own menu, and do not say in text which key to press: the pieces show it.

Two rules cover all of it:

1. **Pieces that stay** (`bar hand turn lanes objective meter versus scoreboard place`): call them in every `update` with what is true now. The answer comes back from the same call. `null` hides them. A new run starts empty.
2. **Pieces that stop the game** (`choose dialog inventory`): call them once. The answer comes to your callback, inside the next update. Several wait in line. Never call them in every update.

Data comes in as `{ name, text, icon, color, cost, count, disabled }` with only the fields you need. Keep your own objects in the lists: you get the same object back.

**Icons** are a name, a picture `'assets/x.png'`, or up to two letters. Names: `heart shield bolt blade wind star gift coin key lock talk question alert bow bomb fire snow skull clock flag home cart hammer pickaxe axe leaf sprout wheat drop fish food egg milk wood stone gem pin box ammo target eye boot magic potion scroll crown note ball car tank plane rocket tower wall trap turret book moon sun battery light door up plus check refresh person team card trophy bag paw`. An unknown name throws. A canvas picture works too: `canvas.toDataURL('image/webp')`.

## Bar of things to build, tools or skills

`hud.bar(items, { money, tap, keep, wheel })` returns the selected item or null. Items need an `id`. Digits 1 to 9 are bound for you, or give `key: 'Q'`.

```js
// top
const TOWERS = [{ id: 'bolt', name: 'Bolt tower', icon: 'turret', cost: 100 }, { id: 'ice', name: 'Frost tower', icon: 'snow', cost: 150 }]
// update
const pick = ctx.hud.bar(TOWERS, { money: 120 }) // dearer ones turn grey, pressing one again lets go
if (pick) ctx.hud.stat('build', 'Building', pick.name)
```

- `keep: true`: one item is always selected, for tools and blocks. `count` shows how many are left.
- `tap: true`: returns an item only in the update it was pressed, for skills. `cool: 1` down to `0` draws the cooldown and blocks it.
- `wheel: true`: the wheel changes the item. Not with a camera that zooms on the wheel.
- `onPress(id, on)` hears every press, also the one that lets go (`on` is false), and lets a gamepad press the lit item again.
- `hud.select(id)` selects from code, `hud.select(null)` lets go after placing.

Do not use digits of the bar together with weapon slots.

## Pick one card

```js
// top
const UPGRADES = [{ name: 'Twin barrels', text: 'Fire two bolts at once.', icon: 'bolt', tag: 'New' }, { name: 'Second heart', text: 'Come back once.', icon: 'heart', color: '#d94f8a' }]
let level = 1
// update
if (ctx.run.seconds > level * 30) { level++; ctx.hud.choose({ title: `Level ${level}`, sub: 'Pick one', cards: UPGRADES, onPick: (card, i) => ctx.hud.toast(card.name) }) }
```

One to four cards. `skip: 'Take nothing'` with `onSkip` adds a way out.

## Talk

```js
// startRun
ctx.hud.dialog(['You made it.', { who: 'Otto', text: 'The gate is stuck.' }], { who: 'Mira', icon: 'person', choices: ['I will help', 'Not now'], onPick: (i) => ctx.hud.objective(i ? null : ['Open the gate']) })
```

Without `choices` use `onEnd`. Two short sentences per line.

## Bag

```js
// top
const slots = [{ name: 'Berries', icon: 'food', count: 3, text: 'Heals 10.' }, null, { name: 'Axe', icon: 'axe', on: true }]
// startRun
ctx.input.bind('bag', { keys: ['KeyI'], pad: [8], touch: 'Bag' })
// update
if (ctx.input.pressed('bag')) ctx.hud.inventory({ title: 'Backpack', slots, actions: (it) => (it.count ? ['Eat', 'Drop'] : ['Drop']), onAction: (a, it, i) => { if (a === 'Drop' || --it.count <= 0) slots[i] = null } })
```

`slots` is your array. Players move items in it and `null` is an empty place. `on` marks worn things.

## Cards in the hand, and turns

```js
// top
const HAND = [{ name: 'Strike', text: 'Deal 6 damage.', icon: 'blade', cost: 1 }, { name: 'Guard', text: 'Gain 5 shield.', icon: 'shield', cost: 1 }]
// update
const played = ctx.hud.hand(HAND, { energy: 2, locked: false })
if (played) HAND.splice(played.i, 1) // you take it out
if (ctx.hud.turn({ n: 1, points: 2, max: 3, mine: true })) ctx.hud.toast('Enemy turn')
```

Creature cards: `attack: 3, health: 4` stand in the lower corners. A card is played by tapping it twice, by its digit twice, or by dragging it up. `played.dragged` with `x, y` in pixels tells where it was dropped, and `hud.held` is the card in the air, for highlighting a target. `turn` returns true when the player ends the turn. Pass `mine: false` while others move. In `bot`: `hud.playCard(i)`, and `ctx.bot.press('endTurn')` once `turn` was shown.

## Fights, teams, races

```js
// update
const { hud } = ctx
hud.versus({ name: 'Bramble', health: 0.7, power: 0.4, wins: 1, color: '#3f7de0' }, { name: 'Iron Otto', health: 0.2, wins: 0, color: '#e8554a' }, { time: 43, rounds: 2 })
hud.scoreboard([{ name: 'Harbour', score: 2, color: '#3f7de0', me: true }, { name: 'Hillside', score: 1, color: '#e8554a' }], 161) // for teams, instead of versus
hud.place(2, 8) // 2nd / 8
hud.objective(['Find the key', { text: 'Coins', count: 3, of: 5 }, { text: 'Light the fire', done: true }], 'Goals')
hud.meter('stamina', 'Stamina', 0.7, { icon: 'wind', color: '#3aa76d' }) // 0 to 1, null removes it
hud.marker('smith', new THREE.Vector3(2, 2.2, 4), { icon: 'hammer', label: 'Smith', bar: 0.6 })
```

`versus` takes the place of the health panel. It and `scoreboard` share the top middle: use one. `ctx.duel` brings its own. Two teams stand beside the clock, three or more become a list, so sort them yourself. `health`, `power` and `bar` go from 0 to 1.

`hud.countdown(3, { go: 'Go', onGo })` in `startRun` holds the player until Go. `hud.counting` is true until then, so hold rivals and clocks with it. `hold: false` only shows numbers.

## Rhythm

`audio.song({ bpm, seed, bars, style })` writes a whole song: `electro funk chiptune tropical`, 16 to 128 bars. It replaces the music. The notes to hit come from the song itself.

```js
// top
let song, chart, blocks
// startRun
song = ctx.audio.song({ bpm: 122, seed: 4, bars: 32, style: 'funk' }).start()
chart = song.chart('normal', 4) // easy, normal, hard; 1 to 6 lanes
blocks = Array.from({ length: 24 }, () => ctx.world.box({ size: [0.8, 0.2, 0.4], dynamic: true, solid: false }))
// update
const near = chart.near(8, 1) // notes from 1 beat ago to 8 beats ahead
blocks.forEach((b, i) => { const n = near[i]; b.object.visible = !!n && !n.hit; if (n) b.move(n.lane - 1.5, 0.1, (n.beat - song.beat) * 2) })
for (const hit of chart.play(ctx.hud.lanes(4))) { ctx.hud.timing(hit.word, hit.lane); ctx.run.add(Math.round(hit.points * 100)) }
if (song.done) ctx.run.end({ title: 'Song over' })
```

Place notes from `song.beat`, never from your own clock. `note` has `beat, time, lane, length` (beats to hold), `accent, hit`. `hit.word` is `Perfect Great Good Miss Held` or `Let go`. `song.pulse` jumps to 1 on every beat, for lights and bouncing. `song.section` gives `name` and `energy`, `song.progress` 0 to 1. `song.beat` is negative while it counts in. `chart.ease = 1.3` forgives more. `hud.lanes(4, { at: [four Vector3] })` puts the buttons under your lanes. The song pauses with the game and stops with the run.

## Sound

Added names for `audio.play`: `bow magic freeze shield teleport missile levelup combo gong tick`, `chop dig plant water reel bite`, `moo cluck bark growl`, `kick bounce whistle crowd goal net putt hole`, `card flip stone`, `door creak chest key heartbeat whisper thunder`, `horn siren screech`.

Added loops: `turbine rotor tracks train water night crowd`.

Added moods for `audio.music`: `spooky cosy epic funky space island chiptune victory`. Raise `audio.intensity(0.2 to 0.9)` when things heat up.

`audio.combo(step)` climbs a scale, for gems and chains: step 0 for the first hit, 1 for the next.

## Common mistakes

1. `choose`, `dialog` or `inventory` in every update: they queue up for ever. Call them on the event.
2. Pieces called only once, or only when something changed: `bar`, `hand`, `turn` and `lanes` then return nothing. Call them every update.
3. Waiting for an answer after `choose(...)`. The code goes on at once. Put the rest into `onPick`.
4. `hud.prompt` and `hud.bar` for the same action.
5. Percent values from 0 to 100. Everything here is 0 to 1.
