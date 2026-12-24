# Running Ploot on a server with Dokploy

Two services come from this repository and one `Dockerfile`:

| | What it is in Dokploy | What it does | During an update |
|---|---|---|---|
| **web** | an **Application** | shows the pages | the new one starts beside the old one and takes over when it is ready. Nobody notices |
| **worker** | a **Compose** service | pays prizes, claims fees, builds games, tests them in a browser | away for about a minute. Everything waits and goes on by itself |

Both use the volume `ploot-data`, so both have to run on the same server. Set up the web first: it makes the volumes.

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

**Advanced, Volumes**: two of the type *Volume Mount*. Write the names exactly like this, the worker looks for them.

| Volume Name | Mount Path |
|---|---|
| `ploot-data` | `/data` |
| `ploot-keys` | `/keys` |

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
| Stop Grace Period | | `60000000000` |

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

Press **Deploy**. The first build takes some minutes. Then `https://ploot.games/api/health` says `{"ready":true}`.

## 2. The worker

Create a **Compose** service of the type *Docker Compose*, in the same project.

| Field | Value |
|---|---|
| Provider | Git, the same address and branch |
| Compose Path | `./compose.worker.yml` |

**Environment**: paste exactly the same text as for the web. Leave **Create Environment File** on here: it is the only way the settings reach the worker.
Leave *Isolated Deployment* and *Randomize* off, and add no domain: nobody has to reach the worker.

Press **Deploy**. The log then says `Worker started. Chain: demo, AI: demo.`

### The browser

The worker opens games that a model has written. They run in a browser with its own sandbox, and Docker does not allow that sandbox by itself. `deploy/chrome-seccomp.json` is Docker's own list of what a container may ask the kernel for (from the Moby project, Apache License 2.0), plus three lines at its end: new user, process and network spaces, and `chroot` inside them. In return the worker has no capabilities at all, is not root and can never become it.

See whether it works, in a terminal of the worker:

```
npx tsx deploy/check-browser.ts
```

It answers with one line. `YES: ... opens with its sandbox on, and it can draw 3D.` is what you want. `NO:` says what stands in the way:

- *not allowed to make a sandbox*: the service does not run from `compose.worker.yml`, or somebody took `security_opt` out of it.
- *no AppArmor profile*: on Ubuntu 23.10 and later only containers with Docker's normal profile may do this. Take `apparmor=unconfined` out. Do not change the setting of the whole server.
- *no user namespaces at all*: somebody set `user.max_user_namespaces` or `kernel.unprivileged_userns_clone` to 0 on this server.

Without a browser the site runs and coins launch, but games are not tested, so nothing is built. The admin page says so in red, and it is tried again every five minutes. Never "repair" it with `privileged` or `--no-sandbox`: the seed of all treasuries is in the same container.

## 3. Settings

Both services get the same lines. Without quotes, and never in the repository.

**For the demo, this is all:**

```
SITE_URL=https://ploot.games
CHAIN_MODE=demo
AI_MODE=demo
ADMIN_WALLETS=
```

| Setting | What it is |
|---|---|
| `SITE_URL` | the public address. It has to be right before the first real coin, because every coin points to it for good |
| `CHAIN_MODE` | `demo` is play money, `devnet` is the test network, `mainnet` is real |
| `AI_MODE` | `demo` costs nothing, `openrouter` is the real model |
| `SESSION_SECRET` | signs people in. The demo needs none: it makes its own and keeps it as `session.key` in `ploot-data`. With real money the web does not get ready without 32 characters or more. Another value signs everybody out |
| `ADMIN_WALLETS` | your wallet address. It may open `/admin`. Several with commas between them |

Before real money, make the secret on your own computer: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

**Only for real money or the real model.** Do them in the order of [README, "Going live"](../README.md#going-live-in-this-order).

| Setting | What it is |
|---|---|
| `TREASURY_SEED` | opens every treasury. See below |
| `OPS_WALLET` | the address that gets the expenses part. Only the address |
| `RPC_URL` | your paid Solana connection |
| `BROWSER_RPC_URL` | one without a key in it, for the wallets of visitors |
| `PAYOUTS_ENABLED` | `true` lets treasuries pay. Leave it out until fees have arrived |
| `OPENROUTER_API_KEY` | the key for the model. Give it a spending limit |
| `HIGGSFIELD_KEY_ID`, `HIGGSFIELD_KEY_SECRET` | better pictures, both or neither |
| `PLATFORM_MINT` | the address of your own coin, once it is launched |
| `BACKUP_MIRROR` | a second place for the copies, see part 5 |
| `COLLECTOR_CRYPT_...`, `JUPITER_...`, `COUNTRY_HEADER` | card packs, see [PLUGINS.md](PLUGINS.md) |

Everything else has a good value already. Do not set `DATA_DIR`, `BACKUP_DIR`, `KEEPER_KEYPAIR_PATH` and `BROWSERS_AT_ONCE`: the containers know their folders.

**The seed.** You make it yourself, on your own computer, with the same command as above. Write it on paper, twice, in two buildings, before it goes into the panel. Nobody can make it again, and without it all that money is gone. The panel keeps it readable: whoever gets into the panel, or onto the server, has every treasury. So before real money give the panel a long password, sign-in with a second factor and an https address of its own, and close its port 3000 to the world. Never paste the seed into the terminal, a chat or a ticket. The demo needs no seed.

**The keeper key** is made by `npm run chain:setup` in the worker and lies in the volume `ploot-keys`. Copy it out once and keep it like the seed.

## 4. Updates

**Push to the branch, then press Deploy on both services.** Or let a push do it: every service has a *Webhook URL* under **Deployments**. Add both in GitHub under Settings, Webhooks, with the content type `application/json`, and switch **Autodeploy** on. Those addresses are secret: whoever knows one can start a build.

What happens, and why nobody notices:

1. Dokploy builds the new version while the old one goes on. The build takes two processor cores at most. If it fails, nothing changes.
2. The new web server starts beside the old one. It puts its scripts into `ploot-data`, opens the database, and says "ready" only once its home page and a script of it can be loaded.
3. New visitors go to the new one. The old one hears that it should stop, answers for five seconds more, finishes what is open, and leaves. It gets a minute for that.
4. A page that was open all the time still finds its old scripts, from either server, for at least two weeks. It loads the new version when the visitor goes to another page.
5. If the new version does not get ready within about two minutes, it is taken away and the old one simply stays.

After point 5 do not leave it like that: the picture of the new version is what lies on the server now, and a restart would take that one. Repair it or go back the same day.

**Go back:** `git revert <commit>`, push, deploy. There is no registry, so the panel has no button for it.

**The database during an update.** Old and new use it at the same time for a moment. So one update may add tables and columns, but never take one away or change what it means. That has to wait for the update after.

**Logs:** the **Logs** tab of each service. `[health]` says why a web server is not ready, `[browser]` why no browser opens.
**Does it run?** `docker ps` on the server shows `healthy` for both.

**What still causes a gap**

- Pressing **Stop**, or changing a volume name.
- A restart of the server or of Docker itself. Everything comes back alone, in about a minute.
- A web server that gets stuck or runs out of memory: it is started again, which takes 10 to 20 seconds, because only one runs at a time.
- The worker during its own update: payments, builds and new covers wait for about a minute. Nothing is lost.
- Putting back a copy (part 5).

Keep the number of replicas at 1. Two web servers side by side are meant for the seconds of an update, not for good.

**Never press "Clean unused volumes" in the panel.** While a service is stopped, its volumes count as unused, and that button deletes them with every game in them. The other clean-up buttons and the daily clean-up are fine.
Never delete the worker together with its volumes: `ploot-backups` would go.

## 5. Copies

The worker puts a copy of the database into the volume `ploot-backups` every hour, and one of everything once a day. That is the same disk, and the admin page says so in red until there is a second place:

- In Dokploy add an S3 destination, then a **Volume Backup** of `ploot-backups` once a day on the worker. The copies in it are finished files, so the worker does not have to stop. Do not take `ploot-data` instead: a copy of a database in use can be broken.
- Or mount another disk into the worker and name its folder in `BACKUP_MIRROR`.

The seed and the keeper key are in no copy.

**Putting one back.** This needs a terminal on the server itself (SSH).

1. Press **Stop** on both services.
2. `cd /etc/dokploy/compose/<app name of the worker>/code`. The name stands on the page of the service.
3. See the list: `docker compose -p <app name> -f compose.worker.yml run --rm worker npm run restore`
4. Put one back: the same with `npm run restore -- newest` at the end, or with the name of a copy.
5. Press **Deploy** on the web, then on the worker.

What was there before is moved aside inside `ploot-data`, not deleted. Practise this once in the demo.

## 6. The owner's commands

Every `npm run` command from [EMERGENCY.md](EMERGENCY.md) works in the container of the worker: `npm run stop -- all`, `npm run backup` and so on. The web has no such commands.

- In the panel: open the terminal of the worker.
- For anything that **shows a key**, never in the panel: its terminal is a web page. Sign in to the server by SSH and type `docker exec -it <container of the worker> npm run keys -- <coin> --reveal`. `docker ps` shows its name.

## 7. Good to know

- **No Cloudflare proxy in front** (its cloud stays grey). Limits per visitor count the last address in `x-forwarded-for`. Behind such a proxy that would be the proxy itself, and all visitors would share one limit.
- **Rights.** Both programs run as user 1000. New volumes get the right owner by themselves. If a log says "permission denied" for `/data`, the volume was made by something else. Then once, on the server: `docker run --rm -v ploot-data:/data node:26-trixie-slim chown -R 1000:1000 /data`
- **No graphics card.** The browser draws in software, on two cores and one browser at a time. A test takes longer than on a computer at home. The limits stand in `compose.worker.yml`.
- **Google Fonts** are loaded while building. If Google does not answer, the build fails and the old version goes on.
