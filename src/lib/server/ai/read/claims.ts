import { z } from 'zod'
import { blankEconomy, type Terms } from '../../../rules'
import { COIN_SUPPLY, type Moment, type Rule, type When, type Without } from '../../../types'
import { object } from '../small-model'
import { asCondition, canBeWhen, earningsIn, isReceived, noPayment, TICKER } from './earn'
import { verdictOn } from './frame'
import { newId } from './index'
import { ruleFrom } from './model'
import { concepts, couldMean, ideasOf } from './moments'
import { ACTING } from './pay'
import { held, limitsIn, saysEvery } from './often'
import { readContest, takeTime } from './times'
import { Clause, numbersIn, writtenOut } from './words'

// What a small model has read about earning in a description, checked word by word. It finds sentences that the
// words miss, and it decides nothing: the sentence has to stand in the description, the amount has to stand in the
// sentence, and how often and from when is read from the words again. What the words are sure about stays as it is.
// A condition that no moment of the game says stays in the creator's own words, for the AI to build.

const ON = ['moment', 'score', 'seconds', 'streak', 'end', 'words'] as const
const claimSchema = z.object({ quote: z.string().max(600), says_when: z.string().max(300), on: z.enum(ON).catch('words'), key: z.string().max(80), number: z.number(), coins: z.number() })
/** One that has another shape costs only itself. */
export const claimsShape = z.array(z.unknown()).max(40).catch([])
const text = { type: 'string' }, number = { type: 'number' }
export const claimsFormat = { type: 'array', items: object({ quote: text, says_when: text, on: { type: 'string', enum: [...ON] }, key: text, number, coins: number }) }

/** The part of a prompt about it. */
export const claimsPrompt = (moments: Moment[]) => `- earn: one entry for everything the description says players get coins for by playing, and an empty list when it says nothing. The creator decides about it later. Never add one yourself.
  - quote: the words it stands on, copied letter by letter, with the amount and with every condition.
  - says_when: only the words in the quote that say what has to be done, copied letter by letter.
  - on: "moment" when a moment below is exactly that, with its key, and number for every nth time, normally 1. "score" with number = points. "seconds" with number = how long the run has lasted, in seconds. "streak" with number = days in a row. "end" for every finished run. "words" for everything else, also when there is a condition that the moment does not say, like without damage, in under a minute or with one weapon.
  - coins: the number in the quote, and 0 when it says none.
  - Not in the list: prices, costs, losses, bets, coins that somebody has or finds in the story, card packs, and prizes for the best players or the first one.
  Moments (key: what happens):
${moments.filter((m) => !m.key.startsWith('rule-')).map((m) => `    ${m.key}: ${m.label}`).join('\n')}`

export interface Claimed {
  rule: Rule
  /** The words it stands on, for the page. */
  quote: string
  notes: string[]
}
export interface Claims { said: Claimed[]; open: Moment[]; /** Where a payment stands that could not be used, in the words of the creator. */ lost: string[] }

const MOST = 8
/** A condition that changes what has to be done. */
const CONDITION = /(?<![a-z])(?:(?:first|last) (?:\d+|few|two|three|four|five)|without|with|using|under|within|before|while|unless|only|except|no|not|never|until|from|against|during|at once|in a row|straight|perfect\w*|fast\w*|quick\w*|less than|more than|solo|alone|blindfold\w*|backwards|ohne|mit|sin|con|sans|avec|sem|com)(?![a-z])/g
const loose = (s: string) => s.trim().replace(/^[\s"'“”„‘’«»]+|[\s"'“”„‘’«».,;:!?]+$/g, '').split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/["'“”„‘’]/g, '["\'“”„‘’]')).join('\\s+')
/** Where it stands, also when the model changed a space or a capital. */
function find(all: string, part: string): { from: number; to: number } | null {
  const s = loose(part), m = s.length < 4 ? null : new RegExp(s, 'iu').exec(all)
  return m && { from: m.index, to: m.index + m[0].length }
}

export function checkClaims(raw: readonly unknown[], prompt: string, moments: Moment[], without: readonly Without[] = []): Claims {
  const out: Claims = { said: [], open: [], lost: [] }
  if (!raw.length) return out
  const symbol = TICKER.exec(prompt)?.[1] ?? 'coins', terms: Terms = { symbol, economy: blankEconomy(), moments, without }
  const all = writtenOut(prompt.normalize('NFC')), { low } = Clause.of(all), words = earningsIn(prompt, moments, { symbol, without })
  const coin = new RegExp(`(?<![a-z])(?:coins?|tokens?|monedas?|munzen?|pieces?|moedas?|jetons?|fichas?|${symbol.toLowerCase().replace(/[^a-z0-9]/g, '') || 'coins'})(?![a-z])|\\$[a-z]`)
  const unit = new RegExp(`^ ?(?:${coin.source})(?: coins?(?![a-z]))?`), whens = new Set<string>()

  for (const one of raw) {
    if (out.said.length >= MOST) break
    const claim = claimSchema.safeParse(one).data
    if (!claim) continue
    // Written out in the same way, so that every place is the same place for the words and for the model.
    const at = find(all, writtenOut(claim.quote.normalize('NFC')))
    if (!at || at.to - at.from > 400) continue
    const part = find(all.slice(at.from, at.to), writtenOut(claim.says_when.normalize('NFC')))
    if (!part) continue
    const quote = all.slice(at.from, at.to), when_ = { from: at.from + part.from, to: at.from + part.to }
    const sentence = { from: Math.max(0, ...['.', '!', '?', '\n', ';'].map((x) => all.lastIndexOf(x, at.from - 1) + 1)), to: at.to + (/[.!?\n;]/.exec(all.slice(at.to))?.index ?? all.length - at.to) }
    const context = low.slice(sentence.from, sentence.to)
    if (!coin.test(context) || noPayment(low.slice(at.from, at.to)) || readContest(all.slice(sentence.from, sentence.to))) continue

    const coins = claim.coins, amounts = numbersIn(low.slice(at.from, at.to)).filter((x) => x.n === coins).map((x) => ({ from: at.from + x.at, to: at.from + x.end }))
    const amount = amounts.toSorted((a, b) => gap(a, when_) - gap(b, when_))[0]
    if (coins && (!amount || !Number.isInteger(coins) || coins < 1 || coins >= COIN_SUPPLY / 10)) continue
    // The words say that this number is a price, a loss or a part of the story.
    if (coins && words.refused.some((r) => r.sure && r.coins === coins && r.at >= at.from - 2 && r.at < at.to)) continue
    // The condition stands next to the amount, and does not hold it.
    if (amount && amount.from >= when_.from && amount.to <= when_.to) { out.lost.push(quote); continue }
    // Without an amount it still has to say that somebody gets coins, and there must be none that the model kept quiet about.
    if (!coins && (words.refused.some((r) => r.at >= at.from - 2 && r.at < at.to) || new RegExp(`\\d ?\\$?(?:${coin.source})`).test(low.slice(at.from, at.to)) || !earnsSome(low, at, coin))) continue
    if (!coins && (!coin.test(low.slice(at.from, at.to)) || /(?<![a-z])(?:no|not|never|without|nobody|nothing|costs?|prices?|buy\w*|spend\w*|lose\w*|collect\w*)(?![a-z])/.test(low.slice(at.from, at.to)))) continue

    // Everything from the condition to the amount, and what is said right around it.
    const core = { from: Math.min(when_.from, amount?.from ?? when_.from), to: Math.max(when_.to, amount?.to ?? when_.to) }
    const pieces = low.slice(sentence.from, core.from).split(/[,:(]/), before = pieces.at(-2)?.trim() ?? ''
    // "Without rage, beat the golem": a condition can stand in front with a comma. A fight with crossbows is none.
    const head = `${/^(?:(?:and|but|so) )?(?:without|with|while|within|under|during|if|when|only|using|before|until|ohne|sin|sans|sem)(?![a-z])/.test(before) ? before : ''} ${pieces.at(-1) ?? ''}`, tail = low.slice(core.to, sentence.to).split(/,|(?<![a-z])and(?= \d)/)[0]!
    const often = new Clause(low.slice(core.from, sentence.to)), [limit] = limitsIn(often)
    const own = new Clause(low.slice(when_.from, when_.to)), exact = words.means(own.low)
    const label = claim.on === 'moment' ? moments.find((m) => m.key === claim.key) : undefined
    const spoken = `${head} ${low.slice(core.from, core.to)} ${tail}`
    // What stands around it and changes it. A moment that says it itself, like "without damage", takes it with it.
    const conditionsFor = (m: Moment | undefined) => { const known = wordsOf(m), ideas = m ? ideasOf(m) : null; return [...spoken.matchAll(CONDITION)].filter((x) => !(known.has(x[0].split(' ')[0]!) && (!/^(?:without|with|using|only|no|not)$/.test(x[0]) || !ideas || [...concepts(new Clause(spoken.slice(x.index).split(' ').slice(0, 4).join(' ')))].some((i) => ideas.has(i))))).map((x) => x[0]) }
    const conditions = conditionsFor(undefined)
    // Every number in it is the amount, how often, or what the model says it is.
    const rest_ = new Clause(spoken); limitsIn(rest_)
    const numbers = [...numbersIn(own.low), ...numbersIn(rest_.low).filter((x) => x.n !== coins)].every((x) => x.n === 1 || x.n === claim.number || x.n * 60 === claim.number || x.n * 3600 === claim.number)
    const plain = (m: Moment | undefined) => numbers && !conditionsFor(m).length
    const counted = claim.number <= 1 || numbersIn(own.low).some((x) => x.n === claim.number || (claim.on === 'seconds' && (x.n * 60 === claim.number || x.n * 3600 === claim.number)))
    // The words read the condition on their own, and find another moment: then they are right.
    const readable = concepts(own).size > 0
    const meant = exact?.on === 'moment' ? moments.find((m) => m.key === exact.key) : undefined
    const says: When | null = !readable ? null : exact && plain(meant) ? exact : null
    const base = { is_rule: true, tier: '', group: '', then: [{ do: 'coins', number: coins || 1, seconds: 0, text: '' }], limit: { times: 1, per: 'day' as const } }
    const made = says ? { ok: { when: says } } : plain(label) && counted && claim.on !== 'words' && (claim.on !== 'moment' || (label && isAbout(own.low, label))) ? ruleFrom({ ...base, when: { on: claim.on, key: claim.key, number: claim.number, words: '' } }, terms, newId()) : null
    const when: When | null = made && 'ok' in made && made.ok ? made.ok.when : coins && readable && conditions.every((x) => own.low.includes(x)) && canBeWhen(inWords(all.slice(when_.from, when_.to))) ? { on: 'words', text: inWords(all.slice(when_.from, when_.to)) } : null
    if (!when || when.on === 'buy' || when.on === 'pack' || when.on === 'start') { if (coins) out.lost.push(quote); continue }

    // What the words have found already stays as it is. A rule in words may become one with a moment, because then it works from the first run.
    const twin = words.found.find((f) => f.rule && coins && (f.rule.then[0] as { coins?: number }).coins === coins && f.at < at.to && f.end > at.from), id = JSON.stringify(when)
    if (twin && (twin.rule!.when.on !== 'words' || when.on === 'words')) continue
    // "A new gun is 500 coins" is a price. Only the words of the creator can say that somebody gets them.
    const sign = amount && unit.exec(low.slice(amount.to))
    if (coins && !twin && !(sign && isReceived(low, { at: amount!.from, end: amount!.to + sign[0].length }))) continue
    if (whens.has(id) || words.found.some((f) => f !== twin && (f.rule ? JSON.stringify(f.rule.when) === id : when.on === 'moment' && f.moment!.key === when.key))) continue
    if (!coins) {
      const moment = when.on === 'moment' && when.nth === 1 ? moments.find((m) => m.key === when.key) : undefined
      if (moment) { whens.add(id); out.open.push(moment) }
      continue
    }
    const time = takeTime(Clause.of(all.slice(sentence.from, sentence.to)))
    if (time && 'problem' in time) { out.lost.push(quote); continue }
    const notes: string[] = [], wish = limit && limit.limit !== 'every' ? limit.limit : limit || saysEvery(low.slice(core.from, core.to)) ? { times: 100, per: 'run' as const } : { times: 1, per: 'day' as const }
    const rule = ruleFrom({ ...base, when: { on: 'end', key: '', number: 1, words: '' } }, terms, newId())
    if (!('ok' in rule) || !rule.ok) continue
    whens.add(id)
    out.said.push({ rule: { ...rule.ok, when, limit: held(wish, notes), ...(time ? { time: time.time } : {}) }, quote: quote.replace(/\s+/g, ' ').trim(), notes: [...new Set([...notes, ...(limit?.note ? [limit.note] : [])])] })
  }
  return out
}

const wordsOf = (m: Moment | undefined) => new Set(m ? [m.label, m.key.replaceAll('-', ' '), ...(m.also ?? [])].join(' ').toLowerCase().match(/[a-z]+/g) : [])
/** A place, a second thing to do, or which one of them: "win a race in the rain", "rescue a penguin and carry it to the camp". */
const MORE = /(?<![a-z])(?:in|on|at|over|through|into|onto|behind|near|above|below|between|and|or|who|which|that|first|last|final|second|out of|instead)(?![a-z])/g
const LIGHT = /^(?:mak|do|did|get|got|put|bring|brought|go|goes|com|tak|took|giv|has|hav|can|manag|let|be|is|are|pull|stay|run)(?:e|es|s|ing|t?ting)?$/
/** What makes a moment harder than the plain one, and how somebody says it. "Send a horde to hell" is no wave without a scratch. */
const HARDER: [label: RegExp, said: RegExp][] = [
  [/(?<![a-z])without(?![a-z])/, /(?<![a-z])(?:without|no|not|never|dont|didnt|doesnt|zero|0|clean|flawless|perfect|untouched|unharmed|unhurt|nonstop|straight|row|chain|combo)(?![a-z])/],
  [/(?<![a-z])fully?(?![a-z])/, /(?<![a-z])(?:full|fully|max|maxed|100|top|health|hp|whole|complete|completely|without|no)(?![a-z])/],
  [/(?<![a-z])(?:last|final)(?![a-z])/, /(?<![a-z])(?:last|final|end)(?![a-z])/],
  [/(?<![a-z])first(?![a-z])/, /(?<![a-z])(?:first|1st|new)(?![a-z])/],
  [/^all(?![a-z])/, /(?<![a-z])(?:all|every|each|whole|entire|everything|complete|completely)(?![a-z])/],
  [/(?<![a-z])perfect(?![a-z])/, /(?<![a-z])(?:perfect|perfectly|flawless|clean|best)(?![a-z])/],
  [/(?<![a-z])(?:in a row|three|five|\d+)(?![a-z])/, /\d|(?<![a-z])(?:row|chain|combo|streak|straight|three|five|podium|several|many|dozen|twenty|ten|without)(?![a-z])/],
]
/** Whether the moment that a model picked is really what these words say. When in doubt the words of the creator stay, and the AI builds it from them. */
function isAbout(low: string, m: Moment): boolean {
  const said = new Clause(low), known = wordsOf(m), ideas = ideasOf(m)
  if (!couldMean(concepts(said), m)) return false
  if (HARDER.some(([label, by]) => label.test(m.label.toLowerCase()) && !by.test(low))) return false
  if ([...low.replace(/(?<![a-z])in (?:one|a|a single) (?:run|go|game|try)(?![a-z])/g, ' ').matchAll(MORE)].some((x) => !known.has(x[0].split(' ')[0]!))) return false
  // "Tame a wolf" is not to beat it.
  return (low.match(/[a-z]+/g) ?? []).filter((v) => ACTING.test(v) && !LIGHT.test(v)).every((v) => known.has(v) || [...concepts(new Clause(v))].some((i) => ideas.has(i) || (i === 'strike' && ideas.has('done'))))
}
/** "Players earn coins for ...", "coins for every ...": somebody gets them. */
const earnsSome = (low: string, at: { from: number; to: number }, coin: RegExp) => [...low.slice(at.from, at.to).matchAll(new RegExp(coin.source, 'g'))].some((m) => {
  const from = at.from + m.index, end = from + m[0].length, s = { from: Math.max(0, ...['.', '!', '?', '\n', ';'].map((x) => low.lastIndexOf(x, from - 1) + 1)), to: Math.min(...['.', '!', '?', '\n', ';'].map((x) => low.indexOf(x, end)).map((i) => (i < 0 ? low.length : i))) }
  return !verdictOn(low, { at: from, end }, s, s.from, { foes: [], self: new Set() }) && (isReceived(low, { at: from, end }) || /^ (?:for|per|when|if|every|each) /.test(low.slice(end)))
})
const gap = (a: { from: number; to: number }, b: { from: number; to: number }) => Math.max(a.from - b.to, b.from - a.to, 0)
const inWords = (s: string) => asCondition(s.trim().replace(/^(?:(?:when|whenever|if|every time|each time|once|as soon as|for|by|and)\s+)+/i, '')).slice(0, 200)
