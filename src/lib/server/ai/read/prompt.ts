import { blankEconomy, type Terms } from '../../../rules'
import { KEPT_ACTIONS, type Moment, type Rule, type Without } from '../../../types'
import { earningsIn, TICKER, type Spoken } from './earn'
import { readSentence } from './index'
import { takeTime } from './times'
import { Clause, writtenOut } from './words'

// Rules that somebody wrote into the description of the game: "when you beat the boss you get 500
// coins". The AI that builds a game can never pay a coin, so such a sentence does nothing until it
// is a rule. The page offers it, and the creator decides. Card packs are left out: the AI builds
// those from the same words by itself, and a rule would offer the pack a second time.

/** As many as a game can have. What somebody wrote is never left out without a word. */
const MOST = 20
/** Every one is read in full, and a description can be long. */
const TRIES = 14
const LONGEST = 300
const BEGINS = /(?<![\p{L}\p{N}])(?:whenever|when|every ?time|each time|after (?:every|each|the)|every|each|if (?:you|u|they|somebody|someone|a player)|whoever|(?:any|every)(?:one|body) who|cuando|cada|quand|chaque|wenn|nach jedem|quando|sempre que)(?![\p{L}\p{N}])/giu

/** Whether a player gets something to keep. The AI cannot give that, whatever the description says. */
const gives = (r: Rule) => r.then.every((t) => t.do !== 'words') && r.then.some((t) => (KEPT_ACTIONS as readonly string[]).includes(t.do))

export interface PromptRead {
  /** Rules that can be offered, with the words they stand on and what had to be made smaller. */
  said: { rule: Rule; quote: string; notes: string[] }[]
  /** Moments that shall pay coins, but nobody said how many. */
  open: { moment: Moment; quote: string }[]
  /** Coins that players shall get, but it does not say what for. */
  unclear: string[]
  /** What could be meant for players and became none of these. */
  loose: Spoken[]
}

/** What was understood word for word, and what gives something to keep. The rest of a description is for the AI. */
export function readPrompt(prompt: string, moments: Moment[], without: readonly Without[] = []): PromptRead {
  const symbol = TICKER.exec(prompt)?.[1] ?? 'coins', earned = earningsIn(prompt, moments, { symbol, without })
  const found = new Map<string, PromptRead['said'][number]>(), put = (x: PromptRead['said'][number]) => found.set(JSON.stringify(x.rule.when), x)
  const coins = (r: Rule) => r.then.find((t) => t.do === 'coins')?.coins, same = (a: Rule, b: Rule) => JSON.stringify(a.when) === JSON.stringify(b.when)
  const wishes = earned.found.flatMap((e) => (e.rule ? [{ rule: e.rule, quote: e.quote, notes: e.notes }] : []))
  for (const w of sentencesIn(prompt, { symbol, economy: blankEconomy(), moments, without })) {
    const n = coins(w.rule), twin = n === undefined ? undefined : wishes.find((e) => coins(e.rule) === n && same(e.rule, w.rule))
    // What pays coins is decided by the reader that knows prices, losses and stories. This one knows what else was promised with them.
    if (twin) { twin.rule = { ...twin.rule, then: w.rule.then, ...(twin.rule.time ?? w.rule.time ? { time: twin.rule.time ?? w.rule.time } : {}) }; continue }
    if (n !== undefined) continue
    put(w)
  }
  // Coins come first. Everything else in a description is something the AI can build as well.
  const all = [...wishes.filter((w, i) => wishes.findIndex((o) => same(o.rule, w.rule)) === i), ...[...found.values()].filter((f) => !wishes.some((w) => same(w.rule, f.rule)))]
  return { said: all.slice(0, MOST), open: earned.found.flatMap((e) => (e.moment ? [{ moment: e.moment, quote: e.quote }] : [])).slice(0, MOST), unclear: earned.unclear, loose: earned.loose }
}

export const paysCoins = (r: Pick<Rule, 'then'>) => r.then.some((t) => t.do === 'coins')

/** The words that say who earns coins, for what is offered on the page. */
export const paidIn = (prompt: string, moments: Moment[], without: readonly Without[] = []): string[] => { const { said, open } = readPrompt(prompt, moments, without); return [...said.filter((s) => paysCoins(s.rule)), ...open].map((s) => s.quote) }

export const rulesInPrompt = (prompt: string, moments: Moment[], without: readonly Without[] = []): Rule[] => readPrompt(prompt, moments, without).said.map((s) => s.rule)

/** The same reader that reads one line in the rules step, sentence by sentence. */
function sentencesIn(prompt: string, terms: Terms) {
  const parts = prompt.split(/(?<=[.!?;])\s+|\n+/).flatMap((s) => {
    const starts = [...s.matchAll(BEGINS)].map((m) => m.index)
    // Up to where the next one begins, without the "and" in front of it.
    const cut = starts.map((from, i) => s.slice(from, starts[i + 1]).replace(/[\s,]+(?:and|but|y|et|und|e)?\s*$/i, ''))
    // The whole sentence too, for "give them 50 points when the boss is beaten".
    // "In the first hour after the launch, every boss gives ...": the time counts for what stands behind it, or too much would be promised.
    const timed = takeTime(Clause.of(writtenOut(s))), time = timed && 'time' in timed ? timed.time : undefined
    return [...(starts[0] === 0 && starts.length === 1 ? [] : [{ text: s, whole: true, time }]), ...cut.map((text) => ({ text, whole: false, time }))]
  }).map((p) => ({ ...p, text: p.text.trim() })).filter((p) => p.text.length > 9 && p.text.length <= LONGEST).slice(0, TRIES)

  const found = new Map<string, PromptRead['said'][number]>()
  for (const { text, whole, time } of parts) {
    const { rule: read, words, notes } = readSentence(text, terms), then = read?.then.filter((t) => t.do !== 'pack') ?? []
    if (!read || !then.length) continue
    const rule = { ...read, then, ...(read.time ?? time ? { time: read.time ?? time } : {}) }
    // "It is always night" is about the whole game, and no rule for the start of a run.
    if ((!words || (!whole && gives(rule))) && (rule.when.on !== 'start' || /start|begin/i.test(writtenOut(text)))) found.set(JSON.stringify(rule.when), { rule, quote: text, notes })
  }
  return [...found.values()]
}
