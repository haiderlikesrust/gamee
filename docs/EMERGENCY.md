# When something goes wrong

**First stop everything (part 1), then think.** No money is lost by stopping, and what players have won stays written down.

Every command here is typed in a terminal in the project folder, on the computer the site runs on. On Windows, open the folder, click into the address bar, type `cmd` and press Enter. Each command says what it did, or why it did nothing.
Does the site run on a server with Dokploy? Then [SERVER.md](SERVER.md), parts 5 and 6, says where to type them, and has its own steps for parts 4 and 5 of this page.
Where something stands in `<` and `>`, type your own instead, without the two signs. A folder or file with a space in its name needs quotes: `"D:\my copies"`.

| What happened | Go to |
|---|---|
| Something looks wrong, and I do not know what | 1 |
| I want to get at the money of a game myself | 2 |
| Prizes do not arrive, and players are waiting | 3 |
| The computer or its disk is gone | 4 |
| Somebody else may have seen the seed, or got into the computer | 5 |
| One game must go: illegal, a fraud, a stolen name | 7 |
| It is fixed | 6 |

## 1. Stop everything

1. Type `npm run stop -- all`. No treasury pays, nobody can launch, the AI stops building, no card packs, no chat, and matches with others bring nothing. It works at once, also when the site is broken.
2. To stop only payouts: `npm run stop -- payouts`. The admin page has the same switches. The pages then tell players that payouts are paused, and name no time for a payment. What you stop with a command goes on only with a command. What was stopped on the admin page can go on there, and your wallet has to sign for it. Somebody wins matches with others in a way that cannot be right? `npm run stop -- matches` stops only what they bring. People can still play together, and runs alone go on as always. The chat in lobbies gets out of hand? `npm run stop -- chat` stops it on the whole site within seconds, and the matches go on. What people have reported stands on the admin page under "Reported lines" for 14 days.
3. To take the whole site down as well, press Ctrl+C in the window where it runs.

Trading cannot be stopped. It happens on pump.fun, not here. Fees wait there and are not lost.
No terminal? Make an empty file called `payouts` in the folder `data/stop`. That stops payouts too.

## 2. Open one treasury in a wallet

1. Type `npm run stop -- payouts`, so that the site does not pay at the same moment.
2. Type `npm run keys -- <coin> --reveal`. `<coin>` is the address of the coin. It stands on the coin's page, and it is the last part of that page's address in the browser. The whole link works too.
3. Type `SHOW`. The private key is on your screen. Copy it, then press Enter to wipe the screen.
4. In Phantom or Solflare choose "Import private key" and paste it. You now hold that treasury. Leave a little SOL in it, about 0.01, for network fees.
5. When you are done, remove the wallet from the app and type `npm run go -- payouts`. Copy any other word, so that the key is no longer what "paste" gives. On Windows also press the Windows key and V, and choose "Clear all".

The site notices by itself what you moved and corrects its books. Players see on the game's page that you moved money by hand. If prizes can no longer be paid, they stay owed until there are coins again.
`npm run keys -- all` lists all treasuries. If `.env.local` is gone, add `--ask-seed` and type the seed from your paper.

## 3. Pay one prize by hand

1. Type `npm run stop -- payouts`.
2. Type `npm run keys -- <coin>`. It lists who is still owed how many coins. "Waits for your look on the admin page" means that we could not confirm the run, so look there before you pay it.
3. Open that treasury as in part 2 and send **exactly that many coins of this game** to **exactly that wallet**.
4. Type `npm run go -- payouts`. The site finds your payment on the chain and does not pay that prize again.

## 4. The server is gone

First make sure that the old computer is off and stays off. Two sites must never run on the same treasuries.

1. On the new computer install Node 24 and Chrome, get the project folder from GitHub, open a terminal in it and type `npm install`.
2. Put `.env.local` into the folder, and `keeper.json` into its `keys` folder. No `.env.local` left? Copy `.env.example` to `.env.local` and fill it in like the first time (README, "Going live"), but with the `TREASURY_SEED` from your paper, never a new one. `SESSION_SECRET` can be new.
3. **With a backup:** type `npm run restore -- newest --from <folder with the copies>`. It is the folder that has folders like `2027-01-13_11-30-00_day` in it. The command also looks on the chain for coins that launched after the copy was made. If it says that this did not work, type `npm run recover -- --write` later. Then go to step 5.
4. **Without any backup:** type `npm run recover` to see all coins with their treasuries, then `npm run recover -- --write` to put the games back. Contests, shops, rules, briefs, scores and purchases are not on the chain, so creators have to set their rules and write their brief again. Prizes that were won and not sent yet are not on it either, and only a backup knows who they belong to. Games without files start again from a base. Read the list with care: the command finds coins by what the keeper wallet has done for them, so a coin that was never paid anything is not in it. Name such coins yourself: `--coin <address>`, once for each. If `keeper.json` is lost, add `--keeper <its address>`, or name every coin. The site's own coin, if it was launched by hand, is never found this way: register it again on the admin page.
5. Type `npm run build`, then `npm start`.
6. Look at "Books and backups" on the admin page. Payouts wait until every treasury was compared with the chain, so nobody is paid twice. Then they go on by themselves.

What the AI has cost is written into `data/spent.log` too, and into `spent-….log` beside the copies. A restore reads both, so the same money is not spent twice. The admin page says how much that was, and what the AI key was charged beyond it.

Use the command, and do not copy the files back in the Explorer. If you did, nobody is paid twice either, but coins that launched after the copy are missing until you type `npm run recover -- --write`.
The same command goes back to an older copy on the computer you have: stop the site, type `npm run restore` to see them all, then `npm run restore -- <name>`.

## 5. Somebody else has seen the seed

They can empty every treasury. Be quick. If somebody got into the computer itself, do this on another one, set up as in part 4.

1. Type `npm run stop -- all`, then press Ctrl+C where the site runs.
2. Make a new seed: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Write it on paper, twice.
3. In `.env.local` change the name `TREASURY_SEED` to `TREASURY_SEED_OLD`. Below it add a line `TREASURY_SEED=` with the new seed.
4. Type `npm run move-treasuries`. It shows what will move and changes nothing.
5. Type `npm run move-treasuries -- --really`, then `MOVE`. Coins, SOL and the right to future fees of every game go to new wallets, the fullest first. The keeper wallet pays the network fees, so it needs some SOL: about 0.003 for each coin.
   **The right to the fees can only be moved once per coin**, because pump.fun allows no more. If the new seed is seen too, the money still moves, as often as you like, but the fees of that coin keep going to the wallet of the second seed. So look after the new seed better than the old one.
6. If one says NOT DONE, type the same again until nothing is left. Then once more after ten minutes.
7. Start the site with `npm start`, type `npm run go -- all`, and make a fresh copy with `npm run backup`.
8. After a day delete the line `TREASURY_SEED_OLD`. Keep the old seed on paper: if you ever restore a copy from before the move, put the line back and do steps 4 to 6 again.

If all of `.env.local` was seen: delete the OpenRouter key on openrouter.ai and make a new one, and change `SESSION_SECRET` (everybody has to sign in again).
If `keys/keeper.json` was seen: only the SOL in that wallet is in danger. It earns no fees and holds no prizes. Stop the site, write down the address of the old one, move the file away, type `npm run chain:setup`, which makes a new one, and send 0.1 SOL to it. Keep the old address: `npm run recover` needs it to find the coins from before.

pump.fun is another company. By its own rules it can change its fees, or give the creator fees of a coin to somebody else. We cannot prevent that.

If somebody has got into your admin page: type `npm run stop -- all`, which they cannot undo there. Then sign out on the site, which ends every session of your wallet on every computer. If they have the wallet itself, take its address out of `ADMIN_WALLETS` in `.env.local` and start the site again. That ends its admin sessions too.

## 6. Start again

1. If the site is off, type `npm start` and wait until a game opens.
2. Look at the admin page. The warnings at the top say what is still wrong.
3. Type `npm run go -- all`. What was owed is paid within minutes.

`npm run stop -- status` always says what is stopped right now.

## Before going live: what to keep offline, in two places

Two places means two buildings. Paper or a USB stick, never a chat, an e-mail or a photo.

- [ ] **`TREASURY_SEED`**, on paper. It opens every treasury, also of coins that launch later. Without it, all that money is gone for good.
- [ ] **`keys/keeper.json`** on a USB stick. No fee depends on it, but `npm run recover` finds the coins by it.
- [ ] The addresses of all coins, on the same stick. The backups have them too.
- [ ] The key of the wallet behind `OPS_WALLET`. The site does not know it. It is in the wallet app where you made it.
- [ ] A copy of `.env.local` on a USB stick.
- [ ] `npm run keys -- export --to <file>`: all keys in one file that a password locks. Make a new one when coins were added.
- [ ] Backups on another disk: set `BACKUP_MIRROR` in `.env.local`.
- [ ] This page, printed.

Then try it once while nothing is at stake: stop payouts, open one treasury in a wallet, and go on again.

## 7. One game has to go

Something illegal, a fraud or a stolen name:

1. Type `npm run off -- <address of the coin> "Why it is gone"`, or use "Take a game off the site" on the admin page. Everybody who opens the page of the coin reads your reason.
2. The game, its pictures and its place in every list are gone at once. Nobody can buy it here, and the AI stops working on it. Whoever holds the coin can still sell it on its page, and prizes that were won are still paid.
3. The coin itself stays on Solana and can be traded elsewhere. Nobody can take it away.
4. `npm run off` shows what is off, and `npm run off -- <address> --back` puts a game back.
