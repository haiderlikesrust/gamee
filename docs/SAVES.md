# Saved progress

A game can keep things for a player: levels that are open, stars, a world they built. The player comes back tomorrow and goes on. Scores, coins, items and tiers have nothing to do with it. They stand in the database of the site, and no game can write them.

## What a player sees

- **Continue** and **From the start (ranked)** on the title, as soon as something is saved that helps a run. Without that there is one button, as in every other game.
- A run that goes on from saved progress is on no board, in no contest and in no event, and rules pay nothing for it. The page says so before and after. A ranked run has the defaults of the game in it, for everybody the same.
- **Signed in:** it is kept with the wallet and is there on every device. **Signed out:** it is kept in this browser. Whoever signs in later takes it along, unless the wallet has progress of its own. That one stays.
- **Two tabs:** the one that saved last wins. The other one says "This game is open somewhere else too" and stops writing.
- **Start over** is a button of our page, not of the game. It works when a game breaks over what it has saved.
- **A save that breaks the game** locks nobody out: when the game fails while loading, or in the first 10 seconds of a run, it is loaded once more without the save, says so, and writes nothing in that visit. What is saved stays as it is.

## For a game

```js
// setup, once
save = ctx.save({ start: { level: 1 }, keep: { bestWave: 0 } })
```

`start` is whatever makes a run easier, longer or worth more. `keep` is the rest: records, looks, hints a player has seen. In a ranked run and in a room `start` has its defaults, whatever is saved. Values are changed in place, and the engine sends what is new at the end of a run, in a pause, when the window is hidden, and every 10 seconds. A second argument, `() => { ... }`, runs right before that, for something that costs time to put into words, such as a world of blocks: `world.pack()` and `world.unpack(text)`.

The engine (`games/engine/save.ts`) makes a save fit the defaults: a missing key, a wrong kind and an unknown name do no harm. How large a number is, it cannot know. A save lies in the hands of its player, so a game keeps what it reads inside its limits.

| Game | In `start` | In `keep` |
|---|---|---|
| puzzle | the tray reached, failed tries | stars |
| dash | goals and sets | best score, lesson seen |
| towers | | best wave, lesson seen |
| cards | | rivals beaten, lesson seen |
| blocks | | the world of "Build in peace". The ranked island is new in every run |
| fps, slasher, runner, racer, carball, football | nothing yet | |

## Where it lies

- `data/saves.db`, a file of its own beside the database of the money, so that a full disk or a lock here never touches a payment. One text of at most 32 KB for each wallet and game. Nobody reads or shows what is in it, and it goes back to nobody but the same wallet in the same game.
- `PUT` and `DELETE /api/games/[slug]/save` (`src/lib/server/saves.ts`). The wallet comes from the cookie and has to be the one of the session. `rev` is the number of a writing: whoever knows an older one than ours gets 409. The same text twice is fine, because an answer can get lost.
- The page side is `src/components/game/keeper.ts`: it writes the first change at once, then every 30 seconds at most, and once more when the page closes.
- **Limits:** 6 writes a minute for a wallet, 120 a minute and 200 new saves a day for an address, 60 saves of guests in one browser. Above 20 GB, or with less than 5 GB free, there are no new ones (507) and the games go on. What nobody touches for a year is deleted.
- **Copies:** `saves.db` is in every copy as long as it is small beside the free space of the disk (1% for an hourly copy, 5% for a daily one, any size by hand). A copy without it is a good copy. A restore puts it back only when the site has no healthy one: what players have saved since is newer than any copy, and nothing in it is worth a coin.
- **Forgetting a player:** `npm run forget -- <wallet>` deletes what all games have saved for a wallet. Coins, items and scores are the books and stay. Older copies still have it until they are gone.

## How a ranked run stays fair

- The engine reports `carried` when a run begins. `play.ts` ends such a run with `accepted = 0` and writes down no score, so no board, contest, event or rule ever counts it. A page that hides it gains nothing: a run that could win something is played again by our side, the tape says what was saved, and a run that was carried comes out as no score.
- A match with others gets no save and writes none.
- **A build** is read for it (`ai/wiring.ts`: one call, defaults written out, nothing in `keep` that sounds like a head start). The playtest opens it again with its own save, with one of the live version and with one that somebody has edited. That every advantage is in `start` cannot be proven, so the builder is asked after every test.

## Not possible

Accounts other than the wallet, a world that goes on while its player is away, a ranked run that begins with what was saved, and visiting the world of somebody else. The lock before a launch says so (`saves` in `ai/ask/can.ts`).
