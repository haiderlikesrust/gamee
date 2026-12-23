# Coinop

Launch a coin, get a game. People launch a Solana coin on a Meteora bonding curve, describe a game, and an AI builds it step by step as trading fees come in. The coin is the money inside the game.

- Coins start at a $2,000 market cap and bond at $30,000. After that they trade in a Meteora DAMM v2 pool with locked liquidity.
- Every trade pays 3%. Meteora keeps a fifth of that, so 1.2% goes to the game's treasury, 1.2% to your expenses address and 0.6% to Meteora. With `TRADE_FEE_BPS=375` the two parts are 1.5% each.
- The AI works through OpenRouter. Once an hour it replays every finished game and fixes what broke, as far as that game's budget allows.

More: [how it works inside](docs/ARCHITECTURE.md), [game bases](docs/TEMPLATES.md), [card packs](docs/PLUGINS.md), [the game engine](games/ENGINE.md).

## Try it

You need Node 24 or newer and Google Chrome or Edge. The site uses the browser to test games before they go live.

```
npm install
npm run engine
npm run dev
```

Open http://localhost:3000. With no settings at all it runs in demo mode: pretend coins, pretend wallets, no cost.

## The three modes

Copy `.env.example` to `.env.local` and change it there. Never send that file or its contents to anybody.

| | `CHAIN_MODE` | `AI_MODE` | Costs |
|---|---|---|---|
| Demo | `demo` | `demo` | nothing |
| Rehearsal | `devnet` | `demo`, later `openrouter` | free test SOL, a few dollars of AI |
| Live | `mainnet` | `openrouter` | real money |

## Going live, in this order

1. **Expenses address.** Put a Solana address in `OPS_WALLET`. Only the address, never its key. It receives the expenses part of every coin. The site cannot top up OpenRouter by itself: you move that SOL to the card that pays OpenRouter.
2. **Secrets.** Fill `SESSION_SECRET` and `TREASURY_SEED` with two different random values. This prints one: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
3. **Rehearse.** Run `npm run chain:check`. It prints an address that needs about 2 test SOL, then launches, trades, claims and pays out on the test network and checks every amount. Do not go on while this fails.
4. **Set up the chain.** Set `CHAIN_MODE=devnet` first and `mainnet` later, add `RPC_URL`, and run `npm run chain:setup`. It creates the keeper key and tells you how much SOL to send to it. The free public RPC is too slow for a live site, so use a paid one. If its address contains a key, also set `BROWSER_RPC_URL` to one without a secret.
5. **AI.** Set `AI_MODE=openrouter` and `OPENROUTER_API_KEY`. Give that key a spending limit on openrouter.ai. Higgsfield is optional and has its own key and balance.
6. **Domain.** `SITE_URL` must be your real https address before the first coin launches, because every coin's details point to it for good.
7. **Payouts.** `PAYOUTS_ENABLED` stays `false` until you have seen fees arrive in a game treasury. Prizes, burning and paying for building wait until then.
8. **Card packs.** Leave them off until you have the written agreements that [docs/PLUGINS.md](docs/PLUGINS.md) lists.

Ask a lawyer before step 8, and before you open the site to the public at all. Coins, fees, rewards and paid card packs are regulated differently in each country.

## Running it

```
npm run build
npm start
```

This starts the website and the worker. The worker claims fees, builds games and runs the hourly check. Exactly one worker may run, and a second one waits. Both need the same `data` folder, so they have to be on the same machine.

- Put a proxy with https in front, such as Caddy or Cloudflare. It must set `x-forwarded-for` itself, because request limits per visitor depend on the last address in it.
- A machine with a graphics card makes the game tests faster and more reliable.
- Wallets listed in `ADMIN_WALLETS` can open `/admin`: money in and out, OpenRouter credit, switches for card packs.

## Backups

Three things cannot be made again:

| What | If you lose it |
|---|---|
| `TREASURY_SEED` | Every game treasury is gone for good. Never change it after the first launch. |
| `keys/keeper.json` | The expenses part of every coin launched so far is lost, also of all their future trades. |
| `data` folder | All games, builds, prices, purchases and logos are gone. |

Write the seed and the keeper key to something offline, twice, in two places. For the data run `npm run backup` every day. It works while the site is running, and `npm run backup -- --to D:/coinop` puts the copy on another disk. To restore, stop the site, rename the old `data` folder, make a new one with the contents of the backup, and start again.

## Checks

```
npm run typecheck
npm test
npm run templates:check
```

The last one plays every game base on a pretend desktop and phone and saves pictures in `data/shots`.
