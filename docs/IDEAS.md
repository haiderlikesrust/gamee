# Ideas for Ploot

A ranked list to say yes or no to. Written 22 December 2026, checked against the code of that day.

How to read it:

- **Effort**: small is up to 3 days, medium is 1 to 2 weeks, large is 3 weeks or more. These are guesses for one developer.
- **[calc]** is worked out from our own code. **[guess]** is an opinion. Numbers in square brackets like [3] point to the sources at the end.
- "Legal check" means: ask a lawyer before it goes live. Nothing here is legal advice.

## Four facts behind the ranking

1. **Most games will be poor.** On pump.fun the creator fee is 0.30% of a trade until the coin bonds. All of it pays the AI until the first version is built, then half, minus the 10% reserve: 0.135% of trading volume. The full $30 build needs about **$21,900 of volume** [calc]. On pump.fun, only about 0.26% of coins were bonding in June 2026 [1]. So the free first version and cheap running count for more than the last milestones.
2. **After the last milestone nobody plans new work.** The scheduler stops at the last milestone. After that, fees only pay for fixes and for what the creator asks.
3. **The creator earns nothing from fees, and neither does the owner.** One half goes to the AI, one half to the treasury. A creator can only earn by selling their own coins. That is a push in the wrong direction.
4. **Nothing in a game lasted** when this was written. Since then saved progress ([SAVES.md](SAVES.md)), matches between players and checked runs ([FAIR-PLAY.md](FAIR-PLAY.md)) were built.

---

## 1. Do these first

### 1. Saves that last

**What:** Every game can remember a player's progress, best score and settings.

**What people see:** You come back tomorrow and your farm, your level and your sound setting are still there. Play first, sign in later: the guest save moves to your wallet.

**Why it matters:** The "Depth" milestone promises "a reason to come back", but a game has nowhere to keep one. Farm, tycoon, block and card games hardly work without saves. CrazyGames requires progress to be saved for games with accounts [2].

**How it fits:** The game must not get storage. It asks the page around it. New `save` and `load` messages in `src/lib/bridge.ts`, handled in `game-host.tsx`. A `saves` table (game, wallet, up to 32 KB, one row each). Guests are kept in the browser by our page. `ctx.save` in the engine, plus a chapter in `games/ENGINE.md` and a changed line in `policy.ts`.

**Effort:** medium. **Running cost:** close to zero. Write at most every 10 seconds per player.

**Main risk:** A save can be faked. So a save may never decide ranking, rewards, items or tiers. An AI update can also break old saves. Give saves a version number and let the playtest load an old one.

**Checked in code:** Does not exist. The sandbox blocks it on purpose, so it has to go through the page. No blocker.

### 2. Daily run and "beat my score" links

**What:** Once a day everyone plays the same level with the same enemies, and any run can be sent to a friend as a challenge.

**What people see:** A "Today's run" button. After a run: "Send to a friend". The friend opens the link, sees your score and plays the same run at once, without a wallet.

**Why it matters:** It is a fair contest, a reason to return each day, and a link worth sending. Sharing a fixed seed for a day is a well tested idea [3]. In a Poki survey, 54% said they often play with friends or family [4].

**How it fits:** The engine already has seeded randomness (`ctx.rng`), but seeds it from the clock (`boot.ts`). Send the seed in the `init` message instead, store it with the run in `runs`, add a daily board next to the normal one, and a route that draws the preview picture.

**Effort:** medium. **Running cost:** close to zero.

**Main risk:** Code that uses `Math.random` for things that matter makes two runs differ. Today that is 3 places in the shooter, 8 in the slasher and 3 in the shared enemy code. Some may be only for looks.

**Checked in code:** Seeded randomness exists. The seed message, the daily board and share links do not. No blocker, but it gets more expensive with every new template that uses `Math.random`.

### 3. Share the building fee once the game is built

**What:** When the build is paid, the AI half of the fee is split between upkeep, the creator and the platform.

**What people see:** The creator sees "Your game is finished. You now earn a share of its fees." Everyone sees the split on the game page.

**Why it matters:** It gives creators a reason to stay that is not selling. It gives the owner an income. Before that point every cent still builds the game.

**Example:** At $100,000 of volume in a month, the AI half is about $150 on the curve [calc]. A split of 50% upkeep, 25% creator, 25% platform would be $75, $37.50 and $37.50. The split is a suggestion [guess].

**How it fits:** The fee claim in `chain/pump.ts` already sends this half on from the treasury in the same transaction. A split is a few more transfers in the same transaction. New entry kinds in `ledger.ts`, one place that decides the split, and new text on `/how`.

**Effort:** medium. **Running cost:** none, apart from network fees.

**Main risk:** Pump.fun's plain creator fees brought many low effort launches and did not change how most creators behaved [5]. So pay only for a finished game that people really play, and keep an upkeep reserve first. **Legal check needed:** sharing income from trading can change how the law sees the coin.

**Checked in code:** Nothing exists. The fee on the chain does **not** have to change. But the public promise does, so decide it before the first real launch.

### 4. Holders choose what gets built next

**What:** Each week, holders who play pick the next thing the AI builds, paid from the game's own fees.

**What people see:** Three options, for example "a boss level", "a second map", "a co-pilot". A vote button. A bar with how much is saved up. Later: "You voted for this. It is live."

**Why it matters:** It fills the gap after the last milestone. It is a reason to hold that has nothing to do with the price.

**How it fits:** Two tables (proposals, votes). When the vote closes, the winner becomes a normal `request` job, which already exists with a budget and a playtest. News goes into the existing feed.

**Effort:** medium. **Running cost:** one job per week, only if the game can pay. Writing the three options costs a few cents [guess].

**Main risk:** One big wallet decides everything. So cap each wallet, and count only wallets that played that week. The creator can veto. Votes may only choose features. Never prices, rewards or treasury money. Add it to the legal check.

**Checked in code:** Request jobs, budgets and the feed exist. Proposals and votes do not. No blocker. Only one job per game runs at a time, so a bug fix may go first.

### 5. Remix a game

**What:** Launch your coin with a game that starts from someone else's finished game, not from an empty template.

**What people see:** A "Remix this game" button where the creator allows it. The new page says "Remixed from ..." with a link back.

**Why it matters:** The new game starts at the level of a $50 or $100 build and pays nothing for it. That helps most with fact 1. The first creator gets credit and visitors.

**How it fits:** Each published version already keeps its full source. `publishTemplate` in `ai/versions.ts` copies a template folder. A remix copies `versionDir(game, n)/src` instead, then changes name, colours, coin and shop. Needs an "allow remixes" switch, one field in the launch draft, and a line on both pages.

**Effort:** medium. **Running cost:** saves money. One extra playtest per launch.

**Main risk:** Twenty copies of the same game. Only games that finished "Core gameplay" can be remixed, only with the creator's yes, and the home page shows the original first. Pictures that belong to the old brand must be left out.

**Checked in code:** Source snapshots exist. Nothing blocks it. One thing to watch: template launches skip the playtest because templates are trusted. A remix must not skip it.

---

## 2. Strong ideas

**1. Play before you sign.** After the prompt, the creator plays the picked template with their own name, logo and colours, before paying anything.
*Why:* it shows what they get and prevents wrong template picks. *Fits:* `publishTemplate` already does this without AI, it needs a draft version that is deleted after a day.
*Effort:* medium. *Cost:* some disk space. *Risk:* people use it as free hosting, so limit it per wallet.

**2. Trust panel.** One box on each game page: how much the creator still holds, what they sold, real players next to trades, what the treasury did.
*Why:* buyers see at once if a creator left. *Fits:* balances and ledger exist, creator sales need a small on-chain reader.
*Effort:* medium. *Cost:* a few more RPC calls. *Risk:* creators can use a second wallet, so say "known wallet" and never "safe".

**3. Sleep mode for quiet games.** No players for a day means one check a day and slower syncing. The first visitor wakes it.
*Why:* today every live game is played by the bot each hour, one after another. That is room for roughly 120 to 140 games [calc]. *Fits:* one condition in `autofixSweep`, one in the worker's sync.
*Effort:* small. *Cost:* saves money. *Risk:* a broken quiet game stays broken for up to a day.

**4. Clips.** After a run, save the last 15 to 30 seconds as a video with the game's name and link on it.
*Why:* Roblox reported over 240 million recorded videos within months [6]. *Fits:* the engine records its own canvas, the page offers the download. Nothing is uploaded in the first version.
*Effort:* medium. *Cost:* none for us. *Risk:* recording slows weak computers, so make it a setting and test on a slow laptop.

**5. Player passport.** One profile for all games: a name, badges, best scores, games played.
*Why:* boards now show wallet addresses, which nobody remembers. *Fits:* `profiles` and `badges` tables, a page per player.
*Effort:* medium. *Cost:* close to zero. *Risk:* rude names and fake identities, so filter names and never show one as "verified". Badges cannot be sold.

**6. One goal for everybody.** All players of a game work on one shared goal for a day, like a boss with a million health.
*Why:* it feels like playing together without live multiplayer. *Fits:* add up accepted runs on the server, show the bar in the game and on the page.
*Effort:* medium. *Cost:* close to zero. *Risk:* faked scores, so cap what one wallet adds and give only looks as the prize.

**7. Quests and streaks that pay in looks.** "Finish three runs" or "play four days this week" unlocks a skin or a badge.
*Why:* a reason to return that costs the treasury nothing. *Fits:* `skin` items exist, this needs a free way to get one.
*Effort:* medium. *Cost:* close to zero. *Risk:* streaks can feel like a chore, so never take anything away for a missed day.

**8. Creator launch kit.** Finished pictures, a short trailer and three post texts, made right after launch.
*Why:* a coin without players earns nothing, and most creators cannot make a trailer. *Fits:* the playtest browser already plays every version and takes a screenshot, it would also record video.
*Effort:* medium. *Cost:* server time, a few cents of AI for text [guess]. *Risk:* texts must never mention price or profit. Some countries have strict rules for coin advertising [7], so legal check.

**9. Player-made levels.** Players build a level inside the game and share it by link.
*Why:* new content without any AI cost. *Fits:* a level is plain data, checked by the server and stored like a save. Needs idea 1 above first. Good for blocks, golf, racing and tower defence.
*Effort:* large. *Cost:* close to zero. *Risk:* offensive levels, so add a report button and hide after a few reports.

**10. Playable embeds.** Put the real game into a blog or another site with one line of code.
*Why:* the best advert for a game is the game. *Fits:* our headers forbid it today (`frame-ancestors 'self'`). Needs a separate `/embed` page that has no wallet at all and a "Play for real" button.
*Effort:* medium. *Cost:* traffic. *Risk:* fake sites around our game. Without a wallet on the page there is nothing to steal there.

**11. Holders test new versions first.** The AI's new version goes to volunteers among the holders for some hours, then to everybody.
*Why:* a perk without money in it, and fewer broken releases. *Fits:* versions have numbers and are already served by number, this adds a "beta" state next to "live".
*Effort:* medium. *Cost:* none. *Risk:* small games have too few testers, so it goes live by itself after a set time.

**12. Follow a game.** Get one message when a new version, a daily run or a vote starts.
*Why:* today people must remember to look. *Fits:* the `events` table has the news. Start with browser notices and a Discord plugin that posts to the creator's own server.
*Effort:* medium. *Cost:* close to zero. *Risk:* spam, so one message a day at most and never about the price.

---

## 3. Bold bets

**1. Proven runs (the boldest one).** The game records what the player pressed. Before a reward is paid, our server plays the winning run again and checks that the score comes out the same.
*Why:* faked scores are the weak point of every reward we pay, and `play.ts` says so openly. The same recording also gives watchable winning runs, ghosts to race against and clips. I found no launchpad that does this.
*Fits:* fixed 60 steps per second, seeded randomness and headless Chrome all exist. Missing: recorded input, look movement tied to steps, no use of real time or `Math.random` in game rules.
*Effort:* large. *Cost:* one replay per winner, so minutes of server time per game and day. *Risk:* small number differences between browsers can break a replay [8]. Try it on one template first. It stops invented scores. It does not stop a bot that plays well.

**2. Rooms with friends.** Send a link, and up to 8 friends are in the same game.
*Why:* CrazyGames says multiplayer games keep players twice as long [9]. *Fits:* our page holds the connection and passes on small messages, so the game still has no network. Rooms should not run on the SQLite server. A hosted service like Cloudflare Durable Objects bills by use [10].
*Effort:* large. *Cost:* must be measured in a test. *Risk:* cheating, lag, rude players. No coins between players, and start with one racing template.

**3. Guest characters.** A hero or item from one game visits another game, if both creators agree.
*Why:* two small communities meet. No single game can offer this alone. *Fits:* the shared model kit makes it possible, the item needs one common description.
*Effort:* large. *Cost:* one AI job per game, paid by both. *Risk:* it only works for looks. A sword from a farm game has no meaning in a race.

**4. Players judge the AI.** The AI builds two versions of one new feature. Half of the players get A, half get B. The one that people play longer stays.
*Why:* better than any review by the AI itself. *Fits:* versions and session times exist, sessions already belong to a version.
*Effort:* medium. *Cost:* doubles the AI cost of that step, so only for games with money. *Risk:* most games have too few players for a clear result. Set a minimum, about 200 sessions per side [guess].

**5. Arcade weekend.** Once a month all games share one theme, one badge set and one big board.
*Why:* small games get visitors from big ones. *Fits:* one shared rule per game type ("low gravity"), set by the server as a parameter, no AI job. Needs passport and daily run first.
*Effort:* medium after those. *Cost:* close to zero. *Risk:* feels empty with few games. Wait until at least 30 are really played [guess].

**6. An app in the Solana phone store.** One Ploot app with all games in it.
*Why:* the store accepts web apps in a simple Android shell [11], and its users already have a wallet. *Fits:* the site can already be installed. Touch controls exist in the engine.
*Effort:* medium. *Cost:* low. *Risk:* 3D games on weak phones. Test the four templates on a cheap phone first.

---

## 4. Quick wins (a day or less each)

1. Rank the daily board and rewards by the score **without** tier and item multipliers.
2. Use the newest playtest screenshot for link previews. Today it is the cover of the coin, which is never the one of its template.
3. Put "All checks passed" into one line in the build feed. The hourly check adds up to 24 equal lines a day, and the feed shows 6.
4. Add a "Most played" order to the home page. Today there is new, market cap and building.
5. Show old and new values when a creator changes prices, tiers or rewards. Today it only says that something changed.
6. Remember sound, music and mouse settings per browser. A first small piece of saves.
7. Add "Play this version" to each patch note. The server already serves old versions, so everyone can see how the game grew.
8. Show yesterday's winners with their payout links, and an all-time board.
9. Count a visitor without a wallet once a day. Today every reload counts as a new player.
10. Add a share button to the screen after a run.

---

## 5. Looked at and dropped

- **Play to earn for everybody.** Paying people to play works only while new money comes in. Rewards for a few best players are enough.
- **Matches for coins between two players.** Stake, chance and prize together look like gambling in many places. Faked scores make it worse.
- **Prize pools filled by entry fees.** One guide for skill games warns against exactly this [12]. Keep rewards coming from the treasury, with the amount shown before the day starts.
- **Paid invites for buyers.** The UK bans "refer a friend" bonuses for crypto [7]. Challenge links do the same job without money.
- **Random paid boxes in the normal shop.** Gambling rules, and trouble with parents. Real card packs through the Collector Crypt plugin are already a big step. Do not add a second kind.
- **Game events set off by big buys or the price.** It would push people to trade, and invites fake volume.
- **A Ploot coin.** It splits attention, adds legal risk and solves no problem that a player has.
- **Shop items as tradable NFTs.** Items become investments, and every balance change by the AI hurts somebody's money.
- **Lock coins and earn more coins.** A promise of return. Holder tiers already reward holding.
- **Telegram mini app.** Telegram allows only the TON chain there [13]. A plain link to the game page is fine.
- **Discord activity with the coin inside.** I could not read their current crypto rules. Post news to Discord instead.
- **An open chat on the site, and live streams.** Somebody must moderate day and night. The chat of a lobby is something else: a few people for a few minutes, and nothing is kept.
- **AI characters that talk live.** Every player would cost AI money with no upper limit. Let the AI write many lines once, during a build.
- **One store app per game.** Reviews, keys and updates for each game. One app for all is enough.

---

## 6. What should change in things already being built

1. **Rewards favour big holders.** The tier multiplier (1.1 to 1.25 by default, up to 3 if the creator sets it) and a paid score item are part of the ranked score, and the ranked score decides who gets paid. That is unfair, and paying for a better chance to win money is legally weak. Quick win 1 fixes the biggest part. The engine must then send the plain score too. Extra lives and stronger items still help a little. The daily run could switch them off for everybody.
2. **New templates should be ready for seeds and saves now.** Rule for all 24: `ctx.rng` for everything that changes play, `Math.random` only for looks, and one place that holds the progress. The shooter example in `games/ENGINE.md` uses `Math.random` and should not. Fixing 24 templates later costs far more.
3. **Collector Crypt must stay optional and outside the game window.** One study of its packs found that about 78% of buyers ended with less cash than they spent, not counting cards they kept [14]. Treat it like gambling until a lawyer says otherwise. Our page, not the game, shows price, odds and buyback terms. Add an age and country check, and a spending limit. No pack may be needed to finish a game. This also fits our own rule that nothing paid is ever required.
4. **There is no age or country check on the site yet.** I found none in the code. Decide with a lawyer if one is needed before mainnet.
5. **"Buys the coin back" on `/how` can sound like price support.** Better: "Pays the best players in the game's coin." Fees that pay for building may also place the coin outside what the SEC staff described as a plain meme coin [15]. Legal check.

---

## 7. Sources

Opened and read, unless marked otherwise.

1. The Block, 16 June 2026, pump.fun activity and graduation rate: theblock.co/news/ecosystems (article 404806)
2. CrazyGames, account integration: docs.crazygames.com/requirements/account-integration
3. Game Developer, "The 24-hour ticket", daily runs, 2017: gamedeveloper.com
4. Poki, State of web gaming 2026: poki.com/blog/state-of-web-gaming-report-2026
5. The Block, 9 January 2026, pump.fun creator fees: theblock.co/news/markets (article 384975)
6. Roblox, Moments, September 2025: about.roblox.com/newsroom/2025/09/roblox-moments-user-generated-discovery. The number is for all video captures, not only for Moments.
7. FCA, marketing crypto to UK consumers: fca.org.uk/firms/cryptoassets/marketing-uk-consumers, and the FCA press release on the new rules
8. Articles on checking scores by replay: dev.to ("Don't trust the score") and Gigazine (Open Hexagon, only seen as a search result)
9. CrazyGames, multiplayer requirements: docs.crazygames.com/requirements/multiplayer. This is their own claim.
10. Cloudflare, Durable Objects pricing: developers.cloudflare.com/durable-objects/platform/pricing
11. Solana Mobile, publishing a web app: docs.solanamobile.com/dapp-store/publishing-a-web-app
12. PocketGamer.biz, 2014 guest post on skill games and gambling law. Old, mostly about the US, written by a company that sells such tournaments.
13. Telegram, blockchain guidelines: core.telegram.org/bots/blockchain-guidelines
14. Bitquery, Collector Crypt packs: bitquery.io/investigations/collector-crypt-jupiter-gacha
15. SEC staff statement on meme coins: sec.gov/newsroom/speeches-statements/staff-statement-meme-coins. See also Sidley's note on the SEC's March 2026 interpretation: sidley.com

Also looked at: flip.money and its beta page. It is a closed beta. The waiting page lets you play a small game before you sign up, which is a good lesson for us. It says nothing about how creators earn.

The calculations use the fee pump.fun takes on its curve (1.25%, of which 0.30% is the creator fee), a target of $30 for the whole build and a reserve of 10%. They were done again on 28 December 2026, when coins moved to pump.fun.
