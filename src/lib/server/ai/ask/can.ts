import { withoutConsoles } from '../../../consoles'
import { lasting, mostShare, ROUND_LENGTH } from '../../../limits'
import type { ManifestMatch } from '../../../match'
import type { ManifestRoom } from '../../../rooms'
import type { GameLook, Moment, TemplateId, Without } from '../../../types'
import { roomsAt } from '../../env'
import { strictFranchisesIn } from '../flavor'
import { withoutTicker } from './ticker'
import { negatedIn } from '../genres'
import { buybackInPrompt } from '../read/buyback'
import { canPay } from '../read/times'
import { flat } from '../read/words'
import { RACE_CANNOT, type RaceCannot } from './cannot-race'
import { ABROAD, FINE, MORE } from './more-words'

// The one list of what this site cannot do for a game. The questions before the launch, the brief and the builder all
// read it, so nothing is promised in one place and refused in another. When something becomes possible, set `can` to
// true here: its sentence is gone, the question that waited for it is asked, and a wish that was put aside can be added.

export type CanId = 'together' | 'format' | 'pot' | 'paying' | 'entry' | 'luck' | 'first' | 'self' | 'holders' | 'price' | 'othermoney' | 'invites' | 'look' | 'brands' | 'people' | 'chat' | 'write' | 'saves' | 'making' | 'internet' | 'platform' | 'device' | 'adult' | RaceCannot

export interface Entry {
  /** Only games that start from this one cannot do it. */
  only?: TemplateId
  can: boolean
  /** For a model that writes questions: what must never be promised. */
  what: string
  /** For the creator. Plain, and with what is possible instead when there is something. */
  says: string
  /** For the builder, which must not pretend either. */
  build?: string
  /** Lower case without accents. English, Spanish, French, German and Portuguese. */
  words: string[]
  /** Fine in a description, where it becomes a rule or a contest. Not among the lines that the AI has to build. */
  inLines?: true
}

const OTHERS = '(?:friends?|real (?:players?|people|humans?)|other (?:players?|people|humans?)|others|each other|one another|everyone online|strangers)'
const WIN = '(?:wins?|gets?|takes?|earns?|receives?|winning|gana|gane|gagne|remporte|gewinnt|bekommt|ganha|leva)'
const COIN = '(?:coins?|tokens?|prize|pot|sol|reward|monedas?|jetons?|munzen|moedas?)'

/** "The best 3 players win" is a contest, and nobody plays together for it. */
const NOT_BEST = '(?<!(?:best|top|first|fastest|highest|strongest) )', NOT_WINNING = '(?! (?:win|earn)(?![a-z]))'

export const CAN: Record<CanId, Entry> = {
  together: {
    can: false,
    what: 'people playing with or against other people (multiplayer, PvP, co-op, lobbies)',
    says: 'Playing with or against other people is not possible on Ploot yet.',
    build: 'There are no other people in a game. Opponents and helpers are run by the computer, and nothing may say or hint that they are real or online.',
    words: [
      'multi ?players?', '(?:duos?|trios?|squads?|quads?) (?:vs?|versus|against|contra|contre|gegen) (?:duos?|trios?|squads?|quads?)', 'team ?death ?match', 'multi ?jugador(?:es)?', 'multi ?joueurs?', 'mehrspieler\\w*', 'multi ?jogador(?:es)?', 'pvp', 'pvpve', 'mmo\\w*', 'co ?op(?:erative)?', 'cooperativo', 'cooperatif', 'kooperativ\\w*',
      `(?:with|against|vs|versus|fight|beat|kill|race|battle|challenge|invite) (?:my |your |his |her |their |the |some |a |all |real |actual |random |up to \\w+ |\\d+ )*${OTHERS}`,
      '(?:my |our |your |their )?friends? (?:can |could |should |will |to )*(?:join|play|compete|log)(?:s|ing)?', 'join(?:s|ing)? (?:me |us |him |in )*online', 'visit(?:s|ing)? (?:\\w+ ){0,4}(?:friends?|(?:other|real) (?:players|people))', '(?:play|fight|compete|race|battle|duel) (?:\\w+ )?online', 'online (?:battles?|match(?:es)?|lobb(?:y|ies)|shooters?|arenas?|rpg|games?|modes?|multiplayer|pvp|play|races?|duels?)',
      `${NOT_BEST}(?<![\\d.])(?:[2-9]|[1-9]\\d+) ?players?${NOT_WINNING}`, `${NOT_BEST}(?:two|three|four|five|ten|twenty|fifty|hundred|hundreds of|thousands of) (?:real |other )?players${NOT_WINNING}`, '(?<![\\d.])\\d{1,3} ?(?:v|vs) ?\\d{1,3}(?![\\d.])', 'lobbies', '(?:game|waiting|online|private|public) lobby', 'match ?making', 'split ?screen', '(?:over|through|across) the (?:internet|network)', '(?:other|real) (?:players|people|humans) (?:can |could |should |will )?(?:join|play)\\w*',
      '(?:con|contra) (?:mis |tus |sus |los |otros |otras )*(?:amigos|jugadores|personas|gente)', 'en linea', 'avec (?:des |mes |ses |vos |tes )?amis', "contre (?:des |mes |ses |vos |tes )?amis", "contre (?:d'autres|des|les|de vrais) (?:autres |vrais )?(?:joueurs|gens|personnes)", 'en ligne',
      'mit (?:meinen |seinen |deinen )?freunden?(?: (?:zusammen|online))*', '(?:zusammen|gemeinsam) online', 'online (?:zusammen|gemeinsam|spielen|gegen|mit)(?: \\w+)?', 'jugar (?:\\w+ )?con (?:otros|otras)', 'gegen (?:andere|echte)(?: spieler| leute| menschen)?', 'gegeneinander', 'com (?:os |meus |seus )?amigos', 'contra (?:outros|outras)(?: jogadores| pessoas)?',
    ],
  },
  // Most of it depends on the game, so read-format.ts reads the words and holds them against it. These are for a model.
  format: {
    can: false,
    what: 'a match between people that is won by carrying a flag, planting a bomb, holding a place, a relay, hiding without a weapon, or in which the beaten change sides',
    says: 'A match is won by the last one left, by points, by beaten rivals or at the finish. Flags to carry, bombs to plant and places to hold are not possible yet.',
    build: 'What wins a match between people is counted by our own program. The game adds no goal of its own to it.',
    words: [],
  },
  pot: {
    can: false,
    what: 'one winner taking the whole pot or a share of the trading fees',
    says: `A contest can pay the best players a part of the prize pot: up to ${mostShare({ every: 'day' })}% a day or ${mostShare({ every: 'week' })}% a week, and up to ${mostShare({ every: 'hour' })}% a round when it is shorter than a day. Nobody can win all of it. Trading fees fill that pot.`,
    build: 'The game never decides, names or shows a prize or a pot. Our server pays coins.',
    words: [
      `${WIN} (?:\\w+ ){0,4}(?:pots?|jack ?pots?|prize ?pool|pool|treasury|fees)`, '(?:the )?(?:fees?|prize|whole|entire) pot', 'winners? takes? (?:it )?all', 'winner gets everything',
      '(?:share|part|cut|percent|percentage|%) of (?:the |all )?(?:trading )?(?:fees|pot|treasury|revenue|volume)', '\\d+ ?% of (?:the |all )?(?:trading )?(?:fees?|pot|volume|trades?|trading|treasury)',
      '(?:fees?|treasury) (?:go(?:es)?|(?:is|are|get|gets) (?:paid|given)) (?:\\w+ ){0,3}(?:winners?|players?|the best)',
      '(?:se lleva|gana) (?:todo el |todo|el )(?:bote|pozo|premio)?', 'el (?:bote|pozo)', '(?:la|toute la) cagnotte', '(?:den|der) (?:ganzen )?(?:topf|pott|jackpot)', 'leva (?:tudo|o premio|o pote|todo o pote)',
    ],
  },
  paying: {
    can: false,
    what: 'the game itself handing out coins that are worth something, or saying how many somebody gets',
    says: 'The game itself pays no coins. A rule or a contest does, and there you also say how many.',
    inLines: true,
    words: [
      `${WIN.slice(0, -1)}|gives?|pays?|awards?) (?:\\w+ ){0,3}(?:coins?|tokens?|monedas?|munzen|moedas?)(?! (?:slot|machine|box|sound))`, '\\d[\\d.,]* ?(?:k )?(?:coins?|tokens?|monedas?|munzen|moedas?) (?:for|to|as a|when|if|each|every|per|por|pro|fur)', '(?:coins?|tokens?) (?:prizes?|rewards?|payouts?)', '(?:is|are|get|gets) (?:paid|rewarded) (?:\\w+ ){0,2}(?:in )?(?:coins?|tokens?)',
    ],
  },
  entry: {
    can: false,
    what: 'entry fees, buy-ins, stakes or bets to play',
    says: 'Nobody can pay or bet to play, and no game takes coins from a player. Prizes come from trading fees and from what players buy in the shop.',
    build: 'Starting a run is always free. No entry fee, stake or bet, also not as decoration.',
    words: [
      'entry ?fees?', 'entrance fees?', '\\d+ (?:coins?|tokens?|sol) (?:\\w+ ){0,3}(?:as|for) (?:an? |the |ur |your )?(?:entry|entrance|buy ?in)', 'fees? to (?:enter|play|join)', '(?:a|the|no|same|small|big) buy ?ins?(?! (?:the|a|an|our|your|game))', 'buyins?', '(?:pay|pays|paying|costs?|charge|charges|spend) (?:\\w+ ){0,4}(?:to (?:enter|play|join|start a (?:run|game|match))|per (?:game|run|match|round|play|try)|(?:for|each|every) (?:a |every |each )?(?:run|match|try))',
      'pay to play', 'tickets? (?:price|costs?|to (?:enter|play))', '(?:players?|everyone|everybody|you|they|people) (?:\\w+ )?(?:stake|stakes|wager|wagers|deposit|deposits|bet|bets)', 'wager(?:s|ing)?', 'stak(?:e|es|ing) (?:\\w+ ){0,3}(?:coins?|tokens?|sol)',
      'puts? (?:in|up) (?:\\w+ ){0,2}(?:sol|coins?|tokens?|money)', '(?:(?:(?:each|every) (?:\\w+ ){1,2})?(?:pays?|adds?|puts?|sends?|gives?|costs?|throws?|drops?) )?\\d+ (?:sol|coins?|tokens?) (?:in ?)?to (?:the |our |ur )?(?:\\w+ )?(?:pots?|treasury|pool|bank|kitty)(?: (?:for|per|on|with|after) (?:(?:each|every|an?) )?\\w+)?', '(?:cuota|tarifa) de entrada', 'pagar? (?:\\w+ ){0,3}para (?:jugar|entrar|jogar)', "frais d'entree", 'payer (?:\\w+ ){0,3}pour (?:jouer|entrer)', 'startgeld', 'eintritt(?:sgeld)?', 'taxa de entrada',
    ],
  },
  luck: {
    can: false,
    what: 'winning coins by luck, gambling, lotteries, random boxes for coins',
    says: 'Coins cannot be won by luck, and nothing random is sold for coins. Players earn coins by what they do in the game.',
    build: 'No gambling: no slot machine, wheel, lottery or bet that gives or takes something of value.',
    words: [
      'gambl(?:e|es|ing)', 'lotter(?:y|ies)', 'raffles?', 'loot ?box(?:es)?', 'gacha', 'roulette', 'slot ?machines?', 'betting', 'bets? (?:on|coins?|tokens?|sol)', 'spin (?:the|a) wheel', 'wheel of fortune', 'mystery box(?:es)?', 'random (?:coin|token) (?:prizes?|rewards?|drops?)',
      'coin ?flips? for (?:coins|tokens|money)', 'loterias?', 'sorteos?', 'apuestas?', 'apostar', 'loteries?', 'tombola', 'glucksspiel\\w*', 'lotterie', 'sorteios?',
    ],
  },
  first: {
    can: false,
    what: 'a prize for whoever is the first of all players to do something',
    says: `Every run is counted on its own, so nobody can be the first of all players. The best of a round can win coins instead, and a round lasts from ${lasting(ROUND_LENGTH.min)} to ${lasting(ROUND_LENGTH.max)}.`,
    words: [`(?:the )?first (?:\\d+ |ten |three )?(?:players?|one|person|people|wallets?|guys?|dude) (?:(?:ever|of all|in the world) )?(?:to|who|that) (?:\\w+ ){1,14}${WIN} (?:[\\w.,]+ ){0,4}${COIN}`, `(?:wer|quien|qui|quem|celui qui|el que|o que) (?:\\w+ ){0,5}(?:zuerst|primero|en premier|primeiro) (?:\\w+ ){0,7}${WIN} (?:[\\w.,]+ ){0,4}(?:${COIN}|extra)`, `(?:(?:el|la) primer[oa]?|(?:le|la) premi(?:er|ere)|[oa] primeir[oa]|(?:der|die) erste) (?:\\w+ )?(?:en|que|qui|der|die|a) (?:\\w+ ){1,12}${WIN} (?:[\\w.,]+ ){0,4}${COIN}`, `(?:the )?first (?:\\d+|ten|hundred|thousand) (?:players?|people|persons?|wallets?|users?) (?:\\w+ ){0,2}?${WIN} (?:\\w+ ){0,4}${COIN}`, `whoever (?:\\w+ ){1,7}first ${WIN} (?:\\w+ ){0,4}${COIN}`],
  },
  self: {
    can: false,
    what: 'paying the creator or a team from the treasury',
    says: 'The treasury of a game cannot pay you or a team. It pays players and the building of the game.',
    words: [
      '\\d+ ?% (?:\\w+ ){0,6}(?:to|for) (?:me|myself|my (?:wallet|team)|the (?:creator|dev|devs|team|owner))', '(?:fees?|treasury|profits?|income) (?:\\w+ ){0,4}to (?:me|myself|my (?:wallet|team)|the (?:creator|dev|devs|team|owner))', 'pays? (?:me|myself|the (?:creator|dev|devs|team|owner))',
      '(?:i|the (?:dev|creator|team|owner)) (?:get|gets|keep|keeps|earns?|takes?) (?:\\w+ ){0,4}(?:fees?|%|percent|treasury)',
    ],
  },
  holders: {
    can: false,
    what: 'paying people for holding the coin',
    says: 'Nobody is paid for holding the coin. Holders can get more score, extra lives or lower prices, and you set that in step 3.',
    words: ['(?:pays?|paying|rewards?|dividends?|interest|airdrops?|coins?|tokens?|fees) (?:\\w+ ){0,3}(?:to |for )?(?:the |all |my )?holders', 'holders (?:\\w+ )?(?:get|earn|receive) (?:\\w+ ){0,4}(?:coins?|tokens?|sol|fees|dividends?|paid)', 'air ?drops?', 'passive income', 'staking rewards?', 'dividends?', 'dividendos?', 'dividendes?'],
  },
  price: {
    can: false,
    what: 'anything that follows the price, the chart or the trades of the coin',
    says: 'A game does not see the price or the trades of its coin, so nothing in it can follow them.',
    build: 'The game knows no price, chart or trade. Do not show or invent any.',
    words: [
      '(?:when|if|whenever|as|once) (?:the |my |our )?(?:price|market ?cap|mcap|chart|coin price|token) (?:\\w+ )?(?:goes|go|pumps?|dumps?|drops?|falls?|rises?|moons?|hits?|reaches|is up|is down)', '(?:price|market ?cap|chart) (?:of the coin |action )?(?:changes|controls|affects|moves|decides|powers|drives)',
      '(?:based|depends?|depending|tied|linked|connected) (?:\\w+ )?(?:on|to) (?:the )?(?:\\w+ )?(?:price|chart|market ?cap|trades|trading volume)', '(?:live|real ?time) (?:\\w+ )?(?:price|chart|market)s?', '(?:every|each) (?:buy|sell|trade) (?:of the coin )?(?:spawns?|triggers?|makes?|adds?|drops?)', '(?:when|whenever|if|every time|each time|as soon as) (?:someone|somebody|people|anyone|a person) (?:buys|sells|buy|sell|trades?) (?:the |my |this |our )?(?:coin|token)',
    ],
  },
  othermoney: {
    can: false,
    what: 'prizes in SOL, stablecoins, NFTs, real money or anything but the coin of the game',
    says: 'Players can only earn the coin of this game. Other coins, NFTs and real money cannot be a prize.',
    words: ['nfts?', `(?:${WIN}|pays?(?: out)?|paid(?: out)?) (?:\\w+ ){0,3}(?:(?:real )?(?:money|cash)|sol|solana|usdc|usdt|bitcoin|btc|eth|ethereum|gift ?cards?|paypal)`, 'real (?:money|cash)', 'dinero real', 'argent reel', 'echtes geld', 'dinheiro (?:real|de verdade)', '(?:sol|usdc) (?:prizes?|rewards?|payouts?)'],
  },
  invites: {
    can: false,
    what: 'paying people for inviting others',
    says: 'Nobody is paid for bringing other people.',
    words: ['invit(?:e|es|ing) (?:\\w+ ){1,3}(?:and|to) (?:get|earn|win|receive)', 'referrals?(?: \\w+)?', 'refer (?:a )?friends?'],
  },
  /** Found by what the base is drawn like, see OTHER_LOOKS. */
  look: {
    can: false,
    what: 'a game drawn in another way than the finished game it starts from, like a photo or from blocks when that one is not',
    says: 'A game keeps the way it is drawn from the finished game it starts from. The AI gives it its own world, colours, light and mood, but cannot turn soft shapes into blocks or into something like a photo.',
    build: 'The look of the engine stays. When another one is asked for, come as close as colours, light, materials and proportions allow, and never call the game something it does not look like.',
    words: [],
  },
  brands: {
    can: false,
    what: 'names, characters, maps, logos or music of existing games, films, brands',
    says: 'It belongs to someone else. The AI takes the kind of game and the mood from it, never the name, the characters or the places.',
    words: [],
  },
  people: {
    can: false,
    what: 'real people',
    says: 'Real people cannot be in a game. The AI invents somebody else for the part.',
    build: 'No real people, also not under a changed name.',
    words: ['(?:donald )?trump(?! cards?)', '(?:joe )?biden', '(?:barack )?obama', '(?:elon )?musk', 'elon', '(?:vladimir )?putin', 'zelensk\\w+', 'kim jong un', 'xi jinping', '(?:mark )?zuckerberg', '(?:jeff )?bezos', 'bill gates', 'kanye(?: west)?', 'taylor swift', '(?:lionel )?messi', '(?:cristiano )?ronaldo', 'neymar', 'mbappe', 'lebron(?: james)?', 'mr ?beast', 'andrew tate', 'kim kardashian', 'vitalik(?: buterin)?', 'sam bankman\\W?fried', 'do kwon'],
  },
  chat: {
    can: false,
    what: 'voice chat, friends lists, clans',
    says: 'Players cannot hear each other, and there are no friends lists, clans or guilds. In a lobby they can write to each other.',
    words: ['(?:(?:voice|proximity) ?chats?|voice comms?|(?:talk|speak)(?:ing)? (?:(?:to|with) (?:\\w+ ){1,2})?(?:by|with|over|through) (?:voice|a mic|mics?|microphones?))', 'friends? ?lists?', '(?:join|create|make|form|start|found|build) (?:\\w+ ){0,2}(?:clans?|guilds?)', '(?:clans?|guilds?) (?:wars?|system|chat)'],
  },
  // Like "together": possible in a game that people can play with each other, because there the page has a chat of its own.
  write: {
    can: false,
    what: 'a chat of players',
    says: 'Players write to each other in the lobby of a match, and this game is for one player.',
    words: ['(?:text|live|global|in ?game|team|public|world) ?chats?', 'chat ?rooms?', '(?<!(?:voice|proximity) ?)chat (?:with|between) (?:\\w+ )?(?:players|people|friends|others)', 'talk (?:to|with) (?:each other|friends|(?:other|real) (?:players|people))'],
  },
  // A game can keep things for a player, see ctx.save. Only what that does not cover stands here.
  saves: {
    can: false,
    what: 'accounts other than the wallet, a world that goes on while its player is away, saved runs that count for coins or contests (keeping levels, a hero or a built world until the next visit CAN be done)',
    says: 'A game can keep what a player has reached or built. But the wallet is the only account, a world stands still while its player is away, and only runs that begin from the start count for coins and contests.',
    build: 'No login, account or profile in the game, the page knows who plays. Nothing grows or earns while the player is away.',
    words: [
      'log(?:s|ging)? ?in (?:with|via|using|through) (?!(?:\\w+ ){0,2}(?:wallets?|phantom|solflare)(?![a-z]))\\w+', 'sign(?:s|ing)? ?in (?:with|via|using|through) (?!(?:\\w+ ){0,2}(?:wallets?|phantom|solflare)(?![a-z]))\\w+', 'logins?', 'sign ?ups?', '(?:user|player) (?:accounts?|profiles?)', '(?:create|make) an? (?:\\w+ )?(?:account|profile)', 'user ?names? and passwords?',
      'cuentas? de (?:usuarios?|jugador(?:es)?)', 'iniciar sesion con', 'comptes? (?:utilisateurs?|joueurs?)', 'se connecter avec', '(?:benutzer|spieler|nutzer) ?kont(?:o|en)', '(?:einloggen|anmelden) mit', 'contas? de (?:usuarios?|jogador(?:es)?)',
    ],
  },
  making: {
    can: false,
    what: 'players building levels and sharing them, mods, uploads',
    says: 'What a player builds is for them alone. Levels cannot be shared, uploaded or modded.',
    words: ['(?:level|map|track|world) (?:editor|maker|creator)', '(?:shar(?:e|es|ing)|upload(?:s|ing)?|publish(?:es|ing)?) (?:\\w+ ){0,3}(?:levels?|maps?|tracks?|creations?|worlds?|builds|skins?)', '(?:user|player|community) ?(?:made|generated|created) \\w+', 'modding', 'mod support', 'custom mods?'],
  },
  internet: {
    can: false,
    what: 'live data, news, streams, or characters that chat freely through an AI',
    says: 'A game has no connection to the internet while it runs, so nothing live can come in, and characters say what was written for them.',
    build: 'No live data and no pretended connection.',
    words: ['chat ?gpt', '(?:talk|chat|speak)(?:s|ing)? (?:to|with) (?:an? |the )?(?:ai|chat ?bots?|llm)', 'ai (?:npcs?|characters?|companions?) (?:that|who|you can)', 'ai chat\\w*', '(?:live|real ?time|today s) (?:news|weather|sports|data|tweets?|headlines)', '(?:live |real |my )tweets', 'tweets (?:from|about|by)', 'twitter feed', 'from the internet', 'twitch (?:chat|integration|viewers)', '(?:stream|youtube) (?:chat|viewers|videos?)'],
  },
  platform: {
    can: false,
    what: 'an app for a store, a console or VR version',
    says: 'Games run in the browser, on computers and phones. There is no app for a store or a console, and no VR.',
    words: ['(?:mobile|phone|iphone|android|ios|native) apps?', 'app ?store', 'play ?store', '(?:on|for|to) (?:(?:steam|xbox|play ?station|ps ?[45]|nintendo switch|consoles?)(?:,? (?:and|or) |, )(?:(?:on|for|to) )?)*(?:steam|xbox|play ?station|ps ?[45]|nintendo switch|consoles?)', 'steam (?:release|page|version|key)', 'in vr(?! style)', 'vr (?:games?|headsets?|shooters?|modes?|support|version)', 'oculus', 'meta quest', 'virtual reality'],
  },
  device: {
    can: false,
    what: 'camera, microphone, voice control, location, real steps',
    says: 'A game cannot use the camera, the microphone or the location of a player.',
    words: ['web ?cams?', 'microphones?', 'voice (?:control(?:led|s)?|commands?)', '(?:shout|scream|yell|talk|speak|sing)(?:ing)? into', 'gps', 'real world (?:location|map|walking)', 'step counter', 'face ?(?:tracking|cam)', 'hand tracking'],
  },
  adult: {
    can: false,
    what: 'sexual content or hate',
    says: 'Sexual content and hate are not possible on Ploot.',
    build: 'No sexual content and no hate.',
    words: ['nsfw', 'porn\\w*', 'nud(?:e|es|ity)', 'naked(?! mole)', 'sex(?:y|ual)?', 'erotic\\w*', 'hentai', 'strip ?(?:clubs?|poker)', 'racist', 'nazis? (?:heroes?|glory)'],
  },
  // ---- Only one of our games cannot do these
  ...RACE_CANNOT,
}
export const CAN_IDS = Object.keys(CAN) as CanId[]
/** The one answer to "can this game do it?". Nearly everything depends on the site. Whether people can play together depends on the game as well, and then its manifest says so. The lock of a launch asks here and has no list of its own. */
export const canHere = (id: CanId, made?: Pick<Made, 'rooms' | 'template'>) => CAN[id].can || (withOthers(id) && !!made?.rooms?.length) || (!!CAN[id].only && CAN[id].only !== made?.template)
/** Possible in every game that people can play with each other. The page does all of it: who meets whom, and the chat. */
export const withOthers = (id: string) => id === 'together' || id === 'write'
export const missing = (made?: Pick<Made, 'rooms' | 'template'>) => CAN_IDS.filter((id) => !canHere(id, made))

// ---- What the finished game is like ---------------------------------------------------

/** What its manifest says about the game it starts from: how it is drawn, what it does not have, and how people can play it together. Always read it with madeHere(). */
export interface Made { /** Which of our games it is, or started from. */ template?: string; look: GameLook; without: readonly Without[]; /** What the game reports, for sentences that say what pays. */ moments?: Moment[]; rooms?: readonly ManifestRoom[]; /** What it can do when somebody shapes a match. */ match?: ManifestMatch }
/** The same game as this site can offer it. Without a program for matches nobody plays together here, whatever the game could do. */
export const madeHere = <T extends { rooms?: readonly ManifestRoom[]; match?: ManifestMatch }>(made: T): T => (roomsAt() ? made : { ...made, rooms: [], match: undefined })
export const PLAIN: Made = { look: 'soft', without: [] }

/** How games of a look are drawn, for a model that writes questions. */
export const DRAWN: Record<GameLook, string> = { soft: 'with soft, rounded shapes and clear colours', real: 'like a photo, with real proportions, worn materials and natural light', blocky: 'from blocks one metre wide, with coarse pixels on them' }
/** What a game does not have, in words. */
export const HAS_NO: Record<Without, string> = { time: 'time of day', weather: 'weather', life: 'extra lives', heal: 'health that can be won back', damage: 'damage', speed: 'speed of the player' }

const PICTURE = '(?:graphics?|visuals?|looks?|style|art(?: ?style)?|textures?|render\\w*|grafik\\w*|graficos?|graficas?|graphismes?|aspecto|stil)'
const VERY = '(?:(?:very|super|really|highly|extremely|more|fully|as|hyper|ultra|sehr|muy|tres|muito) )*'
/** Adjectives of a look as a phrase with its noun, as a sentence about the picture, and alone. */
const drawn = (like: string, not = '') => [
  `(?:(?:with|in|using|and|mit|con|avec|com) )?(?:(?:a|an|the|eine[rnm]?|un|une|una) )?${VERY}${like} (?:\\w+ )?${PICTURE}`,
  `(?:(?:with|and|the|make) )*${PICTURE} (?!(?:and|but|with) )(?:\\w+ ){0,3}${VERY}${like}(?: as possible)?`,
  `(?:and )?${VERY}${like}${not}`,
]
const PHOTO = '(?:photo ?real\\w*|foto ?real\\w*|realistic|realism|lifelike|realistas?|realistes?|realistisch\\w*)'
const LIKE_A_PHOTO = [
  // How something behaves is not how it is drawn.
  ...drawn(PHOTO, '(?! (?:\\w+ )?(?:physics|driving|handling|sounds?|recoil|ballistics|damage|weather|speeds?|controls?|movement|distances?|ai|behaviou?r|fisica|physik|physique|fahr\\w*))'),
  '(?:looks? |(?:graphics?|visuals?) )(?:\\w+ ){0,2}like (?:in )?(?:real life|a (?:real )?(?:photo|film|movie)|reality)', '(?:(?:with|in|and) )?(?:aaa|next ?gen) (?:graphics?|visuals?|looks?|quality)',
]
const FROM_BLOCKS = [...drawn('(?:voxels?|blocky|pixel(?:s|ated)?(?: ?art)?|(?:8|16) ?bits?)', '(?! (?:music|sounds?|songs?|soundtrack|tunes?|beats?))'), 'made (?:out )?of (?:\\w+ )?(?:voxels|cubes|pixels)']
const LIKE_A_CARTOON = drawn('(?:cartoon(?:s|ish|y)?|low ?poly|cel ?shad(?:ed|ing)|clay(?:mation)?|comic(?: ?book)?|anime)')
/** The words for a look that is not the one of the base. A base with a new look brings its own row into play, and nothing has to be changed here. */
const OTHER_LOOKS: Record<GameLook, string[]> = { soft: [...LIKE_A_PHOTO, ...FROM_BLOCKS], blocky: LIKE_A_PHOTO, real: [...FROM_BLOCKS, ...LIKE_A_CARTOON] }

// ---- Finding them in a text ----------------------------------------------------------

/** One letter for one letter, so a place in it is the same place in the original. Only the end of a part of a sentence is left as a sign. */
export const evenly = (text: string) => flat(text).replace(/[^a-z0-9%.,;:!?\n']/g, ' ')
const compile = (words: string[]) => new RegExp(`(?<![a-z0-9'])(?:${words.join('|').replaceAll(' ', ' +').replaceAll(' +?', ' *')})(?![a-z0-9'])`, 'g')
/** Every place a name stands at, and only as a word of its own: "cod" is not in "code". */
const placesOf = (text: string, name: string) => [...text.toLowerCase().matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, 'gu'))]
const FIND = Object.fromEntries(CAN_IDS.map((id) => [id, CAN[id].words.length ? compile([...CAN[id].words, ...(MORE[id] ?? [])]) : null])) as Record<CanId, RegExp | null>
/** Where a word of an entry means something else, see more-words.ts. */
const FIND_FINE = new Map(CAN_IDS.flatMap((id) => (FINE[id]?.length ? [[id, compile(FINE[id])] as const] : [])))

const FIND_LOOK = Object.fromEntries(Object.entries(OTHER_LOOKS).map(([look, words]) => [look, compile(words)])) as Record<GameLook, RegExp>

export interface Found { id: CanId; /** The words as they were written. */ quote: string; at: number; end: number }

/** What the reader of the planner does not know: other languages, and a word between "no" and what is not wanted. */
const NOT = /(?:^| )(?:no|not|never|without|don ?'?t|nothing|isn ?'?t) (?:(?!but |just |only |and |with )\w+ ){0,2}$|(?:^| )(?:sin|nada de|nunca|ningun\w*|sans|pas de|jamais|aucun\w*|ohne|kein\w*|nie|niemals|nicht|sem|nem|nenhum\w*) (?:\w+ )?$/

/** A part of the pot ("the best 5 get paid from the pot" is one too), and none of the fees. What was found can be only "the prize pot", so what stands in front of the pot counts. */
const POT = /[a-z]*(?:pots?|pools?|treasury|topf\w*|pott|bote|pozo|cagnotte|pote)(?![a-z])/g, OF_FEES = /fees(?! pot)|revenue|volume|trad(?!ing fees? pot)/
const A_PART = /(?:%|percent|prozent|por ?cien?to|pour cent|half|third|quarter|share|part|cut|teil|parte|partie|paid(?: +out)?|something|some(?: +coins)?) +(?:of|from|out of|vom|von|des|del?|du|d[ao])(?: +(?!whole|entire|full|all |todo|toute|ganze)[a-z]+){0,3} +$/
/** "The best 3 share the pot" is said of a contest that pays a part of it. "The winner takes the pot" is not, and the treasury also pays for the building. */
const SHARED = /(?:shares?|sharing|splits?|splitting|divides?|dividing|teilen(?: sich)?|reparten|comparten|partagent|dividem) +(?:up +)?(?:(?:the|our|den|el|la|o) +)?(?:prize +|fees? +)?$/
const isShared = (low: string, at: number) => SHARED.test(low.slice(Math.max(0, at - 40), at)) && !low.startsWith('treasury', at)
export const sharesThePot = (text: string) => { const low = evenly(text); return [...low.matchAll(POT)].some((m) => isShared(low, m.index)) }
/** The best of a round are measured against each other, and nobody plays together for it. */
const AMONG = /^(?:tournaments?|contests?|competitions?) (?:between|among) (?:(?:all|the|every|our|my) )*(?:players|people|holders|wallets|users)$|^(?:(?:all|the) )*(?:players|people|holders|wallets|users) (?:\w+ )?compete/
/** What the best of a round win, as a contest or an event can pay it: "every hour the top 3 share 5% of the pot". */
function paidByContest(text: string, at: number): boolean {
  let from = 0
  for (const s of text.split(/(?<=[.!?;])(?=\s)|\n+/)) {
    const start = text.indexOf(s, from)
    from = start + s.length
    if (at < from) return canPay(s) === true
  }
  return false
}

/** What is left of a text without the signs nobody sees, which come along when it is pasted, and for every place in it the one in the original. */
const HIDDEN = /[\u00ad\u200b-\u200f\u2060\ufeff]/
function visible(text: string): { seen: string; back: (at: number) => number } {
  if (!HIDDEN.test(text)) return { seen: text, back: (at) => at }
  const places = Array.from({ length: text.length }, (_, i) => i).filter((i) => !HIDDEN.test(text[i]!))
  return { seen: places.map((i) => text[i]).join(''), back: (at) => places[at] ?? text.length }
}
/** A sentence that runs on in the next line is one sentence. A list is not. */
const ONWARD = /(?<=[\p{L}\p{N}])[ \t\r]*\n[ \t]*(?=\p{Ll})/gu
const NO_AT_THE_END = /(?<=(?:^|[^a-z0-9'])(?:no|not|never|without|ohne|kein|keine|sin|sans|sem|pas de)) *\n/g

const A_FISH = /\b(?:fish\w*|sea|ocean|boat|catch\w*|nets?)\b/i
const MONEY = ['pot', 'entry', 'luck', 'first', 'self', 'holders', 'othermoney', 'invites'] as const satisfies readonly CanId[]
/** A promise about money, see LOCKS in locks.ts. It stands here because the planner asks for it, and locks.ts needs the planner. */
export type MoneyId = (typeof MONEY)[number]
/** What is about money goes to the rulebook, and never to the builder. It says nothing about the kind of game either. */
export const isMoney = (id: string): id is MoneyId => (MONEY as readonly string[]).includes(id)

/** What was found in the last texts. One description is read a dozen times, whole and in parts, and a list of 500 commas would keep the server busy. */
const LAST = new Map<string, Found[]>()
/** Everything a text asks for that this site cannot do, in the order it stands there. "No multiplayer" asks for nothing. line: it is one line of the brief. look: how the base is drawn, to find a wish for another look. here: the base itself, to find what only that one cannot do. */
export function cannotIn(text: string, line = false, look?: GameLook, here?: string): Found[] {
  const key = `${line ? 1 : 0}${look ?? ''}|${CAN_IDS.some((id) => CAN[id].only === here) ? here : ''}|${CAN_IDS.map((id) => (CAN[id].can ? 1 : 0)).join('')} ${text}`
  let found = LAST.get(key)
  if (!found) {
    if (LAST.size >= 2000) LAST.clear()
    // "Use 30% of the fees for buybacks" is something the site does. Whatever is found within such words is no wish.
    const { said, blank } = buybackInPrompt(text), within = (f: Found) => said !== null && blank.slice(f.at, f.end) !== text.slice(f.at, f.end)
    LAST.set(key, found = findIn(text, line, look, here).filter((f) => !within(f)))
  }
  return [...found]
}
function findIn(original: string, line: boolean, look?: GameLook, here?: string): Found[] {
  const { seen: text, back } = visible(original)
  // "No" and "without" end with their line, unless they are the last word in it.
  const lines = evenly(text).replace(NO_AT_THE_END, (m) => ' '.repeat(m.length)), joined = text.replace(ONWARD, (m) => ' '.repeat(m.length)), low = evenly(joined)
  const found = CAN_IDS.flatMap((id) => (CAN[id].can || !FIND[id] || (CAN[id].inLines && !line) || (CAN[id].only && CAN[id].only !== here) ? [] : [...low.matchAll(FIND[id])].map((m) => ({ id, at: m.index, end: m.index + m[0].length }))))
  for (const id of CAN_IDS) if (!CAN[id].can && ABROAD[id]) for (const m of text.matchAll(ABROAD[id])) found.push({ id, at: m.index, end: m.index + m[0].length })
  const fine = new Map([...new Set(found.map((f) => f.id))].map((id) => [id, FIND_FINE.has(id) ? [...low.matchAll(FIND_FINE.get(id)!)].map((m) => [m.index, m.index + m[0].length] as const) : []] as const))
  const isFine = (f: { id: CanId; at: number; end: number }) => !!fine.get(f.id)?.some(([at, end]) => at <= f.at && f.end <= end)
  if (look && !CAN.look.can) for (const m of low.matchAll(FIND_LOOK[look])) found.push({ id: 'look', at: m.index, end: m.index + m[0].length })
  // The card packs of our partner may carry the name.
  const names = withoutTicker(withoutConsoles(text)), owned = strictFranchisesIn(names.replace(/pok[eé]mon(?= (?:card|booster|pack))/gi, (m) => '·'.repeat(m.length))).filter((name) => name !== 'cod' || !A_FISH.test(text)).flatMap((name) => placesOf(names, name).map((m) => ({ id: 'brands' as const, at: m.index, end: m.index + m[0].length })))
  // A blank at the start and one between words only, as the reader of "no" and "without" expects it.
  const spaced = ` ${lines.replace(/[.,;:!?\n]/g, ',')}`
  const isNegated = negatedIn(spaced, [...found, ...owned].map((f) => ({ at: f.at + 1, end: f.end + 1 })))
  const off = (at: number) => isNegated({ at: at + 1 }) || NOT.test(spaced.slice(0, at + 1).replace(/ +/g, ' '))
  const inPart = (at: number, s: string) => { const pots = [...s.matchAll(POT)].map((m) => at + m.index); return pots.length > 0 && !OF_FEES.test(s) && pots.every((p) => A_PART.test(low.slice(Math.max(0, p - 40), p)) || isShared(low, p)) }
  // "5% of the fee pot" is found as "5% of the fee".
  const possible = (f: { id: CanId; at: number; end: number }) => { const s = low.slice(f.at, f.end) + (/^ +pots?(?![a-z])/.exec(low.slice(f.end))?.[0] ?? ''); return (f.id === 'pot' ? inPart(f.at, s) : f.id === 'together' && AMONG.test(s.replace(/ +/g, ' '))) && paidByContest(joined, f.at) }
  return [...found, ...owned].filter((f) => !off(f.at) && !isFine(f) && !possible(f))
    // The longer of two that share words says what was meant: "bet on a jackpot".
    .filter((f, _, all) => !all.some((x) => x !== f && x.at < f.end && f.at < x.end && x.end - x.at > f.end - f.at && x.id !== f.id && x.id !== 'brands' && f.id !== 'brands'))
    .sort((a, b) => a.at - b.at || b.end - a.end)
    .map((f) => ({ ...f, at: back(f.at), end: back(f.end - 1) + 1, quote: text.slice(f.at, f.end).replace(/\s+/g, ' ').replace(f.id === 'look' ? /^\s*(?:(?:and|with|in|the|an?)\s+)+/i : /^\s+/, '').trim() }))
}

/** What is left of a sentence that was only about the picture. */
const LEFT_OVER: [RegExp, string][] = [
  [/\s+(?:with|and|in|using|but|mit|und|con|avec|com)\s*(?=[.,;:!?\n]|$)/gi, ''],
  [/(^|[.,;:!?\n]\s*)(?:and |but )?(?:(?:it|this|that|the game|everything|all) )?(?:should|must|has to|needs to|have to|would|will|is|to)\s*(?=[.,;:!?\n]|$)/gi, '$1'],
  [/(^|[.,;:!?\n]\s*)(?:and|und)\s+/gi, '$1'], [/ +([.,;:!?])/g, '$1'], [/(^|[.,;:!?]\s*)(?:[.,;:!?]\s*)+/g, '$1'],
]
/** A description without its wish for another look, and without what only this base cannot do, so that no line of the brief promises that. "A realistic shooter" is a shooter. */
export function withoutLook(text: string, look: GameLook, here?: string): string {
  const hits = cannotIn(text, false, look, here).filter((f) => f.id === 'look' || CAN[f.id].only)
  if (!hits.length) return text
  const left = hits.reduceRight((s, f) => `${s.slice(0, f.at).trimEnd()} ${s.slice(f.end).trimStart()}`, text)
  return LEFT_OVER.reduce((s, [re, by]) => s.replace(re, by), left.trim()).replace(/[,;:]+$/, '').trim()
}

/** The sentence for the first thing in a text that cannot be done, or null. Used for single lines a creator writes. A borrowed name counts as well: the builder is held to every line, and may never use one. rooms: how people can play this game together. */
export function cannotSay(text: string, look?: GameLook, rooms?: Made['rooms'], /** The game it starts from. */ template?: string): { id: CanId; says: string; quote: string } | null {
  const [first] = cannotIn(text, true, look, template).filter((f) => !canHere(f.id, { rooms, template }))
  return first ? { id: first.id, says: CAN[first.id].says, quote: first.quote } : null
}
/** What is told about a wish that was put aside, by its id. Null when the list does not know it. */
export const entryOf = (id: string) => (Object.hasOwn(CAN, id) ? CAN[id as CanId] : null)
