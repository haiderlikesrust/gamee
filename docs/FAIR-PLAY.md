# Fair play: is a score real, and who gets paid

A score comes from the player's browser, and he can change his browser. So a place that pays belongs to a run that came out the same on our side.

**The answer in short.** Our side can play a run again and see the same score. It works for all eleven templates we have. A made-up score is worth nothing. A program that really plays well still wins, and nothing here stops it.

## What happens, step by step

1. **Pressing Play** asks the server for a seed, the number that decides all luck in a run. It is chance, for this run only, and nobody has seen it before. The clock of the run starts there. When no answer comes within 5 seconds the game starts anyway, and says that this run cannot win.
2. **During the run** the engine writes a tape, which stays in the player's browser. Every 20 seconds it hands in a **seal**: 64 letters that fit this piece of the tape and no other. For each seal the server sends a fresh number, and all chance from there on depends on it. So nobody can work out a run before it is played.
3. **After the run:** if nobody played, it earns nothing. If the score stands on a paid place, the page is asked for the tape. We only take it from the wallet of that run.
4. **After the round** the worker plays the runs on the paid places again. A run that comes out the same keeps its place. Any other run has none: everybody behind it moves up at once, and its wallet falls back to its next best run.
5. **When all paid places are proved,** the round is settled and paid. No coins are set aside before that, and nothing stays locked for anybody.
6. **Whoever would have won** with a run that has no place gets a line on the owner's list, with what it would have won. "Pay" is a new payment, see below.
7. **7 days after** the payment or the answer the tape is deleted.

**What has no place:**

- another score, or no tape within 75 seconds after we asked for it
- a tape that says something we never told the page: an item, a tier, a rule, a balance, another seed
- a run that does not fit our clock, was not sealed while it was played, slow motion, or a game that was stopped again and again
- an item that was used and never bought, or a tier for coins that were sold
- the presses of another player
- a run that we did not get to in time

Nothing else takes a place away. A new wallet, or the same connection as another winner, only stands beside the line for the owner. A tape that comes late, while the round is not settled, puts its run back on the board.

**Short contests** need three players. Only those with a run that came out the same count as one, so nobody can make up the other two.

## The owner's list

Who looks is the owner, at `/admin`. Each line says what happened, what the run would have won, and what the pot can pay of it right now. No coins are set aside for a line. After 30 days without an answer it is closed, and the player reads that this was our fault. While payouts are stopped no line runs out.

**"Pay" is a new payment out of the same pot.** It makes a small round of its own that is over already, and that goes the way of every prize: it buys the coins, books them, asks again whether payouts are stopped, and sends them.

- It is never more than the line says, and all lines of one round together never more than that round could pay.
- It takes only what is free after everything that others were promised: contests and events that go on, coins from rules, the limits of 24 hours. No limit is raised.
- If the pot can pay less, the page says how much before the press. If it can pay nothing, the line stays.
- Nobody can be paid twice for one round. The name of the payment follows from the round and the wallet, so that is also true after two presses at once, a restart in the middle, or a restore.

**One press for many.** "Pay all that came out the same" is for runs we got to too late. "Pay all of this version" is for a game at fault. Whoever could only be paid in part stays on the list then, because nobody has read how much that would be.

**When a game is at fault.** If the runs of more than one in five players differ, and it is five players or more, or if our own test of the version differs, the admin page says so and has one press to pay all lines that are there only because of another score. No tape, a tape that does not fit and the presses of another player are never the fault of a game, so those stay on the list. Beside the press stands how many of these players never sent us a run that came out the same, and a warning when our own test of the version did. Such a game pays nobody before that press.

**When the list is full of made-up runs.** One press closes all lines of a version whose wallets never sent a run that came out the same. Runs with another score are only among them when our own test of the version is fine and at least 20 such players are new, because one honest run in thirty differs. The page counts 5,000 lines at once, and a press is about those. One round makes 500 lines at most, players we know first, then one wallet of each connection in turn. The page shows the first 100 and says how many there are.

**Every new version** is also tried once by us: two short runs, played again. If they differ, the version stays live, the studio and the admin page say that winners are checked by hand, and the AI gets it as a bug.

**Coins from rules** are counted again from the tape: every run of a wallet until one came out the same, then one in five by chance, and all above $3 or at the limit of a day. After a tape that did not fit, every run for 30 days. Coins that cannot be confirmed are left out of the payment and get a line. All others are paid.

## When hundreds of wallets come at once

Anybody can make a wallet for nothing and send a score. Two things must not happen then: an honest winner waits for long, or our machine is busy with nothing else.

**First what costs nothing.** Before anything is played, every new tape is looked at without a browser, for 5 seconds at a time: is it there, does it fit our clock, was it our seed, did somebody play, does it say something wrong, did we see the same presses before.

**Then in this order.** Players we know come before all new wallets, always. We know somebody who held at least one coin when the run began and still does, or who had a run in this game that came out the same. A tape that was changed ends that for 30 days.

- Among players we know: those with a run that came out the same first, then whoever has held the coin for longest. Whoever sent as many runs today that did not come out the same as others goes last.
- Among new wallets: one of each connection in turn. A connection with two wrong runs in a day goes last. Then the shorter run, then the better score.
- After 30 seconds of our machine in a day a wallet goes behind the others like it. After 30 seconds for one game the next game has its turn.

**A round does not wait forever.** New wallets have 4 minutes after its end, players we know 10. That clock stands still while payouts are stopped or our machine is broken. Nobody is cut off before the machine worked 45 seconds for this round, but after 15 and 30 minutes it is over in any case, and after two hours with a broken machine too.

**Whoever we did not get to** has no place in this round and gets a line. The run is still played, when the machine has nothing else to do. If it comes out the same, it stands at the top of the owner's list, and one press pays all of these.

**A made-up score keeps nobody's tape away.** We only ask for tapes that can win. How high a score has to be for that is said only by runs that came out the same. So rank 501 is asked too, when the 500 above have shown nothing.

*Tried* with a pretend machine that needs 6 seconds for each visit:

| Who comes | What happened |
|---|---|
| 500 new wallets: 100 each without a tape, with a copied tape, a changed one, a slow clock, and a true tape with a wrong score | The honest player was paid 264 seconds after the end. 44 visits were played, all others fell out without a browser |
| 300 connections, each with a true tape and a wrong score | Players we know were paid after 264 seconds. An honest player who was new, last in the line, was known to be right 26 minutes later, and paid with one press |
| 300 wallets that bought one coin a minute before | Honest holders were paid after 600 seconds |
| A flood in another game | Winners were paid after 24 seconds |
| 40 wallets in each of 12 rounds, for two hours | No round waited after its end. The machine was busy 44% of the time |

**What is left.** With tapes from hundreds of connections, an honest player who is new and holds no coin may have to wait for one press of the owner. One coin in the wallet, or one earlier run that came out the same, puts him before all new wallets. So nobody has to buy anything for it.

**20 times what you hold** is a switch for each contest and event, off by default. What is above it goes to the other places.

**Matches with other people** are not played again. The rooms program judges them, and they have walls of their own ([TOGETHER.md](TOGETHER.md), "Matches, and winners who are played again"). In a contest with a list for each way to play, only winners on the list of runs alone are checked.

`FAIR_PLAY=off` in `.env.local` switches all of this off, for a machine without a browser. `FAIR_TAPES_MB` (2048) is the room for tapes. When it is full, tapes that were already played again go first, the game with most of them before the others. That is the only case in which one goes before its 7 days. A player we know then also gets the room of new wallets. When nothing can go, no new tapes are taken, and those runs get a line on the owner's list. Contests that began before this was switched on are paid without a check.

## Playing a run again

**How.** The engine writes down all that comes in from outside: keys, mouse, fingers, gamepad, the time of every frame, the window, messages of our page. It writes the whole visit, because games remember things between runs. After each run the tape goes to our page in pieces, through a strict parser. The replay draws nothing. Whoever presses "Play" waits for the seed, a frame or two as a rule and five seconds at most.

**Result.** 180 fresh runs, 20 for each template, with many screens (412x915 to 3440x1440), frame rates (30, 45, 60, 144, stuttering), purchases, pauses and turned phones: **180 the same**. An earlier set had 173 of 178. Its two causes are repaired. So for these templates we expect fewer than 2 in 100 to differ. Programs played these runs, not people.

"Carball" came later: 36 of 36 the same, on 1280x720, 1920x1080 and 900x700, two of them whole cups of 203 and 240 seconds, the others of 40 and 75 seconds. Twenty cups with twenty different seeds also came out the same twice in the room kit, with everything that lies in the world.

Tapes from Chrome 158 came out the same in Edge 159 (60 of 60) and Chromium 160 (58 of 58). Of 60 visits with a tape broken on purpose, none gave a higher score.

**What the engine takes care of, also in code an AI writes later:** `Math.random`, `Date`, `performance.now`, timers, frames, gamepad, sine and powers, and chance used for drawing and sound.

**The realistic look** makes more or less smoke, steps and sparks on every computer, and a replay draws none of it. So its files take chance for looks from `luck()` and measure time with `watch()` (`games/engine-real/luck.ts`). `Math.random` stays for what decides something, such as where a bullet goes, and `tests/engine-real-run.test.ts` counts those places. Whether a soldier sees through smoke follows from the time of the run (`veil.ts`), not from what is drawn.

**What it cannot:** listeners for `touchstart` or tilt, asking how wide a text is, pictures that load during a run. `games/ENGINE.md` tells the AI. `npm run fair:games` checks the templates, and the playtest checks every new version of a game. A game that fails can still pay prizes, but only when the owner presses.

**Math in other browsers.** The language allows sine and powers to differ in the last digit. *Tried:* we changed the last digit of every fifth result in Chrome. With our own math (`sure.ts`) nothing changes. Without it no score changed in 18 short runs either, so it is an insurance. *Only assumed:* that Safari and Firefox do the rest alike. We had neither, and no real phone.

## Known only while it is played

**The rule.** A seal every 20 seconds, after a pause and at the end, about 200 bytes each. Each may be 15 seconds late, and 2% of the time played for clocks that drift. A game cannot be more than 5 seconds ahead of our clock either. The tape has to fit its seals, and the numbers on it have to be the ones we sent, at a moment when they can have been there.

**A connection that breaks.** Seals wait in the page and are sent when somebody answers. The game goes on, with the last number it has. Up to 45 seconds more are forgiven twice a day, for a wallet that had a run here that came out the same. Anything more goes to the owner's list, without blame. After a pause no fresh number comes with the pause itself, only with the first press after it, or somebody would have all the time there is to think.

**How far ahead somebody can see:** 20 seconds, and the 15 that a seal can be late. A wallet that uses up its forgiven time gets to 80, twice a day. The end of a run is always within the last piece.

**Same presses, another course.** *Measured:* the test player played seven kinds of games with real keys, and its presses were played again on courses with other numbers.

| Game | On its own course | The same presses on another | |
|---|---|---|---|
| dash | 5,733 | 352 | 6% |
| puzzle | 40,755 | 2,335 | 6% |
| fps | 5,638 | 568 | 10% |
| slasher | 6,650 | 1,586 | 24% |
| runner | 5,393 | 1,449 | 27% |
| racer | 2,780 | 938 | 34% |
| blocks | 537 | 483 | **90%** |

Averages of three runs of 45 to 60 seconds, each on three other courses. "Cards" and "towers" could not be tried like this, because their test player acts on the game and not on the keys.

**"Blocks" and "towers" are the same for everybody.** The land, the quest and the waves are fixed, and chance decides little but animals and gifts. So a good way through them can be worked out at home and then be played in real time, by a person who knows it by heart or by a program. The seals only make sure that it takes the time of a real run.

## The test player is not in what players get

Every version has two files. `main.js` is for players, `test.js` is ours: the same game with its `bot`. The engine exists twice as well: `public/engine` has no way to ask a bot, `engine-test/` has one and lies outside of everything the site serves. `ai/tester.ts` takes the bot out with a parser, puts empty stubs in place of `bot.js`, and refuses a file that still asks `ctx.bot`. The playtest, the test of our own (`own-test.ts`), the hourly visit, clips and the check before a launch use `test.js`. Bots that fill seats in a match belong to the game and stay.

**Versions from before** had one file with everything in it. When the worker starts, or when somebody opens one, it is made again from its stored source and tested again. Tapes from before are played with the file they came from.

*Searched on a running site*, for all nine games, for the nine that our pretend builder had made of them, and for two versions from before: no `bot`, no `ctx.bot`, none of the names that only the test player uses, and `test.js` and its engine answer 404. Computer opponents (rival karts, the other card player) are part of the game and stay in it.

## How much luck is in a game

Everybody gets another course, so a course must not decide who wins. `npx tsx scripts/luck.ts` lets the test player play 40 courses three times each, two minutes long. He looks away now and then, so no two runs are alike. **Too much** is when both are true: the best tenth of the courses brings more than 1.5 times the worst, and the course explains more than a third of the differences.

| Game | Best tenth of the courses against the worst | Of that luck alone | Share of the course |
|---|---|---|---|
| puzzle | 1.62 | 1.34 | 9% |
| dash | 1.61 | 1.44 | 20% |
| runner | 1.44 | 1.27 | 21% |
| towers | 1.10 | 1.10 | 85% |
| slasher | 1.49 | 1.07 | 1% |
| cards | 1.93 | 1.00 | 0% |
| fps | 1.50 | 1.00 | 0% |
| racer | 1.44 | 1.00 | 0% |
| blocks | 1.44 | 1.00 | 0% |
| carball | 37.75 | 1.00 | 0% |
| royale | 2.19 | 1.00 | 0% |
| football | 1.79 | 1.00 | 0% |

In "carball" the best tenth is so far from the worst because two minutes without a goal are worth next to nothing. The pitch and the rivals are the same for everybody, and none of the difference came from the course. It was measured with 24 runs, and so was "football".

"Of that luck alone" is what stays when the differences of his own play are taken away. In "towers" nearly nothing differs, so the little that does comes from the course. "Puzzle" and "dash" were played six times on each course. "Royale" was played on 16 courses, whole matches of up to five minutes. There a run is won or it ends early, so two runs on one course differ by half.

**"Dash" was too much**: 2.5 times between the best and the worst courses, and two thirds of all differences came from the course. Goals, climbs and rows were thrown like dice. Now they come from a shuffled bag that is filled again when it is empty, so every run has the same number of each and only the order is luck, and the goals come in the same order for everybody. `games/ENGINE.md` tells the AI to do the same. Games that were built from "dash" before keep the old way.

*Not sure in this:* it is the test player who plays, not people, and with 120 runs for each game the share can be wrong by about ten points. "Puzzle" had 0%, 25% and 9% in three measurements.

## What it costs

- **Tape:** 10 to 24 KB a minute in the trials. A mouse that never rests makes 92 KB in five minutes at 60 frames, 217 KB at 144.
- **Player:** at most 0.2 ms more for each frame.
- **One check:** a run plays about 50 times faster than real time. With loading, one visit takes 2.5 to 3.5 seconds of processor, and 0.6 GB (headless) to 1.2 GB of memory. The realistic shooter is slower: a visit of one to two minutes took 5 to 9 seconds.
- **A small server** *(assumed: half as fast as our PC, one core, half of it free)*: about 6,000 short visits a day, or 1,700 of ten minutes. That is 600 or 170 contests with ten winners.
- **Waiting.** `npm run fair:check` plays a contest from the first press to the payment, with real browsers. Winners were paid 14 to 16 seconds after the end, before this it was 12. Ten of those are the time in which late runs still count. The replays of three winners took 2.4 to 3.8 seconds together. The whole site with three games at the same time and five players in each, twice: the honest ones were paid 11.0 and 11.3 seconds after the end, because a run that still stands three minutes before the end is played again before the round is over. Nobody else was paid. Later with nine games and contests of ten minutes: ten prizes, half of them within 11.3 seconds, the last after 12.3. After the owner pressed "Pay" it took 0.8 seconds. Since places have to be proved, with real browsers again: five players of whom the first sent a made-up score, the four behind him paid after 12.0 seconds. Four players whose tapes came only after the end, all paid after 12.0 seconds. A game that hung on our side for all three of its players: nobody could be proved, and after 191 seconds the round was over with three lines for the owner.
- **A game that hangs or eats memory** only harms itself. A visit that hangs is stopped after 20 seconds and an eighth of its length, so another game waits that long once. A browser that holds more than 3 GB is closed: a page that took 5 GB was gone after 2.4 to 4.5 seconds. Everything gets a second try, after all others, then it has no place and gets a line on the owner's list. Rounds that are over come first in the line, then the games that used least of it: a game goes one step back for every 30 seconds, and half of that is forgotten every hour. After 30 seconds the next game gets its turn.
- **Limits for tapes:** 2 MB for one, and no more than 64 KB and 4 KB for every second since the run before. 64 MB a day for one wallet, a quarter of `FAIR_TAPES_MB` for one game, all of it for all, and 1 GB of the disk always stays free. A tape that is longer than the time we saw go by is not played.

## What the page does

- **Seeds.** Pressing Play asks for one. Whoever asks again gets the same one with the same time, and a wallet that asks for a newer one can no longer begin with the older. Without a server the game still runs, but that run has no seed of ours.
- **Tapes** stay in the memory of the page, 32 MB at most. The page sends one only when the server asks, at once after the run, so a tab that is closed a moment later has sent it. A run of half a minute was 2 to 4 KB.
- **Tried in Chrome** with a real game and a pretend server, also one that answers after 1.5 seconds, refuses a tape once, or is left by a link: every tape came, and all five we played again gave the same score.
- **A bad connection.** The end of a run is sent again until somebody answers, for ten minutes. So are bought things and rules, and nothing is counted twice. The page tells us how long it could not reach us or the phone slept, and that time is taken off our clock, three times a day for one wallet in one game.
- **A change in the middle.** When a creator changes the settings of the game, a page that is still open loads it again before the next run. The same for a new version, when the page is older than an hour. Without that somebody could keep an easy old version open and win with it. The run that was going on still counts.
- **Every new version** is played twice in its playtest. All eleven templates come out the same.

## Honest winners whose run differs

**How often an honest player waits.** *Measured* on the whole site with real browsers and all nine kinds of game: 130 honest runs by random hands on keys, mouse and glass. Among them laptops that stutter, phones that turn and get a call, tabs in the background, somebody who buys in the middle, and connections that break at the end. 31 had no points or stood too low, so nobody asked for a tape ("fps" and "blocks" most of all). **99 were played again and 97 came out the same.** The two others were tabs in the background: the replay guessed wrong which button had the keyboard. The engine writes that down now. Since then 15 of 15 phones and tabs were the same. So we expect 3 in 100 or fewer to lose their place that way. *Not real in this:* the hands were programs, no real phone took part, and Chrome without a window never hides a tab, so the trial told the page that it was hidden. Eight more runs do not count: in four the trial had not told the tape about a call, and in four our own test player reached into the game without a key.

**With the seals**, *measured* again in the same way: 67 runs were played again and 66 came out the same. The other one was not honest play: in the card game our test player acts on the game without a key. Everybody whose connection held was in time. One that was gone for 18 to 40 seconds in the middle of a run was forgiven all nine times, and so was a phone with a call of up to 55 seconds. Four whose connection was gone from the middle of the run until after its end, for more than a minute, go to the owner's list. The seals of four in seven weak laptops told another moment than their tapes. That was a mistake of ours, it is repaired, and all of the next eight were right.

**What happens to them.** The place and the prize go to the next player, at once. The run gets a line on the owner's list with what it would have won. The player reads: "We played this run again and got another score. That can be our own mistake. The prize went to the next places. A person looks at your run, and if it is right you get up to 1,200 COIN from the prize pot. You need to do nothing." After the press: "We looked at your run and sent you 1,200 COIN." Nobody is called a cheater, also not in our own list. If one game differs often, the game is at fault: pay its winners.

The amount says "up to", because no coins are kept for it. A pot that is empty by then pays when there is something in it again.

## The rules, with numbers

Simulated: one contest a day. Small: 10 players, prize $20. Middle: 50, $1,000. Big: 200, $1,000. *Assumed:* honest players hold about $5 (small) or $15, widely spread.

| What a cheater does | Small | Middle | Big |
|---|---|---|---|
| Before all this: writes his score, 10 wallets, coins for $0.30 | $20 | $1,000 | $1,000 |
| At most 20 times what he holds, coins for $0.30 | $6 | $6 | $6 |
| the same, coins for $100 | $20 | $1,000 | $1,000 |
| Held back by signs, does not know them | $0 | $0 | $0 |
| Held back by signs, knows them | $20 | $1,000 | $1,000 |
| Played again, writes his score | $0 | $0 | $0 |
| All rules, a program as good as the best sixth, coins for $100 | $17 | $516 | $123 |
| All rules, a program as good as the best 2 in 100, coins for $100 | $20 | $905 | $705 |

**1. Somebody played.** At least 3 presses or seconds with movement, and one in every 5 minutes. A slow puzzle and a player with one switch stay above that. Ten idle windows took $5.50, $96 or $28 a day before, now nothing. A program that presses keys is not stopped. The same line counts for a seat in a match. The player reads: "Nobody played in this run, so it earns nothing. Press, tap or move at least 3 times, and at least once every 5 minutes."

**2. Hold for your prize.** Only where the creator has switched it on. The smallest amount from the run until the payment counts. So the same coins cannot serve ten wallets, and a new player need not wait. What is above the limit goes to the other places. In small games nobody loses. In middle and big ones 17% of the winners get less. 5 times would hit half of them. Use the lower of today's price and the average of the last day, or a cheater lifts the price first. The player reads: "To win 1.5 SOL, hold coins worth 0.075 SOL from your run until the payment. With less you win up to 20 times what you hold."

**3. Odd signs** (a wallet younger than 3 days, the same connection as another winner) hold nothing up. They stand beside a line of the owner's list, and nowhere else. If one were enough, a third of all winners would wait *(assumed: 3 in 10 have a new wallet)*. In the table "held back by signs" means a rule we tried on paper and did not build.

Creators choose everything else.

## What stays possible for a cheater

- **A program that plays well.** The real hole that is left. Step 2 only makes it hold coins, which it can sell later.
- **A slowed-down game** is found when its clock is slower than ours by more than 15 seconds and 2%, when a third of it went by in frames that make it 3 times slower than real, or when it was stopped more than 10 times and more than once in 6 seconds of play. A weak laptop with four frames a second is 1.9 times slower. What stays below that passes: a game at half speed for 15 seconds, or ten pauses to think. A changed page can also say that the phone slept, three times a day.
- **Playing at home first** only works in games that are the same for everybody ("blocks" and "towers", see above). In the others the seed is not known before the run, and what is worked out later than it was sealed does not count: see "Known only while it is played".
- **Working out the presses while the run goes on.** What is left of the hole above: the next 20 seconds are known when they begin, and may be handed in 15 seconds late. A program can try as much as it likes in that time. *Tried* with "dash" and the program that had 7,355 points after 12 minutes when the course was known. On a known course it had 5,415 after 4 minutes. The same presses on the courses that runs really get: 643 on average, 1,655 at most, of 30. Then it tried while the run went on, with all the time that is allowed: 1,490 to 2,490 points in eight runs, 1,786 on average, and none was alive for more than 23 seconds. With the forgiven time as well, a minute late each time: 1,480, 1,670 and 2,070. Random hands make 1,158 to 2,783. So this program is worth no more than bad hands now. It is a simple one with one browser: more machines and a cleverer search would get further.
- **Our own test player** is no longer in any file that a browser can load. The source of this project is public, though, so somebody can read there how it thinks, and build his own from it.
- **Copying a winner.** Everybody has another course now, so the presses of one are worth little for another. The check is still there, but only for two runs with the same seed, and those no longer happen. In "blocks" and "towers" a copy would be worth something and is not found. Two runs are one when 17 of 20 presses of the shorter one have a press of the other within 60 milliseconds, and within 12% of the time between two presses. So presses that do nothing cannot hide a copy. The later one has no place, or the earlier one when the later was paid already. A copy with every press moved by up to 40 ms was always found, by up to 80 ms one time in four at most, by 100 ms never. Runs with fewer than 20 presses say nothing. But a tape only leaves the browser for our server, so he needs one of his own wallets for that. Two honest players who answer the same course with a spread of 40 ms were called a copy in 2 of 100 cases, from 60 ms on never, but with 30 ms in 78 of 100 *(2,000 invented pairs each)*. Nobody we know of is that exact on a picture; in a game that goes by the beat of music some are.
- **Looking for a lucky course.** Somebody can press Play again and again and only go on when the first 20 seconds look good. He sees no more than that, and each try takes a run and its time. How much a lucky course is worth stands under "How much luck is in a game".
- **A lie on the tape**, such as items he never bought. `tapeLie()` compares every message with what the server knows, so such a run has no place.
- **Taking the places away** worked before: five new wallets sent 9,000 points each and no tape, stood on all five paid places, and the honest player behind them got nothing. Now a score without a run that came out the same has no place, and he gets the first prize (`tests/fair-places.test.ts`). A made-up score still stands on the board for a minute or two, until its tape is due.
- **Making others wait.** Whoever buys a coin for each of hundreds of wallets and sends a true tape with each can make a round wait for up to 10 minutes after its end. A small game with fewer than three players that we know can lose a short contest that way: its prize goes on to the next one.
- **Making a game look at fault.** Five wallets that send wrong scores with a true tape can lift a game above one in five. That alone pays nobody: the owner still has to press, and beside it stands whether our own test of that version came out the same. If it did, look closely. There too stands how many of these players never sent a run that came out the same.
- **A back door in the game itself.** Its creator can win his own prizes. A replay does not see that.
- **Moments in rules** ("boss beaten") are claims too. A replay counts them, for the first run of every wallet, then for one in five and the large ones.

## Who knows what

| | Kept | For how long |
|---|---|---|
| Tape: every press, the size of the window, times | `data/tapes` | 7 days after the payment or the answer, which comes within 30 days. Not in backups |
| Engine an open tape was played with, version of the game | `data/engines`, `data/games` | as long as a tape needs it |
| Seeds, scores, results of the replay, times of the presses in a run | database | the times 7 days after the check, or longer while the round is open. The rest stays with the run |
| Runs that would have won: what, why not, who decided | database, and so in every backup | for good |

**After a restore** the decisions are there and the tapes are not. A run whose tape we lost has no place, and its line says that this was our fault. What was paid later is found on the chain, so nobody is paid a second time, neither with the same line nor with a place in that round. Lines of rounds that were settled after the copy was made come up again when the round is settled again.

Prizes that waited for the owner when a place could still be held went back into their pots, and each has a line on the list.
