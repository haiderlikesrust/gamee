// Does a sentence that says "buy back" or "burn" speak of the coin, of the game, or does it say no? Three mistakes are worse
// than all others: money goes to buybacks although the creator said no, a piece of the game is taken for one, and a wish is
// lost without a word. So a no is found in many forms, and a yes needs a reason to believe that it is about the money.

/** What stands for a name in capitals, "burn GOW", once somebody has looked at how it was written. */
export const NAME_OF_COIN = 'qx'
export const COIN = `(?:(?:(?:the|some|any|all|our|my|its|more|of|a|part|bit|lots?) )*(?:coins?|tokens?|supply|${NAME_OF_COIN}|\\$[a-z][a-z0-9]{1,9}))`
const THEM = '(?:it|them)'
/** Also as it is typed on a phone: "bybacks", "buy bak". */
export const BUY = `b(?:uy|y)(?:s|ing)?-?bac?k(?:s|ing)?(?:[ -]*(?:and|\\+|&|/|then)[ -]*burns?)?|buy(?:s|ing)? (?:(?:${COIN}|${THEM}) +)?bac?k(?:s|ing)?(?:[ -]*(?:and|\\+|&|/|then)[ -]*burns?)?|buy(?:s|ing)? ${COIN} *(?:and|\\+|&|then) burns?(?: ${THEM})?|bought back|repurchas(?:e|es|ing)|recompra[sr]?|rachats?|racheter|ruckkaufe?n?|zuruck(?:zu)?kaufen|zuruckgekauft|kauf(?:e|t|en)? (?:[a-z0-9$]+ +){0,5}zuruck`
const FEES = '(?:fees|tax(?:es)?|treasury)'
export const BURN = `burn(?:s|ing|ed)? (?:\\d+ ?% |half |all |some )?(?:of )?(?:the |our |my )?(?:trading )?${FEES}|burn(?:s|ing|ed)? (?:up )?(?:\\d[\\d.,]*k? ?%? ?(?:of )?)?${COIN}(?! +(?:down|out)(?![a-z]))|burn(?:s|ing)? ${THEM}|(?:coin|token|supply) burn(?:s|ing)?|burn rate|(?:coins?|tokens?) verbrennen|verbrennung(?:en)? (?:von |der )?(?:coins?|tokens?)|verbrenn(?:e|t|en) (?:[a-z]+ +){0,4}(?:coins?|tokens?)|quema(?:r|s)? (?:de )?(?:los |las )?(?:coins?|tokens?|monedas)|bruler (?:des |les )?(?:coins?|tokens?|jetons)|\\d+ ?% (?:token |coin |supply |auto )?burn(?:s|ed)?|burn(?:s|ing)? \\d+ ?%`
const HITS = new RegExp(`(?<![a-z0-9~])(?:${BUY}|${BURN})(?![a-z0-9~])`, 'g')

const has = (words: string) => new RegExp(`(?<![a-z])(?:${words})(?![a-z])`)
const MONEY = has('fees?|tax(?:es)?|treasury|volume|m ?caps?|market ?caps?|traded|trading|revenue|holders|deflation[a-z]*|(?:reduce|lower|cut|shrink|decrease)s? (?:the |our )?(?:total )?supply|comisiones|frais|gebuhren|taxas|kasse|transactions?|swaps?')
const SPAN = '(?:min(?:ute)?s?|hours?|hrs?|h|days?|weeks?|months?|minutos?|horas?|dias?|semanas?|mes|heures?|jours?|semaines?|mois|minuten|stunden?|tage?|wochen?|monate?)'
const TIMED = has(`hourly|daily|weekly|monthly|nightly|taglich|stundlich|wochentlich|diari[oa]s?|(?:every|each|per|an?|cada|chaque|jede[nrsm]?|alle|todos los|tous les|toutes les) (?:other |second |[\\d.,]+ ?)?${SPAN}`)
const EACH = has('every|each|per|whenever|when|after|cada|chaque|jede[nrsm]?|alle')

// ---- No ------------------------------------------------------------------------

const NOT = `(?:do|does|did|is|are|was|were|ca|could|wo|would|should|must|need|ai|have|has|had)n'?t`
const NO = `no|not|leave out|leaving out|0(?= (?:to|for|goes|on|in) )|cannot|never|without|zero|none|nothing|nobody|neither|nor|avoid|skip|disabled?|stop|remove|forget|excluding|exclude|except|instead of|rather than|hates?|dislike|against|refuse|cancel|deactivate|(?:turn|switch) off|${NOT}|0(?:[.,]0+)? ?(?:%|percent|prozent)|kein[a-z]*|nicht|ohne|nie|niemals|nichts|sin|nada|nunca|ningun[a-z]*|jamas|sans|pas|jamais|aucune?|sem|nao|nem`
/** Between the no and what is not wanted stand only such words. "No ads and buybacks every hour" is a yes. */
const BETWEEN = new Set((`any of the a an this that it do does doing did make making made have having has want wants wanted wanting need needs needed like use used using be been being is are get gets give put spend spent waste go goes going for to on in into at with ever even please automatic auto automatically regular constant more fee fees money treasury tax taxes funds fund budget pot percent my our your their we i you all some single such kind sort thing things coin coins token tokens allow allowed enable enabled include add run runs start trigger happen support plan planned interested believe think care thanks thank under circumstances way big huge fan really will would shall should can part hourly daily weekly monthly me gusta gustan nos `
  + 'bitte wir ich wollen will mochte machen soll sollen es geben gibt auf fur den die das der dem einen automatischen gebuhren geld mit quiero queremos hacer hay haya de las los la el para usar comisiones dinero habra hagan haga con je veux voulons faire du des le les pour il y aura quero queremos fazer taxas as os haver ter').split(' '))
/** They hold a "no" and mean a yes. */
const YES = /(?<![a-z])(?:(?:do not|don'?t|never|can not|cannot|not) (?:to )?(?:ever )?(?:forget|miss|skip|stop|avoid|neglect|disable|remove|cancel|turn off|mind)|not (?:only|just)|(?:no|not) (?:less|more|later) than|no matter|no limits?|non? ?-?stop|nicht nur|no (?:solo|solamente)|pas seulement|nao so)(?![a-z])/g
const BEFORE = new RegExp(`(?<![a-z0-9.,])(?:${NO})(?![a-z0-9])`, 'g')
/** "I want no contests, events or buybacks." */
const LISTED = new RegExp(`(?<![a-z0-9.,])(?:${NO}) (?:[a-z]+,? ){1,9}(?:or|nor|oder|ni|ou) (?:any |daily |automatic )?$`)
const END = '(?= *(?:$|[,.;:!?)]| (?:thanks|thank|please|way|and|at all|for now|for this|in this|but)(?![a-z])))'
const AFTER = [
  `^ *[:=?(,-]* *(?:(?:is|are|will be|should be|must be|shall be|stays?|gets?|remains?|to be|be|to|at) )?(?:no|not|none|nothing|nope|nah|off|zero|nein|aus|nada|disabled|deactivated|forbidden|banned|unwanted|unnecessary|useless|stupid|pointless|bad|dumb|0(?![.,]?\\d) ?(?:%|percent)?)${END}`,
  `^ *,? *(?:(?!when|if|while|every|each|until|unless|that|which|because)[a-z]+ ){0,3}(?:not|never|nicht|cannot|${NOT}) (?:be |being )?(?:my thing|for (?:me|us|this)|want|need|allow|enabl|plan|includ|exist|happen|used|part|like|there|ok|good|necessary|welcome|support|activ|gewunscht|notig|erwunscht)[a-z]*(?![a-z])`,
  `^ (?:[a-z]+ ){0,4}nicht${END}`,
].map((p) => new RegExp(p))
/** "Buybacks are boring, do not do them." */
const NOT_THEM = new RegExp(`(?<![a-z])(?:do not|never|${NOT}) (?:ever )?(?:do|want|need|like|use|have) (?:it|them|that|those|any)${END}`)
/** A no that ends some day. */
export const FOR_NOW = has('until|before|unless|when|while|if(?! possible)|as long as|(?:in|for|during) the first|bis|hasta|jusqu[a-z]*')

function refused(before: string, after: string, timed: boolean): boolean {
  const meant = before.replace(YES, (m) => ' '.repeat(m.length)), clause = meant.slice(Math.max(...[...meant.matchAll(/[,;:]| but | sondern | sino | mais /g)].map((m) => m.index + m[0].length), 0))
  const last = [...clause.matchAll(BEFORE)].at(-1)
  if (last && (clause.slice(last.index + last[0].length).match(/[a-z0-9$]+/g) ?? []).every((w) => BETWEEN.has(w))) return true
  if (LISTED.test(meant)) return true
  const behind = after.replace(YES, (m) => '~'.repeat(m.length))
  return AFTER.some((re) => re.test(behind)) || (!timed && NOT_THEM.test(behind))
}

// ---- A piece of the game ---------------------------------------------------------

const MINE = '(?:(?:their|your|his|her|my|its|lost|old|dropped|more|a|an|some|the|all|sold) )*'
/** "Players buy back their weapons" is a shop in the game. */
const THINGS = new RegExp(`^ (?:in(?! the (?:first|last))(?= (?:for|to|after|with|when|at|if)(?![a-z])| *$|[,.])|${MINE}(?:weapons?|guns?|items?|gear|lives|life|health|hearts?|armou?r|ammo|cards?|cars?|skins?|pets?|swords?|respawns?|players?|teammates?|stuff|things?|loot|bases?|land|lands|houses?|hero(?:es)?|characters?|champions?|units?|souls?|castles?|cit(?:y|ies)|territor(?:y|ies)|kingdoms?|planets?|ships?|time|turns?|troops|fighters?|propert(?:y|ies)|towers?|farms?|animals?|freedom|way)(?![a-z]))`)
/** What can stand behind it when it is about the coin. */
const COIN_NEXT = new RegExp(`^(?: (?:all|some|more|half|the|our|my|its|own|a|lot|bit|tiny|little|small|few|part|of|as|much|many|and|burn|burns|worth|up|to|with|for|using|from|about|around)(?![a-z])| ?[$%]| ?\\$?\\d[\\d.,]*(?:k|m)?(?![a-z]))*(?: *$| *[^a-z0-9 ]| (?:${COIN}|dips?|bags?|sol|usdc?|dollars?|bucks|percent|fees?|treasury|tax|money|volume|every|each|when|whenever|if|after|on|once|twice|per|at|by|hourly|daily|weekly|monthly|automatically|auto|until|unless|only|always|often|regularly|constantly|now|please|happens?|runs?|should|will|must|is|are|then|while|in|that|so|as|or|plus|also|goes|gets?|cada|chaque|jede[nrsm]?|alle|y|und|et|e|de|der|des|da|do|del|von)(?![a-z]))`)
const SOMEBODY = 'players?|people|users?|gamers?|he|she|everyone|everybody|anyone|anybody|someone|somebody|who|enem(?:y|ies)|zombies?|bots?|hero(?:es)?|merchants?|vendors?|shopkeepers?|jugadores|spieler|joueurs'
const MAY = '(?: (?:can|cannot|not|never|do|does|could|may|might|must|should|has|have|need|needs|will|would|to|able|want|wants|also|then|always|get|gets|is|are|be|allowed|let|lets))*'
/** "100 players buy back" counts them, "players buy back" is what they do. */
const PLAYERS = new RegExp(`(?<!\\d (?:new |unique |more |other )?)(?<![a-z])(?:${SOMEBODY})${MAY} *$`), YOU = new RegExp(`(?<![a-z])(?:you|they)${MAY} *$`)
/** "Buybacks", and not "buy back", which somebody does. */
const NOUN = /^(?:b(?:uy|y)-?bac?ks?|buy backs)/
const BUTTON = /^[ -](?:options?|buttons?|menus?|shops?|stores?|phases?|screens?|cooldowns?|abilit(?:y|ies)|prices?|costs?|stations?|machines?)(?![a-z])/
const IN_A_SHOP = has('hero(?:es)?|moba|dota|pawn ?shops?|pawn|poker|merchants?|vendors?|shopkeepers?|tycoon|stock market|share price|dividends')
/** "Burn tokens to forge weapons", "burn coins in the furnace". */
const PLACE = /^ (?:lying|that|which|from the|behind|around|near|under|in|into|inside|on|onto|at|to|for|as|with|down|alive)(?! (?:every|each|\d|midnight|noon|fees|(?:the |our )?(?:fees?|treasury|tax|money|end|first|last|chain)|all|half|reduce|lower|cut|shrink|decrease|support|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|x)(?![a-z]))(?![a-z])/
const BURNING_THINGS = /^(?: (?:it|them|him|her|you|enem[a-z]*|the|an?|your|their|through|for|when|if|while|until|you)(?![a-z])| (?:fall|drop|rain|fly|chance|damage|speed|effect|bonus|rate|resist[a-z]*)[a-z]*(?![a-z]))/

/** This is a game whatever stands around it, also with a no: "players can never buy back their weapons". */
const surely = (word: string, before: string, after: string) => new RegExp(`^(?:${BUY})$`).test(word)
  ? THINGS.test(after) || /^ for (?:lost|dead|fallen|your|their)(?![a-z])/.test(after) || /(?:hero(?:es)?|champions?) *$/.test(before) || (!NOUN.test(word) && PLAYERS.test(before))
  : !new RegExp(FEES).test(word) && PLAYERS.test(before)

function game(word: string, before: string, after: string, all: string, bought: boolean): boolean {
  const money = MONEY.test(all), timed = TIMED.test(all)
  if (new RegExp(`^(?:${BUY})$`).test(word)) {
    // Nobody burns what he has bought back in a game.
    const known = money || timed || /burn/.test(word)
    const noun = NOUN.test(word)
    if (!noun && !known && YOU.test(before)) return true
    if (/ (?:it|them) +bac?k/.test(word)) return !(known && new RegExp(`(?<![a-z])${COIN}(?![a-z])`).test(before))
    if (!known && (BUTTON.test(after) || IN_A_SHOP.test(all))) return true
    return !noun && !known && !COIN_NEXT.test(after)
  }
  if (new RegExp(FEES).test(word)) return false
  const known = money || timed
  if (!money && YOU.test(before)) return true
  // "The volcano burns tokens", and not "the treasury burns tokens" or "each headshot burns tokens".
  if (!money && /^burns /.test(word) && /(?<![a-z])(?:the|an?|your|his|her|its|their) (?!(?:game|pot|contract|system|project|protocol|platform|site|fund|budget|team|creator|dev|coin|token)s? )[a-z]+ *$/.test(before)) return true
  // A buyback stands in the same sentence, so the burning belongs to it, unless it happens at some place of the game.
  if (bought) return PLACE.test(after) && !money
  if (/ (?:it|them)$/.test(word)) return !(money && /(?<![a-z])(?:buys?|buying|bought)(?![a-z])/.test(before))
  if (BURNING_THINGS.test(after) || (PLACE.test(after) && !money)) return true
  if (/%/.test(word)) return !(known || has('prizes?|buybacks?|events?|contests?').test(all))
  if (/^burn rate|^burning .*supply/.test(word)) return !money
  if (/^supply|^burning/.test(word)) return !known
  if (/\d/.test(word)) return !known
  return !(known || EACH.test(all))
}

// ---- Both ----------------------------------------------------------------------

export interface Hit { at: number; end: number; is: 'yes' | 'no' | 'game' }
const squeeze = (s: string) => s.replace(/ {2,}/g, ' ')
/** Every place of a sentence that speaks of buying back or burning, and what it means there. */
export function meant(low: string): Hit[] {
  const found = [...low.matchAll(HITS)], out: Hit[] = []
  // What is bought first: "buy back every hour and burn the tokens" is one thing.
  const buys = new RegExp(`^(?:${BUY})$`), order = [...found].sort((a, b) => Number(buys.test(b[0])) - Number(buys.test(a[0])))
  for (const m of order) {
    const at = m.index, end = at + m[0].length, before = squeeze(low.slice(0, at)), after = squeeze(low.slice(end)), all = `${before} ~ ${after}`, word = squeeze(m[0])
    const is = surely(word, before, after) ? 'game' : refused(before, after, TIMED.test(all)) ? 'no' : game(word, before, after, all, out.some((h) => h.is === 'yes')) ? 'game' : 'yes'
    out.push({ at, end, is })
  }
  if (!found.length) {
    // "Not a single coin is burned."
    const joined = /(?<![a-z])nobuy-?bac?ks?(?![a-z])/.exec(low)
    if (joined) return [{ at: joined.index, end: joined.index + joined[0].length, is: 'no' }]
    // "No burn, no tax"
    const none = new RegExp(`(?:^|[,.;:(]|(?<![a-z])(?:and|with|but|y|und)) *(?:no|zero|without|keine?|sin|sans|sem) (?:auto(?:matic)? )?burn(?:s|ing)?${END}`).exec(low)
    if (none) return [{ at: none.index, end: none.index + none[0].length, is: 'no' }]
    const m = new RegExp(`(?<![a-z])(?:coins?|tokens?|supply) (?:will be |should be |is |are |gets? |be )?(?:burned|burnt|bought back|verbrannt|quemad[oa]s?)(?![a-z])`).exec(low)
    if (m && refused(squeeze(low.slice(0, m.index)), '', false)) out.push({ at: m.index, end: m.index + m[0].length, is: 'no' })
  }
  return out.sort((a, b) => a.at - b.at)
}
/** Fast, and true for much that is none. Without it there is nothing to read. */
export const MAYBE = /bac?k|burn|bought|repurch|recompra|rach|ruck|quema|brul|verbrenn|verbrannt/i
