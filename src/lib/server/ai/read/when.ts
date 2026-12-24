import type { Terms } from '../../../rules'
import type { When } from '../../../types'
import { PACK_IN_A_SENTENCE } from '../plan-packs'
import { concepts, hasVerb, momentFor } from './moments'
import { Clause, NTH, NUM, NUM_AT, PEOPLE, setOf, SMALL, toNth, toNumber } from './words'

// The first half of a rule: "someone beats the boss", "3 minutes", "5000 points".

const DAYS = '(?:days?|dias?|jours?|tagen?|tage)', ROW = '(?:in an? ?row|in row|straight|running|consecutively|back to back|seguidos|consecutivos|de seguido|de suite|d\'affilee|consecutifs|in folge|hintereinander|nacheinander|am stuck|em sequencia)'
const STREAK = [
  `${NUM} ${DAYS} ${ROW}`, `${NUM} (?:consecutive|straight) days`, `${NUM}[- ]days? (?:login )?streak`, `(?:streak|racha|serie|sequencia) (?:of|de|von) ${NUM} ${DAYS}`, `${NUM} ${DAYS} de racha`,
  `(?:every|each) day for ${NUM} days`, `daily for ${NUM} days`, `${NUM} aufeinanderfolgende tage`, `cada dia durante ${NUM} dias`,
]
const WEEK = `(?:every|each) day for (?:a|one) week|daily for (?:a|one) week|(?:a|one|1) week ${ROW}|toda la semana|une semaine ${ROW}`
const UNIT = '(seconds?|secs?|s|segundos?|secondes?|sekunden?|minutes?|mins?|min|minutos?|minuten?)'
const TIME = `${NUM_AT} ?${UNIT}`
export const secondsOf = (n: string | undefined, unit: string) => Math.round(toNumber(n) * (/^m/.test(unit) ? 60 : 1))
export { TIME }
const POINTS = '(?:points?|pts|puntos?|punkten?|pontos?)'
const A = '(?:(?:a|an|the|each|every|one|any|their|your|his|her|un|una|la|el|cada|une|le|chaque|der|die|das|den|jeder|jede|jedes|einer|eine|ein|eines|des|um|uma|o|de|d\'|du|da|do|del) ?)*'
const RUN = '(?:runs?|games?|match|matches|rounds?|partidas?|partida|juego|parties?|runden?|spiele?s?|jogos?|playing)'
const START = [
  `(?:very )?(?:start|starts|beginning|begins?|starting) (?:of |with )?${A}(?:new )?${RUN}`, `${A}(?:new )?${RUN} (?:has )?(?:just )?(?:starts?|started|begins?|began)`,
  `(?:empez\\w*|empiez\\w*|comenz\\w*|comienz\\w*|inici\\w*|inicio|principio) (?:de )?${A}${RUN}`, `${A}${RUN} (?:empieza|comienza|inicia|empiece|comience)`,
  `debut (?:de )?${A}${RUN}`, `${A}${RUN} (?:commence|demarre)`, `commence(?:nt|r)? ${A}${RUN}`, `(?:beginn|anfang|start) ${A}${RUN}`, `${A}${RUN} (?:startet|beginnt|anfangt|losgeht)`,
  `(?:inicio|comeco|comec\\w*) (?:d[aeo] )?${A}${RUN}`, `${A}${RUN} (?:comeca|inicia|comecar)`,
]
const BARE_START = '(?:the )?(?:very )?(?:start|beginning)|al (?:empezar|comenzar|inicio|principio)|au debut|zu beginn|am anfang|zum start|no (?:inicio|comeco)|ao comecar|spawns?|spawning'
const END = [
  'game over', `end of ${A}${RUN}`, `${A}${RUN} (?:has )?(?:ends?|ended|is over|is done|finishes|finished|is finished)`, `(?:finish(?:es|ed|ing)?|ends?|ending|completes?|completing) ${A}${RUN}`,
  `${A}${RUN} (?:that )?(?:you|they|players?|someone) (?:finish|end|complete)(?:es|s)?`, `(?:final|fin|terminar|termina|acabar|acaba) (?:de )?${A}(?:partidas?|juego)`, `${A}(?:partida|juego) (?:termina|acaba|se acaba)`, `fin (?:de )?${A}partie`, `${A}partie (?:se termine|est finie|est terminee|finit)`, `(?:termine|finit|finir|terminer) ${A}partie`,
  `ende ${A}${RUN}`, `${A}${RUN} (?:endet|vorbei|zu ende)`, 'spielende', `(?:beendet|beenden) ${A}(?:runde|spiel)|${A}(?:runde|spiel) beendet`, `(?:fim|final) (?:d[aeo] )?${A}(?:partida|jogo)`, `${A}(?:partida|jogo) (?:termina|acaba)`,
]
/** "After the run", when all that is left is the run itself. */
export const isRun = (c: Clause) => { const s = c.copy(); return !!s.take(`${A}${RUN}`) && !s.left(NOISE).length }
const BUY = '(?:buys?|bought|buying|purchas(?:e|es|ed|ing)|compr(?:a|as|an|ar|e|es|en|am|ou)|achet\\w*|kauf(?:t|st|en)|gekauft)'
const SOMETHING = `(?:something|anything|(?:an|any) items?|algo|cualquier cosa|un objeto|quelque chose|un objet|etwas|irgendetwas|alguma coisa|qualquer coisa|um item)(?: (?:in|from|en|de|dans|du|im|na|da) (?:the |la |le |el |o |a )?(?:shop|store|tienda|boutique|magasin|shop|laden|loja))?|(?:in|from|at) the (?:shop|store)|en la tienda|dans la boutique|im (?:shop|laden)|na loja`

const NOISE = setOf(PEOPLE, SMALL, 'time times first after when if once')
/** Verbs that go with a time, a score or a number of days, and say nothing more. */
const REACHES = setOf(PEOPLE, SMALL, 'survive survives survived surviving last lasts lasted stay stays stayed staying lived living still alive hold holds out play plays played playing keep keeps going live lives after reach reaches reached reaching score scores scored scoring get gets hit hits pass passes make makes earn earns over above more than least past total come comes back return returns log logs run game '
  + 'sobrevive sobrevives sobrevivir sobreviva aguanta aguantas dura juega juegas jugar jugando llega llegas llegar llegue alcanzas alcanza alcanzar supera superar consigue hace mas despues tras vuelve partida survit survis survivre tient tiens joues joue jouer jouent atteint atteindre depasse depasser fait plus apres revient marque uberlebt uberlebst uberleben erreichst spielst schaffst machst spielt spielen gespielt nach erreicht erreichen uber mehr als schafft macht durchhalt sobreviver joga jogar chega chegar atinge atingir passa passar faz mais depois volta')
/** What playing is called in one kind of game or another. Only next to days, because in a run each of these is a moment. */
const PLAYS = new Set([...REACHES, ...setOf('race races raced racing drive drives drove driving ride rides riding fight fights fought fighting battle battles shoot shoots shooting fly flies flying jump jumps climb climbs farm farms build builds golf dance dances show shows up solve solves solving puzzle puzzles do does wins win')])
const BUYING = setOf(PEOPLE, SMALL, 'new')

export interface WhenRead {
  when: When
  /** "10 headshots" or "the first boss", which happens once. "Every 10 headshots" comes again and again. */
  once: boolean
  /** Says what happens. "The boss" alone could go on: "the boss is angry". */
  complete: boolean
}

/** Reads what starts a rule, or null when a word is left that nobody understood. */
export function readWhen(c: Clause, g: Terms): WhenRead | null {
  const ok = (when: When, rest: Clause, ignore: ReadonlySet<string>): WhenRead | null => (rest.left(ignore).length ? null : { when, once: true, complete: true })

  for (const pattern of [...STREAK, WEEK]) {
    const s = c.copy(), m = s.take(pattern)
    if (!m) continue
    const days = pattern === WEEK ? 7 : toNumber(m[1])
    return days >= 2 && days <= 60 ? ok({ on: 'streak', days }, s, PLAYS) : null
  }

  const far = readDistance(c, g)
  if (far) return far

  const score = c.copy()
  const p = score.take(`${NUM} (?:or more |mas |ou plus |oder mehr )?${POINTS}`) ?? score.take(`(?:score|puntuacion|punktzahl|pontuacao) (?:of |de |von |over |above |hits |reaches |passes |is |goes over |erreicht )*${NUM}`) ?? score.take(`scores? ${NUM}`) ?? score.take(`${NUM} score`)
  if (p) { const points = Math.round(toNumber(p[1])); return points >= 1 && points <= 1e9 ? ok({ on: 'score', points }, score, REACHES) : null }

  const time = c.copy(), t = time.take(TIME)
  if (t) { const seconds = secondsOf(t[1], t[2]!); return seconds >= 5 && seconds <= 3600 ? ok({ on: 'seconds', seconds }, time, REACHES) : null }

  // "Finish the game" is the end of a run, unless the game has a word of its own for that.
  const own = isAgainst(c) || !/\b(?:game|run|thing)\b/.test(c.low) ? null : momentFor(concepts(c), g.moments, true)
  if (own) return { when: { on: 'moment', key: own, nth: 1 }, once: false, complete: true }

  for (const [on, patterns] of [['start', START], ['end', END]] as const) {
    for (const pattern of patterns) { const s = c.copy(); if (s.take(pattern)) { const r = ok({ on }, s, NOISE); if (r) return r } }
  }
  const bare = c.copy()
  if (bare.take(BARE_START)) { const r = ok({ on: 'start' }, bare, NOISE); if (r) return r }

  const pack = c.copy()
  if (!(pack.has(BUY) && takeItem(pack.copy(), g)) && pack.take(PACK_IN_A_SENTENCE)) { pack.take(BUY); const r = ok({ on: 'pack' }, pack, NOISE); if (r) return r }

  const buy = c.copy()
  if (buy.take(BUY)) {
    const item = takeItem(buy, g)
    if (item) return ok({ on: 'buy', item }, buy, BUYING)
    if (buy.take(SOMETHING) || !buy.left(BUYING).length) return ok({ on: 'buy' }, buy, BUYING)
    return null
  }
  return readMoment(c, g)
}

const METRES = 'metres?|meters?|metros?|metern?|km|kms|kilomet(?:re|er|ro)s?', FAR = setOf(PEOPLE, SMALL, 'run runs running ran climb climbs climbed climbing go goes going gone make makes made get gets reach reaches reached up high higher upwards far further forward distance travel travels travelled drive drives driven drove cover covers covered pass passes passed do done more another next another of in without_stopping recorre recorres corre corres corra sube subes cours courir courus lauf laufst laufen gelaufen corridos corre correr')
/** "Every 1000 metres", in a game that counts "another 500 metres". */
function readDistance(c: Clause, g: Terms): WhenRead | null {
  const s = c.copy(), each = s.take(EACH), m = s.take(`(?:${NUM} ?)?(${METRES})`)
  if (!m || (!m[1] && !each) || s.left(FAR).length) return null
  const far = (m[1] ? toNumber(m[1]) : 1) * (/^k/.test(m[2]!) ? 1000 : 1)
  const steps = g.moments.flatMap((o) => {
    const label = Clause.of(o.label), step = label.take(`(?:another|next|more) ${NUM} (?:${METRES})`) ?? label.take(`${NUM} more (?:${METRES})`), n = step ? toNumber(step[1]) : 0
    return n && far % n === 0 && far / n <= 100 ? [{ key: o.key, nth: far / n }] : []
  })
  return steps.length === 1 ? { when: { on: 'moment', ...steps[0]! }, once: !each, complete: true } : null
}

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** The id of a shop item that is named in the sentence. */
export function takeItem(c: Clause, g: Pick<Terms, 'economy'>, flatten = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()): string | null {
  const named = [...g.economy.items].sort((a, b) => b.name.length - a.name.length)
  return named.find((i) => c.take(`${escaped(flatten(i.name))}s?`))?.id ?? null
}

/** The game does it to the player. "The boss kills you" is not "the boss is beaten". */
const AGAINST = [
  '(?:kill|beat|defeat|destroy|eliminate|shoot|hit|catch)(?:e?s|ing)? (?:a |the |any |another |all )?(?:players?|you|them|him|her|me|us|someone|somebody|anyone|everyone|everybody)', '(?:overtake|pass)(?:e?s)? (?:you|them|him|her|me|us)', '(?:taken|takes?) from (?:a |the )?(?:players?|you|them|him|her)',
  '(?:players?|you|they|he|she|we|someone|somebody|anyone) (?:is|are|was|gets?|got|has been|have been) (?:being )?(?:killed|beaten|defeated|hit|shot|overtaken|passed|caught|destroyed|eliminated)',
  '(?:mat[ae]|derrot[ae]|venc?z?[ae]|elimin[ae]) (?:a |al )(?:un |una |la |los )?(?:jugador(?:es|a)?|alguien)', '(?:te|me|nos) (?:mat[ae]n?|derrot[ae]n?|vencen?|adelant[ae]n?|elimin[ae]n?|ultrapassam?)', '(?:jugador|jugadora|alguien|jogador|jogadora|alguem|voce) (?:es|e|for) (?:derrotad|eliminad|vencid|adelantad|ultrapassad|mort)[oa]',
  "(?:tue|bat|elimine) (?:un |une |le |la |des |les )?(?:joueurs?|joueuses?|quelqu'un)", '(?:te|me|nous|vous) (?:tue|bat|depasse|double|elimine)', "(?:joueur|joueuse|tu|on|quelqu'un) (?:est|es) (?:tue|battu|vaincu|depasse|double|elimine)e?",
  '(?:totet|besiegt|schlagt|uberholt|erledigt) (?:einen |den |die |eine )?(?:spieler(?:in)?|dich|mich|jemanden)', '(?:dich|mich|einen spieler|den spieler) (?:totet|besiegt|schlagt|uberholt|erledigt)', '(?<!vom |von einem )(?:spieler|jemand|du|man) (?:[a-z]+ ){0,3}(?:getotet|besiegt|geschlagen|uberholt) (?:wird|wirst|werden)',
  '(?:mata|derrota|vence|elimina) (?:um |uma |o )(?:jogador(?:es|a)?)|(?:mata|derrota|vence|elimina) alguem',
].join('|')
export const isAgainst = (c: Clause) => c.has(AGAINST)
const EACH = '(?:every|each|per|for every|for each|cada|chaque|tous les|toutes les|jede[nrsm]?|alle|pro|a cada)'
function readMoment(c: Clause, g: Terms): WhenRead | null {
  if (isAgainst(c)) return null
  const s = c.copy(), is = (key: string, nth: number, once: boolean, from: Clause): WhenRead => ({ when: { on: 'moment', key, nth }, once, complete: hasVerb(concepts(from)) })
  s.take('(?:in|during|within) (?:a|one|the same|a single) (?:run|game|round|match)|en una(?: sola)? partida|en une(?: seule)? partie|in einer(?: einzigen)? runde|em uma(?: so)? partida|numa partida')
  // "Every fifth camp" is not the fifth camp, which some games have as a moment.
  const again = s.copy(), every = again.take(`${EACH} (?:${NTH})`) ?? again.take(`${EACH} ${NUM}`)
  const turns = every ? (every[2] || /^\d+(?:st|nd|rd|th)?$/.test(every[1] ?? '') ? toNth(/^\d+/.exec(every[1] ?? '')?.[0], every[2]) : toNumber(every[1])) : 0
  if (turns >= 2 && turns <= 100) { const key = momentFor(concepts(again), g.moments); if (key) return is(key, turns, false, again) }
  // First as it stands, because a number can be part of the moment: "10 kills in a row".
  const whole = momentFor(concepts(s), g.moments)
  if (whole) return is(whole, 1, false, s)
  if (!/(?<![a-z])(?:game|whole|everything|end|win)(?![a-z])/.test(s.low)) s.take('all(?: (?:of )?the)?(?= (?:\\d+|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty) )')

  const turn = s.copy(), nthTime = turn.take(`(?:the )?(?:${NTH}) time`)
  if (nthTime) {
    const nth = toNth(nthTime[1], nthTime[2]), key = nth >= 1 && nth <= 100 ? momentFor(concepts(turn), g.moments) : null
    if (key) return is(key, nth, true, turn)
  }
  if (every) return null
  const first = s.copy()
  if (first.take('(?:very )?first|primer[ao]?|premiere?|erste[nrs]?|primeir[ao]')) { const key = momentFor(concepts(first), g.moments); if (key) return is(key, 1, true, first) }
  const some = s.copy(), n = some.take(`(?:for )?${NUM}(?! ?(?:st|nd|rd|th|%))`)
  if (n) {
    const nth = toNumber(n[1])
    // "Five waves" are five cleared waves. "Wave 5" could also be the start of it.
    const unsure = !/[a-z]/.test(some.low.slice(n.index)) && !concepts(some).has('done')
    // "Wave 1 done" is the first one. "1 wave" is every one of them, and has been read above.
    const one = n[1] === '1' && /[a-z] $/.test(s.low.slice(0, n.index))
    // "10 kills in a row" is one long row, and not ten of the short ones a game has a moment for. "3 kills with one grenade" is no third grenade.
    const row = new RegExp(`(?<![a-z])(?:in a row|(?:without|with no|no) (?:an? |any |taking a )?(?:break|stopp?|pause)[a-z]*|seguid[oa]s|de suite|d'affilee|hintereinander|in folge|with (?:one|1|a single|the same) [a-z]+)(?![a-z])`).test(some.low) || /(?:(?:streaks?|combos?|chains?|rows?) (?:of|de|von|with|:|=)?|[a-z] (?:with|using) (?:only |just )?) *$/.test(s.low.slice(0, n.index)) || /^ *(?:kill |hit )?(?:streaks?|combos?|chains?)(?![a-z])/.test(s.low.slice(n.index + n[0].length)) && /^ *an? /.test(s.low)
    const key = !row && (nth >= 2 || one) && nth <= 100 && Number.isInteger(nth) && !unsure ? momentFor(concepts(some), g.moments) : null
    if (key) return is(key, nth, true, some)
  }
  const single = s.drop(EACH)
  const key = momentFor(concepts(single), g.moments)
  return key ? is(key, 1, false, single) : null
}
