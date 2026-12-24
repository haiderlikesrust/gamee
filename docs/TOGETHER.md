# Playing together: who builds what

The plan is [MULTIPLAYER.md](MULTIPLAYER.md), and it is final. Running the program is [ROOMS.md](ROOMS.md). This page is for the three who build it at the same time: **money**, **engine** and **pages**. It says which file belongs to whom, what is there already, and where the plan no longer fits the code.

**All three parts are built and run on the live site.** This page stays as a record of who built what. "Where the plan no longer fits the code" was the list of work at that time.

Without `ROOMS_URL` there are no matches. With it empty nothing on the site changes: no page has a word about playing together, and the server takes nothing that needs others (`tests/together-off.test.ts`).

Later came public and private lobbies and a text chat. Who does what in them is in MULTIPLAYER.md, 3a and 3b.

## What is there already (step 0)

| Where | What |
|---|---|
| `src/lib/rooms.ts` | the contract: every type, limit, sentence and parser that more than one part needs |
| `src/lib/types.ts` | `settings.together`, `manifest.rooms`, `place` of a moment, `counts` and the measure `beaten` for contests and events, `counts` and the "when" `won` for rules, `treasury.matchPrize`. A plan, a card, the page of a game and `/api/config` have their new fields, and all of them say "nothing" for now |
| `src/lib/bridge.ts` | the messages of a room. `parseGameMessage` reads them, and a game can neither hear of nor report a rule for the winner |
| `src/lib/server/schema.ts`, `db.ts` | `matches`, `seats`, `beats`, `prize_seats`, `sessions.room`, `versions.rooms`, rounds of the kind `match`, twelve walls, and a type for each row |
| `src/lib/server/env.ts` | `ROOMS_URL`, `ROOMS_KEY`, `ROOMS_KEY_NUMBER`. **`roomsAt()`** gives what the questions in `rooms/ask.ts` need, or null without a program. `programKey()` is the key that signs tickets |
| `src/lib/server/reconcile.ts` | a prize for a match that only the chain knows, after a restore |
| `src/lib/server/rounds.ts` | three lines: a match counts with the short contests, has a name, and never pays more than was promised |
| `src/lib/server/creator.ts` | `needsRooms()`: without a program nothing is saved that needs one |
| `games/engine/manifest.ts` | reads `rooms` and `place`, like the server |
| `src/lib/server/ai/policy.ts` | `manifestText()`: a game without rooms has the same file as before |

## Matches, and winners who are played again

A run alone is checked by playing it again ([FAIR-PLAY.md](FAIR-PLAY.md)). A match cannot be: what happened in it came from up to eight browsers at once. So there are two judges, and every run has exactly one of them. `sessions.room` says which: 0 is a run alone.

| | A run alone | A match with others |
|---|---|---|
| Who judges | our own side plays the tape again before the round is settled (`provedYet()` in `fair/places.ts`) | the rooms program, with its receipt, and `lib/matches.ts` |
| Chance | from the server, another course for every run, and a fresh number every 20 seconds | from the rooms program, the same for everybody in the match |
| Seed of ours, seals, tape, visit, line in `fair_runs` | yes | none. The engine writes no tape in a room, and the server takes none |
| A made-up score | has no place, everybody behind it moves up | fits the time or does not count. A win needs the others to have seen it |
| Nobody did anything | earns nothing | earns nothing |

- **An idle seat earns nothing in either,** and both ask the same question, `somebodyPlayed()` in `fair.ts`: at least 3 presses or seconds with movement, and one in every 5 minutes. The engine counts it in a room too, only while the person plays himself: from when he came in until he is out or at the finish. It goes to the program with his score, stands in the receipt as `played`, and `idle()` in `matches.ts` decides. An idle seat has no points, no rule, no win and no part of a team's place. The others keep all they have, but whoever came in behind an idle seat has not won for that. A page that says nothing about it is not judged by it: whoever changes his own browser could write any number there, so this stops people who leave a window open, not cheaters.
- **Coins from rules that were earned in a match have the walls of matches:** they wait for the receipt, "won" counts three times a day over the same person, and the limits of a rule are the same as alone. No tape is asked for, and the replay of one payment in five is only for runs alone. When one payment has coins from both, only the runs alone in it are looked at.
- **Contests and events** have a list for each way to play. The plan of a round says on which lists each winner stood (`by`). The round is settled when the places on the list of runs alone are proved. Places on the list of matches count as proved. Whoever won on both gets one payment. If the run alone falls out, the place on the other list stays.
- **What decides a place and what is played again are the same runs,** because `aloneIn()` in `fair/runs.ts` asks the same function as the board (`runsBehind()` in `boards.ts`).
- **"20 times what you hold"** is for the creator to switch on, and it counts for all lists, matches too: the smallest amount from the first match or run that counted until the payment.
- **The prize of a match** (`m-…`) goes out as soon as it is bought. No page promises that somebody plays it again.
- **`FAIR_PLAY=off`** changes nothing about matches, and a site without `ROOMS_URL` changes nothing about runs alone.

## Who may touch which file

This was the plan while three built it at the same time. All three are done, so it only says who wrote what.

Closed means: nobody changes it. If it is wrong or something is missing, say so to whoever leads the work. Do not work around it, and do not write a second copy.

| | Files |
|---|---|
| **Closed** | `src/lib/rooms.ts`, `types.ts`, `bridge.ts`, `src/lib/server/schema.ts`, `db.ts`, `env.ts`, `reconcile.ts`, `games/engine/manifest.ts`, `package.json`, `rooms/`, `scripts/rooms-key.ts`, `src/app/api/config/route.ts`, and the tests `bridge`, `engine-manifest`, `together-walls`, `together-books`, `rooms-*` |
| **Money** | new: `src/lib/matches.ts`, `src/lib/server/matches.ts`, `src/lib/server/rooms.ts` (tickets, who is here, the questions to the program), all routes under `src/app/api/games/[slug]/rooms/` (`enter`, `start`, `over`, `look`)<br>from now on: `src/lib/limits.ts`, and in `src/lib/server/`: `play.ts`, `rounds.ts`, `treasury.ts`, `boards.ts`, `rulebook.ts`, `players.ts`, `games.ts`, `earn.ts`, `stops.ts`; `worker/`; the routes `run/`, `session/`, `player/` and `feed/` of a game; the test `together-off` |
| **Engine** | `games/engine/` (without `manifest.ts`), `games/engine-blocky/` and `games/engine-real/` where they have to follow, `games/ENGINE.md`, `games/templates/racer/`, new: `games/docs/together.md`, `tests/room-kit.ts`<br>and our room test: `src/lib/server/ai/playtest.ts`, `stage.ts`, `versions.ts`, `wiring.ts`, `builder.ts`, `prompts.ts`, `tools.ts`, `policy.ts`, `demo-builder.ts`; `src/app/api/play/` (what a game frame is served) |
| **Pages** | `src/components/`, `src/app/` without `api/`, `src/lib/client.ts`, `src/lib/rules.ts`, `src/lib/server/creator.ts`, `launch.ts`<br>and what a prompt says: `src/lib/server/ai/plan.ts`, new: `ai/plan-together.ts`, and the step in front of `ai/read/`; the routes `settings/`, `economy/`, `events/` of a game, `launch/`, `plan/`, `rules/` |

- **A file that is not in this list** belongs to nobody. Change only the lines you need, and name them in your report, so that whoever puts the three branches together looks at them. `ledger.ts` stays as it is.
- Everybody writes new test files with a name of their own. In a test file of somebody else change only a line that has to change because of your work, and say so.
- The plan had five builders. The rooms program is finished, so its rest (`server/rooms.ts` and the routes) went to money. "Games and AI" was divided: what a game does and how it is tested went to the engine, what a sentence means went to the pages.
- `ai/prompts.ts` belongs to the engine, because it speaks about code. Pages pass on what the creator chose, and that is in `settings.together`.

**What one needs from the other,** so that nobody has to wait:

| From | For | What |
|---|---|---|
| money | pages | `gameDetail().together` comes from `waysOf(settings.together, manifest.rooms, versions.rooms)` in `rooms.ts`. The studio calls the same function for what is not saved yet. `here`, `inRooms`, `playWith` and `winNow` are filled by money. The bodies and answers of the four routes stand in `rooms.ts` |
| engine | money, pages | `versions.rooms`: `works` or `broken` for each version. Null is "never tested", and then nobody plays it together |
| pages | engine | the page passes packets on without looking into them. `RoomSetup`, `RoomToGame`, `ROOM_FRAME_SAYS` and `roomRules()` in `rooms.ts` say what a frame for a room hears and may say |

Until the others are ready: `rooms/kit/` plays whole matches in plain Node, and `npm run rooms:dev` with `ROOMS_URL=http://localhost:3400` is the real program.

## The next two, at the same time

Two people start from here: **A** makes the shooter a game for many, **B** makes progress stay. Each has files of his own, and in the shared ones only the part that is named here.

| | A: the shooter for many | B: saved progress |
|---|---|---|
| **Own files** | `games/templates/fps/`, `games/engine-real/`, `games/docs/together.md`, `games/docs/real-*.md`, `games/engine/room.ts`, `room-ui.ts`, `wire.ts`, `players.ts`, `src/lib/server/ai/plan-together.ts`, `tests/room-*.ts` | new: `games/engine/save.ts`, `src/lib/saves.ts`, `src/lib/server/saves.ts`, `src/app/api/games/[slug]/save/`, and the page side in a file of its own. All templates but `fps` and `racer`, `games/ENGINE.md`, `ai/wiring.ts`, `ai/policy.ts` |
| `games/engine/boot.ts` | only lines that begin with `room.` | before the game is built, the start and the end of a run |
| `games/engine/types.ts` | the part about rooms | one line for `save` |
| `ai/ask/can.ts` | `together` | `saves` |
| `ai/playtest.ts`, `ai/prompts.ts` | the room test, the paragraph about rooms | the pass with a save, the paragraph about saves |
| `src/lib/bridge.ts`, `types.ts`, `schema.ts`, `play.ts`, `backups.ts`, `package.json` | nothing. If something is missing, say so | yes, and as few lines as possible |

Closed for both: `ledger.ts`, `treasury.ts`, `rounds.ts`, `reconcile.ts`, `boards.ts`, `matches.ts`, everything in `server/fair/`, and `rooms/`. The part about winners is still being changed, so a line there would clash.

**A has to know**
- The shooter has the look `real`, so its rooms run with `engine-real`. A run alone in it is played again before the payment. So chance for looks and sounds is `luck()`, measuring is `watch()`, a timer for pictures is `soon()` (`engine-real/luck.ts`). Nothing that decides something may hang on what is drawn, on `onBeforeRender`, or on how far away it is. `npx tsx scripts/again-check.ts fps 2` shows it, `tests/engine-real-run.test.ts` counts the places.
- A seat counts only with real presses (`somebodyPlayed()`), and the bots of a room test press none. In a test about prizes give the seats `played`.
- Nobody can play a version together before our room test has written `works` into `versions.rooms`.

**B has to know**
- **A run that began with more than the defaults counts for nothing:** write it with `accepted = 0` and a reason of its own. Then boards, contests, rules and prizes leave it out already, and nothing about money has to change. The plan's column `carried` is not needed for that.
- The save comes in `setup`, so it is on the tape, and later runs of the same visit are played again with it. What the server hands out has to reach the replay with `fair_visits.setup`, or honest winners would wait. `isStale()` compares that setup with the settings of now, so leave the save out of the comparison.
- A room never gets a save and never writes one: `sessions.room <> 0`.
- How it was built stands in `SAVES.md`.
- `saves.db` is a second file. `backups.ts` lists by name what a copy has, and restore, `recover` and `forget()` in `launch.ts` have to know it as well. A copy without it must still come back.

## In which order

1. **The racer:** a race for up to 8. Points and coin rules count.
2. **Winning:** rules for the winner, players beaten, the prize of a match.
3. **The shooter:** teams of 4, then everybody against everybody, then last one standing for 8. After that the sentence "make me a multiplayer cod like pvp game and last one to survive wins fee pot" works from end to end.

When the racer runs between two real computers, stop and play it. The rest follows only if that feels good. What comes after the shooter is in section 11 of the plan, and waits.

## Where the plan no longer fits the code

The code went on while the plan was written: rounds of minutes and hours, coins from rules every few hours, questions before the launch. The promises are the same. The drafts named here are not in this repository, whoever builds has them.

**For money**
- The drafts `patch1.mjs` and `patch2.mjs` were written for older files. Take the idea of each edit, not its search text. Of `patch2` these are done: the kind of the round, `isShortRound`, `titleOf` and the line in `bookRound`.
- `matchTakes()` works out what is left of the 20% with `leftOf24h`. Contests do it with **`shortLeft()`** now. Use that one, or both will share out the same coins.
- **`besideOf()`** says what else can leave the pot while a longer contest runs. A game with `matchPrize` has to count there like one with a short contest, or a daily contest shows a prize that matches can still take.
- Rounds of matches must not show up where contests and events are listed. `kind <> 'rules'` becomes `NOT IN ('rules','match')` in `games.ts` (three times), `play.ts` (once) and `earn.ts` (`PLAYED`). `waiting()` in `earn.ts` takes everything that is not an event, so it needs the same.
- `finishRounds()` in `rounds.ts` takes every round that is `running` and over, also a match whose result never came. It must never reach `settleWinners()`, because a match has no board. The query a bit above it, which finds the games with work to do, sees them too.
- `ranking()` in `boards.ts` treats `beaten` like `best` and does not look at `counts`. The server refuses both without a program, so fix this before `ROOMS_URL` is set anywhere.
- Rounds that began before this step have no `counts` in what they promised. They were promised to people who play alone, so for them it means `['alone']`.
- `settled_at` and `took_quote` of a match are written when it **begins**, together with what is set aside. `reconcile.ts` counts on that.
- After a restore a round `m-…` can be `done` and its winner written down (`prize_seats.came` is `'chain'`), while the match itself is still open or `lost`. So ask for the state of the round before you pay or give anything back, change it only `WHERE status = 'running'`, and never delete `prize_seats` of a match that has a reward. The draft of `release()` does not look yet.
- Every route of a run alone has to refuse a session with `room <> 0`. The walls stop it too, but then the player sees an error of ours.
- The switch that stops matches from counting (`BEFORE_WHY.rests`) is `matches` in `stops.ts`.

**For the engine**
- The walls and the types are for one row per version. When `rooms/room.ts` changes, versions have to be tested again: set `versions.rooms` back to null, do not add a column.
- **Write a manifest only with `manifestText()`** from `ai/policy.ts`. It leaves out an empty `rooms`. With it every paid build became a little dearer, and the first build of the starter credit lost one of its turns.
- `versions.rooms` is null for everything that was published until now, and for a game that came back from the chain. That is right: nobody has tested it.
- `parseRoomMessage()` comes into the engine through `bridge.ts`. It costs one kilobyte and no zod. Look for `ZodError` in `public/engine` after you import something new from `rooms.ts`.
- There are three engines to build (soft, blocky and real), and a room has to work in each of them. `tests/room-kit.ts` takes the one the game's `look` names.

**For the pages**
- `draftSchema` and the studio save with the same schemas, so nothing new is needed to send `together`, `counts` or `matchPrize`. Without a program the server answers `409 no_rooms`.
- `diffSettings()` and `diffEconomy()` in `rules.ts` do not mention `together`, `counts` and `matchPrize` yet. Players read that list, so a prize that changes has to be in it.
- `describeWhen()` and `describeContest()` have short sentences for `won` and `beaten`. Make them better if you like.
- `config.together` is true as soon as `ROOMS_URL` is set. It does not say that the program answers. That is `together.rests`.

## Rules that count for all three

- The money rules in [ARCHITECTURE.md](ARCHITECTURE.md). The two that are easiest to break here: a shown prize comes from the same function that pays, and what a browser sends never decides who has won.
- **The walls are not a test of your code, they are the last stop.** If one of them says no, the code before it is wrong. Never catch that error and go on.
- A wall that has to change is dropped and made again in `migrate()`. `CREATE TRIGGER IF NOT EXISTS` leaves an old one as it is.
- Copies, restore and `npm run recover` need nothing from you, as long as everything stays in these tables. The matches of a lost disk do not come back from the chain, only their prizes. Runs alone are lost in the same way.
- No page says bet, stake or jackpot, and nobody is called a cheater.
