import { customAlphabet } from 'nanoid'
import { describeRule, describeWho, type Terms } from '../../../rules'
import { KEPT_ACTIONS, ruleSchema, type Rule, type Then, type When } from '../../../types'
import { readThen } from './then'
import { readWhen } from './when'
import { Clause, flat, NUM, PEOPLE, setOf, SMALL, toNumber } from './words'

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
}

export const newId = customAlphabet('abcdefghijkmnpqrstuvwxyz23456789', 8)

// ---- How often --------------------------------------------------------------------

const DAY = '(?:day|dia|jour|tag)', RUN = '(?:run|game|match|round|race|try|partida|partie|runde|spiel|corrida|jogo|carrera)', LONG = '(?:week|month|hour|minute|year|semana|mes|hora|semaine|mois|heure|woche|monat|stunde)'
const ONLY = '(?:only |just |max(?:imum)? |at most |up to |no more than |nur |hochstens |maximal |bis zu |solo |maximo |como maximo |hasta |seulement |maximum |au plus |jusqu\'a |apenas |so |no maximo |ate )*'
const ONCE = '(once|one time|una vez|une fois|einmal|uma vez)', TWICE = '(twice|two times|dos veces|deux fois|zweimal|duas vezes)', MANY = `${NUM} (?:times|x|veces|fois|mal|vezes)`
const PER = '(?: (?:per|a|an|each|every|in a|al|a la|por|cada|par|chaque|pro|am|im|in der|jeden|ao|a cada|na))? '
const EVER = '(?:only|just) (?:once|one time)(?: ever)?|once ever|once and never again|once in total|one time only|(?:solo |una )?una (?:sola|unica) vez|solo una vez|une seule fois|seulement une fois|nur einmal|ein einziges mal|apenas uma vez|(?:so )?uma (?:unica|so) vez'
const DAILY = '(?:every|each) day|daily|todos los dias|cada dia|diario|diariamente|chaque jour|tous les jours|jeden tag|taglich|todos os dias|todo dia'

interface Limit { times: number; per: 'run' | 'day' | 'ever' }
/** Takes "once a day" and the like out of the sentence. */
function takeLimit(c: Clause, notes: string[]): Limit | null {
  for (const [unit, per] of [[DAY, 'day'], [RUN, 'run'], [LONG, null]] as const) {
    const once = c.take(`${ONLY}(?:${ONCE}|${TWICE}|${MANY})${PER}${unit}`)
    if (!once) continue
    if (per) return { times: once[1] ? 1 : once[2] ? 2 : toNumber(once[3]), per }
    notes.push('A rule can count per run, per day or for good. Pick what fits.')
    return null
  }
  if (c.take(EVER)) return { times: 1, per: 'ever' }
  // "Plays every day" is a streak, and "1000 points per run" is a limit.
  if (!c.has(`(?:play|plays|come|comes|log|logs|juega|joue|spielt|joga)\\w* (?:in |back )?(?:${DAILY})`) && !c.has(`(?:${DAILY}) (?:for|durante|pendant|por) `) && c.take(DAILY)) return { times: 1, per: 'day' }
  return c.take(`(?:per|por|par|pro) ${RUN}`) ? { times: 1, per: 'run' } : null
}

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
const FIRST = 'first time|primera vez|premiere fois|erste mal|ersten mal|primeira vez'
const EACH = 'every ?time|each time|any ?time|whenever|every|each(?! other)|per|cada|siempre|chaque|tous les|toutes les|immer|jede[nrsm]?|jedesmal|alle|sempre|toda vez'
const THEN = '(?:then|entonces|alors|dann|entao)'
/** Words that open the second half. */
const DOES = "(?:(?:they|he|she|it|you|we|i|players?|the player|everyone|everybody|the game|winners?|se|le|les|el jugador|el juego|on|il|elle|le joueur|le jeu|er|sie|es|man|der spieler|das spiel|ele|ela|o jogador|o jogo) )?(?:should |will |must |can |also |debe |soll |sollen |deve )?"
  + "(?:gives?|gets?|receives?|awards?|grants?|earns?|gains?|adds?|rewards?|wins?|heals?|restores?|refills?|says?|shows?|tells?|displays?|announces?|makes?|turns?|changes?|switch(?:es)?|starts?|offers?|lets?|double[sd]?|triple[sd]?|is worth|are worth|unlocks?|spawns?|drops?|plays?|opens?|rips?|let|it|do|"
  + "da|dan|dar|dale|dales|darles|recibe[ns]?|obtiene[ns]?|gana[ns]?|regala|otorga|muestra|di|dice|haz|hace|cura|ofrece|empieza|que|"
  + "donne[rz]?|donnent|recoi(?:t|vent)|obtien(?:t|nent)|gagnen?t?|offre[rz]?|affiche[rz]?|dis|dit|fais|fait|soigne[rz]?|rends?|"
  + "gib|gibt|bekomm(?:t|en)|erhalt(?:en)?|krieg(?:t|en)|schenke?t?|zeigt?|sagt?|mach[te]?|lass|heilt?|wird|biete[t]?|"
  + "ganha[mr]?|recebe[mr]?|mostra|mostre|diz|diga|faz|faca|oferece[r]?|comeca|deixa|\\+)"

interface Split {
  when: Clause; then: Clause; mark: string
  /** How sure the place is without reading either side. 0 is just a gap between two words. */
  hint: number
}
/** Every place where the sentence could be cut in two. */
function splits(c: Clause): Split[] {
  const out: Split[] = []
  const lead = /^[\s,.:-]*(?:(?:so|and|ok|okay|please|also|rule|i want(?: that)?|i d like(?: that)?|let s say|quiero que|je veux que|ich will dass|quero que)[\s,:]+)*/.exec(c.low.replace(/'/g, ' '))![0].length
  const re = (p: string) => new RegExp(`(?<![a-z0-9~'])(?:${p})(?![a-z0-9~])`, 'g')
  const start = re(MARK); start.lastIndex = lead
  const first = start.exec(c.low), opens = first?.index === lead ? first[0] : null
  const from = lead + (opens?.length ?? 0)
  const cut = (at: number, skip: number, hint: number) => { if (at > from) out.push({ when: c.slice(from, at), then: c.slice(at + skip), hint, mark: opens ?? '' }) }
  // Not the commas in 10,000.
  for (const m of c.low.matchAll(/(?:,(?!\d{3}(?!\d))|;|:|->|=>|=|\n| - )/g)) cut(m.index, m[0].length, opens ? 3 : 2)
  for (const m of c.low.matchAll(re(THEN))) cut(m.index, m[0].length, 4)
  for (const m of c.low.matchAll(re(DOES))) cut(m.index, 0, 1)
  for (const m of c.low.matchAll(/[^ ~] +(?=[^ ])/g)) cut(m.index + 1, 0, 0)
  if (!opens) for (const m of c.low.matchAll(re(MARK))) if (m.index > lead) out.push({ then: c.slice(lead, m.index), when: c.slice(m.index + m[0].length), hint: 3, mark: m[0] })
  return out
}

// ---- All of it ------------------------------------------------------------------------

const HELP = 'Say when it happens and what players get, for example "when someone beats the boss, give them 500 points".'
const none = (problem: string): RuleRead => ({ rule: null, sentence: null, words: false, notes: [], problem })
/** Long enough to tell an AI something, and not just a leftover "and". */
const worthwhile = (c: Clause, max: number) => { const t = c.text(); return t.length >= 4 && t.length <= max && /\p{L}{3}/u.test(t) }
const LITTLE = setOf(PEOPLE, SMALL)
/** The AI builds what is in words, and it can never touch money. */
const MONEY = 'sol|solana|usdc|usdt|dollars?|dolares|euros?|cash|real money|nfts?|airdrops?|treasury|tesoreria|tresorerie|schatzkammer|tesouro|burns?|buybacks?|\\$\\d+'
const isKept = (t: Then) => (KEPT_ACTIONS as readonly string[]).includes(t.do)

export function readRule(text: string, g: Terms): RuleRead {
  const all = Clause.of(text.normalize('NFC').trim())
  const notes: string[] = []
  const limit = takeLimit(all, notes)
  const who = takeWho(all, g)

  const nameFor = (w: When | null) => { const label = w?.on === 'moment' ? w.key.replaceAll('-', ' ') : ''; return label ? label[0]!.toUpperCase() + label.slice(1, 24) : 'Winner' }
  const read = splits(all).map((s) => {
    const when = readWhen(s.when, g), then = readThen(s.then, g, nameFor(when?.when ?? null))
    // "Double score for 10 seconds" does not start after 10 seconds.
    if (s.mark === 'for' && when?.when.on === 'seconds' && !s.when.has('\\w+ing')) return { s, when, then, points: 0 }
    // A gap is only the right place when what stands in front of it was understood, and behind it too if nothing says "when".
    if (!s.hint && !(when && (then || (s.mark && when.complete)))) return { s, when, then, points: 0 }
    // The most words that make sense together. "When the boss dies they dance" is cut in front of "they".
    const said = s.when.left(LITTLE).length, more = s.hint ? 0 : (said - s.when.words().length / 100) / 100
    // A half in words has to come from a clear cut, or the sentence was probably not a rule.
    const sides = (when ? 10 : worthwhile(s.when, 200) ? 0 : -50) + (then ? 10 : worthwhile(s.then, 300) ? 0 : -50)
    return { s, when, then, points: sides + s.hint + more }
  }).filter((r) => r.points >= 3).sort((a, b) => b.points - a.points)
  const best = read[0]
  if (!best?.then && all.has(MONEY)) return none(`A rule can pay coins from the prize pot, for example "give them 500 ${g.symbol}". It can do nothing else with money.`)

  let when: When, then: Then[], once = false, mark = ''
  if (best) {
    when = best.when?.when ?? { on: 'words', text: best.s.when.text() }
    then = best.then?.then ?? [{ do: 'words', text: best.s.then.text() }]
    once = best.when?.once ?? false
    mark = best.s.mark
    notes.push(...(best.then?.notes ?? []))
  } else {
    const only = readThen(all, g, 'Player')
    if (!only) return none(readWhen(all, g) ? 'Say what should happen then, for example "give them 500 points".' : new RegExp(`^\\s*(?:${MARK})(?![a-z0-9])`).test(all.low) ? 'Put a comma between when it happens and what happens then.' : HELP)
    when = { on: 'start' }
    then = only.then
    once = true
    notes.push('You did not say when, so it happens when a run starts.', ...only.notes)
  }

  const kept = then.some(isKept)
  let often: Limit = limit ?? (new Clause(text).has(FIRST) || (kept && then.every((t) => t.do === 'badge')) ? { times: 1, per: 'ever' }
    : kept ? { times: 1, per: 'day' } : { times: once ? 1 : new Clause(mark || text).has(EACH) || new Clause(text).has(EACH) ? 100 : 20, per: 'run' })
  if (kept && (often.per === 'run' || often.times > 5)) {
    often = { times: Math.min(often.per === 'run' && often.times === 1 ? 1 : often.times, 5), per: often.per === 'run' ? 'day' : often.per }
    notes.push('Coins, items and badges can be given 5 times a day at most.')
  }
  const rule = ruleSchema.safeParse({ id: newId(), when, who, then, limit: { times: Math.min(Math.max(1, Math.round(often.times)), 100), per: often.per } })
  if (!rule.success) return none(`${rule.error.issues[0]!.message}.`)
  return finished(rule.data, g, notes)
}

export const finished = (rule: Rule, g: Terms, notes: string[] = []): RuleRead => ({
  rule, sentence: describeRule(rule, g), notes: [...new Set(notes)], problem: null,
  words: rule.when.on === 'words' || rule.then.some((t) => t.do === 'words'),
})

/** For the prompt of a model. */
export const whoNames = (g: Terms) => [...g.economy.tiers.slice(1).map((t) => `tier ${t.id}: ${describeWho({ tier: t.id }, g)}`), ...g.economy.groups.map((x) => `group ${x.id}: ${x.name}`)]
