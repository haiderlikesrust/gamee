import { customAlphabet } from 'nanoid'
import { describeRule, describeWho, NOT_IN_GAME, ruleNotInGame, type Terms } from '../../../rules'
import { KEPT_ACTIONS, ruleSchema, type BuybackSaid, type Contest, type LaunchCup, type Rule, type Then, type When } from '../../../types'
import { earningsIn } from './earn'
import { elsewhere, IS_CONTEST, IS_EVENT, isUnpaid, unpaid } from './elsewhere'
import { held, ONCE_A_DAY, saysEvery, takeLimit, type Limit } from './often'
import { readThen } from './then'
import { inOrder, readContest, readLaunchEvent, takeEvery, takeOften, takeTime, without, type Clock } from './times'
import { isAgainst, isRun, readWhen, type WhenRead } from './when'
import { Clause, flat, NUM, PEOPLE, setOf, SMALL, toNumber, writtenOut } from './words'

// Turns one sentence of a creator into a rule. What it does not understand stays in
// the creator's own words, for the AI to build. It never guesses: a rule that does
// something else than what was said is worse than one that waits.

export interface RuleRead {
  /** Null when there is no rule in the text, or one that is not allowed. `problem` says why. */
  rule: Rule | null
  sentence: string | null
  /** A part is in the creator's own words, so the rule waits until the AI has built it. */
  words: boolean
  /** What was filled in or changed, in short sentences. */
  notes: string[]
  problem: string | null
  /** The problem is certain, so asking a model would only find a wrong rule. */
  settled?: true
  /** It was not a rule but one of these, and the page can offer it. */
  contest?: Contest
  event?: LaunchCup
  /** It says when coins are bought back, or how much money there is for it. */
  buyback?: BuybackSaid
}

export const newId = customAlphabet('abcdefghijkmnpqrstuvwxyz23456789', 8)

// ---- For whom -----------------------------------------------------------------------

const FOR = "(?:(?:but |and )?(?:only |just |solo |nur |seulement |apenas |so )*(?:for |to |para |a |pour |aux |fur |an )?(?:the |all |los |las |les |die |alle |os |as )?(?:players? (?:in|of|from|with) |members? of |holders? of |jugadores (?:de|con) |joueurs |spieler (?:in|mit) |jogadores (?:de|com) )?(?:the )?(?:tier |group |nivel |rang |grupo |groupe |gruppe )?)"
/** Takes the name of a tier or a group out of the sentence. The first tier is everybody. */
function takeWho(c: Clause, g: Terms): Rule['who'] {
  const who: Rule['who'] = {}
  const names = [...g.economy.tiers.slice(1).map((t) => ({ kind: 'tier' as const, id: t.id, name: t.name })), ...g.economy.groups.map((x) => ({ kind: 'group' as const, id: x.id, name: x.name }))]
  for (const n of names.sort((a, b) => b.name.length - a.name.length)) {
    if (who[n.kind]) continue
    const name = flat(n.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (c.take(`${FOR}${name}(?:s|es|n|en)?(?: (?:tier|group|players|holders|members))?(?: (?:and|or) (?:above|higher|up|better)| (?:y|o) superiores| et plus| und hoher| (?:ou|e) (?:superior|acima)|\\+)?(?: only)?`)) who[n.kind] = n.id
  }
  return who
}

// ---- Where "when" ends and "then" begins ----------------------------------------------

const MARK = "(?:whenever|when|if|once|as soon as|every ?time(?: that)?|each time(?: that)?|any ?time|after|upon|whoever|(?:any|every|some)(?:one|body) (?:who|that)|(?:to |for )?(?:all |the |those |any |each |every |a )*(?:players?|people|those|holders|user|users) (?:who|that)|(?:on |for )?the (?:very )?first time(?: that)?|(?:the )?first time|on|at|by|for(?= (?:the (?!next)|an? |every|each|any|\\d|\\w+ing ))|per|"
  + 'cada vez que|siempre que|cuando|si|en cuanto|despues de|tras|al|por(?= (?:cada|matar|vencer|derrotar|ganar))|quien(?:es)?|(?:a )?(?:todos )?los (?:jugadores )?que|el (?:jugador )?que|la primera vez que|'
  + "a chaque fois qu(?:e|')|chaque fois qu(?:e|')|quand|lorsqu(?:e|')|s'|des qu(?:e|')|apres(?: avoir)?|pour(?= chaque)|(?:a )?ceux qui|(?:a )?celui qui|(?:les|aux) joueurs qui|la premiere fois qu(?:e|')|"
  + 'immer wenn|jedes mal,? wenn|jedesmal,? wenn|beim ersten mal,? wenn|das erste mal,? wenn|wenn|falls|sobald|nach|beim|fur(?= jede)|wer|(?:alle |die )?spieler,? die|'
  + 'sempre que|toda vez que|quando|se|assim que|depois de|apos|ao|(?:por|para)(?= cada)|quem|(?:os )?jogadores que|(?:na |a )?primeira vez que)'
/** After these comes a whole sentence, so "when the boss" is not finished. */
const WITH_VERB = setOf('when whenever if once cuando si quand lorsqu wenn falls sobald quando se')
const AFTER = setOf('after despues tras apres nach depois apos')
const CHANCE = '\\d+ ?% (?:chance|probabilidad|de chance|wahrscheinlichkeit)|(?:a |by )?chance (?:to|of|for)|random(?:ly)?'
const FIRST = 'first time|primera vez|premiere fois|erste mal|ersten mal|primeira vez'
const EACH = 'every ?time|each time|any ?time|whenever|every|each(?! other)|per|cada|siempre|chaque|tous les|toutes les|immer|jede[nrsm]?|jedesmal|alle|sempre|toda vez'
const THEN = '(?:then|entonces|alors|dann|entao)'
/** Words that open the second half. */
const DOES = "(?:(?:they|he|she|it|you|we|i|players?|the player|everyone|everybody|the game|winners?|se|le|les|el jugador|el juego|on|il|elle|le joueur|le jeu|er|sie|es|man|der spieler|das spiel|ele|ela|o jogador|o jogo) )?(?:should |will |must |can |also |debe |soll |sollen |deve )?"
  + "(?:gives?|pays?(?: out)?(?= (?:\\d|an? |the player|the killer|them |him |her |you |everyone |half ))|brings?(?= (?:\\d|them |you ))|yields?|nets?(?= \\d)|gets?|receives?|awards?|grants?|earns?|gains?|adds?|rewards?|wins?|heals?|restores?|refills?|says?|shows?|tells?|displays?|announces?|makes?|turns?|changes?|switch(?:es)?|starts?|offers?|lets?|double[sd]?|triple[sd]?|is worth|are worth|unlocks?|spawns?|drops?|plays?|opens?|rips?|let|it|do|"
  + "da|dan|dar|dale|dales|darles|recibe[ns]?|obtiene[ns]?|gana[ns]?|regala|otorga|muestra|di|dice|haz|hace|cura|ofrece|empieza|que|"
  + "donne[rz]?|donnent|recoi(?:t|vent)|obtien(?:t|nent)|gagnen?t?|offre[rz]?|affiche[rz]?|dis|dit|fais|fait|soigne[rz]?|rends?|"
  + "gib|gibt|bekomm(?:t|en)|erhalt(?:en)?|krieg(?:t|en)|schenke?t?|zeigt?|sagt?|mach[te]?|lass|heilt?|wird|biete[t]?|"
  + "ganha[mr]?|recebe[mr]?|mostra|mostre|diz|diga|faz|faca|oferece[r]?|comeca|deixa|\\+)"

/** Not the one in 10,000. */
const COMMA = ',(?!\\d{3}(?!\\d))|;'
interface Split {
  when: Clause; then: Clause; mark: string
  /** How sure the place is without reading either side. 0 is just a gap between two words. */
  hint: number
  /** Only a cut here when what stands behind it is understood. */
  weak?: boolean
}
/** Every place where the sentence could be cut in two. */
function splits(c: Clause): Split[] {
  const out: Split[] = []
  const lead = /^[\s,.:-]*(?:(?:so|and|ok|okay|please|also|rule|i want(?: that)?|i d like(?: that)?|let s say|quiero que|je veux que|ich will dass|quero que)[\s,:]+)*/.exec(c.low.replace(/'/g, ' '))![0].length
  const re = (p: string) => new RegExp(`(?<![a-z0-9~'])(?:${p})(?![a-z0-9~])`, 'g')
  const start = re(MARK); start.lastIndex = lead
  const first = start.exec(c.low), opens = first?.index === lead ? first[0] : null
  const from = lead + (opens?.length ?? 0)
  const cut = (at: number, skip: number, hint: number, weak = false) => { if (at > from) out.push({ when: c.slice(from, at), then: c.slice(at + skip), hint, weak, mark: opens ?? '' }) }
  for (const m of c.low.matchAll(new RegExp(`${COMMA}|:|->|=>|=|\n| - `, 'g'))) cut(m.index, m[0].length, opens ? 3 : 2)
  for (const m of c.low.matchAll(re(THEN))) cut(m.index, m[0].length, 4)
  for (const m of c.low.matchAll(re(DOES))) cut(m.index, 0, 1)
  for (const m of c.low.matchAll(/[^ ~] +(?=[^ ])/g)) cut(m.index + 1, 0, 0)
  if (!opens) for (const m of c.low.matchAll(re(MARK))) if (m.index > lead) out.push({ then: c.slice(lead, m.index), when: c.slice(m.index + m[0].length), hint: 3, mark: m[0] })
  // "Jump on a critter for 20 points."
  if (!opens) for (const m of c.low.matchAll(re('for|por|pour|fur'))) cut(m.index, m[0].length, 2, true)
  return out
}

const LITTLE = setOf(PEOPLE, SMALL), NOTHING = setOf(PEOPLE, SMALL, 'again back over too')
/** "Beat the boss with one life": how it is done. "Reward them with one life" gives one. */
const WITH_LIVES = new RegExp(`(?<![a-z])(?:with|on) (?:only |just )?${NUM} (?:life|lives)(?![a-z])`), HANDS_OUT = /(?<![a-z])(?:reward|surpris|thank|bless|gift|honou?r)[a-z]*(?![a-z])/
/** Whether a cut where nothing marks it can be meant. said: what the first half is about. */
function fits(s: Split, said: string[]) {
  // "The boss arrives the boss | gets": what is named again belongs to the second half.
  if (new Set(said.map((w) => w.replace(/e?s$/, ''))).size < said.length) return false
  // "Beat the boss | with one life", "beat the boss with | one life".
  const before = s.when.low.trimEnd(), lives = WITH_LIVES.exec(`${before} ${s.then.low.trimStart()}`)
  if (lives && lives.index <= before.length + 1 && lives.index + lives[0].length > before.length && !HANDS_OUT.test(before)) return false
  // "The boss kills | you."
  if (isAgainst(new Clause(`${s.when.low.trimEnd()} ${s.then.low.trimStart()}`))) return false
  // With a comma in the sentence, a cut must not run past it, or leave only "a player" in front of it.
  if (new RegExp(COMMA).test(s.when.low)) return false
  const at = s.then.low.search(COMMA), between = at < 0 ? null : s.then.slice(0, at)
  return !between?.words().length || between.left(LITTLE).length > 0
}

// ---- All of it ------------------------------------------------------------------------

const HELP = 'Say when it happens and what players get, for example "when someone beats the boss, give them 500 points".'
const none = (problem: string): RuleRead => ({ rule: null, sentence: null, words: false, notes: [], problem })
const never = (problem: string): RuleRead => ({ ...none(problem), settled: true })
/** Long enough to tell an AI something, and not just a leftover "and". */
const worthwhile = (c: Clause, max: number) => { const t = c.text(); return t.length >= 4 && t.length <= max && /\p{L}{3}/u.test(t) }
/** The AI builds what is in words, and it can never touch money. */
const MONEY = 'sol|solana|usdc|usdt|dollars?|dolares|euros?|cash|real money|nfts?|airdrops?|treasury|tesoreria|tresorerie|schatzkammer|tesouro|burns?|buybacks?|\\$\\d+'
const isKept = (t: Then) => (KEPT_ACTIONS as readonly string[]).includes(t.do)

const BARE = /^(?:(?:you|u|they|he|she) )?(?:wins?|earns?|(?:gets?|is|are) paid) \d[\d.,]*k?[.!]?$/i

/** clock: when the coin was launched. Without it, times count from a launch that is still to come. */
export function readRule(asTyped: string, g: Terms, clock?: Clock): RuleRead {
  const first = readSentence(asTyped, g, clock)
  if ((first.settled && !isUnpaid(first.problem)) || (first.rule && (!first.words || first.rule.time))) return first
  // "50 coins a wave pls" has no two halves. The reader for descriptions knows how people write about earning.
  const c = Clause.of(writtenOut(asTyped.normalize('NFC').trim())), who = takeWho(c, g), { found } = earningsIn(c.raw, g.moments, { symbol: g.symbol, economy: g.economy, without: g.without })
  const [only] = found, rule = found.length === 1 ? only!.rule : null
  // "Finish the operation, win 500": the AI can pay nobody, so a bare number that is won means coins here as well.
  const [then, ...more] = first.rule?.then ?? []
  if (rule && !more.length && then?.do === 'words' && BARE.test(then.text) && JSON.stringify(rule.when) === JSON.stringify(first.rule!.when)) return finished({ ...rule, who }, g, only!.notes)
  // Everything they wrote has to be in it. "500 coins and a dancing cat" is more than the coins.
  if (only && new Clause(`${c.low.slice(0, only.at)} ${c.low.slice(only.end)}`).left(NOTHING).some((w) => !/^(?:pls|plz|please|lol|thx|thanks|ok|so|and|pays?|gives?)$/.test(w))) return first
  if (!rule || rule.time || (rule.when.on === 'words' && first.rule) || first.rule?.then.some((t) => t.do !== 'coins' && t.do !== 'words')) return first
  return finished({ ...rule, who }, g, only!.notes)
}

/** "He pays 5 coins" is the other way round than "a headshot pays 5 coins". Rules only ever give. */
const PAYS_IN = /(?<![a-z0-9])(?:you|we|they|he|she|i|players?|losers?|killers?|everyone|everybody|people|users?|holders?|whales?|must|has to|have to)(?: (?:who|that)(?: [a-z]+){1,4})?(?: (?:must|have to|has to|needs? to|should|will|then|also|each|all|both))* pays? (?:up |out |the (?:winners?|killers?|others?|pot) )?(?:only |just )?\d+(?! ?%)/

/** One sentence with a "when" and a "then". */
export function readSentence(asTyped: string, g: Terms, clock?: Clock): RuleRead {
  const text = writtenOut(asTyped.normalize('NFC').trim())
  const all = Clause.of(text)
  if (PAYS_IN.test(all.low)) return never('A rule can only give coins to players, never take them. What players pay for belongs in the shop, with a price.')
  const unnamed = all.copy()
  takeWho(unnamed, g)
  const place = elsewhere(unnamed, g)
  if (place && place !== IS_CONTEST && place !== IS_EVENT) return never(place)
  const event = readLaunchEvent(text), contest = event ? null : readContest(text)
  if (event) return { ...never(IS_EVENT), event }
  if (contest) return { ...never(IS_CONTEST), notes: contest.notes, contest: contest.contest }
  if (place) return never(place)

  const typed = all.low, time = takeTime(all, clock)
  if (time && 'problem' in time) return never(time.problem)
  const often = takeOften(all), notes = time?.note ? [time.note] : []
  const wall = often && all.take(`(?:and |but )?(?:at most |up to |max(?:imum)? )?${NUM} times (?:a|per) day(?: at most| max(?:imum)?)?`)
  const read = (c: Clause, limit: Limit | null) => {
    const r = understood(time ? inOrder(c) : c, text, g, limit, time?.time, [...notes])
    if (wall && r.rule && !(r.rule.then.some(isKept) && toNumber(wall[1]) >= 5)) r.notes.push(`A rule has one limit, so “${toNumber(wall[1])} times a day” is left out.`)
    return r
  }
  if (!often) {
    // "Every 30 minutes" is how often a player can get it, if the sentence says when. On its own it is a time in the game.
    const rest = all.copy(), every = takeEvery(rest), r = every && read(without(rest, typed), every)
    const said = r && !r.notes.includes(NOT_SAID)
    if (r?.rule && (said ? r.rule.when.on !== 'words' || new Clause(text).has(WHENEVER) : r.rule.then.some(isKept) || every!.per === 'hour')) return r
  }
  return read(without(all, typed), often)
}

const NOT_SAID = 'You did not say when, so it happens when a run starts.'
const WHENEVER = 'when|whenever|if|cuando|si|quand|lorsqu|wenn|falls|sobald|quando|se'

function understood(all: Clause, text: string, g: Terms, given: Limit | null, time: Rule['time'], notes: string[]): RuleRead {
  const limit = given ?? takeLimit(all, notes)
  const who = takeWho(all, g)

  const nameFor = (w: When | null) => { const label = w?.on === 'moment' ? w.key.replaceAll('-', ' ') : ''; return label ? label[0]!.toUpperCase() + label.slice(1, 24) : 'Winner' }
  const read = splits(all).map((s) => {
    const first = s.mark.split(' ')[0]!, when: WhenRead | null = AFTER.has(first) && isRun(s.when) ? { when: { on: 'end' }, once: true, complete: true } : readWhen(s.when, g), then = readThen(s.then, g, nameFor(when?.when ?? null))
    // "Double score for 10 seconds" does not start after 10 seconds, and "a trick for 20 points" not at 20 points.
    if (s.mark === 'for' && ((when?.when.on === 'seconds' && !s.when.has('\\w+ing')) || (!then && (!when || when.when.on === 'score')))) return { s, when, then, points: 0 }
    const said = s.when.left(LITTLE)
    // "Make | it rain": one word is no first half.
    if (s.hint === 1 && !when && !s.mark && said.length < 2) return { s, when, then, points: 0 }
    // A chance belongs to what happens, or it would get lost.
    if ((s.weak && !then) || (s.hint < 2 && !fits(s, said)) || (s.mark && s.when.has(CHANCE))) return { s, when, then, points: 0 }
    // "When the rage | starts": the first half still waits for its verb.
    if (s.hint === 1 && !then && when && !when.complete && WITH_VERB.has(first)) return { s, when, then, points: 0 }
    // A gap is only the right place when what stands in front of it was understood, and behind it too if nothing says "when".
    if (!s.hint && !(when && (then || (s.mark && when.complete)))) return { s, when, then, points: 0 }
    // The most words that make sense together. "When the boss dies they dance" is cut in front of "they".
    const more = s.hint ? 0 : (said.length - s.when.words().length / 100) / 100
    // A half in words has to come from a clear cut, or the sentence was probably not a rule.
    const sides = (when ? 10 : said.length && worthwhile(s.when, 200) ? 0 : -50) + (then ? 10 : s.then.left(NOTHING).length && worthwhile(s.then, 300) ? 0 : -50)
    return { s, when, then, points: sides + s.hint + more }
  }).filter((r) => r.points >= 3).sort((a, b) => b.points - a.points)
  const best = read[0]
  if (!best?.then && all.has(MONEY)) return never(`A rule can pay coins from the prize pot, for example "give them 500 ${g.symbol}". It can do nothing else with money.`)

  const coins = best && !best.then && unpaid(best.s.then, g)
  if (coins) return never(coins)

  let when: When, then: Then[], once = false, mark = ''
  if (best) {
    when = best.when?.when ?? { on: 'words', text: best.s.when.text() }
    then = best.then?.then ?? [{ do: 'words', text: best.s.then.text() }]
    once = best.when?.once ?? false
    mark = best.s.mark
    notes.push(...(best.then?.notes ?? []))
  } else {
    const only = readThen(all, g, 'Player')
    if (!only) return none(readWhen(all, g) ? 'Say what should happen then, for example "give them 500 points".' : new RegExp(`^\\s*(?:${MARK}|${EACH})(?![a-z0-9])`).test(all.low) ? 'Put a comma between when it happens and what happens then.' : HELP)
    when = { on: 'start' }
    then = only.then
    once = true
    notes.push(NOT_SAID, ...only.notes)
  }

  const kept = then.some(isKept), every = kept && saysEvery(text)
  let often: Limit = limit ?? (new Clause(text).has(FIRST) || (kept && then.every((t) => t.do === 'badge')) ? { times: 1, per: 'ever' }
    // As often as they said, or as close to it as the limits allow. After a launch the time is short, so it starts small.
    : kept ? (every && !time ? { times: 100, per: 'run' } : { times: 1, per: 'day' }) : { times: once ? 1 : new Clause(mark || text).has(EACH) || new Clause(text).has(EACH) ? 100 : 20, per: 'run' })
  if (kept) often = held(often, notes)
  if (every && time && !limit) notes.push(ONCE_A_DAY)
  if (time && (when.on === 'words' || then.some((t) => t.do === 'words'))) notes.push('The AI has to build this first, so its time may be over before it is in the game.')
  const rule = ruleSchema.safeParse({ id: newId(), when, who, then, limit: { ...often, times: Math.min(Math.max(1, Math.round(often.times)), 100) }, ...(time ? { time } : {}) })
  if (!rule.success) return none(`${rule.error.issues[0]!.message}.`)
  // It was understood, and this game has nothing it could change.
  const lack = ruleNotInGame(rule.data, g.without)
  return lack ? never(NOT_IN_GAME[lack]) : finished(rule.data, g, notes)
}

export const finished = (rule: Rule, g: Terms, notes: string[] = []): RuleRead => ({
  rule, sentence: describeRule(rule, g), notes: [...new Set(notes)], problem: null,
  words: rule.when.on === 'words' || rule.then.some((t) => t.do === 'words'),
})

/** For the prompt of a model. */
export const whoNames = (g: Terms) => [...g.economy.tiers.slice(1).map((t) => `tier ${t.id}: ${describeWho({ tier: t.id }, g)}`), ...g.economy.groups.map((x) => `group ${x.id}: ${x.name}`)]
