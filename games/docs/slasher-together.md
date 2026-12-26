# With other people: the axe game (slasher) for two to eight

Everything here runs in the same code as the game alone. Alone none of it is called, and a run alone has to stay exactly as it is. The calls of `ctx.room` are in the guide together.

**Together** (`team`, up to 4): the way through the winters with the same enemies on every screen. More people meet more husks, more shields and a golem that holds out longer: `crowd` and `tougher` in `quest.js`. A golem that kneels needs one crystal for each of them, some high up where only a thrown axe gets. Whoever falls is helped up by a friend who stays beside him, with E held down. A gate waits for all, then brings the last ones in.

**Against each other** (`last` and `fight`, up to 8): `duel.js`. The ring closes in the bowl of the golem, points are made between the pillars. The same axe with three rules: a light blow stops at a guard, a heavy one goes through it, and a parry at the white star leaves the other one open. A light blow holds nobody in place. The ring under somebody's feet is his health.

| File | Holds |
|---|---|
| `duel.js` | people against each other: the place, points, hearts |
| `others.js` | how other people look and what they are seen doing |
| `mates.js` | what a computer does, as a friend and as a rival |
| `blows.js` | the word that says how a blow was struck |
| `foes.js`, `golem.js`, `quest.js` | the same enemies, golem and winters for all, run by the host |

## Wishes

All of these are params in `manifest.json`.

| Wish | Change |
|---|---|
| a duel also for somebody alone | `aloneMatch`: 1 last one standing, 2 most points, against computers. 0 is the winters. `matchMinutes` is its length |
| people against each other only, or together only | take the other entries out of `rooms` and out of `goals` in `match` |
| fewer or more computers | `bandSeats` 1 to 4 for the team, `duelSeats` 2 to 8 for duels. 1 is none |
| weaker or better computers | `rivalSkill` 0.1 to 0.9: how often they roll away or parry. `mateDamage` 0.3 to 1: how hard they hit |
| longer duels | `duelHealth`, times the health of a player, 1 to 4. `duelHeart`: what the heart of a beaten one gives |
| a golem that is easier for friends | `golemBandSeconds`: how long they have to break all its crystals before the first one grows back. Every try that was too slow gives them 2 more. `golemBandArmor` for its stone, 0.1 to 0.4 |

## Shaped by the creator

`match` in the manifest: sides of up to 4, rounds, one strong one against all, first to so many, `waves` (hold out in the Pillar Hall, `planWaves` in `quest.js`) and `boss` (straight to the golem). Sides, rounds, roles and who has won are the work of the engine.

## What you add has to hold here too

- **A new move of the hero**: name it in `MOVES`. `player.js` tells the others with `show('swing', name)`. Something that is no blow gets a line in `pictures` of `others.js`.
- **A new enemy**: add it to `kinds` in `foes.js` and to `tougher` in `quest.js`, and let it hit through `strikePlayer`. It thinks on the screen of the host only. What the others have to see goes through `tell`, see how the beast does it.
- **All damage goes through `foes.land`.** It carries a blow to the host, or to whoever it was struck at. Never take health away yourself: everybody decides at home whether he has rolled away. A blow that is harder than the axe can strike is not believed from another browser, and then it does nothing: a move that hits harder than `slam` in a rage needs its number in `room.knows` in `main.js` for duels, and in `hardest` in `foes.js` for enemies.
- **What comes next** goes through `step` in `quest.js`. The host calls it and it runs on every screen.
- Points in a duel only in `room.on('beaten', ...)` of `duel.js`. Never decide there who has won.
