# The questions before a launch

After the description, the AI says what it understood, asks what it still needs to know, and shows what will be built. All of it can be skipped, except what would make a coin for a game nobody can build: see "The lock".

## What happens on the page

1. The creator writes the description and leaves the field. `POST /api/ask` reads it.
2. One question at a time: two to four answers that belong to this idea, own words, or "You decide". For coins that button says "I set that later", because the AI never decides about money. Five questions at most, and two more that follow from an answer. None when the description says everything. Whoever presses Launch or Next without having seen them is shown them once, and the next press goes on.
3. The brief: the game in a few sentences, what comes with the first build, what comes later when trading has paid for it, what must never be in it, and what is not possible. Every line can be changed.
4. What the description and the answers say about coins stands under the brief as one list, "Coins for players" (`coinsOf` in `src/app/create/coin-lines.tsx`), and waits in step 3 as an offer. Every sentence is in it once. A contest that the description plainly asks for counts from the launch and the row says so. Any other can be added there with one press, because whoever launches from step 2 never sees step 3 (`contestsOf` finds it with the words that ask for it, `ask.offered`). When it is not quite what was asked for, the same row says how it differs. Words that nothing came from can be made a rule (see "The last net"). For the rest the row says that the next step has it. Rules about coins are never added by themselves, and the creator says how much. The words stay with the brief (`coins`), and the studio shows them as long as nobody can earn anything. The builder never reads them.

The browser keeps the conversation (`ploot:questions`). It belongs to the description and to the base game the creator chose, when they came from one. When either changes it is read again, and answers that still fit stay (`keepAnswers`). Once a base was chosen, the questions and the brief are about that kind of game, whatever kind the description names (`Start.chosen`). A line the creator had written over the old text is offered again (`strayEdits`).

## Two games in one description

"Karts with guns that shoot each other" is two of our games. `mixInWords` in `src/lib/server/ai/mix-read.ts` finds that in the words, for free, and says which one leads. Where the words are unclear and the small model is asked anyway, its answer can name a second game (`plans.second`). Nothing switches it on. Forbidden things, themes, enemies, names and comparisons are no half (`ruledOut`, `isAside`), and what somebody rules out is not taken from a model either (`deniedIn`). Weak words like "blocks" count only where the text joins two things, as in "football mixed with blocks". Rather one too few than one too many: a mix that is missed is built as a game of one kind, and its words still reach the AI. `tests/mix-read.test.ts` holds the texts that are a mix and the ones that must not be. Put a text there first when one was read wrongly.

- Under the game it starts from stands a line, "Racing game with parts of the shooter", with two buttons: the other one first, or only the first (`mix-line.tsx`). Whoever agrees presses nothing. The line also says when a pair has little room for the second one, or another look.
- What they press is `Draft.mix`. The server reads the words again (`mixFor`), and a press counts only for the pair that they speak of now.
- The questions leave room for both halves. One of ours asks how the two come together, unless the text says it. Which game is meant is never asked, and nothing else about the lock changes.
- The second game is kept in `games.second`. With "only the first" it is empty, and the brief says that those parts stay out, because the description still speaks of them.

## The lock

No coin starts with a promise that nobody can keep. `prepareLaunch` asks `checkLock` (`src/lib/server/ai/lock.ts`) before anything is written to the chain or signed. It works everything out again from the text and believes nothing the page says. The create page shows the same early: `POST /api/ask` uses the same code, so the same words get the same verdict on both sides (`openIn` in `src/lib/lock.ts`).

**What is read.** The description of the game, and the rest of the launch as well (`aboutOf` in `src/lib/lock.ts`): the name, the description buyers read, the wishes for the build steps and the rules in words, because the AI builds the last two. The rest is read by its words only, which costs nothing. A question says where the wish stands. One answer counts for all places. In a name only what is a clear promise counts ("PvP Arena", not "Jackpot Racer"). The page sends it as `about` with `POST /api/ask`. The news line is not read.

What is open is one of these. All are answered with 409, and with a sentence that names the wish:

| Code | When | How it is settled |
|---|---|---|
| `open_kind` | None of our games is of that kind, or it is not sure which one is meant | The creator picks the game it starts from, or waits. The brief notes both |
| `open_words` | The text does not say what the player does ("eeee e ee e") | One sentence more, or a pick |
| `open_wish` | A wish that stops a launch (below) has no answer | See the next list |
| `open_line` | A line of the brief, a change request, or a new wish or rule in the studio, asks for something impossible | Another line, or "I did not mean it that way" |

A wish is settled when the brief has an entry in `not` with `how`:

- `instead`: something possible takes its place, picked or in own words. Own words are read as well: "voice chat, but nicer" settles nothing.
- `you`: "You decide". The page says in one line what comes instead, before the launch.
- `out`: left out.
- `meant`: "I did not mean it that way". It counts for these words. Other words are a new question. This is the way out when our word lists are wrong.
- Or the words are not in the description any more.

An answer changes no text. So a promise about money that everybody reads (`promise` in `lock.ts`: the name and the description of the coin, news, names and lines of contests, events, items, badges and rules) is only settled when that text says something else, or with `meant`. The names and lines are read for promises about money and for nothing else. The same is read on every save after the launch (`checkPromises`), and the admin page lists for two weeks the coins whose creator said `meant` about such words.

Skipping settles nothing. The other questions can still be skipped. Next to the Launch button stands what is open, in one line, with a jump to it. The button is never grey: it leads to the question. Nothing the creator wrote is deleted, so they can come back when it is possible.

**With a model.** What a model read in the same text before counts too, and is not paid again. A text no model has read is read once at the launch, within the limits below. A model that is down opens nothing, because the words are read in any case, and it keeps nobody out, because every question has an answer.

**What stops a launch** stands in `LOCKS` in `ask/locks.ts`, for every entry of `can.ts`, with the reason. An entry without one does not compile.

| | Entries | Why |
|---|---|---|
| Another game | `together`, `price`, `people`, `chat` (voices, friends lists, clans), `write` (a text chat, there already where people play together), `saves`, `making`, `internet`, `platform`, `device`, `adult` | Without it, it is not the game that was asked for |
| A promise about money | `pot`, `entry`, `luck`, `first`, `self`, `holders`, `othermoney`, `invites` | People would buy or play for something that never comes |
| A note, stops nobody | `brands` (same game, own names; a console the game shall run on is no brand but the wish `platform`, see `consoles.ts`), `look` (same game, drawn in the way of its base), `paying` (possible, as a rule or a contest in the next step) | The AI replaces it, and the page says so |

**Earning coins that a rule can pay never stops a launch**, also when a model calls it impossible: `withLocks` gets the words that the rules on offer stand on (`paidIn`). This holds only while the wish asks for nothing beyond them, and only for promises about money. "30 coins a race" is no entry fee then, and "pay 30 coins a race" and "30 coins a race to enter" stay one (`isPaidOut`). The text for buyers, the rules in words and the lines players read are held to the same (`besideOf`).

**After the launch** the same holds in the studio. A new line that is impossible is not saved, and a change request for it is refused before it costs anything. A line from before the lock is put aside with its reason, and does not stop other changes. A new wish for a build step and a new rule in words are refused as well (`checkAdded`). "I mean something else, save it" sends the same again with `?meant=1`. What stood there before stays.

**When the words are wrong.** `can.ts` has the words that ask for something, `ask/more-words.ts` has more of them (`MORE`), other alphabets (`ABROAD`), and what only sounds like it (`FINE`: "broken slot machines", "2 players controlled by the computer"). A found word inside a `FINE` phrase does not count. `tests/lock-texts.ts` holds 205 texts that must be stopped and 192 honest ones that must not. Put a text there first when somebody was stopped or let through wrongly, then change the words. A wish in deliberately broken spelling ("mult1player") is only found by a model.

**It opens by itself.** `can: true` for an entry, or a new folder in `games/templates`, ends the refusal. Nothing else has to be changed. `tests/lock.test.ts`, `tests/lock-build.test.ts` and `tests/lock-attack.test.ts` hold both.

**What only some games can do** is asked with `canHere(id, made)` in `can.ts`, where `made` is the manifest of the game it starts from. Playing together is the only such entry. The launch, the page and the studio all ask there, so the lock opens for the kinds that can do it and stays shut for the others.

**"The winner gets the pot"** is the one promise about money with two answers. In a game people can play against each other the pot is not refused, it becomes a question with the answer "Whoever wins a match gets up to 5% of it" (`paidByMatch` in `ask/locks.ts`). The page puts that answer into the form with `withMatch` in `components/together/words.ts`: playing together on, the prize of a match, and the trading fees into that pot when nothing goes there yet. The server believes none of it. It reads `matches` in `aboutOf` from the economy that is launched, so the lock opens when a match really pays. In a game for one person the pot stays refused, with the prizes that game can pay instead.

**Whether one of our games fits** is decided by `missingKind` in `ask/kinds.ts`, for the lock and for the pages (`ours` in the answer of `POST /api/plan`). What a description says about coins does not count for its kind.

That the finished game itself runs is the other half: see "A game that runs, before anybody signs" in ARCHITECTURE.md.

## Where it is

| File | What |
|---|---|
| `src/lib/lock.ts` | What is open, and how it is settled. Used by the page and the server |
| `src/lib/server/ai/lock.ts` | The lock on the server: launch, studio, change request |
| `ask/locks.ts` | Which wishes stop a launch, why, and what is offered instead |
| `ask/kinds.ts` | Whether one of our games is the kind that was described, and which come closest |
| `src/lib/brief-shape.ts` | The shapes and limits of a brief |
| `src/lib/brief.ts` | The conversation, and how it becomes a brief. Used by the page and the server |
| `src/lib/server/ai/ask/can.ts` | **The one list of what this site can and cannot do**, with the sentence creators read, what the builder is told, and the words that ask for it |
| `ask/more-words.ts` | More words for the entries of can.ts, and phrases in which they mean something else |
| `ask/wishes.ts` | Cuts a description into wishes and finds what it says already |
| `ask/bank.ts` | Questions written by hand for all 25 kinds of games, and for any other |
| `ask/coins.ts` | Everything about coins. Never written by a model. Times in words are read by `read/times.ts`, the limits stand in `limits.ts` |
| `read/earn.ts`, `read/claims.ts` | What a description says about earning: by words, and the check of what a model has found |
| `ask/model.ts` | The one call to a model, and the checks of its answer |
| `ask/index.ts` | Puts them together, and keeps each answer (`asks`) |
| `src/lib/server/brief.ts` | Stores the brief (`briefs`), and what the studio shows |
| `src/lib/server/ai/brief-part.ts` | The brief in the prompts of the builder, and the check at the end of a build |
| `src/app/create/talk.tsx`, `use-talk.ts` | The questions and the brief on the create page |
| `src/app/create/kind.tsx` | The question which game comes closest |
| `src/app/g/[slug]/studio/brief.tsx` | The brief in the studio |

## What the finished game can be

The questions go with the manifest of the base, so a new base or a changed one needs nothing here except goals and maybe better answers.

- `look`: how it is drawn cannot be changed by the builder. A wish for another look ("realistic", "voxel") is named like everything that cannot be done (`look` in `can.ts`, words in `OTHER_LOOKS`), stands in no line of the brief, and the builder is told how far it may go. The question about the mood offers "Serious and realistic" only where the base has `"look": "real"` (`moodFor` in `ask/bank.ts`). A game that is live goes by its own manifest, not by its base.
- `without`: rules about what a game does not have are not offered from an answer either, and a model is told to leave it alone.
- `moments`: which of them are goals worth coins stands in `GOALS` in `ask/coins.ts`. A base without a line there gets the ones that sound rare.

`tests/ask-kinds.test.ts` holds the questions against the real games in `games/templates`: what is offered has to be there, and what an answer offers for step 3 has to be taken there. A new base has to be added to its list.

## Contests and events in minutes and hours

- The four answers about coins are the best of a day, the best of a week, a goal, or nobody. Minutes and hours are offered to those who write about them: "every 30 minutes the best 3 win", in the description or as their own answer, becomes that contest, and "an hour after the launch, a race for 30 minutes" an event (`Offer` in `brief.ts`).
- Whoever wants a prize that cannot be paid, and names a time shorter than a day, gets a contest of that length as the first answer.
- The description is read once for times (`timedInPrompt`). The plan offers what it finds on the line of the first hours in step 3, and what came from the questions is only shown when it does not stand there.
- Such a sentence is no line for the AI. It cannot build a contest.
- "5% of the pot" is a wish that can be done when a contest can pay it, and is only named when it is more than that. So a contest or an event with a time never keeps a coin from being launched (`canPay` in `read/times.ts`), whatever a model makes of it.
- What is possible, only not quite as written, stops nobody and is said: rounds of 5 minutes become 10, 30 winners an hour become 10, and "the best 3 share the pot" is a part of it (`heldToLimits`). `tests/lock-times.test.ts` holds all of it.
- "The best 3 players per hour" are winners. They do not play together.

## When the site learns something new

Set `can: true` in `can.ts`. The wish is not refused any more, the prompts change, and descriptions are read anew. A brief that had put the wish aside says "This can be built now" in the studio.

`together` is different: whether people can play a game together depends on the game. So its entry stays `can: false`, and `canHere()` asks the manifest (`rooms`) of the game it starts from, on a site with a program for matches. Where it says yes, nothing here calls the wish impossible, and nothing here asks about it: the page asks "Can people play it together?" itself and shows what it found in the words (`ai/plan-together.ts`). The words about other people stay out of the lines of the brief, because the switch decides, not a line. The builder is told "not possible" as long as the creator has not switched it on.

## Nothing is dropped silently

- Every wish has a number. The model must say for each what became of it, or its answer is refused.
- What stands in the list is found by words, without a model, in English, Spanish, French, German and Portuguese. "No multiplayer" is not a wish for multiplayer.
- A line about coins that cannot become a rule, a contest or an event is named as well, in the creator's own words ("coins for saving the cat"), with the same button as the last net below. Only what has no room there (more than `ASK_LIMITS.loose`) is a note. As a note of its own stands a fixed number of coins for the best player, because a contest pays a part of the prize pot. When the sentence says what to do and how many coins it pays, but the game has no such moment, it becomes a rule with a "when" in words, and the AI builds the moment. An event on a day of the calendar ("saturday 8pm") cannot be set before the launch, and the note says so. "No coins for second place" is about who earns: it is no line for the builder and does not make the whole game one without coins.
- **The last net, for coins.** Words about coins that no rule, contest, note or question came from are told back in one line: "Nobody earns anything for “10 coins a head” yet." One press makes a rule: the creator taps the moment, the amount and how often, and only the number in their own words is filled in. The other press says that nothing is meant, and the line is gone for good (`heard`). It is in `ask.loose` and comes from `leftOver()` in `read/earn.ts`. It says nothing about a price, a story or a payment that was denied, no launch waits for it, and `openIn()` does not know it. A thing that stands alone with an amount ("neon lights 900 coins") is taken for a price. Tested in `tests/earn-net.test.ts`.
- Bullets, numbers and headings are only the form of a description. What has no room as a line of its own (12 must, 8 never, minus one for every open question) stays in the text about the game.
- Two wishes that cannot both be true are a question (`clash`): by words "no enemies" and enemies, or easy and hard. A model may find others. Until it is answered neither is a line.
- When a line that must never be in names something that also stands in another line, the page says that it counts more.
- A brief that does not fit loses only the lines that do not (`fittingBrief`), and its form never stops a launch. What it asks for can, see "The lock".

## With and without a model

One call, only for a signed-in wallet: 8 an hour per wallet, 16 per address, 5 dollars a day for all small questions together (`small-model.ts`), and 3 cents at most for one description. Whoever is over a limit gets the questions written by hand, and no error. The same description on the same base is never paid twice. An answer that could not be used is not tried again for a day.

What a model writes is refused when it asks for names, prices or the base game, writes about earning, promises something from the list, names somebody else's work, or is longer than it may be. It is told once what is wrong. After that the bad part is left out.

**It also finds what the words miss about earning, and decides nothing.** The same call lists every sentence that pays players for playing (`earn`). `read/claims.ts` takes one only when the sentence stands in the description, the amount stands in that sentence as coins that somebody receives, and the moment is one of this game. How often is read from the words and never from the model. The moment that the model names counts only when the sentence speaks of the same thing and says what makes it harder ("without a scratch"). Otherwise, and when the game has no such moment, the creator's words stay. When the model leaves out a condition ("without damage"), there is no rule, and the sentence is told back. What the words are sure about always counts more. Without a model, or when it fails, the words alone decide.

**Cost, calculated and not measured:** about 3,100 tokens in and 1,300 out. At the price of `claude-haiku-5.5` on 2026-12-23 (0.10 and 0.50 dollars per million) that is **0.1 cents per creator**, and twice that when it has to answer again. With a model at 2 and 10 dollars it would be 1.9 cents. There is no price in the code: it is read from OpenRouter before each call. The brief needs no second call, because every answer brings its own line.

## What the builder does with it

- Every build step, every change request and every fix gets the brief as untrusted text: due now, already in, later, never.
- `finish` needs a checklist. A line that must be in counts when the note names a file that is there. What is missing is asked for once, and then noted down with the reason. It is due again in the next step.
- What must never be in keeps a build from going live. Its words are also looked for in new code. There is one exception: the starting game can be full of it, like a shooter for somebody who wants no guns. The first build and a change request may leave that for the next step when they say so, and the studio shows in which version it still is. What a build brings in itself never waits.
- What this site cannot do stands in the rules of the builder at every job, so it does not matter whether the words were found.
- The "never" text of the rulebook is part of it.

The painter of the cover gets the brief too, see "The brief and the cover" in ARCHITECTURE.md.

The builder checks itself here. The note has to name a real file, but nobody looks at whether the line is really built.
