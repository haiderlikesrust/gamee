# Playing together: the plan

**This is the plan as it was written, and it is built.** Where the code went further, the code counts: creators shape their own matches, the shooter takes up to 24 people, the racer and the gem table 8, the card table two, the axe game 8 against each other or 4 together, the block world 6 on one island or 8 against each other (`rooms` in each `manifest.json`), and people meet in public and private lobbies with a text chat (3a and 3b).

The creator decides for each game whether people can play it together. **Runs alone and matches with others both earn.** Types, limits and parsers stand in the contract, `src/lib/rooms.ts`. Everybody builds against it. Who builds what now, and where the code has moved on since, is in [TOGETHER.md](TOGETHER.md).

The test for the whole plan is one sentence of a creator: **"make me a multiplayer cod like pvp game and last one to survive wins fee pot"**.

**[code]** was read in the site copy. **[ran]** was tried by a script. Those scripts, and the folders named here like `earn-attack/` and `last-check/`, are not in this repository. **[assumed]** was not tried. Where the design files say something else, this file counts.

In short: everybody owns himself, one player's browser runs the enemies, and a small program of ours passes messages on without reading them. At the end our site asks it what it saw, from server to server, and alone decides what that is worth. There is no new pot, no limit is raised, nobody pays to join and nobody loses coins.

## One sentence, all the way

| Step | What happens |
|---|---|
| 1. Create page | "cod" leads to the shooter (`genres.ts:62`). The brand itself stays out of the game (`flavor.ts`) **[code]** |
| 2. Three parts to accept | Found by words, without a model **[ran]**: **Against each other, last one standing, up to 8.** / **Whoever wins a match gets up to 5% of the prize pot.** / **All fees go into the prize pot**, or they would go into the event savings **[code]**. Each shows the creator's own words and "Use it". Nothing goes in by itself |
| 3. One honest note | "No match pays the whole pot, or the next winner would get nothing. The winner gets up to 5% of it. Matches and short contests together pay at most 20% of it in 24 hours, so the more matches a day, the smaller each prize." |
| 4. Build | The shooter can do it already, so version 1 can. Our room test plays it |
| 5. Launch | The prize pot is empty and says: "It fills with every trade." |
| 6. First visitor | Nobody else is here, so Play is a run alone, at once. The page says what the winner of a match gets now |
| 7. Somebody is here | "The winner gets up to 12,400 COD". Play leads into a match. Countdown 5 s, and in that time the site fixes the prize: "This match counts. If you win, you get 9,800 COD." |
| 8. Match | Nobody comes back. The ring closes. Whoever is out watches, or leaves and starts anew |
| 9. End | One is left, one more second passes, and the program ends it. The site asks for the result, also when everybody has closed his page |
| 10. Coins | The site checks it, sends exactly that number from the treasury to the winner's wallet, and shows the payment |

The words of 2 and 3 are a prototype. **7, 9 and 10 ran on a copy of the real money code**, with a pretend program and the demo chain, from the countdown to the coins in the wallet **[ran, `earn-attack/tests/prize.test.ts`]**. The rest is not built.

## 1. Who decides what

*Who feels it, owns it. What nobody feels, the host owns. What must have one order, the program orders. What is worth money, the site decides.*

| Decided by | What |
|---|---|
| Your own browser | your place, view, health, finish, score, and that you are beaten. Nothing you do is ever late |
| The host | enemies, computer players, waves, `room.state` |
| Whoever shoots | that he hit. A person takes it off himself, and refuses it while dodging, just back or dead. The shooter's picture may be 350 ms old. **He also refuses more damage a second, or from farther away, than the strongest weapon of the game gives** |
| The program | seats, names, seed, clock, order of events and of who is out, cards, host, the end of "last one standing" |
| The site | who somebody is, what counts, every coin |

- **The host** is picked by the program: visible, ping below 250 ms, steady frames, then whoever is there longest. If nobody is that good, the best visible one. When he leaves, hides the tab or is silent for 1.5 s, another one follows at once, without loading anything **[ran]**. Each enemy then waits up to 0.6 s, or all would shoot at once (`mobs.ts:193, 228`) **[code]**. A host has no rights over people.
- **He cannot end a match against others either.** More than half of the people in it have to say that it is over. Else he would end it in the second in which he is ahead.
- **This does not stop a cheater.** A changed browser can really win, as it can send a made-up score alone today. What that brings is limited: section 6.

## 2. What a game sees

`ctx.room` always exists. Alone it is a room with one seat, so a game has one way through its code.

| Call | For |
|---|---|
| `room.fill(n)`, `room.bind(thing, seat)`, `room.mine(thing)` | places, whose thing it is, whether this browser moves it |
| `room.state` | what the host counts by himself: a clock, the health of a gate |
| `room.shared(name, fn)` | what appears. The host calls it, it runs everywhere with the same `ctx.rng` |
| `room.send`, `room.on` | what happens once, on every screen in one order |
| `room.deal`, `room.turn` | hidden cards, whose turn it is |
| `room.inStep({ step, orders, save, load })` | a whole game that every screen counts itself. Only orders travel |
| `room.ground(x, z, r)`, `room.zone`, `room.left` | the ring of "last one standing", and how many are left |

- **The engine does the rest**: own body and vehicle 15 times a second, enemies 10 times, damage to the host, equal waves and drops, names, countdown, places, ring, watching. The places: `mobs.ts:172, 222, 258, 282, 394`, `boot.ts:233, 236, 266, 288-292` **[code]**.
- **One rule for shared things:** what follows from an event goes into a variable that only `room.on` changes, never into `room.state`. Then it is alike everywhere, also after the host left and for somebody who comes late.
- **Carried by itself:** people on foot, runners, vehicles, mobs, waves, pickups. Not yet: top-down, flyer, armor, duel, crowds, walkers on a path, the balls of `ctx.balls`. A ball for everybody is `room.ball()`. A game with one of those cannot list `rooms`, except walkers and crowds in a game that plays in step.
- **In step (`room.inStep`, `games/engine/steps.ts`), for tower defence.** Every screen counts the whole game itself in the same steps, and only orders travel. The program puts them in one order with a time. A small word of the clock (`beat`) in every packet, every 50 ms, says up to where nothing more can come, and no screen counts further than that. So nobody ever has to take something back. An order counts about 0.3 s after the press at 80 ms ping, and a screen never stays more than 0.6 s behind the clock on purpose. The first who has it sends the state to somebody who comes late. Every 10 s all compare a sum. What most have is right, with two the host, so a changed browser in a match of three cannot give its game to the others. Whoever is different gets the state again, and nobody can ask for it more than once in 2.5 s. Why not the host's army on the wire: 300 walkers 10 times a second are far more than one browser should send, and every tower would aim at old places. Ten waves with four people at 150 ms and 3% loss came out the same to the last digit, with 0.6 KB/s up for each **[ran]**.
- **To fight, another person is a `Mob` that the wire moves**, so every weapon hits him already. Shots pass through friends.
- **How late:** people on foot 170 ms at 50 ms ping, 270 ms at 150 ms **[ran]**.
- **Dying.** Team: down, until a friend helps for 2 s, the next wave comes, or 20 s are over. Fight: back after 3 s, 5 minutes in all. Last one standing: out. Race: you watch. No game writes this itself.
- **Strength.** As a team what you own and what your tier unlocks counts, but not for the score. Against each other only looks count. There are no one-use items in a room, and no boosts.
- **Computer players** come from the game or from a small new `mate.ts`, and are always called one: "Blue computer".

## 3. A room

| Step | What happens |
|---|---|
| In | Our site opens a run for this player and signs a ticket with its number. The page shows it to the program and hears its seat |
| Load | A frame is for one player or for a room, for its whole life. So the page makes a **new frame element**. That is a whole download, 0.6 MB and the textures **[ran]**, so it connects first and keeps the frame from match to match. A game that holds the mouse asks for a click first |
| Start | Friends: anybody presses Start. Strangers: by itself, when all have loaded or after 20 s. 3 s are counted down, 5 when a win can earn. One person starts at once and others can come in, but never in last one standing |
| Match | until all are done, one is left, the host's game says so, or time is up (the creator's length and a minute, else 30 minutes). In a race the others have 45 s after the first |
| Result | The program waits up to 6 s for what the screens say, also for a phone whose connection has just broken. A new version is loaded only afterwards. Strangers: next match after 12 s. If only one is left, nothing starts by itself, and the large button is "Play alone" |
| Away | Hidden or no connection: a computer plays after 5 s, the seat is free after 60 s. In a duel nobody plays for him, because that would be the browser of his rival, and the one who stayed has won after those 60 s |

- **The link is the room:** `/play/<slug>#room=K7Q2M9XWTB`. An old link is no error. Only private lobbies have one. The code of an open room brings back whoever sat there and nobody else, or friends could meet in it and win over each other.
- **Who is here:** people in open rooms, and others whose run alone began in the last 10 minutes and still goes on. If there is nobody, there is no room and no second download.
- **Quick join** takes a room that starts soon, else a running match that lets people in, else a running "last one standing" to watch until the next match, else a new one. Private lobbies never get strangers.
- **Coming late.** Team and fight: at once. Race: a computer's seat. Last one standing: he watches. Turns: a duel against a computer starts again. Nothing was set aside for whoever comes late, so he reads at once that the prize begins with the next match. The host sends what lives and the **story** of the match, which the new screen runs through the same functions **[ran]**. If that is above 128 KB, he comes in with the next match.
- **Facts** (version, dials, light, length, ways) stay fixed during a match. After it every page fetches a fresh ticket.
- **Whoever signs in between two matches** keeps his seat and his name, and plays the next match as who he is now. The same after a new version of the game. A wallet has one seat, and the newer window gets it (`personOf` in `lib/server/rooms.ts`).
- **Names** are the colour of the seat and an animal, "Red Fox". Nobody types one.

### Last one standing

- **Nobody has to be believed about his win.** Your own browser says "I am out", and the program puts its clock on it. So the beaten themselves testify. Only the program ends the match.
- **Who is out** watches the others, or leaves for a new match at once. His run is parked and still gets its points, rules and places from the receipt. Leaving loses him nothing he had.
- **Leaving counts as out.** Connection gone: 10 s in the whole match to come back, else he was out from the moment it broke. All breaks count together, or a cut in the right second would save him again and again. No computer plays for him. With a hidden tab the figure stands there and can be hit.
- **It ends in good time.** 5 minutes, or the creator's length. The first fifth is quiet, then a ring closes in four steps, and at the end nothing is left of it. Every screen works it out from clock and seed (`zoneAt`). A game without a ground takes health from everybody instead. 30 s later the program ends it in any case.
- **Two in the same moment:** out within one second of the last one shares the first place. So do the last two when both lose their connection. The prize is divided. If only two played, nobody has beaten anybody, and nothing is paid.
- **Computers** may stand in empty places, but they are never counted: when one person is left it is over. The page says "A win over computers earns nothing." With one person alone it does not start.
- **The last team:** contract, receipt and judge already know sides of 2 to 4. The engine learns it later.
- 100,000 random matches with people who leave, vanish or never say "out" all ended, the longest after 316 s. In 2.5% the first place was shared **[ran, `last-check/judge-check.mjs`]**.
- **Eight at most.** With 16 the program works as much per person as with 8 (0.45 of a core for 1,000 people), and each gets 11 KB/s instead of 5.5 **[ran]**. It would also need 16 colours and start places, a weak laptop that can draw 15 people (not measured), and 16 people at the same time.

### One ball, and goals

- **Every screen plays the same ball by itself**, on a grid of 60 steps a second of the match clock. Whoever hits it does so on his own screen at once and sends the hit with its step. The others go back to that step, put the hit in and play forward again. So nobody waits for the host. He only sends the ball of 0.6 seconds ago now and then, for somebody who came late or missed something.
- **A goal is said by the side that takes it.** A person of that side whose own screen has seen the ball go in. When only computers stand there, the host says it. The word goes through the program and gets its clock, and score, kick-offs, halves, overtime and the end follow from these times on every screen.
- **What a person says about a goal** is one of three words: it was one, it was none, or the ball must come back to the middle. Score and kick-offs follow only from these words and the clock of the program, never from where the ball is on one screen, so they are the same everywhere, also after lost packets or when the host leaves in that moment.
- **Somebody who gives goals away** is told so by the others. When more of them say no than yes, the goal is taken back before the next kick-off.
- **Somebody who does not admit a goal** wins nothing with it. The others remember it for their result and ask for a new kick-off, and the play goes on. He can say no to that once for each kick-off, so the ball does not stay in his goal. At the end a side has only won when the other side says so too. If they differ, there is no winner and no prize.
- **What a changed browser cannot do:** hit the ball from afar, harder than any car can, much harder than his own car is fast, more than 24 times a second, or shoot it by hand in a game without that. The other screens do not believe such a hit.
- **Measured** with the room kit, football with cars, 60 pictures a second, 23 whole matches of two, four and eight people with 50 to 150 ms and up to 3 of 100 packets lost: goals and results the same on all screens every time. The ball was in the same place on two screens in the middle and at most 0.6 m apart in 9 of 10 moments. In the worst hundredth 0.2 to 1.1 m with 50 ms, 1.0 to 2.3 m with 100 ms, 1.5 to 6.5 m with 150 ms, most of it with lost packets. Two who hit it at the same moment send it off with 41 to 56 m/s and not with the 84 m/s of before. Up about 2 KB/s for each person, down 2 with two people and 9 to 21 with eight **[ran, `tests/template-carball.test.ts` and `tests/room-goals.test.ts` hold the most important ones]**.
- **Football, where one person steers several figures**, measured the same way: with 50 ms one against one the ball was in the same place in the middle, 0.28 m apart in 9 of 10 moments and 1.4 m in the worst hundredth, the figures 0.09 m in the middle. With 150 ms the ball was 0.19, 1.2 and 4.4 m apart. Up 2 to 2.7 KB/s, down 2.4 to 13 with ten people **[ran, `tests/template-football.test.ts`]**. Who steers which figure is worked out by every screen from what all have said, and the first person of a side also moves the figures that nobody has.

### 3a. Lobbies

A lobby is a room. The word is for people, the code says room.

| | Public lobby | Private lobby |
|---|---|---|
| Who comes in | anybody, put together by us | whoever has the link |
| What counts | everything in section 6 | **nothing**: no points, moments, rules, badges, days, contests, buybacks by rule or prizes, whoever holds what |
| How one opens it | Play, or "Open a lobby" in the list | "Private lobby", or "Open one" below the list |
| Its link | `/play/<slug>#lobby=<way>` leads into the best lobby of that way | `/play/<slug>#room=<code>` leads into this one |

- **Nobody picks one exact public lobby.** The list shows what is open for each way to play, how many people are in it and when it begins. The button puts a person into the best one, with the same code as Play. Eight wallets of one person could otherwise fill a lobby of their own and win over each other, and that is the cheapest trick there is against prizes.
- **"Open a lobby"** makes a new one only when none of that way has a place left. Whoever opens it waits in it alone, and it stands in the list at once.
- The list is the same for everybody (`GET /rooms/lobbies`, `src/lib/lobby.ts`), a cache may keep it for two seconds, and it has no code of any room in it. So a rush of people asks the rooms program no more often than one person does.
- **Private is decided when the run is opened**, by our site, and stands in `sessions.room`. `pointsCount()` in `src/lib/matches.ts` says it for the pages and the books, and walls in the database refuse everything else. A match that had begun before this came keeps what it was told.

#### One game, several kinds of match

A game can be played with different things: cars, later bikes, boats and planes. Its manifest lists them, and nothing else has to change:

- `match.variants` is a list of `{ id, name }`. A format carries the id of one as `variant`. People with different ones never stand in one line and never come into one room (`queuesOf()` in `src/lib/match.ts`).
- **With one kind nobody is asked.** The ready format is called "Race", and the word for the kind appears nowhere. With two or more there is one race of each ("Car race", "Boat race"), and the form for own formats gets one more choice.
- A format without a kind is one of the first kind. One whose kind is gone waits, and the nearest one is offered.
- The game reads it from `ctx.room.format.variant`.

#### Large games

- `match.load` in the manifest is how many whole seconds a window may take to load before the others begin without it, 20 to 60. Left out, it is `TIMES.load`.
- After the first person is home, the others get 45 seconds or a quarter of his time, whichever is more. A race of ten minutes needs more than one of one minute.
- `match.least` is for a race: `seconds` nobody can be faster than for each of what `per` counts, like laps, and `points`, the most that each of them can pay, `home` with a finish and `out` without one. The site puts the seconds into the ticket, and the receipt carries them back. A match with more points than that is refused, however long it took.
- A moment with `home: true` counts in a race with others only for who has finished, and one with `after: 108` only when the race was that old. Otherwise anybody could have the coins of "a race is finished" by saying so.
- **What is left:** the browser also says when it has finished. So a changed one can still claim an honest maximum, never more.
- **Who comes late to a race** in a private lobby waits in it, sees who is driving, and drives in the next one. Whoever loads the page again keeps his seat and his place on the road.

### 3b. The chat

People in a lobby can write to each other, while they wait and during a match, to all or to their own side. **The page draws it over the game, and the game never sees a word of it.** So no AI-built code can read it, change it or speak in it.

- **Playing goes on.** Enter opens it, Enter sends, Escape closes. While somebody writes, no key and no mouse reaches the game, and afterwards the game has both back (`games/engine/talk.ts`). A game that plays with Enter gives the chat T, and one that needs both gives it Y. On a phone there is a button. Three lines are ready for a press: "Good game", "Follow me", "Wait for me".
- **The rooms program is the wall** (`rooms/chat.ts`, the rules are in `src/lib/chat.ts`). The page looks at a line first, so that nobody waits for the answer, but only the program counts. A line has 140 characters, one every two seconds and four at once, and not the same twice in 20 seconds. No links, site names, phone numbers or accounts elsewhere, no wallet addresses, nothing about secret words, and nothing that looks like them: eight different words in a row out of the public list that every wallet uses (`src/lib/chat-words.ts`), also over several lines. An address is caught in pieces too, up to four lines long. Whoever wants to can still get around it, for example by saying a name aloud in other words, so there is the mute and the report. Slurs are masked. Who speaks is known from the connection, never from the message.
- **Everybody can mute** one person or the whole chat, and report a line.
- **Nothing is stored.** The program remembers the last 40 lines of a room while it is open. Only when somebody reports a line, the last 20 lines that he has seen go to our site: one file in `<DATA_DIR>/chat`, thrown away after 14 days, in no backup, and readable on the admin page alone. A line that somebody has not seen himself cannot be reported, and the same line from the same person is one report, however often he presses.
- **Two switches.** The creator turns it off for the game (`settings.chat`, "no chat" in the description does the same). The owner turns it off everywhere: the stop `chat`, and running rooms hear of it within seconds.

A list of words can never know everything. That is why there are names nobody chose, a report, and a switch.

### 3c. Trying a base game together

`/try/<kind>` has the same two lobbies for the base games, for everybody without a wallet or a coin. **Nothing in them counts and nothing is written down**, so none of section 6 applies.

- **Below the game** stands the choice: Alone, With others, With friends. One line under it is the game's own, from `rooms` in its manifest, and next to it how many people are in public lobbies now. Whoever plays alone is not counted, because nobody writes him down. A game in `src/lib/try-door.ts` has a page in front of it with the same three ways (`try-door.tsx`), today only `motorsport`.
- **With others** leads to whoever is here (`want: 'open'`), or into one way from the list. When nobody is here the strip below the game says so at once, with every way on: start with computer players or play with friends instead. The way out is Leave, in the bar. Whoever has closed the page is not counted, and nobody new is put beside him. "Start" by one person works only in a lobby he has opened, and only for its first match (`least()` in `rooms/room.ts`). After that the strip offers a new lobby.
- **With friends** opens a private lobby. Its link is `/try/<kind>#room=<code>`. `#friends` and `#others` lead straight there from our own pages.
- **The window is the one of a coin game** (`room-window.tsx`), given a `RoomGame` with `free` in it (`room-game.ts`). Left out, every line does what it did before. `try-world.ts` answers what a match is worth: always nothing. `try-words.ts` has every sentence of the strip.
- **Places.** No site decides anything here, and in "last one standing" the game gives everybody the first place. So the page counts from what the program has told: who was out when, and who has won which round (`own-places.ts`). When that is not certain it says "The match is over." and names nobody.
- **A friend who comes during a match** reads that they start together after it, and how long it takes at most when that is known. The one who plays reads that he is here. Against computers only, he has a button that begins again with both.
- **After a match** the strip has the place, "Again" among friends, "Play alone" and the way to a coin. In a public lobby the next match starts by itself with whoever stays, so there is no button for it.
- **Loading the page again** keeps the seat: code and number of the window go into `sessionStorage` when the page goes away, and are read once. A copied tab is somebody new. Whoever has closed the tab and opens the link of the same friends again within the minute gets his old seat too: the same two things also lie in `localStorage`, and only that link finds them there.

## 4. The program and the wire

- **`rooms/` is a Node program of its own**, with `ws`. Next cannot hold such connections (`route-go.md:487`) **[code]**. It has no database, no wallet and no way into the site.
- **Never a third entry in `npm start`:** it stops the website when one part ends (`package.json:15`) **[code]**.
- **The site gets one setting, `ROOMS_URL`.** Empty: no page has a word about playing together. If the program does not answer within 3 s, a run alone starts and says so.
- **The program gets three:** the allowed origin, its port and **one key**, printed by `scripts/rooms-key.ts`, made from the site's secret. It opens tickets and lets the site ask questions. `rooms/` never imports `server/env.ts`, which loads the treasury seed (`env.ts:8-11`) **[code]**.
- **Tickets** work once, for 30 s, and hold no wallet, balance or tier.
- **Results never go through a browser.** A page only says "ask about this match now". The site asks the program at `ROOMS_URL` (https) who begins, and afterwards for the **receipt**: way, how people met, length, why, and for each one came, left, away, out, score and what his screen saw. No name, no wallet, 2 KB for eight **[ran]**. The worker asks every 10 s about all matches that are not over. So the winner may close his page, the loser cannot keep the result back, and there is no key whose thief could write results, also not with two programs or two sites. Times are "so long ago", so two clocks that differ cost nobody a prize. "I do not know this match" frees its money, no answer frees nothing. The program keeps receipts for an hour.
- **Control is JSON, game data is binary.** Page and program both check form, size and rate. The program stamps sender, order and clock, and gathers for 50 ms. 20 states of 1 KB and 20 events of 512 bytes a second, for a host 4 KB and 2 KB. What is above that waits in the engine.
- **Cost:** 35 to 46% of one core for 1,000 people **[ran, on this computer]**. A small server for 400 people costs $5 to $12 a month **[assumed]**.

## 5. Walls

| Danger | Wall |
|---|---|
| A game opens a connection | unchanged: sandbox, CSP, Connection-Allowlist (`shell.ts:4-22`) **[code]**. The program refuses the origin `null` **[ran]**. A game never gets ticket, receipt, code or address |
| **It tells the room what it knows** | there it knows no wallet, balance, tier, group or badge. Every line about coins is drawn by **our page over the frame**, so it never learns who can earn. It may say a score, places and moments, but no purchase, item or pack (`ROOM_FRAME_SAYS`). One function in `game-host.tsx` has to post the player, not three |
| **It asks for a recovery phrase** | can only be made hard. For games with `rooms` the scan refuses input fields, own key listeners (`policy.ts`) **[code]** and the words of `wording.ts:28`. The card behind every link warns of it |
| A changed browser speaks for others | there is no field for the sender. 22 attacks tried, all hold **[ran]** |
| Broken data crashes the others | parsers return null, 200,000 broken packets **[ran]** |
| **Crash reports spend the game's money** | two visitors make a crash believable (`play.ts:421`), and that orders a repair (`scheduler.ts:119`) **[code]**. So reports from a room only go to the log |

**The promise changes** to: "A game cannot reach the internet. When you play with others, it can pass on what happens in the game to the people in your room, and to nobody else. It never gets your wallet address." The owner has to agree first.

One bit gets out: in a match of two, "The win is for fun" can mean that the other one holds no coins. We accept that.

## 6. Money

**A match is a run with a mark**, so contests, lists, days and limits go on working. The site opens the run. Only a receipt can make it count, once, for all in one step.

**What the site checks:** game, version, length, and for each person that we opened that run for this game and this sort of room, that it is in no other match, and that the score fits the time. It asks Solana about all wallets at the same moment, so one stack of coins cannot be in two: **before the start for everybody, afterwards for the winner.** A loser who sells while he falls takes nobody's prize away. No answer: nothing is written, and the worker asks again.

**The database holds it too:** `matches`, `seats`, `beats`, `prize_seats` and twelve triggers (`contract-check/walls.mjs`). 34 ways around them are refused, on a new and an old database **[ran]**.

### What counts

| | Own score, moments, coin rules, badges, days | A win over somebody |
|---|---|---|
| Alone | yes | no |
| As a team, put together by us | yes | no. Beating computers is a moment of the game |
| Against each other, put together by us | yes | **yes** |
| In a private lobby, whatever is played | **no** | no |

- **A win counts** when both hold the coin (10,000 at least, a creator can only ask for more), sit at different connections and were in it together for **30 seconds**, as for coins alone.
- **Nobody is a witness for his own win.** Last one standing: the beaten say so. Otherwise more than half of the others must have seen it.
- **The best one of those who can win has won.** A guest who stands last takes nobody's prize away. Before, three scripts without a wallet stopped every prize in a small game **[ran]**.
- **The same person**, by wallet or by connection, counts once a day for "players beaten", and three times for a coin rule.
- **An idle seat** earns nothing, like a run alone in which nobody pressed anything.
- **Leaving** saves nobody anything: no win. The points so far count, because a game says its score every 5 s.
- **Program killed:** this one match brings nothing, and nobody has used up a prize **[ran]**. Everybody meets again in a new room and reads what became of the lost match. The new program counts from 1 again, so the page tells matches apart by their seed. Before a planned restart the program begins nothing new, and waits until the site has the results.
- **Whoever is out plays on at once.** No minute counts twice, and what he did in the first match is given when it is over **[ran]**.

### What it can pay

1. **Coin rules**, with the new "when": a match is won, in the first two, in the first three (never more than half of the people). Known from the receipt, no game can report it.
2. **Contests and events.** Each chooses where it counts: alone, as a team, against each other. It starts on all the game can do. Every kind has its own list, and the prize is divided by how many people played each. New measure: **players beaten**. A team is one place, shared equally by those who played half of the match. A place nobody took stays in the pot.
3. **A part of the prize pot for the winner of a match**, new:

| | |
|---|---|
| Share | the creator sets 0.5 to 5% of the prize pot, for a full room of 8 who can win. One other person is a seventh of it, computers do not count |
| In 24 hours | matches and contests shorter than a day share the **20%** that exist today, of all that was in the pot. Everything together stays below 50% |
| One match | at most a quarter of what is left of those 20%, so later winners get something too. Set aside with 1,000,000 coins and full rooms: 50,000, then 37,500, then 28,125, 3,754 for the tenth **[ran]** |
| One player, by wallet and by connection | wins two prizes a UTC day. Is beaten for a prize twice a day, whoever wins, and once by the same person |

- **Fixed before it starts.** In the countdown the site works out the prize for each player, tells him, and **sets the largest one aside** in the pot. So nobody plays for a sum that shrinks. Later than 5 s after the start there is no prize, so nobody can wait for the end first.
- **An exact number of coins, and never more money than was set aside.** The site asks what the SOL buys now and promises 80% of that. At the end it buys what the promised coins cost, and the rest is free again. So the price can go up by about a fifth while they play. Above that he gets fewer coins, worth more than the promise was, and is told so. Pushing the price brings nobody more **[ran]**. Buying coins ahead is gone: it ran outside the limits, and everybody could see it coming.
- **It is a round of the new kind `match`,** paid by the code of the rounds with about ten changed lines. Asked eight times at once, the worker stopped between two steps, Solana or the program away, twenty matches at the same moment next to a short contest, a daily one and coin rules: one prize each, books and wallet agree, and the 132 money tests that exist still pass **[ran, `earn-attack/`]**.
- **Free again at once** when nobody plays it any more. Before, two wallets that start matches and leave kept nearly the whole day's money from everybody, at no cost: 3,400 for a full room in place of 50,000. Now 48,000 **[ran, `earn-attack/locks.ts`]**.
- Pot too small for a payment (0.001 SOL): "The prize pot is still filling up. This match has no prize yet."
- Pot too small for so few people, and large enough for a full room: "With more people in it, this match would have a prize. The pot is still small." The button says from how many people on there is one, so nobody plays for a prize that two people cannot win yet.

### The big match

The strong version of "wins fee pot", at a fixed time: **an event that counts matches and "players beaten"**. It is paid from the event savings and set aside at the start by code that exists: up to 5% with 10 minutes' notice, 20% with half an hour, 50% with an hour, and at least that long. Rooms of eight run next to each other, so 100 people can take part. An hour with ten winners: eight wallets of one person get 17% of it if 10 others play and nothing if 50 do. Twenty get all of it from 10 and nothing from 50. If only wallets were compared, eight would take 93% from anybody **[ran, `earn-attack/event.ts`]**. So the studio should advise a big event only once a game has players. **Heats and a final come later, if people ask for them:** tickets, waiting and restarts for 256 people are nearly a second program (`last-check/heats-later.ts`).

### What cheaters can still take

Pot of 1,000,000 coins, 10,000 to hold. Coins per day from prizes for matches alone, real limits, 80 days, everybody tries his best **[ran, `earn-attack/sim.ts`]**. In brackets: before the repair. The old table was too low, because its simulation stopped a wallet after five wins.

| Who | 10 honest players a day | 50 | 200 |
|---|---|---|---|
| Two wallets, two connections, all night | 14,000 (14,000) | 14,000 (14,000) | 14,000 (14,000) |
| Eight wallets, eight connections, all night | 81,000 (139,000) | 38,000 (84,000) | 33,000 (71,000) |
| The same, a fresh wallet for every match with the same coins | 82,000 (198,000) | 38,000 (177,000) | 33,000 (128,000) |
| Twenty connections, fresh wallets | 151,000 (199,000) | 108,000 (190,000) | 98,000 (172,000) |
| One changed browser that always wins, 8 hours | 19,000 (37,000) | 12,000 (42,000) | 300 (1,500) |
| Five of them | 114,000 (162,000) | 56,000 (85,000) | 1,300 (1,100) |
| A script that never says "I am out", all day | 24,000 (46,000) | 23,000 (50,000) | 12,000 (48,000) |
| Five of them | 119,000 (185,000) | 99,000 (198,000) | 64,000 (193,000) |
| Whoever controls the program itself | 200,000 | 200,000 | 200,000 |

**Measured with the finished code** (`startMatch`, `overMatch` and the real limits, two days, 50% more guests, a much simpler attacker than in the simulation, who plays first every day). Coins a day:

| Who | 10 honest players a day | 50 |
|---|---|---|
| Nobody: what honest people win | 45,000 | 192,000 |
| Two connections | 11,000 | 2,000 |
| The same, each saying that the other one was better | 0 (14,000) | |
| Eight connections, also with fresh wallets | 62,000 | 22,000 |
| Eight that fall in the same second and share | 54,000 (83,000) | 15,000 (30,000) |
| Twenty, sharing, with fresh wallets | 107,000 (130,000) | 84,000 (122,000) |
| One changed browser that always wins, 8 hours | 11,000 | 18,000 |
| Five of them | 92,000 | 83,000 |
| A script that never says "I am out", all day | 11,000 | 9,000 |
| Five of them | 52,000 | 31,000 |

In brackets: before the attack on the finished code. It found three ways to get more than this table allows. Those who share a win used up a win, but not a defeat. In a race everybody could say that the others were better, and then several had won and each got the whole prize. And at midnight a connection could win its two prizes twice. All three are closed (`tests/match-attack.test.ts`). A search for the best order of arranged matches of eight gives 88,000 a day now, and gave 128,000 with sharing and 176,000 with being kind to each other. **More than the simulation says** is what always-winning browsers get where 50 play (83,000 for five, not 56,000), because here they play in the busiest eight hours. With 200 players one of them got nothing and eight arranged ones 34,000. In no 24 hours did more than 20% leave the pot.

- **What limits all of it: 200,000 a day** for matches and short contests together, 500,000 for everything, however many tricks and wallets are added up. Cheaters can reach that today with made-up scores alone: ten wallets take a whole contest **[code]**. A creator with a second wallet cannot be told from a player, and gets no more than that either.
- **In money:** 1,000,000 coins are a thousandth of the supply. At a market value of $100,000 the pot is $100, and $20 a day is the most. At $10 million it is $10,000, and twenty connections take $1,000 to $1,500 a day with coins for $2,000 that they keep.
- **What honest people pay for it:** with 50 or 200 players a day hardly anything (192,000 and 200,000 a day, as before). With 10 it is 30,000 in place of 33,000, and 4 of 19 matches pay, because everybody has been beaten already. The money stays in the pot.
- **The script that never falls:** every engine counts what another seat must have lost, from its own hits and the ring. If three of the others, and more than half, say that somebody should have been out, he was not there, and the next one has won (`DOUBT`). Two friends cannot do that to a third. Without it five scripts take 124,000 from 50 honest players and leave them 18,000. With it 99,000 and 79,000 **[ran]**. How well engines agree is **[assumed]**, so they stay silent until real evenings have shown it.
- **Forty wallets** that start and leave matches all day can keep prizes small: 19,000 for a full room, and short contests pass theirs on. They get nothing for it, and 25 s after they stop all of it is there again **[ran]**.
- **Brakes:** a switch that stops matches from counting (runs alone go on), receipts kept for 30 days so that wrong ones can be struck out. **Not built:** that people whose screens contradicted each other do not meet again that day. So in a match of two a bad loser with a changed browser can say that he was first, and nobody gets the win. He gets nothing for it.
- **Weak:** connections can be rented, and nothing here sees that. An aimbot looks like a good player. When a pot grows, 10,000 coins are too little, so the studio should advise a higher minimum.

## 7. What a creator decides

One question in step 2 of the create page, and a chapter in the studio: **Can people play it together?** Alone, As a team, Against each other, Both. Nothing is marked. Without an answer the game is for one player. Under Against each other he picks one kind this game can do, like "Last one standing".

- **The prompt answers when it speaks of it.** `last-check/one-sentence.ts` finds playing together, the kind, how many, what the winner gets and a fixed time, in five languages. The owner's sentence comes out right. On 30 sentences it had not seen: 24 right at first, 25 after repairs. No false alarm in 50 ordinary prompts **[ran]**. A fixed time ("every friday at 8pm") offers the big match as an event, and then the fees go into the event savings.
- **What cannot be done is said, never dropped:** the whole pot, 100 people in one match, an entry fee or bets, prizes in SOL, a kind this game cannot do (`SAID_NOT`).
- **The reader for rules must learn it first.** Today 24 of 30 sentences like "when you win a match get 200 coins" leave the win to the AI's code **[ran]**. `earn-people-check/read-together.ts` fixes it.
- **Only what this game can do is shown**, until one paid AI build has added a way and it worked (`AI_BUILDS_ROOMS`).
- **It works** when the live manifest lists the way and our room test has passed (`versions.rooms`). `waysOf()` alone decides. It never offers a fight where last one standing was chosen: it says "waits", and people play alone.
- Switching it on lists the contests and rules that count matches from the next round on. Running rounds stay as they were promised.
- Launched games keep their code, so they do not get this when their kind learns it later (`versions.ts:156`) **[code]**.

## 8. What a player does

```
 Nobody else is here:                    Somebody is here:
 [            Play            ]          [            Play            ]
     Up to 500 COD for a boss              The winner gets up to 12,400 COD
 [Public lobbies][Private lobby]         [Alone][Public lobbies][Private lobby]
                    For fun                                        For fun
 [    Shop    ][  Controls   ]           [    Shop    ][  Controls   ]
   Free to play. Sign in to earn COD.      Free to play. Sign in to earn COD.
```

- **Every button says what it can earn now, for this player.** Our page writes the lines.
- **Play never leads away from what pays.** Nobody here: a run alone at once. Somebody here: a match, unless only runs alone pay right now.
- **Before the match** one line, in the countdown: "This match counts. If you win, you get 9,800 COD." / "This match counts." / "Points count. The win is for fun." / "This match is for fun.", and below it why there is no prize for him. The prize then stays small at the top.
- **The result:** names, your place, then what you got: "You won. 9,800 COD are on their way to your wallet." If something did not count, exactly one reason. **All 26 stand in the contract** as finished sentences (`BEFORE_WHY`, `AFTER_WHY`), also those that were missing: everybody here has counted today, two prizes won, the price went up, coins sold, the program restarted. Nobody is accused.
- **Always there:** "Prizes come from the treasury of the game. Nobody pays to play, and nobody loses coins." Never: bet, stake, jackpot.
- **Without a wallet** he plays everything: "Sign in and your next match counts." That keeps his seat.
- **Private lobby** opens a sheet: the link, who is here, Start, and that nothing in it counts. **A link** opens a card: "Join", "Play alone", "Free. You need no wallet." **Public lobbies** opens the list (3a).
- The game page: "Play alone or with others. Both can earn COD." A card says "6 playing together" from two people on.

## 9. The AI builder

- **If the kind can do it, version 1 can do it**, and no AI money is spent.
- Hard rules in every build: "Never open a connection. Never draw a waiting room, a link, a chat, a list of names or a sum of coins. Never decide who has won: `last` is the work of the engine."
- `togetherPart()` in `prompts.ts` is empty when nobody asked, says "keep it" when a way works, and else what to build, with `games/docs/together.md`. Never in "First playable", which has about $1 (`builder.ts:94, 183`) **[code]**. In the next step, for about $1 to $2 **[assumed]**.
- `unwired()` and `droppedBy()` (`wiring.ts:49, 121`) refuse a way without code, code without a way, and a build that drops a way the creator uses. For a moment that means a place ("podium") the receipt decides in a match.
- **The room test** runs at `finish` and at `publish`, and when `rooms/room.ts` changes: two pages with the code of `rooms/room.ts` between them. Both start alike, see each other move, the host leaves and comes back late, both say score and places, a second match starts. For "last": whoever is beaten stays out, and the match ends by itself. If it fails, only playing together rests.

## 10. Tests before it is switched on

1. **Money:** the 34 ways around the walls. A match asked for eight times, late, for another game, with runs we never opened. Every route of a run alone refuses a room session.
2. **The prize:** all of `earn-attack/tests/prize.test.ts` (32 tests), then the same against the real program instead of the pretend one.
3. **Last one standing** in the real program: two fall together, both connections gone, the host leaves, a browser that never says "out", cut again and again, killed in the middle, a host who says it is over.
4. **What a room frame hears:** no wallet, balance, tier, group, badge or sum, also after a purchase, a new wallet and a new tier. Ten people in rooms report one crash: no repair.
5. **Sentences:** the owner's example, all lists of `one-sentence-check.ts`, and nothing saved without a press.
6. **The program:** the 22 attacks, order, `era`, late entry of each kind, new facts before, during and after a match.
7. **The bench:** engine and games in plain Node at 50, 150 and 300 ms. Alone with and without `rooms`: the same result.
8. **A hostile game** in a real room frame tries `WebSocket`, `fetch` and WebRTC.
9. **Without the program, and with nobody here,** every game starts alone and counts.
10. **By hand:** an evening with real people, two on mobile data, on the test chain, from the owner's sentence to coins in a wallet.

Browser tests run one at a time, with the mouse never locked.

## 11. Who builds what

**Step 0, before the others, by one person:** `src/lib/rooms.ts` and its lines in `types.ts` and `bridge.ts` (listed at the end of the contract), tables, walls and the new round kind in `schema.ts` (the copy of `rounds` before the walls, or the upgrade of an old database stops **[ran]**), `rooms` in the engine's `manifest.ts`, `package.json`, `ROOMS_URL` in `env.ts`, and the tests of bridge and manifest. After that these files are closed. **It waits until the work on the hourly rounds is finished**, because both change the same money files.

| Builder | Owns |
|---|---|
| **Rooms** | `rooms/`, `scripts/`, `server/rooms.ts` (tickets, who is here), its routes in `app/api/`. The clock and end of "last", the answers to the site |
| **Money** | `lib/matches.ts`, `server/matches.ts`, `lib/limits.ts`, `server/play.ts`, `rounds.ts`, `treasury.ts`, `boards.ts`, `rulebook.ts`, `players.ts`, `games.ts`, `worker/`, the routes `rooms/start` and `rooms/over`, asking the program. Starts from `patch1.mjs`, `patch2.mjs` and `new/matches.ts` in `earn-attack/`, which run already on the copy of `hours` |
| **Engine** | `games/engine/`, `games/ENGINE.md`, the bench in `tests/room-kit.ts`. The ring, being out, watching, refusing impossible damage |
| **Page and creators** | `components/`, `app/` without `api/`, `lib/client.ts`, `lib/rules.ts`, `server/creator.ts`. Offers, sentences, menu lines, lines over the frame, the How page |
| **Games and AI** | `games/templates/`, `games/docs/`, `server/ai/`. The sentence: `plan-together.ts` from `one-sentence.ts`, and the step in front of `ai/read/` |

Everybody adds test files of his own. Until `rooms/room.ts` stands, `play-check/wire.mjs` and `spike/relay.mjs` take its place.

| Order | What | Size |
|---|---|---|
| 1 | racer: race, 8. Points and coin rules count | small |
| 2 | wins: rules, players beaten, the prize of a match | medium |
| 3 | shooter: team 4, then fight 8, then **last one standing 8** | medium to large |
| 4 | cards: turns, 2 | medium |
| 5 | the big match as an event, with the shooter | small |
| 6 | puzzle, dash, runner: race, 8 | small to medium |
| 7 | slasher, towers: team, 4. Blocks: team, 4 | medium to large |
| 8 | carball: fight in sides of 1 to 4, one ball for everybody, goals (done on 2026-12-24, see [games/docs/ball.md](../games/docs/ball.md)) | large |
| 9 | football: sides of 1 to 5 with the same ball, each person steers one or more figures of a side (done on 2026-12-25) | large |

**When the racer runs between two real computers, stop and play it.** Only if it feels good the rest follows. After 3 the owner's sentence works from end to end. **Then stop again.** One program that must always run, one more kind of round and three games are what a small team can keep alive. 4, 6 and 7 wait until people really play together.

## 12. Left out on purpose

Entry fees, stakes, bets, and prizes that somebody loses. Prizes paid for bringing friends. The whole pot for one winner. Typed names, voices, pictures, votes and a boss of the room: the text chat is what one owner can still look after (3b). Rooms only for holders. A contest for "matches won": "players beaten" says more in a room of eight. Saved progress in rooms. WebRTC, because it shows addresses. Matches that survive a restart. Heats and a final, for now.

## 13. Open

- **For the owner:** the new promise in section 5. And a question for a lawyer: prizes for beating others, with a minimum of coins to hold, may not be allowed everywhere. No entry and no loss help.
- **Weak:** somebody who plays alone right now is counted as here, but he comes only after his run, or never. Until then the other one plays against computers for his points, or waits in last one standing. "Up to 12,400 COD" is for a full room, only the countdown says the real number.
- **Only assumed:** the second download below 5 s on a phone, a weak laptop with seven others in a fight, how long real matches last, the prize worked out within 5 s on the real chain (else "The check took too long, so this match has no prize"), a payment within a minute or two, how often a price rises by more than a fifth during a match.
- **Not run:** the real program, real browsers, the real chain. The money part ran on the copy of `hours` as it is today, and that is still being changed.
- **Firefox and Safari** are untested with Connection-Allowlist (`docs/PLUGINS.md:115`).
- Most new games will have one person online. The list of public lobbies, a link to friends and the big match at a fixed time are what fills a room.
