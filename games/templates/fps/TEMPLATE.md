# Operation shooter (fps)

First person shooter with the look of a modern war game. A run is a short operation: take a street, a yard and a house room by room, hold them against a counter attack with an armoured gunner, get to the pickup, then do it again from the other side at night. Enemies talk, go around, hold you down, throw grenades and fall back. Head shots, kills in a row and moving forward pay more. Health comes back where nobody sees you. Losing all health and all spare lives ends the run.

Good for: military shooters, special forces, stealth raids, zombies in a real town, last stands, heists, westerns. Works without changes, so keep it running after every edit.

Guides: real, real-combat, real-town, real-soldier, real-effects
Engine: players, first-person, physics, enemies

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, theme, controls, scoring limits, `params`, `dials`, `moments` | rename, tune |
| `missions.js` | `MISSIONS`: time of day, stages, who comes from where. `FROM`: places men come from. `KINDS`: goals of your own | change what happens. Most new games start here |
| `place.js` | `QUARTER`: streets, houses, props. `ZONES`, `AMMO`, `EXIT`, fires, lamps | change the place |
| `enemies.js` | `ENEMIES`: one line per kind, `createEnemies` | add or change enemies |
| `guns.js` | `GUNS`, `START`, `LOOKS`, gold look | change what the player carries |
| `score.js` | row, precision, speed bonus | change what pays |
| `player.js` | health, spare lives, speed | change how much the player takes |
| `supplies.js` | ammunition, dropped guns, the field store | change what lies around |
| `title.js` | soldiers and camera behind the menu | change the first picture |
| `versus.js` | matches of people against each other: `STARTS`, `LOOT`, `RULES`, points | change what a match is |
| `main.js` | connects the parts, what happens on every event | add effects to events |
| `posters.js` | the coin on boards and flags (`ctx.signs`) | move or add signs |

`operation` of the engine plays `MISSIONS`, `trooper` is the test player.

## Theme and light

The place is photographed, so the theme only colours menus, marks and the bounce of the ground. `accent` is the play button, the row counter and bars: keep it bright. `ground` stays dull, about `#6f6353`. The light is the `mood` of a mission: `overcast`, `noon`, `dusk`, `dawn`, `storm`, `night`. `time` and `weather` in the theme change nothing here, unless the creator or a rule of his picked them: that stands above every mood, the lamps follow, and missions show their `plain` name.

## Params

All are read at the start of a run. The dials in `manifest.json` explain themselves, 1 is normal for the ones that multiply. The others:

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `healDelay`, `healRate` | 1.8, 24 | seconds out of sight before health comes back, points a second | 0.6 to 6, 0 to 60 |
| `headshot`, `ammoShare` | 2.4, 1 | multiplies hits on the head, and the spare rounds in `GUNS` | 1 to 4, 0.4 to 3 |
| `grenadeChance` | 0.3 | chance that a rifleman has a grenade | 0 to 1 |
| `heavyArmour`, `heavyHealth` | 480, 440 | the armoured gunner | 0 to 1200, 200 to 900 |
| `roundHarder` | 0.2 | how much `hard: 1` adds | 0 to 0.6 |
| `comboSeconds`, `comboMost`, `advance` | 6, 6, 0.06 | time to keep a row, highest factor, time won back per metre forward | 3 to 10, 2 to 10, 0 to 0.2 |

Points: `killPoints` 100 and `headPoints` 50 before the row, `stagePoints` 500 per position, `precisionPoints` 800 at 100% hits, `speedPoints` 12 per second faster than `par`, `winPoints` 3000 per mission.

If you raise points, raise `scoring` too. The limits must hold for a perfect run with twice the enemies, times 1.9 for the best tier and score item.

## Matches: people against each other

All three ways of `rooms` are built: `last` (one is left, a ring closes), `fight` (points until the time is up), both for up to 8, and `team` (the missions with up to 4). Computers take the empty places and are called computers. Names, hits, who beat whom, the ring, coming back, watching and the end are the engine's work. Most wishes are params:

| Wish | Change |
|---|---|
| a battle royale or deathmatch also for somebody alone | `aloneMatch`: 1 last one standing, 2 most points, against computers. 0 is the missions. `matchMinutes` is its length |
| one gun only | `onlyGun`: a name from `GUNS` or `"pistol"`. Nothing lies on the ground then |
| one hit and out | `oneHit: 1` |
| shorter matches | `ringSize` 0.4 to 1, a small ring is played around the yard |
| other light | `matchMood`: `overcast noon dusk dawn storm night` |
| pairs | `"side": 2` in the `last` entry of `rooms` |
| fewer or weaker computers | `matchSeats`, `teamSeats` (places filled, 1 is none), `rivalSkill` 0.1 to 0.8 |

`gunPower`, `playerHealth`, `playerSpeed` and `grenades` count for everybody in a match. In `versus.js`:

- `RULES`: guns in the hands at the start, grenades, seconds until a taken gun lies there again.
- `STARTS`: `[x, z, turn]`, at least 8 and better 16 places on open ground, 10 metres apart or more and out of sight of each other. The engine takes the farthest. `LOOT`: a gun near every start, the best ones in the middle. Both follow a new place.
- `GROUND`: centre and size of the largest ring, it covers all of `STARTS`.
- Points in `room.on('beaten', ...)`, a computer is worth half. Never decide there who has won.

**Shaped by the creator.** `match` in the manifest says what people can put together: up to 24 in sides of up to 8, last side standing or most beaten or points, rounds, lives, the ring, one against all, roles. The engine deals sides and roles, counts, and ends the match. Here only the guns come from it: `room.format.kit`. A friend is whoever has your `seat.side`, ask that before you mark or name somebody.

A match of one kind only: take the other ways out of `rooms`, and set `aloneMatch` so that somebody alone plays the same game. Say it in `title`, `tagline` and the menu.

In a team, friends wear `urban`, so `side` of a mission is `desert` or `night`. New enemies come through `createEnemies`, then every screen has them.

## Dials and moments

The creator turns the dials without a build and makes rules that wait for the moments. Keep their keys, keep each one read or called in the code, and add new ones for what you add. A new enemy in `ENEMIES` follows the enemy dials by itself, a new gun in `GUNS` follows `gunPower`.

- `main.js`: `fall()`: `enemy-beaten`, `headshot`, `grenade-hit`, `melee-kill`, `chain-four`, `boss-beaten`; `events()`: `position-taken`, `house-cleared`, `counter-attack`, `counter-beaten`, `mission-cleared`, `won`; also `boss-comes`, `armour-broken`
- `player.js`: `nearly-down`, `life-lost`. `supplies.js`: `gun-found`, `store-opened`

`calm` in `main.js` is false in a fight. Offers of card packs wait for it, so keep it true to what you build. A rule in words is heard in `setup`:

```js
ctx.onRule('RULE-ID', () => { if (guns) { guns.addAmmo(1); ctx.hud.toast('Full magazines') } })
```

## Coin effects the code reads

| Key | Where | What it does |
|---|---|---|
| `damage` | `guns.js` | multiplies the damage of every gun, grenade and strike |
| `speed` | `player.js` | multiplies all movement |
| `health` | `player.js` | adds points to the starting health |
| `skin` | `guns.js` | value 1 to 9 picks paint and sleeves from `LOOKS`, 1 is `accent` and `primary` of the theme |
| `gold` (tier unlock) | `guns.js` | gold gun |
| `lives`, `score` | the engine | spare lives, score multiplier for one run |

The coin is spent at the field store, the crate beside the tent at the start: `STORE` in `supplies.js`. E opens the shop and the fight waits, and what is bought works at once: `coin.on('change', ...)` in `guns.js` and `player.js`.

A gun in other colours is one more entry in `LOOKS`: `{ coat: '#2f6f8f', coatAmount: 0.7, sleeveColor: '#3c4a50' }`. Any colour works, the engine turns bright ones into worn paint.

A card stand has room at `[3.4, 0, 41]`, `turn: Math.PI / 2 * 3`, four metres ahead of the start and to the right. Leave that place free.

## Safe ways to extend

**New mission.** Add an object to `MISSIONS` and raise `rounds`. Every `at` is `[x, z]` on open ground, `par` is the time in seconds that still pays a bonus.

```js
{
  name: 'First light', plain: 'Another way in', mood: 'dawn', side: 'urban', start: { at: [0.8, 45], turn: Math.PI }, hard: 1,
  stages: [
    { kind: 'take', name: 'street', say: 'Take the street', done: 'The street is ours', at: [-1, -6], zone: 'street', par: 70, men: [
      { who: ['rifleman', 'runner'], at: [[-2.4, 27.2], [3.4, 25.8]], calm: 10 },
      { who: ['gunner', 'rifleman', 'marksman'], from: 'alley', left: 1 },
    ] },
    { kind: 'reach', name: 'yard', say: 'Get to the yard', done: 'You made it', at: [-24, 1], zone: 'yard', par: 30, men: [{ who: ['breacher', 'runner'], from: 'westGate' }] },
  ],
},
```

`ease` in a stage makes its men aim and hit softer: 0.55 for the first fight, 0.6 to 0.85 later, 1 when left out is very hard. Tested with a scripted player that sees, reacts and aims like a person: a beginner takes the street and the yard, a good player wins about every second run. If you add men to a stage, lower its `ease`. Men in rooms wait a few seconds and then come looking for the player, so a house never stands still.

`calm: 10` in a group means they have noticed nobody yet and see 10 metres, so the first shot is the player's. Add `beat: [[x, z], ...]` and they walk a round. Shots wake everybody within 42 metres, the strike with V does not: that is a stealth game.

**New soldier.** Add a line to `ENEMIES` and use its name in `who`.

```js
sapper: { role: 'officer', gun: 'smg', health: 80, damage: 4, skill: 0.9, points: 160, speed: 5.6, range: 13, grenades: 5 },
```

`gun` is one of `pistol smg rifle marksman shotgun lmg`, `role` one of `rifleman scout heavy marksman officer`. `range` is the distance he likes, `armour: true` gives him the plates of `heavyArmour`, no `health` means `heavyHealth`, `march: true` walks at you without cover, `window: true` looks for a window, `boss: 'Name'` shows a bar, `side: (men) => 'night'` dresses him differently from the others.

**Gunmen in plain clothes.** Gangsters, robbers, outlaws, guards: `person` in place of `role`. They take cover and work together like the soldiers. Styles are `hoodie leather suit blazer tshirt sporty worker denim flannel coat`, `person: {}` mixes them.

```js
outlaw: { person: { style: 'denim' }, gun: 'pistol', health: 80, damage: 5, skill: 0.9, points: 110, range: 12 },
```

**An enemy that is no soldier.** Give it `body(seed)` and `think(m, damage)`. Points, groups and difficulty work by themselves. For a zombie game use its name in every `who` and raise `enemyCount`.

```js
walker: {
  health: 70, damage: 12, points: 80, speed: 2.6, body: (seed) => person({ seed }),
  think(m, damage) {
    m.seek(undefined, { stop: 1.1 })
    if (m.distance() < 1.6 && m.every('claw', 1.2)) m.body.play('punch', { onHit: () => { if (!m.dead && m.distance() < 2) m.target.hurt(damage, { from: m.position }) } })
  },
},
```

**New gun.** Add a line to `GUNS` and its name to `START` (three at most, a fourth is the one picked up). Kinds: `pistol smg rifle marksman shotgun sniper lmg launcher knife`. Numbers you leave out are the engine's own.

```js
pistol: { name: 'Side arm', damage: 38, spare: 60 },
```

**New kind of goal.** Add an entry to `KINDS` in `missions.js`. This one asks for things in a certain order, the marker follows `s.at`.

```js
export const KINDS = {
  find: {
    done: (s) => s.got === s.items.length, label: (s) => `${s.say} · ${s.got ?? 0} of ${s.items.length}`, share: (s) => (s.got ?? 0) / s.items.length,
    step(s, g) { if ((s.got ??= 0) < s.items.length && g.left() < 2.2) { s.got++; g.ctx.audio.play('pickup') } s.at = s.items[Math.min(s.got, s.items.length - 1)] },
  },
}
// a stage of it
{ kind: 'find', name: 'papers', say: 'Find the papers', done: 'We have them all', at: [-24, 1], items: [[-24, 1], [-33, -14], [-20.4, -16]], zone: 'yard', par: 60, men: [{ who: ['rifleman', 'runner'], from: 'westGate' }] },
```

**New place.** Change `QUARTER` in `place.js`. Move one thing at a time and keep these true:
1. The start of every mission, every `at`, every `FROM` and the card stand are open ground.
2. Cover every 6 to 10 metres, two ways to each position, clear shots of 40 metres at most.
3. A stage of kind `clear` names a house from `houses` with `enter: 2`. Rooms, stairs and doors come by themselves.
4. The edge is closed by rows of houses, walls or props.

For another world replace the body of `buildPlace`: any place from real-town or `terrain` works as long as it returns `cover`, `posts`, `named`, `lamps` and `nav`. Then set `ZONES`, `FROM`, `AMMO` and the missions.

**New first picture.** `CAST` and `VIEW` in `title.js`. Keep the left third calm, the menu card sits there. `VIEW.phone` is the camera of a tall screen, its lower third is the card.

## Keep

- `prepare`, `prepareEnemies` and all lamps in `setup`. A gun, a man or a light that is new during a run stops the picture. `ctx.loading` between the steps says what is being made.
- `m.dead` checks. Things still run for a moment after a death.
- At most about ten men at once. More cost speed and are unfair.
- No blood, real armies, flags or brands. Hits show dust and cloth.
- `bot(ctx)` in `main.js`. Automatic tests play the game with it.
