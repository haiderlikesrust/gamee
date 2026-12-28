# The rulebook: how a creator defines a game

The creator owns the game. Everything here is free to change, works without an AI wherever it can, and is readable by players in the same words. Types: `src/lib/types.ts` (the contract, already written). Sentences and helpers shared by page and server: `src/lib/rules.ts`.

What the owner of this site asked for in December 2026, in their words (the share they name was that of an older fee): "give coin creators alot of freedom in way they can define their game like what happens w the 1.5% of the games treasury and so much more", "no solid framework to define rules of rewards of game logic etc", "when i say collecter crypt its not give a spot its like ill say in game do something in my prompt and then ai will use collecter crypt and jupityer". They were also annoyed that the shop and the holder tiers came already filled in.

So: **nothing is filled in for the creator.** The shop is empty, the only tier is "Everyone", there are no rules, no contests, and the treasury saves everything. Suggestions exist, but only behind a button, and they show what they would add before they add it. A contest or an event that a creator starts by hand has no share, no number of winners and no holding in it until they are typed, and "Ask the AI" has no spending limit in it. Two numbers do have a start value, because coin rules need them: all rules together pay 10% of the prize pot a day at most, and a player has to hold 10,000 coins. The page says both, says that they are ours, and links to where they are changed. An empty chapter shows one or two examples in dashed frames, under the words "Examples. None of this is in your game yet." The Rules chapter also shows rules it read out of the description (`rulesInPrompt`). They are only offered. They do nothing until the creator adds them. Two things the creator wrote count at the launch without another press, as long as nobody has divided the money: buybacks (below) and contests that the description plainly asks for (`contestsAsked` in `ai/ask/coins.ts`, `runsByItself(…, asked)`). A sentence without a word about coins, or with a "no", "maybe" or "later" in it, stays an offer.

## 1. The rule sentence

`WHEN something happens · FOR these players · THEN do this · HOW OFTEN`

Example: When a boss is beaten, for players in tier Veteran, give 500 coins, once a day.

- **When**: a moment of this game (its manifest lists them), a run starts or ends, a score is reached, a time is survived, days in a row, a shop purchase, a pack opened, or the creator's own words.
- **Then**: points, score boost, extra life, heal, damage or speed boost, a line of text, light and weather, offer a card pack, a free shop item, a badge, coins from the prize pot, or the creator's own words.
- Words on either side are built by the AI. Until the live version contains them the rule waits, and both the creator and the players' page say so. The AI adds a moment `rule-<rule id>` to the manifest for a "when" in words and calls `ctx.onRule('<rule id>', fn)` for a "then" in words. A rule with ready-made parts on both sides works the moment it is saved.
- A creator can also write a whole rule in one line ("when someone beats the boss give them 500 coins once a day") and get the finished sentence back to check: `POST /api/rules/read` with `{ text, slug? | template? }`. Words first, a small model only if the words do not settle it, same limits and budget rules as `/api/plan`. It never saves anything.
- **What a description says about earning becomes a rule in the same words** ("everybody who survives a night gets 500 coins"). `read/earn.ts` looks for who, the moment, the verb of paying, the amount and how often, in any order, and `read/often.ts` for how often. It is an offer in the rules step and counts once the creator adds it. A price, a cost, a bet, a coin in the story and a "no" are never one, and neither is what somebody else gets, what is only imagined, what happens by chance, or an amount like "100 to 900". `read/frame.ts` decides that before anything else is looked at. When in doubt it is no offer, and the words are told back, with one press to make a rule from them (see "The last net" in QUESTIONS.md).
- **An amount is only what stands there.** "Players earn coins for opals" is offered with an empty amount, and the creator says how many.
- **Where a rule is less than was asked, it says so.** "For every wave" is 5 times a day, the most that is allowed (`KEPT_A_DAY`). "Once per run" is once a day, because coins are counted per day. "Once a week" is once per player, because a rule cannot count weeks. The sentence stands next to the offer, and at 5 a day also under the rule after it was added. With nothing said about how often, it is once a day.

### Where a rule runs

| Part | Decided by | Why |
|---|---|---|
| Which rules apply to this player (tier, group, limit used up) | server | the game never learns a wallet or a reason |
| Moments, score reached, time survived | the engine in the game | only the game knows |
| Actions in the game | the engine | no money involved |
| Item, badge, coins | server, only with an open ranked run of that wallet, within the limit | the game's word is never enough |
| Streak, purchase, pack opened | server | it knows without the game |

Games run in the player's browser, so a moment can be faked. Therefore money from rules has hard walls that do not trust the game: 5 per player per day at most, a minimum holding, a run that was accepted by the plausibility check and lasted long enough, never the creator or the treasury wallet, and all coin rules together pay `rulePay.share` percent of the prize pot in 24 hours at most. Claims are paid after the day has ended, or every few hours if the creator chose that (`rulePay.hours`). If they add up to more than the limit, everybody gets the same fraction, and one claim counts for at most what the whole day can pay. Say "up to" wherever a coin rule is shown.

An opened pack can start text, a look, a badge or words, never score, strength, items or coins. The schema refuses the rest. The builder is told the same for words, and the reviewer of a build checks it.

## 2. The treasury

Two streams: SOL from fees and coins from the shop. `treasury.fees` and `treasury.shop` say how each is split between four pots.

| Pot | What happens |
|---|---|
| prizes | contests (every 10 minutes to every 4 weeks) and coin rules pay from it. SOL buys coins first, the way rewards do today |
| events | saved until the creator plans an event |
| build | SOL goes to the expenses address and is credited to this game's AI budget, with the usual haircut |
| burn | "Buybacks". SOL buys coins, and all coins in the pot are burned. When: the creator's buybacks (below), otherwise by itself whenever there is enough |

- Money goes into its pot in the same database transaction that books it. A pot never lends to another one. Changing the split only counts for new money, so no creator can move prize money into something else. The owner of the site has the key of every treasury and can, by hand (`EMERGENCY.md`). The books then say so, and so does the page of the game.
- The sum of the pots always equals the treasury's book balance, in SOL and in coins, to the base unit. That is an invariant with a test that hammers it.
- Only `ledger.ts` writes ledger and pots. Every on-chain move (buyback, burn, transfer to the expenses address, prize) is written down before it is sent and safe to repeat after a crash, like `buybackOnce` and `payReward`.
- Below the dust limits money just waits in its pot.
- **Nobody decided** (`undecided()` in `src/lib/rules.ts`): a launch stores `runsByItself()`, half to prizes with one contest for the best run of every day, half to buybacks. With a planned event half is saved for it instead. The page says so in one line, with a way to change it.
- **Buybacks** (`treasury.buybacks`, four at most): every so many minutes, dollars traded, dollars of market cap, runs, matches, players, or coins spent in the shop. `share` is the part of the pot one of them uses. They only ever spend the pot `burn`, so a creator has to set money aside for them. Trading is counted in SOL, so a rising price of SOL sets nothing off. "Every 100 boss kills" is a normal rule with the action `buyback`, counted over all players together. A rule whose time is over counts for nothing: when it was the only one, buybacks run by themselves again.
- **One reason, one buyback.** What has set a buyback off is written into its count together with the move, and used up in the step that books the move. So a worker that stops anywhere, two workers, or an old copy of the database never buy twice for the same hundred matches. The buyback's own purchase is no trading and no growth, or it would set off the next one.
- **Limits.** One buyback every 10 minutes at most, and the average price it pays is at most about the fee of one trade above the price before it (`gentleFor`: 0.95 of the fee, so 1.19% on the curve). Buying and selling cost the fee twice, so buying right before a buyback and selling right after it loses money. On the open market the fee falls with the market cap, and the limit falls with it. What is over the limit waits in the pot for the next turn.
- **Not before the first version.** Nothing here pays, buys back or counts for prizes until the AI has built the first version of the game (`openPrizes`). It happens once and never goes back.
- The same in words: `read/buyback.ts` reads "use 30% of the fees for buybacks, every hour" in the description and in the line for rules. What the description says counts at the launch without another press, as long as the creator has not divided the money. Otherwise it is offered. The AI that builds the game does not get to see it.
- **Three mistakes are worse than all others** (`read/buyback-meant.ts`, `tests/buyback-words-attack.test.ts`). Money goes to buybacks although the creator said no: a no is found in many forms and gives 0%, not the usual half. A piece of the game is taken for a buyback and the builder never reads it: "burn coins in the furnace" and "buy back your weapons" stay in the text, and without a sign that it is about the money nothing is read. A wish is lost: what cannot be promised (a fixed amount, a part of the supply, "on Fridays") gets a sentence on the page.
- A game that existed before keeps its behaviour: old `rewards` become one daily contest with the same share, winners and holding, and 100% prizes. Old balances go to `prizes` when rewards were on, otherwise to `events`.
- Wording: the pot is called "Buybacks", and a buyback "buys the coin and takes it out of the supply for good" (the owner of the site decided on 2026-12-24 that the word may be used). Never say or hint that it moves the price. Prizes are "pays the winners in the game's coin". Players "earn" coins, and they "win" a place in a contest or an event. Coins from a rule are always "up to" until the day is over. No sum on the site is a promise: it is what is there now, after the fee for buying the coins, or it says "example". A sum that is shared never stands alone as if one player got it: the line says how many share it, and what place 1 gets. When nothing can be earned, or payouts are switched off, the title does not say "Earn".

Not offered, on purpose: paying holders for holding, locking coins for more coins, prize money from entry fees, chance (raffles, jackpots, mystery boxes), paid invites, a prize set off by a price or a big buy, and the creator paying themselves, in any form or through any pot, contest or rule. The owner of the site decided this on 2026-12-23. So a coin rule cannot be aimed at hand-picked wallets (the schema refuses it), and the creator's wallet never wins or gets coins from a rule. Pages may say "the creator's wallet gets nothing from the treasury". Do not say that a creator can never get any of it: they could play with a second wallet like anybody else, and nobody can prove who owns a wallet.

### Contests

Up to four, each every N minutes, hours, days or weeks. A round's rules are fixed when it starts, and a change counts from the next round. The running round finishes and pays by its old rules even when the contest is removed. A daily or weekly contest that is added in the middle of a round starts with the next one (weeks begin on Monday 00:00 UTC). A contest of minutes or hours starts as soon as it is saved. At launch the first rounds of all of them start at once.

`boosts: false` (the default) ranks by the plain score: the server divides out the tier's, groups' and items' score boosts, which it knows. Points and score boosts from rules count only when the rule is open to everybody.

### Events

Planned by the creator, never overlapping, at most five waiting, at most 14 days long. How long ahead an event is announced and how long it lasts grows with what it pays, from 10 minutes on (see "Minutes and hours"). It can be planned in the create form too, counted from the launch. When one starts, its share of the event pot is set aside, so nothing that is paid out before can make it smaller. In dollars it still follows the price. It can have a twist: other dials, light and weather while it runs. It can be called off until it starts, not after. What is not won goes back to the event pot.

### Minutes and hours

A coin is decided in its first hours. A creator must be able to run a contest of 30 minutes right after the launch, and players must see the coins arrive soon afterwards. The numbers are in `src/lib/limits.ts`, and pages, server and the reader of sentences all take them from there.

| Part | With minutes and hours |
|---|---|
| Contests | `every: 'minute' \| 'hour' \| 'day' \| 'week'` with a `step`, 10 minutes to 4 weeks. Whole days and weeks follow the calendar as before. Every other length has its own clock, which starts when the contest is saved or the coin is launched: a round begins where the last one ended |
| Events | from 10 minutes on, or counted from the launch (`draft.events`) |
| How often a rule counts | next to run, day and ever: `per: 'minute' \| 'hour'` with a `step`, a window of 10 minutes to 24 hours that moves along. "3 times in 30 minutes" |
| When a rule is open | `rule.time`: `first` so many minutes after the launch, `until` a moment |
| When coins from rules are sent | `rulePay.hours`: every 1, 2, 3, 4, 6, 8, 12 or 24 hours |
| Sitting out | counts rounds, as before |
| Days in a row | stay days. Hours in a row would pay people for not sleeping |
| Player groups | "days played in the last 30" stays days. Early players already go by the minute |
| Boards | the board of the day stays a UTC day. Every running round has a board of its own |
| News | the list of changes shows the time of day. A new short contest says "from now on" |
| Planning ahead | up to 60 days, as before |
| Shop | the time window of an item always was to the minute |

**What can leave a pot.** In one sentence for players: contests and rules never pay more than 50% of the prize pot in 24 hours, and events never more than 50% of their savings. Inside that:

- One round shorter than a day pays 5% of the prize pot at most, and all short contests together 20% in 24 hours. That is what one daily contest may pay, so cutting a day into pieces wins nobody anything.
- Measured with a creator who has ten wallets, wins everything and changes the settings every two minutes (`tests/hours-attacks.test.ts`): in the first six hours 36% of the prize pot leaves, 50% when a week ends in that time, and 50% of the savings for events. Before there were limits for the whole pot, daily and weekly contests alone let 80% and 94% out in the same six hours.
- The 24 hours move along with the clock. They are counted from what is in the pot now plus what has left it, so new fees make room at once.
- When there is not enough room for all rounds, those that began first are paid first. A contest that is added later never takes away from a round that people already play in, except that the pot itself gets smaller.
- One exception to the 5%: the first round of a daily or weekly contest begins with the coin and ends at the next midnight or Monday, so it can be short and still pays its full share. The 50% hold for it too.
- Shown to creators: "At 5% a round, the limit is reached after about 5 rounds. After that a round pays from what comes in new." (`describePace`)
- Shown to players: `ContestView.prizeUsd` is what the round would pay if it ended now, after all limits, and `dayUsd` is the most that all short contests together can pay in these 24 hours, what they have paid included. So a page can say "about $3.80 this round, at most $15 a day". Both grow with every trade, and a prize shrinks when another round is paid first, so they are estimates and not promises. Only the prize of a running event is fixed. When the limit is used up, `note` says so.
- An example with $50,000 traded on the first day, 70% of it in the first hour, 70% of the fees for prizes and a contest every 30 minutes at 5%: on the curve and with the first version built, the first round pays about $0.90, the first three hours $7, the whole day $10. With a round every 10 minutes the day pays the same.

**Rounds that pass their prize on.** A short round with fewer than 3 players who could win, or with less than 0.001 SOL for every winner, pays nothing. The next one may pay that many shares more, up to 20%, and says why it is bigger. An event shorter than an hour needs 3 players too, otherwise its prize goes back into the savings. Contests of a day and longer pay as before.

**Events.** Up to 5% of the savings needs 10 minutes, up to 20% half an hour, and more than that an hour: that long ahead, and at least that long. Events that start within 24 hours count together, so a big one cannot be cut into small ones that only friends hear about. Together they pay 50% at most.

**Wallets picked by hand.** What a creator gives to them stays in the game. Their score boost and the points of rules for them never count in a contest or an event, also when boosts count there. Coins cannot go to them, neither by the choice of the group nor by its name in a rule in words. And a rule that gives something to keep for a score needs a score that everybody can reach.

**Coins from rules.** A shorter rhythm does not pay more. The limit of the day still holds over any 24 hours, one payment is a quarter of it at most (or an equal part when there are fewer than four a day), and the last one of the day can use what is left. Less than 0.0002 SOL for a player waits for the next payment of the same day. However often a rule may count, the walls stay: 5 times a day per player, the minimum holding, an accepted run of 30 seconds. Something to keep, an item or a badge, is given 5 times a day per rule at most.

**What it costs us.** We pay the network. One payment is about 0.000013 SOL, and 0.00013 when the network is as full as our limit for a fee allows. So:

- a short contest has 10 winners at most, all short contests of a game 30 an hour, and 8 rounds run at the same time at most, also for a creator who swaps contests all the time,
- a game sends 2,000 payments of coins from rules in 24 hours at most, and the rest goes out the day after. Winners of contests are not counted and never wait for that,
- one payment from rules goes to as many players as that leaves room for, the biggest claims first, and players read it when somebody was left out,
- together that is about 0.04 SOL a day for a game that uses everything, and a little over 0.4 SOL if the network is full all day, the purchases of the prizes included. A new coin account (0.00077 SOL) is only opened for a prize of 0.008 SOL or more.

**20 times what you hold.** A switch for each contest and event (`holdCap`), off by default. A prize is then at most 20 times what the winner holds from the run until the payment, and what is above it goes to the other places. What somebody has to hold for the first prize stands beside the prize, before the run. See FAIR-PLAY.md.

**Runs that earn nothing.** A run in which nobody played counts for no contest, event or rule. Every winner is played again before the round is paid. A run that does not come out the same has no place, everybody behind it moves up, and the owner of the site can pay it later from the same pot.

**Sentences.** The box for rules reads "once an hour", "3 times in 30 minutes", "in the first hour after the launch" and "for the next 2 hours" in English, Spanish, French, German and Portuguese. A contest ("every 30 minutes the best 3 share 4%") or an event ("30 minutes after the launch, for an hour") is no rule, so the answer says where those are, and has them ready in `contest` and `event`. A plan from a prompt has them in `GamePlan.timed`. They are offered and never added by themselves.

**The controls.** Every length of time is chosen with one control, a number and a unit (`src/components/rules/length.tsx`). What it may be, what it means in words and which way out there is when it does not fit are pure functions in `lengths.ts` with tests. A refusal always says which limit was reached, and where something else works it is one tap away ("Take 10 minutes", "Pay 5% instead"). Every such way out is checked against the same limits before it is offered.

**The first hours.** Above the rulebook in the create form stands a time line of the launch, the rounds and the events (`first-hours.tsx`). It is empty until the creator adds something. The first evening is a suggestion behind a button, and can be taken out again in one tap.

**What players see.** The game page has a panel right under the game (`live-now.tsx`): what runs now, what comes next, and who won, with the coins, the time it took to pay them and a link to the payment on devnet and mainnet. The time is counted from the end of the round to the payment and rounded up. A sentence about every round so far ("All of the last 6 rounds with winners were paid within 40 seconds.") only stands there from three rounds on and only when it is true for every one of them. With no winners yet the panel says so and shows no example.

**A round that ends during a run.** A run counts for the round in which it ends, and an event only takes runs that were started for it. The player hears it a minute before and at the end. After the run the server says in `news` whether it missed a round, and which one it counted for instead.

## 3. Players

- **Tiers**: a ladder by coins held, as today. New perk: shop items they can use for free while they hold.
- **Groups**: other kinds of players: regulars (days played), supporters (coins spent), early players, champions (contests won), holders of another coin from this site, hand-picked wallets. Several can apply. The best perk of each kind counts. The game gets one merged tier.

## 4. Shop

Empty at first. New per item: a price in dollars that follows the coin (the server converts at purchase, and never by more than the last synced price says), a limited number, a time window, only from a tier up. Sold items keep their protection (`keepSold`): after the first sale the limited number only goes down, and never below what was sold. Free items from tiers, groups or rules are not sales and are never "owned" after the reason is gone, except items a rule has given: those are kept.

## 5. Dials, look, length

`manifest.dials` lists the numbers a creator may turn, with ranges that stay playable. The host sends the values, the engine puts them into `ctx.params` before the game is set up. The same goes for light and weather. `minutes` ends a run by the clock. The hourly check and every playtest use the creator's values, because that is what players get. A key the live version no longer has is ignored.

`manifest.without` lists what a rule can change in most games and what means nothing in this one: `time`, `weather`, `life`, `heal`, `damage`, `speed`. A gem tray under a lamp has no weather and no health. The rulebook greys these out with a sentence, the reader of rules says it, the server refuses a new rule with one and drops them from the look of the game and of an event, and the engine does nothing with them. A rule that was there before stays, and the page says that it does nothing. A build may not put something on the list that a saved rule uses.

### The coin in its own game

`settings.signs` is `{ on, line, wish }`. Left out means on, with nothing to add. The switch "Show my coin in the game" is in the step "Your game" of the create page and in the chapter Feel, in the studio as well.

- `on: false` hides every sign the next time somebody opens the game, without a build. The AI is told to add none.
- `line` is up to 40 letters and stands on the signs in the place of the coin's name. `signLineProblem()` in `src/lib/signs.ts` refuses words that sell (buy, price, 100x, earn, free money), and `wording.ts` what it refuses everywhere. The page and the server ask the same function.
- `wish` says where the creator wants them, and goes to the AI with every build. A build that ignores it, or that loses the signs the game had, is not accepted (`signsGone()` in `signs-part.ts`).

## 6. Card packs come from words

- The creator writes what packs do, in the game's prompt or in one box: "after every gym leader you rip a pack". No spots, titles or places to fill in.
- Collector Crypt switches on by itself when the prompt asks for packs (`GamePlan.packs`), and the page says so in a sentence, with the switch to turn it off. **Jupiter needs no switch of its own**: whenever packs are on and it works on this site, SOL is turned into the USDC a pack costs.
- The AI decides where and when. It writes `manifest.packs` (menu, shop, a stand in the world, or a moment) and calls `ctx.offerPack(id)` at a moment. The server checks every title and line, drops what is not allowed, and picks the pack from the creator's allowed ones. If the live version offers none yet, there is one place in the menu, so packs work from the first minute.
- `spotsOf(gameId)` is the only function that says which spots exist. Old saved spots keep working through it.
- An offer at a moment is a card drawn by the engine with "Open a pack" and "Not now". Only a real press opens our sheet. At most one offer per minute and five per run.
- The game may learn that a pack was opened, and the name and rarity of the card, so the AI can show it: on a shelf, as a companion, in a story line. It never learns the price or value. Never score, strength or prizes.
- Nobody needs a pack to finish a game. Players under 18 and in blocked countries never see an offer, and the game goes on.

## 7. What the AI is told

Builder prompts get the brief (see QUESTIONS.md), the rules in sentences, the wishes for this step, the "never" list, the pack idea, the moments and dials to keep, and the ids it must wire up. It cannot change any of them. A build that drops a moment, a dial or a rule hook that a saved rule uses is refused by the policy check with a clear message.

What gets built next, for how much, what the AI leaves alone and whether the creator looks first is another matter and stands in [DIRECTOR.md](DIRECTOR.md). A sentence in the box of the page "Build" that is a rule goes to the rulebook, because rules cost nothing.

## 8. What players see

The game page has a "Rules" section in the same sentences: where the money goes and what each pot has done so far, running contests with the time left, planned events, who gets what, the rules, and a list of what the creator changed and when. Every change is an entry there, written by the server.

## 9. The site opens with the kinds of games that are ready

Decided by the owner on 2026-12-23. Ready at opening: fps, slasher, racer, runner, towers, cards, puzzle, dash, blocks. On 2026-12-24 football with cars (carball) and the battle royale (royale) came along, on 2026-12-25 football (football). The others in `TEMPLATES` follow one by one after that.

- A kind counts as ready when its folder in `games/templates` exists. Ask the server for that, never keep a second list in a page, so a new kind shows up by itself the day it is added.
- Pages show, count and offer only kinds that are ready. No "coming soon" tiles, no promise of a number or a date.
- A prompt for a kind that is not ready is not launched quietly from a neighbour: the page says that it is not possible yet, and the creator picks the ready game that comes closest, or waits. See "The lock" in QUESTIONS.md.

## 10. Playing together

Only on a site with a program for matches (`ROOMS_URL`). Without it no page has a word about any of this. The whole plan is in [MULTIPLAYER.md](MULTIPLAYER.md).

- The creator decides, on the create page and in the studio ("Can people play it together?"). Without an answer the description decides: what it plainly says about playing together is in the game, and one that says nothing about others stays a game for one player. Only what the manifest of the game lists is offered (`rooms`).
- **Own ways to play.** Where the game says so (`match` in its manifest, now the shooter, the racer, the axe game, the gem table, the card table, the block world, football with cars, football and the island), the creator shapes up to five: a ready-made one with one press, or an own one from two questions, "who plays with whom" and "what wins". Everything else about it can be changed after that. Nothing is filled in, and only what the game can do stands there. The parts and what they mean are in `src/lib/match-parts.ts`, what fits a game in `match.ts` (`fits`, `missing`, `nearest`). Tower defence has one way: up to four hold the valley together.
- "Duo vs duo, best of 5" in the description is read into such a way by its words (`lib/match-words.ts`, `ai/read-format.ts`), and by the model that asks the questions for all other languages. A match this game cannot play is a wish to settle before the launch: the sentence says what is missing, and one answer takes the closest one it can play (`format` in `ask/can.ts` and `ask/locks.ts`).
- **Whoever wins as a side shares the prize of the match.** A larger side, more places or more people never pay more than one winner alone. The creator can give the second and third place a part of it. Computers never get any.
- A match with a goal in the creator's own words has no prize yet, because nobody can check who has won it. The studio says so next to the prize, and the players before the match.
- What the description says about it is found by words, not by a model (`ai/plan-together.ts`). **As long as the creator has not answered, it counts without a press:** the question shows it as chosen, "From your description, and in your game", and one press changes it or takes it out, "Alone" too. One function works it out for the page, the rules, the check before the launch and the launch itself: `asSaid()` in `src/lib/together.ts`. His own answer always wins, and what only a model has guessed waits for "Use it". The same for "the winner gets 500 coins", which becomes a rule for the winner of a match (`winsInPrompt` in `ai/read-together.ts`): that one is a rule, and rules are only offered.
- "The winner gets the whole pot" cannot be done. The page says what a match pays instead: 5% of the prize pot at most.
- Rules, contests and events can say where they count: alone, as a team, against each other. A win over people is known from the receipt of the match, never from the game.
- Entry fees, stakes and coins for bringing friends are refused with a sentence that says what works instead.
- Players see in the menu what each button can earn now, before the match whether it counts for them, and after it one reason when something did not. All of these sentences are in `src/lib/rooms.ts`.
