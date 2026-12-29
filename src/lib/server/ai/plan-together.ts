import { CAN, cannotIn } from './ask/can'
import { ROOM_MOST, WAY_MOST, type ManifestRoom, type RoomKind, type RoomWay, type SaidPart, type TogetherSaid } from '../../rooms'
import type { ManifestMatch } from '../../match'
import { formatsSaid, isAgainst } from './read-format'

// What a prompt says about playing together: that several people are meant, how they meet, and what the winner gets.
// Words only, no model, free. English, Spanish, French, German and Portuguese. A story has friends, teams and a last man
// standing too, so they only count when players are meant. The page shows every part with the creator's own words and a
// button. Nothing goes in by itself.

/** Small letters and single spaces, so that a pattern only has to know words. */
const plain = (s: string) => ` ${s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim()} `
const percent = (s: string) => plain(s.replace(/(\d)\s*%/g, '$1 percent '))

// ---- Whether several people are meant ----------------------------------------------------

/** How many people a prompt speaks of, and how they meet. */
export interface Wish {
  /** What the words ask for. null: together, but not how. The kind of game decides then. */
  way: RoomWay | 'both' | null
  /** How many people, when the prompt says it. 2 to 8. */
  most: number | null
  /** The creator's own sentence, to show on the page. */
  said: string
}

const COUNT: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, ten: 10, eleven: 11,
  dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, ocho: 8, deux: 2, trois: 3, quatre: 4, cinq: 5, huit: 8,
  zwei: 2, drei: 3, vier: 4, funf: 5, sechs: 6, acht: 8, dois: 2, duas: 2, quatro: 4, oito: 8,
}
const N = `(?:\\d{1,3}|${Object.keys(COUNT).join('|')})`
const PLAYERS = '(?:players?|people|ppl|peeps|persons?|holders|viewers|gamers?|humans?|jugadores|jugador|personas|joueurs?|personnes|spielern?|leuten?|menschen|personen|jogadores|pessoas)'
const JOGO = '(?:jogo|juego|jeu|spiel)'
/** Said by somebody who names whom they play with. */
const FAMILY = '(?:brothers?|sisters?|girlfriend|boyfriend|wife|husband|dad|mum|mom|kids?|sons?|daughters?|cousins?|family|roommates?|colleagues|crew|community|holders|boys|lads|gang)'
/** A friend of the player. "his friends" and "her friends" are people in the story. */
const FRIENDS = `(?:(?:my|your|our|ur|some|a|the|one|best|real|irl|other|online|tus?|mis?|sus|unos|un|des|tes|mes|ses|les|un|deinen?|meinen?|den|einem|einen|os|seus|uns|um) ){0,2}(?:${N} |old |good |close )?(?:friends?|mates?|buddies|homies|bros|amigos?|amigas?|amis?|amies?|potes|copains|freunden?|freundinnen|kumpels?)`
const EACH = '(?:each other|one another|everyone else|everybody else)'

const TEAM = [
  'co ?op(?:erative|erativo|erativa|eratif|erative)?', 'koop(?:erativ\\w*)?', 'cooperativ[oa]s?', 'cooperatif',
  `(?:team|teams|teaming|squad|join|link|group) up with (?:${FRIENDS}|other ${PLAYERS}|others|strangers|people)`,
  `(?:play|played|playing|playable|survive|surviving|build|building|defend|defending|fight|fighting) (?:\\w+ ){0,3}together(?= (?:with|online|as|against|or|and|at|in)| $)`,
  `(?:${PLAYERS}|friends|everyone|everybody) (?:\\w+ ){0,3}together`, `together with (?:${FRIENDS}|other ${PLAYERS}|others)`,
  '(?:zusammen|gemeinsam) (?:\\w+ ){0,3}(?:spielen|spielt|spielbar|uberleben|bauen|kampfen|verteidigen)', '(?:spielen|spielt) (?:\\w+ ){0,3}(?:zusammen|gemeinsam)',
  '(?:jugar|jugamos|sobrevivir|construir) (?:\\w+ ){0,3}juntos', '(?:jouer|survivre|construire) (?:\\w+ ){0,3}ensemble', '(?:jogar|sobreviver|construir) (?:\\w+ ){0,3}juntos', 'en equipo con amigos',
  `(?:teams?|squads?) of (?:${N} )?${PLAYERS}`,
]
/** "2 against 2", "three versus three". Only with the same number on both sides: "2 against 20" is mostly a hero and his enemies. */
const EVEN_SIDES = [['1', 'one'], ['2', 'two'], ['3', 'three'], ['4', 'four'], ['5', 'five'], ['6', 'six'], ['7', 'seven'], ['8', 'eight'], ['10', 'ten'], ['11', 'eleven'], ['12', 'twelve']].map(([n, word]) => `(?:${n}|${word}) (?:against|versus) (?:${n}|${word})`)
const VERSUS = [
  ...EVEN_SIDES, `${N} (?:teams|sides|squads) of ${N}`, '\\d ?v ?\\d(?: ?v ?\\d)+', '\\d{2,4} ?(?:v|vs) ?\\d{2,4}',
  // Ways to play that only make sense with several people.
  'infection (?:mode|match)', 'prop ?hunt', 'juggernaut mode', '(?:hardpoint|(?<!(?:world|global|total|galactic|alien|robot) )domination)(?: mode)?', '(?:push|pushing|escort|escorting) (?:a |the )?payload', 'payload (?:mode|race|match)', `(?:one|1) (?:player|person) (?:is |as |plays )(?:\\w+ ){0,3}(?:against|vs|versus) (?:${N} |the |all )*(?:others?|rest|${PLAYERS})`,
  '\\d ?(?:v|vs|gegen|contra|contre|on) ?\\d', 'one (?:vs?|versus|on) one', 'uno contra uno', 'un contre un', 'eins gegen eins', 'um contra um',
  'pvpv?e?', 'player (?:vs?|versus|against) player', 'jugador contra jugador', 'joueur contre joueur', 'spieler gegen spieler', 'jogador contra jogador',
  `(?:against|vs|versus|contra|contre|gegen|challenge|challenging|race|racing|beat|beating|fight|fighting|battle|battling|duel|outrun|retar a|desafiar|defier) (?:${FRIENDS}|(?:another|other|real|online|random|otro|otra|un autre|otros|andere|echte|autres|vrais|outros) ${PLAYERS}|real ${PLAYERS}|others(?: online)?|strangers)(?! (?:monsters?|robots?|bots?|animals?))`,
  // "gegen andere spielen", "contra otros": the word for people is left out, and a verb or the end follows.
  `online (?:gegen|contra|contre) (?:andere|otros|d autres|outros)(?= (?:spiel\\w*|kampf\\w*|antr\\w*|zock\\w*|und|y|et|e|on|online)|  ?$)`, `(?:gegen|contra|contre) (?:andere|otros|d autres|outros)(?= (?:spielt|spielen|kampft|kampfen|antritt|antreten|zockt|zocken|online|en ligne|en linea)|  ?$)`,
  `(?:${PLAYERS}|friends|everyone|everybody) (?:\\w+ ){0,4}(?:${EACH}|gegeneinander|entre si|les uns contre les autres)`,
  '(?:duos?|trios?|squads?|quads?) (?:vs?|versus|against|contra|contre|gegen) (?:duos?|trios?|squads?|quads?)', 'tdm', 'gegeneinander', 'aufeinander (?:schiess\\w*|losgeh\\w*|ballern)', '(?:everybody|everyone|every1|all) (?:vs?|versus|against) (?:everybody|everyone|every1|all)', 'todos contra todos', 'jeder gegen jeden', 'tous contre tous', 'chacun pour soi', 'free for all', 'every (?:man|one) for (?:himself|themselves)', 'death ?match', 'last (?:player|one|person) standing',
  `(?:battle|war|clash|duel|race) (?:of|between|among) (?:${FRIENDS}|${PLAYERS})`,
  // Sides that each have something to protect: names for it everybody knows, and what they do.
  '(?:bed|egg|sky|cake) ?wars?', 'build(?:ing)? (?:battles?|fights?|duels?)', '(?:teams|sides|squads) (?:\\w+ ){0,4}(?:protect|defend|guard|have|has|keep|break|destroy)s? (?:\\w+ ){0,3}(?:beds?|cores?|hearts?|eggs?|crystals?)', '(?:teams|sides|squads) (?:\\w+ ){0,8}their (?:own )?(?:beds?|cores?|hearts?|eggs?|crystals?)',
]
const ANY = [
  '(?:solos?|duos?|trios?) (?:and |or |y |und |et |e )?(?:duos?|trios?|squads?|quads?)',
  'multi ?players?', 'online (?:\\w+ )?(?:games?|duels?|shooters?|racers?|races?|racing|battles?|arenas?|runners?|parkour|platformers?)', 'a plusieurs', 'multi ?jugador(?:es)?', 'multi ?joueurs?', 'mehr ?spieler(?:modus|spiel)?', 'multi ?jogador(?:es)?', 'mmo(?:rpg)?', 'online (?:with|against|mode|game|play|match(?:es|making)?)', `${JOGO} (?:\\w+ ){0,4}(?:online|en ligne|en linea)`, '(?:battle ?royale?|pvp|shooter|chess) (?:online|en ligne|en linea)', `(?:all|every|with|against) (?:\\w+ )?players? online`, `(?:with|against|vs|versus) (?:my|the) ${FAMILY}(?= (?:online|together|on|in|at|and|after)|  ?$)`, `every(?:one|body) (?:\\w+ ){1,3}at (?:once|the same time)`, 'holders (?:can )?(?:meet|fight|race|play|battle|compete)', `${N} (?:players|spieler|jugadores|joueurs|jogadores)(?= (?:defend|fight|race|build|play|compete|verteidigen|kampfen|spielen|fahren|defienden|luchan|corren|juegan|defendent|jouent|jogam|defendem))`, 'play online', 'online spielen', 'jugar online', 'jouer en ligne', 'jogar online', 'match ?making', 'split ?screen',
  `(?:with|w|con|avec|mit|com|for|among|between|entre|para|fur|pour) ${FRIENDS}`, `(?:invite|inviting|bring|challenge|invita a|inviter|lade) ${FRIENDS}`, `friends can (?:\\w+ )?(?:join|play|come|help|drop|watch)`, `(?:join|meet|help) (?:my|your|our|ur) friends`, `(?:you|me) and ${N} others`, `(?:half|some|one|two|rest) of the ${PLAYERS}`, `every(?:one|body)? (?:\\w+ ){0,3}(?:same (?:arena|map|game|world|room|level)|a player)`, `(?:you|me) and ${FRIENDS}`,
  `(?:with|w|against|alongside|meet|mit) (?:other|real|random|anderen|echten|fremden) ${PLAYERS}`, `(?:with|w) ${PLAYERS} online`, 'br (?:game|mode|match)',  `(?:for|up to|upto|max|hasta|bis zu|jusqu a|ate|fur|para|pour|with) ${N} (?:${PLAYERS}|friends|amigos|amis|freunde)`, `${N} ${PLAYERS}(?= (?:game|mode|match|race|coop|co|online|at once|at the same time|can|in one|squads?|per (?:room|match|game|lobby))|  ?$)`, `${N} ?p (?:game|mode)`, '(?:[2-8]|two|three|four|five|six|seven|eight) player',
]

/** Not of somebody who plays: a score to beat, or people in the story. */
const NOT_BEFORE = /(?: no| not| non| never| without| dont| don t| isnt| nothing| skip| avoid| remove| nunca| sin| ningun\w*| nada de| ohne| nie| niemals| kein\w*| nicht| sans| jamais| aucun\w*| pas de| pas| sem| nem| nenhum\w*) (?:\w+ ){0,3}$/
const NOT_AFTER = /^ (?:is |are |ist |es |est |e )?(?:not|no|non|nicht|never|isn t|isnt|off|none|later|unnecessary)(?= )/
/** "beat your friends' high score" is what every game here has already. */
const SCORE_AFTER = /^ (?:s )?(?:high ?)?(?:scores?|times?|records?|ghosts?|laps?|best|leaderboards?|rankings?|punkte|punktzahl|rangliste|bestenliste|puntos|puntuaciones|classement|pontos)(?= )/
/** A duel with a machine needs one person. */
const MACHINE = /(?: vs?| versus| against| with| gegen| contra| contre| con| mit) (?:\w+ ){0,3}(?:ai|a i|cpu|npcs?|bots?|computers?|computer players?|machine|robots?|boss(?:es)?|enemy|enemies|monsters?|zombies?|aliens?|ordenador|maquina|computador|ordinateur)(?= )/
/** Together with friends against a boss is together. Only a computer as the partner needs nobody else. */
const PARTNER = /(?: with| mit| con| avec) (?:\w+ ){0,3}(?:ai|a i|cpu|npcs?|bots?|computers?|computer players?|machine|robots?|ordenador|maquina|computador|ordinateur)(?= )/
const BY_NAME = /^(?:with|w|con|avec|mit|com) /
const BOSS_AFTER = /^ (?:\w+ )?(?:boss|bosses)(?= )/
/** Eleven on a pitch are figures, not people. */
const SIDE_AFTER = /^ (?:per|on each|on every|in each|on the|in every|a) (?:team|side|field|pitch|squad)?(?= )/

/** "your friend the dragon" is one of the story. */
const STORY_AFTER = /^ (?:the|named|called|who is|a|an)(?= )/

const re = (list: string[]) => new RegExp(`(?<= )(?:${list.join('|')})(?= )`, 'g')
const lists = [['team', re(TEAM)], ['versus', re(VERSUS)], ['any', re(ANY)]] as const

/** "multiplayer: no" is a no, and the colon would cut it off. */
const joined = (s: string) => s.replace(/(player|jugador|joueur|spieler|jogador|co-?op)\s*[:=]\s*(?=no|off|none|non|nein|nao)/gi, '$1 ')

export const wantsTogether = (prompt: string): Wish | null => listen(prompt).wish
/** no: it was named, and somebody does not want it or means something else. */
function listen(prompt: string): { wish: Wish | null; no: boolean } {
  let no = false
  const ways = new Set<RoomWay>()
  const said: string[] = []
  let most: number | null = null
  let found = false
  for (const sentence of joined(prompt).split(/(?<=[.!?;\n])/)) {
    let hit = false
    for (const part of sentence.split(/[.!?;,:()\n]+/).map(plain)) {
      for (const [way, pattern] of lists) {
        for (const m of part.matchAll(pattern)) {
          const before = part.slice(0, m.index), after = part.slice(m.index + m[0].length), sure = way === 'team' || BY_NAME.test(m[0])
          if (NOT_BEFORE.test(before) || NOT_AFTER.test(after) || SCORE_AFTER.test(after) || (!sure && BOSS_AFTER.test(after)) || (/(?:friend|amigo|ami|freund) $/.test(` ${m[0]} `) && STORY_AFTER.test(after)) || SIDE_AFTER.test(after)) { no = true; continue }
          if (sure ? PARTNER.test(after) : (MACHINE.test(after) && !/ bots? (?:\w+ ){0,2}fill/.test(after)) || MACHINE.test(` ${m[0]} `)) { no = true; continue }
          hit = true
          if (way !== 'any') ways.add(way)
        }
      }
      if (hit) most ??= howMany(part)
    }
    if (hit) { found = true; if (said.length < 2) said.push(sentence.trim()) }
  }
  return { wish: found ? { way: ways.size === 2 ? 'both' : [...ways][0] ?? null, most, said: said.join(' ') } : null, no }
}

/**
 * The list of ask/can.ts knows more ways to say it, and takes those words out of the brief because this page asks for it. What
 * only that list finds would be lost without a word, so it counts here too: together, and the kind of game says how.
 */
function alsoHeard(prompt: string): Wish | null {
  const hit = listen(prompt).no ? undefined : cannotIn(prompt).find((f) => f.id === 'together')
  if (!hit) return null
  let from = 0
  const said = prompt.split(/(?<=[.!?;\n])/).find((s) => (from += s.length) > hit.at) ?? prompt
  return { way: null, most: howMany(plain(said)), said: said.trim() }
}

function howMany(part: string): number | null {
  const sides = /(?<= )(\d) ?(?:v|vs|on|against|versus|gegen|contra|contre) ?(\d)(?= )/.exec(part)
  const one = / (?:one (?:vs?|versus|on) one|uno contra uno|un contre un|eins gegen eins|um contra um) /.test(part)
  // "squads of 2 players" says how big a side is, not how many play.
  const people = new RegExp(`(?<! (?:teams?|squads?|groups?) of )(?<= )(${N}) (?:\\w+ )?(?:${PLAYERS}|friends|amigos|amis|freunden?)(?= )`).exec(part)
  const n = sides ? Number(sides[1]) + Number(sides[2]) : one ? 2 : people ? COUNT[people[1]!] ?? Number(people[1]) : 0
  return n >= 2 ? Math.min(n, 8) : null
}

// ---- What they do, and what the winner gets ---------------------------------------------------

/** The most one match and one event may pay, in percent. The schemas in rooms.ts and types.ts say the same. */
export const MOST_SHARE = 5, MOST_EVENT = 50

const any = (...list: string[]) => new RegExp(`(?<= )(?:${list.join('|')})(?= )`)

// ---- RoomKind of match ----
const LAST = any(
  'last (?:one|man|woman|player|person|human|guy|team|squad|survivor|two|soldier|car|driver|tank|ship)?s? ?(?:who |that |to |left |still |is |remains? ?)*(?:standing|alive|survives?|surviving|left|remaining)',
  'last (?:\\w+ ){1,2}(?:standing|alive|breathing)', 'letzter? lebende[rn]?', 'last to (?:survive|die|fall|stand)', 'sole survivor', 'only one (?:survives|survivor|remains|can survive|leaves alive)', 'until (?:only )?one (?:is left|remains|is standing|player is left)', 'battle ?royale?', 'elimination', 'whoever survives', 'who(?:ever)? (?:lives|survives|stands|stays|is) (?:the )?last', 'who(?:ever)? (?:is )?(?:still )?(?:alive|standing|left) (?:is |at |in )?(?:the )?(?:last|end)', 'who(?:ever)? is still (?:alive|standing)', 'last 1 (?:standing|alive|left|surviving|to survive)', 'only 1 (?:survives|is left|left|alive)', 'until only 1 is left', 'last survivors?', 'br (?:game|mode|match)', 'no respawns?',
  'so sobra um', '(?:so|apenas) um sobrevive', 'solo (?:queda|sobrevive) uno', 'il n en reste qu un', 'nur (?:noch )?einer (?:bleibt|uberlebt|lebt|kommt durch|ubrig|steht|da ist)', 'wer (?:am ende |zum schluss |zuletzt |noch )?(?:\\w+ ){0,2}(?:lebt|steht|ubrig ist|ubrig bleibt|da ist)', '(?:der )?letzter? (?:der (?:\\w+ )?(?:steht|lebt|uberlebt)|gewinnt|kriegt|bekommt|erhalt|kassiert)', 'el ultimo (?:en pie|que quede(?: vivo| en pie)?|en sobrevivir|vivo|superviviente)', 'ultimo (?:en pie|superviviente|jugador en pie)', 'solo (?:uno|puede quedar uno)',
  'le dernier (?:debout|survivant|en vie|joueur en vie|a survivre|qui survit)', 'dernier (?:debout|survivant)',
  '(?:der |wer )?letzte[rn]? (?:\\w+ )?(?:uberlebende[rn]?|uberlebt|steht|stehende|ubrig|am leben|der steht)', 'wer als letzte[rs]? (?:\\w+ ){0,2}(?:steht|lebt|uberlebt|ubrig bleibt|ubrig ist)', 'letzte[rn]? der (?:steht|uberlebt|lebt)',
  'o ultimo (?:de pe|a sobreviver|vivo|sobrevivente|em pe)', 'ultimo (?:de pe|sobrevivente|em pe)',
)
const RACE = any('rac(?:e|es|ing|er|ers)', 'kart(?:s|ing)?', 'first (?:to|at|on|up) (?:the )?(?:finish|end|goal|top|summit|peak|gate|exit)', 'who(?:ever)? (?:\\w+ ){1,3}(?:finish|end|goal|top|summit|peak|gate|exit) first', 'wer (?:als )?(?:erster?|zuerst) (?:\\w+ ){0,3}(?:oben|ziel|gipfel)',  'finish line', 'carreras?', 'rennen', 'rennspiel', 'wettrennen', 'course', 'courses', 'corridas?')
const TURNS = any('turn based', 'card (?:duel|game|battle)s?', 'cards', 'chess', 'por turnos', 'rundenbasiert', 'tour par tour', 'cartas', 'kartenspiel', 'jeu de cartes')
/** In a game with a course: whoever gets furthest is the last one still on it. "Who scores the highest" is about points. */
const FURTHEST = any(
  '(?:furthest|farthest|fartest)', '(?:caught|falls?|out) last', '(?:gets?|goes|climbs?|jumps?|flies|makes it|comes?|is|reaches) (?:the )?highest(?! (?:scores?|points?))', 'longest (?:run|distance|way)', 'last (?:one|man|woman|player|person|runner|climber)s? ?(?:who (?:is |gets )?|that (?:is |gets )?|still |to (?:be |get )?)*(?:running|climbing|caught|on (?:his|her|their) feet)',
  'am (?:weitesten|hochsten)', '(?:mas|mais) (?:lejos|longe|alto)', 'le plus (?:loin|haut)',
)
const POINTS = any('most (?:points|coins collected)', '(?:highest|best) score (?:wins?|gets?|takes?)', 'meisten punkte', 'mas puntos', 'plus de points', 'mais pontos')
/** Two sides that meet in one match, so it is not "as a team" and "against each other". */
const LAST_SIDE = any('last (?:team|squad|crew|clan)')
const FIGHT = any('gun game', 'pvp', 'death ?match', 'free for all', 'most kills', 'respawns?', 'shooters?', 'fps', 'arena', 'fights?', 'fighting', 'duels?', 'brawl(?:er)?', 'todos contra todos', 'jeder gegen jeden', 'tous contre tous', 'shoot(?:ing)?', 'tiros?', 'tir', 'ballern')
/** In a game of cards or cars this is no fight. */
const DUEL = any('duels?', 'duelo', 'duell')
/** A fight that is counted, so that whoever is beaten comes back. Any other fight can also go on until one is left. */
const COUNTED = any('gun game', 'death ?match', 'most kills', 'most points', 'respawns?')

// ---- What the winner gets ----
const WINNER = '(?:winners?|winning team|champion|victor|first place|whoever wins|last (?:\\w+ ){0,4}(?:survives?|survivor|standing|alive|left|breathing)|best player|ganador(?:es)?|quien gane|gagnants?|vainqueur|celui qui gagne|gewinner|sieger|wer gewinnt|vencedor(?:es)?|quem ganhar|ultimo(?: \\w+){0,4}|dernier(?: \\w+){0,3}|letzte[rn]?(?: \\w+){0,4}|wer (?:am ende|zum schluss|zuletzt)(?: \\w+){1,3})'
const GETS = '(?:gets?|wins?|takes?|eats?|grabs?|keeps?|receives?|earns?|claims?|collects?|walks away with|is paid|splits?|shares?|se lleva|gana|recibe|cobra|gagne|remporte|recoit|prend|empoche|bekommt|gewinnt|kriegt|erhalt|kassiert|leva|ganha|recebe|fica com)'
const POT = '(?:(?:the |da |tha |a |all |all the |el |la |las |los |le |les |den |die |das |o |as |os |de |del |des |du |da |do |dos |of |from |every )*(?:fee ?pot|fees?|prize ?pot|prize ?pool|price ?pool|preispool|gebuehren|pot|pool|jackpot|treasury|bounty|prize money|rewards? pool|trading fees|creator fees|bote|premio|premios|comisiones|tesoro|pote|cagnotte|frais|tresor|gebuhren|topf|preisgeld|preistopf|taxas|tesouro))'
const PAYS = [
  // "The winner gets money": only of a winner, because every monster can bring money.
  new RegExp(`(?<= )${WINNER} (?:\\w+ ){0,4}${GETS} (?:\\w+ ){0,3}?(?:prizes?|money|geld|kohle|preis|dinero|plata|argent|dinheiro)(?= )`),
  new RegExp(`(?<= )${WINNER} (?:\\w+ ){0,4}${GETS} (?:\\w+ ){0,5}?${POT}(?= )`),
  new RegExp(`(?<= )(?:wins?|gets?|takes?|receives?|gana|recibe|gagne|remporte|recoit|gewinnt|bekommt|kriegt|erhalt|kassiert|holt(?: sich)?|ganha|recebe|leva|se lleva) (?:\\w+ ){0,4}?${POT}(?= )`),
  new RegExp(`(?<= )${POT} (?:\\w+ ){0,3}(?:to|for|goes to|go to|is for|para|pour|a|fur|an|vai para|va para|al|au|geht an|gehen an|gehort) (?:\\w+ ){0,2}${WINNER}(?= )`),
  any('winners? takes? (?:it )?all', 'winner take all', 'el ganador se lleva todo', 'le gagnant (?:prend|remporte) tout', 'der gewinner bekommt alles', 'gewinner bekommt alles', 'o vencedor leva tudo', 'quien gana se lleva todo'),
]
/** Money that is named and is no part of a pot. The reader of rules knows sums of coins, so that sentence is left to it. */
const SUM = /(?<= )(\d[\d ]*) (?:coins?|tokens?|monedas|pieces|munzen|moedas)(?= )/
const PART = /(?<= )(\d{1,3})(?: \d+)? (?:percent|por ciento|pour cent|prozent|por cento)(?= )/
const SMALL_PART = any('(?:a |some |one )?(?:part|share|piece|slice|cut|bit) of', 'parte de', 'una parte', 'une partie', 'einen teil', 'teil', 'uma parte')
/** Nobody can lose anything here. */
const STAKE = any(
  '(?:entry|entrance|buy ?in|join(?:ing)?) ?(?:fee|cost|price)s?', 'buy ?in', 'pays? to (?:join|enter|play)', '(?:bets?|betting|wager(?:s|ing)?|stakes?|staking|gambl\\w+|ante)', '(?:everyone|everybody|each player|all players|both players|both|players) (?:puts?|pays?|deposits?|throws?) (?:\\w+ ){0,4}(?:in|into|coins?|tokens?|sol|pot)', 'losers? (?:pays?|loses?|gives?)', 'pays? the winner',
  'apuestas?', 'apostar', 'cuota de entrada', 'entrada de pago', 'el perdedor paga', 'mises?', 'miser', 'parier', 'droit d entree', 'le perdant paie', 'einsatz', 'eintritt', 'wetten?', 'startgeld', 'der verlierer zahlt', 'aposta[rs]?', 'taxa de entrada', 'o perdedor paga',
)
const SOL = any('sol', 'solana', 'usdc', 'dollars?', 'real money', 'cash', 'euros?', 'dinero real', 'argent reel', 'echtes geld', 'dinheiro de verdade')
/** Played for money, also when no pot is named. "sol" alone is the sun in two of the five languages. */
const FOR_MONEY = any('real money', '(?:for|win|wins|earn|earns|get|gets|paid in|pays in|gana|ganan|um) (?:\\w+ ){0,2}(?:solana|usdc|dollars?|cash|euros?)', '(?:for|win|wins|earn|earns|paid in|pays in) (?:some |real )?sol', 'dinero real', 'argent reel', 'echtes geld', 'dinheiro de verdade')
const BIG = any(
  'tournaments?', 'torneos?', 'tournois?', 'turniere?n?', 'torneios?', 'campeonatos?', 'championships?', 'grand finals?', 'heats', 'brackets?',
  '(?:every|each|once an?|cada|jeden|jede|chaque|todo|toda) (?:day|night|evening|friday|saturday|sunday|week|dia|noche|semana|viernes|abend|freitag|woche|soir|vendredi|semaine|noite|sexta) (?:at|um|a las|a) \\d{1,2}(?: \\d\\d)?(?: ?[ap]m| uhr| h)?',
)
/** The creator wants no chat between the people in a match. "No voice chat" is something else: there never is one. */
const NO_CHAT = any('(?:no|without|disable|turn off|switch off|sin|sans|ohne|kein(?:en)?|sem|pas de) (?:the |a |any |el |den |o )?(?:text |live |in ?game |global )?chat(?:s|ting)?', 'chat (?:is |should be |must be |stays )?(?:off|disabled|deactivated|aus)')
const NEGATIVE = /(?: no| not| non| never| without| dont| don t| sin| nunca| ohne| kein\w*| nicht| nie| sans| pas de| pas| jamais| sem| nao| nem) (?:\w+ ){0,2}$/
/** "5000 players", "1,000 people", which is "1 000" here. */
const CROWD = /(?<= )(\d{1,3}(?: \d{3})+|\d{2,7}) (?:\w+ )?(?:players?|people|persons?|jugadores|personas|joueurs|personnes|spielern?|leute|personen|jogadores|pessoas)(?= )/

/** "50v50" */
const BIG_SIDES = /(?<= )(\d{1,4}) ?(?:v|vs|versus|against) ?(\d{1,4})(?= )/
/** How many people a piece speaks of. */
const crowdIn = (p: string) => { const sides = BIG_SIDES.exec(p); return Math.max(Number(CROWD.exec(p)?.[1]?.replaceAll(' ', '') ?? 0), sides ? Number(sides[1]) + Number(sides[2]) : 0) }
/** A place to hold and a thing to push are not among the ways to win, see CAN.format. */
const PLACE_OR_PUSH = any('(?:hardpoint|(?<!(?:world|global|total|galactic|alien|robot) )domination|control points?)(?: mode)?', '(?:push|pushing|escort|escorting) (?:a |the )?payload', 'payload (?:mode|race|match)')

const found = (part: string, re: RegExp): boolean => { const m = re.exec(part); return m !== null && !NEGATIVE.test(part.slice(0, m.index)) }

/**
 * rooms: what the chosen kind of game can do. With an empty list nothing is offered, and the page says so. match: what it can do
 * when somebody shapes a match. Then "duo vs duo, best of 5" is offered as a whole, and nobody has to put it together.
 * The creator's own words stand next to every part. Nothing goes in by itself.
 */
export function saidTogether(prompt: string, rooms: readonly ManifestRoom[], match?: ManifestMatch): TogetherSaid | null {
  const wants = wantsTogether(prompt) ?? alsoHeard(prompt), parts: SaidPart[] = [], not: TogetherSaid['not'] = []
  const largest = Math.min(ROOM_MOST, Math.max(match?.most ?? 0, ...rooms.map((r) => r.most), 2))
  const pieces = prompt.split(/(?<=[.!?;\n])/).flatMap((sentence) => (sentence.trim() ? [{ said: sentence.trim(), p: percent(sentence) }] : []))
  const first = (re: RegExp) => pieces.find(({ p }) => found(p, re))
  const last = first(LAST), all = percent(prompt)
  // A story has a last man standing too. It counts when somebody else plays, or when he gets something.
  const pays = pieces.find(({ p }) => PAYS.some((re) => found(p, re) && !SUM.test(` ${re.exec(p)![0]} `))), stake = first(STAKE), crowd = pieces.find(({ p }) => crowdIn(p) > largest)
  const against = /(?<= )(?:bots?|computers?|ai|cpu|zombies?|monsters?) ?(?= )/.test(all) && !wants
  const many = Boolean(wants) || (!against && (/ battle ?royale? /.test(all) || (Boolean(last) && Boolean(pays || crowd)) || (Boolean(stake) && / players? | each other /.test(all))))
  if (many) {
    const said = wants?.said ?? last?.said ?? pieces[0]!.said
    const kinds = [...new Set(rooms.flatMap((r) => (r.way === 'versus' ? [r.as ?? 'race'] : [])))]
    const fight = found(all, FIGHT) ? (DUEL.test(all) && !kinds.includes('fight') && kinds.length === 1 ? kinds[0] : !kinds.includes('fight') && kinds.includes('last') && !found(all, COUNTED) ? 'last' : 'fight') : undefined
    // At a table people take turns, and with a board for everybody the most points win, whether somebody calls it a fight or a race.
    const only = kinds.length === 1 && (kinds[0] === 'turns' || match?.beaten.length === 0) ? kinds[0] : undefined
    const course = !last && kinds.includes('race') ? ([['last', FURTHEST], ['fight', POINTS]] as const).find(([k, words]) => kinds.includes(k) && found(all, words))?.[0] : undefined
    const as: RoomKind | undefined = last ? 'last' : course ? course : wants?.way === 'team' ? undefined : only && [TURNS, RACE, FIGHT].some((re) => found(all, re)) ? only : found(all, TURNS) ? 'turns' : found(all, RACE) ? 'race' : fight
    const versus = last || course || wants?.way === 'versus' || wants?.way === 'both' || (as && wants?.way !== 'team') || (pays && wants?.way !== 'team')
    const both = wants?.way === 'both' || (wants?.way === 'team' && last && !found(all, LAST_SIDE))
    const way = both ? 'both' : versus ? 'versus' : wants?.way === 'team' ? 'team' : null
    const can = (w: 'team' | 'versus', k?: RoomKind) => rooms.some((r) => r.way === w && (w === 'team' || !k || (r.as ?? 'race') === k))
    const table = only === 'turns' && wants?.most && wants.most > largest ? wants : null
    const most = wants?.most && wants.most < WAY_MOST && !table ? { most: Math.max(2, wants.most) } : {}

    // Only what this kind of game can do is offered. What it cannot do is said.
    const ways = [...new Set<'team' | 'versus'>(way === 'both' ? ['team', 'versus'] : way ? [way] : rooms.map((r) => r.way))]
    const ok = ways.filter((w) => can(w, w === 'versus' ? as : undefined))
    const shaped = match ? formatsSaid(prompt, match, as) : null, rivals = ok.includes('versus') || !!shaped?.parts.some(isAgainst)
    if (table && !shaped?.not.length) not.push({ said: table.said, why: 'crowd', n: largest })
    if (shaped) { parts.push(...shaped.parts); not.push(...shaped.not) }
    else if (ok.length < ways.length || ok.length === 0) not.push({ said: last && !ok.includes('versus') ? last.said : said, why: 'kind' })
    if (ok.length && !shaped?.parts.length) parts.push({ take: 'together', said, together: { way: ok.length === 2 ? 'both' : ok[0]!, ...(as && ok.includes('versus') ? { as } : {}), ...most } })
    const quiet = pieces.find(({ p }) => NO_CHAT.test(p))
    if (quiet && parts.length) parts.push({ take: 'quiet', said: quiet.said })
    const place = first(PLACE_OR_PUSH)
    if (place && !not.some((n) => n.why === 'format')) not.push({ said: place.said, why: 'format', text: CAN.format.says })
    if (crowd && !not.some((n) => n.why === 'crowd' || n.text?.includes('begin beside each other'))) not.push({ said: crowd.said, why: 'crowd', n: largest })
    const big = first(BIG)
    if (pays && rivals) {
      const n = Number(PART.exec(pays.p)?.[1] ?? 0), small = SMALL_PART.test(pays.p)
      // With a fixed time the prize is that of an event, and events have savings of their own.
      if (!big) parts.push({ take: 'prize', said: pays.said, share: n > 0 ? Math.min(MOST_SHARE, Math.max(0.5, n)) : MOST_SHARE })
      parts.push({ take: 'fees', said: pays.said, to: big ? 'events' : 'prizes' })
      if (n > (big ? MOST_EVENT : MOST_SHARE) || (n === 0 && !small)) not.push({ said: pays.said, why: big ? 'half' : 'whole' })
      if (found(pays.p, SOL)) not.push({ said: pays.said, why: 'sol' })
    }
    const money = first(FOR_MONEY)
    if (money && !not.some((n) => n.why === 'sol')) not.push({ said: money.said, why: 'sol' })
    if (big && rivals) parts.push({ take: 'big', said: big.said, share: Math.min(MOST_EVENT, Number(PART.exec(pays?.p ?? '')?.[1] ?? MOST_EVENT)) })
  }
  if (stake && (many || pays || last)) not.push({ said: stake.said, why: 'stake' })
  return parts.length || not.length ? { parts, not } : null
}
