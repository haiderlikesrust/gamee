# Ploot

Launch a game, players earn its coin. People launch a Solana coin on pump.fun, describe any kind of game, and an AI builds it step by step as trading fees come in. The coin is the money inside the game, and once the AI has built the first version, players can earn it by playing: in contests, in events and through rules.

- Coins trade against SOL on pump.fun, with the numbers pump.fun sets for everybody: a start at a market cap of about 28 SOL, and at about 411 SOL a move to PumpSwap, its open market. Ploot is not a partner of pump.fun.
- A trade on the curve costs 1.25%, and all of it is pump.fun's fee. Ploot adds nothing. 0.95% stays with pump.fun and 0.30% is the creator fee, which goes to the game's own treasury wallet. On PumpSwap the creator fee follows the market cap: 0.95% from 420 SOL, falling to 0.05%. The site reads the numbers from the chain, so nothing has to be set.
- Until the AI has built the first version of a game, all of the creator fee goes to your expenses address and pays the AI. From then on half of it does, and half stays in the treasury for prizes, events, building and buybacks. No prize is paid before that.
- The AI works through OpenRouter. It replays every finished game again and again, once an hour as long as there are few of them, and fixes what broke, as far as that game's budget allows.

Ploot holds the treasuries: their keys follow from your `TREASURY_SEED`. The site uses them only for what the rules of a game say, and the creator's wallet gets nothing from them.

More: [when something goes wrong](docs/EMERGENCY.md), [how it works inside](docs/ARCHITECTURE.md), [game bases](docs/TEMPLATES.md), [saved progress](docs/SAVES.md), [card packs](docs/PLUGINS.md), [the game engine](games/ENGINE.md).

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

1. **Expenses address.** Put a Solana address in `OPS_WALLET`. Only the address, never its key. It receives the expenses part of every coin. It has to hold a little SOL already, about 0.001, or the first small payment to it fails. The site cannot top up OpenRouter by itself: you move that SOL to the card that pays OpenRouter.
2. **Secrets.** Fill `SESSION_SECRET` and `TREASURY_SEED` with two different random values, without quotes. With play money you need neither: a public site then makes its own `session.key` in the data folder. A seed may only have letters, digits and `+ / = . : _ -` in it, because the website and the worker read other signs differently. This prints one: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
3. **Rehearse.** Two commands, and neither needs real money. `npm run chain:prove` puts together every transaction the site ever sends and asks the real network what would happen. It signs nothing and sends nothing. `npm run chain:check` launches, trades, claims and pays out with throwaway wallets and test SOL, and checks every amount. It prints an address when it needs test SOL. Do not go on while one of them fails. In demo mode the coins are pretend, with the same prices and fees.
4. **Set up the chain.** Set `CHAIN_MODE=mainnet`, add `RPC_URL`, and run `npm run chain:setup`. It creates the keeper key, sends nothing, and tells you how much SOL to send to it: 0.1 SOL is a good start, and the admin page warns under 0.05. The keeper earns nothing. It pays network costs, and a new coin account for winners who have none (about 0.00077 SOL each). The free public RPC is too slow for a live site, so use a paid one. If its address contains a key, also set `BROWSER_RPC_URL` to one without a secret.
5. **AI.** Set `AI_MODE=openrouter` and `OPENROUTER_API_KEY`. Give that key a spending limit on openrouter.ai. Higgsfield is optional and has its own key and balance.
6. **Domain.** `SITE_URL` must be your real https address before the first coin launches, because every coin's details point to it for good. It can have 28 characters at most, or the launch does not fit into one transaction.
7. **Payouts.** `PAYOUTS_ENABLED` stays `false` until you have seen fees arrive in a game treasury. Prizes, burning and paying for building wait until then. Prizes of a game wait for its first version in any case.
8. **Card packs.** Leave them off until you have the written agreements that [docs/PLUGINS.md](docs/PLUGINS.md) lists.
9. **Your own coin, if you want one.** Launch it by hand on pump.fun with your own wallet. Then open `/admin`, paste its address, look at what comes up and make it the coin of the site: your wallet signs a message for that, and nothing has to be restarted. It is shown in gold. It stands first on Explore and among the newest coins, and once it has a game, first in every list. Its creator fees go to your wallet and not to a game. It has a page and a chart but no game until you describe one.

Ask a lawyer before step 8, and before you open the site to the public at all. Coins, fees, rewards and paid card packs are regulated differently in each country.

## Running it

```
npm run build
npm start
```

This starts the website and the worker. The worker claims fees, builds games and checks the finished ones again, one after the other. A check takes half a minute to a minute, so from about 60 games on each one can wait longer than the hour in `AUTOFIX_INTERVAL_MINUTES`. Games that somebody has played since come first. Exactly one worker may run, and a second one waits. Both need the same `data` folder, so they have to be on the same machine. When one of the two stops with an error, the other goes on and it is started again after five seconds. Ctrl+C stops both.

**After a restart of the computer** nothing starts by itself. Set that up once:

- Windows, in a terminal opened as administrator, with the folder of the site in place of `C:\ploot`: `schtasks /create /tn Ploot /sc onstart /ru SYSTEM /tr "cmd /c cd /d C:\ploot && npm start >> data\site.log 2>&1"`. `schtasks /run /tn Ploot` starts it now, `schtasks /end /tn Ploot` stops it.
- Linux, as `/etc/systemd/system/ploot.service`, then `systemctl enable --now ploot`:

```
[Unit]
After=network-online.target
[Service]
WorkingDirectory=/srv/ploot
ExecStart=/usr/bin/npm start
User=ploot
Restart=always
[Install]
WantedBy=multi-user.target
```

- Put a proxy with https in front, such as Caddy or Cloudflare. It must set `x-forwarded-for` itself, because request limits per visitor depend on the last address in it.
- A machine with a graphics card makes the game tests faster and more reliable.
- Wallets listed in `ADMIN_WALLETS` can open `/admin`: money in and out, OpenRouter credit, switches for card packs, and the site's own coin.
- On a Linux server with Dokploy it runs in a few containers, and updates have no gap: [docs/SERVER.md](docs/SERVER.md). What it holds when many come at once is in part 8 there, and `npm run rush` tries it on your own computer.

## When something goes wrong

[docs/EMERGENCY.md](docs/EMERGENCY.md) is one page with the steps. Print it, and go through its list "Before going live". These commands run on the computer of the site, and none of them needs the site to work:

| | |
|---|---|
| `npm run stop -- all`, `npm run go -- all` | stops payouts, launches, building, card packs, what matches bring and the chat, and starts them again |
| `npm run keys` | shows any treasury and its key, and what it still owes |
| `npm run recover` | finds the coins again with only the seed, the keeper key and the chain. Part 4 of that page says which ones it cannot find |
| `npm run move-treasuries` | takes every treasury to a new seed when somebody has seen the old one |

## Backups

Three things cannot be made again:

| What | If you lose it |
|---|---|
| `TREASURY_SEED` | Every game treasury is gone for good. Never change it by hand after the first launch. |
| `keys/keeper.json` | The little SOL in it. No coin loses its fees, and `npm run chain:setup` makes a new one. But `npm run recover` finds the coins by what this wallet has done, so without it you have to name each one. |
| `data` folder | All games, builds, scores, rules and logos are gone. The money is not: `npm run recover` finds it for every coin that was paid something once. The addresses of all coins are in every backup. |

Write the seed and the keeper key to something offline, twice, in two places. No copy of the data contains them.

The worker copies the data by itself: the database every hour, everything once a day. It checks each copy and keeps 48 hourly and 30 daily ones. `BACKUP_DIR` says where, `./backups` if it is empty. Set `BACKUP_MIRROR` too, to a folder on another disk or one that another computer shares, because copies on the disk of the site die with it. The admin page warns when a copy is late, a place does not work or a disk is nearly full. In demo mode copies are only made when `BACKUP_DIR` is set.

Every copy holds the whole database, so the copies need about 80 times the size of `data/ploot.db`, and 1 GB always stays free. With 100 coins and 100,000 runs a month the database grows by about 60 MB a month: plan 60 GB for the first year. When a disk is full, the oldest hourly copies go first and the newest six always stay.

| | |
|---|---|
| `npm run backup` | one more copy now, also while the site is running. It is never deleted by itself. `-- --to D:/ploot` puts it somewhere else |
| `npm run restore` | lists all copies |
| `npm run restore -- newest` | puts the newest one back, or the one you name. Stop the site first. What is there now is moved aside, not deleted |

What games keep for their players is in `data/saves.db`, and in the copies too. When somebody asks to be forgotten, `npm run forget -- <wallet>` deletes it (`docs/SAVES.md`).

After a restore no treasury pays until the worker has compared every one with the chain and written down what the copy did not know. So nobody is paid twice, also when somebody copied the files back by hand. Practise a restore once before the first real coin.

## Checks

```
npm run typecheck
npm test
npm run templates:check
npm run templates:prove
```

`templates:check` plays every game base on a pretend desktop and phone and saves pictures in `data/shots`. `templates:prove` does the same for those that have changed and writes them down in `games/proven.json`, so that a server without a graphics card does not have to. It needs a graphics card. Run it last before a release and commit the file, see "Updates" in docs/SERVER.md. `npm test` fails while the file is out of date.
