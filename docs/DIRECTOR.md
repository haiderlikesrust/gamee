# The creator as director

A creator says what gets built, in which order, how carefully and for how much. All of it is optional. A game whose creator touches nothing has no plan stored, and is built exactly as before: the same steps, the same order, the same sums. `tests/director.test.ts` and `tests/plan-server.test.ts` hold that.

## What a creator has

| In the studio | What it does | Where |
| --- | --- | --- |
| One box | A sentence becomes a card, a lock, a test, a choice, or an answer why not. The page shows which, and the most it can cost, before anything is pressed | `hear()` in `src/lib/director.ts`, `understand()` in `src/components/direct/words.ts` |
| The plan | Steps and own cards in one order. Move, split, leave out, put back, stop, pause. Each has a sum, a way to work and an AI | `act()` in `director.ts` |
| Locks | What the AI must leave alone. Controls, colours, name, points, numbers and files are compared after every change and put back. Locks in words are only told to the AI, and the page says so | `src/lib/server/ai/order-part.ts` |
| Tests | Measured ones (time to start, points, runs that end, triangles) hold a version back once they have held. Those in words are looked at by the AI and never hold anything back | the same |
| Look first | A finished version waits for a yes. Without one it goes live after the time the creator chose | `src/lib/server/ai/tryouts.ts` |
| Versions | Play any of them, compare two, go back to one | `src/lib/server/ai/go-back.ts` |
| Diary | Everything that happened and what it cost. The newest change of the creator can be taken back | `src/lib/server/diary.ts` |

## Rules that hold everywhere

- **One function changes a plan.** `act(build, action, on)` runs in the page to show the result at once, and again on the server inside a transaction. The answer is a whole plan that `buildSchema` takes, or a problem with a sentence.
- **The money stays the money of the game.** A card is paid from what is there for building, like every step. `priceOf()` says what it needs, the job gets at most that, and what is not used stays. Nothing here can pay a wallet.
- **Careful work needs at least $2.** A card with less is done as usual (`careOf()`), and its row says so.
- **Nobody builds himself a win.** Every build is told that nothing may bring points, coins or a win that a player cannot see in the game or find by playing (`orderPart()`). A sentence that asks for such a thing gets no card. A version with a higher limit for points is news on the game page.
- **Repairs of a game that is broken never wait,** whatever the creator chose. Hours, a limit a day and "ask me first" count for small bugs only.
- **Players can see it.** Looking first, waiting for contests, pausing and going back are news on the game page. The words of cards that wait are private until the AI starts.

## A version that waits

A build that passed is kept in `data/games/<id>/try-<tryout>/` with a row in `tryouts`, and is no version yet. Its creator plays it from `/api/play/look/<ticket>/…`. The ticket is signed, belongs to one wallet and one try-out, and lasts an hour. There is no session, so no run, purchase or crash of it is written anywhere.

- Only one waits at a time, and nothing new is built until it has an answer.
- **Yes** or no answer in time: the worker publishes it (`tendTryouts()`, every 5 seconds). With "wait for the contest" it waits for the running one, once, and a day at most.
- **Send it back**: the AI goes on with these files, the remarks and what is left of the money of the card.
- **Throw it away**: the card stays on the plan as left out. The first own version cannot be thrown away, because everything is built on it.
- When a repair goes live in the meantime, its files are carried in and both are tested together. When both changed the same file, the AI brings them together for at most $0.50.

## Going back

The older files come back as a new version, after our test player has played them. It costs nothing. `versions.back_to` says which one it was. Steps and cards that the older version does not have are not in the game any more, so they stand on the plan as left out and are only built again when the creator puts them back.

It is refused with a reason: five changes of the live version in 24 hours, a version that crashed for players, rules that need something it lacks, things players bought that it does not know, and while the AI works.

## Tables

`tryouts` and `diary` are new. `jobs` got `card`, `care`, `maker` and `versions` got `card`, `maker`, `cost`, `back_to`. The plan itself is `settings.build`. Everything is added and nothing is changed, so an older release can run next to this one.

## Not built

Helpers with rights, own pictures, code by hand, and pointing at things in the game. `hear()` knows sentences about them and makes a card of them. `mayPay()`, `handFrom()` and the rest about code by hand in `director.ts` are written and tested but nothing uses them.
