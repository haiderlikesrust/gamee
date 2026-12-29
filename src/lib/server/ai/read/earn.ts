import type { Loose } from '../../../brief'
import { blankEconomy, type Terms } from '../../../rules'
import { COIN_SUPPLY, ruleSchema, type Moment, type Rule, type When, type Without } from '../../../types'
import { elsewhere } from './elsewhere'
import { couldCost, NEW_THOUGHT, selfIn, verdictOn, type Names } from './frame'
import { newId } from './index'
import { held, limitsIn, saysEvery, type Limit, type LimitIn } from './often'
import { readContest, takeTime } from './times'
import { concepts, hasVerb } from './moments'
import { ABOUT, ACTING, ACTS, AUX, GET, GIVE, YOU } from './pay'
import { isAgainst, readWhen } from './when'
import { Clause, flat, isHindi, NUM, NUM_AT, toNumber, writtenOut } from './words'

// Finds what players earn in a description of a game: "every wave u clear pays 50 $DUST and at night
// it gets foggy". People write it in any order and without a comma, in the middle of something else.
// So it does not look for sentences. It looks for an amount of coins, then for the words of paying
// next to it, and then on both sides for a moment that this game has. What stands around the moment
// must not change it: "without rage" or "in under 20 seconds" makes it something else, and then it
// stays in the words of the creator. A payment that nobody promised is worse than one that is missed:
// prices, losses, stories, jokes and prizes for the best are left alone.

export interface Earning {
  /** Null when no amount was said. Then only the moment is known, and the page asks how many. */
  rule: Rule | null
  moment: Moment | null
  /** The words it stands on, as they were written. */
  quote: string
  /** What the site makes less of than was asked for, in short sentences. */
  notes: string[]
  /** Where it stands, in the text with short forms written out. */
  at: number
  end: number
}
/** vague: it only says in general that there are coins to earn, so it is enough when anything about them is asked or offered. */
export type Spoken = Loose & { vague?: true }
export interface Earnings {
  found: Earning[]
  /** Amounts that no rule was made of. sure: the words around it say that it is no payment, like a price, a loss or a story. few: somebody gets it, but not everybody who does it, like the best or the first. */
  refused: { at: number; coins: number; sure: boolean; few?: true }[]
  /** Coins that players shall get, but not what for. In the words of the creator. */
  unclear: string[]
  /** The last net: what could be meant for players and is in nothing above. The page says it back and asks. A price, a loss or a story that was recognised is never in it. */
  loose: Spoken[]
  /** What a few words of this text mean in this game, or null when they are not understood completely. */
  means: (words: string) => When | null
}

/** Whether these words are about a price, a loss, a story, a joke or a prize for the best, and not about something that everybody can earn. */
export function noPayment(words: string): boolean {
  const { low } = Clause.of(writtenOut(words))
  return [SOLD, STORY, JOKING, LATER, SHOW, BEST].some((re) => re.test(low)) || [...low.matchAll(new RegExp(`(?<![a-z0-9~$.,§#])${NUM_AT}`, 'g'))].some((m) => { if (!/\d/.test(m[0]) && !/^ ?(?:coins?|tokens?|\$)/.test(low.slice(m.index + m[0].length))) return false; const near = low.slice(Math.max(0, m.index - 150), m.index); return NOT_PAID.test(near) || PRICE.test(near) || TAKEN.test(low.slice(m.index + m[0].length).replace(/^ ?[a-z$]+/, '')) })
}

/** A long description has a few of them, never dozens. */
const MOST = 24, REACH = 26
/** Coins for one moment that nobody means. */
const JOKE = COIN_SUPPLY / 10

// ---- Words of paying ------------------------------------------------------------------------

const WHO = `(?:(?:${YOU}|he|she|it|we|i|that|this|which|there|(?:your|the|their|his|her) (?:wallet|bag|account|balance)|se|el|ella|il|elle|on|er|sie|man|du|ele|ela|tu|es) )?`, GAME = '(?:(?:the|this) (?:game|coin) )?'
const AND = '(?:[ ,=:;&+-]|(?<![a-z0-9])(?:and|then|so|or|y|et|und|e|dann|alors|entonces|entao)(?![a-z0-9]))*'
const LINK = new RegExp(`(?<![a-z0-9])(${AND})(?:(?:${GAME}|${WHO})${AUX}(${GIVE})|${WHO}${AUX}(${GET}))(?:(?<=reward(?:s|ing|ed)?) (?:${YOU}|(?:the |every |each |all )?(?:drivers?|racers?|runners?|riders?|fighters?|hunters?|builders?|miners?|survivors?|gamers?|folks|ppl)) with| (?:to )?${YOU})?${ABOUT} *$`)
/** "... and the crowd throws you 40 coins": somebody in the story hands it over. */
const THIRD = new RegExp(`(?<=(?:and|then|,) *)(?:the|an?|your|his|her|their|my|some) (?:[a-z]+ ){1,2}${AUX}(?:${GIVE})(?: (?:to )?${YOU})?${ABOUT} *$`)
/** "You get a card pack and 500 coins": something else is given with them. */
const WITH_IT = /^(.* )(?:an?|one|some|\d+) [^|,=]{2,40} (?:and|plus|&|\+) *$/
const SIGN = new RegExp(`(?:([=])|([:,-])|(?<![a-z0-9])(?:its |it is |thats |that is |that )?(is|are|be|its|thats|equals?|means?|son|es|sind|ist|sont|est|sao))${ABOUT} *$`)
const FOR = new RegExp(`(?<![a-z0-9])(?:for|por|pour|fur|against|at)${ABOUT} *$`)

/** "If each wave gave 25 coins" is a wish. "Every king got 500 coins" was long ago. */
const WISHED = '(?<!(?<![a-z])(?:if|when|whenever|would|wish|love|imagine|like)(?![a-z])[^|,]{0,40})'
/** Right in front of a number these say that nobody gets it: a price, a loss, a thing that is there or that was. */
const NOT_PAID = new RegExp(`(?<![a-z0-9])(?:(?:asks?|asking|begs?|begging|calls?) (?:${YOU} )?for|demands?|demanding|(?:max(?:imum)?|limit|cap|daily|weekly|total|budget)(?: [a-z]+){0,4}(?: (?:is|are|be|of|at|to|=|:))+|costs?|costing|loses?|losing|lost|steals?|stealing|stole|takes? away|taking away|deducts?|burns?|eats?|charges?|spends?|spending|spent|trad(?:es?|ing)|swaps?|swapping|exchang(?:es?|ing)|donates?|invests?|fines?|taxes|bills?|robs?|mugs?|sues?|drains?|strips?|(?:takes?|taking|took|grabs?|loots?|snatch(?:es)?) (?:away )?(?:all )?(?:your|their|his|her|my|our)|half (?:of )?(?:your|their)|needs?|needing|wants?|requires?|owes?|owns?|holds?|holding|has|have|had|having|${WISHED}(?:got|earned|gave)|(?<!(?:is|are|be|its|it s|thats|that|each|also) )worth|(?<!(?:game|coin|we|i|site|should|will|would|you|can) )offers?|bets?|betting|won|stores?|carries|carrying|contains?|hides?|hiding|cuestan?|coutent?|kosten?|kostet|custam?|verlier\\w*|quitan?|perd\\w*|pierd\\w*|no|not|never|without|kein|keine|ohne|sans|sin|sem|hidden|minus|start(?:s|ing)? with|begin(?:s)? with|(?<!(?:get|gets|getting|be|is|are|been|being|will be|got) )(?<=[a-z0-9] )paid)(?: ${YOU})?${ABOUT} *$`)
/** The same, unless somebody is "rewarded with" it. */
const A_THING = new RegExp(`(?<![a-z0-9])(?:of|with|from|than|the|his|(?:wants?|needs?|keeps?|guards?|protects?|hides?) its|their|my|these|those)${ABOUT} *$`)
const PRIZE_OF = /(?<![a-z0-9])(?:rewards?|bonus|prize|payout|payment) of ?$/
/** "You pay 20 coins" is a price, and "the game pays 20 coins" is not. */
const PRICE = new RegExp(`(?<![a-z0-9])(?:you|they|he|she|players?|losers?|everyone|everybody|people|to|must|have to|has to)(?: (?:must|have to|has to|need to|can|should|will|would|to|all|both|each))* (?:pays?(?: up)?|(?:puts?|places?|lays?|chips?|stakes?|risks?|inserts?|leaves?|sets?|adds?|throws?|spends?)(?: in| down| up)?)${ABOUT} *$|(?<![a-z])(?:you|players?) (?:drops?|forfeits?|gives? (?:up|away)|hands? over)${ABOUT} *$`)

// Right behind the amount.
const BEHIND = new RegExp(`^(?:[ ]*(?:each(?! (?:time|[a-z]))|(?:every|each) ?time(?= ?(?:$|[|,.?!()]))|extra(?! [a-z])|on top|in total|instantly|straight|directly|bonus|as an? (?:reward|bonus|prize)|rewards?|(?:to|for) (?:${YOU})(?! (?:who|that|with))|(?:for|to|in|into) (?:your|their|his|her|the) (?:own )?(?:wallet|bag|pocket|account)s?|(?:will be |should be |are |is |get |gets |goes? |go )?(?:paid|given|sent|awarded|yours|added)(?: out)?|(?:goes?|lands?|hits?|drops?|flies|fly|comes?) (?:in |into |to |on |straight |right )*(?:your|the|their|his|her) (?:wallet|bag|pocket|account|balance)s?|pro stuck|cada uno|chacun)(?![a-z0-9]))+`)
const TAKEN = new RegExp(`^ ?(?:(?:are|is|get|gets|be|will be) )?(?:gone|lost|taken|stolen|back(?! (?:to|for) (?:the )?(?:players?|you|them|everyone))|off|away|less|hidden|burned|burnt|fee|fees|entry|to (?:enter|join|play|start|build|place|craft|begin|unlock|open|respawn|revive|continue|buy|spend|use|skip|get|upgrade|refill|try|pay|race|bet)|from (?:you|them|him|her|the players?|every)|of (?:yours?|theirs|his|hers|the|his|my|our)|in the (?:shop|store|walls?|world|sky|background|bank|vault|chest)|a? ?(?:piece )?in the shop|zuruck|de vuelta)(?![a-z0-9])`)
/** "30 coins a race to enter", "30 coins a round from every player": what they have to pay to get in. isPaidOut() in ask/locks.ts asks the same for the lock. */
const TO_GET_IN = /^ ?(?:a|an|per|every|each|for (?:a|an|every|each)) (?:race|run|game|round|match|try|turn|play|ride|battle|fight|session|attempt|person|player|head)[ ,|:-]*(?:(?:just|only) )?(?:to (?:enter|join|play|start|race|ride|get in|get into|take part|participate|compete|be in|try)|(?:as|for) (?:an? |the )?(?:entry|entrance|fee|buy ?in|stake|bet|ante|ticket)|(?:that|this|which)(?: is|'?s) (?:the |an? )?(?:entry|entrance|fee|price|ticket|buy ?in)|(?:from|by) (?:every|each|all|any|the) (?:[a-z]+ )?(?:players?|racers?|people|persons?|one))(?![a-z0-9])/
const OPENS = 'whenever|when|if|once(?= (?:you|they|he|she|we|the|an?|somebody|someone|players?|all|every|[a-z]+ing) )|as soon as|every ?time(?: that)?|each time(?: that)?|any ?time|after(?! (?:that|this|it)(?![a-z]))|upon|whoever|(?:any|every|some)(?:one|body) (?:who|that)|(?:(?:all|the|those|any|each|every|a|an) )*(?:players?|people|persons?|those|ones?|guys?) (?:who|that)|for (?=[a-z]+ing )|by (?=[a-z]+ing )|'
  + "cada vez que|siempre que|cuando|si|en cuanto|quien(?:es)?|(?:el|los) (?:jugador(?:es)? )?que|quand|lorsqu(?:e|')|des que|chaque fois que|celui qui|ceux qui|wenn|falls|sobald|wer|immer wenn|jedes mal wenn|quando|se|sempre que|quem|assim que"
const EVERY = 'every|each|per|any|cada|chaque|jede[nrsm]?|pro|a cada|ogni'
/** Behind the amount: what it is for. */
const WHY = new RegExp(`^[ ,]*(?:(?:goes?|go|will go|should go) )?(?:(?:but |and )?only )?(?:(?:to|for) (?!(?:every|each) (?:single )?one (?:(?:that|which) )?(?:you|they|he|she) )(?:(?:the|all|any|every|each) )?(?:one|ones|players?|people|person|guys?|everyone|everybody|anyone|anybody|somebody|someone|those|whoever)(?: (?:who|that|with|to))? |to (?:the |a |every |each )?(?=winn|kill|champ)|to whoever |(?:(?:for|fur|por|pour|para|per|pro|par|a|an|at|on|by|upon|x|with(?= (?:every|each) ))(?![a-z0-9]) |\\/ ?)(?=[a-z0-9])|(?=(?:${EVERY}|${OPENS}|first(?= [a-z]))(?![a-z0-9])))`)

/** A verb of getting behind the amount: "wer den Boss besiegt 500 Münzen bekommt". */
const LATE = '(?:(?:guadagn[a-z]+|kriegt|kriegen|bekommt|bekommen|erhalt|erhalten|verdient|verdienen|gewinnt|gewinnen|kassiert)(?: (?:er|sie|man|jeder|der spieler))?(?: von (?:mir|uns))?|(?:mil(?:ega|enge|te|ta|ti)|jeet(?:ega|enge|ta|te)|kama(?:ega|enge|ta|te)|paye(?:ga|nge))(?: hain?)?)'
const A_WIN = /(?<![a-z])(?:each|every|per|any|1|one) wins? *$/
const LATE_VERB = new RegExp(`^ ?${LATE}(?![a-z])`)
/** "Every apple puts 2 coins | in my wallet", and never "you put 2 coins in the machine". */
const PUTS = /(?<![a-z])(?<!(?:you|they|he|she|players?|people|everyone|everybody|to) (?:(?:must|have to|has to|need to|can|should|will) )?)(?:(?:should|shall|will|would|must) )?(?:puts?|lands?|slides?|drops?|adds?|pops?|pours?)(?: another| an? extra)? *$/
const IN_MY_BAG = /^ ?(?:straight |right |directly )?(?:in|into|to|onto|on) (?:my|your|their|his|her|our|the) (?:own )?(?:wallet|bag|pocket|account|balance|purse)s?(?![a-z])/
/** "50 coins fly into your pocket", "300 coins to whoever does it", "a bounty of 80 coins". */
const COMES = new RegExp(`^ ?(?:(?:(?:will|should|must|shall|can) )?(?:be |are |is |get |gets |go |goes )?(?:instantly |straight |directly )?(?:paid|given|sent|awarded|added|yours|theirs)(?![a-z])|(?:[a-z]+ ){0,3}(?:in|into|to|on|onto|inside) (?:your|their|his|her|my|our|the|that) (?:[a-z]+ )?(?:wallet|bag|pocket|account|balance|purse|hands?)s?(?![a-z])|(?:for|to) (?:whoever|${YOU})(?![a-z])|(?:as )?(?:an? |the )?(?:rewards?|bonus|bounty|prize|payout|richer)(?![a-z])|${LATE}(?![a-z]))`)
const REWARD = new RegExp(`(?<![a-z])(?:rewards?|bounty|bounties|prize|payout|bonus)(?: (?:of|is|are|for [^|,.]{3,40}))?[ :=]*${ABOUT} *$`)
const VAGUE = /^(?:counts?.*|adds?|makes?|making|takes?|claims?|collects?|farms?|banks?|cash.*|gan.*|lleva.*|leva.*)$/
/** "5000 coins every second", "9000 coins for opening the game": nobody plays for that, so it is told and not offered. */
const NO_PLAY = /^(?:every |each |a |per |you |they |the player |players? |somebody |everyone |for )*(?:seconds?|minutes?|hours?|moments?|ticks?|frames?|(?:open|launch|load|start|visit|enter|download|join|share|tweet|retweet|follow|like|subscribe|log|sign|connect|invit|breath|exist|stand|wait|do|just)(?:s|e|es|ing)?(?: (?:in|up|on|into|to|the|a|an|our|my|your|this|nothing|around|still|and|friends?|wallet|game|site|page|website|link|discord|telegram|twitter|x|tg|chat|group|app|coin|every|day|here|there|it|about))*)$/
/** "Bring a friend and both of you get 100 coins": no game can see who brought whom. */
const INVITES = /(?<![a-z])(?:(?:invit|refer|recruit|convid)[a-z]* (?:[a-z]+ ){0,3}(?:friends?|budd(?:y|ies)|mates?|homies|people|players?|amig[oa]s?|amis?|freunde?n?)|bring(?:s|ing)? (?:an?|some|new|your|\d+) (?:new |real |other )*(?:friends?|budd(?:y|ies)|mates?|homies|people|players?)(?= (?:and|you|they|both|in|into the game|here)(?![a-z])| *$))/
const PAYS_AT_END = new RegExp(`(?<![a-z])(?<!(?:your|his|her|their|my|the|bare|own|each|every|per|single|a) )(?:${GIVE}|${GET}|reward(?:s|ed|ing)?)(?: (?:to )?${YOU})?(?: with)?${ABOUT} *$`)
/** Whether words can stand behind "When" in a rule that the AI has to build: something that is done, and nothing about who pays whom. */
export function canBeWhen(words: string): boolean {
  const low = Clause.of(words).low.trim()
  if (low.split(/[^a-z0-9]+/).every((w) => !w || OPENERS.has(w) || HOLDS.has(w) || /^(?:right|now|here|today|once|always|every|each|all|any|time|times|when|if|day|instantly|directly|again|later|soon|ones?|single|both|such)$/.test(w))) return false
  return words.length >= 4 && words.length <= 200 && /\p{L}{3}/u.test(words) && !NO_PLAY.test(low) && !PAYS_AT_END.test(low) && !/^(?:(?:it|this|that) )?(?:works?|happens?|counts?)$|^(?:(?:you|they|he|she|someone|somebody|the player) )?(?:(?:make|do|get|manage|have)(?:s|es)? )?(?:it|him|her|them|one|that|this)$/.test(low)
}
/** Whether the words around a number of coins say that somebody receives them. For a number that only a model calls a payment, this has to be said. */
export function isReceived(low: string, coins: { at: number; end: number }): boolean {
  const from = Math.max(...['|', '.', '!', '?', '\n', ';'].map((x) => low.lastIndexOf(x, coins.at - 1) + 1)), front = low.slice(from, coins.at).replace(/\$ ?$/, '')
  const link = LINK.exec(front), verb = link?.[2] ?? link?.[3]
  // "Pay 10 coins to run on" is a price as long as nobody is named who gets them.
  const priced = verb === 'pay' && /(?:^|[|,.:(]|(?<![a-z])(?:and|then|or|can|to)) *pay *$/.test(front)
  return (!!verb && !priced && !VAGUE.test(verb)) || THIRD.test(front) || REWARD.test(front) || COMES.test(low.slice(coins.end))
}

const RUN = '(?:race|match|game|round|run|duel|fight|battle|time|try)'
const RUNS = new RegExp(`^ ?(?:(?:every|each|per|a|an) )?(?:single )?${RUN} *$`), EACH_RUN = new RegExp(`^ ?(?:every|each|per|a) (?:single )?${RUN}(?![a-z])`)
/** "Every apple i eat puts 2 coins in my wallet": whoever writes it speaks as the player there. */
const I_PLAY = new RegExp(`(?<![a-z])(?:${EVERY}|${OPENS})(?![a-z])[^|]{0,40}?(?<![a-z])i (?!(?:want|need|would|will|am|have|had|make|launch|pay|own|hold|think|guess|mean|dont|do)(?![a-z]))[a-z]{3,}`)
const asPlayer = (low: string, s: { from: number; to: number }, a: { at: number; end: number }) => (I_PLAY.test(low.slice(s.from, a.at)) ? low.slice(0, a.end) + low.slice(a.end, s.to).replace(/(?<![a-z])my(?![a-z])/g, 'ur') + low.slice(s.to) : low)
/** What stands behind a moment and makes it another one. */
const CHANGES = /^ ?(?:without|with|using|in|under|within|before|while|unless|only|except|from|at|of|by|on|off|that|who|which|where|against|during|until|but only|if|when|no|not|and (?!then|you|they|the|there|every|each|at|it|also|so|make|we|i|its|a|in|some|people|players)|or|ohne|mit|sin|con|sans|avec|sem|com|as long as|afterwards)(?![a-z0-9])/
/** Words in front of a moment that belong to it, so that it cannot begin there. */
const HOLDS = new Set('without with using to from by of in on at into under over before during not no never only than or nor like as about between against vs until till while the a an your his her their its my this these those all ohne mit sin con sans avec sem com sur dans en im is are was be being almost nearly try trying want wants can cannot do does'.split(' '))
/** What it is stands in front of it: "Headshots only game. Each one drops 5 coins." */
const EACH_ONE = /^(?:for )?(?:every|each)(?: single)? (?:one(?: of (?:them|those|these))?|of (?:them|those|these))$/
/** In front of a wish, and says nothing about it. */
const OPENERS = new Set('ok okay so also even and but then plus btw please yeah yes oh well basically rule rules reward rewards economy earning earnings payout payouts coins coin tokens i we want would like let lets have it that be there should for the game idea pay pays give gives get gets with rewarded only just you players player people they who und y et e pues also dann bitte kaching boom bam wow'.split(' '))

const IS_THERE = /^(?:and |but |so )?(?:there (?:is|are|will be) |(?:(?:the|your|our|my|all|every|each) )?(?:[a-z]+ )?(?:is|are) (?:an?|the|some|like) (?!(?:winner|champion|first|last|best|one|only|number)(?![a-z])))/
/** "crossing", "taking", "winning": the verb without its ending. */
const baseOf = (v: string) => [v, `${v}e`, v.slice(0, -1)].find((x) => ACTS.includes(x) && (x !== v.slice(0, -1) || v.at(-1) === v.at(-2)))
/** The first half of a rule, so that it reads well behind "When": "you feed a sheep", "the player saves the cat". */
export function asCondition(words: string): string {
  // At the start of a sentence: "Fill a comb with honey: 60 coins".
  const s = words.replace(/\s+/g, ' ').trim().replace(/^[A-Z](?=[a-z]+ )/, (c, _i, all: string) => (ACTS.includes(/^[a-z]+/i.exec(all)![0].toLowerCase()) || DO_IT.test(all.toLowerCase()) ? c.toLowerCase() : c)), first = /^[a-z]+(?= )/.exec(s)?.[0] ?? '', base = first.endsWith('ing') ? baseOf(first.slice(0, -3)) : undefined
  // "Last place" and "trick score over 10k" are things, although both words are also something to do.
  if (/^last (?!\d|a |an |the |for |until |till |to |more |longer |all |one |two |three |five |ten |half )/.test(s)) return s
  if (/^(?:last|trick|end|finish|start|score|race|drift|jump|combo|level|fight) (?:place|score|line|boss|time|streak|combo|one|man|player|wave|round|level|bonus|points?|win)(?![a-z])/.test(s)) return s
  if (base) return `you ${base}${s.slice(first.length)}`
  // "Fill a comb with honey" is something to do, whatever the word is. "Half the enemies" and "with a sword" are not.
  if (DO_IT.test(s)) return `you ${s}`
  return ACTS.includes(first) ? `you ${s}` : ACTING.test(first) && ACTS.includes(first.replace(/(?:(?<=ch|sh|ss|x|o)es|s)$/, '')) ? `the player ${s}` : s
}
const DO_IT = /^(?!(?:you|they|he|she|we|i|it|that|this|who|when|if|half|all|both|with|without|after|before|during|until|for|from|at|in|on|by|of|to|under|over|than|not|only|just|such|what|like|and|or|but|every|each|per|is|are|was|has|have|quite|even|once|twice|against|through|into|upon|as|half|while|making|people|players?|boss|kills?)(?![a-z]))[a-z]{3,}(?<!ing|ed|(?<!s)s) (?:a|an|the|your|every|all|my) [a-z]/
/** "Tame a wolf = 100 coins" and "3rd = 50 coins" are wishes, "new hat = 100 coins" is a price. */
const acts = (word: string | undefined) => !!word && (ACTING.test(word) || /^(?:\d+(?:st|nd|rd|th)|second|third)$/.test(word))
/** A thing with a price, and nothing a player does. */
const SOLD = /(?<![a-z0-9])(?:(?<!(?:grab|find|take|collect|get|catch|pick up|steal|loot)(?:s|ing)? (?:an? |the |every |each |his |her |their )?)(?:(?:repair|first aid|med|medi|tool) ?kits?|hats?(?![ -]?tricks?))|shops?|stores?|skins?|outfits?|merch|costs?|prices?|priced|fees?|sale|buys?|buying|bought|purchas\w*|packs?|unlocks?|refills?|rent|entry|tickets?|subscri\w*|extra (?:lifes?|lives|try|tries|moves?|time|ammo|health)|(?<!(?<![a-z])(?:with|on|only|just) )(?:one|another) (?:more )?(?:try|life|chance)|continue|revive|respawn|spend|cosmetics?|tienda|boutique|laden|loja|kauf\w*|achet\w*|compr\w*|skip|reroll|upgrades? (?:your|the|a) (?:engine|car|kart|gun|weapon))(?![a-z0-9])/
/** What stands in shops, in games and elsewhere. "Torch 2 coins" is a price, and "S rank 250 coins" is not. */
const GOODS = /(?<![a-z])(?:(?:card )?backs?|tables?|(?:shot|hand|machine|laser|nail)? ?guns?|rifles?|pistols?|revolvers?|snipers? (?!kills?|shots?)|launchers?|rockets?|bombs?|grenades?|mines?|bullets?|ammo|arrows?|bows?|swords?|axes?|knives|knife|spears?|hammers?|shields?|armou?rs?|helmets?|gloves?|boots?|shoes?|sneakers|capes?|coats?|jackets?|shirts?|suits?|dress(?:es)?|clothes|outfits?|costumes?|masks?|glasses|crowns?|(?:top )?hats?(?![ -]?tricks?)|caps?|skins?|camos?|paints?(?: jobs?)?|colou?rs?|stickers?|decals?|horns?|wheels?|tires?|tyres?|spoilers?|engines?|turbos?|nitros?|brakes?|lights|neon|fuel|gas|petrol|oil|repairs?|kits?|medkits?|bandages?|potions?|elixirs?|scrolls?|spells?|wands?|torch(?:es)?|lamps?|lanterns?|beds?|chairs?|tables?|furniture|houses?|huts?|walls?|doors?|gates? (?:open|key)|towers?|turrets?|cannons?|archers?|mortars?|traps?|fences?|bridges?|upgrades?|levels? up|undos?|hints?|moves?|trays?|slots?|lives|life|hearts?|continues?|revives?|respawns?|retr(?:y|ies)|jet ?packs?|hover ?boards?|surf ?boards?|skate ?boards?|boards?|skis?|sleds?|bikes?|bicycles?|cars?|trucks?|vans?|boats?|planes?|helicopters?|horses?|saddles?|pets?|cows?|sheep|chickens?|pigs?|seeds?|picks?|pick ?axes?|shovels?|tools?|ropes?|tents?|blankets?|bread|soups?|food|meals?|meat|beers?|coffees?|teas?|sodas?|drinks?|water|snacks?|candy|tickets?|passes?|entr(?:y|ies|ance)|admission|rooms?|nights? in|hotels?|toll|maps?|tracks?|worlds?|characters?|hero(?:es)?|emotes?|dances? moves?|songs? packs?|magnets?|doublers?|boosters?|boosts?|power ?ups?|perks?|chests?|crates?|packs?|boxes|shop|shops|stores?|prices?|costs?|buy|rent|sale|antes?|stakes?(?! (?:through|into|to the|in the))|blinds?|cascos?|ruedas?|llantas?|motor(?:es)?|pinturas?|trajes?|sombreros?|espadas?|escudos?|armas?|vidas?|helme?|rader|reifen|farben?|hute?|schwert(?:er)?|schilde?|motoren|kostume?|leben|casques?|roues?|pneus?|moteurs?|peintures?|chapeaux?|epees?|boucliers?|capacetes?|rodas?|roupas?|chapeus?)(?![a-z])/
/** Somebody in the story says it, or it was long ago. */
const SPEECH = /(?<![a-z0-9])(?:says|said|saying|tells?|told|whispers?|shouts?|screams?|yells?|promis\w+|claims? that)(?![a-z0-9])/
const STORY = /(?<![a-z0-9])(?:legends?|lore|once (?:earned|got|upon)|in the (?:story|past)|(?:old|last|previous) (?:version|game|season)|(?:the|a|that|this) (?:movies?|films?|books?|anime|series|cartoon)|(?:the|that|this) song|think of|years ago|long ago|once was|used to|he lies|she lies|dreams?|a sign|the sign|poster|written|reads|dialogu\w+|quotes?|cartel|letrero)(?![a-z0-9])/
const JOKING = /(?<![a-z0-9])(?:jk|j\/k|just kidding|kidding|ha(?:ha)+h?|not really|as if|yeah sure|trillions?|gazillions?)(?![a-z0-9])/
const LATER = /(?<![a-z0-9])(?:maybe later|later (?:we|i|on)|coming soon|(?:maybe |perhaps )?in (?:season|v|version|phase|chapter|part) ?\d+|(?:in|with|for) (?:the |a )?(?:next|later|future|second) (?:season|update|version|phase|patch)|in the future|some ?day|not now|not yet|leave (?:it|that) out|decide later|for show|just for show|pure decoration|decoration|only (?:for|in|during) (?:that|this|the) (?:round|run|game)|not real(?= ?(?:$|[|,]|coins?|money|tokens?|ones?))|play money|fake (?:coins?|money|tokens?)|(?:coins?|money|tokens?) (?:is|are) fake|bets?|betting|wagers?|gambl\w*|(?:would|is|be) (?:way )?too (?:much|many|easy)|would be (?:stupid|dumb|bad)|should ?(?:not|n t|nt) (?:pay|give|get|earn|drop|reward)\w*|(?:do|does|will) not (?:pay|give|reward) (?:any |out |them )?(?:coins?|money))(?![a-z0-9])/
/** Coins that somebody sees, and does not get. */
const SHOW = /(?<![a-z0-9])(?:fly(?:ing)? (?:around|in the air|through|everywhere|out|by)|rain(?:s|ing)? (?:down|from)|fall(?:s|ing)? from the sky|in the air|spill\w*|just for the looks?|looks like)(?![a-z0-9])/
/** Only one can have it, or the best of a time. That is a contest, or nothing the site has. */
const BEST = /(?<![a-z0-9])(?:best|highest|fastest|longest|quickest|richest|strongest|biggest|most|top (?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twenty|fifty|hundred|players?|scores?|scorers?|runs?|people|spots?|places?|ranks?)|(?<!(?:on|at|to|over|near|from|reach) (?:the )?(?:very )?)top(?! of (?!the (?:day|week|hour|month|board|ranking|list)))|tops? (?:of )?(?:the )?(?:score ?)?(?:boards?|tables?|rankings?|lists?|charts?)|number one|leader ?boards?|ranking|ranked|tournaments?|contests?|competition|last (?:one|man|player) (?:standing|alive)|first (?:player|person|one|guy|\d+)(?: ever| of all| in the world)? (?:to|who|that)|first \d+ (?:players?|people|persons?|wallets?|guys?|users?)|mejor(?:es)?|meilleure?s?|beste[nr]?|melhor(?:es)?|(?:el|la|los|las|lo) (?:mayor(?:es)?|mas (?!de(?![a-z]))[a-z]+)|(?:le|la|les) plus (?!de(?![a-z]))[a-z]+|(?:der|die|das|den) (?:grosst|hochst|langst|schnellst|weitest|meist|groest)e[nrs]?|am (?:schnellsten|langsten|weitesten|meisten|hochsten|besten)|(?:o|a|os|as) (?:maior(?:es)?|mais (?!de(?![a-z]))[a-z]+)|(?:wer|quien|qui|quem) (?:[a-z]+ ){0,2}(?:zuerst|primero|en premier|primeiro))(?![a-z0-9])|# ?1(?![0-9])/

const WEAK_NUMBER = `${NUM}(?! ?(?:coins?|points?|pts|xp|hp|gold|%|percent|seconds?|secs?|s|minutes?|mins?|min|hours?|h|days?|times?|x|metres?|meters?|m|km|levels?|players?)(?![a-z0-9]))`

// ---- The text -------------------------------------------------------------------------------

const blank = (n: number) => ' '.repeat(n)
/** Words of their own, one letter away from a word of one of our games. "Winners get 500 coins" on a game with a "winter" is no slip. */
const REAL_WORDS = new Set(('winner winners winded leading landing loving levers lovers revels towels stores stoves stoned paused pasted parsed passer passen passes cleaned clearer though thorough trough thirsty placed played player players plated prayed prayer prayers picked packed pecked picker pickled stepping shopping stooping stopping '
  + 'stepped stooped stopped stopper compete competed competes clashing crushing racket rackets nearby nearly bottle bottles battle battles fright flight freight frying flying flaying barley barren snapped slapped swamped swapped roaches coding combing noting nothing mourning moaning opener openers opened caller culled '
  + 'attach arrived broker breads corned besten correr beater batten outran prefect finnish famish muzzle mistaken losing stones through thrown throws towers levels grafted crafter dogged docked fritter splints splats salved shaker shaved pained minster wither writer waiter summons budget').split(' '))
/** Vowels and doubled letters slip on a phone: "survies", "misstake", "upgradet". Only for long words, and only to a word of this game. */
function closest(word: string, known: ReadonlySet<string>): string | null {
  if (word.length < 6 || known.has(word) || REAL_WORDS.has(word)) return null
  for (const k of known) {
    if (k[0] !== word[0] || Math.abs(k.length - word.length) > 1 || k.length < 6) continue
    let i = 0
    while (i < k.length && k[i] === word[i]) i++
    let [a, b] = [k.length - 1, word.length - 1]
    while (a >= i && b >= i && k[a] === word[b]) { a--; b-- }
    if (a - i <= 0 && b - i <= 0) return k
    if (k.length === word.length && a - i === 1 && k[i] === word[a] && k[a] === word[i]) return k
  }
  return null
}
const COMMON = 'survive survives survived surviving enemies headshot headshots mistake mistakes upgraded reaction perfect beacon beacons creature creatures complete completes completed finish finishes finished reaches monster monsters everybody everyone without damage player players barrel shield puzzle puzzles'.split(' ')

/** What this one creator calls the enemies: "waves of bulldozers", "the enemies are drowned nurses". And the boss: "the boss is a giant mole". */
function namesIn(low: string): { foes: string[]; boss: string[] } {
  // "The big queen bug is the boss": any of the three can be the name later on.
  const three = [...low.matchAll(/(?<![a-z])(?:the|an?) ((?:[a-z]+ ){2,3})(?:is|as) (?:the |an? )?(?:(?:final|last|end) )?boss(?![a-z])/g)].flatMap((m) => m[1]!.trim().split(' ')).filter((w) => w.length > 3 && !/^(?:giant|huge|evil|angry|gigantic|last|final|other|next|first|that|this|with|from)$/.test(w))
  const names = (re: RegExp) => [...low.matchAll(re)].map((m) => m[1]!).filter((w) => w.length > 3 && !/^(?:enem|coin|token|with|that|from|ever|wave|very|more|really|like|level|people|player|friend|time|score|point|boss|your|them|this|and|real|other)/.test(w))
  const foes = [...new Set([...names(/(?:waves?|hordes?|groups?|swarms?|army|armies|packs?) of (?:(?:evil|angry|crazy|giant|undead|mad|wild|robot|tiny|big|hungry) )?([a-z]+s)(?![a-z])/g), ...names(/(?:protect|defend|save|guard)[^|,]{0,60} from (?:(?:evil|angry|crazy|giant|hungry|mad|the|waves of) )*([a-z]+s)(?![a-z])/g), ...names(/enem(?:y|ies) (?:are|r) (?:(?:all|just|evil|angry|crazy|giant|undead|mad|drowned|robot|tiny|big) )?([a-z]+s)(?![a-z])/g), ...names(/(?:vs|versus|against|fight|fighting) (?:(?:evil|angry|crazy|giant|undead|mad|robot|tiny|big|the|waves of) )*([a-z]+s)(?![a-z])/g)])].slice(0, 6)
  return {
    foes,
    boss: [...new Set([...three.filter((w) => !foes.includes(`${w}s`)), ...names(/boss(?:es)? (?:is|are|should be|called) (?:an? |the )?(?:(?:gigantic|giant|huge|big|evil|old|mad|angry) )*([a-z]+)(?![a-z])/g), ...names(/(?:the |an? )([a-z]+) (?:is|as) (?:the |an? )?(?:(?:final|last|end) )?boss(?![a-z])/g)])].slice(0, 5),
  }
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

interface Said { when: When; text: string }
interface Amount { at: number; end: number; coins: number }

/** Everything a player can earn in a text. What is asked for but not understood stays in its own words. */
/** A clause about somebody or something else than the player: "it turns night", "the screen shakes", "music stops". */
const WORLD_DOES = /^\W*(?:(?:and|then|so|now|while) )*(?:(?:it|he|she|they|everything|everybody|music|lights?|fireworks?|confetti)|(?:the|an?|his|her|its|their|all the) (?:[a-z]+ ){0,2}[a-z]+) (?!(?:is|are|was|were) (?:beaten|killed|dead|done|cleared|won|defeated))[a-z]+/
/** What only looks or sounds, and never decides whether somebody has done it. */
const SCENERY = /(?<![a-z])(?:(?:turn|get|go|become|grow)(?:s|es)? (?:all |very |really |super |to )?(?:night|day|dark(?:er)?|light|bright|black|red|cold|foggy|quiet|silent|loud(?:er)?|crazy|wild|out|off|on|boom)|(?:start|begin)s?(?: to)? (?:rain|snow|play|burn|shak|cheer|laugh|glow|flicker)(?:ing)?|(?:shake|explode|stop|cheer|scream|laugh|cry|roar|clap|flash|flicker|glow|rain|snow|play|fade|collapse|melt)s?|cries|flashes|blows? up|lights? up|falls? (?:down|apart|over))(?![a-z])/

export function earningsIn(prompt: string, moments: Moment[], options: { symbol?: string; economy?: Terms['economy']; without?: readonly Without[] } = {}): Earnings {
  const text = writtenOut(prompt.normalize('NFC')), clause = Clause.of(text)
  const terms: Terms = { symbol: options.symbol ?? 'coins', economy: options.economy ?? blankEconomy(), moments, without: options.without ?? [] }

  // One sign for each kind of border. Every change keeps the length, so a place here is the same place in the text.
  let low = clause.low.replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, (m) => '|'.repeat(m.length)).replace(/(?:-+|=+|~*)>|→|➜|➡/g, (m) => '='.padEnd(m.length)).replace(/\n|•|;|(?<= )(?<!(?:coins?|tokens?|\d) )\/(?= )|\.(?!\d)|!/g, '|')
    .replace(/'(?:ll|re|s|d|ve|m)(?![a-z])/g, (m) => blank(m.length)).replace(/[–—]/g, '-').replace(/[*_"`]/g, ' ')
    // A comma inside a number is no border.
    .replace(/(?<![\d.,])\d{1,3}(?:,\d{3})+(?![\d,])/g, (m) => m.replace(/,/g, '').padStart(m.length, '0'))
  // "I do not care about blood just make sure a headshot pays": there a new thought begins.
  low = low.replace(/(?<=[a-z] )(?<!(?:^|[|,:] ?)(?:and|but|so|or|then|please|also|ok|just|to|you|must|should|pls) )(?:just |please )?(?:make sure|be sure|(?:do not|dont|never) forget|keep in mind)(?: that)?(?= [a-z])(?! to)/g, (m) => `,${blank(m.length - 1)}`)
  low = low.replace(/(?<![a-z])((?:earn|get|grab|bag|win|make)(?:s|ing)?) (?:yourself|themselves|themself|himself|herself)(?= )/g, (m, verb: string) => blank(m.length - verb.length) + verb)
  // "The first one to cross the line gets 50 coins" wins that race, and is not the first of all.
  low = low.replace(FIRST_HOME, (m) => 'the winner'.padEnd(m.length))
  // "Make a racing game where the winner gets 500 coins": what kind of game it is stands in front of a border.
  low = low.replace(/(?<=(?<![a-z])(?:[a-z]*(?:games?|spiel|rennen|racer|shooter|simulator|platformer|parkour|sim)|juego|jeu|jogo|juego de [a-z]+|jeu de [a-z]+|jogo de [a-z]+|game [a-z]+) )(?:where|in which|donde|en el que|en el cual|wo|bei dem|in dem|ou|dans lequel|onde|em que|jisme)(?![a-z])/g, (m) => ','.padEnd(m.length))
  low = low.replace(/(?<![a-z])(?:(?:please )?(?:(?:do not|dont|never) forget|remember|keep in mind|note|make sure|be sure|mind you|fyi|just so you know|important|ps|also note|for (?:this|that) reason|that is why|because of (?:this|that)|in (?:this|my|the) game|as a (?:reward|bonus)|(?<=(?:^|[|,]) *)(?:ok |yo |so )?(?:real talk|hear me out|here is the thing|to be honest|no cap|not gonna lie|listen|honestly|trust me|i swear|tbh|ngl|fr|imo|bro|guys))(?: that)?)(?= [a-z])(?! to)/g, (m) => blank(m.length))
    // "Only the golem pays: 400 coins"
    .replace(/(?<=(?<!what |who |which |[a-z])(?:pays|gives|gets|earns|drops|receives|wins|worth)) ?:(?= ?\d)/g, (m) => blank(m.length))
  const symbols = [...new Set([...low.matchAll(/\$([a-z][a-z0-9]{1,9})(?![a-z0-9])/g)].map((m) => m[1]!).concat(/(?:ticker|coin|token)(?: name)? (?:is |= ?|called |named |: ?)?\$?([a-z][a-z0-9]{2,9})(?![a-z0-9])/.exec(low)?.[1] ?? [], TICKER.exec(prompt)?.[1]?.toLowerCase() ?? [], terms.symbol.toLowerCase().replace(/[^a-z0-9]/g, '') || []))].filter((s) => !/^(?:is|and|for|the|that|which|game|gets?|from|with|per|when|points?|wins?|will|should)$/.test(s))
  const french = (low.match(/(?<![a-z0-9])(?:tu|une|le|les|chaque|si|quand|pour|gagne\w*|donne\w*|est|dans|un|des|du|rapporte\w*|par)(?![a-z0-9])/g)?.length ?? 0) > 1 || /pièces?/i.test(text)
  const single = [...new Set([...low.matchAll(/\$([a-z])(?![a-z0-9])/g)].map((m) => `\\$${m[1]}`))]
  const unit = `(?:${single.map((x) => `${x}|`).join('')}\\$?(?:${symbols.map(esc).concat('coins?').join('|')})(?: coins?)?|coins?|tokens?|monedas?|fichas?|munzen?|moedas?|jetons?|monet[aey]|munten|koins?${french ? '|pieces?' : ''})(?![a-z0-9])`
  // "400m" and "3km" are metres, but not "10m coins".
  low = low.replace(/(\d ?)(m|km)(?![a-z0-9'])(?! ?(?:coins?|tokens?|\$))/g, (_, d: string, u: string) => `${d}${u === 'm' ? '\u0001' : '\u0002'}${u.length > 1 ? ' ' : ''}`)

  low = low.replace(new RegExp(`(?<=\\d ?(?:${unit}) ?)(?:per head|a head|per piece|a piece|apiece|a pop|per item)(?![a-z0-9])`, 'g'), (m) => 'each'.padEnd(m.length))

  const { foes, boss } = namesIn(low), own = new Set([...COMMON, ...moments.flatMap((m) => [m.label, m.key.replaceAll('-', ' '), ...(m.also ?? [])]).join(' ').toLowerCase().match(/[a-z]{6,}/g) ?? []])
  const ideas = new Set(moments.flatMap((m) => [...concepts(Clause.of(m.label))].filter((x) => !hasVerb(new Set([x])))))
  const names: Names = { foes: [...foes, ...boss], self: selfIn(low) }
  const one = (w: string) => w.replace(/s$/, ''), me = [...names.self].filter((w) => !foes.some((f) => one(f) === w) && !boss.includes(w) && !HOLDS.has(w)), SELF = `(?:runners?|drivers?|riders?|pilots?|hero(?:es)?|gamers?|characters?|survivors?|shooters?|fighters?|adventurers?${me.map((w) => `|${esc(w)}s?`).join('')})`
  /** "The towers are cows", "the rival is a king": from then on a cow is a tower. */
  const also = [...low.matchAll(/(?<![a-z])(?:(?:the|your|all|our|his|her) )?([a-z]{3,}) (?:is|are|r) (?:all |just |really |called )?(an? |the |some )?(?:(?:evil|old|big|giant|huge|tiny|angry|crazy|small|undead|mad) )?([a-z]{4,})(?=$| ?[|,.(]| (?:that|who|which|with|and|from|in|of|on|but)(?![a-z]))/g)]
    .filter((m) => (m[2] || (/s$/.test(m[1]!) && /[^s]s$/.test(m[3]!))) && !/^(?:coins?|tokens?|players?|you|they|there|that|this|what|here)$/.test(m[1]!) && ideas.has([...concepts(new Clause(one(m[1]!)))][0] ?? '') && ![...concepts(new Clause(one(m[3]!)))].some((x) => ideas.has(x))).map((m) => [one(m[3]!), one(m[1]!)] as const).slice(0, 6)
  const known = new Map<string, Said | null>()
  /** What a few words mean in this game, when every one of them is understood. */
  const meant = (part: string): Said | null => {
    const at = part.trim()
    if (!at || at.length > 160) return null
    // "You are a robot", "there is a boss": it says what there is, and nothing happens.
    if (IS_THERE.test(at)) return null
    if (known.has(at)) return known.get(at)!
    let s = at.replace(/\u0001/g, ' metres').replace(/\u0002/g, ' km').replace(/[a-z]{6,}/g, (w) => closest(w, own) ?? w)
      .replace(new RegExp(`^(?:(?:${OPENS})(?![a-z0-9]) ?)+`), '').replace(/^(?:and|but|also|so|ok|then|plus|for|at|on|by|after|with|of|to|only|just|if|when) (?=.)/, '')
      .replace(/^(?:(?:a |the |any |all )?(?:you|they|he|she|we|players?|people|everyone|everybody|someone|somebody)) (?:manage|manages|are able|is able|can|could|finally|actually|really) (?:to )?/, '').replace(/^(?:you|they) (?:have|has|had) /, 'you ').replace(/^(?:an?|any|the|each|every) (?=(?:players?|person) (?:got|gets?|has|have|made|makes?) )/, '')
      .replace(/(?:the )?winning (?:[a-z]+)(?= *$)/, 'winner').replace(/^(?:the|an?|any) (?!boss|enemy|foe)[a-z]+ (?:who|that) (?=(?:wins?|finish|beats?|kills?|clears?|surviv|reach|gets?|complet))/, '')
      .replace(/(?<![a-z])(?:in (?:one|a|a single|the same) (?:run|night|go|sitting|try|game|life)|in the game|in game|in total|altogether|overall)(?![a-z])/g, ' ')
      // "1 gold = 5 coins" is each of them.
      .replace(/^(?:1|one) (?=[a-z]+(?: [a-z]+)?$)/, 'a ')
      .replace(/(?<![a-z])(tak(?:es?|ing)|bring(?:s|ing)?|shoot(?:s|ing)?) ((?:the|an?|every|each) [a-z ]{2,24}) down(?![a-z])/, '$1 down $2')
      // "The mothership boss" is the boss. A mini boss is not.
      .replace(/(?<=(?:the|a|each|every|any|this|that|per|final|last) )(?!(?:mini|second|secret|hidden|other|next|sub|no|first|third|every|each)(?![a-z]))[a-z]+ (?=boss)/g, '').replace(/(?:final|last|end) (?=boss)/g, '')
    s = s.replace(/(?<=[a-z]) (?:itself|himself|herself|themselves|as well|too|therefore|also|then|really|alone)(?= *$)/, '').replace(/(?<=[a-z]) of the (?:night|evening|game|run|day|world|show|house|group|bunch|lot|whole thing)(?= *$)/, '').replace(/^(?:a |the )?(?:full|complete|total) (?:clear|completion) (?:of )?(?=[a-z])/, 'clear ')
      // "Blow the enemies up", "knock him out".
      .replace(/(?<![a-z])(blow|knock|wipe|pick|dig|light|bring|cut|chop)(s|ing|ed)? ((?:(?:the|an?|your|every|each|all|some|his|her) )?(?:[a-z]+ ){1,2})(up|out|down|off)(?![a-z])/, '$1$2 $4 $3')
      // "The runner makes a mistake" and "a gem the fox finds": they are the player.
      .replace(new RegExp(`^(?:(?:the|an?|your|our|my) )?(?:[a-z]+ )?${SELF} (?=([a-z]+))`), (m0, v: string) => (ACTING.test(v) ? 'you ' : m0)).replace(new RegExp(`(?<=[a-z]) (?:that |which )?(?:the|your|our|my|an?) ${SELF} (?=[a-z]+(?: up| down)?$)`), ' you ')
    s = s.replace(/ (?:cause|because|since|as (?:it|that|this|they)) .*$/, '').replace(/(?<=[a-z]) (?:is|are|feels?|looks?) (?:(?:so|very|really|super|pretty|too|quite|always) )*(?:hard|satisfying|fun|cool|awesome|sick|nice|great|tough|difficult|tricky|rare|important|good|the best|easy)$/, '').replace(/ at all$/, '').replace(/(?<![a-z])whole (?=[a-z]+(?: |$))/, '')
      .replace(/(?<![a-z])(finish|clear|kill|clean|smash|beat)(es|s|ed|ing)? (?:off|out|up)(?![a-z])/, '$1$2').replace(/(?<![a-z])(?:wip|clean|polish)(?:es|e|ed|ing)? (?:off|out|up)(?![a-z])/, 'clear')
      .replace(/(?<=(?:boss|enemy|enemies|king|queen|monster|giant|beast|golem) )(?:falls?|drops? dead|explodes?|croaks|collapses?|goes boom|is (?:toast|gone|history)|kicks the bucket|bites the dust)(?= *$)/, 'dies')
    for (const f of foes) s = s.replace(new RegExp(`(?<![a-z0-9])${esc(f)}?(?![a-z0-9])`, 'g'), 'enemy')
    s = s.replace(/(?<![a-z])(waves?|hordes?) of (?:(?:the|many|\d+) )?(?:enemy|enemies|foes?|them|monsters?|zombies?)(?![a-z])/, '$1')
      // "Crossing the line" is to cross it.
      .replace(/^([a-z]+)ing(?= (?:the|an?|your|all|every|each|\d|into|in|on|off|to|through|up|down|past|over|out|across|along) ?)/, (all, v: string) => baseOf(v) ?? all)
    for (const [name, is] of also) s = s.replace(new RegExp(`(?<![a-z0-9])${esc(name)}s?(?![a-z0-9])`, 'g'), is)
    for (const b of boss) s = s.replace(new RegExp(`(?<![a-z0-9])${esc(b)}(?![a-z0-9])`, 'g'), 'boss')
    // "Hit someone with a gadget": here it is the player who does it, and not the game to a player.
    if (ACTING.test(/^ *(?:you )?([a-z]+)/.exec(s)?.[1] ?? '')) s = s.replace(/(?<![a-z])(?:someone|somebody|anyone|anybody|people|him|her|them)(?![a-z])/g, ' ')
    const c = new Clause(s.replace(/ +/g, ' ').trim())
    const r = c.low && !isAgainst(c) ? readWhen(c, terms) : null
    // "Stay behind another car for 5 seconds" is more than to last 5 seconds.
    const more = r?.when.on === 'seconds' && c.low.replace(/(?<![a-z0-9])(?:surviv\w*|stay\w*|alive|last\w*|play\w*|liv\w*|hold\w*|held|keep\w*|going|mak\w*|run\w*|race|racing|reach\w*|stand\w*|climb\w*|driv\w*|fly\w*|rid\w*|goes|go|out|on|it|to|for|in|of|at|by|up|after|every|each|long\w*|than|more|least|over|mark|full|whole|straight|time|game|round|try|night|the|an?|and|you|they|he|she|we|who\w*|when\w*|if|is|are|has|have|can|players?|people|someone|somebody|everyone|everybody|anyone|minut\w*|min|mins|seconds?|secs?|hours?|m|s|h|one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|half|zwei|drei|funf|zehn|sekunden|\d[\d.,]*)(?![a-z0-9])/g, ' ').replace(/[^a-z]+/g, ' ').trim()
    const out = r && r.when.on !== 'words' && !(more && /[a-z]{3}/.test(more) && /^[\x00-\x7f]*$/.test(more) && ACTING.test(/^ *(?:(?:you|they|players?|who|whoever) )?([a-z]+)/.exec(c.low)?.[1] ?? '')) ? { when: r.when, text: at } : null
    known.set(at, out)
    return out
  }

  /** "The golem holds the prize, 1500 coins for whoever smashes it": what "it" and "one" are was said before. */
  const POINTS = /(?<![a-z])((?:kill|beat|defeat|clear|finish|destroy|catch|reach|find|hit|shoot|smash|break|slay|take down|bring down|light|open)[a-z]* (?:down )?)(it|him|her|one)(?![a-z])/
  const pointed = (part: string, at: number): Said | null => {
    part = part.replace(/(?<![a-z])(?:tak(?:es?|ing)|bring(?:s|ing)?|shoot(?:s|ing)?|put(?:s|ting)?) (it|him|her|one) (?:down|out)(?![a-z])/, 'beat $1')
    if (/^(?:(?:every ?time|each time|any ?time|when(?:ever)?|if|once) )?(?:(?:that|this|it) (?:works?|happens?|is done|succeeds?|goes well)|(?:you|they|someone|somebody|a player|players?) (?:do|does|manage|manages|make|makes) (?:that|this|it))$/.test(part.trim())) {
      const said_ = low.slice(0, at).split(/[|,?]/).filter((x) => /[a-z]{3}/.test(x) && !part.includes(x.trim())).at(-1)
      return said_ && at - low.lastIndexOf(said_) < 160 ? meant(said_) : null
    }
    // The last thing that was said and can be counted, but never the coins.
    const things = () => [...low.slice(Math.max(0, at - 120), at).matchAll(/(?<![a-z])([a-z]{3,})(?![a-z])/g)].map((m) => m[1]!).filter((w) => !new RegExp(`^(?:${unit})$`).test(w))
    if (/^(?:for )?all (?:of|(?:of )?(?:them|those|these))$/.test(part.trim())) { for (const w of things().reverse().slice(0, 8)) { const m = meant(`all ${w.replace(/s$/, '')}s`); if (m) return m } return null }
    const them = /^(?:(?:when|if|once) )?(?:you )?([a-z]+) (?:all of|all|every one of|each of) (?:them|those|these)$/.exec(part.trim())
    if (them) { for (const w of things().reverse().slice(0, 14)) { const m = meant(`${them[1]} all ${w.replace(/s$/, '')}s`); if (m && w !== them[1]) return m } return null }
    const each = /^(?:for )?(every|each) (?:single )?one (?:(?:that |which )?(?:you|they|he|she|players?) )?([a-z]+(?: up| down)?)$/.exec(part.trim())
    if (each) { for (const w of things().filter((x) => /s$/.test(x)).reverse().slice(0, 4)) { const m = meant(`${each[1]} ${w.replace(/s$/, '')} you ${each[2]}`); if (m) return m } return /(?<![a-z])coins?(?![a-z])/.test(low.slice(Math.max(0, at - 120), at)) ? meant(`a coin you ${each[2]}`) : null }
    // "Headshots only game. Each one drops 5 coins": the last thing named that there are many of.
    if (EACH_ONE.test(part.trim())) { for (const w of things().filter((x) => /[^s]s$/.test(x)).reverse().slice(0, 4)) { const m = meant(`every ${w.replace(/s$/, '')}`) ?? (/ves$/.test(w) ? meant(`every ${w.replace(/ves$/, 'f')}`) : null); if (m) return m } return null }
    const one = POINTS.exec(part)
    if (!one || /some(?:one|body)/.test(part)) return meant(part)
    const before = low.slice(Math.max(0, at - 120), at)
    const named = one[2] === 'one' ? [/(?:^|[|,]) ?([a-z]+) (?:is|are) [^|]*$/.exec(before)?.[1], [...before.matchAll(/(?<![a-z])(?!(?:its|this|always|his|as|is|was)(?![a-z]))([a-z]{3,}s)(?![a-z])/g)].at(-1)?.[1]] : [[...before.matchAll(/(?<![a-z])(?:the|an?|every|each) ((?:[a-z]+ )?[a-z]+)(?![a-z])/g)].map((m) => m[1]!).filter((n) => !/(?:prize|reward|bonus|money|jackpot|pot|coins|loot)$/.test(n)).at(-1)?.split(' ')[0]]
    for (const n of named) { const m = n && meant(part.replace(POINTS, `$1${n}`)); if (m) return m }
    if (one[2] !== 'one') for (const w of things().reverse()) {
      if (!/^boss(?:es)?$/.test(w) && !boss.includes(w) && !moments.some((m) => m.label.toLowerCase().includes(w) && /beaten|killed|down|destroyed|defeated/.test(m.label) && new RegExp(`^${esc(w)}(?:-|$)`).test(m.key))) continue
      const m = meant(part.replace(POINTS, `$1${w}`))
      if (m) return m
    }
    return null
  }

  // "500 coins, no wait, 300 coins": only the last word counts.
  low = low.replace(new RegExp(`(?<![a-z0-9~$.,§#])${NUM}(?: ?${unit})?[ ,|?]*(?:(?:no|nah|nope|hm+|ok|oh|lol|well|just|better|let us|make it|make that)[ ,|]+)*(?:wait|actually|nvm|never ?mind|sorry|scratch that|i mean|i meant|or rather|correction)[ ,|]+(?:(?:no|nah|wait|just|better|let us|make it|make that|only|its|rather|say|lets)[ ,|]+)*(?=${NUM}(?: ?${unit}|[ ,|]|$))`, 'g'), (m) => blank(m.length))

  // ---- Times after the launch count for the sentence they stand in
  const borders = [-1, ...[...low.matchAll(/[|?]/g)].map((m) => m.index), low.length]
  const sentenceOf = (at: number) => { const i = borders.findIndex((b) => b >= at); return { from: borders[Math.max(i - 1, 0)]! + 1, to: borders[Math.max(i, 1)]! } }
  const times: { from: number; to: number; time: NonNullable<Rule['time']> }[] = []
  for (let i = 1; i < borders.length; i++) {
    const [from, to] = [borders[i - 1]! + 1, borders[i]!], part = low.slice(from, to)
    if (!/launch|first|next|from now|lanz|lanc|erste|primer|premier|primeir/.test(part) || !/\d|hour|day|minute|hora|heure|stunde|tag|dia|jour/.test(part)) continue
    const c = new Clause(part), t = takeTime(c)
    if (t && 'time' in t) { times.push({ from, to, time: t.time }); low = low.slice(0, from) + c.low + low.slice(to) }
  }

  // ---- How often. A limit in a sentence of its own belongs to the one in front of it.
  const limits: LimitIn[] = []
  for (let i = 1; i < borders.length; i++) {
    const [from, to] = [borders[i - 1]! + 1, borders[i]!]
    const part = low.slice(from, to), c = new Clause(part)
    // "Every kill gives 3 coins and the top 10 each day share 20%": the day belongs to the contest.
    const ofContest = (at: number) => { const a = Math.max(0, ...[...part.slice(0, at).matchAll(/ (?:and|but|plus|while|then) |[,;]/g)].map((m) => m.index)); return a > 0 && readContest(part.slice(a)) !== null }
    limits.push(...limitsIn(c).filter((l) => !ofContest(l.at)).map((l) => ({ ...l, at: l.at + from })))
    low = low.slice(0, from) + c.low + low.slice(to)
  }

  // ---- Amounts
  const number = NUM_AT
  const amounts: Amount[] = [], refused: Earnings['refused'] = [], unclear: string[] = [], found: (Earning & { sentence: number })[] = []
  const ADJ = '(?:(?<!= ?\\d[\\d.,k]* ?)\\(|(?:of (?:the|our|this|these|those|them|your|ur) |of |real |free |extra |bonus |game |gold(?:en)? |of my |shiny |whole |more |little |lousy |in )*)'
  for (const m of low.matchAll(new RegExp(`(?<![a-z0-9~$.,§#])(§)?(?:\\+ ?)?${number} ?${ADJ}${unit}|(?<![a-z0-9~])\\$(?:${symbols.map(esc).join('|') || 'coins'}) ${NUM}`, 'g'))) {
    const coins = Math.round(toNumber(m[2] ?? m[3]))
    // "100-500 coins" is no minus. Nobody knows how many it shall be.
    const between = coins >= 1 && coins < JOKE && (m[1] ? /\d$/ : OPEN_RANGE).test(low.slice(0, m.index))
    // Money that goes into the pot is no reward for anybody.
    if (/^ ?(?:in ?)?to (?:the |our |ur )?(?:[a-z]+ )?(?:pots?|treasury|pool|bank|kitty)(?![a-z])/.test(low.slice(m.index + m[0].length))) continue
    if (m[1] || between || !(coins >= 1) || coins >= JOKE) refused.push({ at: m.index, coins, sure: !between })
    else if (amounts.length < MOST) amounts.push({ at: m.index, end: m.index + m[0].length, coins })
  }
  for (const m of low.matchAll(new RegExp(`(?<=(?<![a-z0-9~$.,§#])${NUM_AT} ?§ ?)${number} ?${ADJ}${unit}`, 'g'))) { const coins = Math.round(toNumber(m[2])); if (coins >= 1 && coins < JOKE && !refused.some((r) => Math.abs(r.at - m.index) < 3)) refused.push({ at: m.index, coins, sure: false }) }
  // A border may be a whole word ("where the winner gets"), and what stands behind it begins with the next one.
  const said = (from: number, to: number) => text.slice(from && /^[a-z]/i.test(text.slice(from, from + 1)) && /[a-z]/i.test(text[from - 1]!) ? from + /^\p{L}*/u.exec(text.slice(from))![0].length : from, to).replace(/\s+/g, ' ').replace(/^[\s.,;:!?=>()|-]+|[\s.,;:!?=>(|-]+$/g, '').replace(/^(?:and|but|also|so|then|y|et|und|e|aur)\s+/i, '').replace(/\s+(?:and|then|y|et|und|e|aur)$/i, '')
  const words = (s: string) => [...s.matchAll(/[a-z0-9$%§~#\u0001\u0002]+/g)].map((m) => ({ w: m[0], at: m.index, end: m.index + m[0].length }))

  /** "Coins: 5 per kill, 50 per wave": the sentences where every number is coins. */
  const header = [...low.matchAll(new RegExp(`(?<![a-z0-9])(?:in )?${unit}(?= ?[:)])|in ${unit}(?= ?:)|(?<=:[^|]{0,80}\\()${unit}`, 'g'))].map((m) => sentenceOf(m.index).from)

  // "Finish the operation, win 500": nobody said coins, and still somebody shall win something. With "get" it can be anything, so that is only told back.
  if (!amounts.length && !new RegExp(`(?<![a-z0-9])${unit}`).test(low) && !new RegExp(`(?<![a-z])(?:wins?|earns?|(?:gets?|is|are) paid) ${WEAK_NUMBER} *(?:$|[|,])`).test(low)) return { found: [], refused, unclear, loose: leftOver(), means: (w) => meant(w)?.when ?? null }

  interface Side { said: Said | null; from: number; to: number; /** In words it could stay, when no moment fits. */ keep: boolean; /** A second condition, behind the amount. */ tail?: [number, number]; link: 'pay' | 'sign' | 'is' | 'comma' | 'near' | 'for' | 'none'; claimed?: boolean; condition?: boolean }
  const none: Side = { said: null, from: 0, to: 0, keep: false, link: 'none' }

  /** "every wave you clear | pays": what stands in front of the amount. */
  function before(a: Amount, floor: number): Side | 'refused' {
    let from = Math.max(sentenceOf(a.at).from, floor), str = low.slice(from, a.at)
    const open = str.lastIndexOf('('), close = str.lastIndexOf(')')
    if (open > close) { from += open + 1; str = str.slice(open + 1) }
    const near = str.slice(-150)
    if (NOT_PAID.test(near) || PRICE.test(near)) return 'refused'
    // "Every morning you are 100 coins richer."
    const richer = /^ ?(?:richer|better off)(?![a-z])/.test(low.slice(a.end)) ? /(?<![a-z])(?:(?:you|he|she|they|it|makes?|is|are|re|your) )+ *$/.exec(near) : null
    // "Reward clean laps with 30 coins", and never "a reward chest with 30 coins".
    const given = /(?:^|[|,] ?)(?:(?:please|also|and|we|i|will|should|want to|you|it|the game|let us) )*reward(?:s|ing)? (?:(?:every|each|a|an|the|all|for) [^|,]{3,50}|[^|,]{0,40}[a-z]{3,}(?:s|ing)) (with ?)$/.exec(near), byGift = given && { ...given, 0: given[1]!, index: near.length - given[1]!.length } as RegExpExecArray | null
    const late = LATE_VERB.test(low.slice(a.end)) ? /[ ,:]*$/.exec(near) : IN_MY_BAG.test(low.slice(a.end)) ? PUTS.exec(near) : null
    // "Each win 500 coins": there it is a thing, and no word of getting.
    const link = A_WIN.test(near) ? null : richer ?? LINK.exec(near) ?? LINK.exec(near.replace(WITH_IT, '$1')) ?? byGift ?? late, sign = link ? null : SIGN.exec(near), cost = link || sign ? null : FOR.exec(near)
    // "Killing it | gives 400 coins": the little word belongs to the killing.
    const place = link?.index ?? sign?.index ?? cost?.index ?? near.length, object = link && ACTING.test(/([a-z]+) *$/.exec(near.slice(0, place))?.[1] ?? '') ? /^ ?(?:it|him|her|them)(?= )/.exec(link[0])?.[0].length ?? 0 : 0
    const cut = from + str.length - near.length + place + object
    if (!link && A_THING.test(near) && !PRIZE_OF.test(near)) return 'refused'
    const kind: Side['link'] = link ? 'pay' : cost ? 'for' : sign?.[1] || (sign?.[2] && sign[2] !== ',') ? 'sign' : sign?.[3] ? 'is' : sign?.[2] ? 'comma' : 'near'
    let body = low.slice(from, cut).replace(/[ ,:=&+-]+$/, '').replace(/(?<=[a-z0-9]) (?:and|then)$/, '')
    // "Five in a corner makes a star? That should pay 10 coins." The moment stands in the sentence before.
    if (!words(body).some((w) => !OPENERS.has(w.w)) && from > 0 && floor < from) {
      const last = sentenceOf(from - 2), sep = low[from - 1]
      const asks = sep === '?' || /^\W*(?:that|thats|this|for that|then|and|=)(?![a-z])/.test(str) || (sep === '|' && text[from - 1] === '\n')
      if (asks && last.from >= floor && last.to < a.at) { from = Math.max(last.from, floor); body = low.slice(from, last.to).replace(/ (?:right|rite|eh|huh|ok|yes) *$/, (m) => blank(m.length)) }
    }
    // "You are a zombie and zombies get 5 coins": the zombies are the players.
    if (link?.[3]) body = body.replace(new RegExp(`(?:^|(?<=[ ,]))(?:(?:the|all|every|each|a) )?${SELF}$`), '').replace(/[ ,]+(?:and|then|so)?[ ,]*$/, '')
    let side = inFront(body, from, kind, Boolean(link), !!link && /^[ ,:]*(?:(?:and|but|then|so) )?(?:he|she|it|they) /.test(link[0]))
    const third = link && !side.said ? THIRD.exec(near) : null
    if (third) { const other = inFront(low.slice(from, from + str.length - near.length + third.index).replace(/[ ,:=&+-]+$/, '').replace(/ and$/, ''), from, kind, true); if (other.said) side = other }
    // "The thieves take 10 coins": only a player takes what is paid.
    if (link && !side.said && /(?<![a-z])takes? *$/.test(link[0].replace(new RegExp(`(?: ${YOU})?${ABOUT} *$`), '')) && /^ ?takes?/.test(link[0])) return 'refused'
    if (byGift && link === byGift && !side.said) return 'refused'
    return { ...side, link: kind }
  }

  const verbed = /^([a-z]+) (?:every|each) (?:single |last )?([a-z]+)$/
  function inFront(body: string, from: number, kind: Side['link'], paying: boolean, named = false): Side {
    const to = from + body.length, toks = words(body)
    if (!toks.length || toks.every((t) => OPENERS.has(t.w))) return { ...none, link: kind }
    const borderBefore = (i: number) => i === 0 || /[,:()=]/.test(body.slice(toks[i - 1]!.end, toks[i]!.at))
    const opens = [...body.matchAll(new RegExp(`(?<![a-z0-9])(?:${OPENS})(?![a-z0-9])`, 'g'))].map((m) => m.index)
    const closed = new RegExp(`(?<![a-z])(?:${GIVE}|${GET}) (?:[^,|]{0,24} )?(?:${unit}|points?|xp|health) (?:and|but|then|plus|also|while) (?:also |then )?$`)
    const first = Math.max(0, toks.length - REACH)
    for (let i = first; i < toks.length; i++) {
      const t = toks[i]!, prev = toks[i - 1]?.w, isOpen = opens.includes(t.at), isEvery = new RegExp(`^(?:${EVERY}|first|all)$`).test(t.w)
      // "Wave=50, headshot=5": the 50 is what the wave pays, and never how many headshots.
      if (/^\d/.test(t.w) && /[=:] *$/.test(body.slice(0, t.at)) && /^ *,/.test(body.slice(t.end))) continue
      const complete = closed.test(body.slice(0, t.at))
      let border = borderBefore(i) || complete
      // "Ok so beat the boss": small words in front say nothing.
      let lead = i - 1
      while (lead >= 0 && OPENERS.has(toks[lead]!.w) && !border) { if (borderBefore(lead)) border = true; lead-- }
      if (!border && paying && !isOpen) {
        // "The zombies never sleep and a headshot pays 5 coins": what stands in front of the "and" is no condition.
        const head = /^(?:and|but|so|because|since|that|cause|where)$/.test(prev ?? '') ? i - 1 : isEvery && prev === 'for' && /^(?:and|but|so)$/.test(toks[i - 2]?.w ?? '') ? i - 2 : -1
        if (head >= 0) {
          const start = toks.findLastIndex((x, j) => j < head && (j === 0 || borderBefore(j))), chunk_ = toks.slice(Math.max(start, 0), head), one_ = chunk_.find((x) => !OPENERS.has(x.w))
          if (!one_ || isEvery || !(chunk_.some((x) => opens.includes(x.at)) || ACTING.test(one_.w) || /^(?:no|not|without|with|only|every|each|all)$/.test(one_.w) || meant(body.slice(chunk_[0]!.at, chunk_.at(-1)!.end)))) border = true
        }
      }
      if (!border && !isOpen) {
        // "Every ten | waves that you hold" would lose the ten.
        if (prev && !isEvery && (/^\d/.test(prev) || new RegExp(`^(?:${NUM}|first|second|third|last|next|other|another|${EVERY})$`).test(prev))) continue
        if (prev && HOLDS.has(prev) && !(isEvery && /^(?:for|at|after|with|on|per|by)$/.test(prev))) continue
        const verb = ACTING.test(t.w) && !(prev === 'and')
        // "... make the guns feel heavy headshots pay 5 coins": no verb, so nothing near may belong to it.
        if (!isEvery && !verb && !(paying && i >= 6 && t.w !== 'for' && !HOLDS.has(t.w) && !toks.slice(i - 5, i).some((x) => ACTING.test(x.w) || /^(?:without|with|only|no|not|for|before|after|until|till|while|during|when|if|than|against|first|second|next|last|from)$/.test(x.w)))) continue
        // Somebody wrote a condition in front of it that would be lost.
        const near = opens.filter((o) => o < t.at).at(-1)
        const begin = Math.max(near ?? -1, ...toks.slice(0, i).map((x, j) => (borderBefore(j) ? x.at : -1)))
        const between = toks.filter((x) => x.at >= begin && x.at < t.at)
        if (near !== undefined && near >= begin) continue
        if (between.length < 5 && !between.every((x) => OPENERS.has(x.w))) continue
        if (isEvery && between.slice(-4).some((x) => ACTING.test(x.w)) && /^(?:at|on|with|in|after)$/.test(prev ?? '')) continue
      }
      if (!border && isOpen && prev && /^(?:not|even|only)$/.test(prev) && prev !== 'only') continue
      const part = body.slice(t.at)
      if (/[,:]/.test(part.replace(/,(?=\d)/g, '')) && !/^[^,:]*,[^,:]*$/.test(part.replace(/(?<=\d),(?=\d)/g, ''))) continue
      const plain = part.replace(/\([^)]*\)?/g, ' ').replace(/,(?!\d{3}(?!\d))|:/g, ' ')
      const inside = /\(([^)]+)\)/.exec(part)?.[1]
      const cheer = isOpen ? /^(.{6,60}?) (?:and )?(?:the|an?|your|my|some) [a-z]+ [a-z]+s (?:and|while|as) *[a-z]*$/.exec(plain)?.[1] : undefined
      const m = pointed(plain, from + t.at) ?? (cheer ? meant(cheer) : null) ?? (inside ? meant(`${words(plain).find((x) => ACTING.test(x.w))?.w ?? 'beat'} ${inside.replace(/^(?:he|she|it|they|hes|shes|its|thats|theyre|this|that)(?: is| are| s)? /, '')}`) : null)
      // "Clear every single wave and get 3000 coins" is all of them, when the game has a moment for that.
      const every_ = m && verbed.test(plain) && ACTING.test(t.w) && !/^ ?[^|]{0,40}(?<![a-z])(?:each|every|per)(?![a-z])/.test(low.slice(to, to + 60)) ? meant(plain.replace(verbed, (_, v: string, n: string) => `${v} all ${one(n)}s`)) : null
      if (every_ && every_.when.on === 'moment' && JSON.stringify(every_.when) !== JSON.stringify(m!.when)) return { said: every_, from: from + t.at, to, keep: true, link: kind }
      if (m) {
        // "When it rains, every kill pays": the first half would be lost.
        const chunk = body.slice(0, t.at).split(/[:(]/).at(-1)!.split(',').filter((x) => x.trim()).at(-1) ?? ''
        const cond = border && /,\s*(?:and |then )?$/.test(body.slice(0, t.at)) && new RegExp(`^\\s*(?:(?:and|but|also|so) )?(?:${OPENS}|while|during|at|in|on|only)(?![a-z0-9])`).test(chunk) && words(chunk).length <= 6 && !(body.indexOf(chunk) <= 1 && /[a-z0-9]/.test(low[from - 1] ?? '|'))
        if (cond) return { said: null, from: from + body.indexOf(chunk), to, keep: true, link: kind }
        return { said: m, from: from + t.at, to, keep: true, link: kind }
      }
    }
    // "At the end waits a stone golem and he is worth 600 coins".
    if (named && !opens.length && toks.length > 2) for (const w of toks.slice(-12).reverse()) {
      const m = w.w.length > 3 && !ACTING.test(w.w) && !HOLDS.has(w.w) ? meant(`beat the ${w.w}`) : null
      if (m?.when.on === 'moment') return { said: m, from: from + toks.find((x) => x.at >= Math.max(0, body.lastIndexOf(',', w.at)))!.at, to, keep: true, link: kind }
    }
    if (IS_THERE.test(body.trim())) return { ...none, link: kind }
    // Nothing fits. Where would the words of the creator begin?
    const comma = Math.max(...toks.map((x, i) => (borderBefore(i) ? x.at : 0))), last = opens.at(-1)
    // "Beat the boss, the screen shakes and you get 50 coins": what the world does then is no condition. "Clear a wave, the medic survives" are two.
    if (comma > toks[0]!.at && (last ?? -1) < comma && WORLD_DOES.test(body.slice(comma))) {
      const deed = body.slice(0, comma).replace(/[ ,:=&+-]+$/, ''), start = Math.max(...toks.filter((x) => x.at < comma).map((x, i) => (borderBefore(i) ? x.at : 0)))
      const does = words(body.slice(start, deed.length)).find((x) => !OPENERS.has(x.w)), told = (last ?? -1) >= start
      if (told || acts(does?.w)) {
        const side = SCENERY.test(body.slice(comma)) ? inFront(deed, from, kind, paying) : null
        if (side && (side.said || side.keep)) return { ...side, link: kind }
        if (!side) return { said: null, from: from + (told ? last! : start + (does?.at ?? 0)), to, keep: true, link: kind, condition: told }
      }
    }
    const begin = (() => {
      // "Tetris but in 3d and every cleared line gives a coin": what stands in front of "and every" is another thought.
      const each_ = toks.findLastIndex((x, i) => new RegExp(`^(?:${EVERY})$`).test(x.w) && i < toks.length - 1 && (i === 0 || borderBefore(i) || new RegExp(`^${unit}$|^(?:and|but|so|also|plus|where|because|y|et|und|e|aber|pero|mais|mas|for|fur|por|pour|para)$`).test(toks[i - 1]!.w)))
      if (each_ > 0 && toks[each_]!.at > (last ?? -1) && toks[each_]!.at >= comma && (paying || kind === 'sign' || kind === 'is' || DEED.test(body))) return toks[each_]!.at
      if (last !== undefined && last >= comma - 60) return last
      const clauseToks = toks.filter((x) => x.at >= comma), lead = clauseToks.findIndex((x) => !OPENERS.has(x.w)), own_ = lead < 0 ? clauseToks : clauseToks.slice(lead)
      if (own_.length <= 14 && own_[0] && (acts(own_[0].w) || (kind === 'sign' && own_.length <= 5 && /^(?:[a-z]{3,}ed|dead|down|done|won|gone|beaten|caught|found)$/.test(own_.at(-1)!.w)) || (kind === 'sign' && /^(?:no|without)$/.test(own_[0].w) && own_.length > 1) || (kind !== 'near' && kind !== 'comma' && own_.length <= 6 && DEED.test(body.slice(own_[0].at))) || (new RegExp(`^(?:${EVERY})$`).test(own_[0].w) && own_.length <= 6 && DEED.test(body)) || (paying && (new RegExp(`^(?:${EVERY})$`).test(own_[0].w) || own_.some((x) => ACTING.test(x.w)))))) return own_[0].at
      // In a text without any comma it begins at the last thing somebody does.
      for (let i = toks.length - 1; i >= Math.max(0, toks.length - 12); i--) if (toks[i]!.at >= comma && ACTING.test(toks[i]!.w) && !HOLDS.has(toks[i - 1]?.w ?? '') && own_.length > 14) return toks[i]!.at
      return -1
    })()
    return begin < 0 ? { ...none, link: kind } : { said: null, from: from + begin, to, keep: true, link: kind, condition: last !== undefined && begin === last }
  }

  /** "50 coins | for every wave you clear": what stands behind the amount. */
  function behind(a: Amount, next: Amount | undefined, perRun = false): Side | 'refused' {
    let to = sentenceOf(a.at).to
    const rest = low.slice(a.end, to), extra = BEHIND.exec(rest)?.[0].length ?? 0
    if (TAKEN.test(rest) || TAKEN.test(rest.slice(extra)) || TO_GET_IN.test(rest)) return 'refused'
    const why = WHY.exec(rest.slice(extra))
    if (!why) return { ...none, condition: /^[ ,]*(?:without|unless|only if|but only|while|as long as|in under|with(?! (?:the|a|an)? ?(?:sound|cool|big|nice)))(?![a-z])/.test(rest.slice(extra)) }
    const from = a.end + extra + why[0].length
    // "Each letter 3 coins, each parcel 10 coins": what stands behind the comma has a number of its own.
    if (next && next.at < to && /^[ ,]*,/.test(why[0]) && low.slice(from, next.at).length < 50 && !/[,|]/.test(low.slice(from, next.at)) && new RegExp(`^[ ,]*(?:for )?(?:${EVERY}) `).test(low.slice(a.end, next.at)) && low.slice(Math.max(sentenceOf(a.at).from, low.lastIndexOf(',', a.at) + 1), a.at).trim()) return none
    if (next && next.at < to) to = next.at
    // "5 coins per star and 200 when you finish the level": the second number has a condition of its own.
    const open = low.slice(from, to).search(ANOTHER_NUMBER)
    const end = open > 0 ? from + open : to
    const body = low.slice(from, end), toks = words(body).slice(0, REACH), connects = why[0]
    // "Zombies give 2 coins when they die": that adds nothing.
    if (/^ ?(?:(?:when|if|once|whenever|after) )?(?:(?:you|players?|someone|somebody) )?(?:they|it|he|she)? ?(?:die[sd]?|are (?:killed|dead|beaten|defeated)|is (?:killed|dead|beaten|defeated)|(?:kill|beat|defeat)(?:s|ed|ing)? (?:them|it|him|her|one)|go(?:es)? down)(?: *$| *[,|])/.test(body)) return none
    if (/^(?:doing |all )?(?:that|this|it)$/.test(body.trim())) return none
    if (/^(?:the )?(?:very )?end(?! of)(?= *(?:$|[,|]))/.test(body) && /at $/.test(connects)) return none
    // "If not, you get nothing" adds nothing either.
    if (/^(?:if not|otherwise|or else|else|if (?:you|they|he|she) (?:do not|fail|lose|cannot|can not|die|miss))(?![a-z])/.test(body)) return none
    for (let n = toks.length; n > 0; n--) {
      const part = body.slice(0, toks[n - 1]!.end), m = n < toks.length && HOLDS.has(toks[n - 1]!.w) && !/^(?:it|all|this|that)$/.test(toks[n - 1]!.w) ? null : pointed(part, a.at)
      if (!m) continue
      // "50 coins for a kill streak of 4 and finish the operation, win 500": the last verb belongs to the next number.
      const verb = next && /(?<![a-z])(?:and|then|also|plus) ([a-z]+)$/.exec(part)?.[1]
      if (verb && ACTING.test(verb)) continue
      // "First place gets 2500 coins each race": that is how often, and what it is for stands in front.
      if (perRun && /^(?:every|each|per|a|an) *$/.test(low.slice(a.end + extra, from + toks[0]!.end).trim().split(' ')[0]!) && RUNS.test(part)) return none
      const after = low.slice(from + toks[n - 1]!.end, sentenceOf(a.at).to)
      // "100 coins if you beat the boss with one life": the one belongs to the life, and the boss alone is less than what was said.
      if (new RegExp(`(?<=[a-z] )(?:with|on|using) (?:only |just )?${NUM}$`).test(part) && /^ [a-z]/.test(after)) continue
      // "1 coin per goblin and every 10th wave ...": the next one begins there.
      if (new RegExp(`(?<![a-z])(?:and |, ?)(?:${NUM}|(?:every|each|per)(?: |$))|(?<![a-z])(?:and|or)$`).test(part)) continue
      if (CHANGES.test(after) && !/^ ?(?:in the game|at the end$|and )/.test(after)) break
      // "500 for the boss waves": the boss alone is not what was said.
      const goes = /^ ([a-z]+)/.exec(after)?.[1]
      if (goes && !ACTING.test(goes) && !/ (?:you|they|he|she|players?|is|are|gets?|when|that) /.test(` ${part} `) && [...concepts(new Clause(goes))].some((x) => ideas.has(x))) break
      // "headshots pay 5 coins every wave pays 50": those words belong to the next amount.
      const claimed = new RegExp(`^ ?(?:=|:|,|(?:is|are|pays?|gives?|drops?|gets?) )? ?${NUM}(?! ?(?:times?|x)(?![a-z0-9]))`).test(after) || !!next && low.slice(from + toks[n - 1]!.end, next.at).length < 60 && (LINK.exec(low.slice(from, next.at))?.index ?? SIGN.exec(low.slice(from, next.at))?.index ?? -9) >= toks[n - 1]!.end - 1 && !new RegExp(`(?<![a-z0-9])(?:${EVERY}|${OPENS})(?![a-z0-9])`).test(low.slice(from + toks[n - 1]!.end, next.at))
      if (claimed && connects.includes(',')) return none
      return { said: m, from, to: from + toks[n - 1]!.end, keep: true, link: 'pay', claimed }
    }
    const strong = !/^[ ,]*(?:a|an|at|on|x|by|\/) ?$/.test(connects)
    // Without a comma the words go on for ever, so they end where the next thing begins.
    let keep = Math.min(toks.length, 12)
    for (let i = 1; i < keep; i++) if (/^(?:and|but|then|so|you|they|there|also|lol|please|or)$/.test(toks[i]!.w) && i > 2 && !/^(?:that|which|when|if|where|while|until|as)$/.test(toks[i - 1]!.w)) { keep = i; break }
    return { said: null, from, to: keep ? from + toks[keep - 1]!.end : from, keep: strong && toks.length > 0, link: 'pay', condition: /(?:who|that|unless|only|with)\s*$/.test(connects) || new RegExp(`^(?:${OPENS}|unless)(?![a-z0-9])`).test(body) }
  }

  /** Whether these words can be a wish at all. */
  const refusedWords = (from: number, to: number, a: Amount | null, exact: When | null) => {
    const s = low.slice(from, to).replace(/(?<=(?<![a-z])(?:grab|find|catch|collect|pick up|reach|steal|snatch|discover|bring)\w* (?:[a-z]+ ){1,3})tickets?(?![a-z])/g, 'thing'), whole = sentenceOf(a?.at ?? from), all = low.slice(whole.from, whole.to), inFrontOf = low.slice(whole.from, a?.at ?? to)
    // "..., the 1000 coins in the chest are just decoration" is about the next amount.
    const nextAt = a ? amounts.find((x) => x.at > a.at && x.at < whole.to)?.at : undefined, about = nextAt === undefined ? all : low.slice(a && amounts.some((x) => x.at < a.at && x.end > whole.from) ? a.at : whole.from, Math.max(a!.end, low.lastIndexOf(',', nextAt)))
    if (JOKING.test(all) || JOKING.test(low.slice(whole.to, whole.to + 12)) || LATER.test(about) || /(?<![a-z])in the (?:story|lore|intro|cutscenes?|cinematic|trailers?|teasers?|videos?|ads?|logo|pictures?|title screen|menu|dream)(?![a-z])/.test(all) || STORY.test(inFrontOf) || SPEECH.test(inFrontOf.replace(/let(?:s| us| s) say|say(?= \d)/g, ' ').replace(new RegExp(`^.*(?:,|(?<![a-z])(?:and|but|so)) (?=(?:${EVERY}|${OPENS})(?![a-z0-9]))`), ''))) return true
    if (!exact && SHOW.test(all)) return true
    if (SOLD.test(s) || (a && SOLD.test(low.slice(a.end, Math.min(a.end + 24, whole.to)).split(/[,|]| and /)[0]!))) return true
    // "Most points after 1 hour": what makes it a contest can stand a few words before.
    if (!exact && !/(?<![a-z])(?:your|their|his|own|personal) (?:[a-z]+ )?(?:best|record|life)(?![a-z])/.test(s) && BEST.test(low.slice(Math.max(whole.from, a && from < a.at ? low.lastIndexOf(',', from) + 1 : from, from - 60), Math.max(to, a?.at ?? to)))) return 'few'
    if (exact && /(?<![a-z0-9])(?:most|leader ?board|first (?:player|person|one|guy|\d+) (?:to|who|that))(?![a-z0-9])/.test(s)) return 'few'
    // "The player with the most | kills gets 1000 coins", "winner of the day 500 coins": of all who play only one gets it.
    if (exact && (/(?<![a-z])(?:with|has|have|having|gets?|makes?|scores?) (?:the )?(?:most|highest|best|fewest) *$/.test(low.slice(whole.from, from)) || /(?<![a-z])(?:winners?|champions?|best) (?:of|in) (?:the|each|every|a) (?:day|week|month|hour)(?![a-z])/.test(low.slice(from, Math.max(to, a?.at ?? to))))) return 'few'
    return elsewhere(new Clause(s), terms) !== null && !(exact && /(?<![a-z])(?:top|best|first|winn)/.test(s))
  }

  /** In front of the wish only when nothing stands between: "once a day, beat the boss for ...". */
  const taken = new Set<LimitIn>()
  /** A limit in the next sentence counts for this one, unless that sentence pays something itself. */
  const near = (l: LimitIn, at: number) => { const its = sentenceOf(l.at); return l.at < at || its.from === sentenceOf(at).from || !amounts.some((x) => x.at >= its.from && x.at < its.to) }
  /** "Boss 1k once per run and if you save the cat ...": that limit belongs to the boss, because it does not begin there. */
  const leads = (at: number) => { const start = Math.max(sentenceOf(at).from, ...[',', ':', '('].map((x) => low.lastIndexOf(x, at) + 1)); return !words(low.slice(start, at)).some((w) => !OPENERS.has(w.w)) }
  /** "Headshots pay 5 coins, boss 1k once a day": a number stands in between, and the limit is about that one. */
  const another = (start: number, at: number) => new RegExp(`[,|][^,|]*[a-z][^,|]* ${NUM} *$`).test(low.slice(start, at))
  const limitFor = (from: number, to: number, start: number) => limits.find((l) => l.at >= from && l.at < to && near(l, start) && !another(start, l.at) && (l.at >= start || (!taken.has(l) && leads(l.at) && !words(low.slice(l.at, start)).some((w) => !OPENERS.has(w.w)))))
  const add = (when: When, a: Amount | null, from: number, to: number, spans: [number, number], every: boolean) => {
    const notes: string[] = [], time = times.find((t) => (a?.at ?? from) >= t.from && (a?.at ?? from) < t.to)?.time, limit = limitFor(...spans, Math.min(from, a?.at ?? from)), own = limit?.limit
    // "300 coins but only once a week, every lap = 4 coins": it belongs to the one it stands behind.
    if (limit && a && limit.at > a.at) taken.add(limit)
    const quote = said(Math.min(from, a?.at ?? from), Math.max(to, a?.end ?? to)).slice(0, 300), base = { quote, at: a?.at ?? from, end: Math.max(to, a?.end ?? to), sentence: sentenceOf(a?.at ?? from).from }
    if (!a) {
      const moment = when.on === 'moment' && when.nth === 1 ? moments.find((m) => m.key === when.key) : null
      if (moment) found.push({ ...base, rule: null, moment, notes })
      return !!moment
    }
    const wish: Limit = own && own !== 'every' ? own : own === 'every' || every ? { times: 100, per: 'run' } : { times: 1, per: 'day' }
    const rule = ruleSchema.safeParse({ id: newId(), when, then: [{ do: 'coins', coins: a.coins }], limit: held(wish, notes), ...(time ? { time } : {}) })
    if (!rule.success) return false
    if (limit?.note) notes.push(limit.note)
    found.push({ ...base, rule: rule.data, moment: null, notes: [...new Set(notes)] })
    return true
  }
  const paysNothing = (w: When) => w.on === 'buy' || w.on === 'pack'

  const lateEnd = (a: { end: number }) => a.end + (LATE_VERB.exec(low.slice(a.end))?.[0].length ?? 0)
  let floor = 0
  const listed: { at: number; end: number; sold: boolean }[] = []
  for (const [i, a] of amounts.entries()) {
    const s = sentenceOf(a.at), verdict = verdictOn(asPlayer(low, s, a), a, s, floor, names)
    // "It doesnt pay 500 coins, it pays 50 coins": the second number stands for the first.
    const instead = amounts[i + 1], denied = instead && verdict === 'no' ? /(?: (?:it|he|she|they))? ?(?:(?:do|does|did|will|should|would) not|not|used to|was) (?:[a-z]+ )?$/.exec(low.slice(s.from, a.at)) : null
    if (denied && instead && new RegExp(`^[ ,]*(?:(?:but|now|today|and|so|it|they|he|she|rather|just|only|instead|no|is|its|like|more)[ ,]+)*(?:(?:${GIVE}|${GET})[ ]+)?(?:(?:only|just|like) )?$`).test(low.slice(a.end, instead.at))) {
      const from = s.from + denied.index
      refused.push({ ...a, sure: true })
      low = low.slice(0, from) + ` pays${blank(instead.at - from - 5)}` + low.slice(instead.at)
      continue
    }
    if (verdict) { refused.push({ ...a, sure: true, ...(verdict === 'few' && { few: true }) }); if (verdict === 'open') unclear.push(wish(a, s)); floor = Math.max(floor, a.end); continue }
    const next = amounts[i + 1], left = before(a, floor), right = left === 'refused' ? none : behind(a, next, Boolean(left.said) || (left.keep && (left.link === 'pay' || left.link === 'sign' || left.link === 'is')))
    if (left === 'refused' || right === 'refused') { refused.push({ ...a, sure: true }); floor = Math.max(floor, a.end); continue }
    const spans: [number, number] = [Math.max(floor, Math.min(left.from || a.at, a.at) - 30, 0), next ? Math.max(a.end, next.at - 1) : Math.min(low.length, sentenceOf(Math.min(sentenceOf(a.at).to + 2, low.length - 1)).to)]
    // A limit in front of the next amount can be its own: "once a day 50 coins ...".
    const pick = choose(left, right)
    // Only a sign or nothing stands between them. Then it can be a price as well.
    const bare = left.link !== 'pay' && left.link !== 'for' && (!pick || pick === left), thing = bare ? low.slice(Math.max(s.from, floor, ...[...'|,('].map((c) => low.lastIndexOf(c, a.at - 1) + 1)), a.at).replace(NEW_THOUGHT, '') : ''
    const verb = words(thing).find((t) => !OPENERS.has(t.w))?.w
    if (bare) listed.push({ at: a.at, end: a.end, sold: SOLD.test(thing) || (!pick && /[a-z]{3}/.test(thing) && !acts(verb) && GOODS.test(thing)) })
    if (pick && bare && (SOLD.test(thing) || maybePrice(pick.said?.when, thing, acts(verb)))) { refused.push({ ...a, sure: true }); if (!NEW_THING.test(thing)) unclear.push(wish(a, s)); floor = Math.max(floor, a.end); continue }
    const no = pick ? paysNothing(pick.said?.when ?? { on: 'start' }) || refusedWords(pick.from, pick.to, a, pick.said?.when ?? null) : refusedWords(a.at, a.end, a, null)
    let few = no === 'few'
    const ok = pick && !no && (() => {
      const of = pick.said?.when, isAll = of?.on === 'moment' && /^all(?![a-z])/i.test(moments.find((m) => m.key === of.key)?.label ?? '')
      // "Clear every single wave" is done once, when the moment is about all of them.
      const own = isAll ? low.slice(pick.from, pick.to).replace(/(?<![a-z])(?:(?:every|each)(?! (?:single )?time)(?: single)?|todas? l[ao]s|tout(?:es)? les)(?![a-z])/, 'all') : low.slice(pick.from, pick.to), tail = low.slice(a.end, a.end + 14)
      const every = saysEvery(own) || (pick === left && EACH_RUN.test(low.slice(a.end))) || EACH_ONE.test(own.trim()) || (pick === left && !!right.said && /^(?:every|each) /.test(low.slice(right.from))) || saysEvery(low.slice(Math.max(0, pick.from - 8), pick.from)) || /^ ?each(?! (?:day|week))/.test(tail) || (pick === right && /^ ?(?:per|\/|an?|x|par|pro|por(?! [a-z]+[aei]r(?![a-z])))(?![a-z])/.test(low.slice(a.end, pick.from))) || severalIn(own, pick.said)
      const when: When = pick.said?.when ?? { on: 'words', text: [inWords(pick.from, pick.to), pick.tail && said(...pick.tail)].filter(Boolean).join(', ') }
      if (when.on === 'words' && INVITES.test(flat(when.text))) { few = true; return false }
      // Where nobody races there is no second place, so nothing could ever pay it.
      if (when.on === 'words' && PLACE.test(flat(when.text)) && !/^last/.test(when.text)) { few = true; return false }
      if (when.on === 'words' && !canBeWhen(when.text)) { if (NO_PLAY.test(when.text.toLowerCase())) unclear.push(wish(a, s)); return false }
      if (when.on === 'words' && readContest(partOf(a))) return false
      return add(when, a, pick.from, pick === left ? a.end + (EACH_RUN.exec(low.slice(a.end))?.[0].length ?? 0) : pick.to, spans, every)
    })()
    if (!ok) {
      refused.push({ ...a, sure: Boolean(no) || few, ...(few && { few: true }) })
      // "Players get 500 coins." For what?
      // "El casco nuevo vale 60 monedas": what a helmet is worth, somebody pays.
      const costs = /(?<![a-z])val(?:e|en|em|ent) *$/.test(low.slice(s.from, a.at)) && GOODS.test(low.slice(s.from, a.at))
      if (!no && !costs && (isReceived(low, a) || (left.link === 'for' && left.keep && !SOLD.test(low.slice(s.from, a.at)) && acts(words(low.slice(left.from, left.to)).find((t) => !OPENERS.has(t.w))?.w) && !/(?<![a-z])(?:upgrad|improv|open|sell|trad|craft|build|make|use|call|get|play|enter|repair|fix|heal|water|fill)/.test(low.slice(left.from, left.to))) || (left.link === 'sign' && /(?<![a-z])(?:done|dead|down|won|beaten|killed|cleared|finished|survived|reached|found|[a-z]{4,}ed) *[=:-] *$/.test(low.slice(s.from, a.at))) || (left.link === 'pay' && !/(?<![a-z])(?:pays?|drops?) *$/.test(low.slice(s.from, a.at)))) && !readContest(text.slice(s.from, s.to))) unclear.push(wish(a, s))
    }
    floor = Math.max(floor, lateEnd(a), ok && pick === right ? pick.to : 0)
  }

  // "Jet pack 300 coins, shield 150 coins, golden shoes 2k coins": a list with one thing in it that nobody does is a list of prices.
  for (let i = 0; i < listed.length;) {
    let j = i + 1
    while (j < listed.length && listed[j]!.at - listed[j - 1]!.end < 60 && !amounts.some((x) => x.at > listed[j - 1]!.at && x.at < listed[j]!.at)) j++
    const list = listed.slice(i, j)
    if (list.length > 1 && list.some((x) => x.sold)) for (const x of list) { const f = found.findIndex((e) => e.at === x.at); if (f >= 0) { refused.push({ at: x.at, coins: (found[f]!.rule!.then[0] as { coins: number }).coins, sure: true }); found.splice(f, 1) } }
    i = j
  }

  /** "Fresh start = 40 coins" and "build a tower 100 coins" can both be a price. "Craft a pick = 50 coins" and "every 100 blocks = 10 coins" cannot. */
  function maybePrice(when: When | undefined, thing: string, does: boolean) {
    if (when?.on !== 'moment' || when.nth > 1 || saysEvery(thing)) return false
    const label = moments.find((m) => m.key === when.key)?.label ?? ''
    return couldCost(label) && (/=[^a-z0-9]*$/.test(thing) ? / used$/.test(label) : !(does && /[:-] *$/.test(thing)))
  }
  /** The words around an amount without those of the next one: "whoever runs 5 km gets 400 coins and the longest run of the day gets 5000". */
  function partOf(a: Amount): string {
    const { from, to } = sentenceOf(a.at), before_ = amounts.findLast((x) => x.at < a.at && x.at >= from), after = amounts.find((x) => x.at > a.at && x.at < to)
    const cut = after ? Math.max(low.lastIndexOf(',', after.at), ...ANDS.map((x) => low.lastIndexOf(x, after.at))) : to
    return text.slice(before_ ? lateEnd(before_) : from, cut > a.end ? cut : after ? after.at : to)
  }
  /** The part of a sentence that an amount stands in, as it was written. */
  function wish(a: Amount, s: { from: number; to: number }) {
    const from = Math.max(s.from, low.lastIndexOf(',', a.at) + 1)
    // "Boxing for a headset and every knockout gives 100 coins": it begins where the last thing begins that somebody can do.
    const own = [...low.slice(from, a.at).matchAll(new RegExp(`(?<![a-z0-9])(?:and|but|also|plus|y|et|und|e|mas|pero) (?=(?:${EVERY}|${OPENS}|the (?:winner|first|last|best))(?![a-z0-9]))`, 'g'))].at(-1)?.index ?? 0
    const goes = new RegExp(`(?<![a-z0-9])(?:and|but|also|plus|y|et|und|e|mas|pero) (?=(?:${EVERY}|${OPENS}|the (?:winner|first|last|best))(?![a-z0-9]))`).exec(low.slice(a.end, s.to))?.index
    return said(from + own, Math.min(s.to, (low.indexOf(',', a.end) + 1 || s.to + 1) - 1, goes === undefined ? s.to : a.end + goes))
  }
  /** The words of the creator as the first half of a rule: "When you feed the turtle, ...". */
  function inWords(from: number, to: number) {
    // "Get off the island": there "get" is what is done, and nothing is received.
    if (/(?<![a-z])get $/.test(low.slice(0, from)) && /^(?:off|out|away|home|to|past|back|across|over|through|up|down|into|inside|rid|all|every) /.test(low.slice(from))) from -= 4
    // "Pass an exam and the headmaster hands you 120 coins": who hands them over is no part of it. "Road crossed lol": neither is how it is meant.
    const giver = / and (?:the|a|an|your|my|his|her) [a-z]+(?: [a-z]+)?$/.exec(low.slice(from, to).trimEnd()), gives = new RegExp(`^ ?${ABOUT}(?:${GIVE})(?![a-z])`).test(low.slice(to))
    if (giver && gives && low.slice(from, from + giver.index).trim().split(' ').length > 1) to = from + giver.index
    to -= /(?: (?:lol|lmao|haha|xd|btw|pls|plz|please|bro|ngl|tbh|imo|ok|yeah|or so|or something|i guess))+ *$/.exec(low.slice(from, to))?.[0].length ?? 0
    // "Defuse the bomb to earn 150 coins": the "to" belongs to the earning.
    if (new RegExp(`^ ?(?:${GET})(?![a-z])`).test(low.slice(to))) to -= / (?:in order )?to *$/.exec(low.slice(from, to))?.[0].length ?? 0
    // "Se fizer 20 entregas sem errar ganha mais": the paying itself is no part of when it pays.
    return asCondition(said(from, to).replace(new RegExp(`^(?:(?:${OPENS.replaceAll('(?=[a-z]+ing )', '')})(?![a-z0-9]) ?)+`, 'i'), '').replace(/(?<=\p{L}[^,]*) (?:(?:te|tu|se|vous|on|man|du) )?(?:ganha\w*|ganas?|gagne[sz]?|bekomm\w*|krieg\w*|gibts?|gibt es|recib\w+|reçoit|recebe\w*|llevas?|leva)(?: (?:mais|más|mas|otr[oa]s|outr[oa]s|noch|nochmal|extra|encore|de plus))*$/iu, '').replace(/(?<=\p{L} .*),? (?:kriegt|kriegen|bekommt|bekommen|erhält|erhalten) von (?:mir|uns)$/iu, '').replace(/(?<=\p{L} .*) (?:soll(?:en|te)?|darf|wird|cobra[ns]?|debe[ns]?|deve[mr]?|doit)$/iu, ''))
  }
  /** "Headshots pay 5 coins" means each one of them. */
  function severalIn(own: string, s: Said | null) {
    const toks = words(own), last = toks.at(-1)?.w ?? ''
    return !!s && s.when.on === 'moment' && s.when.nth === 1 && (toks[0]?.w === '1' && toks.length < 4 || !/^\d/.test(toks[0]?.w ?? '') && !toks.some((t) => /^(?:all|if|when|you|who|whoever|he|she|someone|somebody|anyone)$/.test(t.w)) && /[^s]s$/.test(last) && !/^(?:boss|points?|less|this)$/.test(last))
  }
  function choose(left: Side, right: Side): Side | null {
    const [l, r] = [left.said, right.said], toRight = low.slice(right.from)
    const strong = left.link === 'pay' || left.link === 'sign'
    // "Respawn for 20 coins" is a price. Only what somebody has done can be paid like that.
    if (left.link === 'for') return r && !gear(right) ? right : l && l.when.on !== 'moment' && !right.condition ? left : (l || left.keep) && done(left) && !right.condition ? left : null
    if (r && gear(right)) return null
    if (r && !(right.claimed && (l || left.keep))) {
      if (l && strong && /, *$/.test(low.slice(0, right.from)) && /^(?:every|each) /.test(toRight)) return left
      if (l && strong && JSON.stringify(l.when) !== JSON.stringify(r.when)) return { ...left, said: null }
      return right
    }
    // "The captain pays 30 coins to whoever brings him the flag": he hands them over, and what for stands behind it.
    if (l && left.link === 'pay' && right.keep && !right.claimed && TO_WHOM.test(low.slice(Math.max(0, right.from - 40), right.to))) return right
    // "... for being brave" is only why. "... if you use no rage" and "... per rival behind you" make it something else.
    if (l) return right.condition || (right.keep && !right.claimed && /(?<![a-z])(?:per|pro|par|to) $|\/ ?$/.test(low.slice(0, right.from)) && !/^(?:every|each)(?![a-z])/.test(toRight)) ? { ...left, said: null, ...(right.keep ? { tail: [right.from, right.to] as [number, number] } : {}) } : left
    if (left.keep && left.condition && left.link === 'pay' && !right.condition) return left
    if (left.link === 'is' && right.keep && /(?<![a-z])(?:per|an?) (?:[a-z]+ )?$|\/ ?$/.test(low.slice(0, right.from)) && isThing(right)) return null
    if (right.keep && !right.claimed && (left.link === 'pay' || left.link === 'sign')) return right
    if (right.keep && !right.claimed && !left.keep) return right
    if (!left.keep) return null
    if (left.link === 'pay') return left
    // "Whack a mole that hides, 1 coin per mole": it says itself what it is for.
    if (right.keep && !right.claimed && left.link !== 'sign' && /(?<![a-z])(?:per|for each|for every|each|every) (?:[a-z]+ )?$/.test(low.slice(0, right.from)) && !GOODS.test(low.slice(right.from, right.to))) return right
    // Without a word of paying it must at least be something that somebody does.
    const firstWord = words(low.slice(left.from, left.to)).find((t) => !OPENERS.has(t.w))?.w ?? ''
    // "Paint job 150 coins" is a price list.
    return left.condition || (left.link !== 'near' && (acts(firstWord) || left.link === 'sign')) || DEED.test(low.slice(left.from, left.to)) || (FOR_EACH.test(low.slice(Math.max(0, left.from - 20), left.to)) && !GOODS.test(low.slice(left.from, left.to))) ? left : null
  }
  /** "Fuel is 12 coins per tank": something has a price, and nobody does anything. */
  function isThing(s: Side) { const here = sentenceOf(s.from).from, named = words(low.slice(Math.max(here, low.lastIndexOf(',', s.from - 1) + 1), s.from)); return !/^\d/.test(named[0]?.w ?? '1') && !named.slice(0, 3).some((x) => /^(?:its|it|that|thats|there)$/.test(x.w)) && !words(low.slice(s.from, s.to)).some((x) => ACTING.test(x.w)) }
  /** "5 coins for a medkit" is what it costs. For something that helps in the game nobody is paid by the way. */
  function gear(s: Side) { return /(?<![a-z])for (?:(?:an?|the|one|another) )?$/.test(low.slice(Math.max(0, s.from - 14), s.from) + (/^ ?(?:an?|the|one|another) /.exec(low.slice(s.from))?.[0] ?? '')) && /^ ?(?:(?:an?|the|one|another) )?(?:med ?kits?|health|shot ?guns?|guns?|weapons?|ammo|power ?ups?|shields?|jet ?packs?|armou?r|swords?|potions?|li(?:fe|ves)|upgrades?|towers?|spells?|cards?|torch(?:es)?|beds?|pick ?axes?|boosts?|gadgets?|box(?:es)?)(?! ?[a-z])/.test(low.slice(s.from, s.to)) }
  function done(s: Side) { return /(?<![a-z])(?:shoot|smash|break|blast|slay|knock|bop|stomp|parry|block|hold|beat|kill|defeat|win|won|finish|clear|surviv|reach|catch|complet|overtak|dodg|escap|parr|solv|get all|destroy|slay|climb|in a row|winning|(?:run|drive|fly|slide|ride|jump)[a-z]* \d|(?:grab|collect|gather|find|pick up)[a-z]* (?:\d|all))/.test(low.slice(s.from, s.to)) }

  // ---- "Headshots 3, bosses drop 400": once coins were said, a number alone is enough, when its moment is certain.
  for (const m of low.matchAll(new RegExp(`(?<![a-z0-9~$.,§#])${WEAK_NUMBER}(?= *(?:$|[|,?()/]|and |but |each|per |for (?:every |each |an? |the |just |only |\\d+ |[a-z]+(?:ing|s)(?![a-z]))|on top|when |if |lol|please|a (?:kill|win|lap|wave)|(?:do|you|they|also|then|plus|so|no|every|make|there) ))`, 'g'))) {
    // "Reach camp 5": that number says what has to be done.
    if (found.length >= MOST || amounts.some((x) => m.index >= x.at && m.index < x.end) || found.some((f) => f.rule && m.index >= f.at && m.index < f.end) || /^(?:an?|one|un[ao]?|une|eine?[nr]?|uma?)$/.test(m[1]!)) continue
    const here = sentenceOf(m.index), mine = found.filter((f) => f.rule && f.sentence === here.from), last = found.filter((f) => f.rule && f.at < m.index).at(-1)
    const follows = !!last && here.from > 0 && sentenceOf(here.from - 2).from === last.sentence
    const headed = header.includes(here.from)
    // "The boss drops 1k when he dies and normal guys drop 2 coins."
    const first = !headed && !mine.some((f) => f.at < m.index) && !follows
    // "Beat him and you get 250", in a text that speaks of coins and of nothing else to count.
    const got = first && !mine.length && new RegExp(`(?<![a-z])(?:${GET})${ABOUT} *$`).test(low.slice(here.from, m.index)) && /^ ?(?:$|[|,])/.test(low.slice(m.index + m[0].length)) && !/(?<![a-z])(?:points?|pts|xp|gold|gems?|diamonds?|cash|dollars?|score|kills?|stars?|health|hp|ammo|bullets?|lives)(?![a-z])/.test(low)
    if (first && !mine.length && !got) continue
    const a: Amount = { at: m.index, end: m.index + m[0].length, coins: Math.round(toNumber(m[1])) }
    if (!(a.coins >= 1) || a.coins >= JOKE) continue
    const before_ = Math.max(0, ...[...amounts.filter((x) => x.end <= a.at).map((x) => x.end), ...found.filter((f) => f.end <= a.at && f.rule).map((f) => f.end)])
    const nextOne = amounts.find((x) => x.at > a.at)
    // "Reach wave 5, 100 coins": the number belongs to the wave.
    if (nextOne && /^[ ,]*$/.test(low.slice(a.end, nextOne.at))) continue
    if (/points?|pts|score/.test(low.slice(here.from, here.to)) && !headed) continue
    const left = before(a, before_), right = left === 'refused' ? none : behind(a, nextOne)
    if (left === 'refused' || right === 'refused' || (first && !(left.link === 'pay' && left.said))) continue
    const side = right.said && !(right.claimed && left.said) ? right : left.said && ((left.link !== 'near' && left.link !== 'comma') || mine.length || headed || /^ ?(?:and )?(?:every|each) /.test(low.slice(left.from, left.to))) && (!follows || mine.length || headed || left.link === 'pay' || /^ ?(?:and )?(?:every|each) /.test(low.slice(left.from, left.to)) || ((left.link === 'sign' || left.link === 'is') && ACTING.test(words(low.slice(left.from, left.to))[0]?.w ?? ''))) && !right.condition ? left : null
    if (!side || paysNothing(side.said!.when) || refusedWords(side.from, side.to, a, side.said!.when)) continue
    const own = low.slice(side.from, side.to), after = low.slice(a.end, side === right ? side.from : Math.min(a.end + 8, here.to))
    add(side.said!.when, a, side.from, side.to, [before_, nextOne ? nextOne.at : here.to], saysEvery(own) || saysEvery(after) || severalIn(own, side.said))
  }

  // ---- "Players earn coins for kills": no amount. The moment is known, so the page can ask for the rest.
  const some = new RegExp(`(?<![a-z0-9])(?:(?:${GIVE}|${GET})(?: (?:to )?${YOU})?(?: (?:some|a few|more|real|lots of|free|extra|the))*|for|=|^) ?(${unit})|(?<=[|,(] ?|^ ?|the more )${unit}(?= (?:for|per|when|if|every|each) )|(?<=the more [^|,]{3,60} the more )${unit}`, 'g')
  for (const m of low.matchAll(some)) {
    const at = m.index + m[0].length, here = sentenceOf(m.index)
    if (found.length >= MOST || amounts.some((x) => at > x.at && at <= x.end)) continue
    if (/(?<![a-z0-9])(?:no|not|never|nothing|nada|without|collect|grab|pick|dont|nobody|aucune?|kein\w*|ningun\w*|nenhum\w*|should .* \?)(?![a-z0-9])/.test(low.slice(Math.max(here.from, low.lastIndexOf(',', m.index) + 1), Math.min(here.to, at + 40)).replace(/, *no .*/, '')) || low[here.to] === '?') continue
    const a: Amount = { at: m.index, end: at, coins: 1 }, before_ = Math.max(here.from, ...amounts.filter((x) => x.end <= m.index).map((x) => x.end))
    const near = low.slice(before_, m.index)
    if (new RegExp(`(?:${'you|we|they|players?|to|must'}) pays?$|spend|cost|loses?|steal`).test(near.slice(-30)) || SOLD.test(low.slice(before_, here.to))) continue
    const more = /the more ([^|,]+?) the more $/.exec(low.slice(here.from, at - (m[1] ?? m[0]).length))
    const right = behind(a, undefined), left = inFront(near.replace(/[ ,:=&+-]+$/, '').replace(new RegExp(`(?:${AND})${WHO}${AUX}$`), ''), before_, 'pay', true)
    const side = more ? null : right !== 'refused' && right.said ? right : left.said ? left : null, s = more ? meant(more[1]!) : side?.said
    // "Coins for saving the cat": somebody shall get them, and the game has no moment for it.
    if (!s && right !== 'refused' && right.keep && low.slice(Math.max(before_, low.lastIndexOf(',', m.index) + 1), m.index).replace(/[^a-z]+/g, ' ').trim().split(' ').every((w) => !w || OPENERS.has(w)) && (/(?<![a-z])for $/.test(low.slice(0, right.from)) ? /^[a-z]{2,}ing(?![a-z])/ : /^(?:when|if|whenever|every ?time|whoever) /).test(low.slice(right.from, right.to)) && !refusedWords(right.from, right.to, null, null)) { unclear.push(said(m.index, right.to)); continue }
    if (!s || paysNothing(s.when) || (side && refusedWords(side.from, side.to, null, s.when))) continue
    // "... let us say 60", "1 coin is fine", "2 per power up": the amount comes a few words later.
    const from = side ? Math.min(side.from, m.index) : here.from, end = Math.max(at, side?.to ?? 0)
    const later = new RegExp(`^[ ,|]*(?:please[ ,|]*)?(?:(?:like|about|around|lets say|let us say|say|maybe|its|make it|just)[ ,]+)*${NUM}(?: ?${unit})?(?= ?(?:$|[|,.?]|or so|is |are |should|each|per |max|but ))`).exec(low.slice(end))
    const spans: [number, number] = [before_, sentenceOf(Math.min(low.length - 1, end + 3)).to]
    if (later && toNumber(later[1]) >= 1 && toNumber(later[1]) < JOKE) {
      const b: Amount = { at: end, end: end + later[0].length, coins: Math.round(toNumber(later[1])) }
      const was = found.findIndex((f) => f.rule && f.at >= end - 2 && f.at <= b.end)
      if (was >= 0) { if (found[was]!.rule!.when.on !== 'words') continue; found.splice(was, 1) }
      add(s.when, b, from, end, spans, true)
      for (const x of refused.filter((r) => r.at >= end && r.at < b.end)) refused.splice(refused.indexOf(x), 1)
    } else if (!found.some((f) => f.rule && JSON.stringify(f.rule.when) === JSON.stringify(s.when))) add(s.when, null, from, end, spans, false)
  }

  // One moment pays once. What was said first stands.
  const once = new Map<string, Earning>()
  for (const f of found.sort((x, y) => x.at - y.at)) {
    const id = f.rule ? JSON.stringify(f.rule.when) : `? ${f.moment!.key}`, twin = f.moment && [...once.values()].some((o) => o.rule?.when.on === 'moment' && o.rule.when.key === f.moment!.key)
    if (!once.has(id) && !twin) once.set(id, { rule: f.rule, moment: f.moment, quote: f.quote, notes: f.notes, at: f.at, end: f.end })
  }
  return { found: [...once.values()], refused, unclear: [...new Set(unclear)], loose: leftOver(), means: (w) => meant(Clause.of(w).low)?.when ?? null }

  /** What could be meant for players and became nothing. Every sentence that is told back here costs the creator a look, so something has to say that somebody gets it. */
  function leftOver(): Spoken[] {
    const out: { from: number; to: number; coins?: number; vague?: true }[] = []
    const taken = (at: number, end: number) => found.some((f) => at < f.end && end > Math.min(f.at, f.end)) || out.some((o) => at < o.to && end > o.from)
    const numbers = [...amounts.map((a) => ({ at: a.at, end: lateEnd(a) })), ...refused.filter((r) => !amounts.some((a) => a.at === r.at)).map((r) => ({ at: r.at, end: r.at + 1 }))]
    /** The part of a sentence around it, and the sentence in front of it when that alone says nothing. */
    const around = (at: number, end: number) => {
      const s = sentenceOf(at), others = numbers.filter((n) => n.at >= s.from && n.at < s.to && (n.at < at || n.at >= end))
      let from = Math.max(s.from, ...others.filter((n) => n.at < at).map((n) => Math.max(n.end, low.lastIndexOf(',', at) + 1))), to = Math.min(s.to, ...others.filter((n) => n.at >= end).map((n) => { const c = Math.max(low.lastIndexOf(',', n.at), ...ANDS.map((x) => low.lastIndexOf(x, n.at))); return c >= end ? c : n.at }))
      if (s.to - s.from > 160 && others.length === 0) { from = Math.max(from, low.lastIndexOf(',', at) + 1); to = Math.min(to, (low.indexOf(',', end) + 1 || s.to + 1) - 1) }
      const own = words(`${text.slice(from, at)} ${text.slice(end, to)}`.toLowerCase()).filter((w) => !OPENERS.has(w.w) && !SAYS_LITTLE.test(w.w))
      if (!own.length && from === s.from && s.from > 0) from = sentenceOf(s.from - 2).from
      return { from, to }
    }
    const hindi = isHindi(flat(text)), deeds = new Set(found.filter((f) => f.rule && DEED.test(low.slice(Math.min(f.at, f.end) - 30, f.at))).map((f) => sentenceOf(f.at).from))
    const nothing = (from: number, to: number) => [SOLD, SELLS, STORY, JOKING, LATER, SHOW, SPEECH].some((re) => re.test(low.slice(from, to)))
    const put = (at: number, end: number, coins?: number, from?: number) => { const p = { ...around(at, end), ...(from !== undefined && { from }) }; if (!nothing(p.from, p.to)) out.push({ ...p, ...(coins !== undefined && { coins }) }) }

    for (const r of refused) {
      if (taken(r.at, r.at + 1)) continue
      const its = sentenceOf(r.at)
      // "The first one to find it gets 5000 coins": when no lock and no contest speaks of it, the page still says it back.
      if (r.few) { const a = amounts.find((x) => x.at === r.at); if (a && (isReceived(low, a) || SIGN.test(low.slice(its.from, a.at)) || EQUALS.test(low.slice(its.from, a.at)) || /^ ?(?:for|to|fur) (?:the )?(?:first|second|third|fourth|\d+(?:st|nd|rd|th))(?![a-z])/.test(low.slice(a.end)))) put(a.at, a.end, a.coins); continue }
      // "The boss carries 400 coins, shoot him and they are yours", "wood should not pay any coins, only opal, 60 coins": the words around it take back what spoke against it.
      const other = r.sure ? ANOTHER_ONE.exec(low.slice(its.from, r.at)) : null
      if (r.sure && !(YOURS.test(low.slice(Math.max(its.from, r.at - 10), its.to)) || TAKES.test(low.slice(its.from, r.at)) || (IN_A_BAG.test(low.slice(its.from, r.at)) && !PRICE.test(low.slice(its.from, r.at).replace(/ (?:an?|the) .*$/, ''))) || (other && (found.some((f) => f.rule && f.at >= its.from && f.at < r.at) || DENIED_HERE.test(low.slice(its.from, r.at)))))) continue
      if (r.sure) { const n = NUM_START.exec(low.slice(r.at)); put(r.at, r.at + (n?.[0].length ?? 1), r.coins, other ? its.from + other.index : undefined); continue }
      const a = amounts.find((x) => x.at === r.at) ?? { at: r.at, end: r.at + (/^.*?(?=[|,]| (?:when|if|for|and|per|each) |$)/.exec(low.slice(r.at))?.[0].length ?? 1), coins: r.coins }
      if (unclear.includes(wish(a, sentenceOf(a.at)))) continue
      const range = RANGE.exec(low.slice(0, a.at)), at = range?.index ?? a.at, s = sentenceOf(a.at)
      const front = low.slice(Math.max(s.from, low.lastIndexOf(',', at - 1) + 1, ...numbers.filter((n) => n.at < at).map((n) => n.end)), at), first = words(front).find((w) => !OPENERS.has(w.w))?.w
      const known_ = meant(front.replace(/[ ,:=]+$/, '').replace(/ (?:for|is|are)$/, '')), label = known_?.when.on === 'moment' ? moments.find((m) => m.key === (known_.when as { key: string }).key)?.label ?? '' : ''
      const alone = !words(front).some((w) => !OPENERS.has(w.w))
      // "Cut down a guard and 4 coins fall out for you", "every lap under a minute, 12 coins", "keep it alive till the end for 500 coins": something is done, and then there are coins.
      const all = low.slice(s.from, at), start = words(all).find((w) => !ASIDE.has(w.w)), rest = low.slice(a.end, s.to)
      // "6 coins a leak and 60 if the station never loses air": what stands behind the next number belongs to that one.
      const own_ = rest.split(/,| (?:and|but|plus|y|et|und|e) (?=[§\d])/)[0]!
      const does = (w: string | undefined) => acts(w) && !BUYS.test(w!), then = /^ ?(?:for|per|if|when|whenever|each|every|a|an) (.*)/.exec(rest)?.[1], due = then ? [4, 3, 2, 1].map((n) => meant(then.split(' ').slice(0, n).join(' '))).find((x) => x) : null
      const asked = !words(all).length && s.from > 0 && low[s.from - 1] !== undefined && /\? *$/.test(low.slice(0, s.from)) && (does(words(low.slice(sentenceOf(s.from - 2).from, s.from)).find((w) => !ASIDE.has(w.w))?.w) || IT_WORKED.test(low.slice(sentenceOf(s.from - 2).from, s.from)))
      const deed = DEED.test(front) || (deeds.has(s.from) && !SELLS.test(front) && front.trim().split(' ').length < 5), priced = refused.some((x) => x.sure && !x.few && x.at >= s.from && x.at < at) && !new RegExp(`(?<![a-z])(?:${GIVE}|${GET})(?![a-z])`).test(front)
      if (DEED.test(front) && !priced) deeds.add(s.from)
      // "Peixe pequeno 3 moedas", "10 coins per hit": a thing and coins, and nothing that speaks of a price or a story. Somebody meant something by it, so it is said back.
      const part = (all.split(',').at(-1)! + own_).replace(/(?<![a-z])(?:without|sin|sans|ohne|sem) (?:an?y? )?[a-z]+/g, ' '), listed_ = refused.filter((x) => x.at >= s.from && x.at < s.to).map((x) => low.slice(Math.max(s.from, low.lastIndexOf(',', x.at) + 1), x.at)).join(',').concat(front).replace(AIMED_AT, ' '), priceless = !GOODS.test(listed_) && !GOODS.test(own_) && !SOLD.test(all) && !SELLS.test(all) && !priced && !GIVES_UP.test(part) && !NOT_PAID.test(all) && !DENIED_HERE.test(part) && !(/(?<![a-z])val(?:e|en|em|ent) *$/.test(front) && GOODS.test(front))
      const plain = priceless && (/^ ?(?:(?:per|for (?:each|every)|pro|por|par|each|every|an?)(?![a-z])|(?:is |are |waiting )?(?:in it )?for (?:you|them|the player|whoever|anyone|everyone)(?![a-z]))/.test(rest) || EQUALS.test(front) || (words(front).length > 0 && words(front).length < 8 && !/^ *(?:for|with) *$/.test(front) && (FOR_EACH.test(front) || new RegExp(`^ *(?:${EVERY}) `).test(front) || !HANDLED.test(front))))
      const done = !SOLD.test(all) && !priced && (deed || !EACH_IS.test(all)) && !GIVES_UP.test(deed ? front + own_ : all + own_) && !NOT_PAID.test(all) && !/^ ?to /.test(rest) && (asked || deed || hindi || GETS_ABROAD.test(front) || GETS_ABROAD.test(rest) || low[at] === '+' || (/[:=] *$/.test(all) && words(all).slice(1).some((w) => does(w.w))) || BRINGS.test(all) || CONDITION.test(all) || PLACE.test(all) || (words(all).length > 2 && does(start?.w)) || [...all.matchAll(/(?<![a-z])(?:you|they|who|that|players?) ([a-z]+)/g)].some((m) => does(m[1])) || AFTER.test(rest) || (!!due && !(due.when.on === 'moment' && couldCost(moments.find((m) => m.key === (due.when as { key: string }).key)?.label ?? ''))))
      if (done || plain || (isReceived(low, { at, end: a.end }) && !(/(?<![a-z])val(?:e|en|em|ent) *$/.test(front) && GOODS.test(front))) || GROWS.test(front) || (!!known_ && !couldCost(label)) || (/[=:] *$/.test(front) && acts(first)) || DONE.test(front) || /(?<![a-z])the (?:\d+(?:nd|rd|th)|second|third|next|other|others|rest) *$/.test(front)
        || (alone && (/^ ?each(?![a-z])/.test(low.slice(a.end)) || new RegExp(`(?<![a-z])(?:${GIVE}|${GET})[ |,:]*$`).test(low.slice(0, s.from))))) put(at, a.end, range ? undefined : a.coins)
    }
    // "Race 7 days in a row and you get 1500", "not 500 coins per run, just 50 for a new record": a number without the word coins.
    for (const m of low.matchAll(new RegExp(`(?<![a-z0-9~$.,§#])${WEAK_NUMBER}(?= ?(?:$|[|,?)]|(?:each|per|for|every|when|if|whenever|and|but|on top|in total|total|lol|please|max|at most|(?:the )?losers?|(?:the )?(?:second|2nd)|nobody|others|more|extra|mas|mais|de plus|noch|por|pour|fur|al|ao|bei|wenn|quand|cuando|quando|obendrauf|dazu|en plus)(?![a-z])))`, 'g'))) {
      // "Whoever has the highest score takes home 20k": a score says who gets it there, and not what.
      const at = m.index, end = at + m[0].length, s = sentenceOf(at), all = low.slice(s.from, s.to).replace(/(?<![a-z])(?:high|highest|best|top|most|longest|(?:score|points|kills) (?:of|over|above)) (?:\d+k? )?(?:scores?|points?|kills?|gold|stars?|life|time)?/g, ' '), front = low.slice(s.from, at), n = Math.round(toNumber(m[1]))
      if (!/\d/.test(m[1]!) || !(n >= 1) || n >= JOKE || amounts.some((x) => at >= x.at && at < x.end) || taken(at, end) || low[s.to] === '?') continue
      const link = LINK.exec(front), paid = ((!!link && !VAGUE.test(link[2] ?? link[3] ?? '')) || A_REWARD.test(front) || (!words(front).length && /^ ?each(?![a-z])/.test(low.slice(end)) && s.from > 0 && new RegExp(`(?<![a-z0-9])${unit}`).test(low.slice(sentenceOf(s.from - 2).from, s.from))) || THATS_IT.test(low.slice(end))) && !A_VALUE.test(front) && !NOT_PAID.test(front) && !PRICE.test(front) && !DENIED_HERE.test(front)
      // "12 coins for beating a level, 48 if it is perfect", "smash a crystal, 25 coins. smash the golem, 250": it goes on like the amount in front of it.
      const last = amounts.findLast((x) => x.end <= at), near_ = !!last && (last.at >= s.from || (s.from > 0 && sentenceOf(s.from - 2).from === sentenceOf(last.at).from)), before_ = /([a-z]+) *$/.exec(front)?.[1] ?? ''
      const headed = (header.includes(s.from) && /^ ?(?:$|[|,]|(?:per|each|every|for|a)(?![a-z]))/.test(low.slice(end))) || (/[a-z] ?[=:] ?$/.test(front) && amounts.some((x) => x.at > at && x.at < s.to) && !GOODS.test(low.slice(s.from, s.to)) && !SOLD.test(low.slice(s.from, s.to)))
      const instead = (near_ && (found.some((f) => f.rule && f.at === last!.at) || DENIED_HERE.test(low.slice(sentenceOf(last!.at).from, last!.at))) && !COUNTS.test(before_) && !(HOLDS.has(before_) && before_ !== 'is' && before_ !== 'are')) || headed
      // "The winner gets 2000 coins, second place 1000, third place 500"
      const placed = near_ && last!.at >= s.from && PLACED.test(front)
      // "Land a backflip = 12, land a double backflip = 40 coins": the word coins stands behind one of them and is meant for all.
      const tag = low.slice(Math.max(low.lastIndexOf(',', at - 1) + 1, s.from), at), twin = TAG.test(tag) && !COUNTED.test(tag) && !GOODS.test(tag.replace(AIMED_AT, ' ')) && amounts.some((x) => Math.abs(x.at - at) < 90 && TAG.test(low.slice(0, x.at)) && !GOODS.test(low.slice(Math.max(0, low.lastIndexOf(',', x.at) + 1), x.at).replace(AIMED_AT, ' ')) && !refused.some((r) => r.sure && r.at === x.at))
      if (!placed && !twin && (instead ? OTHER_THINGS.test(low.slice(Math.max(s.from, last?.end ?? 0), at).replace(FOR_WHAT, '')) : !paid || (OTHER_THINGS.test(all) && !THATS_IT.test(low.slice(end))))) continue
      if (verdictOn(low, { at, end }, s, 0, names) !== 'no') put(at, end, n)
    }
    // "Coins for every overtake", "a level without a mistake pays double": the same without any number.
    for (const m of low.matchAll(new RegExp(`(?<![a-z0-9])(?:${unit} (?:for (?:every|each|any|all|[a-z]+ing)|per|whenever|every ?time|each time|when|if) [a-z]+|pays?(?: (?:you|them|players))? (?:double|triple|twice|half|more|extra|(?:the )?most|a lot|something)(?![a-z]))`, 'g'))) {
      const at = m.index, end = at + m[0].length, s = sentenceOf(at), front = low.slice(s.from, at)
      if (taken(s.from, s.to) || refused.some((x) => x.at >= s.from && x.at < s.to) || amounts.some((x) => x.at >= s.from && x.at < s.to) || low[s.to] === '?') continue
      if (DENIED_HERE.test(front.replace(/(?<![a-z])without(?: (?:an?|any))? [a-z]+/g, '')) || NOT_PAID.test(front) || PRICE.test(`${front}${m[0].split(' ')[0]} `) || verdictOn(low, { at: end - 1, end }, s, 0, names) === 'no') continue
      put(at, end)
    }
    // "A boss gives 10% more coins", "headshots make you earn double coins": there is no number of coins to make a rule from.
    for (const m of low.matchAll(new RegExp(`(?<![a-z0-9])(?:gives?|giving|pays?|paying|drops?|earns?|earning|gets?|getting|receives?|wins?|rewards?|rewarded|doubles?|triples?)(?: (?:to )?${YOU})? ((?:[a-z0-9%§,.+-]+ ){0,5}?)${unit}`, 'g'))) {
      const at = m.index, end = at + m[0].length, s = sentenceOf(at), all = low.slice(s.from, s.to)
      if (amounts.some((x) => x.at < end && x.end > at) || refused.some((x) => x.at >= at && x.at < end) || taken(at, end) || found.some((f) => f.at >= s.from && f.at < s.to) || low[s.to] === '?') continue
      if (DENIED_HERE.test(all) || PRICE.test(`${low.slice(s.from, at)}${m[0].split(' ')[0]} `) || verdictOn(low, { at: end - 1, end }, s, 0, names) === 'no') continue
      put(at, end)
    }
    // "The longer you run the more coins you get", "tips are paid in my coin", "you earn while you drive". When something else is on offer, this only says it in general.
    if (!found.length && !out.length) for (const m of low.matchAll(new RegExp(`(?<![a-z0-9])(?:${unit}|(?:you|they|players?|people|every(?:one|body)|who|to) (?:can |could |should |will |must )?earns?(?! (?:[a-z]+ )?(?:points?|xp|score|stars?|respect|badges?|medals?|gold|gems?)))`, 'g'))) {
      const at = m.index, end = at + m[0].length, s = sentenceOf(at), all = low.slice(s.from, s.to)
      if (taken(s.from, s.to) || refused.some((x) => x.at >= s.from && x.at < s.to) || amounts.some((x) => x.at >= s.from && x.at < s.to) || low[s.to] === '?') continue
      if (!EARNS.test(all) || DENIED_HERE.test(all) || GIVES_UP.test(all) || NOT_PAID.test(low.slice(s.from, at)) || PRICE.test(low.slice(s.from, at)) || verdictOn(low, { at: end - 1, end }, s, 0, names) === 'no') continue
      put(at, end)
      if (out.length) { out.at(-1)!.vague = true; break }
    }
    return out.sort((x, y) => x.from - y.from).map(({ from, to, coins, vague }) => ({ words: said(from, to), ...(coins !== undefined && !SECOND_AND_THIRD.test(low.slice(from, to)) && { coins }), ...(vague && { vague }) })).filter((l, i, all) => l.words.length > 2 && all.findIndex((x) => x.words === l.words) === i)
  }
}

/** "The dam holds? 90 coins." */
const IT_WORKED = /^(?!\s*(?:how|what|why|who|where|when|which|can|could|do|does|did|will|would|should|want|wanna|need|got|ready) )[^|?]{4,60}(?<![a-z])(?:holds?|held|works?|worked|stands?|survives?|survived|lasts?|makes? it|made it|done|safe|alive|clean|perfect|finished|intact|won|saved|unbroken|undamaged|full|solved|caught|found) *\? *$/
/** "A stake through the heart": the heart is no thing for sale there. */
const AIMED_AT = /(?<![a-z])(?:(?:[a-z]+ )?(?:through|into|past|onto) (?:the |an? |his |her |their |my |your )?[a-z]+|(?:in|to|on|at) (?:the |an? |his |her |their |my |your )?(?:hearts?|heads?|eyes?|face|chest|neck|knees?|legs?|back|wings?|mouth|belly|nose|tail|target|goal|net|hoop|basket|middle|cent(?:re|er)|bulls ?eye)(?![a-z]))/g
/** "Garlic kill: 3". */
const TAG = /[a-z] ?[=:] ?$/
const COUNTED = /(?<![a-z])(?:lives|life|levels?|players?|speed|waves?|rounds?|time|timer|score|points?|hp|health|laps?|maps?|cars?|enemies|bosses|kinds?|size|version|days?|weeks?|supply|fee|tax|price|cost|max|min|total|seconds?|minutes?) ?[=:] ?$/
/** "Between 5 and 20 coins per kill": the last number is not what they get. */
const OPEN_RANGE = new RegExp(`(?<![a-z0-9])(?:between ${NUM_AT} ?(?:and|to|or|-)|${NUM_AT} ?(?:to|or|bis|oder|o|ou)) $`)
const ASIDE = new Set('ok okay so also and but then plus btw please yeah yes oh well basically the idea rule rules is'.split(' '))
const CONDITION = /(?<![a-z])(?:if|when|whenever|whoever|any(?:one|body) (?:who|that)|every(?:one|body) (?:who|that)|every|each|once|after|per|till|until|without|perfect|clean|flawless|streaks?|combos?|in a row|winning|winners?|(?:under|within|below|over|(?:less|more|faster) than|at least) \d+)(?![a-z])/
/** "Each new sword is 90 coins": a price, or a moment would have been found. */
const EACH_IS = /^[ ,]*(?:each|every|any) (?:[a-z]+ ){1,2}(?:is|are) *$/
/** What players do, said as a thing: "every kill is 20 coins", "killstreak of 5 = 100 coins", "all right 1000 coins". Nobody sells it. */
const DEED = /(?<![a-z])(?<!(?:new|extra|another|buy|more|next) )(?:(?:kill|win|combo|win(?:ning)?) ?streaks?|streaks?|combos?|(?:double|triple|multi|final)? ?kills?|knock ?outs?|kos?|head ?shots?|wins?|victor(?:y|ies)|goals?|touch ?downs?|strikes?|spares?|hole ?in ?ones?|home ?runs?|wickets?|baskets?|dunks?|check ?mates?|deliver(?:y|ies)|saves?|catch(?:es)?|flips?|stunts?|overtakes?|assists?|laps?|quests?|missions?|rescues?|escapes?|records?|(?:all|everything|every one|answers?) (?:right|correct)|(?:right|correct) (?:answers?|guess(?:es)?)|perfects?|flawless|clean|gol(?:es|s)?|tore?|buts?|treffer|siege?|victorias?|vitorias?|victoires?|entregas?)(?: (?:of|over|under|with|without|in) [^,|]{1,30}| up)?[ :=-]*(?:(?:is|are|be|its|thats|es|ist|est) )?$/
/** Somebody gets it, in a language that this reader does not know any better. */
const GETS_ABROAD = /(?<![a-z])(?:dapat|mendapat(?:kan)?|menang|hadiah|makakakuha|makukuha|panalo|kazan(?:ir|irsin|iyor|an)?|alirsin|verir|dostajesz|dostaje|wygrywa|otrzymuje|zarabia|krijgt|krijg|wint|verdient|levert|vince|vinci|guadagn(?:a|i|ano)|riceve|ricevi|ottiene|ottieni|primeste|primesti|castiga|vinner|tjanar|guadagnare|vincere)(?![a-z])/
const BRINGS = /(?<![a-z])(?:brings?|fetch(?:es)?|yields?|ends? with|(?:is|are|be) good for|deserves?|tips?|sends?|makes? you|expects?)(?: (?:you|them|home|in|back))* *$/
const PLACE = /^(?:the )?(?:first|second|third|last|1st|2nd|3rd)(?: (?:place|one|player))?[ :=]*$/
const FIRST_HOME = /(?<![a-z0-9])(?:quem (?:chega[r]?|cruza a linha|termina[r]?) (?:em )?primeiro|(?:el|la|quien) (?:que )?(?:llega|llegue|cruza la meta|termina) (?:de |el |la )?primer[oa]?|wer (?:als erste[rs]? |zuerst )(?:ins ziel (?:kommt|fahrt)|im ziel ist|ankommt)|(?:celui |celle )?qui (?:arrive|finit|termine) (?:en )?premi(?:er|ere)(?: place)?)(?![a-z0-9])|(?<![a-z0-9])(?:the |whoever )?(?:is |comes )?(?:first|1st) (?:(?:one|player|person|guy|car|driver|racer|rider|kart|horse) )?(?:to |that |who |over |across |past )(?:finish(?:es)?(?: the (?:race|track|lap))?|(?:cross(?:es)? |reach(?:es)? )?the (?:finish(?:ing)?(?: line)?|line|goal))(?! ?(?:all|every|\d|the)(?![a-z]))(?![a-z0-9])/g
/** "For each mushroom 5 coins" */
const FOR_EACH = /(?<![a-z])(?:for (?:each|every)|fur jede[nrsm]?|pro|por cada|pour chaque|per ogni) (?:[a-z0-9]+ ){0,5}[a-z0-9]+ *[:=]? *$/
/** "S rank = 250 coins", "50 croissants equal 1 coin" */
const EQUALS = /(?:[=:]|(?<![a-z])(?:equals?|is|are|son|sind|ist|es|sont|sono)) ?(?:(?:a |the )?(?:jackpot|reward|prize|bonus|bounty|extra|plus|another)(?: of)? ?)?$/
/** What is done with coins in a story: "the dog finds 3 coins", "he sits on 1 million coins". A verb in front of a number, that is not about giving. */
const HANDLED = new RegExp(`(?<![a-z])(?:was|were|has|have|had|about|with|avec|mit|con|com|de|d|of|like|on|in|into|under|only|than|to|from|at|or|not|the|his|her|their|my|your|takes?|took|finds?|found|carr(?:y|ies)|holds?|hides?|hid|keeps?|costs?|steals?|stole|eats?|ate|shows?|says?|owes?|throws?|pays?|spends?|puts?|bury|buries|burns?|melts?|back|over|collects?|counts?|loses?|lost|needs?|wants?|contains?|leaves?|sells?|buys?|bets?|moves?|makes?|made|gives?|gets?|drops?|pick up|picks up|see|sees|open|opens|craft|crafts|start|(?<!(?:while|when|by|for|without|after|before) )[a-z]{2,}(?:ed|ing))${ABOUT} *$`)
const ANOTHER_NUMBER = new RegExp(`,(?!\\d{3}(?!\\d))|[()=]|(?<![a-z0-9]):|(?<= )(?:and|plus|y|et|und|e|aur) ${NUM} ?(?=(?:when|if|for|once|after|each|every|per|on|at|whenever|al|cuando|si|por|wenn|fur|bei|pro|quand|pour|quando|se|ao|on top|extra)(?![a-z])| *$|,)`)
const ANDS = [' and ', ' then ', ' plus ', ' et ', ' und ', ' y ', ' e ', ' aur ']
/** "A new gun is 500 coins": what is new or one more is for sale, also where the game knows a moment about guns. */
const NEW_THING = new RegExp(`^ ?(?:(?:and|but|or) )?(?:an?|the|each|every|any|one) (?:brand )?(?:new|second|2nd|third|3rd|extra|other|better|bigger|stronger|spare|gold(?:en)?) (?:[a-z]+ )?${GOODS.source.replace('(?<![a-z])', '')}`)
const TO_WHOM = /^[^|]*(?<![a-z])to (?:whoever|(?:any|every)(?:one|body)|(?:the |a |any |every |all )?(?:players?|people|ones?|persons?|guys?)|those) (?:who |that )?(?!kill|beat|defeat|slay)[a-z]/
/** "Per kill" says what a number is paid for, and not what the number counts. */
const FOR_WHAT = /(?<![a-z])(?:per|each|every|an?|for(?: (?:the|an?|each|every))?) [a-z]+/g
const PLACED = /(?<![a-z0-9])(?:2nd|3rd|4th|5th|second|third|fourth|fifth|zweite[rnsm]?|dritte[rnsm]?|segund[oa]|tercer[oa]?|terceir[oa]|deuxieme|troisieme)(?: (?:place|platz|lugar|one|gets?|wins?|is))* ?[=:]? *$/
/** "Second gets 1000, third 500": two numbers, and nobody can say which one is meant. */
const SECOND_AND_THIRD = /(?<![a-z0-9])(?:2nd|second|zweite[rnsm]?|segund[oa]|deuxieme)(?![a-z0-9]).*\d.*(?<![a-z0-9])(?:3rd|third|dritte[rnsm]?|tercer[oa]?|terceir[oa]|troisieme)(?![a-z0-9]).*\d/
const AFTER = /^ ?(?:for (?:every|each|(?!nothing)[a-z]+ing)|if|when|whenever|every time|each time)(?![a-z])/
/** It is lost, owed, or there is none of it. */
const GIVES_UP = /(?<![a-z])(?:go(?:es)? on for|los(?:e|es|ing)|costs?|(?:has|have|had|must|needs?|needed) (?:to )?(?:pay|give|hand)|nothing|nobody|never|nah|not even|repairs?|fines?|penalty|max(?:imum)? (?:is |a |per )|limit|fake|effect|joke|looks?|smells?|shows?|just there|for the score|of score)(?![a-z])/
/** Whoever does this wants to have something, so the coins behind it are its price. */
const BUYS = /^(?:craft|open|upgrade|unlock|start|get|buy|swap|trade|skip|refill|play|enter|join|change|repair|paint|use|try|build|hire|place|summon|equip|call|take|pay|throw|put|spend|sell|bet|drop|retry|restart|extend|add|give|make|set|let|bury|hide)(?:s|ing)?$/
const A_REWARD = /(?<![a-z])(?:rewards?|prizes?|bonus|payouts?|money|bounty|salary|wages?)(?: (?:for|per) [a-z ]+)? ?[:=]+ *$/
/** "200 coins for a sword that is worth 20" */
const A_VALUE = /(?<![a-z])for (?:an?|the|his|her|one) (?:[a-z]+ ){1,4}(?:that|which) (?:is|are) worth *$/
const THATS_IT = /^ ?[|.,]+ ?(?:(?:(?:that is|thats|that s|its|it is|these are|those are|all|always|everything)(?: all)?(?: in)? )(?:coins|tokens)(?![a-z])|(?:coins|tokens)(?: of course| obviously| yes)?(?= *(?:$|[|.,])))/
const NUM_START = new RegExp(`^§?${NUM_AT}(?: [a-z$]+)?`)
/** "Between 100 and 500 coins", "100-500 coins", "100 or 200 coins". */
const RANGE = new RegExp(`(?<![a-z0-9])(?:(?:somewhere |anywhere )?(?:between|from) )?${NUM_AT} ?(?:and|to|or|§|-) ?$`)
/** "... and see your coins grow by 9 coins". */
const GROWS = /(?<![a-z])(?:your|their|his|her|the) (?:coins?|wallets?|bags?|balances?|accounts?|pockets?) (?:grows?|rises?|goes? up|increases?|gets? (?:bigger|fatter|heavier))(?: by)? *$/
/** "All of them lit 2000 coins": something is done, and a number stands behind it. */
const DONE = /(?<![a-z])(?:[a-z]{3,}ed|dead|down|done|won|gone|beaten|caught|found|lit|broken|built) *$/
/** "Each one drops 5" says nothing without the sentence in front of it. */
const SAYS_LITTLE = new RegExp(`^(?:each|every|a|one|per|it|\\d+|${GIVE}|${GET})$`)
const EARNS = /(?<![a-z])(?:earn(?:s|ed|ing)?|(?:is|are|be|get|gets) paid|(?:you|players?|they|people|who) (?:will |can |should )?gets?|gives?|(?:should be|be|is|are) worth|rewards?|rewarded)(?![a-z])/
const YOURS = /(?<![a-z])(?:(?:they|those|these|it|all|coins?) (?:is|are|will be) (?:all )?(?:yours|theirs)|(?:whoever|anyone|who|you|players?|the winner)(?: [a-z]+){0,5} (?:keeps?|gets?|takes?|pockets?) (?:them|it|those|all)|(?:take|bring|carry) (?=§?\d)[^|]*home|(?:i|we) owe (?:you|them|him|her))(?![a-z])/
/** "Take the chequered flag, take 95 coins". */
const TAKES = /(?:[a-z]+ ){2,}[a-z]+ ?(?:,|(?<![a-z])(?:and|then))+ *(?:then )?(?:you )?(?:take|pocket|collect|cash in|walk away with)(?: home)? *$/
/** "The company pays a bonus of 45 coins", "gets a cheque of 200 coins". */
const IN_A_BAG = new RegExp(`(?<![a-z])(?:${GIVE}|${GET}|brings?)(?: ${YOU})? (?:an? |the )?(?:[a-z]+ )?(?:cheque|check|tip|bonus|bag|chest|gift|envelope|bounty|pile|stack|pouch|sum|prize|reward) of *$`)
const ANOTHER_ONE = /(?<![a-z])(?:only|just|but|(?:an?|the) (?:normal|bad|good|other|usual|easy|hard|small|big)|others?|the rest)(?: [a-z]+){0,2}[ ,:=]*(?:(?:with|for|is|are|gets?|gives?|pays?) )?$/
/** In front of a number these say what is counted: "wave 5", "top 3". */
const COUNTS = /^(?:levels?|waves?|camps?|rounds?|stages?|laps?|nights?|days?|floors?|top|first|last|number|no|season|chapter|part|act|room|zone|world|version|tier|step|than|times?|under|over|within|after|before|every|each|next|until|to|beat|kill|clear|win|collect|get|finish|survive|reach|find|place|x)$/
/** Then a bare number can be about these. */
const OTHER_THINGS = /(?<![a-z])(?:points?|pts|xp|score|gold|gems?|diamonds?|cash|dollars?|stars?|health|hp|ammo|bullets?|lives|life|energy|kills?|seconds?|minutes?|percent|cards?|wood|keys?|speed)(?![a-z])/
const DENIED_HERE = /(?<![a-z])(?:no|not|never|nobody|nothing|none|without|dont|zero|nada|kein\w*|sin|sans|sem|aucune?)(?![a-z])/
const SELLS = /(?<![a-z])(?:(?:go(?:es)?|carry|keep) (?:on|going) for|sells?|sold|costs?|price|trades?|trader|merchant|market)(?![a-z])/

/** "give 200 LAMP": nobody has told the server the ticker, but capitals behind a number are one. These are not. */
export const TICKER = /\d\s*\$?(?!(?:HP|XP|MP|KO|KOS|AI|NPCS?|FPS|DPS|RPM|KMH|MPH|PM|AM|UTC|SOL|USDC?|EUR|VR|PVP|AOE|COINS?|POINTS?|KM|M|X|TIMES|LFG|TOKENS?|MIN|SEC)\b)(?<=\s|\$)([A-Z][A-Z0-9]{1,9})\b/
