# The rooms program

When people play one game together, their browsers have to talk to each other. A website cannot hold such connections, so there is a small second program for it. This page is for the person who runs the site.

Without it nothing on the site breaks: leave `ROOMS_URL` empty, and every game is for one player. With Dokploy do not follow the steps below, it is in [SERVER.md](SERVER.md) and takes a few minutes.

- It puts people into rooms, passes on what they do 20 times a second, runs the clock and counts who is out.
- It has **no database, no wallet and no AI**, and it knows no wallet address and no balance. The site asks it who has played, and decides alone what that is worth.
- It keeps everything in memory and writes nothing to disk. A result is kept for one hour, or until the program stops.
- It passes on the **chat** of a lobby and refuses what may not be said there: links, wallet addresses, anything about secret words, too many lines. It remembers the last 40 lines of a room while that room is open. When somebody reports a line, it keeps the last 20 lines he saw for ten minutes, and the site fetches them. No line is ever in its log.

## Try it on your own computer

```
npm run rooms:dev
```

It writes its settings into `.env.rooms` by itself and says "Rooms are open". Ctrl+C stops it. Nothing below is needed for that.

## Start it for real players

It needs a server on the internet, its own address like `rooms.example.com`, and https. The steps are for a new server with **Ubuntu 24.04**, about an hour of work. Write your own address wherever `example.com` stands. You type everything into the window that opens with `ssh root@` and the number of the server. If the seller gave you another name than `root`, type `sudo -i` first.

The program was tried from a fresh copy of the project on Windows. **The Linux lines below have not been tried on a real server yet.** If one of them does not say what is written here, stop and look before you go on.

**1. The address.** Where you bought the address of your site, add a DNS entry: type `A`, name `rooms`, value the number of the server (like `203.0.113.7`). It can take an hour until it works. Do not switch on a proxy or "protection" for it: the program counts connections for each address, and then all players would seem to come from one.

**2. The doors.** The server must be open for ports 22, 80 and 443, and for nothing else. Many sellers have a page "Firewall" for that. Port 3400 stays closed: only the web server on the same computer uses it.

**3. The clock.** Type `timedatectl`. It has to say `System clock synchronized: yes`. Do this on the server of the site too. A ticket is good for one minute, so a wrong clock can keep everybody out.

**4. Node and the web server.**

```
apt update
apt install -y git curl caddy
curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
apt install -y nodejs
node --version
which node
```

The last two have to say `v24` or more, and `/usr/bin/node`. If the second says something else, write that into step 8.

**5. The project, under a user who may do nothing else.** With the address of the project that GitHub shows under the green button "Code":

```
adduser --disabled-password --gecos "" ploot
su - ploot
git clone https://github.com/NAME/PROJECT.git site
cd site
npm install
```

If `npm install` ends with "Killed", the server has too little memory. Take one with 2 GB. Add nothing like `--omit=dev`, because the program needs those parts too. **Never copy `.env.local` to this server.** It must never have the seed.

**6. The settings.** On the computer of the site type `npm run rooms:key`. It shows three lines, made from the secret of the site, so there is nothing to think up. The second one has to be the address of your site exactly as players see it, with `https://`, and with or without `www`. On the server for the rooms, still as `ploot` in the folder `site`:

```
nano .env.rooms
chmod 600 .env.rooms
```

`nano` opens an empty page. Paste the three lines, press Ctrl+O, Enter, then Ctrl+X.

**7. Try it.** Type `npm run rooms`. It has to say "Rooms are open". Stop it with Ctrl+C, and go back to the first user with `exit`.

**8. Let it run by itself,** also after a crash and when the server starts again. Type `nano /etc/systemd/system/rooms.service` and paste:

```
[Unit]
After=network.target
StartLimitIntervalSec=0
[Service]
WorkingDirectory=/home/ploot/site
ExecStart=/usr/bin/node --import tsx rooms/index.ts
User=ploot
Restart=on-failure
RestartSec=2
TimeoutStopSec=420
[Install]
WantedBy=multi-user.target
```

```
systemctl daemon-reload
systemctl enable --now rooms
journalctl -u rooms -n 20
```

The last one shows what the program said. "Something else uses port 3400" means that the one from step 7 still runs.

**9. https.** Type `nano /etc/caddy/Caddyfile`, delete what is in there and paste this. Caddy fetches the certificate by itself.

```
rooms.example.com {
  reverse_proxy 127.0.0.1:3400
}
```

```
systemctl reload caddy
```

Each time you do this, all connections are cut once. The pages come back by themselves, but not in the middle of an evening.

**10. Look.** Open `https://rooms.example.com/rooms/health` on your phone. It has to say `ok`. If not:

| What you see | What it is |
|---|---|
| The address is not found | step 1, or it needs more time |
| It loads for ever | step 2 |
| A warning about the certificate | step 1 was not ready when Caddy asked. Wait, then `systemctl reload caddy` |
| Error 502 | the program does not run. `journalctl -u rooms -n 20` says why |

**11. Tell the site,** when the pages for it are finished. Write the address into `.env.local` of the site, without anything behind it, and start the site and its worker again:

```
ROOMS_URL=https://rooms.example.com
```

To switch playing together off, make the line empty and start both again. Every game goes on for one player. What creators have chosen stays, and works again when the line is back.

**When the site and the rooms are on one server,** it is shorter:

- Steps 3 to 5 are done already. In step 6 only type `npm run rooms:key -- --save` in the folder of the site.
- In step 8 write the folder and the user of the site.
- In step 9 **delete nothing**, or the site is gone. Add the three lines below what is there. With another web server than Caddy it has to pass on WebSocket connections, and put the address of the visitor last in `X-Forwarded-For`.
- In step 11 write the same address as in step 9. The page of a player has to reach it, so `localhost` only works for trying it out.

| Setting | What it is |
|---|---|
| `ROOMS_KEY` | opens the tickets of the site and lets it ask questions. Whoever has it can sit in rooms. It opens no wallet and cannot write a result |
| `ROOMS_ORIGIN` | the address of the site. Pages from anywhere else are refused. Several with a comma between them |
| `ROOMS_PORT` | 3400 if you leave it out. Only this computer can connect. `0.0.0.0:3400` lets others connect, for a web server on another computer. Then the firewall has to let in only that one, or a stranger can go past it |

**Never run two of them behind one address.** Each knows only its own matches. The site would ask the wrong one, hear "I do not know this match", and the prize of that match would go back into the pot.

**Never start it inside `npm start`.** That stops the whole site when one part ends.

## Stop and update it

`systemctl stop rooms` stops it, and Ctrl+C when you have started it by hand. The command can take 6 minutes, and that is right: nobody new comes in, nothing new begins, and matches that run may go on. Then the program waits up to 30 seconds until the site has fetched the last results. So a planned stop costs nobody a prize, **as long as the site runs meanwhile.** If the last line says that results were not fetched, the site did not run, and those matches bring nothing.

To end the matches at once, press Ctrl+C a second time, or type `systemctl kill rooms` in a second window. Then nobody has won them, and points up to then count.

**An update,** in this order:

1. `systemctl stop rooms`, while the site still runs.
2. `su - ploot`, `cd site`, `git pull`, `npm install`, `exit`.
3. `systemctl start rooms`.
4. Update the site right after it. Both have to speak the same language. In between, players play alone.

An older program next to a newer site harms nobody, but it knows nothing of matches that a creator has shaped: it leaves out what it cannot read, and people play the older way of the same game (no sides, no rounds, up to 8). So never leave it like that for longer than an update takes. The chat needs both to be new as well: with one of them older, there is simply no chat.

When `rooms/` has changed, the worker tests every game with matches again, one after the other. A game keeps its matches until its new test says no.

Do step 1 also before you restart the whole server. A button "Restart" on the page of the seller can cut everything at once.

If somebody else may have seen the key: type `ROOMS_KEY_NUMBER=2` into `.env.local` of the site, do step 6 again, and restart both. The next time it is 3.

## Watch it

`journalctl -u rooms -f` shows what it says, and Ctrl+C closes that again without stopping the program. While people play it writes one line a minute, without names, codes or addresses:

```
2027-01-13 20:14:00 212 people, 41 rooms, 38 matches, 290 KB/s in, 1120 KB/s out, 14% busy, 131 MB
```

- **busy** is the number to look at. Above 80% the program takes nobody new, so that those who are in still play well. Above 50% on many evenings: get a faster server.
- "A room broke and was closed" is a fault in the program. Only that room is gone. "A fault outside of the rooms" ended nothing. Please keep the lines below them.
- **refused** are connections without a ticket, or too many from one address. A few are normal. Thousands are somebody who wants to disturb; players still get in.
- These three lines mean that a setting is wrong, when at the same time no player gets in. With players in it, it is only somebody trying something.

| It says | Do this |
|---|---|
| "a page of another address was refused" | `ROOMS_ORIGIN` is not exactly the address of the site. Mostly it is `www`. Both are possible: `https://example.com,https://www.example.com` |
| "tickets were too old" | the clock of one of the two servers is wrong. Step 3 |
| "was made with another key" | `ROOMS_KEY` is not the one of the site. Step 6 |

After a change in `.env.rooms` type `systemctl restart rooms`. It waits for the matches that run, like a stop.

- `/rooms/health` answers `ok`, or `restarting` while it stops. Let any monitoring service ask it once a minute.

## The chat

Lines that people have reported stand on the admin page under "Reported lines", for 14 days. To stop the chat on the whole site, use the switch "Chat" there, or type `npm run stop -- chat`. The matches go on. Lobbies that are open hear of it within seconds, and nobody can write until `npm run go -- chat`. More in [MULTIPLAYER.md](MULTIPLAYER.md), 3b.

## The free try pages

People can also play the base games on `/try` together, without a coin and for nothing. Their rooms run in the same program and never take anything from coin games (`TRY_LIMITS` in `src/lib/try-rooms.ts`):

- At most 300 people, 16 of one address and 150 rooms. They are counted apart, so all 2,000 places of coin games stay free. The line in the log says how many people are on try pages.
- From 50% busy on the program takes nobody new from a try page. Above 80% it closes a quarter of the rooms of try pages every second until it is calm, those with a match and the most people first. A player of a coin game who comes in that moment is let in, and one room of a try page closes for him. Those people read "Too many people are playing together right now." Nothing is lost, because nothing counts there.
- What goes out to all of them together has a limit too, because it costs a lot of line and little work. Above 5 MB (40 Mbit) a second nobody new comes in, and above 8 MB (64 Mbit) the rooms that send the most are closed until it fits, and for 30 seconds nobody new comes in. What a coin game sends is not counted.
- In a public lobby of a try page everybody behind one address shares one limit for the chat, and one number to mute. Coming back as somebody new changes neither.
- Reported lines from there stand on the admin page too, as "Drift racer, try page". At most 100 of them are kept, beside the 500 of coin games.
- A stop closes their rooms at once and waits only for matches of coin games. Their players read "Connection lost. Coming back", and the page tries to bring them back for a few seconds. After that they play alone or press once more.
- The site shows the choice only when the program says that it knows these rooms. So either of the two can be updated first.

The limits were chosen. What they lead to was measured on the computer this was built on, before the headers of the packets: 300 people who play normally send out 1.3 MB (10 Mbit) a second in rooms of 8 and 4.1 MB (33 Mbit) in rooms of 24, and take 11 to 21% of one core. When 300 people send as much as they are allowed to, in rooms of 24, about 5.5 MB (44 Mbit) a second remain, after a few seconds of up to 60 MB. The match of a coin game beside it stayed open, and new players of coin games came in.

A game that is still being made has a try page only on a server with its name in `PLOOT_TEST_GAMES`, for example `PLOOT_TEST_GAMES=motorsport`. The live site leaves the setting out, and then the game is on no list, no page and in no room.

## When it is down

Nobody loses money, and every game can still be played alone.

| What | What players see |
|---|---|
| It was not running when they pressed Play | after 3 seconds a normal run alone starts, and one line says why |
| It crashes in the middle of a match | "The connection was restarted." The match brings nothing, and it uses up none of the prizes of that day. The prize money goes back into the pot. The page connects again by itself, and friends meet in the same room |
| It is stopped as described above | matches end normally, then the same line. Whoever has won gets his prize |
| The connection of one player breaks | "Connection lost. Coming back". He gets what he has missed, what his game said in the meantime is said again, and a match that is over tells him what it has brought |
| Only the site is down | matches go on. The program keeps the results for an hour, and the site fetches them when it is back |

The sentences belong to the pages, which are built in another step.

## What server it needs

**Measured** on 23 December 2026 on the PC of the developer (AMD Ryzen 7 9850X3D, Windows, busy with other work at the same time), with 200 and 400 pretend people who send what the engine will send, 20 s each:

| For 100 people | Processor | Memory | Traffic in | Traffic out |
|---|---|---|---|---|
| Rooms of 2 | 5.2 to 5.9% of one core | 17 to 19 MB | 2.9 Mbit/s | 2.9 Mbit/s |
| Rooms of 4 | 4.8 to 5.3% | 16 to 18 MB | 2.2 Mbit/s | 4.7 Mbit/s |
| Rooms of 8 | 5.1 to 5.5% | 17 to 33 MB | 1.9 Mbit/s | 7.3 Mbit/s |
| Cards, 2 people | 1.6 to 2.6% | 14 to 17 MB | 0.2 Mbit/s | 0.2 Mbit/s |

The empty program takes 92 MB and 0.3% of a core. The traffic has the headers of all layers in it.

**Matches that a creator has shaped** take up to 24 people. *Measured* on 24 December 2026 in the same way, with 192 pretend people, the memory with the program itself in it:

| Rooms of | Processor for 192 people | Memory | Traffic out for 100 people |
|---|---|---|---|
| 8 | 7.7% of a core | 117 MB | 7.1 Mbit/s |
| 12 | 7.1% | 118 MB | 11.5 Mbit/s |
| 16 | 7.6% | 117 MB | 13.5 Mbit/s |
| 24 | 7.1% | 117 MB | 17.5 Mbit/s |

So the size of a room costs the program nothing but traffic, two and a half times as much with 24 as with 8. One player in a room of 24 gets 20 KB a second. A message was there and back in 31 ms, 99 of 100 in less than 63.

What decides the size is the computer of the player, who draws everybody. *Measured* with the realistic shooter in two pages at once on the same PC, everybody else a computer player, which is more work than people are. The slower ones are the same PC with its processor held back by Chrome, frames a second on the page that leads and on the other one:

| People and computers | This PC | Half as fast | A quarter as fast |
|---|---|---|---|
| 8 | 144 and more | 75 and 106 | 46 and 55 |
| 12 | 144 and more | 34 and 83 | 27 and 42 |
| 16 | 144 and more | 45 and 82 | 14 and 22 |
| 24 | 144 and more | 65 and 79 | 16 and 27 |

Another program ran at the same time, so single numbers are off, as 12 against 24 shows. A PC half as fast plays 24 well. An old laptop or a cheap phone does not, and should get formats of 8. Real matches are easier than this: no more than 12 computers come in, however large the match is. The most a game takes is `most` under `match` in its manifest, and `ROOM_MOST` in `src/lib/rooms.ts` for all of them.

**No prize for a goal in the creator's own words.** Only a game that an AI has built could have one. Our room test plays each kind of match once, and nobody counts how often all screens agreed about a goal that only this game has. So the site promises and pays nothing for it, neither from the prize pot nor through "players beaten" or a rule for a win, and the players read: "This match has a goal of its own, and we cannot check yet who wins it. So it has no prize." To change that, store with a version how many matches of its room test agreed, and give that to `forPoints()` in `src/lib/match.ts`. It asks for ten of ten.

**Calculated** from that, not tried. A core of a rented server is taken as half as fast as this one, https in front as half as much work again, and all rooms as rooms of 8:

| People at the same time | Processor | Memory | Traffic out | Server |
|---|---|---|---|---|
| 100 | 11% of a core, 5% for https | 0.1 GB | 7 Mbit/s, 80 GB on a full day | the smallest: 1 shared core, 1 GB. `npm install` may want 2 |
| 1,000 | 55% of a fast core, 110% of a slow one | 0.4 GB | 73 Mbit/s, 800 GB on a full day | 2 fast cores of its own, 2 GB, a line of 200 Mbit/s |
| 5,000 | 275% of a fast core | 2 GB in all | 365 Mbit/s | **not possible with one program** |

- The program uses **one core**. More cores do not help it, only a faster one does. The second one is for https and the system.
- So one program takes about 1,400 people on a core like the one measured, and about 700 on one half as fast. There it stops letting people in by itself, and in any case at 2,000.
- For 5,000 people the site would have to know several programs and give each game to one of them. That is not built. Build it when one is half full.
- Measure again on the real server before you count on these numbers: `npm run rooms:measure`. It starts its own program, takes two minutes and needs nobody to play.
