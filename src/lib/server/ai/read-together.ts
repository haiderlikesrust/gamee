import { blankEconomy, describeRule, type Terms } from '../../rules'
import { countsSchema, COUNTS, type Counts, type ManifestRoom } from '../../rooms'
import { contestSchema, KEPT_ACTIONS, launchCupSchema, type Rule } from '../../types'
import { readRule, type RuleRead } from './read'
import { IS_CONTEST } from './read/elsewhere'
import { TICKER } from './read/earn'
import type { PromptRead } from './read/prompt'
import { contestName, readContest, readLaunchEvent, type Clock } from './read/times'

// A step in front of the reader of rules. It takes out what a sentence says about other people ("when you win a match",
// "as a team", "alone") and hands on the rest. A win over people is never left to the code of a game: only the receipt of a
// match knows it. Nobody puts coins in, and nobody is paid for bringing others.
// Only used on a site with a program for matches. English so far; what it does not know reads as it did before.

const low = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’‘]/g, "'")
const W = (p: string, f = '') => new RegExp(`(?<![a-z0-9])(?:${p})(?![a-z0-9])`, f)
const OTHERS = "(?:other (?:players?|people)|(?:a |an )?(?:real|human|another|online|live|actual|other) (?:players?|drivers?|runners?|racers?|persons?|people|humans?|opponents?)|people|(?:a |the |your |my |our |their |some )?(?:friends?|buddy|buddies|mates?|opponents?|rivals? online)|some(?:body|one)(?: else)?|each other|strangers?|others?)"
const MATCH = '(?:match(?:es)?|1 ?v ?1|1 ?vs\\.? ?1|duels?|fights?|battles?|games?|races?|rounds?)'
const COINS = (g: Terms) => `(?:\\$?${g.symbol.toLowerCase()}|coins?|tokens?|sol)`

const STAKE = (g: Terms) => [
  '(?:bets?|betting|wagers?|wagering|gambl\\w+|antes?|double or nothing)', '(?:stakes?|staking) (?:\\w+ ){0,3}(?:\\d[\\d.,k]*|coins?|tokens?)', `(?:put|puts|throw|pay|pays|deposit|deposits|lock|locks)(?: in| up)? (?:\\w+ ){0,2}\\d[\\d,.k]* ?(?:${COINS(g)} )?(?:to (?:play|enter|join|start)|each|in|into|and (?:the )?winner)`,
  '(?:entry|entrance|join\\w*|buy.?in) (?:fee|price|cost)?s? ?(?:of |is |: ?)?\\d[\\d.,k]*', 'buy.?ins?', 'entry fees?', 'losers? (?:\\w+ )?(?:pays?|loses?|gives?)', `(?:takes?|wins?|gets?) (?:all )?(?:the |his |her |their )?(?:losers?|loser's|losers'|opponents?|opponent's|other (?:player|one|person)(?:'s)?|rivals?'?s?) (?:\\w+ )?${COINS(g)}`, `lose[sr]? (?:\\w+ ){0,2}${COINS(g)}`,
].join('|')
const INVITE = `(?:invit\\w*|refer(?:s|red|ral|rals|ring)?|recruit\\w*|bring(?:s|ing)?) (?:\\w+ ){0,2}(?:friends?|people|others?|players?|some(?:one|body)|mates?|buddy|buddies)|(?:friends?|some(?:one|body)|people) (?:you invit\\w+|joins?|join(?:ed)? (?:by|over|with|through) (?:\\w+ )?link)|referrals?`

const TEAM = "(?:only )?(?:as|in|with) (?:a |the |your |our |my |their )?(?:teams?|squad|group)|co-?op(?:erative(?:ly)?)?|together|team ?play"
const VERSUS = `(?:only )?(?:against|versus|vs\\.?) ${OTHERS}|1 ?v ?1s?|1 ?vs\\.? ?1|one on one|pvp|head to head|against each other`
const WITH = `(?:only )?(?:with|alongside) ${OTHERS}|online|multiplayer|in (?:a |the )?match(?:es)?(?= with)`
/** The computer is only there when nobody else is. */
const BOTS = '(?:against|versus|vs\\.?) (?:the |a |an )?(?:computer (?:drivers?|players?|opponents?)|computers?|cpu|bots?|machines?)'
const ALONE = `(?:only )?(?:alone|solo|single ?player|by (?:your|him|her|them|my)sel(?:f|ves)|on (?:your|their|his|her|my) own|without (?:others|other players|friends|anybody|anyone)|${BOTS})`

/** Somebody who can only be the winner of a match, without the word for it. */
const BARE = /^ ?(?:and |so |then )?(?:the |each |every )?(?:winners?|(?:sole |only |last )survivor|last (?:one |man |woman |person |player |human )?(?:standing|alive|left|surviving|to (?:survive|stand|be (?:alive|standing)))) (?:gets?|receives?|earns?|wins?|is given|are given) (.+)$/

const NUMBER: Record<string, number> = { two: 2, three: 3, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30 }
const SPAN = '(minutes?|mins?|hours?|days?|weeks?)'

/** A contest that only counts some runs, or players beaten. Null when the sentence is not about one, or says nothing of the kind. */
function contestWith(typed: string, s: string, said: (t: string) => Counts[] | null): Pick<RuleRead, 'contest' | 'event' | 'notes'> & { counts: Counts[] | null } | null {
  // "Once a day" says how often a rule counts, not how long a contest runs.
  const t = s.replace(W('(?:only )?(?:once|twice|(?:up to )?\\d+ times) (?:a|per|every|each|an) (?:run|day|hour|week|match)', 'g'), ' ')
  const named = W('contests?|tournaments?|championships?|leader ?boards?|cups?|league').test(t)
  const best = W('(?:the )?(?:best|top|strongest|highest|most)').test(t) || W('(?:the )?winning teams?').test(t)
  const beaten = W('most (?:wins|matches won|won matches|victories|games won|races won|match wins|players beaten|kills of (?:others|players))|wins the most|whoever wins most').test(t)
  const every = W(`(?:every|each|per|a|an|of the|this|the best of the|in the|in) (?:(\\d+|two|three|five|ten|fifteen|twenty|thirty|half an) ?)?${SPAN}`).exec(t), adverb = W('(hourly|daily|weekly)').exec(t)
  if (!named && !(best && (every || adverb)) && !beaten) return null
  const counts = beaten ? (['versus'] as Counts[]) : said(t)
  if (!counts) return null
  const more = { counts, ...(beaten ? { measure: 'beaten' as const } : {}) }
  const event = readLaunchEvent(typed)
  if (event) return { counts, notes: [], event: launchCupSchema.parse({ ...event, ...more }) }
  const step = every?.[1] === 'half an' ? 30 : every?.[1] ? NUMBER[every[1]] ?? Number(every[1]) : 1
  const unit = every?.[1] === 'half an' ? 'minute' : every ? (['minute', 'hour', 'day', 'week'] as const).find((u) => every[2]!.startsWith(u.slice(0, 3)))! : adverb ? { hourly: 'hour', daily: 'day', weekly: 'week' }[adverb[1]!]! : 'day'
  const n = W('(?:top|best) (\\d+|two|three|five|ten)').exec(t), winners = n ? NUMBER[n[1]!] ?? Number(n[1]) : W('winner takes (?:all|it all)|the best (?:player|team)|one winner').test(t) ? 1 : 3
  const share = /(\d+(?:\.\d+)?) ?(?:%|percent)/.exec(t)
  // The numbers go through the reader of contests, so a round is never shorter, bigger or fuller than it may be.
  const read = readContest(`every ${step} ${unit}s the best ${winners} players share ${share ? `${share[1]}% of the prize pot` : 'the prize pot'}`)
  if (!read) return null
  const contest = contestSchema.parse({ ...read.contest, ...more, name: beaten ? 'Most players beaten' : counts.join() === 'team' ? `Team: ${contestName(read.contest).toLowerCase()}` : contestName(read.contest) })
  return { counts, notes: [...(every || adverb ? [] : ['You did not say how often, so it is once a day.']), ...read.notes], contest }
}

/** rooms: how people can play this game together, from its manifest. */
export function readTogether(typed: string, g: Terms, rooms: readonly ManifestRoom[], clock?: Clock): RuleRead {
  const ways: Counts[] = ['alone', ...COUNTS.filter((c) => rooms.some((r) => r.way === c))]
  const race = rooms.some((r) => r.way === 'versus' && (r.as ?? 'race') === 'race')
  const s = ` ${low(typed)} `, no = (problem: string): RuleRead => ({ rule: null, sentence: null, words: false, notes: [], problem, settled: true })
  const ex = `give 200 ${g.symbol}`
  if (W(STAKE(g)).test(s)) return no(`Nobody puts coins in and nobody loses any. Prizes come from the prize pot.${ways.includes('versus') ? ` Try "when a match is won, ${ex}".` : ''}`)
  if (W(INVITE).test(s)) return no('Nobody gets anything for bringing other people. Reward what they do in the game instead.')

  const others = ways.filter((w) => w !== 'alone')
  /** Which kinds of play the words name. null when they say nothing. */
  const said = (t: string): Counts[] | null => {
    const vs = W(VERSUS).test(t), team = W(`${TEAM}|(?:winning |best |top |our |the )?teams?`).test(t), w = W(WITH).test(t), alone = W(ALONE).test(t)
    if (alone && !vs && !team && !w) return ['alone']
    if (alone) return null
    if (vs) return ['versus']
    if (team) return ['team']
    return w ? (others.length ? others : ['team']) : null
  }
  const off = (k: Counts[] | null) => k?.find((x) => !ways.includes(x))
  const missing = (k: Counts) => no(others.length === 0 ? 'This game is for one player, so nothing in it can count other people.'
    : k === 'versus' ? `In this game people play as a team, so nobody beats another player. Say what the team has to do, for example "when ${g.moments[0]?.label ?? 'a run ends'} as a team, ${ex}".`
      : `In this game people play against each other, so there is no team. Say "when a match is won, ${ex}" instead.`)

  // A game that nobody can play with others has a champion and a team of its own. Only a win over people is refused there.
  const c = others.length ? contestWith(typed, s, said) : null
  if (c) { const m = off(c.counts); return m ? missing(m) : { ...no(IS_CONTEST), notes: c.notes, ...(c.contest ? { contest: c.contest } : {}), ...(c.event ? { event: c.event } : {}) } }

  const beatsBot = W('computers?|cpu|bots?|boss(?:es)?|machine|rivals?|monsters?|enem(?:y|ies)').test(s)
  if (!beatsBot && others.length && W(`(?:\\d+|two|three|five|ten) (?:${MATCH} |wins? |times )?in a row|win(?:ning)? streak|(?:\\d+|two|three|four|five|ten) (?:wins|${MATCH})`).test(s) && W('w[io]n(?:s|ning)?').test(s)) return no('A rule cannot add up wins. Reward one win a day, or make a contest for the most players beaten.')

  // ---- A win against people -------------------------------------------------------
  const versusSaid = W(VERSUS).test(s), aloneSaid = W(ALONE).test(s)
  const winners = W('winners?').test(s) && (versusSaid || W(`${WITH}|match(?:es)?`).test(s))
  const noun = race ? '(?:match(?:es)?|1 ?v ?1|duels?|battles?)' : MATCH
  const WIN = `(?:(?:when|if|whenever|once|every time|each time|whoever|any(?:one|body) who|players? who|for|the player who) )*(?:(?:you|they|he|she|a player|the player|players|some(?:one|body)|anyone|people|we|i|your team) )?(?:have |has )?w[io]n(?:s|ning)? (?:(?:a|an|the|any|every|each|one|your|their) )?(?:\\w+ )?`
  const beats = `(?:(?:when|if|whenever|once|every time|each time|whoever|any(?:one|body) who|players? who|for) )*(?:(?:you|they|he|she|a player|the player|players|some(?:one|body)|anyone|we|i) )?(?:beats?|beating|defeats?|defeating|outplays?) ${OTHERS}(?: (?:in|at) (?:a |the )?${MATCH})?`
  const patterns = [
    `${WIN}${noun}(?: (?:${VERSUS}|${WITH}|as a team))?`, `(?:when |if |every time |each time )?(?:a |the |your |each |every |one )?(?:\\w+ )?${noun}(?: (?:${VERSUS}|${WITH}))? (?:is |are |gets |was )?won(?: (?:${VERSUS}|${WITH}))?`,
    beats, `(?:for )?(?:a |the |each |every )?(?:1 ?v ?1|pvp|duel|match|multiplayer|online) (?:wins?|victory|victories)`, '(?:the )?winning (?:team|side)', '(?:for )?(?:a |the |each |every )?(?:win|victory) (?:against|over|versus|vs\\.?) ' + OTHERS, '(?:for )?(?:a |the |each |every )?(?:win(?:ning|s)?|victory) in (?:a |the )?(?:pvp|multiplayer|online|1 ?v ?1)(?: ' + MATCH + ')?', `(?:come|comes|coming|be|finish|finishes) first (?:in|of) (?:a |an |the |any |every )?(?:online |multiplayer )?${MATCH}(?: (?:${VERSUS}|${WITH}))?`, `(?:(?:to|for) )?(?:the )?winners? of (?:a |the |each |every )?${noun}`, `(?:for )?(?:a |the |each |every )?win (?:${VERSUS})`, `(?:any(?:one|body) who |whoever |a player |you )?wins? (?:${VERSUS})`,
    ...(versusSaid ? [`${WIN}${MATCH} (?:${VERSUS})`, `(?:when |if )?(?:a |the )?${MATCH} (?:${VERSUS}) is won`] : []),
    ...(race && W(WITH).test(s) ? [`${WIN}races?(?: (?:${WITH}))?`] : []),
  ]
  const N3 = '(first|top|best) (three|two|3|2)', PLACE = `(?:(?:when|if|whenever|for|be|being|finish|finishes|finishing|the) )*(?:(?:you|they|a player|somebody|someone) )?(?:(?:is|are|finish|finishes|come|comes|place|places) )?(?:in |among |on )?(?:the )?${N3}(?: (?:places?|players?|finishers?|drivers?))?(?: (?:in|of|at) (?:a |an |the |each |every |any )?(?:online |multiplayer )?${MATCH})?(?: (?:${VERSUS}|${WITH}))?`
  const place = W(PLACE).exec(s), podium = g.moments.some((m) => m.key === 'podium')
  const human = versusSaid || W(WITH).test(s) || !race
  let when: Extract<Rule['when'], { on: 'won' }> | null = null, rest = s, swapped = false
  if (place && !aloneSaid && (others.length || versusSaid)) {
    if (human) { when = { on: 'won', first: /two|2/.test(place[2]!) ? 2 : 3 }; rest = s.replace(W(PLACE), ' when a run ends, ') }
    // Against the computer the game reports it by itself.
    else if (podium) { rest = s.replace(W(PLACE), ' when a player finishes in the top three, '); swapped = true }
  } else if (!aloneSaid && !(beatsBot && !versusSaid)) for (const p of patterns) if (W(p).test(s)) { when = { on: 'won', first: 1 }; rest = s.replace(W(p), ' when a run ends, '); break }

  // "When you win a race" in a game for one player is a moment of that game.
  if (when && !others.length && !versusSaid) return readRule(typed, g, clock)
  if (when && !ways.includes('versus')) return missing('versus')
  const winner = !when && !aloneSaid && ways.includes('versus') && winners ? /^ ?(?:when |if )?(?:the )?winners? (?:gets?|receives?|earns?|wins?|is given|are given) (.+?) (?:after|in|of|for|when) (?:a |an |the |every |each )?(?:\w+ )?(?:match|game|fight|duel|battle|race)(?:es|s)?(.*)$/.exec(s) : null
  if (winner) { when = { on: 'won', first: 1 }; rest = ` when a run ends, get ${winner[1]}${winner[2]}` }
  // "The winner gets 500" alone reads as something for the start of every run. Where people play against each other it can only be this.
  const bare = !when && !aloneSaid && !beatsBot && ways.includes('versus') ? BARE.exec(s) : null
  if (bare) { when = { on: 'won', first: 1 }; rest = ` when a run ends, get ${bare[1]}` }
  const counts = when ? null : others.length || versusSaid ? said(s) : null, m = off(counts)
  if (m) return missing(m)
  // Without the words for where, the rest is a sentence like any other.
  if (counts || when) rest = rest.replace(W(`(?:${VERSUS}|${WITH}|${TEAM}|${ALONE})`, 'g'), ' ').replace(/\b(?:our|the|your|a) team\b/g, 'a player')
  rest = rest.replace(/,\s*(?:and|then|they|you|it|he|she|,)\s+/g, ', ').replace(/,\s*(?:,|and)\s*/g, ', ').replace(/(^| )(?:pays?|hands? out|sends?|awards?) (?=(?:\w+ )?\d)/g, '$1give ').replace(/ (?:pays|gives|is worth|are worth) (?=\d)/g, ' gets ').replace(/\s+,/g, ',').replace(/\s+/g, ' ').trim()
  // "Give 200 for, when a run ends"
  rest = rest.replace(/ (?:for|to|if|when)?,? ?when a run ends,$/, ' when a run ends').replace(/^(.*\S) when a run ends, (once .*|only .*|up to .*|every .*|\d+ times .*)$/, '$1 when a run ends $2')
  if (!when && winners && ways.includes('versus')) return no(`Say it like this: "when a match is won, ${ex}".`)
  if (!counts && !when && !swapped) {
    const r = readRule(typed, g, clock)
    // A win or a bond between people is never left to the AI: the game would report it by itself.
    if (others.length && r.rule?.when.on === 'words' && r.rule.then.some((t) => ['coins', 'item', 'badge'].includes(t.do)) && !beatsBot && W('w[io]n(?:s|ning|ners?)?|beats?|beating|defeat\\w*|victor\\w*|invit\\w*').test(s)) return no(`Say it like this: "when a match is won, ${ex}".`)
    return r
  }
  const r = readRule(rest, g, clock)
  // Its words were taken apart here, so a model would only find a rule that forgot half of them.
  if (!r.rule) return { ...r, settled: true }
  const rule: Rule = { ...r.rule, ...(when ? { when } : {}), ...(counts && counts.length < ways.length ? { counts: countsSchema.parse(counts) } : {}) }
  // A rule keeps the words of its creator where the AI has to build something.
  return { ...r, rule, sentence: describeRule(rule, g), words: rule.when.on === 'words' || r.rule.then.some((t) => t.do === 'words'), settled: true }
}

/** What a description promises for a win over people: "The winner gets 500 coins." The page offers it next to the other rules, and the creator decides. */
export function winsInPrompt(prompt: string, { moments, without }: Pick<Terms, 'moments' | 'without'>, rooms: readonly ManifestRoom[]): { rule: Rule; quote: string }[] {
  if (!rooms.some((r) => r.way === 'versus')) return []
  const g: Terms = { symbol: TICKER.exec(prompt)?.[1] ?? 'coins', economy: blankEconomy(), moments, without }
  const found = new Map<string, { rule: Rule; quote: string }>()
  for (const s of prompt.split(/(?<=[.!?;])\s+|\n+/).map((x) => x.trim().replace(/[.!;]+$/, '')).filter((x) => x.length > 9 && x.length <= 300).slice(0, 14)) {
    const { rule, words } = readTogether(s, g, rooms)
    if (rule?.when.on === 'won' && !words && rule.then.some((t) => (KEPT_ACTIONS as readonly string[]).includes(t.do))) found.set(JSON.stringify(rule.when), { rule, quote: s })
  }
  return [...found.values()].slice(0, 2)
}

const coinsIn = (r: Rule) => r.then.find((t) => t.do === 'coins')?.coins
/**
 * What the other reader finds, without what is a win over people. It knows no other people, so it would offer the same coins
 * a second time, for something that a run alone can do too.
 */
export function besideWins(book: PromptRead, wins: { rule: Rule; quote: string }[]): PromptRead {
  if (!wins.length) return book
  const same = (quote: string) => wins.find((w) => w.quote.includes(quote) || quote.includes(w.quote))
  return {
    said: book.said.filter((s) => { const w = same(s.quote); return !w || (coinsIn(s.rule) !== undefined && coinsIn(s.rule) !== coinsIn(w.rule)) }),
    open: book.open, unclear: book.unclear.filter((s) => !same(s)), loose: book.loose.filter((l) => !same(l.words)),
  }
}
