# Coinop architecture

Launch a coin on Meteora, get a 3D browser game that uses it as currency. Trading fees pay an AI to build the game and keep it working.

## The loop

1. A creator fills in two steps, in this order.
   - **The coin:** name, ticker, logo, description, links, dev buy.
   - **The game:** the prompt, who builds it (Claude or ChatGPT), whether pictures come from Higgsfield, and the rulebook: shop, tiers, groups, rules, treasury and dials (`CREATOR-RULES.md`). None of that is filled in for them.

   The server picks the template from the prompt. The creator sees which one and cannot change it, because starting from the wrong base wastes the game's budget. Words in the prompt settle most cases for free. A cheap model is asked only when they do not, and the answer is stored per prompt.
2. They sign one transaction. It creates the coin on a Meteora Dynamic Bonding Curve: $2,000 start market cap, $30,000 bonding market cap, 3% trading fee.
3. The coin and a playable template version of the game go live together.
4. Every trade pays the fee. Meteora keeps 20% of it. The rest is split 50/50 **on-chain by Meteora's program**:
   - pool *partner* = the keeper, claimed with receiver `OPS_WALLET` (funds the OpenRouter card)
   - pool *creator* = the game's own treasury wallet
5. The worker claims fees and credits the game's ledger. The treasury's half is divided over its pots by the creator's plan (see "The treasury"). When a milestone is funded, the AI builder runs, playtests the result in headless Chrome and publishes a new version.
6. Every hour the worker bot-plays the live version, collects crash reports and player bug reports, and runs an AI fix job if anything is broken and the game can afford it. A report from players only counts once two people sent it (see "Who counts as a person").
7. After bonding, liquidity moves to Meteora DAMM v2, permanently locked half and half, and keeps paying the same fee to the same two places.

## Processes

- `next` serves the site and API. It never calls an AI model except the planner (`ai/plan.ts`), a cheap one that picks the template and suggests the economy when the words of a prompt do not settle it. It never runs builds. `src/instrumentation.ts` runs once when it starts. It lists missing settings right away, and until they are there every request fails. It also warns when a real chain has no RPC address for browsers, because wallets cannot connect then.
- `worker/index.ts` does everything slow or scheduled: chain sync, fee claims, builds, hourly autofix, and everything that leaves a treasury: rounds and prizes every 30 seconds, the burn and build pots every 5 minutes. Exactly one instance (enforced with a kv lease). Without it money waits, and nothing is lost.
- Both share `data/coinop.db` (SQLite, WAL) and `data/games/`. `db.ts` creates missing tables at the start of either process. A new column on an existing table goes into `SCHEMA` and into `migrate()`, so older databases get it too. Restart both after such a change.

## Money rules (do not break these)

- Only `src/lib/server/ledger.ts` writes the `ledger` and `pots` tables. Every entry has a unique `(kind, ref)`, so repeats are ignored.
- USD is integer micros. Lamports and coin amounts are `bigint` in code and decimal strings in SQL and JSON. Never put them through a float.
- A game can only spend what its own coin earned (plus the starter credit).
- Before each OpenRouter request the builder checks that its worst-case cost fits in the job's remaining budget, and lowers `max_tokens` if needed. After each request it records the exact `usage.cost`.
- Client input never decides an amount, price, discount, tier, balance or winner.
- The AI never touches `economy`. It is stored in the database, edited only by the creator, and passed to the game at runtime. An item that somebody bought or earned cannot be removed or made weaker (`keepSold` in `shop.ts`).
- Higgsfield is not on OpenRouter. It has its own key and its own balance. Its estimate endpoint gives the exact price before each request, and that price is charged to the game like any other spend.
- With `CHAIN_MODE=demo` and `AI_MODE=openrouter`, play money would pay for real AI. `DEMO_AI_LIMIT_USD` caps what the whole site may spend that way.

## The treasury

Every game has one treasury wallet and four pots in the books: prizes, events, build and burn. What each is for stands in `CREATOR-RULES.md`.

- **Pots.** `post()` books an entry and divides it over the pots in the same transaction. SOL from fees follows `treasury.fees`, coins from the shop follow `treasury.shop`, and everything else names the one pot it belongs to. What a division leaves over goes to the largest part. So the pots of a game always add up to `treasury(gameId)`, in SOL and in coins, to the base unit. `tests/money.test.ts` checks that after each of a thousand random steps.
- **Free money.** `free(gameId, pot)` is what a pot holds minus what is promised: prizes that are booked and not sent, rounds that have set their prize aside, and moves on their way. Only free money is spent, and never more than the wallet really holds (`shortage`).
- **Rounds.** A row in `rounds` is one day or week of a contest, one event, or one day of coins from rules. Its rules are copied in when it starts, so what a creator saves later counts from the next round. It goes `waiting`, `running`, `paying`, `done`, and an event can be `called_off` while it waits. Entering `paying` fixes the winners and the money in one transaction, before anything is sent.
- **Moves.** Buying coins, burning and paying for building are written to `moves` first, each with an id of its own. The chain layer does the same id once, however often it is asked. A move is deleted in the transaction that books it. When the chain says no before sending (`NOT_SENT` in `treasury.ts`), the money stays in its pot. When the outcome is not known, the move stays and is asked about again. After two hours a round no longer waits for its coins and pays with those it has.
- **Prizes.** A row in `rewards` is owed from the moment it is written. Its id is the round and the place, so nobody can be paid twice for one round.
- **Who can win.** Never the creator and never the treasury. `minHold` is looked up on the chain when the round ends.
- **The plain score.** `runs.plain` is the score without boosts. The server knows every boost of a run (tier, groups, items used), so `plainScore` in `play.ts` bounds what the game reports, and a game can only make it lower.
- **Coins from rules.** `rule_hits` has every time a rule came true: `waiting` while its run is open, then `counted` or `void`, and `closed` when its day is paid. The walls are in `rulebook.ts`: an open run of that wallet, the right tier and group, the limit, an accepted run of 30 seconds or more, five a day per player, and `rulePay.share` percent of the prize pot a day for all together.
- **Dust.** Purchases below 0.001 SOL and prizes below one coin are not made. The burn and build pots save up to 0.01 SOL and move once an hour at most.
- **Lines that players read** go through `wording.ts`: no web addresses, no names that belong to others, nothing that sounds like this site, its support or a wallet.
- **The list of changes** is the `events` of type `rules`. `creator.ts` writes them in the transaction that saves the change, with the sentences of `src/lib/rules.ts`.
- A database from before the pots is translated once by `rulebook()` in `schema.ts`. Old economies are translated whenever they are read (`readEconomy`), until the creator saves.

## Who counts as a person

Bug reports can cost a game money, and the site shows how many people played today. Both count people, not browser tabs.

- `sessions.visitor` is `<day>.<HMAC of the address>`. The key is `SESSION_SECRET` plus a random part in `kv` that is replaced every UTC day, so an old value cannot be traced back to an address or matched to a later visit. The address itself is not stored with the session.
- `bug_reports` holds who reported a bug: the wallet, the visitor, or both. `bugIsCredible(bugId)` needs two wallets that started a run in this game, or two visitors of the same day. This goes for crashes and for written reports. Wallets and visitors are never added up, because one person can be both. Two visitors are one person when the same wallet signed in as both that day, for example at home and on mobile data. Somebody who never signs in still counts twice on two networks.
- What the hourly bot saw itself needs no witnesses.
- `players24h` counts a wallet once, and a signed-out visitor once per UTC day.

## Security model for generated games

Generated code is hostile until proven otherwise.

- Served by `/api/play/[gameId]/[version]/...` with response header `Content-Security-Policy: sandbox allow-scripts allow-pointer-lock; default-src 'none'; script-src ORIGIN/engine/ ORIGIN/api/play/ 'nonce-X'; style-src 'unsafe-inline'; img-src ORIGIN/game-assets/ ORIGIN/api/play/ data: blob:; connect-src ORIGIN/game-assets/ ORIGIN/api/play/; media-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'` so it has an opaque origin even when opened directly.
- Framed with `sandbox="allow-scripts allow-pointer-lock"`. Never add `allow-same-origin`.
- Talks to the page only through `src/lib/bridge.ts`. No wallet access. A purchase always shows a host-drawn confirmation and then the wallet's own prompt.
- Published only after: static policy scan, esbuild bundle, and a headless playtest with all outside network blocked.
- The page in the frame is ours (`gameHtml` in `play.ts`) and runs a few lines before the engine. They let Tab out of the first and last button of any menu, so a game cannot trap the keyboard. The engine itself reports its sound button, so that one and the page's always agree.
- A game has two pages: `/g/[slug]` (coin, trading, build progress, with the game in it) and `/play/[slug]` (only the game, full window, can be installed on a PC). Both frame it through `game-host.tsx`.
- Pack spots: the engine draws them (`games/engine/spots.ts`, the title menu, the shop) and asks with `{t: 'spot'}`. The page checks for a real key press or click, then opens our own sheet. A game cannot ask by itself, because the function is private to the engine, and it hears nothing back, so it cannot reward a pack.

## Files on disk

```
games/engine/            engine source (TypeScript), bundled with three.js to public/engine/v1/engine.js
games/ENGINE.md          engine API reference. This exact file is the AI builder's system prompt material
games/templates/<id>/    manifest.json, main.js, optional extra .js modules, TEMPLATE.md
data/games/<id>/src/     working copy the builder edits
data/games/<id>/v<n>/    published version: manifest.json, main.js (bundled), assets/, src/ (snapshot)
public/game-assets/      shared textures usable by every game
```

Game code is plain JavaScript modules importing only `@coinop/engine` (resolved by an import map to `/engine/v1/engine.js`) and its own relative files. `main.js` default-exports the result of `defineGame({...})`.

## Module ownership and exact signatures

Everything below is imported by other modules. Keep the names and shapes.

### chain (`src/lib/server/chain/`)
- `types.ts` the `ChainAdapter` interface (fixed)
- `index.ts` `chain(): ChainAdapter`
- `intents.ts` `createIntent({kind, gameId, wallet, data, ttlMs}): string`, `getIntent(id)`, `closeIntent(id, signature)`
- `foreign.ts` transactions another company built (Jupiter swaps, Collector Crypt packs). Used through `chain()`: `prepareForeign(r)` checks, rehearses and stores, `acceptForeign(intentId, signed)` stores the signature, `foreignState(intentId, signature?)` follows it and sends the same payment again if needed. Also `usdcBalance(owner)`, `cards(owner)` which says whether the list is complete, `gotCard(owner, mint, signature)`, `received(owner, signature)`, `estimateSwap(usdc)`. `settle` refuses these requests
- `sync.ts` `syncGame(gameId): Promise<void>` refreshes price, cap, volume, raise, graduation and a price point; `claimGameFees(gameId): Promise<boolean>`

### services (`src/lib/server/`)
- `auth.ts` `issueNonce(wallet)`, `verifySignIn(wallet, signature, nonce)`, `sessionWallet(req): string | null`
- `lookup.ts` small reads that everything else uses: `gameBySlug`, `gameById`, `liveGame(slug)`, `mustOwn(row, wallet)`, `economyOf(row)`, `settingsOf(row)`, `liveManifest(row)`, `dialsOf(manifest)`, `coinBalance(wallet, mint)` with a short cache, prices. `games.ts` exports them too
- `games.ts` what pages show: `gameCard(row)`, `gameDetail(row)`, `listGames({sort,q,template,creator})`, `playerState(row, wallet)`
- `play.ts` `startSession(row, wallet, address?): Promise<PlaySession>`, `startRun`, `ruleInRun`, `consumeItem`, `endRun(row, sessionId, runId, {score, plain?, rules?})`, `reportBug`, `bugIsCredible(bugId)`, `servePlay`
- `launch.ts` `prepareLaunch(draft, wallet, firstBuy)`, `confirmLaunch(gameId, signature)`
- `creator.ts` `updateEconomy`, `updateSettings`, `planEvent`, `callOffEvent`, `requestChange`, and the checks a launch uses too: `checkEconomy(economy)`, `checkSettings(settings, dials)`
- `players.ts` `standingOf(row, wallet)` balance, groups, and the tier with the perks of the groups merged in. `inventoryOf`, `owns`, `badgesOf`
- `shop.ts` `preparePurchase(row, wallet, itemId)` sets a piece of a limited item aside for as long as the request lives, `recordPurchase`, `shopOf(row, economy)`, `keepSold`
- `rulebook.ts` `rulesLeft`, `reportRule`, `settleHits`, `noticed`, `noticePurchase`, `noticePacks`, `comingTo(row, wallet)`
- `rounds.ts` `openRounds(gameId)`, `finishRounds(gameId): Promise<void>`, `activeEvent(gameId)`. `boards.ts` `ranking(row, board, limit)`
- `treasury.ts` `workPots(gameId): Promise<void>`, `payPending(): Promise<void>`, `free(gameId, pot)`

### builder (`src/lib/server/ai/`)
- `openrouter.ts` client. `credits(): Promise<{remainingUsd: number | null}>`
- `plan.ts` `planFor(prompt, {mayUseModel}): Promise<GamePlan>` template plus suggested tiers, shop and rewards. Reads and writes the `plans` table. The launch calls it again, so the client never decides the template. `effectProblems(items): string[]` what is wrong with shop items, in sentences for the creator
- `genres.ts` everything the planner knows per genre (words, neighbours, shop, tier names), `templatesOnDisk()` and `templateProblem(id)`. A new genre is one entry here, one in TEMPLATES in types.ts and a cover.
- `images.ts` `makeImage({prompt, aspect, provider, budgetUsd, onCharge, signal}): Promise<{data: Buffer, provider}>` one door for generated pictures. `higgsfield.ts` and `openrouter.ts` sit behind it
- `versions.ts` `publishTemplate(row): Promise<number>` (version 1, no AI), `publish(...)`, `versionFile(gameId, n, path)`, `rollback(gameId, reason)`
- `playtest.ts` `playtest(gameId, dir, opts): Promise<{report: PlaytestReport, screenshot}>`
- `builder.ts` `runJob(jobId): Promise<void>`
- `jobs.ts` `createJob(...)`, `isBuilt(gameId, milestone)`: a build passed and its version was not taken down. The game page and the scheduler both ask this
- `scheduler.ts` `scheduleBuilds(): void`, `autofixSweep(signal?): Promise<void>`, `rollbackCheck(signal?): Promise<void>`. The last two play the game, so await them

### engine (`games/engine/`)
- `index.ts` exports `defineGame`, `THREE` and every helper documented in `games/ENGINE.md`

### web
- `src/components/ui.tsx` primitives (fixed)
- `src/components/wallet.tsx` `WalletProvider`, `useWallet(): { address, connecting, isDemo, wallets, connect(name?), disconnect(), signIn(), send(signable): Promise<string> }`. `send` returns the signature; for demo intents it returns `demo:<intent>`
- `src/lib/client.ts` `api<T>(path, init?)` throwing `Error` with the server's message, `useApi<T>(path, {every})`, formatters `usd()`, `compact()`, `coins()`, `shortAddress()`, `ago()`

## HTTP API

JSON in and out. Errors are `{error, code}` with a plain sentence the UI shows as is. Mutations need a signed-in session cookie unless marked public. All inputs validated with zod, all routes rate limited.

| Route | Body | Returns |
|---|---|---|
| GET `/api/config` public | | `PublicConfig` |
| POST `/api/auth/nonce` public | `{wallet}` | `{message, nonce}` |
| POST `/api/auth/verify` public | `{wallet, nonce, signature}` (bs58) | `{wallet}` + httpOnly cookie |
| GET `/api/auth/me` public | | `{wallet: string \| null, admin: boolean}` |
| POST `/api/auth/logout` | | `{ok}` |
| GET `/api/games` public | `?sort=new\|top\|building&q=&template=&creator=` | `{games: GameCard[]}` |
| GET `/api/games/[slug]` public | | `GameDetail` |
| GET `/api/games/[slug]/feed` public | `?after=<eventId>` | `{events: BuildEvent[]}` |
| GET `/api/games/[slug]/prices` public | `?range=1h\|1d\|1w\|all` | `{points: [ts, marketCapUsd][]}` |
| POST `/api/plan` public | `{prompt, final?}` | `{plan: GamePlan}`. A model is only used with `final: true` and a signed-in wallet. Otherwise the words decide |
| POST `/api/upload` | multipart `file` (png, jpg, webp, max 4 MB, re-encoded) | `{path}` |
| POST `/api/launch/prepare` | `{draft: Draft, firstBuy: string}` lamports | `{gameId, slug, mint, signable}` |
| POST `/api/launch/confirm` | `{gameId, signature}` | `{slug}` |
| GET `/api/games/[slug]/quote` public | `?side=&amount=&slippageBps=` | `QuoteView` |
| POST `/api/games/[slug]/swap` | `{side, amount, slippageBps}` | `{signable, quote}` |
| POST `/api/settle` | `{intent, signature}` | `{ok, signature, hits?}`. `hits` are rules that a purchase set off |
| GET `/api/games/[slug]/player` public | | `{player: PlayerState, quoteBalance: string, coinBalance: string}` |
| POST `/api/games/[slug]/session` public | | `PlaySession`: `{sessionId, version, player, settings}` |
| POST `/api/games/[slug]/run` public | `{sessionId, action:'start'}` or `{…, action:'use', runId, itemId}` or `{…, action:'rule', runId, ruleId}` or `{…, action:'end', runId, score, plain?, rules?}` | `{runId, reload}` / `{player}` / `{hits: RuleHit[]}` / `{accepted, reason?, rank?, hits?}`. `reload`: an event started or ended, so open the game again to play with its settings |
| POST `/api/games/[slug]/purchase` | `{itemId}` | `{signable, price}` |
| POST `/api/games/[slug]/bugs` public | `{sessionId, source:'auto'\|'player', message, detail?}` | `{ok}` |
| GET, PATCH `/api/games/[slug]/economy` creator | `Economy` | `{economy}`. Go on with the answer: a rule whose words changed has a new id. A hand-picked group sent without wallets keeps the ones it has |
| PATCH `/api/games/[slug]/settings` creator | any part of `Settings` | `{settings}` |
| POST `/api/games/[slug]/events` creator | `CupInput` | `{id}` |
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
| POST `/api/games/[slug]/requests` creator | `{instructions, budgetUsd}` | `{jobId}` |
| GET `/api/admin/overview` admin | | totals, OpenRouter credit, per-game earned and spent, worker heartbeat |
| GET `/api/metadata/[mint]` public | | token metadata JSON |
| GET `/api/play/[gameId]/[version]/[...path]` public | | game files |
| GET `/api/pwa/[slug]` public | | web app manifest so a game installs as a PC app |
