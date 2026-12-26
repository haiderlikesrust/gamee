import { z } from 'zod'
import { byGoals, calmly, countedIn, fits, KNOWN, linesOf, missing, mostOf, nearest, oldWay, problemsOf, settle, TOGETHER, withOwnId, type KnownId, type ManifestMatch, type MatchDraft, type MatchFormat } from '../../match'
import { readMatch } from '../../match-words'
import { WAY_MOST, type RoomKind, type SaidPart, type TogetherSaid } from '../../rooms'
import { object } from './small-model'

// "Duo vs duo, best of 5" in a description, as a whole way to play that the page offers with a button. The words are read in
// match-words.ts, without a model and for free. Here it is held against what the game can do: what it cannot do is said, and
// what comes closest is offered in its place. A model that reads the description anyway fills in the same few fields for
// every other language. Like everything on that page, nothing goes in by itself.

type Said = Pick<TogetherSaid, 'parts' | 'not'>
export type FormatPart = Extract<SaidPart, { take: 'format' }>
const MOST = 5

/** What makes it more than "against each other, the last one wins", which the page asks anyway. */
const shapes = (d: MatchDraft) => Boolean(d.sides || d.rounds || d.beaten || d.ring || d.roles || d.friendlyFire || d.kit || d.goal?.is === 'first' || (d.people?.most ?? 0) > WAY_MOST)
/** Names that say nothing else than a kind of today, unless there are teams in it. */
const PLAIN: readonly string[] = ['race'] satisfies KnownId[]
const inTeams = (d: MatchDraft) => d.sides?.as === 'equal' || d.sides?.as === 'uneven'
const isPlain = (d: MatchDraft) => PLAIN.includes(d.known ?? '') && !inTeams(d)
const ROUNDS = /best|round|rund|beste|mejor|melhor|meilleur|manche|ronda|rodada/i, two = (d: MatchDraft) => d.sides?.as === 'equal' && d.sides.of === 1 && (d.sides.count ?? 2) === 2
/**
 * "Duel" only says two people. Best of three and the last one that stands are what a shooter makes of it, and a game that has
 * neither must not answer that it cannot do what nobody has asked for. null: nothing is left that this game does not do anyway.
 */
function duelIn(said: string, d: MatchDraft, has: ManifestMatch): MatchDraft | null {
  const rounds = ROUNDS.test(said)
  if (two(d) && !rounds && has.has.includes('turns')) return null
  if (d.known !== 'duel') return d
  const last = has.goals.some((g) => g.is === 'last'), goal = has.goals[0]!.is
  return { ...d, ...(!rounds && !has.has.includes('rounds') && { rounds: undefined }), ...(!last && { goal: goal === 'finish' ? { is: 'finish', counts: 'first' } : { is: 'most', of: 'points' }, known: undefined, name: 'Duel' }) }
}
/** "Survive together" in a game that has nights or a journey of its own, and no waves: that is its own way to play together, and nothing has to be shaped. */
const isOwn = (d: MatchDraft, has: ManifestMatch) => d.known === 'survival' && !d.rounds && has.goals.some((g) => g.is === 'game') && !has.goals.some((g) => g.is === 'waves')
/** What was left open is what the rest of the description says, or the usual thing behind a name everybody knows. It is only an offer, and all of it stands on the page. */
function filled(said: MatchDraft, has: ManifestMatch, kind?: RoomKind): MatchDraft {
  if (has.has.includes('goals')) {
    // Where a ball has to go into a goal, that is what wins, also behind "duel" or "2v2".
    const { goal, rounds, known, name, ...rest } = said, plain = known === 'duel' || known === 'tournament'
    return { ...rest, ...(name && { name: known === 'duel' && name === KNOWN.duel.name ? '1 v 1' : name }), ...(!plain && rounds && { rounds }), goal: goal && (goal.is === 'most' || goal.is === 'first') ? countedIn(goal, has) : { is: 'most', of: 'goals' }, ...(!said.sides && { sides: { as: 'equal', of: Math.min(2, has.side), count: 2 } }) }
  }
  if (said.time && (said.time.halves !== undefined || said.time.extra !== undefined)) { const { halves: _, extra: __, ...time } = said.time; said = { ...said, time } }
  if (said.goal && byGoals({ goal: said.goal })) said = { ...said, goal: countedIn(said.goal, has) }
  const d: MatchDraft = said.known === 'race' && inTeams(said) ? { ...said, known: undefined, name: 'Team race', goal: { is: 'finish', counts: 'all' } } : said
  const goal = d.goal ?? (d.sides?.as === 'together' ? undefined : kind === 'race' && has.goals.some((g) => g.is === 'finish') ? { is: 'finish' as const, counts: d.sides && d.sides.as !== 'each' ? 'all' as const : 'first' as const } : kind === 'fight' && !d.rounds && !d.ring && d.beaten?.then === 'back' && d.beaten.lives === undefined ? { is: 'most' as const, of: 'points' as const } : { is: has.goals.some((g) => g.is === 'last') ? 'last' as const : has.goals[0]!.is === 'finish' ? 'finish' as const : 'last' as const, counts: 'first' as const })
  const teams = d.known === 'team-deathmatch' || goal?.is === 'carry' || goal?.is === 'hold' || goal?.is === 'plant'
  return { ...d, ...(goal && { goal: goal.is === 'last' ? { is: 'last' } : goal as MatchFormat['goal'] }), ...(!d.sides && teams && { sides: { as: 'equal', of: Math.min(4, has.side), count: 2 } }) }
}

const duels = (has: ManifestMatch) => ({ said, draft }: { said: string; draft: MatchDraft }) => { const d = duelIn(said, draft, has); return d ? [{ said, draft: d }] : [] }

/** Drafts from words or from a model, as offers and as sentences about what is not possible. */
function offer(all: { said: string; draft: MatchDraft }[], has: ManifestMatch, kind?: RoomKind): Said {
  const out: Said = { parts: [], not: [] }, taken: MatchFormat[] = []
  const add = (said: string, f: MatchFormat, shown: string[], near: boolean) => {
    if (taken.length >= MOST || taken.some((t) => linesOf(t).join() === linesOf(f).join())) return
    const own = withOwnId(f, taken)
    taken.push(own); out.parts.push({ take: 'format', said, format: own, shown, ...(near && { near: true }) })
  }
  for (const { said, draft } of all) {
    const whole = filled(draft, has, kind)
    // "Two teams" says nothing about how big they are, so they are as big as the game can have them.
    const d = whole.sides?.as === 'equal' && whole.sides.of > has.side && !/\d ?(?:v|vs\.?|on|x) ?\d|\bof\b|duo|trio|squad|quad|versus|against/i.test(said) ? { ...whole, sides: { ...whole.sides, of: has.side } } : whole, first = settle(d, has.most)
    // Fewer may fit in when all play together. Whoever has named no number has not wished for more.
    const { format, shown } = !d.people && first.format.people.most > mostOf(first.format, has) ? settle(d, mostOf(first.format, has)) : first, open = missing(format, has)
    // What nobody has said is no wish. A game without a ring plays it without one.
    const given: MatchFormat = { ...format, ...(!d.ring && !has.has.includes('ring') && { ring: null }), ...(!d.fill && !has.has.includes('bots') && { fill: 0 }), ...(!d.beaten?.help && !has.has.includes('help') && { beaten: { ...format.beaten, help: false } }) }
    const own = d.beaten ? (open.length ? given : format) : calmly(open.length ? given : format, has), { can, says, instead } = fits(own, has)
    const told = shown.filter((s) => !(s.part === 'ring' && !own.ring) && !(s.part === 'fill' && !own.fill) && !(s.part === 'beaten' && !has.beaten.length)).map((s) => s.text)
    const odd = problemsOf(own)
    if (can === 'now' && !odd.length) { add(said, own, told, false); continue }
    if (!says.length) says.push(odd[0] ?? 'This game cannot be played like that.')
    if (says.length) out.not.push({ said, why: 'format', text: says.join(' ').slice(0, 300) })
    const close = instead ?? (odd.length ? nearest({ ...own, people: { least: 2, most: has.most } }, has) : null)
    if (close) add(said, close, [], true)
  }
  return out
}

/** Null when nothing in it shapes a match. kind: what the rest of the description says about winning. */
export function formatsSaid(text: string, has: ManifestMatch, kind?: RoomKind): Said | null {
  // "A tournament every friday" is an event. Going out round by round needs its own words.
  const all = readMatch(text).formats.filter(({ said, draft: d }) => shapes(d) && !isPlain(d) && !isOwn(d, has) && !(d.known === 'tournament' && !/knock|worst/i.test(said)))
    .flatMap(duels(has))
  return all.length ? offer(all, has, kind) : null
}

// ---- The same from a model ------------------------------------------------------------------------------------------------

/** What a model sends for each way to play it finds. Zero and an empty text: not said. */
export const matchesShape = z.array(z.object({
  words: z.string().max(300), known: z.string().max(24), sides: z.enum(['', 'each', 'equal', 'one-against-all', 'together']), side: z.number().int().min(0).max(24), count: z.number().int().min(0).max(24), people: z.number().int().min(0).max(1000),
  wins: z.enum(['', 'last', 'points', 'first', 'finish', 'flag', 'hold', 'bomb']), to: z.number().int().min(0).max(1000), best_of: z.number().int().min(0).max(15), lives: z.number().int().min(-1).max(20), ring: z.enum(['', 'yes', 'no']), minutes: z.number().int().min(0).max(15),
})).max(MOST)
export type RawMatch = z.infer<typeof matchesShape>[number]
const string = { type: 'string' }, integer = { type: 'integer' }
export const matchesFormat = { type: 'array', items: object({
  words: string, known: { type: 'string', enum: ['', ...Object.keys(KNOWN)] }, sides: { type: 'string', enum: ['', 'each', 'equal', 'one-against-all', 'together'] }, side: integer, count: integer, people: integer,
  wins: { type: 'string', enum: ['', 'last', 'points', 'first', 'finish', 'flag', 'hold', 'bomb'] }, to: integer, best_of: integer, lives: integer, ring: { type: 'string', enum: ['', 'yes', 'no'] }, minutes: integer,
}) }
export const matchesPrompt = `- matches: one entry for every way in which real people play against or with each other that the description names, like "duo vs duo, best of 5" or "solos and squads". None when it says nothing of the kind, and at most ${MOST}. words: their own words, copied exactly. known: the usual name when they use one, in any language. sides: "each" for everybody for himself, "equal" for sides of the same size with side people on each and count sides, "one-against-all", or "together" against the computer. people: the most in one match. wins: last one or side left, most points, first with to beaten rivals or points, first at the finish, bringing home a flag, holding a place, planting a bomb. best_of: rounds. lives: 1 when whoever is beaten is out, -1 when everybody always comes back. ring: a zone that closes. Send 0 or "" for everything they did not say, and never guess.`

/** Only what really stands in the description, and only when the words have not found it already. */
export function matchesFrom(raw: RawMatch[], text: string, has: ManifestMatch): Said {
  const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), there = bare(text)
  return offer(raw.filter((m) => bare(m.words).length > 2 && there.includes(bare(m.words))).map((m) => {
    const known = Object.hasOwn(KNOWN, m.known) ? m.known as KnownId : undefined, base: MatchDraft = known ? { ...KNOWN[known], known } : {}
    const of = Math.min(12, m.side), sides: MatchDraft['sides'] = m.sides === 'each' ? { as: 'each' } : m.sides === 'together' ? { as: 'together' } : m.sides === 'one-against-all' ? { as: 'uneven', sizes: [Math.max(1, Math.min(4, of || 1)), 0] } : m.sides === 'equal' && of > 0 ? { as: 'equal', of, ...(m.count >= 2 && { count: m.count }) } : undefined
    const goal = ({ last: { is: 'last' }, points: { is: 'most', of: 'points' }, first: { is: 'first', of: 'beaten', to: Math.max(1, m.to || 20) }, finish: { is: 'finish', counts: 'first' }, flag: { is: 'carry', times: Math.max(1, Math.min(20, m.to || 3)), from: 'others' }, hold: { is: 'hold', seconds: 90, places: 1, moves: false }, bomb: { is: 'plant', seconds: 40 } } as const)[m.wins as 'last']
    const draft: MatchDraft = {
      ...base, ...(sides && { sides }), ...(goal && !(sides?.as === 'together' && !TOGETHER.includes(goal.is as 'boss')) && { goal }), ...(m.people >= 2 && { people: { least: sides?.as === 'together' ? 1 : 2, most: Math.min(24, m.people) } }),
      ...(m.best_of > 1 && { rounds: { of: m.best_of | 1, win: 'best' as const, swap: false } }), ...(m.lives === 1 ? { beaten: { then: 'out' as const, help: base.beaten?.help ?? false } } : m.lives > 1 ? { beaten: { then: 'back' as const, lives: m.lives, after: 3, help: false } } : m.lives < 0 ? { beaten: { then: 'back' as const, after: 3, help: false } } : {}),
      ...(m.ring === 'yes' ? { ring: 'normal' as const } : m.ring === 'no' ? { ring: null } : {}), ...(m.minutes > 0 && { time: { minutes: m.minutes, up: 'best' as const } }),
    }
    return { said: m.words.trim(), draft }
  }).filter(({ draft }) => shapes(draft)).flatMap(duels(has)), has)
}
/** Without what the words have found already. A sentence is said back once. */
export function onlyNew(found: Said, words: Said | null): Said {
  const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), had = [...(words?.parts ?? []), ...(words?.not ?? [])].map((x) => bare(x.said))
  const fresh = (x: { said: string }) => !had.some((h) => h.includes(bare(x.said)) || bare(x.said).includes(h))
  return { parts: found.parts.filter(fresh), not: found.not.filter(fresh) }
}
/** Whether it is played against others, so that somebody can win it. */
export const isAgainst = (p: SaidPart) => p.take === 'format' && oldWay(p.format).way === 'versus'
