import { LEFT_OUT, stepFor, TOPICS, type Answer, type Ask, type Note, type Offer, type Question } from '../../../brief'
import { whereLine, wishText, type About, type Where, type Wish } from '../../../lock'
import { CAN, canHere, cannotIn, isMoney, type CanId, type Made, type MoneyId } from './can'
import { contest, PRIZES } from './coins'
import { paidIn } from '../read/prompt'
import { overlaps, saysNoMore, within } from './wishes'

// Which wishes keep a coin from being launched until their creator has settled them. can.ts says what cannot be done,
// this says what that means for a launch. An entry there without one here does not compile, so nobody forgets it.

interface Lock {
  /** game: without it, it is another game than the one that was asked for. money: a promise about money that nobody could keep. null: the AI puts something of its own there, and nobody has to say anything. */
  stops: 'game' | 'money' | null
  why: string
  /** What is asked, unless "What should happen instead?" fits. */
  ask?: string
  /** Possible things in its place, the most likely first: what stands on the button, and the line the AI gets. "Leave it out" is always there. */
  ways?: [text: string, line: string, offer?: Offer][]
}

const best = (every: 'day' | 'week', winners: number) => contest({ every }, winners)

export const LOCKS: { [K in CanId]: Lock & { stops: K extends MoneyId ? 'money' : 'game' | null } } = {
  // ---- Another game than the one they get
  together: {
    stops: 'game', why: 'Who is in the game decides what it is. A fight against friends is not a fight against the computer.', ask: 'Shall the computer play the others for now?',
    ways: [['Yes, against the computer', 'The player is up against opponents run by the computer.'], ['Yes, with helpers run by the computer', 'Helpers run by the computer are at the side of the player.'], ['No, the player is alone', 'The player is on their own.']],
  },
  price: {
    stops: 'game', why: 'A game that is built around the price has nothing to go by without it.', ask: 'What should it follow instead?',
    ways: [['How well the player does', 'What was meant to follow the coin follows how well the player does.'], ['The time in a run', 'What was meant to follow the coin changes with the time in a run.']],
  },
  people: {
    stops: 'game', why: 'Whoever wants to play as a certain person gets a game about somebody else.', ask: 'Who should take the part?',
    ways: [['Somebody invented', 'Somebody invented takes the part, with a name and a look of their own.'], ['An animal', 'An animal takes the part.']],
  },
  chat: {
    stops: 'game', why: 'People who meet and talk are the point of such a game.',
    ways: [['Characters in the game talk', 'Characters run by the computer talk to the player.']],
  },
  saves: {
    stops: 'game', why: 'A world that is still there tomorrow is another game than one that starts anew with every run.',
    ways: [['Every run is complete in itself', 'Every run starts fresh and is complete in itself.'], ['A best score to beat', 'Every run starts fresh, and the player tries to beat their best score.']],
  },
  making: {
    stops: 'game', why: 'Making levels for others is what the others are missing then.',
    ways: [['Players build in their own run', 'What the player builds counts in the same run and stays in it.']],
  },
  internet: {
    stops: 'game', why: 'A game about today has nothing to show without anything that comes in.',
    ways: [['It is made up in the game', 'What was meant to come from outside is invented and written into the game.'], ['Characters say what is written for them', 'Characters say lines that were written for them.']],
  },
  platform: {
    stops: 'game', why: 'Whoever waits for an app or a headset does not get one.', ask: 'Is a game in the browser fine?',
    ways: [['Yes, on computers and phones', 'It plays as well with a finger on a phone as with a keyboard.']],
  },
  device: {
    stops: 'game', why: 'How a game is played is the game, when it is played with the voice or on foot.', ask: 'How should it be played instead?',
    ways: [['With keys, mouse and touch', 'The player does everything with keys, the mouse or a finger.']],
  },
  adult: { stops: 'game', why: 'It is not built at all, so nothing can stand in for it.' },
  // ---- A promise about money
  pot: {
    stops: 'money', why: 'Players would play for a pot that nobody pays out.',
    ways: [['The best of every day win a part', '', best('day', 3)], ['The best of every week win a part', '', best('week', 3)]],
  },
  entry: { stops: 'money', why: 'It says that people can bet or have to pay, and nobody can.', ways: [['Everybody plays for free', '']] },
  luck: { stops: 'money', why: 'It promises coins for luck, which is gambling.', ways: [['Coins only for playing well', '']] },
  first: { stops: 'money', why: 'Nobody could ever win that prize.', ways: [['The best one of every day', '', best('day', 1)], ['The best one of every week', '', best('week', 1)]] },
  self: { stops: 'money', why: 'It promises the creator money from the treasury, which is never paid.' },
  holders: { stops: 'money', why: 'It promises pay for holding, which never comes.', ways: [['Holders get help in the game', '']] },
  othermoney: { stops: 'money', why: 'It promises SOL, NFTs or real money, and nobody sends any.', ways: [['They win the coin of this game', '']] },
  invites: { stops: 'money', why: 'It promises pay for bringing people, which never comes.' },
  // ---- Nobody has to say anything
  paying: { stops: null, why: 'It is possible, only not in the game itself. It becomes a rule or a contest in the next step.' },
  look: { stops: null, why: 'It is the same game to play, drawn in the way of the base. The sentence says so, and every launch would stop at the word "realistic" otherwise.' },
  brands: { stops: null, why: 'It stays the same kind of game with the same mood. Only the names and the characters are our own, and a note says so.' },
}

/** made: the game it starts from, because some games can do more than others. */
export const isStop = (id: string, made?: Made): id is CanId => Object.hasOwn(LOCKS, id) && LOCKS[id as CanId].stops !== null && !canHere(id as CanId, made)

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const once = (quotes: string[]) => quotes.filter((q, i) => quotes.findIndex((x) => same(x, q)) === i)

/** What a text asks for that has to be settled, by its words. */
export function wishesOf(text: string, line = false, made?: Made): Wish[] {
  const found = cannotIn(text, line).filter((f) => isStop(f.id, made))
  return [...new Set(found.map((f) => f.id))].map((id) => ({ id, says: CAN[id].says, quotes: once(found.filter((f) => f.id === id).map((f) => f.quote)).slice(0, 20) }))
}

/** A name is no sentence. "Jackpot Racer" promises no jackpot, and "PvP Arena" does say what people get. */
const NOT_IN_A_NAME: readonly string[] = ['luck', 'pot', 'first', 'price', 'people'] satisfies CanId[]
/** What one text beside the description asks for. "Earn 30 coins a race" is no entry fee there either. */
function besideOf(text: string, made?: Made): Wish[] {
  const wishes = wishesOf(text, false, made)
  return wishes.some((w) => w.id === 'entry') ? unpaid(wishes, paidIn(text, made?.moments ?? [], made?.without), text) : wishes
}
/** A promise about money in a line that everybody reads. A name counts for less. */
export const promisesIn = (text: string, name: boolean, made?: Made): Wish[] => besideOf(text, made).filter((w) => isMoney(w.id) && !(name && NOT_IN_A_NAME.includes(w.id)))
/** What the rest of a launch asks for, by its words: its name, the text buyers read, the wishes for the build steps and the rules in words. The names and lines in its rulebook are only read for promises about money. */
export function wishesAbout(about: About, made?: Made): Wish[] {
  const read = (where: Where, text: string) => (where === 'names' || where === 'lines' ? promisesIn(text, where === 'names', made) : besideOf(text, made).filter((w) => where !== 'name' || !NOT_IN_A_NAME.includes(w.id)))
  const found = (Object.keys(about) as Where[]).flatMap((where) => [about[where] ?? []].flat().flatMap((text) => read(where, text)).map((w) => ({ ...w, where })))
  return [...new Set(found.map((w) => w.id))].map((id) => {
    const mine = found.filter((w) => w.id === id), where = [...new Set(mine.map((w) => w.where))]
    return { id, says: CAN[id as CanId].says, quotes: once(mine.flatMap((w) => w.quotes)).slice(0, 20), where, ...(isMoney(id) && where.some((w) => w !== 'wishes' && w !== 'rules') && { promise: true as const }) }
  })
}
/** Both together. What the description of the game says already is not looked for anywhere else. */
function withAbout(wishes: Wish[], about: About | undefined, made?: Made): Wish[] {
  const more = (about ? wishesAbout(about, made) : []).filter((w) => !w.quotes.every((q) => wishes.some((x) => x.id === w.id && x.quotes.some((y) => same(q, y)))) || w.promise || w.where!.some((x) => x === 'name' || x === 'description'))
  return [...wishes.map((w) => { const m = more.find((x) => x.id === w.id); return m ? { ...w, quotes: once([...w.quotes, ...m.quotes]).slice(0, 20), where: m.where, both: true as const, ...(m.promise && { promise: m.promise }) } : w }), ...more.filter((m) => !wishes.some((w) => w.id === m.id))]
}

/** What the page offers as a rule can be done. "30 coins a race" is no entry fee when the reader knows that it is paid to players. "Pay 30 coins a race" stays one, and so does "30 coins a race to enter". */
export function isPaidOut(id: string, quote: string, paid: string[], text = ''): boolean {
  if (id !== 'entry' || A_FEE.test(quote) || !paid.some((p) => within(quote, p))) return false
  // The same words can stand there twice. One of them is enough for a fee.
  for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + 1)) if (A_FEE.test(text.slice(Math.max(0, at - 12), at)) || TO_GET_IN.test(text.slice(at + quote.length))) return false
  return true
}
/** What comes right behind it. "Entry is free" is a sentence of its own. */
const TO_GET_IN = /^[\s,:-]*(?:(?:just|only|for (?:you|them|everybody|everyone)|and (?:you|they|everybody|everyone)(?:'re| are)? in)\s+)?(?:to (?:enter|play|join|start|race|ride|get in|get into|take part|participate|compete|be in|try)(?![a-z])|(?:as|for) (?:an? |the )?(?:entry|entrance|fee|buy.?in|stake|bet|ante|ticket|ride|try|seat|spot)(?![a-z])|(?:that|this|which)(?:'?s| is) (?:the |an? )?(?:entry|entrance|fee|price|ticket|buy.?in)|(?:from|by) (?:every|each|all|any|the)\s+(?:\w+\s+)?(?:players?|racers?|people|person|one)(?![a-z]))/i
const A_FEE = /\b(?:pay|entry|entrance|enter|fees?|costs?|buy|bets?|stakes?|ante|ticket|spend|charge)\b/i

/** Without what is paid out. */
const unpaid = (wishes: Wish[], paid: string[], text: string) => wishes.flatMap((w) => { const quotes = w.quotes.filter((q) => !isPaidOut(w.id, q, paid, text)); return quotes.length ? [{ ...w, quotes }] : [] })

/** The same, with what a model found in it that the words did not. paid: words that a rule on the page stands on. A model that calls one of those impossible does not hold up a launch. */
function allWishes(prompt: string, asks: Ask[], made?: Made, paid: string[] = []): Wish[] {
  const mine = unpaid(wishesOf(prompt, false, made), paid, prompt)
  const told = asks.flatMap((a) => [...a.questions.flatMap((q) => (q.cannot ? [{ id: q.cannot, wish: q.quote ?? '' }] : [])), ...a.notes]).filter((n) => isStop(n.id, made) && n.wish.trim().length > 1 && !mine.some((w) => w.id === n.id) && !isPaidOut(n.id, n.wish, paid, prompt) && !(isMoney(n.id) && saysNoMore(n.wish, paid)))
  return [...mine, ...[...new Set(told.map((n) => n.id))].map((id) => ({ id, says: CAN[id as CanId].says, quotes: once(told.filter((n) => n.id === id).map((n) => n.wish)).slice(0, 20) }))]
}

const INSTEAD = 'What should happen instead?'
function questionFor(w: Wish): Question {
  const { ask, ways = [] } = LOCKS[w.id as CanId]
  const answers = ways.map(([text, line, offer], i): Answer => ({ id: `a${i + 1}`, text, line, offers: offer ? [offer] : [] }))
  return {
    id: `no-${w.id}`, topic: 'cannot', says: w.says, cannot: w.id, quote: wishText(w.quotes), ...(w.where && { where: whereLine(w) }), text: ways.length ? ask ?? INSTEAD : 'Can it be left out?',
    answers: [...answers, { id: LEFT_OUT, text: ways.length ? 'Leave it out' : 'Yes, leave it out', line: '', offers: [] }].slice(0, 4),
    ...(ways[0]?.[1] && { step: stepFor(ways[0][1]) }),
  }
}

const note = (w: Wish): Note => ({ wish: wishText(w.quotes), says: w.says, id: w.id })

/**
 * What was read in a description, with a question for every wish that has to be settled. One about who wins coins
 * settles every impossible prize at once. asks: everything a model has said about this text before. about: the rest of the launch. made: the game it starts from. paid: the words that the rules on offer stand on.
 */
export function withLocks(ask: Ask, prompt: string, { asks = [], about, made, paid }: { asks?: Ask[]; about?: About; made?: Made; paid?: string[] } = {}): Ask {
  const wishes = withAbout(allWishes(prompt, [ask, ...asks], made, paid), about, made)
  const by = new Map(wishes.map((w) => [w.id, w]))
  const coins = ask.questions.find((q) => q.topic === 'coins' && q.cannot && by.has(q.cannot))
  const prizes = coins ? wishes.filter((w) => w.id !== coins.cannot && (PRIZES as readonly string[]).includes(w.id)) : []
  const asked = new Set([...ask.questions.map((q) => q.cannot), ...prizes.map((w) => w.id)])
  const placed = (q: Question) => {
    const mine = [by.get(q.cannot!)!, ...(q === coins ? prizes : [])], where = [...new Set(mine.flatMap((w) => w.where ?? []))]
    return where.length ? { where: whereLine({ where, ...(mine.some((w) => w.both || !w.where) && { both: true }), ...(mine.some((w) => w.promise) && { promise: true }) }) } : {}
  }
  const all = [
    ...ask.questions.map((q): Question => (q.cannot && by.has(q.cannot) ? { ...q, quote: wishText(by.get(q.cannot)!.quotes), ...placed(q), ...(q === coins && prizes.length > 0 && { also: prizes.map(note) }) } : q)),
    ...wishes.filter((w) => !asked.has(w.id)).map(questionFor),
  ]
  const order = (q: Question) => (q.cannot ? TOPICS.indexOf(q.topic) : 100)
  // An entry fee that has a question already is not said back as well.
  const loose = ask.loose.filter((l) => !wishes.some((w) => isMoney(w.id) && w.quotes.some((q) => overlaps(q, l.words))))
  return { ...ask, wishes, loose, notes: ask.notes.filter((n) => !by.has(n.id)), questions: all.toSorted((a, b) => order(a) - order(b)) }
}
