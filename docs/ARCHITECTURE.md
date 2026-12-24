# Ploot architecture

Launch a coin on Meteora, get a 3D browser game that uses it as currency, and players earn that coin by playing. Trading fees pay for the prizes, and pay an AI to build the game and keep it working.

## The loop

1. A creator fills in two steps, in this order.
   - **The coin:** name, ticker, logo, description, links, dev buy.
   - **The game:** the prompt, who builds it (Claude or ChatGPT), whether pictures come from Higgsfield, and the rulebook: shop, tiers, groups, rules, treasury and dials (`CREATOR-RULES.md`). None of that is filled in for them.

   The server picks the template from the prompt. Words in the prompt settle most cases for free. A cheap model is asked only when they do not, and the answer is stored per prompt. When none of our games is of that kind, nothing is picked: the creator hears so and chooses the closest one, or waits.

   Before anything is signed, the server refuses what nobody could build (`open_kind`, `open_words`, `open_wish`, `open_line`: "The lock" in `QUESTIONS.md`) and builds the first version (below).
2. They sign one transaction. It creates the coin on a Meteora Dynamic Bonding Curve: $2,000 start market cap, $30,000 bonding market cap, 3% trading fee.
3. The coin and a playable template version of the game go live together.
4. Every trade pays the fee. Meteora keeps 20% of it. The rest is split 50/50 **on-chain by Meteora's program**:
   - pool *partner* = the keeper, claimed with receiver `OPS_WALLET` (funds the OpenRouter card)
   - pool *creator* = the game's own treasury wallet
5. The worker claims fees and credits the game's ledger. The treasury's half is divided over its pots by the creator's plan (see "The treasury"). When a milestone is funded, the AI builder runs, playtests the result in headless Chrome and publishes a new version. A creator can change the order, the sums and much more, and can look at a version before players get it: [DIRECTOR.md](DIRECTOR.md).
6. Every hour, or when its turn comes if there are more games than that leaves time for, the worker bot-plays the live version, collects crash reports and player bug reports, and runs an AI fix job if anything is broken and the game can afford it. A report from players only counts once two people sent it (see "Who counts as a person").
7. After bonding, liquidity moves to Meteora DAMM v2, permanently locked half and half, and keeps paying the same fee to the same two places.

## A game that runs, before anybody signs

- **Built before the signature.** `prepareLaunch` publishes version 1 before it asks the chain for anything to sign. When the build fails, the answer is 503 `not_built`, nobody signs, nothing is paid and nothing stays behind. Going live only switches the game on, so a coin cannot be live without a game.
- **An abandoned launch leaves nothing.** `forget` removes its files, versions and events. `sweepLaunches` does that an hour later for whoever never signed. A file that is busy keeps the row, and the next sweep tries again.
- **Every starting game is tried once per version of its files.** The worker (`ai/health.ts`, loop `bases`) builds one at a time, opens it in the headless browser and plays 10 seconds. A failure is tried a second time at once, and again every hour. The result stands in `kv` under `base:<id>` with a hash of its files and of the engine (`ai/base-state.ts`), so a repaired file gets a new chance at once. The files are sorted by the numbers of their letters, and no path or date goes in, so the same files have the same hash on every machine.
- **What was played before the release is not played again.** `npm run templates:prove` plays the games on a computer with a graphics card and writes their hashes to `games/proven.json`. A game whose hash is in there counts as opened everywhere, also when this machine once said otherwise. `tests/proven.test.ts` fails when the list is out of date.
- **One that fails is not offered and starts no coin.** `templateProblem(id)` says so, and with it everything that asks `templatesOnDisk()`: planner, create page, home page, launch. Slow is not broken: a playtest without a graphics card says little about speed. So the hourly check files nothing about it, and a build is only refused when the version it began from runs twice as fast on the same machine and one picture costs much less processor time.
- **A loop is told from a slow machine by processor time, not by the clock** (`ai/pulse.ts`). The browser says from outside the page how much of it the page has used. In an endless loop it uses 20 seconds and answers nothing in between. On a slow machine it answers late, or waits and uses nothing. A game that never gets ready has used 60 seconds, or nobody works on anything any more. When none of this is clear after eight minutes, `playtest` throws `TooSlowHere`: a build waits with its files and its tries, the hourly check and the rollback file nothing, and no game goes off the list.
- **The browser stands behind the worker.** Every process of it, on Linux every thread, gets a lower priority (`stepBack`). That needs no rights.
- **Without a browser** a clean build is enough. The admin page then says that nobody has opened it. A game the worker has not got to yet can be launched too, because it was built for that launch.
- **The admin page** lists all of them under "Starting games", and warns when one does not run.

## Processes

- `next` serves the site and API. It never calls an AI model except a cheap one: for the planner (`ai/plan.ts`), which picks the template and suggests the economy when the words of a prompt do not settle it, and for the questions before a launch (`ai/ask`, see QUESTIONS.md). It never runs builds. `src/instrumentation.ts` runs once when it starts. It lists missing settings right away, and until they are there every request fails. It also warns when a real chain has no RPC address for browsers, because wallets cannot connect then. Then it works out the cards of all coins, so nobody has to wait for the first list.
- `worker/index.ts` does everything slow or scheduled: chain sync, fee claims, builds, hourly autofix, copies of the data, the comparison of the books with the chain, and everything that leaves a treasury: a look for rounds that are over every 2 seconds, payments every second, the burn and build pots every 5 minutes. Exactly one instance (enforced with a kv lease). Without it money waits, and nothing is lost.
- `rooms/index.ts` (`npm run rooms`) connects people who play one game together. Not part of `npm start`, no database, no wallet, and it never imports `src/lib/server`. `room.ts` is one room without a network or a clock of its own, `lobby.ts` all of them, `server.ts` the connections. `rooms/kit/` plays whole matches with pretend people in plain Node. The contract is `src/lib/rooms.ts`, running it is `docs/ROOMS.md`. The site knows it by `ROOMS_URL`. Without that setting every game is for one player. Who builds the rest is in `docs/TOGETHER.md`.
- The first two share `data/ploot.db` (SQLite, WAL) and `data/games/`. `db.ts` creates missing tables at the start of either process. A new column on an existing table goes into `SCHEMA` and into `migrate()`, so older databases get it too. Restart both after such a change.

## Money rules (do not break these)

- Only `src/lib/server/ledger.ts` writes the `ledger` and `pots` tables. Every entry has a unique `(kind, ref)`, so repeats are ignored.
- USD is integer micros. Lamports and coin amounts are `bigint` in code and decimal strings in SQL and JSON. Never put them through a float.
- A game can only spend what its own coin earned (plus the starter credit).
- Before each OpenRouter request the builder checks that its worst-case cost fits in the job's remaining budget, and lowers `max_tokens` if needed. After each request it records the exact `usage.cost`.
- What a creator puts on the plan is paid like every step, from what the coin earned for building. The page shows the most it can cost before, and the job never gets more. Nothing on the plan can pay a wallet.
- Client input never decides an amount, price, discount, tier, balance or winner. A score of a run alone is only a claim. Coins follow after our own side has played the run again: `treasury.ts` sends nothing that `cleared()` in `fair/prizes.ts` did not let through.
- The AI never touches `economy`. It is stored in the database, edited only by the creator, and passed to the game at runtime. An item that somebody bought or earned cannot be removed or made weaker, and once a limited one was sold its number only goes down (`keepSold` in `shop.ts`).
- Higgsfield is not on OpenRouter. It has its own key and its own balance. Its estimate endpoint gives the exact price before each request, and that price is charged to the game like any other spend.
- With `CHAIN_MODE=demo` and `AI_MODE=openrouter`, play money would pay for real AI. `DEMO_AI_LIMIT_USD` caps what the whole site may spend that way.

## The treasury

Every game has one treasury wallet and four pots in the books: prizes, events, build and burn. What each is for stands in `CREATOR-RULES.md`.

- **Pots.** `post()` books an entry and divides it over the pots in the same transaction. SOL from fees follows `treasury.fees`, coins from the shop follow `treasury.shop`, and everything else names the one pot it belongs to. What a division leaves over goes to the largest part. So the pots of a game always add up to `treasury(gameId)`, in SOL and in coins, to the base unit. `tests/money.test.ts` checks that after each of a thousand random steps.
- **Free money.** `free(gameId, pot)` is what a pot holds minus what is promised: prizes that are booked and not sent, rounds that have set their prize aside, and moves on their way. Only free money is spent, and never more than the wallet really holds (`shortage`).
- **Rounds.** A row in `rounds` is one round of a contest (10 minutes to 4 weeks), one event, or one day or some hours of coins from rules. Its rules are copied in when it starts, so what a creator saves later counts from the next round. It goes `waiting`, `running`, `paying`, `done`, and an event can be `called_off` while it waits. Entering `paying` fixes the winners and the money in one transaction, before anything is sent.
- **When rounds are looked at.** `games.next_round` is the next moment at which something starts or ends, and `dueGames()` asks for it with one indexed query, so games with nothing to do cost nothing. Eight games are finished at the same time and eight payments sent (`LANES`). A game that fails is left alone for 30 seconds. With the demo chain a round is "sent" 10 to 13 seconds after it ends, and 10 of those are `COUNTED_AFTER`. A real chain adds a confirmed purchase and a confirmed payment. Pretending that each takes 1.5 seconds, that is 13 to 16 seconds for one game, and 800 rounds with one winner each, from 200 games that end in the same second, are all sent after 3 minutes and a quarter. This has not been measured on a real chain.
- **What may leave in 24 hours.** `limits.ts` has the numbers, `taken(gameId, at)` adds up `took_quote` and `took_coin` of the rounds settled in the last 24 hours. It counts at the moment the winners are fixed, in the same transaction, so two rounds that end together cannot both use the same room. A purchase that did not happen is taken off again. Rounds that started before there were limits for the whole pot have `capped = 0` and pay what was promised.
- **Whoever began first comes first.** Rounds share one pot and its limits. `contestPrizes(gameId, pot)` goes through all that run in the order in which they began, and each one keeps room for those before it, also when they end later. So a creator cannot add a contest that ends sooner and leave the players of an older round with nothing. `rounds.beside` is what short contests and rules were allowed to take when a round began. The pages and the payment call the same function, so what is shown for all rounds adds up.
- **No round begins in the past.** A round begins where the last one of its contest ended. When that is more than 10 seconds ago, because the worker was away or the contest was not in the plan, it begins now. Whole days and weeks begin at their next midnight or Monday. A run that ends opens rounds too, so nobody's run is lost.
- **Two workers.** The lease keeps them apart, but one can fall asleep and wake up. So everything that a worker decides is checked again in the transaction that writes it: a round is settled only while it runs, bought for once, and booked only while it is being paid.
- **No price for SOL.** Buying the coins of a prize does not need it. Syncing, fee claims and the build pot do, and they wait.
- **Old rounds.** Every contest of ten minutes makes 144 rows a day. Those shorter than a day that paid nothing are deleted after two days (`forgetRounds`, every hour), except the newest of each contest and everything a winner may still have to sit out for. Rounds that paid stay for good. Pages only ask for open rounds, the last twelve rounds that somebody won and the last four times that rules paid (`results()` in `games.ts`, at most 50 players of each are sent), each through an index, so a million old rounds do not slow them down: the data of a game page takes 2 to 5 ms, and about 20 ms when none of it is in memory.
- **Moves.** Buying coins, burning and paying for building are written to `moves` first, each with an id of its own. The chain layer does the same id once, however often it is asked. A move is deleted in the transaction that books it. When the chain says no before sending (`NOT_SENT` in `treasury.ts`), the money stays in its pot. When the outcome is not known, the move stays and is asked about again. After two hours a round no longer waits for its coins and pays with those it has.
- **Prizes.** A row in `rewards` is owed from the moment it is written. Its id is the round and the place, so nobody can be paid twice for one round. `waits` is 2 (`NO_COINS`) while the treasury has too few coins for it, for example after its owner took some out. Such a prize stays owed, is shown like that, and is paid when coins come back.
- **A round waits for its places, not a prize for its check.** A round that is over stays `running` until every paid place belongs to a run that came out the same (`provedYet()` in `fair/places.ts`), or until its time is up. No coins are set aside before that, so a run that cannot win locks nothing. Runs with `fair_runs.out` stand on no board, and runs with a line in `fair_late` count in no place of that round. `cleared()` in `fair/prizes.ts` still asks once more right before the payment. If something turned out in that second, `rewards.status` becomes `back`: no coin moves, it is not owed any more and is free in the pot it was in.
- **A payment that comes later.** Whoever would have won without that has a line in `fair_doubts`, with what it would have been. The coins are not set aside. When the owner says yes, `payDoubts()` makes a round of its own, `<game>-p-<line>`, status `paying`, `contest_id` `later!`, with one winner and with money that is free at this moment: at most what the line says, at most what `laterTake()` in `limits.ts` leaves after everything that running rounds, events and rules were promised, and after the limits of 24 hours. From there it goes the way of every round: `buyPrize`, `bookRound`, `cleared`, `payPending`, `settleMove`. The id of the line follows from the round and the wallet, so the unique `(kind, ref)` keeps it from being paid twice, also after a restore. See FAIR-PLAY.md.
- **The chain has the last word.** See "The books and the chain".
- **Who can win.** Never the creator and never the treasury. `minHold` is looked up on the chain when the round ends, and once more for all winners at the same moment, so one stack of coins cannot be passed around. Up to 5,000 places are looked at, because empty wallets with high scores cost nothing. Rounds are counted 10 seconds after they end (`COUNTED_AFTER`), so a run that ended in the last second is in them.
- **The plain score.** `runs.plain` is the score without boosts. The server knows every boost of a run (tier, groups, items used), so `plainScore` in `play.ts` bounds what the game reports, and a game can only make it lower.
- **Coins from rules.** `rule_hits` has every time a rule came true: `waiting` while its run is open, then `counted` or `void`, and `closed` when its day is paid. The walls are in `rulebook.ts`: an open run of that wallet, the right tier and group, the limit, an accepted run of 30 seconds or more, five a day per player, and `rulePay.share` percent of the prize pot in 24 hours for all together. `rule_hits.day` is the start of the round a claim is paid in, midnight or some hours of the day. One claim counts for at most what the whole day can pay, so a giant rule cannot push everybody else to nothing. A rule that would only have given coins is not used up by a run that was too short or by somebody who may not have coins yet.
- **Runs.** A wallet has one open run per game. A new one closes the others, also those in other windows. A run never counts for longer than the length the creator has set (`sessions.minutes`). A tier that was sold boosts a game for five more minutes at most.
- **Tiny prizes.** The first coins a wallet ever gets need an account that costs about 0.002 SOL, and we pay for it. A prize worth less than 0.02 SOL waits (`rewards.waits`) until the winner holds some of the coin. The player's card says so.
- **Dust.** Purchases below 0.001 SOL and prizes below one coin are not made. The burn and build pots save up to 0.01 SOL and move once an hour at most.
- **Lines that players read** go through `wording.ts`: no web addresses, no names that belong to others, nothing that sounds like this site, its support or a wallet, also when it is written with invisible, foreign or missing characters. The name and the description of a coin, bug reports of players and the notes of the AI go through it as well. Crash reports are sent by browsers, so one that does not pass is shown as "The game stopped with an error."
- **The site’s own coin** is a coin like every other. The server setting `PLATFORM_MINT` names it by its address, `platform.ts` reads it, and `GameCard.platform` is true for this one coin only. `explore.ts` puts it first in every order, and a search or a filter still leaves it out when it does not match. A wrong address counts as not set, and the log and the admin page say why. The admin page cannot change it. The gold look lives in `src/components/gold.tsx` and is used only where `platform` is true. Names and tickers that sound or look like the site are refused, also in letters of other alphabets, boxes and emoji (`SHAPES` in `wording.ts`), and so are a pin in a name and a description that says it is the coin of this site. Wallets in `ADMIN_WALLETS` may use the name.
- **Volume over time**: the chain only tells the fees of a coin’s whole life. Every look at a coin (`syncGame`) writes what is new since the last look into the hour of that look (`traded.ts`). `traded_until` is what was seen so far, `traded` holds one line per coin and hour, and `site_hours` one line per hour, also when nobody traded. So the lines always add up to what the chain says: after a stopped worker or a restored backup the next look catches up, and the hours in between have no line in `site_hours`, which the chart shades. What a coin had traded before the recording began is one number without a time. The same goes for a coin that was put back from the chain when the chain no longer knew its launch (`kv` `recovered:<game>`, `ageless`).
- **Candles** (`candles.ts`) are made of the trades themselves. Every look at a coin compares the lifetime fees of its pool with the fees of the trades that were read. The same number means nobody traded, and nothing is asked. Otherwise the reader lists what touched the pool since its last place (`newTrades`) and reads those transactions (`readTrades`): Meteora’s own swap event has the price after the trade and its exact fee, and afterwards the fees must add up again. The place (`candle_state`) and the minutes (`candles`, in SOL, with the SOL price beside them) are written in one transaction, so a trade counts once, also after a crash, with two processes at work, or in a restored backup. At most 60 transactions are read per look and coin, and 1,200 a minute per process. When more than 600 wait and they come faster than they can be read, 60 of them are read as a sample. While trades are missing the looks themselves are kept, and those minutes are marked `rough` until the trades are read, or for good. A candle opens where the one before it closed, because a pool only moves when somebody trades. Minutes are kept for 8 days, quarters of an hour for 90, hours for ever: a coin that trades every minute takes about 2 MB a year. A coin from before there were candles gets rough ones from `prices` at its first look.
- **The stats page** (`stats.ts`) reads nothing but these books. The worker works all four spans out once a minute and leaves them in `kv`, and everybody gets that answer. The ledger and the runs only get longer, so each process reads them once and then only what is new. Dollars are always at today’s price, like on the page of each coin. A player is a wallet with a run, or a visitor of one day. The site’s own coin is gold in the lists and is not moved up. What the treasuries hold is the sum of all their lines, so moves by hand and gifts are in it, but neither counts as earned, burned or a fee. After a recovery from the chain alone (`fee.partly`) the part of the fees that is in no book is not called “not collected yet”, and what counts as spent before the records were lost is no cost of the AI.
- **The list of changes** is the `events` of type `rules`. `creator.ts` writes them in the transaction that saves the change, with the sentences of `src/lib/rules.ts`.
- A database from before the pots is translated once by `rulebook()` in `schema.ts`. Old economies are translated whenever they are read (`readEconomy`), until the creator saves.

### Matches with others

Everybody in a match has a run of his own, and its prize is a round of the kind `match` with the id `m-<match>`. All of it stands in `matches.ts`, and what a receipt is worth in `lib/matches.ts`, without a clock or a database.

- **Browsers only say which match to ask about.** Who sat in it, who left and who fell when comes from the rooms program, asked from server to server. The site opens a run for every ticket (`enterMatch`), so an answer about a run it does not know counts for nothing.
- **The countdown** (`startMatch`): balances of all at the same moment, then everybody's prize from `prizeOver()` in `earn.ts`. The largest is set aside and counts for the 24 hours from then on. `winNow` on the page comes from the same function.
- **The end** (`overMatch`, by any page or every 10 s by the worker): ends all runs in one step, then points, rules and the prize. The winner gets exactly the promised number of coins. They are bought for the SOL that was set aside and never for more, and the rest is free again.
- **An idle seat earns nothing**, by the same line as a run alone (`somebodyPlayed()`). What somebody did stands in the receipt as `played`.
- **It is never played again.** A room session has no seed of ours, no tape and no line in `fair_runs`. How that fits with contests that have both: [TOGETHER.md](TOGETHER.md).
- **No answer** frees nothing and pays nothing. A program that has forgotten the match closes it as `lost` and uses nothing up. After two hours the money is free in any case, and after three the match is closed.
- **After a restore** the program may tell us again how a match ended that was settled and paid before the disk died. So `overMatch` waits until the books are compared, the run counts at its real end and not now, and coins from rules that the chain shows as paid are not given again. Tested in `tests/match-restore.test.ts`, and by chance in `tests/worst-money.test.ts`.
- **A broken connection ends nothing.** Whoever comes back needs a new ticket, and with it a new run is opened. It ends only runs alone, never the one that sits in the match, also when his address or his session has changed (`startRun`, `runIn`). Whoever really begins something else, alone or in another match, was not there from then on (`parked`).
- **At most one winner** outside of "last". Two who say of each other that he was better have not beaten each other, and the first place goes to somebody who is above everybody else who could have won. When nobody else's screen has said anything, or they contradict each other, there is no win, no place and one sentence why (`silent`, `differ`, `even`, `apart`).
- **Sides.** A match in a format of its creator (`match.ts`) has a side for everybody, drawn by the program and told to the site in the countdown. `matches.format`, `seats.side` and `seats.party` keep it, and nothing about it changes afterwards. The whole prize is what one winner alone would get, from the number of rivals and never from the size of a side. `partOf()` divides it among the places, and each part among the people of a side. The parts never add up to more than the prize, and what nobody gets stays in the pot. A side that has only beaten computers gets nothing.
- **A private lobby counts for nothing** (`pointsCount()` in `matches.ts`): no points, moments, rules, days, contests or prizes, and the walls of the database say the same. A public lobby is chosen by its way to play and never by itself, so nobody can meet the wallets he wants to win over (`src/lib/lobby.ts`).
- **The chat** of a lobby goes from page to rooms program to page. The game never sees it, the database neither. `src/lib/chat.ts` has the rules for a line, `rooms/chat.ts` keeps them, `src/lib/server/chat-reports.ts` holds reported lines as files for 14 days. MULTIPLAYER.md has the whole of it.
- **Friends who came together** are one party. Only a code of a room of friends makes one, the site signs it, the program puts it on one side, and nobody of a party has ever beaten another one of it. The walls `side_known`, `party_stays`, `beat_rivals` and `prize_rivals` say the same in the database. Friends whom new settings tore over two sides are not written down as friends, and whoever sat on both sides neither beats his old side nor is beaten by it. `format_ends` keeps the release before from ending a match with a format, because it would write down winners without a place.
- **A goal in the creator's own words has no prize yet** (`goal.is === 'own'`, which only a game that an AI has built can have). It would need ten matches of our room test in which every screen said the same about who won (`worthOf()` in `match.ts`), and no such count is stored: `versions.rooms` only says `works` or `broken`. So `forPoints()` answers yes for each of them, in `startMatch` (nothing is promised, nothing set aside), in `judge()` (nobody has beaten anybody, so no "players beaten" and no rule for a win either), in `winNow` and on the pages. The players read why (`BEFORE_WHY.goal`). Points count as always.
- **What a prize uses up for the day:** a win, or being beaten. Whoever shares a win has used up both. A ticket from before midnight has the old value for its connection, and what that one has used up stays used up.
- **What the creator changes during a match** counts from the next one on: the prize, the coins to hold (`need` in the rules of the round), the rules, a new version, and playing together itself.
- `matches.worth` keeps what each one was told before and what he got, by run. The receipt goes after 30 days.
- The 32 cases in `tests/match-prize-cases.ts` run twice: with a pretend program that can say anything, and with the real one.

## The books and the chain

Our own records can be older than the chain: after a restore, after a crash between a payment and its entry, or when somebody used a treasury's key by hand. `reconcile.ts` reads what a treasury has done and books what is missing. It never sends anything.

- **Memos.** Everything we send carries one, `ploot:<kind>:<id>` (`chain/history.ts` lists them). A purchase carries its offer and a stamp that only our seed can make, so the item can be handed out although nobody remembers the offer. Never change these formats once a real coin exists.
- **Before every payment** `compareBooks(gameId)` asks for the signatures since the last look, usually one short RPC call per game and pass. When it gets no answer, nothing is paid. Rounds do the same before they fix winners.
- **Every ten minutes** the worker compares every game, also with the list of the coin account, where gifts arrive without naming the wallet (`comparePass`).
- **After a restore** all payouts are held until every game was compared. `kv` `db.copy` marks a file as a copy and is written into every copy and every recovered database. Opening such a file turns the mark into `books.held`, which `payoutsHeld()` reads. Nobody has to remember it, also when the file is copied back by hand. A raw copy without the mark is still safe, because of the look before every payment. After an hour, games that cannot be compared no longer hold up the others, and pay nothing themselves.
- **Money of the AI and a restore.** What a build costs is not on the chain. So every charge is also a line in `spent.log`, a file beside the database that a restore leaves alone, and in the places for copies (`spent-file.ts`). Nothing is built and nothing is painted while `books.held` is set, `replaySpent()` books what the copy did not know right before that ends, and `unknown` in the report is what the AI key was charged beyond it. A game that came back from the chain alone builds nothing until `level()` has counted what it had earned as spent.
- **The clock.** Rounds end by the clock of this computer. The worker compares it with the time on Solana once a minute (`clock.ts`), and while the two differ by more than 2 minutes, or nobody has compared them for 5, `openRounds`, `finishRounds` and `dueGames` do nothing. A day, a round or a limit that a wrong clock has left in the future is ignored.
- **Short rounds and a restore.** Copies are made every hour and a round can last ten minutes, so every copy misses some. What the chain shows of them is enough: the id of a payment has the contest and the minute in which its round began, so the round comes back as done, its winners stand in the results, and what it took counts for the limits of 24 hours. A contest that the copy does not know counts as a short one. Coins from rules that had moved on to the next hour are closed with the payment they came with (`claimed()`). Until the comparison is done, no page says that something of a round that is over is on its way (`mayBePaid()` in `earn.ts`). Tested in `tests/hours-restore.test.ts`, and by chance in `tests/worst-money.test.ts`.
- **What is booked.** A prize, buyback, burn or build payment under its own id, so the unique `(kind, ref)` keeps it from being booked or sent again. A claim of fees. A purchase, with its item. Everything else that the treasury's key signed is `by_hand`, and what somebody else sent is `sent_in`. Both show in the game's feed. `by_hand` takes money that nobody was promised first and prizes last. Coins that go to a winner by hand settle what that winner is owed.
- **A round that ended twice.** An older copy comes back, a round ends once more with its winners in another order, and later a copy from the first time is used. Then a place in that copy belongs to somebody else than the payment on the chain with the same name. Whoever got the coins is paid (`atItsPlace` in `reconcile.ts`), and the other one is still owed. In a contest the two change places, because the coins belong to the place. Coins from rules stay with whoever earned them. A match set aside one prize when it began, so there nobody else is owed one, and whoever our list had reads why (`taken` in `rooms.ts`). A place that was paid once is never used for another player (`freePlace` in `rounds.ts`). What was decided about the runs of a player ([FAIR-PLAY.md](FAIR-PLAY.md)) moves along with the player and never stays with the place, or somebody who waits for the owner would be paid with the yes of another. Tested in `tests/match-fair.test.ts`.
- **A move that was cut off** is only repeated while its pot still has the money (`letGo` in `treasury.ts`). After a move by hand or a restore, the wallet can hold enough while all of it belongs to winners. A move that was let go and arrives anyway is booked by its id.
- `kv` `chain.seen:<treasury>` is how far the reader got. It only moves past transactions that cannot be undone any more. An RPC without the full history cannot fill a gap that is older than what it keeps.

## Saved progress

What games keep for their players lies in `data/saves.db`, away from the money. A run that goes on from it counts for nothing (`carried`, `accepted = 0`). All about it: `SAVES.md`.

## Copies

`backups.ts` runs in the worker and in `npm run backup` and `restore`. The site only loads `backup-state.ts`.

- An hourly copy is the database (SQLite's own backup, in one step on a second connection) and the files that are newer than the last daily copy. A daily one has everything, with hard links for files that the day before had already. The same file means the same size and time, because after a restore a version number is used a second time.
- A copy is written as `<name>.partial`, its database is opened and checked, and only then it gets its name. `copy.json` in it says which site made it and what kind it is. Only copies of this site with that paper, that name and nothing else in the folder are ever deleted, and never one from `npm run backup`.
- The database runs with `synchronous=FULL`. That costs about 0.8 ms for each write, and a payment that was noted survives a power cut.
- Tapes (`data/tapes`) and old engines (`data/engines`) are in no copy, because they show how people move and are gone after days anyway. What was decided about a prize is in the database, so it is in every copy. A run whose tape is missing afterwards has no place and gets a line in `fair_doubts` that says it was our fault.
- `saves.db` is a second file and nothing depends on it: a copy without it is fine, and a restore leaves a healthy one alone (`SAVES.md`).
- A restore changes only names at the end, and puts them back when one fails. The stop switches in `data/stop` stay as they are. Files of games that the copy does not know stay too, and `npm run restore` then runs the finder of `recover`, which puts those games back.
- A copy says in its header that it has no `-wal` file. When `db.ts` finds one beside it, somebody has copied only `ploot.db` back after a crash. SQLite would mix the two, so the file is moved away first.
- A time in the future is one from a wrong clock. Such a copy is never deleted and never "the newest", and such a look at the chain does not count.

## Keys, stops and recovery

What the owner types is in `EMERGENCY.md`. How it works:

- **A treasury follows from its coin.** The key is an HMAC of `TREASURY_SEED` and the coin's address, and the id of a game comes from that address too (`gameIdOf`). So the seed and the chain are enough to find everything again. The label in `chain/keys.ts` must never change once a real coin exists.
- **Two seeds can stand side by side.** `TREASURY_SEED` is for every new coin, `TREASURY_SEED_OLD` for what has not moved yet. `games.treasury` says which wallet it is, and the key is the one that fits it. A `GameRef` carries that address.
- **One draft, one coin.** A wallet can sign and send a launch without this site ever hearing of it. So the page writes a launch down before the wallet opens, and `sameLaunch` in `launch.ts` answers the same draft of the same wallet within an hour with the same transaction, for as long as that can land. After that it looks for the pool, and only when there is none is there a new coin. `confirm` without a signature asks the chain the same way.
- **The keeper.** Our wallet for network fees also pays the curve of new coins. The worker writes down what is in it (`keeper.ts`), the admin page warns below 0.05 SOL, and the curve for today's SOL price is made ahead of time while people launch.
- **One seed or no launch.** Next and Node read a `$` in `.env.local` differently, so `env.ts` allows only plain signs in a seed. The worker also leaves the address of one wallet of its seed in `kv` `worker.seed`, and a website that makes another one launches nothing.
- **Programs that are started from here get `childEnv()`**, a short list of names, never the whole environment: the browser that plays the games, and esbuild through `withoutSecrets()`.
- **The stop switches** are files in `<DATA_DIR>/stop` (`stops.ts`). They need no database. Everything that leaves a treasury asks `payoutsHeld()` right before it sends, in the services and again in both chain adapters. What is refused with `payouts_stopped` is only late: never give it up.
- **Pages while payouts are stopped.** Rounds go on and end, but nobody is paid. `GameDetail.payoutsPaused` (`payoutsPaused()` for pages without a game) says so from the first picture on, and then no sentence may name a time for a payment: it is paid "when payouts run again" (`PayoutsPaused` in `bits.tsx`, tested in `tests/earn-paused.test.ts`). The pot still holds the money of the rounds that wait, so whatever shows what is left asks `waiting()` and `eventPrize()` in `earn.ts`, not `free()`. `waiting()` pays them on paper, in the order and with the functions of `finishRounds()`, limits for 24 hours included. Who won one of those rounds sees it under what waits for them (`comingFor()`), always as "up to", because their coins are only looked up when it is paid.
- **Keys only come out in `scripts/keys`.** No page, route or worker may import it, and a test checks that.
- **`recover`** lists every pool whose curve pays our keeper, keeps those whose earnings go to a wallet that our seed makes (`chain/find.ts`), and writes the missing games. The worker then books their history.
- **`move-treasuries`** hands over the right to the fees with `transfer_pool_creator` before bonding, and with the NFT of the locked position after it. Coins and SOL go in the same transaction (`chain/move-real.ts`). It reads from the chain what is left to do, so it can be run again at any time.

## Who counts as a person

Bug reports can cost a game money, and the site shows how many people played today. Both count people, not browser tabs.

- `sessions.visitor` is `<day>.<HMAC of the address>`. The key is `SESSION_SECRET` (with play money on a public address: `session.key` in the data folder, which the site makes itself, see `secret.ts`) plus a random part in `kv` that is replaced every UTC day, so an old value cannot be traced back to an address or matched to a later visit. The address itself is not stored with the session.
- `bug_reports` holds who reported a bug: the wallet, the visitor, or both. `bugIsCredible(bugId)` needs two wallets that started a run in this game, or two visitors of the same day. This goes for crashes and for written reports. Two wallets are easily made, so what only players have seen is fixed once a day, all of it together. What the bot saw itself does not wait. Wallets and visitors are never added up, because one person can be both. Two visitors are one person when the same wallet signed in as both that day, for example at home and on mobile data. Somebody who never signs in still counts twice on two networks.
- What the hourly bot saw itself needs no witnesses.
- `players24h` counts a wallet once, and a signed-out visitor once per UTC day.

## Security model for generated games

Generated code is hostile until proven otherwise.

- Served by `/api/play/[gameId]/[version]/...` with response header `Content-Security-Policy: sandbox allow-scripts allow-pointer-lock; default-src 'none'; script-src ORIGIN/engine/ ORIGIN/api/play/ 'nonce-X'; style-src 'unsafe-inline'; img-src ORIGIN/game-assets/ ORIGIN/api/play/ data: blob:; connect-src ORIGIN/game-assets/ ORIGIN/api/play/; media-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'` so it has an opaque origin even when opened directly.
- Framed with `sandbox="allow-scripts allow-pointer-lock"`. Never add `allow-same-origin`.
- Talks to the page only through `src/lib/bridge.ts`. No wallet access. A purchase always shows a host-drawn confirmation and then the wallet's own prompt.
- Published only after: static policy scan, esbuild bundle, and a headless playtest with all outside network blocked.
- The page in the frame is ours (`gameHtml` in `play.ts`) and runs a few lines before the engine. They let Tab out of the first and last button of any menu, so a game cannot trap the keyboard. The engine itself reports its sound button, so that one and the page's always agree.
- A game has two pages: `/g/<coin address>` (coin, trading, build progress, with the game in it) and `/play/<coin address>` (only the game, full window, can be installed on a PC). Both frame it through `game-host.tsx`. The address is the mint of the coin, `GameCard.mint`, and `gamePath(mint)` and `playPath(mint)` in `client.ts` are the only places that build these paths. The folders are still called `[slug]`.
- `/try/[kind]` runs a base game straight from its folder in `games/templates`, for everybody and without a coin (`src/lib/server/try.ts`). It has the same frame, headers and bridge as every other game. The page answers the game itself (`src/components/try/use-try.ts`): practice coins that are only numbers in that tab, no wallet, no run or score sent, and not one row written to the database. What earns some is an early moment of the game (`suggestedRules()` in `src/lib/try.ts` finds it by the name of its key, or takes the first minute). No coin can have the name of a base game or the ticker of the practice coins (`starterClash()`). A kind exists when its folder does. `starters()` in `src/lib/server/starters.ts` is the one list of them, with name, cover, clip and addresses.
- Games also have a short name from before that (`slug`). `src/proxy.ts` sends it, and an address with lost capitals, a space or a full stop, on to the right address before a page starts to answer. The API takes both. An address always comes first, a short name never has the length of one, and `wording.ts` refuses addresses in names and texts, so no coin can stand in for another.
- What players can earn comes from the server: `contests` and `rulePot` in `GameDetail`, `prize` and `rulePay` on a card (`lib/server/earn.ts`, `games.ts`). Every sentence about it is made in `components/game/earn.ts`. `/earned` lists what a wallet has earned in all games.
- A payment of coins from rules keeps the plan it began with. `rulePot.hours` is how long the one that runs collects, and `rulePot.older` says that the rulebook has another plan already, which counts from the next payment. A higher holding, and no coins at all, count at once.
- `PlayerState.rests` has the contests that this wallet sits out after a win, and from when it can win again. `ContestView.rivals` counts the players of a round that needs three of them, those who sit it out included, because they are not on its board.
- **Shown is what would be paid.** `payable()` in `lib/server/earn.ts` takes the trading fee off the SOL part, and SOL below the dust limit counts as nothing. Not in it is how far the purchase itself moves the price: measured on the demo data that was 0.3% at most, and its average price is never more than 4.5% above the price before it (what is left over stays in the pot). Contests and rules share the prize pot, so a page never adds their sums up: what is paid first leaves less for the rest. What is on its way to a player (`comingFor()`) is never more than the day can pay.
- Pack spots: the engine draws them (`games/engine/spots.ts`, the title menu, the shop) and asks with `{t: 'spot'}`. The page checks for a real key press or click, then opens our own sheet. A game cannot ask by itself, because the function is private to the engine, and it hears nothing back, so it cannot reward a pack.

### The coin inside its own game

Posters, boards, flags and running light with the logo, the ticker and the name. `ctx.signs` in `games/engine/signs.ts` paints them, a game only says where they hang.

- **They are looks and decide nothing.** Shapes never depend on what stands on them, nobody bumps into them, they take no chance from the run, and nothing of them goes on a tape. A replay is told nothing about them (`signs` left out), builds the same shapes and paints nothing. `scripts/again-check.ts` plays with signs and plays again without, so a difference would show.
- **The way of the logo.** A game has no network. `/uploads/<hash>-sign.webp` is the same logo at 256 pixels and at most 40 KB. See-through parts get a paper or a dark ground, whichever the logo shows on, and one with nothing on it counts as none. `src/lib/server/signs.ts` makes it when it is asked for the first time and keeps it in `data/cache/signs`, which needs no copy. `useSigns()` in `src/components/game/sign-wire.ts` fetches it once for a page and hands it over with the answer to "hello", or as `{t:'signs'}` when it comes later. The game never waits for it. Without it the ticker stands there.
- **Everybody who opens a game hands them over**: `game-host.tsx`, `room-frame.tsx`, `use-try.ts` (a base game without a coin says "Your coin"), the playtest, the cover and the check of base games. The last three take `signsWithLogo(row)` or `standIn()`.
- `null` means that the creator wants none: the shapes stay and are hidden. A frame that a site of ours has not filled at all shows the name from the manifest.

## Files on disk

```
games/engine/            engine source (TypeScript). The core of all looks, and the soft look by itself
games/engine-blocky/     the blocky look, a layer on the core. games/engine-real/ is the realistic one, built the same way
games/ENGINE.md          engine API reference. The AI builder's system prompt is made of it, see "What the builder reads"
games/templates/<id>/    manifest.json, main.js, optional extra .js modules, TEMPLATE.md
data/bases/<id>/         a starting game while the worker tries it. Removed afterwards
data/games/<id>/src/     working copy the builder edits
data/games/<id>/v<n>/    published version: manifest.json, main.js (bundled), assets/, src/ (snapshot)
data/games/<id>/try-<id>/ a finished version that waits for its creator. The same files, and no version yet
data/cache/signs/        the small logos for posters in games. Made again when they are gone
data/tapes/              tapes of runs that a payment depends on. Gone 7 days after it, sooner when there is no room, and `FAIR_TAPES_MB` at most
data/engines/<hash>/v1/  engines that open tapes were played with, also after an update of the site
public/game-assets/      shared textures usable by every game
```

Game code is plain JavaScript modules importing only `@ploot/engine` and its own relative files. `main.js` default-exports the result of `defineGame({...})`.

### What the builder reads

`src/lib/server/ai/guides.ts` puts it together from `games/ENGINE.md`, `games/docs/*.md` and the TEMPLATE.md of the kind. A job with $2 or more, except a repair, gets the whole reference and every guide its TEMPLATE.md names. A small one, such as the first build with its 42 cents, pays most of its money for reading. It gets:

- the reference without the parts its game is not written with. A part stands in ENGINE.md between `<!-- part name: what it is about -->` and `<!-- end -->`, and the line `Engine:` in TEMPLATE.md names the ones to keep
- the first guide, without its long example
- 32 KB of the game's files instead of 60, the largest left out
- a list of every page it did not get. The tool `read_guide` gives it any of them, so nothing is out of reach

`tests/builder-guides.test.ts` checks that no part is lost and that a kind names every part its code calls. `tests/builder-cost.test.ts` checks what a first build can still do for its money.

### One core, three looks

The manifest field `look` is `soft`, `real` or `blocky`. Left out it means `soft`, so games from before keep working. It decides which file the import map of the game page puts behind `@ploot/engine`:

| look | source | file in `public/engine/v1/` |
|---|---|---|
| `soft` | `games/engine` | `engine.js` |
| `real` | `games/engine-real` | `engine-real.js` |
| `blocky` | `games/engine-blocky` | `engine-blocky.js` |

- `npm run engine` builds each look twice: into `public/engine/v1/` for players, and into `engine-test/v1/`, which can also let a game's `bot` play. The second one lies outside `public/`, is never served, and has to be on the server beside it, because the worker needs it.
- The names of the files are in `ENGINE_FILES` in `src/lib/types.ts` and nowhere else.
- `npm run engine` builds every look whose source is there, side by side. `npm run engine -- blocky` builds one. Each file is complete by itself: a player downloads one engine, never two.
- A layer's `index.ts` starts with `export * from '../engine/index'` and adds its own parts. A layer that was written against the staging copy `engine-next` is brought in with one command: `npx tsx scripts/adopt-engine.ts <folder>`.
- A game whose engine file this site does not have says so in its window, and no template with that look is offered. The playtest reports it as a fault of the machine, not of the game.
- **Without a graphics card** every look draws its plain version (`games/engine/plain.ts`). `cut(full, short)` marks a part of a shader and what stands in its place, `hint(...)` gives a rich material its colour in one line, and `renderer.plain` tells a game that it may leave out an effect. With a graphics card nothing is marked and no text changes. The plain look never touches what a game does or what chance decides. In a test (`?bot=1`) it draws at most ten pictures a second, and `plootShaders()` builds every full shader once, because players get those. `?full=1` switches the plain look off, for covers.
- The builder keeps the look of its template (`fixedInManifest` in `policy.ts`). The guides, the special calls in the code and all testing belong to one engine.

## Module ownership and exact signatures

Everything below is imported by other modules. Keep the names and shapes.

### chain (`src/lib/server/chain/`)
- `types.ts` the `ChainAdapter` interface (fixed)
- `index.ts` `chain(): ChainAdapter`
- `keys.ts` `treasuryAddress(mint)`, `treasuryAddresses(mint)` one per seed, newest first, `newCoin()`, `gameIdOf(mint)`, `treasurySecretKey(mint, address)` for the adapter only
- `find.ts` `finder({keeper?, coin?})` reads coins without a database. `move.ts` `mover()`, only for `npm run move-treasuries`
- `intents.ts` `createIntent({kind, gameId, wallet, data, ttlMs}): string`, `getIntent(id)`, `closeIntent(id, signature)`
- `foreign.ts` transactions another company built (Jupiter swaps, Collector Crypt packs). Used through `chain()`: `prepareForeign(r)` checks, rehearses and stores, `acceptForeign(intentId, signed)` stores the signature, `foreignState(intentId, signature?)` follows it and sends the same payment again if needed. Also `usdcBalance(owner)`, `cards(owner)` which says whether the list is complete, `gotCard(owner, mint, signature)`, `received(owner, signature)`, `estimateSwap(usdc)`. `settle` refuses these requests
- `sync.ts` `syncGame(gameId): Promise<void>` refreshes price, cap, volume, raise, graduation and a price point; `claimGameFees(gameId): Promise<boolean>`
- `trades.ts` `tradeReader()` lists and reads the swaps of a pool, on the curve and after bonding. Used through `chain()`: `newTrades(ref, from)`, `readTrades(ref, marks)`
- `../candles.ts` `openCandles(gameId, pool)` before `syncGame` writes the new price, `followTrades(ref, pool, solUsd, feeBps)` after it, `candlesOf(row, step, before?)` for the route. The shape of the answer is in `src/lib/candles.ts`
- `../traded.ts` `recordTrades(gameId, launchedAt, fees, feeBps, now)` in the transaction of `syncGame`, `volumeOf(fees, feeBps)`, `hourOf(ts)`

### services (`src/lib/server/`)
- `auth.ts` `issueNonce(wallet)`, `verifySignIn(wallet, signature, nonce)`, `sessionWallet(req): string | null`
- `lookup.ts` small reads that everything else uses: `findGame(text)` (a live game by the address of its coin, then by its old short name), `liveGame(text)` (the same, or a 404), `gameById`, `mustOwn(row, wallet)`, `economyOf(row)`, `settingsOf(row)`, `liveManifest(row)`, `dialsOf(manifest)`, `coinBalance(wallet, mint)` with a short cache, prices. `games.ts` exports them too
- `platform.ts` `isPlatform(row)`, `platformMint()` for sorting, `platformState()` and `platformWarning()` for the admin page and the log
- `stats.ts` `siteStats(span): Promise<SiteStats>` for the page and the route, `prepareStats()` for the worker, `barsFor(span, began, now)`, `SPANS`
- `games.ts` what pages show: `gameCard(row)`, `gameDetail(row)`, `playerState(row, wallet)`
- `explore.ts` finding coins. It keeps the cards of all live coins in memory, because a card needs a dozen small queries. Up to 60 coins are worked out at every look. With more, a timer notices every 5 seconds where something was written, and no card gets older than 5 minutes. Whatever changes a card must be in the columns of `markOf`, write to a table in `SOURCES`, or have a start or an end that `turn` knows. `findGames({sort,q,kind,is,creator,limit,after}): Found`, `lookAgain(mints, query): Again` new numbers for coins that are on a screen, `listGames(query): GameCard[]`, `liveCards()`. A search takes every address out of a text or a link (`addressesIn`) and the first one that a coin here has wins; only when there is none in it, the text is words. A new order or filter is one line here and one in `src/lib/explore.ts`, which has the words, the address of a view (`readChoice`, `writeChoice`) and `earningOf(card)`
- `activity.ts` the home page: `featured()`, `justLaunched(top)`, `kinds()`, `lately()`
- `play.ts` `startSession(row, wallet, address?): Promise<PlaySession>`, `startRun`, `ruleInRun`, `consumeItem`, `endRun(row, sessionId, runId, {score, plain?, rules?})`, `reportBug`, `bugIsCredible(bugId)`, `servePlay`
- `launch.ts` `prepareLaunch(draft, wallet, firstBuy)` asks the lock, builds version 1 and only then the chain, `confirmLaunch(gameId, signature)`
- `creator.ts` `updateEconomy`, `updateSettings`, `planEvent`, `callOffEvent`, `requestChange`, and the checks a launch uses too: `checkEconomy(economy)`, `checkSettings(settings, dials)`
- `direct.ts` the plan of a creator (DIRECTOR.md): `direct(row, wallet, actions, meant?)` saves what `act()` in `src/lib/director.ts` makes of it, `nextUp(row)` what the AI does next and why not yet, `startNext(row)` for the scheduler, `stopCard`, `undo`, `withPlan(gameId, said, actions, who?)` for the site. `diary.ts` `note(gameId, who, what, …)` everything that happened. `studio.ts` `studioPlan(row): PlanView`, `lookAt(row, 'new' | n): LookView`, `compare(a, b)`. `look.ts` `serveLook` files behind a ticket
- `players.ts` `standingOf(row, wallet)` balance, groups, and the tier with the perks of the groups merged in. `inventoryOf`, `owns`, `badgesOf`
- `shop.ts` `preparePurchase(row, wallet, itemId)` sets a piece of a limited item aside for as long as the request lives, `recordPurchase`, `shopOf(row, economy)`, `keepSold`
- `rulebook.ts` `rulesLeft`, `reportRule`, `settleHits`, `noticed`, `noticePurchase`, `noticePurchases` (the worker, for purchases that no page told the rules about: `purchases.noticed`), `noticePacks`, `comingTo(row, wallet)`
- `rounds.ts` `openRounds(gameId)`, `finishRounds(gameId): Promise<void>`, `dueGames()`, `forgetRounds()`, `activeEvent(gameId)`. `boards.ts` `ranking(row, board, limit)`
- `matches.ts` `enterMatch(row, wallet, address, link, sessionId?)`, `startMatch(row, id)`, `worthOfMatch(id, runId)`, `overMatch(row, id)`, `matchGot(id, runId)`, and for the worker `watchMatches()`, `tidyMatches()`
- `rooms.ts` tickets and codes: `enterRoom`, `lookInto`, `worthFor`, `gotFrom`. `here.ts` `togetherOf(row)` what can be played together right now, `hereOf(row, asker?)` who else is here, `lookAround()`
- `fair/` which runs are real, see FAIR-PLAY.md. The other modules make one call each. `seeds.ts` gives a run its seed when somebody presses Play, and keeps old engines. `proofs.ts` takes the seals of a run while it is played (`takeSeal`), and `proved(runId, told?)` says whether it was played in real time. The rules for that are in `src/lib/proofs.ts`. `runs.ts` is told of sessions, runs and players, and knows which tapes we want (`wantedFor`, `askFor`) and which players we know (`isKnown`). `tapes.ts` takes and deletes them. `check.ts` `checkTapes(signal)` is the line of the worker: it looks at every tape without a browser first (`sift`), then plays the rest again with one browser of its own, in the order of `ranks()`. `places.ts` says whether the paid places of a round are proved (`provedYet`), how long it waits (`PATIENCE`), and which runs are too late. `copies.ts` finds the presses of another run. `doubts.ts` writes down who would have won, and `payDoubts(ids, by)` pays them later. `truth.ts` compares a tape with what we told the page. `prizes.ts` `cleared(rows)` is the last look before a payment. `hold.ts` is the switch of 20 times. `own-test.ts` `testVersions(signal)` knows of every version whether it comes out the same: from its playtest, from the same files in another game, or from a test of its own. `film.ts` plays a visit with real keys and keeps its tapes, for all of these tests. `view.ts` is the list of the admin page. `src/lib/fair-wire.ts` is what the page and the server say to each other
- `stops.ts` `stopped(id)`, `payoutsHeld(): string | null` why no treasury may pay right now, `stop(id, who)`, `go(id)`
- `treasury.ts` `workPots(gameId): Promise<void>`, `payPending(): Promise<void>`, `free(gameId, pot)`
- `reconcile.ts` `compareBooks(gameId, deep?): Promise<Found>` throws when the chain does not answer, `comparePass(signal?)` for the worker, `booksView()` for the admin page
- `backups.ts` `backupRound(now)` for the worker, `makeCopy(place, kind)`, `listCopies(place)`, `openCopy(dir)`, `restoreCopy({copy})`. `backup-state.ts` `backupPlaces()`, `backupState()`

### builder (`src/lib/server/ai/`)
- `openrouter.ts` client. `credits(): Promise<{remainingUsd: number | null}>`
- `plan.ts` `planFor(prompt, {mayUseModel}): Promise<GamePlan>` template plus suggested tiers, shop and rewards. Reads and writes the `plans` table. The launch calls it again, so the client never decides the template. `effectProblems(items): string[]` what is wrong with shop items, in sentences for the creator
- `ask/` `askFor(prompt, {template, close}, {mayUseModel}): Promise<Ask>` the questions before a launch, and `can.ts`, the one list of what this site cannot do. `brief-part.ts` holds a build to the brief. See QUESTIONS.md
- `read/` rules in words. `readRule(text, terms)` one sentence, `rulesInPrompt(prompt, moments, without)` what a description says about earning. `claims.ts` checks what a model has found there. See CREATOR-RULES.md and QUESTIONS.md
- `lock.ts` `askWithLocks(prompt, start, {mayUseModel}): Promise<Ask>` for the page, `checkLock(draft, plan, wallet): Promise<Brief | undefined>` for the launch, `openLines(brief)` for the studio, `openRequest(text, not)` for a change request
- `health.ts` `checkBases(signal?): Promise<string | null>` tries the next starting game, null when all are known. `base-state.ts` remembers what came out
- `genres.ts` everything the planner knows per genre (words, neighbours, shop, tier names). `templates.ts` `templatesOnDisk()` and `templateProblem(id)`. A new genre is one entry here, one in TEMPLATES in types.ts and a cover.
- `images.ts` `makeImage({prompt, reference?, aspect, quality?, provider, budgetUsd, onCharge, onSent?, signal}): Promise<{data: Buffer, provider}>` one door for generated pictures. `higgsfield.ts` and `openrouter-images.ts` sit behind it. The second one uses `POST /images` with its own price list, never the chat address
- **The picture of a coin** goes through three steps, and never shows the picture of its template, because many coins share that one:
  1. `first-cover.ts` draws one from the logo and the colours of the game when somebody first asks for `/covers/<game>-<style>.<version>.webp`. No AI, no browser, no worker. It is different for every coin.
  2. `ai/cover.ts` takes the title view of the real game, in the worker. When it looks like the picture of another coin, a moment of play is taken instead, and when that does too, step 1 stays. While an AI is about to paint one, there is no second look, so that many launches at once are done sooner. It is made up for as soon as the painting has to wait or gives up.
  3. `ai/cover-queue.ts` has an AI paint one (`cover-prompt.ts` has the words, the title view is the reference), in 16:9 like the cards. Only with `AI_MODE=openrouter`. A picture that is broken, smaller than 512 pixels or of one colour is never hung and counts as a failure. One that looks like the cover of another coin of the same kind is turned around.
- **Who pays for the painted one, and how often.** `goLive` writes a row into `covers` in the same transaction as the starter credit, so an unpaid launch costs nothing. `held_usd` in that row (8 cents, the dearest cover at today's prices is 7) counts as reserved in `budget()`, so the first build leaves room. A picture is billed in full or not at all, and the id of a request comes before the picture. It is written into `covers.asked` at once. While that is set nothing new is sent: the price is looked up by the id first and booked under it. A game pays for two pictures at most, the second one only when the first was paid and lost. Pauses after a failure are 30 seconds, 2 minutes, 10 minutes and an hour, then the title view stays until the worker starts again. A picture that a filter refuses costs nothing: it is asked for once more without a fight, then once without any word of the creator, then the title view stays. The admin page says how many covers could not be painted, and why (`coverTrouble`)
- **The brief and the cover.** The painter goes by the brief that is stored for the game (QUESTIONS.md): its text about the game stands in for the description of the game, then come the lines that must be in, as far as they can be seen. What must never be in stands under its own heading and counts more than everything else, and when fights or weapons are among it, the picture is a moment without a fight. What it says about coins, and wishes this site cannot do, are left out. When the creator asked for a kind of game that is not possible and chose another one at the lock, the picture shows the one that is played, with the hero and the place of their words. A game without a brief is painted from its description
- **What of a creator's words goes out.** `scene()` in `cover-prompt.ts` keeps what can be seen and drops orders, texts to paint, links, wallets, names of people and brands, sentence by sentence, from the brief as well. A text with sex, hate, terror or a prophet in it is not used at all (`VILE`). Lists of words cannot know everything, so the picture model gets the rules once more after the words, and its own filter stays on
- `GameCard.coverComing` says what a page may promise. `components/cover.tsx` shows the picture, asks `/api/covers` while it can still change, and lets the new one appear on top of the old one
- The picture for chats is `/g/<coin>/opengraph-image`, a route of our own that always sends the newest one. Pages name it with a `?v=` that changes with the cover, because chats keep what they once fetched. A file of Next's opengraph-image kind would answer only at its newest address
- `versions.ts` every version has `main.js` for players and `test.js`, the same with its `bot`, for us. `mainOf(run)` which of the two a run was played with, `renewVersions(signal)` makes the two out of versions from before. `tester.ts` `withoutTester(code, map)` takes the `bot` out. `publishTemplate(row): Promise<number>` (version 1, no AI), `publish(...)`, `versionFile(gameId, n, path)`, `rollback(gameId, reason)`
- `again.ts` `playAgain(gameId, dir, visits)` plays visits of players again without drawing and says which scores come out. `fair/` in the services decides what follows: docs/FAIR-PLAY.md
- `playtest.ts` `playtest(gameId, dir, opts): Promise<{report: PlaytestReport, screenshot}>`. It may not look at the canvas in a frame of its own, because the engine runs those before it draws. A `ResizeObserver` comes after
- `same.ts` `comesOutSame(gameId, dir, game)` plays two short runs with real keys and once more from their tape. With `twice: true` the playtest does it for a build that passed, about 25 seconds more, and `sameTwice()` there does only this. The answer is `again` in `versions.playtest`, and for version 1 in `base-state.ts`. `same: false` keeps nothing off the site: it becomes the bug `NOT_SAME`, which only a new test can close. `same: null` means that nobody could find out
- `builder.ts` `runJob(jobId): Promise<void>`
- `jobs.ts` `createJob(...)`, `isBuilt(gameId, milestone)`: a build passed and its version was not taken down. The game page and the scheduler both ask this. `stepPrice(row, milestone, budget?, tried?)` what the next try at a step may cost and what has to be there first, `openRepair(row)` the step whose version was taken down and waits for its one repair, which comes before anything else
- `order-part.ts` holds a build to its locks and tests. `tryouts.ts` `keep(…)` puts a finished version aside, `take`, `sendBack`, `throwAway` for its creator, `tendTryouts(signal?)` for the worker. `go-back.ts` `goBack(row, wallet, n)` writes down which older version is wanted, `bringBack(signal?)` tests and publishes it. See DIRECTOR.md
- `scheduler.ts` `scheduleBuilds(): void`, `autofixSweep(signal?): Promise<void>`, `rollbackCheck(signal?): Promise<void>`. The last two play the game, so await them

### engine (`games/engine/`)
- `index.ts` exports `defineGame`, `THREE` and every helper documented in `games/ENGINE.md`

### web
- `src/components/ui.tsx` primitives (fixed)
- `src/components/game/visit.ts` one loading of a game: asks for a seed when somebody presses Play, hands in the seals, knows which tape belongs to which run, and when the game is loaded anew (after 30 minutes or 40 runs, only between two runs and when nobody touches it). `tapes.ts` `shelf` keeps the tapes of a page in memory, outlives the game, and sends what the server asks for. `src/lib/fair-wire.ts` has everything the two sides say to each other
- `src/components/game/late.ts` `Post` sends the end of a run, bought things and rules again until somebody answers. `stoodStill()` how long the phone slept
- `src/app/admin/fair.tsx` the owner's list of runs that would have won and were not paid
- `src/components/gold.tsx` `GoldPlate`, `GoldTag`, `GoldLine` for the site’s own coin and for nothing else. The element around the plate needs `relative on-gold`
- `src/components/explore/` the Explore page. `use-coins.ts` keeps the order on the screen until somebody asks for a new one, `rows.tsx` is the list, `explore.tsx` everything around it. The choice stands in the address of the page, and `?look=list` or the cookie `ploot-explore` says how it looks. Explore and Stats have no canonical address, because phones share that one and the choice would be lost
- `src/components/wallet.tsx` `WalletProvider`, `useWallet(): { address, connecting, isDemo, wallets, connect(name?), disconnect(), signIn(), send(signable): Promise<string> }`. `send` returns the signature; for demo intents it returns `demo:<intent>`
- `src/lib/client.ts` `api<T>(path, init?)` throwing `Error` with the server's message, `useApi<T>(path, {every})`, formatters `usd()`, `compact()`, `coins()`, `shortAddress()`, `ago()`
- `src/components/chart/` the candles of a coin, drawn on a canvas by our own code. `coin-chart.tsx` fills the box it is put in, `engine.ts` draws and listens, `series.ts` joins the answers, `use-candles.ts` asks every 5 seconds and gives the head of the page the same market cap (`useMarketCap`), `stage-view.tsx` is the switch between game and chart. `#chart` in the address opens the chart. Behind it the game waits and keeps its run
- `src/lib/clock.ts` `serverNow()`: the time by the clock of the server, learned from the `x-now` header of every answer. Every countdown uses it and none uses `Date.now()`, because the clock of a phone can be minutes off
- `src/components/rules/lengths.ts` everything about a length of time as pure functions, `length.tsx` the one control for it

The home page never looks empty, and never shows anything that is not there. `src/lib/server/home.ts` decides it for each visit:
- The stage (`src/components/home/stage.tsx`) has `PLACES` places: live coins first, as `featured()` sorts them, then games to start from out of `starters()`, with another one first every UTC day. A new coin takes the place of one of those. A game to start from is marked by words and by the outline of a coin, never by yellow.
- The large picture moves (`moving.tsx`) when the game has a clip, once the page has loaded, while it can be seen, and not with reduced motion or data saving. The still is always under it.
- Under the stage stands "Lately on Ploot" as soon as `worthTelling()` says so (four things of two coins). Until then there are ideas (`src/lib/server/ideas.ts`), a few sentences for every kind. `tests/home.test.ts` holds each one to the planner without a model: a new kind needs two or more that lead to it.
- With fewer coins than places, "Games to start from" follows the coins, or stands in for them.
- An idea goes on as `/create?prompt=<sentence>`. It becomes the description, and a longer text that was there before is kept and offered (`withIdea` in `src/app/create/form.ts`).

## HTTP API

`[slug]` is the address of the coin. The old short name works too. JSON in and out. Errors are `{error, code}` with a plain sentence the UI shows as is. Mutations need a signed-in session cookie unless marked public. All inputs validated with zod, all routes rate limited. Every answer has the time of the server in `x-now`, in milliseconds.

| Route | Body | Returns |
|---|---|---|
| GET `/api/config` public | | `PublicConfig` |
| POST `/api/auth/nonce` public | `{wallet}` | `{message, nonce}` |
| POST `/api/auth/verify` public | `{wallet, nonce, signature}` (bs58) | `{wallet}` + httpOnly cookie |
| GET `/api/auth/me` public | | `{wallet: string \| null, admin: boolean}` |
| POST `/api/auth/logout` | | `{ok}` |
| GET `/api/games` public | `?sort=played\|new\|top\|volume\|move\|earn\|bond&q=&kind=&is=earn,event,building,bonded,unbonded&creator=&limit=&after=` | `Found`: `{games, total, next, counts, address?, at}`. `next` goes into `after` for the next page. With `?only=<addresses>` it is `Again`: new numbers for up to 60 coins, and which come first now |
| GET `/api/games/[slug]` public | | `GameDetail` |
| GET `/api/games/[slug]/feed` public | `?after=<eventId>` | `{events: BuildEvent[]}` |
| GET `/api/games/[slug]/candles` public | `?step=1m\|5m\|15m\|1h\|4h\|1d&before=<ms>` | `CandlesAnswer`: up to 400 candles in SOL, the open one, where it started and where it bonds. A time without trades has no candle. `since`: before this the trades are only kept in longer candles, so this step says nothing about it |

| GET `/api/stats` public | `?span=24h\|7d\|30d\|all` | `SiteStats`, the same for everybody for about a minute |
| POST `/api/plan` public | `{prompt, final?, start?}` | `{plan: GamePlan}`. `ours`: a game of ours is the kind that was described, by the rule of the lock. A model is only used with `final: true` and a signed-in wallet. Otherwise the words decide, also for whoever asked it too often. There is no limit for the whole site here, because a few addresses could use it up for everybody: only what the models cost has one, in `small-model.ts`. `start` is a base the creator chose, from `/create?start=<kind>`: it is kept, no model is asked, and `closer` names a base that fits the prompt better |
| POST `/api/ask` public | `{prompt, template?, start?, quick?, about?}` | `{ask: Ask}` what was understood, what has to be settled before a launch (`wishes`, `missing`) and what is still open. `start` is the base the creator chose, as in the plan. A model is only used for a signed-in wallet |
| POST `/api/ask/check` public | `{own, topic, template}` | `{says, cannot, stops, rules, offers}` for an answer in own words. Never uses a model |
| GET, PUT `/api/games/[slug]/brief` creator | the whole `Brief` | `BriefView` |
| POST `/api/upload` | multipart `file` (png, jpg, webp, max 4 MB, re-encoded) | `{path}` |
| POST `/api/launch/prepare` | `{draft: Draft, firstBuy: string}` lamports | `{gameId, slug, mint, signable, live?}`, `live` when that coin is on the chain already, 409 with an `open_` code when something has to be settled first, 503 `not_built` or `no_games` when there is no game to start from |
| POST `/api/launch/confirm` | `{gameId, signature?}` | `{slug, mint}`. Without a signature: 503 `pending` while it can still land, 404 when it never will |
| GET `/api/games/[slug]/quote` public | `?side=&amount=&slippageBps=` | `QuoteView` |
| POST `/api/games/[slug]/swap` | `{side, amount, slippageBps}` | `{signable, quote}` |
| POST `/api/settle` | `{intent, signature}` | `{ok, signature, hits?}`. `hits` are rules that a purchase set off |
| GET `/api/games/[slug]/player` public | | `{player: PlayerState, quoteBalance: string, coinBalance: string}` |
| GET `/api/earned` | | `Earned`: what this wallet has been paid in every game, and what is on its way |
| POST `/api/games/[slug]/session` public | | `PlaySession`: `{sessionId, version, player, settings}` |
| POST `/api/games/[slug]/run` public | `{sessionId, action:'start'}` or `{…, action:'use', runId, itemId}` or `{…, action:'rule', runId, ruleId}` or `{…, action:'end', runId, score, plain?, rules?}` | `{runId, reload}` / `{player}` / `{hits: RuleHit[]}` / `{accepted, reason?, rank?, hits?, news?}`. `news`: a round that ended while this run went on, and the one it counted for instead. `reload`: an event started or ended, or the creator changed the game, so open it again to play with the settings of now. This run does not count |
| POST `/api/games/[slug]/rooms` public | `{want: 'any'\|'open'\|'friends', way?, format?, party?, code?, sessionId?}` | `{url, ticket, session}`, or `{nobody: true}` and nothing was made. `open`: into a public lobby, also when nobody else is here. 409 `room_off`, `room_rests`, 503 `room_down`, 400 `room_code` |
| POST `/api/games/[slug]/rooms/look` public | `{code}` | `RoomLook`, only for codes of friends |
| GET `/api/games/[slug]/rooms/lobbies` public | | `LobbyList`: the public lobbies of each way, without a code of any. The same for everybody, a cache may keep it for 2 seconds |
| POST `/api/games/[slug]/rooms/report` public | `{id, sessionId}` | `{ok}`. The site fetches the lines from the rooms program itself, the page never sends any |
| POST `/api/games/[slug]/rooms/start` public | `{match, sessionId}` | `MatchWorth`, in the countdown |
| POST `/api/games/[slug]/rooms/over` public | `{match, sessionId}` | `MatchGot`. Ask again while `waits` is true or `why` is `waits` |
| the same, for fair play | start also takes `visit, nth, seed`, end takes `played` and `lost` (time the page could not reach us or the phone slept). use and rule take `nr`, their number in this run. All three can be sent again when an answer got lost, and nothing counts twice. `{sessionId, action:'seed', visit, nth}` asks for the seed of a run when somebody presses Play | `seed`. `tape`: which tapes of this visit we want, or null. See `fair-wire.ts` |
| POST `/api/games/[slug]/seal` public | `{sessionId, seed, n, t, steps, sum, why}`, a piece of a run while it is played | `{luck}`: a fresh number for its chance, or null |
| GET, PUT `/api/games/[slug]/tape?session&visit&nth` | the bytes of a tape | `{tape}`: what is still missing. GET with `nth=0` only asks. 409 `not_asked`, `have_it`, `full`, 413 `too_large`, 404 `no_run` |
| POST `/api/games/[slug]/purchase` | `{itemId}` | `{signable, price}` |
| POST `/api/games/[slug]/bugs` public | `{sessionId, source:'auto'\|'player', message, detail?}` | `{ok}` |
| GET, PATCH `/api/games/[slug]/economy` creator | `Economy` | `{economy}`. Go on with the answer: a rule whose words changed has a new id. A hand-picked group sent without wallets keeps the ones it has. 409 `open_line` for a new rule in words that cannot be built, `?meant=1` when it is meant another way |
| PATCH `/api/games/[slug]/settings` creator | any part of `Settings` | `{settings}`. 409 `open_line` for a new wish that cannot be built or news that promise money nobody pays, `?meant=1` as above |
| POST `/api/games/[slug]/events` creator | `CupInput` | `{id}`. 409 `open_line` for a name or line that promises money nobody pays, `?meant=1` as above |
| DELETE `/api/games/[slug]/events/[id]` creator | | `{ok}`, or 409 `started` |
| PUT `/api/games/[slug]/plugins` creator | `Plugins` | `{plugins}` |
| GET `/api/packs` public | | `{packs: PackInfo[]}`, sold out ones marked |
| POST `/api/games/[slug]/spots/[id]` | `{pack?}` | `{order}`: a new one, or the one this wallet still has open |
| GET `/api/orders` | | `{orders}`, newest first |
| GET `/api/orders/[id]` | | `{order}`. Asking also moves it on |
| POST `/api/orders/[id]/swap` or `pay` | | `{signable}`, or 409 `changed` with the `order` that has the new numbers |
| POST `/api/orders/[id]/signed` | `{intent, tx}` | `{order}` |
| POST `/api/orders/[id]/consent`, `close`, `seen`, `cards` | | `{order}` three times, `{cards, complete}` |
| GET, POST `/api/admin/plugins` admin | `{plugin, on}` | `{plugins, off, key}` |
| POST `/api/games/[slug]/requests` creator | `{instructions, budgetUsd, meant?}` | `{jobId}`, 409 `open_line` when it asks for something impossible and `meant` is not set |
| GET `/api/games/[slug]/plan` creator | | `PlanView` |
| POST the same | `{actions, meant?}`, `{stop: id}` or `{repair: true}` | `PlanView`. 409 `open_line` or `refused` for what cannot be built or would let somebody win in secret |
| GET, POST `/api/games/[slug]/diary` creator | `?before=<id>`, `{undo: id}` | `DiaryView` |
| POST `/api/games/[slug]/tryout` creator | `{do: 'take' \| 'away', id}` or `{do: 'back', id, remarks, add?}` | `PlanView`. 409 `gone`, `held`, `nothing_left`, `first` |
| GET `/api/games/[slug]/look/[what]` creator | `new` or a number | `LookView`: the address of its files and what it needs to run by itself |
| GET, POST `/api/games/[slug]/versions/[n]` creator | `?with=<n>` | `CompareView`. POST goes back to it: `PlanView` |
| GET `/api/play/look/[ticket]/[...path]` public | | files of a version that waits, for the hour of its ticket |
| POST `/api/admin/stops` admin | `{what: ['payouts', ...], on}` | `{stops: [{id, since}], held}`, held says why nothing is paid |
| POST `/api/admin/chat` admin | `{id}` | throws one report from a chat away before its 14 days are over |
| GET, POST `/api/admin/fair` admin | `{do: 'pay' \| 'no', id}`, `{do: 'paySame', game}` or `{do: 'payGame' \| 'noGame', game, version}` | `FairView`: runs to look at with what the pot can pay of each now, games at fault, rounds that wait for the machine, tapes on the disk, and why nothing is played again right now. After a payment `done: {paid, left}`. 409 `pot_empty`, `payouts_stopped`, `decided` |
| GET `/api/admin/overview` admin | | totals, OpenRouter credit, per-game earned and spent, worker heartbeat |
| GET `/api/metadata/[mint]` public | | token metadata JSON |
| GET `/api/play/[gameId]/[version]/[...path]` public | | game files |
| GET `/api/play/try/[kind]/[hash]/[...path]` public | | files of a base game, for `/try/[kind]` |
| GET `/api/pwa/[slug]` public | | web app manifest so a game installs as a PC app |
