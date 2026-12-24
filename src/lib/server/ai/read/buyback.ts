import { BUYBACK_LIMITS, ruleSchema, type Buyback, type BuybackOn, type BuybackSaid, type Rule } from '../../../types'
import { blankEconomy, describeRule, sameRule, type Terms } from '../../../rules'
import { BURN, BUY, COIN, FOR_NOW, MAYBE, meant, NAME_OF_COIN } from './buyback-meant'
import { newId, type RuleRead } from './index'
import { readWhen } from './when'
import { Clause, flat, NUM, NUM_AT, setOf, toNumber, writtenOut } from './words'

// "Buy back every hour", "use 30% of the fees for buybacks", "every 100 boss kills burn some". Whether it is about the money
// at all, and whether it is a no, says buyback-meant.ts. Which part of the money it takes and when it happens are read apart,
// because people write them in any order and often only one of them. What is not understood stays with the plan that runs by
// itself, and the page says so.

const EVERY = '(?:(?:once |one |1x )?(?:for |after |on |at |per |with )?(?:every|each|per|cada|chaque|jede[nrsm]?|alle|a|an)(?: single)?(?: time(?: that)?)?|after|when(?:ever)?(?: we)?(?: (?:hit|reach|get))?(?: another)?)'
/** A month is four weeks, the longest there is. */
const TIMES: [RegExp, number][] = [[/^mi/, 1], [/^h|^stunde/, 60], [/^d|^tag/, 1440], [/^w/, 10_080], [/^mo|^mes/, 40_320]]
const UNIT = '(minutes?|mins?|hours?|hrs?|h|days?|weeks?|minutos?|horas?|dias?|semanas?|heures?|jours?|semaines?|minuten|stunden?|tage?|wochen?|months?|mes|mois|monate?)'
const minutesOf = (unit: string) => TIMES.find(([re]) => re.test(unit.replace(/^jours?/, 'day').replace(/^sem/, 'week').replace(/^tag/, 'day')))![1]
const ADVERB: Record<string, number> = { hourly: 60, daily: 1440, weekly: 10_080, 'every half hour': 30, 'every half an hour': 30, 'twice a day': 720, 'once a day': 1440, 'once a week': 10_080, 'once an hour': 60, 'twice an hour': 30,
  monthly: 40_320, nightly: 1440, 'every night': 1440, 'every other hour': 120, 'every other day': 2880, 'every second day': 2880, 'every other week': 20_160, stundlich: 60, taglich: 1440, wochentlich: 10_080, 'monatlich': 40_320, 'diariamente': 1440, 'a diario': 1440, 'todos los dias': 1440, 'todos os dias': 1440, 'tous les jours': 1440, 'toutes les heures': 60 }
const DONE = '(?: (?:that )?(?:are |is |get |gets |have been |has been |were )?(?:played|finished|completed|done|over|ended|traded|spent|bought|sold|used|joined?|joining|in|new))?'

/** What is counted, by the noun that stands behind the number. The first that fits. */
const COUNTED: { on: Exclude<BuybackOn, 'minutes'>; noun: string; dollars?: true }[] = [
  { on: 'cap', noun: '(?:usd |dollars? )?(?:of |in |more )?(?:market ?-?cap(?:italization)?|m ?cap|mc)(?: (?:growth|gained|increase|milestone|step)s?)?', dollars: true },
  { on: 'volume', noun: '(?:usd |dollars? |bucks )?(?:of |in |worth of )?(?:trading |trade )?(?:volume|vol|trades|trading|traded)(?: volume)?', dollars: true },
  { on: 'players', noun: '(?:new |unique |more )?(?:players?|users?|people|gamers|jugadores|joueurs|spieler)' },
  { on: 'spent', noun: '(?:in |of )?(?:the )?(?:shop|store) (?:sales?|revenue|spending)|(?:coins?|tokens?|\\$[a-z][a-z0-9]{1,9}) (?:that are |are |get )?(?:spent|used)(?: (?:in|at) the (?:shop|store|game))?' },
  { on: 'matches', noun: '(?:pvp |online |multiplayer )?(?:matches|match|battles?|duels?|fights|lobbies|partidas|parties|partien)' },
  { on: 'runs', noun: '(?:solo )?(?:runs?|games?|rounds?|sessions?|plays|attempts|tries|play ?throughs?|spiele|runden|juegos|jeux|jogos)' },
]

const PARTS = `(\\d{1,4}(?:[.,]\\d+)?) ?(?:%|percents?|per cent|procents?|prozent|pct|porcent|porciento|por ?cento|por ciento|pour ?cent)|(half|(?:ten|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[ -]five)?) (?:percent|per cent)|(?:one|a|two) thirds?|[1-3]/[2-4]|a half|all|everything|the rest|rest|der rest|el resto|o resto|le reste|(?:a|one) quarter|three quarters|most|die halfte|halfte|la mitad|la moitie|a metade)`
/** "Of the", also when it is typed as "off", and in the other languages. */
const OF = '(?:(?:of|off|from|do|de|du|der|des|das|dos|da|del|von|aus) )?(?:(?:las|los|la|el|le|les|den|der|dem) )?'
const POT = '(?:(?:(?:the|our|my|its|all|game|games|trading|trade|creator|buy ?/ ?sell|total|collected) )*(?:fees?|fee pot|tax(?:es)?|treasury|trading fees|revenue|income|budget|money|comisiones|tesoreria|frais|gebuhren|kasse|einnahmen|taxas))'
const FOR = '(?:for|to|into|towards?|on|in|as|goes to|go to|going to|goes into|go into|go towards?|is for|are for|used for|para|pour|fur|(?:geht|gehen) (?:in|an|fur)|va a|van a|van para|vont aux?)'
const WORDS: Record<string, number> = { half: 50, all: 100, everything: 100, 'a half': 50, 'a third': 33, 'one third': 33, 'two thirds': 67, 'a quarter': 25, 'one quarter': 25, '1/2': 50, '1/3': 33, '2/3': 67, '1/4': 25, '3/4': 75, 'three quarters': 75, most: 70, 'die halfte': 50, halfte: 50, 'la mitad': 50, 'la moitie': 50, 'a metade': 50 }
/** "30% buybacks 70% prizes": the second number belongs to somebody else. */
const OTHERS = '(?! ?(?:(?:for|to|of|go|goes|the|is|are) )*(?:prizes?|players?|events?|winners?|build[a-z]*|ai|devs?|contests?|rewards?)(?![a-z]))'
const BACK = `(?:(?:the|les|los|las|die|den|o|a) )?(?:auto(?:matic)? )?(?:${BUY}|burn(?:s|ing)?(?: +${COIN})?)`

const NO_MORE = 'More than 100% cannot go to buybacks, so half of the money does until you set it in the chapter Money.'
/** What nobody can promise, with the words for it. It is taken out, so that its number is not read as a part of the fees. */
const CANNOT: [string, string][] = [
  [`(?:\\d[\\d.,]*) ?(?:%|percent) (?:of |from )?(?:(?:the|our|my|its|total|whole|circulating|token|coin) )*supply`, 'A part of the supply cannot be promised. Buybacks use a part of the trading fees, and you set how much in the chapter Money.'],
  [`(?:\\d[\\d.,]*) ?(?:%|percent) (?:(?:of |on |from )?(?:every|each|all|any|the) (?:trades?|buys?|sells?|transactions?|swaps?)|(?:buy |sell |trading |transaction )*tax(?! *(?:money|pot)))`, 'Buybacks use a part of the trading fees and not of the trades themselves. You set how much in the chapter Money.'],
  [`(?:(?:spend|use|put|take) )?(?:\\$ ?${NUM}|${NUM} ?(?:sol|\\$|usdc?|dollars|bucks|euros?)) (?:(?:worth|of) )*(?:on|for|to|into|in|of)(?= +${BACK})`, 'fixed'],
  [`(?<=(?:${BUY}|burn(?:s|ing)?) (?:with |for |using |worth |up to )*)(?:\\$ ?${NUM}|${NUM} ?(?:sol|\\$|usdc?|dollars|bucks|euros?|${COIN}))(?! (?:worth |of |in )*(?:volume|traded|trad|m ?cap|market))`, 'fixed'],
]
const FIXED = 'A fixed amount cannot be promised, because nobody knows how much comes in. A buyback uses a part of the money that is set aside.'

/** How much of the money is set aside: "use 30% of the treasury for buybacks", "buybacks: 30%", "all fees go to buybacks". rest: what others get, for "and the rest". */
function takeBudget(c: Clause, rest: number): number | undefined {
  for (const p of [
    `(?:${PARTS}) ?${OF}(?:${POT})?(?: (?:is|are|gets?|should be|will be|should))?(?: (?:used|spent|set aside|reserved|kept|put|sent))? ?${FOR} (?:to )?(?:do |make |fund )?${BACK}`,
    `${BACK}[ :,=]*(?:with|using|from|gets?|get|use[sd]?|take[sn]?|takes up|of|at|worth|mit|con|avec|com)? *(?:about |around |up to )?(?:${PARTS})(?: ?${OF}(?:${POT}))?${OTHERS}`,
    `burn(?:s|ing)? (?:${PARTS}) ?(?:of |from )?(?:${POT})`, `(?:${PARTS}) ${OF}(?:${POT} ?[:=]? *)?${BACK}`,
    `(?:${PARTS}) (?:of |from )?(?:${POT}) (?:is |are |gets? )?(?:burned|burnt|bought back)`,
  ]) {
    const m = c.take(p)
    if (m) return m[1] ? (Number(m[1].replace(',', '.')) > 100 ? 101 : Math.max(Math.round(Number(m[1].replace(',', '.'))), 1)) : /rest/.test(m[2]!) ? rest : /cent$/.test(m[2]!) ? toNumber(m[2]!.replace(/ per ?cent$/, '')) : WORDS[m[2]!]
  }
  // "All fees go to buybacks." Without "all" nobody has said how much.
  const all = new RegExp(`(?<![a-z0-9])(?:all|whole|entire|only) (?:of )?(?:the )?${POT} (?:all )?(?:go(?:es)?|is|are|used|should go|will go)?(?: used)? ?${FOR} ${BACK}(?![a-z0-9])`).exec(c.low)
  return all && !/[\d%]/.test(all[0]) ? 100 : undefined
}

type Found = { on: BuybackOn; every: number }
/** "Every hour", "every $500 traded", "each 100 matches played". */
function takeTriggers(c: Clause, matches: boolean): { found: Found[]; bad?: string } {
  const found: Found[] = []
  let bad: string | undefined
  const add = (on: BuybackOn, every: number, words: string) => {
    const { min, max } = BUYBACK_LIMITS[on]
    if (Number.isInteger(every) && every >= min && every <= max) { if (!found.some((f) => f.on === on && f.every === every)) found.push({ on, every }) } else bad = words.trim()
  }
  // "3x per day"
  const often = c.take(`${NUM_AT} ?(?:x|times) (?:a|an|per|each|every) (hour|day|week)`)
  if (often) add('minutes', Math.round(minutesOf(often[2]!) / toNumber(often[1])), often[0])
  for (const [words, minutes] of Object.entries(ADVERB)) if (c.take(words)) add('minutes', minutes, words)
  for (let m; (m = c.take(`${EVERY} (?:${NUM_AT} ?)?${UNIT}`));) add('minutes', (m[1] ? toNumber(m[1]) : 1) * minutesOf(m[2]!), m[0])
  for (const { on, noun, dollars } of COUNTED) {
    const kind = on === 'matches' && !matches ? 'runs' : on === 'runs' && matches && /games?|rounds?|spiele|runden|juegos|jeux|jogos/.test(c.low) ? 'matches' : on
    // "Every 10k mcap" and "every time the mcap grows by 10k".
    const m = c.take(`${EVERY} (?:(?:another|additional|extra|new) )?\\$? ?(?!an? (?!hundred|thousand|million))${NUM} ?\\$? ?(?:${noun})${DONE}`)
      ?? (dollars ? c.take(`(?:${EVERY}|every time) (?:the )?(?:${noun}) (?:grows|goes up|rises|increases|climbs|gains|pumps|passes|reaches|hits|is up)(?: (?:by|another|with))* \\$? ?${NUM} ?\\$?`) : null)
      ?? (dollars ? null : c.take(`(?:for |after |on |with |at )?(?:every|each|per)(?: single)? (?:finished |completed )?(?:${noun})${DONE}()`))
    if (m) add(kind, m[1] ? toNumber(m[1]) : 1, m[0])
  }
  // "Every $500": what is counted in dollars and has no name is the trading.
  if (!found.length) { const m = c.take(`${EVERY} (?:\\$ ?${NUM}|${NUM} ?(?:\\$|usd|dollars|bucks))`); if (m) add('volume', toNumber(m[1] ?? m[2]), m[0]) }
  return { found, ...(bad && { bad }) }
}

const FILL = setOf('a an the and or then also so please should shall must will would can i we you it its is are be do does did make have has want wants need let lets us our my your of for to in on at by with from into per some auto automatic automatically automated treasury fees fee tax money budget pot game coin coins token tokens burn burns burned buy buys buyback buybacks back happen happens happening run runs there that this them time times always market use using used amount small big little bit of only just '
  + 'nutze wir bitte die der den das ein einen und fur in verbrennen y el la los las de para usa usar un una e o os as et les des du')

const CUTS = /[,;]| and (?!burns?)| but | while | plus | then /g
/** The parts of a sentence, with where they are. */
function partsOf(low: string): [number, number][] {
  const cuts = [...low.matchAll(CUTS)].filter((m) => !/^\d{3}/.test(low.slice(m.index + 1)))
  return [0, ...cuts.map((m) => m.index)].map((at, i): [number, number] => [at, cuts[i]?.index ?? low.length])
}

interface Read { said: BuybackSaid; /** The sentence without the words that were about this, letter for letter as long as before. */ blank: string }
const PLAIN: Terms = { symbol: 'coins', economy: blankEconomy(), moments: [], without: [] }
/** "Burn GOW": the name of the coin, as people write it. In a text that is all capitals nobody can tell. */
const NAMED = /(?<=\b(?:[Bb]uy(?:s|ing)?[ -]?[Bb]acks?|[Bb]urns?|[Bb]urning) (?:some |the |more |our |\d[\d.,]*k? )?)\$?[A-Z][A-Z0-9]{1,9}\b/g
const ASKS = /(?<![a-z])(?:every|each|when|whenever|after|if|once|until|unless|midnight|noon|yearly|weekends?|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|at night|dips?|at (?=\$?\d)|\d+ ?(?:h|hrs?|hours?|mins?|minutes?|days?|weeks?|sec(?:ond)?s?)|cada|chaque|jede[nrsm]?|alle|wenn|cuando|quand|quando)(?![a-z])/
/** What limits a time that was understood. */
const LIMITS = /(?<![a-z])(?:until|unless|if|except|as long as|only (?:when|on|at|in|during|for)|for the (?:first|next)|for \d+|(?:in|during) the first)(?![a-z])/
const NOTES = {
  when: 'We did not understand when, so buybacks run by themselves until you say it in the chapter Money.',
  limit: 'We understood only a part of when, so this counts all the time. You can change it in the chapter Money.',
  much: 'We did not understand how much, so half of the money goes to buybacks until you set it in the chapter Money.',
  forNow: 'We did not understand when that ends, so there are no buybacks until you set them in the chapter Money.',
  both: 'A part of what you wrote says no to it, so please check this. Coins that are bought back are always burned.',
  shop: 'How many of the coins from the shop are burned is a number of its own. You set it in the chapter Money.',
  rules: 'Only the first of these counts. Write the others in the chapter Rules.',
}
/** "Coins spent in the shop are burned." */
const OF_THE_SHOP = /(?<![a-z])(?:burn(?:s|ing)? (?:(?:all|the|of) )*(?:coins?|tokens?) (?:that are )?(?:spent|used|paid) [a-z ]{0,20}(?:shop|store)|(?:coins?|tokens?) (?:that are )?(?:spent|used|paid) [a-z ]{0,20}(?:shop|store) (?:is|are|gets?|will be) (?:burned|burnt))(?![a-z])/
const together = (...notes: (string | undefined)[]) => { const all = [...new Set(notes.filter((n): n is string => !!n))]; return all.length ? { note: all.join(' ') } : {} }

function read(typed: string, g: Terms, matches: boolean): Read | null {
  if (!MAYBE.test(flat(typed))) return null
  const raw = writtenOut(typed.normalize('NFC')), unnamed = /[a-z]/.test(raw) ? raw.replace(NAMED, (m) => NAME_OF_COIN.padEnd(m.length)) : raw, c = Clause.of(unnamed), low = c.low
  const hits = meant(low), wanted = hits.filter((h) => h.is === 'yes'), refused = hits.some((h) => h.is === 'no'), hit = wanted[0]
  const said = raw.trim().replace(/\s+/g, ' ')
  if (!refused && OF_THE_SHOP.test(low)) return { said: { said, buybacks: [], note: NOTES.shop }, blank: typed }
  if (!hit) return refused ? { said: { said, percent: 0, buybacks: [], ...(FOR_NOW.test(low) && { note: NOTES.forNow }) }, blank: typed } : null
  // Whatever else speaks of burning stays where it is, for the AI that builds the game.
  for (const h of hits) if (h.is !== 'yes') c.low = c.low.slice(0, h.at) + '~'.repeat(h.end - h.at) + c.low.slice(h.end)
  const parts = partsOf(low), own = Math.max(parts.findIndex(([a, b]) => hit.at >= a && hit.at < b), 0)
  // First what stands in the same part, then the part in front of it, then the one behind it.
  const near = [[own, own], [own - 1, own], [own, own + 1]].filter(([a, b]) => a! >= 0 && b! < parts.length).map(([a, b]): [number, number] => [parts[a!]![0], parts[b!]![1]])
  const within = <T>(take: (part: Clause) => T | undefined): T | undefined => {
    for (const [a, b] of near) {
      const part = c.slice(a, b), got = take(part)
      if (got !== undefined) { c.low = c.low.slice(0, a) + part.low + c.low.slice(b); return got }
    }
    return undefined
  }
  const some = within((p) => p.take('(\\d{1,3}) ?% (?:of |from )?(?:the |its |our )?(?:buy ?-?back|burn) (?:money|budget|pot|fund|part|savings)') ?? undefined)
  const share = some ? Math.min(Math.max(Number(some[1]), 1), 100) : 100
  // Without these words "buy back" would be gone before the second look at it.
  const words = c.low
  let cannot: string | undefined
  for (const [words, why] of CANNOT) if (within((p) => p.take(words) ?? undefined)) cannot ??= why === 'fixed' ? FIXED : why
  const others = [...low.matchAll(/(?<![\d.,])(\d{1,3}) ?%/g)].reduce((n, m) => n + Number(m[1]), 0)
  // "When the price drops 10%" is no part of the money. "Up to 30%" is.
  c.low = c.low.replace(/(?<![a-z])(?:drops?|falls?|dips?|dumps?|crash(?:es)?|down|up|under|below|above|rises?|pumps?|grows?)(?: (?:by|more|than|over|about))* \d[\d.,]* ?%/g, (m) => '~'.repeat(m.length))
  let much = within((p) => takeBudget(p, others > 0 && others < 100 ? 100 - others : NaN))
  const timed = within((p) => { const t = takeTriggers(p, matches); return t.found.length || t.bad ? t : undefined }) ?? { found: [] as Found[], bad: undefined }
  // "Every hour with 10%" and "every hour and every 100 matches".
  if (much === undefined) { const p = c.slice(...near[0]!), q = Clause.of(p.low.replace(/ {2,}/g, ' ')), n = takeBudget(q, NaN); if (n !== undefined) { much = n; p.take('(?:with |using |of |for )?\\d[\\d.,]* ?(?:%|percent)'); c.low = c.low.slice(0, near[0]![0]) + p.low + c.low.slice(near[0]![1]) } }
  if (timed.found.length) for (const [a, b] of parts.slice(own + 1)) {
    const p = c.slice(a, b), more = takeTriggers(p, matches)
    if (!more.found.length || p.left(FILL).length) break
    timed.found.push(...more.found.filter((f) => !timed.found.some((x) => x.on === f.on && x.every === f.every)))
    c.low = c.low.slice(0, a) + p.low + c.low.slice(b)
  }
  const percent = much !== undefined && much <= 100 ? much : undefined
  let rule: Rule | undefined
  const own_ = `${BUY}|${BURN}|burn(?:s|ing)?`
  if (!timed.found.length && !timed.bad) {
    // Something of the game: "every 100 boss kills", "each time somebody wins".
    rule = within((p) => {
      const at = p.copy().drop(own_), m = at.take(`(?:for |after |on |at )?(?:every|each)(?: ?time)?(?: ${NUM}| (\\d+)(?:st|nd|rd|th))?`) ?? at.take('(?:whenever|when|every ?time|each time|after|for each)()')
      const each = m?.[1] ?? m?.[2] ? toNumber(m[1] ?? m[2]) : 1, when = m && readWhen(at.drop('(?:is |gets? )?trigger(?:s|ed)?|happens?|do|does|a|an|we|then|some').slice(m.index + m[0].length), g)
      if (!when || when.when.on === 'words' || !Number.isInteger(each) || each < 1) return undefined
      // From the first word about it to the end. "Zombie game every 100 kills buyback" stays a zombie game.
      const spoken = new RegExp(`(?<![a-z0-9~])(?:${own_})(?![a-z0-9~])`).exec(p.low)?.index ?? 0, from = Math.min(spoken, m.index)
      p.low = p.low.slice(0, from) + ' '.repeat(p.low.length - from)
      return ruleSchema.safeParse({ id: newId(), on: true, when: when.when, who: {}, then: [{ do: 'buyback', each, share }], limit: { times: 100, per: 'run' } }).data
    })
  }
  const open = (re: RegExp, spans = near) => spans.some(([a, b]) => re.test(c.low.slice(a, b))), still = open(ASKS), limited = open(LIMITS, near.slice(0, 1))
  // A number that is still there belongs to nobody that we know.
  const bare = /(?<!(?:every|each|per|after) )(?<![\d.,$])\d{2,3} *$/.test(low.slice(0, hit.at)) || /\d\/\d/.test(low)
  const unclear = percent === undefined && !cannot && (much !== undefined || bare || open(/\d ?(?:%|percent)/, near.slice(0, 1)))
  // Without the moments of a game nobody can tell what "every 100 boss kills" is, but the whole part is about this.
  if (!rule && !g.moments.length) {
    const [a, b] = near[0]!, from = c.low.slice(a, b).search(ASKS)
    if (from >= 0) c.low = c.low.slice(0, a + from) + ' '.repeat(b - a - from) + c.low.slice(b)
  }
  for (const h of wanted) c.low = c.low.slice(0, h.at) + ' '.repeat(h.end - h.at) + c.low.slice(h.end)
  // "And burn" at the end, when something stood in between.
  c.drop(`(?:and|then|&|\\+|/|und|y) +(?:burn(?:s|ing|ed)?|brun|verbrennen|quemar?)(?: +(?:it|them|those|${COIN}))?(?= *(?:$|[,.;!?]))`)
  // A part with nothing else in it goes as a whole. One other word may be the whole game: "a shooter with buybacks".
  const empty = parts.filter(([a, b]) => c.slice(a, b).left(FILL).every((w) => /^\$|^\d+$/.test(w)))
  // The full stop stays when something before it does.
  const stop = /[.!?]+\s*$/.exec(typed)?.index ?? typed.length
  const blank = empty.length === parts.length ? ' '.repeat(typed.length) : raw.length !== typed.length ? typed
    : [...typed].map((ch, i) => (i < stop && ((c.low[i] === ' ' && words[i] !== ' ') || unnamed[i] !== raw[i] || empty.some(([a, b]) => i >= a && i < b)) ? ' ' : ch)).join('')
  const buybacks: Omit<Buyback, 'id'>[] = timed.found.slice(0, 4).map((f) => ({ ...f, share }))
  const when = timed.bad ? `“${timed.bad}” does not work here. A buyback can come every 10 minutes at most, and needs a whole number.` : !buybacks.length && !rule ? (still ? NOTES.when : undefined) : limited ? NOTES.limit : undefined
  return {
    said: { said, ...(percent !== undefined && { percent }), buybacks, ...(rule && { rule }), ...together(refused ? NOTES.both : undefined, cannot, unclear ? (much !== undefined && much > 100 ? NO_MORE : NOTES.much) : undefined, when) },
    blank,
  }
}

/** Null when a sentence says nothing about it. Whoever does not want it gets 0 percent. matches: people can play this game together. */
export const readBuyback = (typed: string, g: Terms, matches = false): BuybackSaid | null => read(typed.trim().slice(0, 300), g, matches)?.said ?? null

/** The same for the line where rules are written. "Every 100 boss kills" is a rule of its own, everything else is offered for the money. */
export function buybackRead(text: string, g: Terms, matches = false): RuleRead | null {
  const said = readBuyback(text, g, matches)
  if (!said) return null
  const { rule, note } = said, notes = note ? [note] : []
  if (rule && said.percent === undefined) return { rule, sentence: describeRule(rule, g), words: false, notes, problem: null }
  return { rule: null, sentence: null, words: false, notes, problem: 'Buybacks are set where the money is divided.', settled: true, buyback: said }
}

/** A description as an AI may read it: the money is not its business. */
export const withoutBuybacks = (prompt: string): string => buybackInPrompt(prompt).rest

/** One after the other, as they were written. What says no counts only as long as nothing else asks for it. */
function both(a: BuybackSaid, b: BuybackSaid): BuybackSaid {
  const no = (x: BuybackSaid) => x.percent === 0, said = `${a.said} ${b.said}`
  if (no(a) !== no(b)) { const yes = no(a) ? b : a; return { ...yes, said, ...together(NOTES.both, yes.note) } }
  const percent = b.percent ?? a.percent, rule = a.rule ?? b.rule, more = b.buybacks.filter((x) => !a.buybacks.some((y) => y.on === x.on && y.every === x.every))
  return {
    said, ...(percent !== undefined && { percent }), buybacks: [...a.buybacks, ...more].slice(0, 4), ...(rule && { rule }),
    ...together(a.note, b.note, a.rule && b.rule && !sameRule(a.rule, b.rule) ? NOTES.rules : undefined),
  }
}

/** What a description says about it, all sentences together, and the description without those words. The AI that builds a game has nothing to do with it. */
export function buybackInPrompt(prompt: string, g: Terms = PLAIN, matches = false): { said: BuybackSaid | null; /** As long as before, with blanks. */ blank: string; rest: string } {
  let all: BuybackSaid | null = null
  if (!MAYBE.test(flat(prompt))) return { said: null, blank: prompt, rest: prompt }
  // "Buybacks? No thanks." is one sentence.
  const blank = prompt.split(/((?<=[.!?;])(?!(?<=\?)\s+(?:no|nope|nah|never|nein|none)\b)\s+|\n+)/i).map((s) => {
    const got = s.length > 5 && s.length <= 4000 ? read(s, g, matches) : null
    if (!got) return s
    all = all ? both(all, got.said) : got.said
    return got.blank
  }).join('')
  if (blank === prompt) return { said: all, blank, rest: prompt }
  const rest = blank.replace(/ {2,}/g, ' ').replace(/ +(?=[.!?,;])/g, '').replace(/(^|[.!?;\n]) *[,;:.]+/g, '$1').replace(/(?: (?:with|and|plus|but|has|have|that|which|does|do|where|including|an?|the|some))+(?= and | but |\s*(?:[,.!?;]|$))/gi, '').replace(/,+(?=[.!?;]|$)/g, '').trim()
  return { said: all, blank, rest }
}
