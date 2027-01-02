# Running Ploot on a server with Dokploy

Three services come from this repository and one `Dockerfile`:

| | What it is in Dokploy | What it does | During an update |
|---|---|---|---|
| **web** | an **Application** | shows the pages | the new one starts beside the old one and takes over when it is ready. Nobody notices |
| **worker** | a **Compose** service | pays prizes, claims fees, builds games. Beside it two **test programs** open the games in a browser | away for about a minute. Everything waits and goes on by itself |
| **rooms** | a **Compose** service | matches of players with each other. Without it every game is for one player | begins no new match and waits until the last one is over, six minutes at most. Until the new one is there everybody plays alone |

Web and worker use the volume `ploot-data`, and rooms reads one small file of the web, so all of them have to run on the same server. Set up the web first: it makes the volumes.

**Memory.** The web may take 1.5 GB, the worker 3, each test program 2 and rooms half a GB. Those are limits and not what they use: in the busiest test the web used 0.8 GB, the worker 0.8, each test program 0.7 and rooms 0.2, so about 3.2 GB together. For up to two minutes of an update there are two web servers, and building the web takes about 2 GB more, which nothing limits. So 7 GB have to be free for Ploot: a server of its own needs 8 GB. With less, set `TESTERS_HERE=1` for the worker and give the server some swap space.

## 1. The web

Create an **Application** and fill in, tab by tab:

**General**

| Field | Value |
|---|---|
| Provider | Git, `https://github.com/haiderlikesrust/gamee.git`, and the branch |
| Build Path | `/` |
| Build Type | Dockerfile |
| Docker File | `Dockerfile` |
| Docker Context Path | `.` |
| Docker Build Stage | leave empty. The last stage is the web |

**Environment**: paste the settings from part 3. Switch **Create Environment File** off: the build needs no settings.

**Advanced, Volumes**: three of the type *Volume Mount*. Write the names exactly like this, the other two look for them.

| Volume Name | Mount Path |
|---|---|
| `ploot-data` | `/data` |
| `ploot-keys` | `/keys` |
| `ploot-rooms` | `/rooms-key` |

**Advanced, Resources**: Memory Limit `1610612736` (1.5 GB), CPU Limit `2000000000` (2 cores). Leave the reservations empty.

**Advanced, Swarm Settings**: this is what makes an update without a gap. All times are in nanoseconds.

| Form | Field | Value |
|---|---|---|
| Health Check | Test Commands | `CMD`, `node`, `deploy/healthcheck.mjs` (three lines) |
| | Interval | `5000000000` |
| | Timeout | `5000000000` |
| | Start Period | `90000000000` |
| | Retries | `6` |
| Update Config | Parallelism | `1` |
| | Delay | `0` |
| | Failure Action | `rollback` |
| | Monitor | `60000000000` |
| | Max Failure Ratio | `0` |
| | Order | `start-first` |
| Rollback Config | | the same, but Failure Action `pause` |
| Stop Grace Period | | `120000000000` |

Leave Restart Policy, Placement, Mode, Network, Labels and Endpoint Spec as they are. Never publish a port under **Ports**: two servers cannot have the same one, so an update would fail.

Where a panel asks for JSON:

```json
{ "Test": ["CMD", "node", "deploy/healthcheck.mjs"], "Interval": 5000000000, "Timeout": 5000000000, "StartPeriod": 90000000000, "Retries": 6 }
```
```json
{ "Parallelism": 1, "Delay": 0, "FailureAction": "rollback", "Monitor": 60000000000, "MaxFailureRatio": 0, "Order": "start-first" }
```
```json
{ "Parallelism": 1, "Delay": 0, "FailureAction": "pause", "Monitor": 60000000000, "MaxFailureRatio": 0, "Order": "start-first" }
```

**Domains**: Host `ploot.games`, Path `/`, Container Port `3000`, HTTPS on, Certificate `letsencrypt`. Add `www.ploot.games` the same way, and under **Advanced, Redirects** choose "Redirect to non-www". Point both names at the server first, or no certificate is made.

Press **Deploy**. The first build takes some minutes. Then `https://ploot.games/api/health` says `{"ready":true}`. Only then go on with the worker.

## 2. The worker

Create a **Compose** service of the type *Docker Compose*, in the same project.

| Field | Value |
|---|---|
| Provider | Git, the same address and branch |
| Compose Path | `./compose.worker.yml` |

**Environment**: paste exactly the same text as for the web. Leave **Create Environment File** on here: it is the only way the settings reach the worker.
Leave *Isolated Deployment* and *Randomize* off. Add no domain and attach no network: nobody has to reach the worker, and it stays out of the network that the panel and the other sites share.

Press **Deploy**. The log then says `Worker started. Chain: demo, AI: demo.` In the log of `tester` stands `Games can be tested on port 3500, one at a time`.

### The browser

The test programs open games that a model has written. They stand beside the worker and are no part of it: they get no settings, no data and no key of the site, only the key of their own door, which the worker writes into the volume `ploot-testers`. `TESTERS_HERE` says how many there are. The worker opens a browser of its own only while none of them answers, and for a few checks that need its own files. They run in a browser with its own sandbox, and Docker does not allow that sandbox by itself. `deploy/chrome-seccomp.json` is Docker's own list of what a container may ask the kernel for (from the Moby project, Apache License 2.0), plus three lines at its end: new user, process and network spaces, and `chroot` inside them. In return the worker has no capabilities at all, is not root and can never become it.

See whether it works, in a terminal of the worker or of a tester. The panel opens it in another folder, so the first part is needed:

```
cd /app && npx tsx deploy/check-browser.ts
```

It answers with one line. `YES: ... opens with its sandbox on, and it can draw 3D.` is what you want. `NO:` says what stands in the way:

- *not allowed to make a sandbox*: the service does not run from `compose.worker.yml`, or somebody took `security_opt` out of it.
- *no AppArmor profile*: on Ubuntu 23.10 and later only containers with Docker's normal profile may do this. Take `apparmor=unconfined` out. Do not change the setting of the whole server.
- *no user namespaces at all*: somebody set `user.max_user_namespaces` or `kernel.unprivileged_userns_clone` to 0 on this server.

Without a browser the site runs and coins launch, but games are not tested, so nothing is built. The admin page says so in red, and it is tried again every five minutes. Never "repair" it with `privileged` or `--no-sandbox`: the seed of all treasuries is in the same container.

### Matches between players

Create another **Compose** service of the type *Docker Compose*, in the same project.

| Field | Value |
|---|---|
| Provider | Git, the same address and branch |
| Compose Path | `./compose.rooms.yml` |

**Environment**: only `ROOMS_ORIGIN=https://ploot.games`. It needs nothing else, and the settings of the others must not be here: strangers talk to this program directly, so it knows no wallet and no secret of the site. The key for its own door stands in the volume `ploot-rooms`. The web writes it there when it starts.

**Domains**: Host `ploot.games`, Path `/rooms`, *Strip Path* off, Container Port `3400`, HTTPS on, Certificate `letsencrypt`. So it needs no name of its own.

Then give the **web** two more lines and deploy it again:

```
ROOMS_URL=https://ploot.games
ROOMS_KEY_FILE=/rooms-key/key
```

`https://ploot.games/rooms/health` says `ok`. The worker needs the same two lines, but no volume for the key, or it does not test whether a new version of a game can be played together. Take the lines out again, and every game is for one player, as before.

After a new `SESSION_SECRET` deploy the web first and then rooms, because the key follows from it. More than one of these programs does not work: each one knows only its own matches. More about it in [ROOMS.md](ROOMS.md).

## 3. Settings

Web and worker get the same lines. Without quotes, and never in the repository.

**For the demo, this is all:**

```
SITE_URL=https://ploot.games
CHAIN_MODE=demo
AI_MODE=demo
ADMIN_WALLETS=
```

| Setting | What it is |
|---|---|
| `SITE_URL` | the public address. It has to be right before the first real coin, because every coin points to it for good. 28 characters at most |
| `CHAIN_MODE` | `demo` is play money, `devnet` is the test network, `mainnet` is real |
| `AI_MODE` | `demo` costs nothing, `openrouter` is the real model |
| `SESSION_SECRET` | signs people in. The demo needs none: it makes its own and keeps it as `session.key` in `ploot-data`. With real money the web does not get ready without 32 characters or more. Another value signs everybody out |
| `SITE_PASSWORD` | locks the whole site: only who types it comes in, for 30 days. Take the value out to open the site. It counts after the next Deploy of the web, and only there. While it is locked, the details and pictures of coins (`/m/...`, `/uploads/...`) and the files inside games stay readable, because wallets and game frames ask for them without a cookie |
| `ADMIN_WALLETS` | your wallet address. It may open `/admin`. Several with commas between them |

**What is still missing?** `https://ploot.games/api/production` says it: which settings of the web and the worker are missing, wrong or different from each other, and what to do. It only has names, never a value. While the site is locked, whoever has typed its password may open it, and after that only a wallet from `ADMIN_WALLETS` that is signed in. The worker writes down its part when it starts, so after a change deploy both. With a setting that stops the web or the worker from starting, the reason is in the log of its deployment.

Before real money, make the secret on your own computer: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

**Only for real money or the real model.** Do them in the order of [README, "Going live"](../README.md#going-live-in-this-order).

| Setting | What it is |
|---|---|
| `TREASURY_SEED` | opens every treasury. See below |
| `OPS_WALLET` | the address that gets the expenses part. Only the address. It has to hold a little SOL already, about 0.001 |
| `RPC_URL` | your paid Solana connection |
| `BROWSER_RPC_URL` | one without a key in it, for the wallets of visitors |
| `PAYOUTS_ENABLED` | `true` lets treasuries pay. Leave it out until fees have arrived |
| `OPENROUTER_API_KEY` | the key for the model. Give it a spending limit |
| `STARTERS_A_DAY` | 60 without it. How many new games a day get the starter money for their first version at once. The others get it when their coin has earned its first fees |
| `TARGET_BUDGET_USD` | 30 without it. What the whole build of one game may cost, from the first version to the last step |
| `HIGGSFIELD_KEY_ID`, `HIGGSFIELD_KEY_SECRET` | better pictures, both or neither |
| `BACKUP_MIRROR` | a second place for the copies, see part 5 |
| `COLLECTOR_CRYPT_...`, `JUPITER_...`, `COUNTRY_HEADER` | card packs, see [PLUGINS.md](PLUGINS.md) |

**Only when many come at once.** What each one does, and when to turn it, is in part 8.

| Setting | Where | Without it |
|---|---|---|
| `WEB_READERS` | web | 1 |
| `TESTERS_HERE` | worker | 2 |
| `TESTERS`, `TESTERS_KEY` | worker | only the test programs on this server |
| `BUILDS_AT_ONCE` | worker | 2, and 2 more for each game that can be tested at the same time |
| `DESIGN_FIRST` | web and worker | `on`. Before the first code of a new game the AI writes a plan for it, and the build is compared with its starting game. `off` switches both off, and games are built as before |
| `PARTS` | web and worker | `on`. A new coin that starts from the shooter, the race or the armed race gets finished parts that the AI can take, and files that nobody can change. What its creator asks for and no part does is built right after the first version, for at most $1.50 a try, two tries and 20 minutes. Set it to the same in both. Back to `off`: new coins are made as before, and files that are protected in a game already stay protected |
| `PLANS_USD_PER_DAY` | web | 5. What the plans and questions before a launch may cost in one day, for all visitors together |

`TRADE_FEE_BPS`, `START_CAP_USD`, `BOND_CAP_USD` and `PLATFORM_MINT` are from before coins launched on pump.fun. They do nothing any more, and the log says so while they are still there: take them out. Fee, start and bonding are what pump.fun has set, and your own coin is chosen on the admin page.

Everything else has a good value already. Do not set `DATA_DIR`, `BACKUP_DIR`, `KEEPER_KEYPAIR_PATH` and `BROWSERS_AT_ONCE`: the containers know their folders. They keep everything in the folder `mainnet` of `ploot-data` and `ploot-backups`. What lies beside it is the site with play money from before 2026-12-26. Whoever changes `CHAIN_MODE` on a server gives it another folder first, with `DATA_DIR` and `BACKUP_DIR` in the settings of web and worker, for example `/data/devnet` and `/backups/devnet`: coins of two chains must never meet in one database.

**The seed.** You make it yourself, on your own computer, with the same command as above. Write it on paper, twice, in two buildings, before it goes into the panel. Nobody can make it again, and without it all that money is gone. The panel keeps it readable: whoever gets into the panel, or onto the server, has every treasury. So before real money give the panel a long password, sign-in with a second factor and an https address of its own, and close its port 3000 to the world. The panel can also copy itself to another place (**Web Server**, **Backups**), and the file with the seed is in that copy: see part 5. Never paste the seed into the terminal, a chat or a ticket. The demo needs no seed.

**The keeper key** is made by `npm run chain:setup` in the worker and lies in the volume `ploot-keys`. Copy it out once, by SSH, and keep it like the seed: `docker cp <container of the worker>:/keys/keeper.json .` Then take it off the server: `scp` it to your computer and delete it there.

## 4. Updates

**Before you push a change to a starting game or to the engine**, on a computer with a graphics card:

```
npm run engine
npm run templates:prove
```

The second command plays every starting game that has changed, on a pretend desktop and a pretend phone, and writes down which files it has played: `games/proven.json`. Commit that file with your change. The server compares, finds the same files, and does not have to play the games again. That saves it several minutes of work after every update. If you forget it, nothing breaks: `npm test` fails and says so, and the server plays the games by itself.

It takes about ten minutes for all games, less when only a few have changed. Always do it last: any later change to the engine makes the whole list old.

**Push to the branch, then press Deploy on the web, on the worker when the web is healthy, and on rooms last.** Rooms only has to follow when something under `rooms/`, `src/lib/rooms.ts` or `src/lib/try-rooms.ts` has changed. Or let a push do it: every service has a *Webhook URL* under **Deployments**. Add both in GitHub under Settings, Webhooks, with the content type `application/json`, and switch **Autodeploy** on. Those addresses are secret: whoever knows one can start a build.

The test programs are built and started again together with the worker, so both always have the same files. A test that was running is done again.

What happens, and why nobody notices:

1. Dokploy builds the new version while the old one goes on. The largest step takes two processor cores at most. If it fails, nothing changes.
2. The new web server starts beside the old one. It puts its scripts into `ploot-data`, opens the database, and says "ready" only once its home page and a script of it can be loaded.
3. New visitors go to the new one. The old one hears that it should stop and finishes what is open. Traefik keeps connections to it for 90 seconds and may still send something on them, so it answers once more on each and leaves when none is left: after some seconds on a busy site, after a minute and a half on a quiet one. It gets two minutes for that.
4. A page that was open all the time still finds its old scripts, from either server, for at least two weeks. It loads the new version when the visitor goes to another page.
5. If the new version does not get ready within about two minutes, it is taken away and the old one simply stays.

After point 5 do not leave it like that: the picture of the new version is what lies on the server now, and a restart would take that one. Repair it or go back the same day.

**Go back:** `git revert <commit>`, push, deploy. There is no registry, so the panel has no button for it.

**The database during an update.** Old and new use it at the same time for a moment. So one update may add tables and columns, but never take one away or change what it means. That has to wait for the update after.

**Logs:** the **Logs** tab of each service. `[health]` says why a web server is not ready, `[browser]` why no browser opens.
**Does it run?** `docker ps` on the server shows `healthy` for all of them.

**What still causes a gap**

- Pressing **Stop**, or changing a volume name.
- A restart of the server or of Docker itself. Everything comes back alone, in about a minute.
- A web server that gets stuck or runs out of memory: it is started again, which takes 10 to 20 seconds, because only one runs at a time.
- The worker during its own update: payments, builds and new covers wait for about a minute. Nothing is lost.
- Putting back a copy (part 5).

If somebody ever sets `idleConnTimeout` in Traefik's settings, it must stay at 90 seconds or less.

Keep the number of replicas at 1, for every service. Two web servers side by side are meant for the seconds of an update, not for good: the one program that changes things may only be there once. When the web needs more, it starts more programs by itself, see `WEB_READERS` in part 8.

**Never press "Clean unused volumes" in the panel.** While a service is stopped, its volumes count as unused, and that button deletes them with every game in them. The other clean-up buttons and the daily clean-up are fine.
Never delete the worker together with its volumes: `ploot-backups` would go.

## 5. Copies

The worker puts a copy of the database into the volume `ploot-backups` every hour, and one of everything once a day. That is the same disk, and the admin page says so in red until there is a second place:

- In Dokploy add an S3 destination, then a **Volume Backup** of `ploot-backups` once a day on the worker. The copies in it are finished files, so the worker does not have to stop. Do not take `ploot-data` instead: a copy of a database in use can be broken.
- Or mount another disk into the worker and name its folder in `BACKUP_MIRROR`.

The seed and the keeper key are in none of these copies.

**But they can be in a copy of the panel.** Dokploy can copy itself to an S3 place (**Web Server**, **Backups**). That takes the whole folder `/etc/dokploy`, also the file `.env` of the worker, and so the seed. Before the seed goes in, switch that copy off, or switch on encryption for its destination and keep that key on paper. This also counts for a copy that was set up for other projects.

**Putting one back.** This needs a terminal on the server itself (SSH).

1. Press **Stop** on both services. Wait until `docker ps` shows neither of them. The web may take two minutes.
2. `cd /etc/dokploy/compose/<app name of the worker>/code`. The name stands on the page of the service. If there is no file `.env` in this folder (`ls -a` shows it), press **Deploy** on the worker, then **Stop**, and go on.
3. See the list: `docker compose -p <app name> -f compose.worker.yml run --rm worker npm run restore`
4. Put one back: the same with `npm run restore -- newest` at the end, or with the name of a copy.
5. Press **Deploy** on the web, then on the worker.

What was there before is moved aside inside `ploot-data`, not deleted. Practise this once in the demo.

**On a new server**, when the old one is gone. This stands in for part 4 of [EMERGENCY.md](EMERGENCY.md). Practise it too.

1. Make sure that the old server is off and stays off. Two sites must never run on the same treasuries.
2. Set up both services as in parts 1 and 2, with the `TREASURY_SEED` from your paper, but without `PAYOUTS_ENABLED` and without a domain. Do not press Deploy yet.
3. On the worker, under **Volume Backups**, choose **Restore Volume** and put the newest file into the volume `ploot-backups`. This only works before the first Deploy of the worker. Its log then warns once that the volume was not made by Docker Compose. That is fine.
4. Press **Deploy** on the web, then on the worker. When both run, press **Stop** on both.
5. Put `keeper.json` on the server (`scp`) and, in its folder: `docker run --rm -v ploot-keys:/keys -v "$PWD":/from node:26.13-trixie-slim install -o 1000 -g 1000 -m 600 /from/keeper.json /keys/keeper.json`. Delete the file outside the volume.
6. Put the newest copy back: steps 2 to 4 above.
7. Set `PAYOUTS_ENABLED` again on both, add the domain, and press **Deploy** on the web, then on the worker. Payouts wait until every treasury was compared with the chain.

Without any copy, leave out steps 3 and 6. After step 5 use `npm run recover -- --write` in the place of `npm run restore`, see EMERGENCY.md.

## 6. The owner's commands

Every `npm run` command from [EMERGENCY.md](EMERGENCY.md) works in the container of the worker: `npm run stop -- all`, `npm run backup` and so on. The web has no such commands.

- In the panel: open the terminal of the worker and type `cd /app` first. It opens in another folder, where no command works.
- For anything that **shows a key**, never in the panel: its terminal is a web page. Sign in to the server by SSH and type `docker exec -it <container of the worker> npm run keys -- <coin> --reveal`. `docker ps` shows its name.
- **All keys in one locked file.** Files in the container are gone after the next update, so take it out at once, by SSH:
  ```
  docker exec -it <container> npm run keys -- export --to /home/node/keys.locked
  docker cp <container>:/home/node/keys.locked .
  docker exec <container> rm /home/node/keys.locked
  ```
- Where a text says `.env.local`, it means the **Environment** tab of both services. Where it says `npm start`, it means **Deploy**, and Ctrl+C means **Stop**.

**Somebody has seen the seed.** This stands in for part 5 of [EMERGENCY.md](EMERGENCY.md). The treasuries only move while the worker is off, and a worker that is off has no terminal. So, by SSH:

1. `docker exec <container of the worker> npm run stop -- all`. Then press **Stop** on both services.
2. Make a new seed on your own computer and write it on paper, twice.
3. `cd /etc/dokploy/compose/<app name of the worker>/code` and open the settings: `nano .env`. Change the name `TREASURY_SEED` to `TREASURY_SEED_OLD`. Below it add a line `TREASURY_SEED=` with the new seed, written the way the old one is. Do not press Deploy before step 6: it writes this file anew.
4. See what will move: `docker compose -p <app name> -f compose.worker.yml run --rm worker npm run move-treasuries`
5. Move it: the same with `npm run move-treasuries -- --really` at the end, then type `MOVE`. Again until nothing is left, and once more after ten minutes.
6. Put the same two lines into the **Environment** of both services and press **Deploy** on both.
7. `docker exec <container of the worker> npm run go -- all`, then the same with `npm run backup`. After a day take `TREASURY_SEED_OLD` out of both.

If somebody got into the server or the panel itself, do this on a new server.

## 7. Good to know

- **No Cloudflare proxy in front** (its cloud stays grey). Limits per visitor count the last address in `x-forwarded-for`. Behind such a proxy that would be the proxy itself, and all visitors would share one limit.
- **Rights.** Both programs run as user 1000. New volumes get the right owner by themselves. If a log says "permission denied" for `/data`, the volume was made by something else. Then once, on the server: `docker run --rm -v ploot-data:/data node:26.13-trixie-slim chown -R 1000:1000 /data`
- **No graphics card.** The processor draws, on two cores for each test program, one game at a time in each. The limits stand in `compose.worker.yml`. The engine notices it and draws a plain look: shapes, colours, daylight and haze, but no shadows, reflections, photos on surfaces or film effects. A test then takes a quarter to half a minute on one free core, and longer when other sites are busy.
  - Pictures of a version and covers that were made there look plainer than the game. Players with a graphics card always get the full look.
  - The full shaders are built once at the end of every test, but nobody sees them drawn. How the light and the shadows look, and how fast the game is on a graphics card, can only be seen on such a computer.
  - A server that is too busy to finish a test within eight minutes says nothing about the game. The log then says `too slow to finish a playtest`, the build waits with its files, and nothing is charged. If that line comes often, take one test program away (`TESTERS_HERE`), or put them on a server of their own.
  - The test of a match opens two or three screens at once. Without a graphics card they play without painting, and everything may take six times as long. When they cannot keep up even so, the result is "not known", never "broken", and the test is repeated an hour later.
  - To see on your own computer what the server sees: `DRAW_IN_SOFTWARE=1` in front of the command that starts the worker.
- **Google Fonts** are loaded while building. If Google does not answer, the build fails and the old version goes on.

## 8. A rush

What happens when a thousand people come at once, or a hundred creators, and what to do before that.

### What holds

Measured on 25 December 2026 with `npm run rush`, on a Windows computer and not on this server, with a production build. The people came from the same computer, so nothing of this includes the way through the internet. Other programs used that computer at the same time, between half and nearly all of it. That is why some lines have a good and a bad number. "Before" is the site as one program and one test browser.

| | Before | Now, on four threads | Now, on two threads |
|---|---|---|---|
| 1,000 people come within 30 seconds and look around | half of all answers within 6.8 s, 59 failed | seven tries: half within 3 ms, 99 of 100 within 0.02 s in the best and 3.1 s in the worst. Six times none failed, once 172 of 55,887 | half within 2 ms, 99 of 100 within 2.6 s, none failed |
| 2,000 people within 30 seconds | not tried | half within 3 ms, 99 of 100 within 1.3 s, none failed | half within 9 ms, 99 of 100 within 3.8 s, 390 of 111,762 failed |
| 100 creators launch within a minute | not tried | all 100 games could be played at once, half within 0.5 s, the slowest after 2.8 s | all 100, half within 1.1 s, the slowest after 5.2 s |
| 100 creators press Launch in the same moment | 74 within 30 s | all 100, half within 26 s, the last after 41 s | all 100, half within 35 s, the last after a minute |
| 500 people in matches of eight | not tried | nobody refused, there and back in 40 ms for half and 165 ms for 99 of 100 | not tried |
| New coins that get their first AI version, without a graphics card | 14 an hour | 68 an hour with two test programs. 16 at once: half within 7 minutes, the last after 14 | not tried |
| An update of the web while 300 people are there | not tried | 18,729 answers, none lost. 2,040 launches and purchases in that time, each counted once | not tried |

The CPU Limit of the web is two cores (see part 1), so the last column is nearer to this server.

**When the site gets almost no processor it does turn people away.** 2,000 people were tried again while other programs filled the computer. On four threads one try lost nobody but was slow, and in the other 13,659 of 29,439 questions failed. On two threads about one in twelve failed. They were refused before the site saw them: Windows lets only about 200 connections wait at the door. Linux is told to let 4,096 wait, but that was not tried.

Four minutes with 2,000 people who looked, 400 who played alone and 100 launches, on four threads: all 100 launched, half within 1 s and the slowest after 37 s. Of 180,757 answers none failed, half came within 15 ms and 99 of 100 within 3.7 s. The slow ones came in the first 40 seconds, while everybody arrived.

**What it means:**

- A new game can be played in the moment of its launch, always. Its first version is the starting game with the name and the colours of the coin, and it needs no browser and no AI.
- Looking costs almost nothing. Scripts, engines and pictures lie ready in memory, and a page that looks the same to everybody is made once in two seconds, however many ask for it.
- What takes time is the first version that the AI makes, because every version is played in a browser before players get it. Without a graphics card that keeps a test program busy for about a minute and a half. The first version of a new coin comes before all other tests. Its creator sees how many are before him, and a time that comes from the last twenty builds. With fewer than three there is no time, only the place. In a try with 16 coins the place was right 176 times out of 176. The time was up to two and a half minutes off, so it says "about".

**On the real server the line to the internet is the first limit.** Measured from outside on 25 December 2026: 200 people came to ploot.games within 10 seconds and no answer was wrong, but half of all answers took longer than 2 seconds, because the line gave 210 to 260 Mbit a second and no more. It was measured from one place only, so the way there may be part of it. The first visit to a realistic game loads 2.9 MB, later ones almost nothing. So about ten new people a second can start at full speed, 600 a minute. With more everything takes longer, and nothing fails. A network that keeps copies of the files near the visitors (a CDN) takes most of that away from the line. See first how the site learns the address of a visitor (`src/lib/address.ts`): behind such a network every visitor seems to come from the same few addresses, and the limits per address would hit everybody.

**When it is really full** nobody gets an error page. Questions wait their turn. A page that would take too long says that many people are here and opens by itself some seconds later, and whoever has a game open plays on. Builds, covers, the hourly checks and tests of matches wait. Payments and prizes never wait for any of that: they have their own turn in the worker, and nothing about them is skipped.

One visitor cannot take it all: an address gets at most a third of a line, and lets others go first while it has a place. Nothing larger than 1 MB is taken, or 4 MB for a picture.

### The knobs

| When | Turn | Costs |
|---|---|---|
| the pages are slow, and `docker stats` shows the web at its limit | `WEB_READERS=2`, and the CPU Limit of the web to `3000000000` (3 cores) | 0.3 GB and one core |
| the admin page says that many new coins wait for the AI | `TESTERS_HERE=3` | 0.7 GB, 2 GB at most, and up to two cores |
| the same, and the server has no core left | test programs on a second server, see below | a server |
| builds wait although the test programs have nothing to do | `BUILDS_AT_ONCE=12` | more is spent on the AI at the same time, never more in total |
| the plans before a launch become worse in the afternoon | `PLANS_USD_PER_DAY=20` | up to that sum a day. When it is used up, words alone decide, and nobody is stopped |
| other sites on this server suffer | `TESTERS_HERE=1` | new versions wait twice as long |

Write it into the **Environment** of the service and press **Deploy**. For the web that is an update nobody notices. The worker is away for a minute.

The site comes first by itself: when every core is taken, the web gets twice as much as the worker and eight times as much as a test program.

**Never a second web or a second worker.** The programs that only show pages may be several, but the one that changes things is one.

### Test programs on a second server

Needed when more than about 60 new coins an hour come for longer than an hour, or when this server has no free cores. Below that the two test programs here keep up. The cores of a rented server can be slower than the ones this was measured on, so trust the admin page more than this number: it speaks up when new coins wait too long. A test program needs two cores and 2 GB. It gets no wallet, no data and no secret of the site, only the games it has to open, so it can be any rented server.

1. Make a key on your own computer: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
2. On the second server, in its own Dokploy: a **Compose** service from the same repository and branch, Compose Path `./compose.testers.yml`. **Environment**: `TESTERS_KEY=` with that key, and `TESTER_PLACES=` with the number of games at once, one for every two cores. Leave **Create Environment File** on.
3. **Domains**: a name of its own, like `tests.ploot.games`, Container Port `3500`, HTTPS on. Without https the key could be read on the way.
4. On the worker add `TESTERS_KEY=` with the same key, and `TESTERS=http://tester:3500,https://tests.ploot.games`. The first address is the test programs beside the worker. Press **Deploy**.
5. The log of the worker and the admin page are silent when all is well. When a test program does not work, the admin page says which one and why within ten minutes.

After every update of the worker, deploy the second server too. Until it has the same files it is not used, and the admin page says so. When it goes away in the middle of a test, that test is done again somewhere else.

### Try it yourself

`npm run rush` makes a rush against a copy of the site on your own computer. It refuses any address that is not this computer, and any site with real money.

```
npm run build && npm run pack
npm run front            (in a second window, with DATA_DIR=./rush-data)
npm run rush -- launches --people 100 --within 600
npm run rush -- visitors --people 2000
npm run rush -- all
```

`scripts/rush.ts` says at its beginning what else it can do.
