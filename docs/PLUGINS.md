# Plugins

Facts checked 2026-12-22. **OPEN** means not proven. No real pack or swap was run.

**Decision.** Collector Crypt's pack API answers any site, even without a key. But its terms allow only personal use unless the company agrees. So a plugin has modes:

- `off`: no packs anywhere.
- `demo`: play money, invented cards.
- `link`: no agreement needed. A link to the official site, then the cards in the player's wallet.
- `live`: swap, payment and reveal in Coinop. Needs written approval.

`collector-crypt` lets a game offer packs. `jupiter` turns SOL into the missing USDC, and it follows packs by itself wherever it works on this site. Packs are priced in USDC, public ones from 25. No source says SOL is accepted.

**Owner, 2026-12-23:** "when i say collecter crypt its not give a spot its like ill say in game do something in my prompt and then ai will use collecter crypt and jupityer". So nobody fills in places. Packs come from words, and the AI builds them into the game.

**Owner, 2026-12-22:** "i have approval just use pokemon". So Collector Crypt's Pokemon packs are the default (`pokemon_25`, `pokemon_50`), and their names may be shown as plain text in the pack list, the sheet and the reveal. The owner confirmed that the approval is from Collector Crypt. `live` still starts only when the owner has filled in the key and the approval note (who agreed, when) in the settings file. Nobody else fills those in. That approval covers packs and cards, not Pokemon characters, logos or names inside games: those belong to The Pokemon Company, so games use original creatures.

## 1. What the player sees

**Live**
1. The game offers a pack where it fits: in the menu, at a stand in the world, or on a small card after something good, with "Open a pack" and "Not now". The game goes on behind that card. Only a real press opens our sheet, and then the game pauses.
2. First time: "I am 18 or older", and a country check.
3. The sheet shows the pack, USDC price, live odds with value ranges, balance, today's limit, and: "You can get a card worth less than you pay. You never need this to finish the game."
4. Short of USDC: "Swap up to 0.44 SOL. At least 25 USDC arrives." First wallet approval.
5. "Open pack for 25 USDC". Second approval.
6. Our page plays the rip and shows the real card: name, grade, value, picture, links to the card and its fairness proof (on chain after about 6 minutes).
7. "Back to the game" restores fullscreen.

8. The game hears the name and rarity of the card and can show it, for example on a shelf. It hears nothing about money.

**Link:** same age and country check, then a text link to `https://collectorcrypt.com/gacha/<pack>` in a new tab. Their terms forbid frames, logo and pack art. Then "Show my cards" lists names from the chain, no pictures. New ones say "New in your wallet", never "You won".

**When something goes wrong**
- **Not enough SOL:** shows the missing amount. 0.01 SOL stays for fees.
- **Rejected in wallet:** "Nothing was sent."
- **Price or odds changed:** new numbers, press again.
- **Sold out:** checked before the swap. Offers the other allowed packs.
- **Swap worked, pack failed:** "Your USDC is in your wallet." The next try skips the swap.
- **Slow confirmation:** "Still confirming. Do not pay again." The order is locked.
- **Tab closed:** the worker continues. The order reopens on the next visit.
- **Paid, not opened:** "We are watching this order." Their docs describe an automatic return after 2 hours, their terms say no refunds. Promise nothing.

## 2. What the creator does

They write it: "after every gym leader you rip a pack", "sobres de cartas en la tienda", "use Collector Crypt". `wantsPacks(prompt)` in `server/ai/plan-packs.ts` reads that in English, Spanish, French, German and Portuguese, and not when the cards are the game ("a card duel game") or the pack holds something else ("health packs"). The plan then says `packs: true`, and the page shows one sentence and a switch, with nothing to fill in.

Three places can hold the words, and all of them reach the AI:
- the prompt,
- `idea`, up to 600 letters: where and when packs should come up,
- a rule whose "then" is `pack`: "when a boss is beaten, the player gets an offer to open a card pack".

`packs` is the creator's choice from the owner's allowed list, with price and odds. Empty means the cheapest one.

**Where packs are.** The AI writes up to 4 places into `manifest.packs`. The server pairs them with the allowed packs (`spotsOf` in `server/plugins/settings.ts`). Until a version offers any, the engine shows one entry in the menu, so packs work from the first minute. Places that a creator saved before 2026-12-23 stay until the game has its own.

| place | Built by | Seen |
|---|---|---|
| `menu`, `shop` | the engine | at once |
| `world` | the AI with `ctx.spot(id, { at })` | at the stand, and in the shop |
| `moment` | the AI with `ctx.offerPack(id)`, or a rule | on the offer card, once a minute and five times a run at most |

**Who sees them.** Players who may not buy, because of their country or because packs are off, never see a place or an offer. The page asks `GET /api/packs?ask=allowed` before it tells the game about any. A game has to be complete without packs.

## 3. The contract

A plugin is a `PLUGINS` entry, a settings schema, a server module and a sheet drawn by our page. The game says only "open place X":

```ts
// game to page
{t: 'spot'; spotId: string}
// page to game
{t: 'spots'; spots: SpotInfo[]}
{t: 'packOpened'; card: {name: string; rarity: string}}
```

There is no other answer to `spot`. Rewards go to top scores, so a bought pack, let alone a lucky one, must never help a player. The schema refuses a rule that starts from an opened pack and gives points, strength, items or coins. It may change looks and words, or give a badge. What the player should know, the page says itself: why a place does not open, that a card is waiting, that an order is through.

The engine sends `spot` only after a real key press, click or tap in the menu, in the shop, at a stand or on the offer card. The function that sends it cannot be reached from a game's code. The page checks again: a recent real press, the game in focus, no other sheet, and ten minutes of rest after three quick closes.

```ts
interface PluginModule {
  mode(): PluginMode
  open(row: GameRow, wallet: string, spotId: string, country: string|null): Promise<SpotOrder> // or resumes
  prepare(orderId: string, step: 'swap'|'pay'): Promise<Signable>
  signed(orderId: string, intent: string, tx: string): Promise<SpotOrder>
  advance(orderId: string): Promise<SpotOrder> // repeatable, never charges
}
```

**The wallet only signs. Our server checks the message is byte-identical, stores the signed bytes with `extendIntent`, then sends.** So every payment belongs to an order, and resending cannot pay twice. The worker calls `advance` every 15 seconds.

**Swap**
1. Check machine, stock and price.
2. Call `generatePack` once and discard it, to find blocked wallets before any SOL moves.
3. `GET https://api.jup.ag/swap/v2/order` with exact input: missing USDC plus 0.5%. Continue only if `swapMode` is `ExactIn`, `transaction` is not empty and `otherAmountThreshold` covers the need. Otherwise raise it, three tries. Never use `/build` or their widget.
4. Sign, store, `POST /execute` with `requestId`. If the answer is lost, read the USDC balance.

**Pay:** `/api/generatePack` without `turbo` or `token`, check, sign, store, `/api/submitTransaction`, then `/api/openPack` with the memo every second during `WAITING_FOR_WEBHOOK`. Deadline: 2 hours. Prepare transactions on the button press: they expire within a minute.

**Status:** `quoted`, `swapping`, `quoted`, `paying`, `paid`, `opened`. Expired and never on chain: back to `quoted`. Past the deadline: `refund_due`, then `refunded`. Opening another spot closes a `quoted` order, but resumes any later one.

## 4. Safety

- **Before the wallet sees it,** `checkForeign` accepts only transaction version legacy or 0, without approvals, authority changes or account closing. One exception: a swap may close the player's own wrapped SOL account when the money goes back to the player, because Metis and OKX swaps from SOL end that way. Swaps may only use the routers listed in chain/foreign.ts, their amounts are read from the bytes, and the USDC must arrive in the player's standard USDC account. Our simulation must show only the promised SOL and USDC changes. Payments also need allowed programs, exact price, memo equal to `payMemo`, and receiver `D9CEogjHA6CpS12F8St9zpSco7pQKJB5uR1RqDsuzQZk`. That is the standard USDC account of their documented pack wallet, and the code works it out from that wallet. Still ask them to confirm the wallet.
- Swaps: the player is often not first signer or fee payer. Allow that.
- USDC mint: `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`. Genuine cards have verified collection `CCryptWBYktukHDQ2vHGtVcmtjXxYzvw8XNVY64YN2Yf` or `CCryptUfeFSZ3Fgc9FLeKrhLVAP67FSqi1GuVoj9CRac`.
- **Requests** need our frame, focus, `navigator.userActivation.isActive` (tested in Chrome 158) and no open sheet. Three closed sheets: ten minutes' pause.
- **Limits:** one open order per wallet, 3 packs and 100 USDC per day.
- **Countries:** unknown means blocked. For both plugins, start with Jupiter's excluded list, which includes the US. Trust only our proxy's header.
- The game's coin never pays for packs.
- No sell-back button: it makes packs more like cash prizes, which a New York bill (A9044-B, not law) targets.
- Admin off switch: stops new orders, finishes paid ones.
- Every order is kept: odds shown, price, country, signatures, memo, card.

**Done first:** games got the player's wallet address and could leak data through WebRTC. They now get a `GamePlayer` without the address, and game files carry `Connection-Allowlist: (response-origin)`. That header stops WebRTC in Chrome 158. Firefox and Safari are untested.

## 5. Before going live

**Collector Crypt.** Written approval covering many creators' games, name and card art, countries and age. Apply at `gacha.collectorcrypt.com/partner`. Key price: not published. Packs through a key earn players no Collector Crypt points. A bad key fails silently, so test it on `/api/v1/machines` at start. Until then: `link`.

**Jupiter.** A free key (1 request a second for the whole site; 25 USD a month buys 10) and a written answer from legal@jup.ag, because the licence bans promoting gambling. Jupiter sells these packs itself, which helps. Show "Powered by Jupiter". Players pay 0.02%. Until then: off, players bring USDC.

**Lawyer.** Whether paid random packs are gambling is unsettled.

## 6. Demo and devnet

Demo uses play SOL, pretend USDC, sample odds and invented cards ("Moss Golem"), never a real card's name, picture or value. Sheet and reveal say: "Demo. Nothing was bought. This card does not exist."

Devnet uses `https://dev-gacha.collectorcrypt.com` with its own test USDC and addresses. `jupiter` stays off: no test network is documented.

## 7. Rules for the AI and names

What the builder model is told is in `server/ai/prompts.ts`: where places go, that it writes no price, odds, brand or result, and that a pack never times, blocks, scores, heals or strengthens anybody. What it writes is checked again:

- `placeProblem` (`server/ai/flavor.ts`) refuses titles with amounts, promises, brands and card names. The line under the title comes from `SPOT_LINES`.
- `unwired` (`server/ai/wiring.ts`) refuses a place in the world or for a moment that the code never uses, and a place the manifest does not list.
- The playtest opens a pretend pack once, so `ctx.onPack` has to work, and says whether a player can reach a stand.
- Collecting original creatures is fine. Invented packs are earned, never sold.
- The plugin gives no licence for names, characters or logos. Real names and pictures appear only in our reveal. Packs are refused when the name, ticker or description of a game hits `strictFranchisesIn`. A brand mentioned only in the prompt ("a game like Pokemon") does not block them: the AI builds original creatures and packs work.
- `TEMPLATES.md` exempts packs from coin-only prices and from "No packs, no gambling".

## 8. Contract changes

**types.ts**
```ts
export const PLUGIN_IDS = ['jupiter', 'collector-crypt'] as const
export type PluginId = (typeof PLUGIN_IDS)[number]
export type PluginMode = 'off'|'demo'|'link'|'live'
export const PLUGINS: Record<PluginId, {name: string; blurb: string}>
export const spotSchema = z.object({id, pack: z.string().regex(/^[a-z0-9_]{1,40}$/),
  place: z.enum(['menu','shop','world','moment']), title: z.string().trim().min(1).max(24), line: z.string().trim().max(80)})
// manifest.packs, written by the AI: spotSchema without pack, up to 4
// present means on
export const pluginsSchema = z.object({jupiter: z.object({}).optional(),
  'collector-crypt': z.object({idea: z.string().max(600), packs: z.array(packId)}).optional()})
export type SpotInfo = Omit<z.infer<typeof spotSchema>, 'pack'>
export type GamePlayer = Omit<PlayerState, 'wallet'>
export interface SpotOrder {
  id: string; spotId: string; mode: PluginMode
  status: 'quoted'|'swapping'|'paying'|'paid'|'opened'|'refund_due'|'refunded'|'closed'
  pack: {name: string; usdc: string; odds: {tier: string; chance: number; from: number; to: number}[]}
  have: {sol: string; usdc: string}
  swap: {solMax: string; usdcMin: string}|null
  card: {mint: string|null; name: string; grade: string; valueUsd: number; tier: string; image: string|null}|null
  note: string|null
}
```
`Draft` and `GameDetail` gain `plugins` (`pluginsSchema`, default `{}`). `PublicConfig.plugins: Record<PluginId, {mode: PluginMode; why: string|null}>`. `Signable` gains `{kind: 'sign'; base64: string; intent: string}`.

**bridge.ts:** the messages above, `init.spots`, `GamePlayer` instead of `PlayerState`. Cut `requestId` to 40, `spotId` to 32.

**db.ts:** new tables. Times are INTEGER, the rest TEXT.
```sql
game_plugins(game_id, plugin, settings, updated_at, PRIMARY KEY(game_id, plugin))
plugin_consents(wallet, plugin, wording, country, created_at, PRIMARY KEY(wallet, plugin, wording))
plugin_orders(id PRIMARY KEY, plugin, game_id, spot_id, wallet, mode, status, intent, usdc, shown, memo UNIQUE,
  result, error, country, deadline_at, created_at, updated_at)
CREATE UNIQUE INDEX plugin_orders_one_open ON plugin_orders(wallet)
  WHERE status IN ('quoted','swapping','paying','paid');
```
New intent kinds: `plugin_swap`, `plugin_pay`. `forget()` in `launch.ts` also deletes `game_plugins`.

**env.ts:** `COLLECTOR_CRYPT_MODE` (off, link, live), `COLLECTOR_CRYPT_API_KEY`, `COLLECTOR_CRYPT_APPROVAL`, `JUPITER_API_KEY`, `JUPITER_APPROVAL` (who agreed, when), `COUNTRY_HEADER`, `BLOCKED_COUNTRIES`, `PACKS_ALLOWED`, `PACKS_PER_DAY`, `PACK_USD_PER_DAY`. Mainnet `live` refuses to start without key, approval and country header. `CHAIN_MODE=demo` always means `demo`.

**next.config.ts:** no change. Keep `frame-src 'self'`. Card pictures use a plain `<img>`: `https://nft.collectorcrypt.com/front/<mint>?width=512`.

**Engine:** `coin.spots`, `ctx.spot(id, { at })`, `ctx.offerPack(id)`, `ctx.onPack(fn)`, menu and shop entries, the offer card (`offer.ts`). Asking the page is private to the engine (`askSpot` in `coin.ts`).

**Routes:** `PUT /api/games/[slug]/plugins`, `POST /api/games/[slug]/spots/[id]`, `GET /api/orders/[id]`, `POST /api/orders/[id]/[action]` (consent, swap, pay, signed, close), `POST /api/admin/plugins`.

**OPEN, test first:** do Phantom, Solflare and Backpack sign both transactions unchanged? Which chain calls find both collections? Does the header work in Firefox, Safari and real games? Does a player with 0.01 SOL or more get a payment our check accepts? (Answered on devnet on 2026-12-22: payments use only ComputeBudget, Memo and Token.)

## 9. Questions for the owner

1. Answered on 2026-12-22: Collector Crypt approved, see the top. Still open: does it say in writing that many creators may use it in their games, and with card pictures? And a written answer from Jupiter.
2. Do you accept a written exception to our "no gambling" and coin-only price rules?
3. Who is your lawyer, and may we start without US players?
4. Should Coinop earn on packs? A fee up to 10% is possible, but players get less. Suggestion: no.
5. Are 25 and 50 USDC packs, at most 3 and 100 USDC a day, right?
