# Mythic action (slasher)

Third person axe fighter in a snowy ruin. Three round courts in a line, each gate opens when the court is clear, a leaping beast ends the second, a huge stone golem the third. Then a stone ring opens into the next, harder winter. The last winter wins the run, losing all health ends it.

Good for: action adventures, vikings, myths, knights, samurai, monster hunters, boss fights, dungeons, anything with a melee weapon in third person. Works without changes, so keep it running after every edit.

Guides: models, props, slasher-together
Engine: world-pieces, sculpt, bodies, players, third-person, physics, enemies

## Files

| File | Holds |
|---|---|
| `manifest.json` | name, theme, controls, scoring limits, `params` |
| `main.js` | connects the parts, points, combo, health drops, test bot |
| `hero.js` | `createHero(ctx)`, `createAxe`, skins, the `MOVES` table, attack clips |
| `player.js` | `createPlayer(ctx, foes, rules, at)`: chains, soft aim, parry, axe throw, rage, camera |
| `foes.js` | `createFoes(ctx, rules)`: husk, bearer, beast, `land()` (how blows land) |
| `golem.js` | `createGolem(ctx, kit)`: the boss, its phases, crystals and attacks |
| `quest.js` | `planCourt(ctx, court, winter)`, `createQuest`: packs, gates, winters |
| `duel.js`, `others.js`, `mates.js`, `blows.js` | playing with other people |
| `level.js` | `COURTS`, `GATES`, `SPAWN`, `buildLevel(ctx)`, `createWorks(ctx)` (gates, fires, ring) |
| `title.js` | `titleCast(ctx)`, `VIEW` |
| `posters.js` | the coin on flags (`ctx.signs`) |

## Theme

`primary` is the hero's coat, cape and boots. `accent` is the hero's fire: axe edge, trails, rage ring, bowls and the open ring. `secondary` is all stone, walls and the golem. `ground` is the snow. The param `foeGlow` is the cold light of every enemy, the runes and the ice. Keep one of `accent` and `foeGlow` warm and the other cold. Red on the ground means danger (`DANGER` in `foes.js`) and nothing else.

## Params

All are read at the start of a run.

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `playerHealth`, `playerRegen` | 120, 0 | starting health, health per second after 5 quiet seconds | 60 to 250, 0 to 8 |
| `walkSpeed`, `sprintSpeed` | 5.2, 7.6 | metres per second | 4 to 7, 6 to 11 |
| `attackSpeed` | 1 | speed of every attack | 0.7 to 1.5 |
| `lightDamage`, `heavyDamage` | 16, 38 | one blow. `MOVES` multiplies it per attack | 8 to 40, 20 to 90 |
| `slamRadius` | 3.6 | metres around the last heavy blow | 2 to 6 |
| `lockRange` | 6.5 | how far away an attack picks a target and steps to it | 4 to 10 |
| `axeThrowDamage`, `axeThrowRange`, `axeThrowSpeed` | 26, 20, 32 | also hits on the way back | 10 to 60, 10 to 30, 20 to 45 |
| `parryWindow` | 0.26 | seconds in which a block turns a blow around | 0.15 to 0.45 |
| `parryStun`, `guardTakes` | 1.7, 0.35 | seconds of stun, share of the damage a late block lets through | 1 to 3, 0 to 0.7 |
| `rageGain`, `rageSeconds`, `rageDamage` | 1, 8, 1.6 | how fast the ring fills, how long it lasts, damage meanwhile | 0.5 to 3, 4 to 15, 1.2 to 2.5 |
| `hitStop` | 1 | weight of a hit, 0 is none | 0 to 1.6 |
| `foeGlow` | `#7fe2ff` | colour of the enemies' light | |
| `huskHealth`, `huskDamage`, `huskSpeed` | 48, 9, 3.6 | small and quick | keep all speeds under `sprintSpeed` |
| `bearerHealth`, `bearerDamage`, `bearerSpeed`, `bearerGuard` | 105, 18, 2.7, 60 | a shield. A light blow takes 8 from it, a thrown axe 25, a heavy one all | |
| `beastHealth`, `beastDamage`, `beastSpeed` | 460, 22, 6.2 | leaps on a red circle, then rests | |
| `golemHealth`, `golemDamage` | 1500, 28 | the boss | 700 to 4000, 15 to 45 |
| `golemArmor` | 0.4 | share of the damage that plain stone takes | 0.2 to 1 |
| `golemCrystalHealth`, `golemKneelSeconds` | 85, 4.5 | weak points, and how long it kneels when one breaks | 40 to 250, 2.5 to 8 |
| `attackersAtOnce` | 2 | enemies that may attack at the same time | 1 to 4 |
| `firstPack`, `packGrowth` | 4, 1 | husks in the first pack, added per winter | 2 to 6, 0 to 2 |
| `winters` | 3 | rounds through the ruin. 1 makes a short game with one boss | 1 to 9 |
| `winterHealth`, `winterDamage` | 0.45, 0.3 | extra health and damage of enemies per winter | 0 to 1, 0 to 0.6 |
| `startArena` | 1 | court it starts in, only for testing | |
| `healPerArena`, `healDropChance` | 0.4, 0.12 | share of health for a cleared court, chance that a husk drops health | 0 to 1, 0 to 0.5 |
| `comboSeconds`, `comboMax` | 4, 4 | seconds a chain lasts, highest multiplier. Ten hits add 0.5, being hit halves it | |

Points are in `POINTS` in `main.js` and are multiplied by the chain and by the winter. With more points or more or weaker enemies, raise `scoring` too: it must hold for a perfect player, so all points of all winters, times `comboMax`, times 1.9 for the best tier and item, by the seconds of a very fast run.

## Dials and moments

The creator turns the dials in `manifest.json` without a build, and makes rules that wait for its moments. `playerSpeed`, `axePower`, `enemyHealth`, `enemyDamage` and `enemySpeed` are 1 and multiply the numbers of the hero or of every enemy, so a new enemy uses `tough()`, `hard()` and `quick` from `foes.js`.

- `main.js`: a death: `enemy-beaten`, `axe-kill`, `beast-beaten`, `golem-beaten`; `onParry`: `parry`; `onCloseCall`: `close-call`; `onHit`: `chain-twenty`; `onRage`: `rage`; `onCrystal`: `crystal-broken`; `onCourt`: `court-cleared`; `onWinter`: `winter`; `onWin`: `won`
- `player.js`: the axe returns: `axe-caught`
- `foes.js`: the shield bearer: `shield-broken`

## With other people

Up to 4 go through the winters together (`team`), up to 8 fight each other (`last`, `fight`), and `aloneMatch` 1 or 2 gives somebody alone that duel against computers. Read the guide slasher-together before you change this or add a move, an enemy or an attack: others have to be told.

## Coin effects the code reads

| Key | Where | What it does |
|---|---|---|
| `damage` | `player.js` | multiplies the damage of every blow and throw |
| `speed` | `player.js` | multiplies all movement |
| `health` | `player.js` | adds points to the starting health |
| `skin` | `hero.js` | value 1 to 9 picks coat, cloth and fur from `SKINS` |
| `gold` (tier unlock) | `hero.js` | gold fittings on the axe and the armour |
| `lives`, `score` | the engine | spare lives, score multiplier for one run |

Any other key does nothing until you read it with `ctx.coin.effect(key)` (multiplies, 1 when not owned), `ctx.coin.bonus(key)` (adds, 0 when not owned) or `ctx.coin.unlocked(key)`.

## How a fight works

- `m.data.threat` is the moment a blow lands. `attack()` in `foes.js` sets it, flashes the body and shows the cold star 0.26 seconds before. Every blow made this way can be parried.
- `strikePlayer(m, damage, { danger: true })` cannot be parried. Only use it together with `warn(at, radius, seconds)`.
- All damage to enemies goes through `foes.land(m, amount, { from, knock, stagger, breaks, axe, point })`. It handles shields, weak points and stuns.

## Safe ways to extend

**New attack.** Add a clip to `CLIPS` and a row to `MOVES` in `hero.js`, then name it in `light` or `heavy` of the attack it should follow. Engine clips such as `spin` and `thrust` work too.

```js
thrust: { clip: 'thrust', damage: 1.4, reach: 3.4, half: 0.4, lunge: 9, stop: 0.07, shake: 0.18, knock: 6, stagger: 0.6, big: true, light: 'cut', heavy: 'slam' },
```

**New weapon look.** Change the shapes in `createAxe`. The hand is at y 0 and the blade points to +Z. Move `tip` and `root` with it: the trail runs between them.

**New enemy.** Write a function next to `husk` in `foes.js`, add it to `kinds`, give it points in `POINTS` and put it in `planCourt`. Always pass `onDeath: died`, or its kill does not count.

```js
const archer = (at) => {
  const body = humanoid({ look: 'raider', height: 1.6, colors: paint })
  const m = mobs.add({
    kind: 'archer', body, at, yaw: facePlayer(at), health: 40 * tough(), speed: 3.4, color: cold, onDeath: died,
    think(m) {
      const p = m.target
      if (!p || rising(m)) return
      m.face(p.position); wall(m); m.strafe(p.position, m.data.side ??= rng.sign(), 9, 0.7)
      if (!m.every('shoot', 2.6, 0.6)) return
      const spot = p.position.clone(); warn(spot, 1.6, 0.9); body.flash(cold, 0.8, 0.5)
      time.after(0.9, () => { if (m.dead) return; blast(spot, 0.6, cold); if (flatDistance(p.position, spot) < 1.8) strikePlayer(m, 12, { from: spot, danger: true }) })
    },
  })
  climb(m)
  return m
}
```

**New packs.** `planCourt` returns a list of packs, each `{ kind: count }`. The next pack comes when the last one is gone. The third court must hold only `{ golem: 1 }`.

**New boss attack.** Add a function to `acts` in `golem.js` and a row to `ATTACKS` with the phase it starts in. Use `act(clip, seconds, aim, onHit)` so that a kneel cancels it, and show `k.warn` first.

**New place.** Change `buildLevel`. Keep these true:
1. `COURTS` stay on a line along +Z, and every point in `GATES` lies between two of them.
2. The floor is flat and open at `SPAWN`, in the middle of the third court and through both gates.
3. Everything walkable is inside the `ctx.nav({ area })` in `main.js`.
4. The edge is closed. `outside(x, z)` is the walkable shape: the snow rises where it is above 2.2.

**Other setting.** Recolour the theme, then the looks: `createHero`, `paint` and the bodies in `foes.js`, `dress` in `golem.js`, `pine`, `watcher` and `rampart` in `level.js`. Change `weather` and `time` in the manifest and the names in `COURTS`.

**New goal.** `clear()` in `quest.js` runs when a court is empty. Finish a run with `onWin()`. Show a goal in the world with `hud.marker`.

## Keep

- The meaning of the two signals: cold star is parry, red circle is roll.
- `mobs.claim(...)` before an attack. It keeps a crowd fair.
- `foes.interrupt` for stuns. It also cancels the blow that was on its way.
- `m.dead` and `D.turn` checks inside timers. 
- `endTrail` in `player.js`. A trail that is stopped before it was drawn once breaks the picture.
- `p.onRevive` in `main.js`. It clears space after a spare life.
- `bot(ctx)` in `main.js` and `foes.alarm`. Automatic tests play the game with them.
