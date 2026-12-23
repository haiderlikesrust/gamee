# The rulebook: how a creator defines a game

The creator owns the game. Everything here is free to change, works without an AI wherever it can, and is readable by players in the same words. Types: `src/lib/types.ts` (the contract, already written). Sentences and helpers shared by page and server: `src/lib/rules.ts`.

What the owner of this site asked for, in their words: "give coin creators alot of freedom in way they can define their game like what happens w the 1.5% of the games treasury and so much more", "no solid framework to define rules of rewards of game logic etc", "when i say collecter crypt its not give a spot its like ill say in game do something in my prompt and then ai will use collecter crypt and jupityer". They were also annoyed that the shop and the holder tiers came already filled in.

So: **nothing is filled in for the creator.** The shop is empty, the only tier is "Everyone", there are no rules, no contests, and the treasury saves everything. Suggestions exist, but only behind a button, and they show what they would add before they add it.

## 1. The rule sentence

`WHEN something happens · FOR these players · THEN do this · HOW OFTEN`

Example: When a boss is beaten, for players in tier Veteran, give 500 coins, once a day.

- **When**: a moment of this game (its manifest lists them), a run starts or ends, a score is reached, a time is survived, days in a row, a shop purchase, a pack opened, or the creator's own words.
- **Then**: points, score boost, extra life, heal, damage or speed boost, a line of text, light and weather, offer a card pack, a free shop item, a badge, coins from the prize pot, or the creator's own words.
- Words on either side are built by the AI. Until the live version contains them the rule waits, and both the creator and the players' page say so. The AI adds a moment `rule-<rule id>` to the manifest for a "when" in words and calls `ctx.onRule('<rule id>', fn)` for a "then" in words. A rule with ready-made parts on both sides works the moment it is saved.
- A creator can also write a whole rule in one line ("when someone beats the boss give them 500 coins once a day") and get the finished sentence back to check: `POST /api/rules/read` with `{ text, slug? | template? }`. Words first, a small model only if the words do not settle it, same limits and budget rules as `/api/plan`. It never saves anything.

### Where a rule runs

| Part | Decided by | Why |
|---|---|---|
| Which rules apply to this player (tier, group, limit used up) | server | the game never learns a wallet or a reason |
| Moments, score reached, time survived | the engine in the game | only the game knows |
| Actions in the game | the engine | no money involved |
| Item, badge, coins | server, only with an open ranked run of that wallet, within the limit | the game's word is never enough |
| Streak, purchase, pack opened | server | it knows without the game |

Games run in the player's browser, so a moment can be faked. Therefore money from rules has hard walls that do not trust the game: 5 per player per day at most, a minimum holding, a run that was accepted by the plausibility check and lasted long enough, never the creator or the treasury wallet, and all coin rules together pay `rulePay.share` percent of the prize pot per UTC day at most. Claims are paid after the day has ended. If they add up to more than the limit, everybody gets the same fraction. Say "up to" wherever a coin rule is shown.

An opened pack can start text, a look, a badge or words, never score, strength, items or coins. The schema refuses the rest. The builder is told the same for words, and the reviewer of a build checks it.

## 2. The treasury

Two streams: SOL from fees and coins from the shop. `treasury.fees` and `treasury.shop` say how each is split between four pots.

| Pot | What happens |
|---|---|
| prizes | contests (every day or week) and coin rules pay from it. SOL buys coins first, the way rewards do today |
| events | saved until the creator plans an event. This is also the neutral default: 100% |
| build | SOL goes to the expenses address and is credited to this game's AI budget, with the usual haircut |
| burn | SOL buys coins, and all coins in the pot are burned |

- Money goes into its pot in the same database transaction that books it. A pot never lends to another one. Changing the split only counts for new money, so nobody can move prize money into something else.
- The sum of the pots always equals the treasury's book balance, in SOL and in coins, to the base unit. That is an invariant with a test that hammers it.
- Only `ledger.ts` writes ledger and pots. Every on-chain move (buyback, burn, transfer to the expenses address, prize) is written down before it is sent and safe to repeat after a crash, like `buybackOnce` and `payReward`.
- Below the dust limits money just waits in its pot.
- A game that existed before keeps its behaviour: old `rewards` become one daily contest with the same share, winners and holding, and 100% prizes. Old balances go to `prizes` when rewards were on, otherwise to `events`.
- Wording: burning is "takes coins out of the supply for good". Never say or hint that it moves the price. Never "buyback". Prizes are "pays the winners in the game's coin".

Not offered, on purpose: paying holders for holding, locking coins for more coins, prize money from entry fees, chance (raffles, jackpots, mystery boxes), paid invites, anything set off by a price or a big buy, and the creator paying themselves, in any form or through any pot, contest or rule. The owner of the site decided this on 2026-12-23. So a coin rule cannot be aimed at hand-picked wallets (the schema refuses it), and the creator's wallet never wins or gets coins from a rule. Pages may say "the creator's wallet gets nothing from the treasury". Do not say that a creator can never get any of it: they could play with a second wallet like anybody else, and nobody can prove who owns a wallet.

### Contests

Up to four, each daily or weekly (Monday 00:00 UTC). A round's rules are fixed when it starts, and a change counts from the next round. The running round finishes and pays by its old rules even when the contest is removed. A contest that is added in the middle of a round starts with the next one. At launch the first rounds start at once.

`boosts: false` (the default) ranks by the plain score: the server divides out the tier's, groups' and items' score boosts, which it knows. Points and score boosts from rules count only when the rule is open to everybody.

### Events

Planned by the creator, announced at least an hour ahead, one hour to 14 days long, never overlapping, at most five waiting. When one starts, its share of the event pot is set aside, so the prize shown is certain. It can have a twist: other dials, light and weather while it runs. It can be called off until it starts, not after. What is not won goes back to the event pot.

## 3. Players

- **Tiers**: a ladder by coins held, as today. New perk: shop items they can use for free while they hold.
- **Groups**: other kinds of players: regulars (days played), supporters (coins spent), early players, champions (contests won), holders of another coin from this site, hand-picked wallets. Several can apply. The best perk of each kind counts. The game gets one merged tier.

## 4. Shop

Empty at first. New per item: a price in dollars that follows the coin (the server converts at purchase, and never by more than the last synced price says), a limited number, a time window, only from a tier up. Sold items keep their protection (`keepSold`). Free items from tiers, groups or rules are not sales and are never "owned" after the reason is gone, except items a rule has given: those are kept.

## 5. Dials, look, length

`manifest.dials` lists the numbers a creator may turn, with ranges that stay playable. The host sends the values, the engine puts them into `ctx.params` before the game is set up. The same goes for light and weather. `minutes` ends a run by the clock. The hourly check and every playtest use the creator's values, because that is what players get. A key the live version no longer has is ignored.

## 6. Card packs come from words

- The creator writes what packs do, in the game's prompt or in one box: "after every gym leader you rip a pack". No spots, titles or places to fill in.
- Collector Crypt switches on by itself when the prompt asks for packs (`GamePlan.packs`), and the page says so in a sentence, with the switch to turn it off. **Jupiter needs no switch of its own**: whenever packs are on and it works on this site, SOL is turned into the USDC a pack costs.
- The AI decides where and when. It writes `manifest.packs` (menu, shop, a stand in the world, or a moment) and calls `ctx.offerPack(id)` at a moment. The server checks every title and line, drops what is not allowed, and picks the pack from the creator's allowed ones. If the live version offers none yet, there is one place in the menu, so packs work from the first minute.
- `spotsOf(gameId)` is the only function that says which spots exist. Old saved spots keep working through it.
- An offer at a moment is a card drawn by the engine with "Open a pack" and "Not now". Only a real press opens our sheet. At most one offer per minute and five per run.
- The game may learn that a pack was opened, and the name and rarity of the card, so the AI can show it: on a shelf, as a companion, in a story line. It never learns the price or value. Never score, strength or prizes.
- Nobody needs a pack to finish a game. Players under 18 and in blocked countries never see an offer, and the game goes on.

## 7. What the AI is told

Builder prompts get the rules in sentences, the wishes for this step, the "never" list, the pack idea, the moments and dials to keep, and the ids it must wire up. It cannot change any of them. A build that drops a moment, a dial or a rule hook that a saved rule uses is refused by the policy check with a clear message.

## 8. What players see

The game page has a "Rules" section in the same sentences: where the money goes and what each pot has done so far, running contests with the time left, planned events, who gets what, the rules, and a list of what the creator changed and when. Every change is an entry there, written by the server.

## 9. The site opens with nine kinds of games

Decided by the owner on 2026-12-23. Ready at opening: fps, slasher, racer, runner, towers, cards, puzzle, dash, blocks. The others in `TEMPLATES` follow one by one after that.

- A kind counts as ready when its folder in `games/templates` exists. Ask the server for that, never keep a second list in a page, so a new kind shows up by itself the day it is added.
- Pages show, count and offer only kinds that are ready. No "coming soon" tiles, no promise of a number or a date.
- A prompt for a kind that is not ready still works: it starts from the closest ready one, and the page says so in a sentence, as today (`fit: 'loose'`).
