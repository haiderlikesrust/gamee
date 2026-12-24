import { strictFranchisesIn } from '../flavor'
import { MOBS } from './moments'
import { ABOUT, ACTING, AUX, GET, GIVE, YOU } from './pay'
import { NUM } from './words'

// Why nobody earns an amount although it stands next to a word of paying: "nobody gets 100 coins for a wave", "your
// rival gets 40 coins", "the dev gets 100 coins a boss", "what if a headshot paid 100 coins". It asks what earn.ts
// does not: is it denied, who is it for, is it meant at all, and does everybody have the same right to it.
// All of this is about the build of a sentence, so it knows no single game.

/**
 * no: it is said that no player earns this. open: it could be meant, so the creator is told and nothing is offered. few:
 * it is promised to somebody, only not to everybody who does it, so it is told unless a lock or a contest speaks of it.
 */
export type Verdict = 'no' | 'open' | 'few' | null
export interface Names { /** What the enemies are called in this text. */ foes: readonly string[]; /** Words for the one that is played: "u are a knight". */ self: ReadonlySet<string> }

const w = (s: string) => `(?<![a-z0-9])(?:${s})(?![a-z0-9])`
const THE = '(?:the|an?|every|each|all|any|your|his|her|their|my|our|some|other|that|this|one)'

// ---- Denied
const NOT = "(?:(?:do|does|did|will|would|should|shall|can|could|must|may|is|are|was) ?(?:not|n't|nt)|cannot|not(?! only)|never|no longer|nicht|nie|nunca|jamas|jamais)"
const NOBODY = '(?:nobody|no ?one|none|nothing|no (?:single )?(?:player|players|person|people|one)|niemand|keiner|nadie|ningun jugador|personne|ninguem)'
/** Words that can stand between the "not" and the paying, and change nothing about it. */
const BETWEEN = `(?: (?:ever|even|really|actually|just|simply|also|still|again|any|more|longer|anymore|want|wants|need|like|let|allow|to|the|a|for|it|be|should|will|would|can|could|must|have|has|got|game|${YOU}))*`
const DENIED = new RegExp(`(?<!why )${w(NOT)}${BETWEEN} (?:${GIVE}|${GET}|reward|rewarded)(?: (?:to )?${YOU})?${ABOUT} *$`)
const DENIED_TO_ALL = new RegExp(`${w(NOBODY)}(?: (?!but|and|so|then|if|when|or)[a-z0-9]+){0,7} ?${AUX}(?:${GIVE}|${GET})(?: ${YOU})?${ABOUT} *$`)
/** "We stopped giving 80 coins for headshots", "no more 80 coins for headshots", "you will never see 100 coins for a win". */
const STOPPED = new RegExp(`${w('stop(?:s|ped|ping)?|quit|remov(?:e|ed|es|ing)|cancel(?:l?ed|s)?|delet(?:e|ed|es|ing)|refus(?:e|es|ed|ing)|avoid(?:s|ed|ing)?|got rid of|get rid of|no more|no longer|against|hates?|instead of|rather than|forget about')}(?: (?:to|the|of|giving|paying|handing out|getting|earning|give|pay|get|those|these|that))*${ABOUT} *$|${w(NOT)}${BETWEEN} (?:see|find|touch|expect|have|reach|hold)${ABOUT} *$`)
/** Somebody has to pay it: "whoever comes last owes the winner 50 coins". */
const OWED = new RegExp(`${w('owes?|owing|must pay|has to pay|have to pay|pays? a fine of|fined')} ?(?:[a-z]+ ){0,3}${ABOUT} *$`)
const HAS_TO = new RegExp(`(?<![a-z])(?:muss|mussen|musst|debe[ns]?|tiene[ns]? que|hay que|doit|doivent|dois|deve[mr]?|tem que|deb[eo]no)(?: (?:er|sie|man|du|jeder|der|die|spieler|dann|einfach))*${ABOUT} *$`)
/** "10 coins damage", "a 50 coin fine". */
const A_LOSS = /^ ?(?:in |of |a |as )?(?:damage|fines?|penalt(?:y|ies)|tax(?:es)?|debts?|toll|rent|ransom|bail|deposit|stake|bets?|ante|buy ?in|discount|refund|less|loss|cheaper|off)(?![a-z])/
/** "I was going to give 1000 coins per boss but no." */
const GIVEN_UP = new RegExp(w('(?:was|were) (?:first )?(?:going to|thinking (?:of|about)|planning to|about to)|wanted to (?:give|pay) at first|used to (?:give|pay|get|be)'))

// ---- For whom
/** Who is on the other side in these games, and who only stands around it. */
const OTHERS = `enem(?:y|ies|ys)|foes?|monsters?|villains?|boss(?:es)?|beasts?|golems?|rivals?|opponents?|dealers?|kings?|queens?|emperors?|generals?|lords?|guards?|creatures?|thie(?:f|ves)|traders?|merchants?|shop ?keepers?|bank|church|casino|villagers?|npcs?|bad guys?|computer|machine|ai|assistant|influencers?|streamers?|kols?|youtubers?|celebs?|celebrities|testers?|partners?|sponsors?|artists?|designers?|friends?|budd(?:y|ies)|cousins?|brothers?|sisters?|mothers?|fathers?|mom|mum|dad|wife|husband|girlfriend|boyfriend|uncle|aunt`
const MINE = 'devs?|developers?|creators?|founders?|owners?|admins?|mods?|marketing|treasury|myself|team|(?:my|team|dev|creator|marketing|our) (?:own )?(?:wallet|bag|pocket|account|address|team|self)'
const PLURAL = new RegExp(`^(?:${MOBS})$`)
const GETS = new RegExp(`(?:^|(?<= ))${AUX}(?:${GET})${ABOUT} *$`)
const HANDS = new RegExp(`${w('pays?|paying|gives?|giving|hands?|sends?|sending|awards?|grants?|offers?|transfers?|wires?')} (?:over |out |back )?(?:to )?(?:(${THE}) )?(?:(?!for|of|at|on|in|per|with)[a-z]+ )?([a-z]+)${ABOUT} *$`)
/** Behind the amount: "25 coins go to the rival". */
const TO = new RegExp(`^ ?(?:(?:will|should|must|shall|can) )?(?:(?:be|get|gets|are|is|go|goes|going|sent|given|paid|transferred|handed|back|straight|directly|over|out) )*(?:to|into) (?:(${THE}) (?:[a-z]+ )?)?(${MINE}|${OTHERS})(?![a-z])`)
/** "If we hit 1m mcap", "once it bonds": something about the coin, which no game can see. */
const MARKET = new RegExp(w('(?:if|when|once|at|after|until|till|every|each) (?:[a-z0-9$.,\u0001]+ ){0,5}?(?:mcap|market ?cap|mc|ath|all time high|bond(?:s|ed|ing)?|graduat(?:e|es|ed|ion)|gets? listed|listing|\\d+k? holders|raydium|sol price|(?:coin|token|chart|price|bag) (?:(?:is |will )?(?:moon|pump|send)(?:s|ing|ed)?|(?:does|makes|goes|is|hits|reaches) (?:an? )?(?:\\d|up|parabolic|new)|\\d+ ?x))'))
/** "A hole that is 30 coins wide". */
const MEASURED = /^ ?(?:wide|long|high|tall|deep|thick|heavy|apart|away|glued|stacked)(?= *(?:$|[,|.]|(?:and|or|but|together|up|on)(?![a-z])))/
/** "Repair kit 30 coins, after every race you need one". */
const NEEDED = /(?<![a-z])(?:you|they|players?|everybody|everyone) (?:will |always |all )?(?:needs?|buys?|wants?) (?:one|it|them|some)(?! (?:for|to))(?![a-z])/
/** "Not sure if 25 coins per wave makes sense". */
const DOUBTED = new RegExp(`${w('(?:not sure|unsure|no idea|idk|i (?:do not|dont) know|wonder(?:ing)?|(?:cant|cannot|can not) decide|still thinking)(?: yet)? (?:if|whether|about|how)')} [^|]*$`)
/** "Boss waves would pay 300 coins if this was a casino". */
const WERE_IT = /(?<![a-z])if (?:this|it|that|we|i|the game|the coin) (?:was|were|had)(?![a-z])/
/** "Villagers sell bread for 4 coins every morning". A player who sells something is another matter. */
const SELLS = /(?<![a-z])(?!(?:you|they|players?|who|can|to|and|or|then|i|we)(?![a-z]))[a-z]+ (?:sells?|rents?|offers?|trades?|swaps?|repairs?|fix(?:es)?|heals?) (?!you )[^,|]{0,40}for(?: only| just)? *$/
/** "Bounty hunters are paid 500 coins to catch you", "send 100 coins to 0xabc". */
const AGAINST_ME = new RegExp(`^ ?(?:to|for) (?:catch|kill|hunt|stop|find|chas|beat|shoot|eat|track|bring)[a-z]* (?:down )?(?:you|the player|players|them|him|her)(?: down)?(?![a-z])`)
const TO_ADDRESS = /^ ?(?:to|into|at) (?:0x[0-9a-z]+|[a-z0-9-]+\.(?:sol|eth|com)|(?=[a-z]*\d)[a-z0-9]{20,}|(?:this|the following|my) (?:address|wallet))/
const FOR_ME = /^ ?(?:for|to) (?:myself|me(?! to )|my ?self|the (?:devs?|creators?|team))(?![a-z])/
const FROM_PLAYERS = /^ ?(?:away )?(?:from|out of) (?:the |your |a |an |his |her |their |every |each |all )?(?:losers?|other(?: (?:players?|people|guy|one|side))?s?|victims?|friends?|everyone|everybody|your (?:own )?(?:pockets?|wallet|bag))(?![a-z])/
/** Somebody who writes about the players is not one of them. */
const SOMEBODY = new RegExp(w('somebody|someone|anybody|anyone|everybody|everyone|whoever|players?|people|they|myself|my (?:own )?(?:wallet|bag|pocket|account)|dev|(?:making|building|creating|launching|made|built) (?:this|the|my|a|your) (?:game|coin)'))
const TO_ME = new RegExp(`(?:${w(`i ${AUX}(?:${GET})`)}|${w('(?:pays?|gives?|sends?|gives?|transfers?) (?:me|us|my (?:own )?(?:wallet|bag|account)(?: [a-z0-9]+)?)')})${ABOUT} *$`)

// ---- Not meant
const HAPPENED = '(?<!(?:get|gets|getting|be|is|are|been|being) )(?:gave|paid|got|dropped|earned|threw|handed|sent|made|won|would (?:give|pay|get|drop|earn))'
const AS_IF = new RegExp(`${w('if|imagine|suppose|pretend')}[^|?]*?${w(HAPPENED)}(?: ${YOU})?${ABOUT} *$`)
const FEELS = new RegExp(`${w('(?:feels?|as if|as though|looks?|sounds?) (?:like )?')} ?[^|,]{0,30}(?:${GET}|won|got|gave|gives?|worth)${ABOUT} *$`)
const SUPPOSED = new RegExp(`${w('imagine|suppose|supposing|pretend|assume|assuming')} [^|]*$`)
const WISHED = new RegExp(w("(?:would|d|id|wed) (?:love|like)|i want|we want|wish|be (?:so )?(?:cool|nice|great|awesome|sick|fun|dope|good|amazing)|love it|make it"))
const ASKED = /^(?:(?:ok|so|and|but|or|also|btw|hmm+|well|then) )*(?:should|shall|would|what if|is|are|do|does|did|how much|how many|why|which|maybe)(?![a-z])/
const OTHER_WORLD = new RegExp(`${w('(?:other|another|most|some|many|normal|old|real|similar|second|last|previous|next) (?:games?|coins?|tokens?|projects?|versions?)|real life|(?:in|on) my (?:discord|telegram|chat|server|stream)|(?:my|a) (?:friend|buddy|bro|cousin|brother|sister|mate)s? (?:made|has|had|have|built|makes|plays?|got|once)')}`)

// ---- Not for everybody who does it
const CHANCE = new RegExp(w('\\d+ ?(?:%|percent) (?:chance|probability|of the time)|(?:chance|chances|odds) (?:to|of|for|that)|(?:lucky|random) (?:players?|ones?|winners?|wallets?|person|people|guy|amount|number|reward|prize)|at random|randomly|sometimes|(?:maybe|perhaps|might|could) (?:you |they |even )?(?:wins?|earns?|gets? lucky)|jackpots?|lotter(?:y|ies)|raffles?|roll (?:the|a) dice|(?:dice|coin) (?:flip|roll)'))
const HOLDERS = new RegExp(`${w(`(?:if|when|whenever|who|whoever|as long as|only|everyone|everybody|anyone|players?|people|while) (?:${YOU} |he |she )?(?:holds?|holding|owns?|owning|have|has|having|with)(?: (?:at least|more than|over|a minimum of|min))? ${NUM} ?(?:of )?(?:\\$?[a-z]+ )?(?:coins?|tokens?)`)}|${w(`(?:coin ?|token ?)?holders? (?:(?:with|of|who|that|have|has) [^,|]{0,40} )?${AUX}(?:${GET})`)}`)
const FIRST_FEW = new RegExp(w(`first (?:${NUM} )?(?:players?|people|persons?|ones?|guys?|wallets?|users?|dudes?) (?:who|that|to|with)`))
export const NEW_THOUGHT = /^.*(?<![a-z])(?:and|but|plus|also) (?=(?:every|each) [a-z]+ )/
/** In the world of the game, where everybody can see them: "30 coins drop on the ground". */
const LIES_THERE = /^ ?(?:will )?(?:drops?|falls?|spills?|rolls?|scatters?|lies?|are|pop|burst|explode|fly|flies) (?:out |down |all )?(?:on|onto|over|around|everywhere|in|into|to|across) (?:the )?(?:ground|floor|street|road|water|river|grass|snow|sand|air|place|screen|map)(?![a-z])/

/** What the player is in this text: "u are a cursed knight", "play as a shark". */
const MOVES = 'climb|run|jump|walk|hop|swim|drive|ride|race|fly|fight|slide|surf|escape|travel|explore|dig|crawl|swing|skate|roll|flee|defend|hunt'
export const selfIn = (low: string): Set<string> => {
  // "A small fox climbs floating islands": who the first sentence is about.
  const first = new RegExp(`(?:^|\\||(?<![a-z])(?:about|with|where|as)) ?(?:(?:a|an|the|one|my|our) )?(?:[a-z]+ ){0,2}?([a-z]{3,}) (?:(?:is|who|that|with [a-z0-9 ]{2,24}) )?(?:${MOVES.replace(/(?<=[a-z])e(?=\|)/g, 'e?')})(?:s|es|ing|[bgmnpv]ing)(?![a-z])`).exec(low.slice(0, 240))?.[1]
  return new Set([...(first && !/^(?:you|they|players?|people|everyone|and|who|that|enem.*|game)$/.test(first) ? [first.replace(/s$/, '')] : []), ...told(low)])
}
const told = (low: string) => ([...low.matchAll(new RegExp(`(?<![a-z])(?:(?:you|players?|everyone|everybody|we) (?:are|is|be|play(?:s|ing)?|control)|play(?:s|ing)? as|playing)(?: as)? (?:an? |the |all )?((?:[a-z]+ ?){1,4})`, 'g'))].flatMap((m) => m[1]!.trim().split(' ').filter((x) => x.length > 2 && !/^(?:the|and|with|who|that|for|from|get|not|can|all|one|out|have|has|paid|good|very|just|only|when|win)$/.test(x)).map((x) => x.replace(/s$/, ''))))

/** low: the whole text, prepared by earn.ts. a: the number and its coins. s: the sentence around it. floor: where the amount in front of it ends. */
/** "Pay 30 coins a race and win 100 coins": they pay first. */
const STAKE = /^(?:[^|]*[^a-z|])?(?:(?:and|then|to|or) (?:you |they )?(?:can |may )?(?:win|get|earn|receive|take) (?:up to |back |the |a |an )*(?:§?\d|double|twice|triple|back|pot|jackpot|chance|shot)|to (?:enter|play|join|race|start|take part)(?![a-z]))/

export function verdictOn(low: string, a: { at: number; end: number }, s: { from: number; to: number }, floor: number, names: Names): Verdict {
  const all = low.slice(s.from, s.to), front = low.slice(Math.max(s.from, floor), a.at), rest = low.slice(a.end, s.to)
  const clause = front.split(/[,(:]| but /).at(-1)!, tail = rest.split(/[,|]| but /)[0]!
  if (DENIED.test(front) || DENIED_TO_ALL.test(clause) || GIVEN_UP.test(front) || STOPPED.test(front) || SELLS.test(front) || OWED.test(front) || A_LOSS.test(rest)) return 'no'
  if (/(?:^ *|[,|:] ?|(?<![a-z])(?:and|you|they|players?|everyone) )(?:pay|spend|bet|put (?:in|down)|insert) $/.test(front) && STAKE.test(rest)) return 'no'
  const who = receiver(clause, names) ?? (TO.test(rest) || (FOR_ME.test(rest) && !/(?<![a-z])worth(?: [a-z]+)? *$/.test(front)) || AGAINST_ME.test(rest) || TO_ADDRESS.test(rest) || FROM_PLAYERS.test(rest) ? 'no' : null)
  if (who) return who
  // "Wer verliert muss 5 Münzen in die Kasse legen": there the verb stands behind the coins.
  if (HAS_TO.test(clause) && !/(?<![a-z])(?:bekomm|krieg|erhalt|verdien|recib|gan|gagn|recev|receb)/.test(tail)) return 'no'
  if ((TO_ME.test(front) || /(?<![a-z])my (?:own )?(?:bag|wallet|pocket)(?![a-z])/.test(tail)) && SOMEBODY.test(all.replace(/(?<=from )my (?:own )?(?:bag|wallet|pocket)/, 'myself'))) return 'no'
  if (((AS_IF.test(front) || SUPPOSED.test(front)) && !WISHED.test(all)) || FEELS.test(front) || WERE_IT.test(all) || MARKET.test(all) || OTHER_WORLD.test(front) || elsewhereIn(front)) return 'no'
  if (MEASURED.test(rest) || NEEDED.test(rest)) return 'no'
  if (DOUBTED.test(front)) return 'open'
  if (CHANCE.test(clause) || CHANCE.test(tail) || FIRST_FEW.test(front) || FIRST_FEW.test(tail) || HOLDERS.test(low.slice(s.from, a.at).replace(NEW_THOUGHT, '')) || HOLDERS.test(rest)) return LIES_THERE.test(rest) ? 'no' : 'few'
  if (LIES_THERE.test(rest)) return 'no'
  return low[s.to] === '?' && ASKED.test(all.trim()) ? 'open' : null
}

/** "In Call of Duty a boss would give 700 coins", and not "in Minecraft style". */
const elsewhereIn = (front: string) => { const m = /(?<![a-z])(?:in|from|at) (.{3,40})$/.exec(front.replace(/(?<=(?<![a-z])in .{3,30}?)(?= (?:a|an|the|you|they|we|every|each|players?|people) ).*$/, '')); return !!m && strictFranchisesIn(m[0]).length > 0 && !/^(?:.{3,24}) (?:style|like|type|vibes?|world)/.test(m[1]!) }

/** "Your rival gets 40 coins", "every king is paid 500 coins", "that pays the dev 100 coins". */
function receiver(clause: string, { foes, self }: Names): Verdict {
  const mine = new RegExp(`^(?:${MINE})$`), purse = /^(?:wallet|bag|account|address)$/, other = new RegExp(`^(?:${OTHERS})$`), one = (x: string) => x.replace(/s$/, '')
  const barred = (x: string) => mine.test(x) || (!self.has(one(x)) && (other.test(x) || foes.some((f) => f === x || one(f) === x) || (/s$/.test(x) && PLURAL.test(x))))
  const gives = HANDS.exec(clause)
  if (gives && barred(gives[2]!)) return 'no'
  const gets = GETS.exec(clause)
  if (!gets) return null
  const toks = clause.slice(0, gets.index).trim().split(/ +/), head = toks.at(-1) ?? ''
  if (purse.test(head)) return /^(?:your|the|their|his|her|players?|winners?|own)$/.test(toks.at(-2) ?? '') ? null : 'no'
  if (!barred(head)) return null
  // "Beat the boss, get 500" and "whoever beats the boss gets 500": there it is the one who is beaten.
  const the = new RegExp(`^${THE}$`), done = (x: string | undefined) => !!x && (ACTING.test(x) || /^(?:of|from|against|over|with|by|at|on|to|vs|versus|past|than|in|into|near|for|per|down|off|up|out|done|dead|every|each)$/.test(x))
  let i = toks.length - 2
  while (i > 0 && toks.length - i < 4 && !the.test(toks[i]!) && !done(toks[i])) i--
  const det = i >= 0 && the.test(toks[i]!) ? toks[i]! : null
  if (done(toks[det ? i - 1 : i])) return null
  return /^(?:every|each)$/.test(det ?? '') || !det ? 'open' : 'no'
}

/** Things that cost something as often as they pay: "fresh start = 40 coins", "build a tower 100 coins". Without a word of paying nobody knows. */
export const couldCost = (label: string) => /(?<![a-z])(?:used|built|improved|upgraded|sold|made|opened|played|cast|placed|blown|taken|picked|called|lifts off)(?![a-z])/.test(label.toLowerCase())
