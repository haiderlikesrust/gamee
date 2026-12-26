# With other people: a world of blocks for two to eight

Everything here runs in the same code as the game alone. Alone none of it is called, and a run alone has to stay exactly as it is. The calls of `ctx.room` are in the guide together, the parts of the world in the guide blocky.

**Together** (`team`, up to 6): one island for all. Everybody sees at once what somebody digs or builds. A beacon takes what anybody brings, everybody is paid when it burns, and whoever has brought more is paid more. Chests are for all. The creatures of the night, the clock and the beast are the same on every screen. Whoever falls is back at the camp after five seconds, and a third of his ore lies where he fell. More people mean that beacons want more and the beast holds out longer: `MORE` in `crew.js`. Who comes late, or loads his page again, gets the changed world, a stone pick and the strength the fires have given to the others. What was in his bag is gone, so a chest is worth having. A match has 30 minutes at most, so a long game has fewer nights.

**Against each other** (`last`, up to 8): `duel.js`. Every side has a heart on its own piece of land in a lake. First a wall of light keeps everybody at home: time to dig ore and to build around the heart. Then the walls fall. As long as his heart shines, whoever is beaten comes back. Without it he is out. Later all hearts go out, a ring closes on the middle, and the last side wins. Computers fill the empty places. They build, dig their way in and fight, rather go where no other computer is yet, and in the end they come with the ring. Whoever leaves takes his heart with him.

**In peace** (param `crewPeace`: 1): friends have every block, no creatures, no points, one new land for each match.

| File | Holds |
|---|---|
| `crew.js` | the island for all: beacons, coming back, what a late one gets |
| `duel.js` | hearts, the three parts of a match, points |
| `arena.js` | the lake and its eight pieces of land, `HEARTS` (the blocks), the walls of light |
| `rivals.js` | what a computer does |
| `calm.js` | building in peace, alone and with friends |
| `duel-bot.js` | plays the hearts for automatic tests, keep |

## Wishes

Params in `manifest.json`, if nothing else is said.

| Wish | Change |
|---|---|
| the match of hearts also for somebody alone | `aloneMatch`: 1. `matchMinutes` is its length, 3 to 12. Then the `tagline` has to speak of hearts too |
| people against each other only, or together only | take the other entry out of `rooms`, and `last` or `game` out of `goals` in `match` |
| friends only build | `crewPeace`: 1 |
| fewer or more computers | `duelSeats` 2 to 8. 2 is nobody but the two who play |
| weaker or better computers | `rivalSkill` 0.2 to 1 |
| a heart is a bed, an egg, a crown | paint `HEARTS` in `arena.js` again, then the words with "heart" in `duel.js` |
| more time to build | `times` in `duel.js`: `open` seconds until the walls fall, `dark` until all hearts go out |
| a stronger heart, a longer match | `HEART` in `duel.js`, `BLOW` is what each pick takes from it. With computers `late` in `rivals.js` is how many seconds each of them stays at home |
| what everybody begins with | `KIT` in `duel.js` (`BARE` when a match says that weapons are found), `LATE` in `crew.js` |
| another land for the hearts | `createArena`: the pieces of land are `plots`, all alike, so that nobody has it better |

## Shaped by the creator

`match` in the manifest: sides of up to 4 around one heart, one strong one against all, roles, rounds, up to 8 people against each other or 6 together. Sides, rounds, roles and who has won are the work of the engine.

## The parts of the engine

All in `startRun` and only `if (ctx.room.together || ...)`, after the player and the bag.

- `share = shareWorld(ctx, world, { may, reach, speed, onDug, onLost, onSet })`: from now on `world.dig`, `world.build`, `world.use` and `world.breakAt` are felt at once here and count when they come back in the order of the room. Two who take the same block: the first one has it, for the other one it is put back. `onDug(name, x, y, z, tool)`: it is yours, so loot and points go here and not behind `world.dig`. `onLost(name)`: somebody was quicker, give the block back. `onSet(x, y, z, now, was, from)`: on every screen. `may(what, x, y, z, name, from)`: what is `dig`, `build` or `blast`, false when it is not allowed, the same answer on every screen. `speed`: how many times faster than normal people can dig at most in this game. If you make digging faster, raise it too, or the others do not believe it and the blocks come back. `world.blast` of a person makes a hole of 5 m at most. `share.digs(seat, x, y, z)` and `share.builds(seat, x, y, z, name)` for a computer.
- In `room.on` and in a function of `room.shared` change the world with `world.set`, because they run on every screen. Nowhere else.
- `chests = blockChests(ctx, world, { bag, drops, loot, onOpened })`: `chests.open(x, y, z)` shows what is in it, `chests.broken(x, y, z)` from `onSet`.
- `company = blockCompany(ctx, world, { look })`: figures of boxes for the others, with what they hold. In every update `company.own(bag.held, digging)`, and `company.swing()` for a blow. For a computer `company.as(seat, held, works)` and `company.hits(seat)`.
- `sky.share()`: one clock. `blockHerd` and `blockDrops` do it by themselves. `drops.lay(name, count, at)` on every screen, `drops.toss(name, count)` throws something down that others can take.
- `room.comeBack({ after, at, while })` and `room.carry(save, load)`: see together. `share`, `chests`, `drops`, `sky` and `herd` have `save(w)` and `load(r)`. Load them in the order in which they were saved.

## What you add has to hold here too

- **A block that does something to the land**: only `world.dig`, `build` and `breakAt` for the player. For something bigger `room.send`, and `world.set` in `room.on`.
- **A new creature** thinks on the screen of the host only. `blockHerd` tells the others.
- **Something new that is counted** (a second kind of beacon, a gate that opens): count it in `room.on`, let the host say with `room.shared` that it is full, and write it into `room.carry`. Points go to `later` and are added in the next `update`, because in `room.on` they count only for whoever has sent it.
- **Hearts**: whoever hits one says so with `crack`, the side it belongs to answers with `heart`, and all others count along. A side that keeps a heart nobody else believes in cannot win. A blow counts only when one side of the heart is open, so a bomb or a drill for this match has to open the shell first, and `may` has to allow it. Never decide in the game who has won.
