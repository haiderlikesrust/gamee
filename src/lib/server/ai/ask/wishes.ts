import { asSentence, type Topic } from '../../../brief'
import { oneConsole } from '../../../consoles'
import { lengthOf, UNITS } from '../../../limits'
import type { Moment, TemplateId, Without } from '../../../types'
import { earningsIn, noPayment } from '../read/earn'
import { paysCoins, readPrompt } from '../read/prompt'
import { isDatedEvent, timedInPrompt } from '../read/times'
import { writtenOut } from '../read/words'
import { cannotIn, evenly, isMoney, type Found } from './can'

// What a description says already, and what it leaves open. By words, in English, Spanish, French, German and
// Portuguese. A topic that is said is never asked. When in doubt it counts as open: one tap answers it, and
// "You decide" is always there.

const any = (...words: string[]) => new RegExp(`(?<![a-z0-9])(?:${words.join('|').replaceAll(' ', ' +').replaceAll(' +?', ' *')})(?![a-z0-9])`, 'g')

/** What a player does. Two different ones, or one with a shape around it, make a game. */
const ACTIONS = any(
  '(?:shoot|shot|snip|blast|gun)\\w*', 'fight(?:s|ing)?', 'slash\\w*', 'swing\\w*', '(?:block|parr)(?:s|y|ies|ing|ying)?', 'dodg\\w+', 'roll(?:s|ing)?', 'driv(?:e|es|ing)', 'drift\\w*', 'rac(?:e|es|ing)', 'jump\\w*', 'leap\\w*', 'hop(?:s|ping)?', 'climb\\w*', 'run(?:s|ning)?', 'fl(?:y|ies|ying)', 'sail\\w*', 'swim\\w*',
  'build\\w*', 'craft\\w*', 'min(?:e|es|ing)', 'dig(?:s|ging)?', 'collect\\w*', 'gather\\w*', 'grab(?:s|bing)?', 'pick(?:s|ing)? (?:up|off)', 'defend\\w*', 'protect\\w*', 'hold(?:s|ing)? (?:off|a|the)', 'escap\\w+', 'hid(?:e|es|ing)', 'sneak\\w*', 'steal\\w*', 'solv\\w+', 'match(?:es|ing)?(?! in)', 'swap\\w*', 'plant(?:s|ing)?', 'harvest\\w*', 'water(?:s|ing) ', 'fish(?:es|ing)', 'cook\\w*', 'serv(?:e|es|ing)', 'sell(?:s|ing)?', 'deliver\\w*', 'carr(?:y|ies|ying)', 'hir(?:e|es|ing)', 'manag(?:e|es|ing)',
  'throw\\w*', 'kick\\w*', 'pass(?:es|ing)?', 'dribbl\\w+', 'putt(?:s|ing)?', 'tap(?:s|ping)?', 'danc\\w+', 'explor\\w+', 'search\\w*', 'find(?:s|ing)? (?:the|keys|a)', 'loot\\w*', 'summon\\w*', 'draw(?:s|ing)? (?:a |your )?cards?', 'push\\w*', 'land(?:s|ing)?(?= (?:on|the|a))', 'chas(?:e|es|ing)', 'smash\\w*', 'crush\\w*', 'hunt\\w*', 'look(?:s|ing)? for', 'catch\\w*', 'avoid\\w*', 'slid(?:e|es|ing)', 'repair\\w*', 'burn(?:s|ing)?', 'kill\\w*', 'attack\\w*', 'surviv\\w+', 'upgrad\\w+', 'plac(?:e|es|ing) (?:towers?|turrets?|\\w+)', 'command\\w*',
  'dispar\\w+', 'luch\\w+', 'salt\\w+', 'corr(?:e|es|er|en|iendo)', 'conduc\\w+', 'construy\\w+', 'construir', 'recog\\w+', 'defiend\\w+', 'defender', 'escapar', 'tir(?:e|er|ez) sur', 'combat\\w*', 'saut\\w+', 'cour(?:s|ir|t)', 'condui\\w+', 'construi\\w+', 'ramass\\w+', 'defend(?:re|s)', 'schiess\\w+', 'schies\\w+', 'kampf\\w*', 'spring\\w+', 'renn\\w+', 'fahr\\w*', 'bau(?:en|st|t)', 'sammel\\w*', 'verteidig\\w+', 'atir\\w+', 'pul(?:a|ar|ando)', 'corr(?:a|endo)', 'dirig\\w+', 'colet\\w+',
  'esqui[vb]\\w+', 'cruz(?:a|as|ar|an)', 'huy\\w+', 'huir', 'pers[ei]gu?\\w+', 'mat(?:a|ar|as|an)', 'jag(?:t|en|st)', 'ausweich\\w*', 'flieh\\w*', 'flieg\\w*', 'lauf\\w*', 'kletter\\w*', 'schlag\\w*', 'attrap\\w+', 'fui\\w+', 'chass\\w+', 'desvi\\w+', 'fug(?:ir|indo)', 'fog(?:e|em)',
)
const SHAPE = any('up (?:a|the)', 'higher', 'from \\w+ to \\w+', 'd[ea] (\\w+) em \\1', 'de (\\w+) en \\2', 'von \\w+ zu \\w+', 'waves?', 'levels?', 'floors?(?: by floor)?', 'rooms?', 'laps?', 'rounds?', 'each \\w+', 'every \\w+', 'while', 'before', 'between', 'one after (?:another|the other)', 'oleadas?', 'niveles', 'vagues?', 'niveaux', 'wellen', 'ondas?', 'fases')

const END = any(
  'last (?:one|man|player|person|team|\\w+) (?:standing|to survive|alive|left|wins?)', '(?:runs?|rounds?|games?|match(?:es)?) (?:is |are )?(?:ends?|over|lost|won)', 'ends? (?:when|after|with|if)', 'game ?over', "it ?'?s over", 'you (?:win|lose|die)', "you ?'?(?:re| are)? (?:out|dead|done|finished)", '(?:wins?|win by|won|winning) (?:\\w+ )?', 'los(?:e|es|ing)', '(?:until|till|before) (?:\\w+ )+', 'reach(?:es|ing)? (?:the )?(?:end|top|exit|goal|harbou?r|finish|summit|bottom|\\w+)', 'finish line', 'first to',
  '(?:final|last) (?:boss|fight|level|wave|stage)', 'boss at the (?:end|bottom)', 'escap\\w+ (?:from|the|before|a)', '(?:time|clock) (?:runs? out|is up|limit)', 'as long as (?:you|they|the player|possible|it)', 'surviv\\w+ (?:\\w+ ){0,3}(?:minutes|nights?|waves?|days?|long)', 'die(?:s)?', 'one (?:life|hit)', 'never (?:touch|fall|stop)', 'do(?: not|n ?t) (?:fall|die|get caught|spill|touch)', 'high ?scores?', 'best (?:time|score|lap)', 'endless(?:ly)?', 'nine holes', '\\d+ (?:laps|waves|holes|goals)', 'beat (?:the|your|a) (?:\\w+ )?(?:boss|ghost|time|goal|king|dragon|giant)',
  'hasta (?:que|llegar)', 'gana\\w*', 'pierd\\w+', 'sobreviv\\w+', 'el ultimo', 'meta', 'termina', "jusqu'?a\\w*", 'gagn\\w+', 'perd\\w+', 'surviv\\w+', 'le dernier', 'arrivee', 'gewinn\\w*', 'verl(?:ie?h?r|or)\\w*', 'uberleb\\w*', 'der letzte', 'ziel', 'bis (?:zum|zur|du|man|sie)', 'ganh\\w+', 'perde\\w*', 'ultimo', 'ate (?:o|a|que)',
)

const PLACES = any(
  'cit(?:y|ies)', 'towns?', 'villages?', 'streets?', 'roads?', 'highways?', 'rooftops?', 'skyscrapers?', 'buildings?', 'mall', 'office', 'schools?', 'hospital', 'hotel', 'prison', 'bank', 'casino', 'kitchen', 'bedroom', 'house', 'mansion', 'castle', 'tower', 'temple', 'ruins?', 'caves?', 'mines?(?! )', 'tunnels?', 'sewers?', 'bunker', 'warehouse', 'factory', 'farm', 'garden', 'park', 'forest', 'woods?', 'jungle', 'swamp', 'desert', 'mountains?', 'canyon', 'valley', 'island\\w*', 'beach', 'harbou?r', 'ocean', 'sea', 'river', 'lake', 'under ?water', 'space\\w*', 'station', 'planet\\w*', 'moon', 'mars', 'asteroids?', 'sky', 'clouds?', 'heaven', 'hell', 'underworld', 'arena', 'stadium', 'club', 'nightclub', 'saloon', 'wild west', 'trench\\w*', 'battlefield', 'lighthouse', 'graveyard', 'cemetery', 'church', 'airport', 'museum', 'theme park', 'carnival', 'circus', 'dungeon', 'world of \\w+', '(?!open )(?!real )(?!the )(?!whole )\\w+ world',
  'tokyo', 'paris', 'london', 'new york', 'osaka', 'bangkok', 'venice', 'egypt\\w*', 'rome', 'japan\\w*', 'antarctica',
  'ciudad', 'bosque', 'selva', 'desierto', 'isla', 'castillo', 'espacio', 'montana', 'mar', 'calles?', 'ville', 'foret', 'ile', 'chateau', 'espace', 'montagne', 'mer', 'rue', 'stadt', 'wald', 'wuste', 'insel', 'burg', 'schloss', 'weltraum', 'weltall', 'berg', 'meer', 'cidade', 'floresta', 'deserto', 'ilha', 'castelo', 'praia',
  'playas?', 'barcos?', 'casas?', 'escuela', 'carretera', 'granja', 'parque', 'cementerio', 'ca(?:ll|y)es?', 'stad', 'strand', 'strassen?', 'haus', 'schule', 'bauernhof', 'friedhof', 'schiff', 'plage', 'maison', 'ecole', 'route', 'bateau', 'ferme', 'ruas?', 'escola', 'fazenda',
)
/** "on a rusty oil rig" is a place whatever it is. "in the game" is none. */
const SOMEWHERE = /(?<![a-z0-9])(?:in|on|at|inside|through|across|around|under|over|above|beneath|down|aboard|along) +(?:a|an|the|my|an? +old|his|her|your|their) +(?!game\b|end\b|run\b|start\b|top\b|same\b|time\b|player|other|others\b|coin|score|middle\b|way\b|row\b|style\b|first\b|last\b|leader|screen\b|chart|shop\b|computer|style|spirit|rules?\b|beginning\b|minute|round|enem|boss)[a-z]{3,}/

const MOOD = any('realistic', 'serious', 'gritty', 'dark', 'scary', 'creepy', 'horror', 'tense', 'spooky', 'cozy', 'cosy', 'cute', 'relax\\w*', 'calm', 'chill', 'peaceful', 'funny', 'silly', 'goofy', 'crazy', 'mad', 'absurd', 'colou?rful', 'bright', 'cartoon\\w*', 'retro', 'pixel\\w*', 'neon', 'cyber\\w*', 'epic', 'cinematic', 'gothic', 'blocky', 'low ?poly', 'dramatic', 'brutal', 'dreamy?', 'sad', 'mysterious', 'kawaii', 'pastel', 'realista', 'oscuro', 'divertido', 'realiste', 'sombre', 'drole', 'realistisch', 'duster', 'lustig', 'gruselig', 'sombrio', 'engracado', 'terror')
const HARD = any('easy', 'hard(?:er|core)?', 'difficult\\w*', 'casual', 'beginners?', 'brutal\\w*', 'relax\\w*', 'kids?', 'children', 'challeng\\w+', 'impossible', 'punishing', 'unforgiving', 'simple', 'for everybody', 'for everyone', 'cozy', 'cosy', 'souls ?like', 'faster and faster', 'thicker', 'gets? (?:faster|darker|worse)', 'dificil', 'facil', 'difficile', 'facile', 'schwer\\w*', 'leicht', 'einfach')
const EASY = any('easy', 'easiest', 'casual', 'relax\\w*', 'facil', 'facile', 'leicht', 'einfach')
const TOUGH = any('hard(?:core|est)?', 'difficult', 'brutal\\w*', 'impossible', 'punishing', 'unforgiving', 'dificil', 'difficile', 'schwer')
/** Easy first and hard later is one wish, not two. */
const IN_TURN = any('at first', 'first', 'then', 'later', 'gets?', 'getting', 'becom\\w+', 'start\\w*', 'begin\\w*', 'ends?', 'learn\\w*', 'master\\w*', 'harder', 'more and more', 'slowly', 'modes?', 'levels?', 'or', 'choose\\w*', 'luego', 'despues', 'al principio', 'puis', 'au debut', 'dann', 'spater', 'am anfang', 'depois', 'no comeco')
const LONG = any('\\d+ ?(?:minutes?|mins?|seconds?|secs?|minutos|segundos|minuten|sekunden)', '(?:one|two|three|five|ten|a few|fifteen) (?:minutes?|seconds?)', 'quick(?: \\w+)?', 'short(?: \\w+)?', 'long runs?', 'endless(?:ly)?', 'as long as', '\\d+ (?:laps|waves|holes|levels|rounds|nights?)', 'nine holes', 'infinit\\w+', 'corta?s?', 'kurze?', 'courtes?')
const NEVER = any("(?:no|without|never|nothing|not? any|don'?t (?:want|add|use|put)) (?!one\\b|body\\b|limit|end\\b|idea)(?:\\w+ ?){1,4}", 'sin \\w+', 'nada de \\w+', 'sans \\w+', 'pas de \\w+', 'ohne \\w+', 'keine? \\w+', 'sem \\w+')
/** The best players, in Spanish, French, German and Portuguese. */
export const BEST_ABROAD = 'mayor(?:es)?|mas (?:alt|larg|grand)[oae]s?|maior(?:es)?|mais (?:alt|long)[oa]s?|(?:hochst|langst|grosst|groest|weitest)e[nr]?|plus (?:haut|long|grand)(?:ue)?e?s?|mejor(?:es)?|mas rapid[oa]s?|ganador(?:es)?|meilleure?s?|plus rapides?|gagnants?|beste[nr]?|schnellste[nr]?|gewinner|melhor(?:es)?|mais rapid[oa]s?|vencedor(?:es)?'
const FOR_FUN = any('just for fun', 'only for fun', 'no (?:coins?|prizes?|rewards?|earning)(?! (?:for|to|when|if|after|per|at|on|in|behind|under) (?!(?:any(?:one|body)?|players?|playing|winning|it|this|now|the players?)(?![a-z])))', 'nobody (?:earns?|wins?) (?:\\w+ )?coins?')
const EARNS = any(
  `(?:${BEST_ABROAD}) (?:\\w+ ){0,3}(?:cada|del?|por|todos los|chaque|par|du|jede[nrsm]?|pro|des|der|todo|do|da) (?:\\w+ )?(?:dias?|semanas?|jours?|semaines?|tag(?:es)?|woche)`, '(?:gan(?:a|an|e|en)|recib\\w+|gagn\\w+|recoi\\w+|bekomm\\w+|gewinn\\w+|kriegt?|ganh\\w+|receb\\w+) (?:\\w+ ){0,3}(?:monedas?|munzen|moedas?|pieces|jetons|coins?|tokens?)',
  '(?:daily|weekly|monthly|hourly) (?:\\w+ ){0,2}(?:contests?|tournaments?|prizes?|cups?|competitions?|rewards?|leaderboards?)', '(?:contests?|tournaments?|competitions?) (?:every|each) \\w+', '(?:best|top|highest) (?:\\w+ ){0,4}(?:every|each|of the|a|per) (?:day|week|month|hour)', '(?:best|top \\w+|highest) (?:\\w+ ){0,3}(?:wins?|gets?|earns?|share) (?:\\w+ ){0,3}(?:coins?|tokens?|prizes?)',
  '(?:when|if|for|every|each|everyone who|everybody who|whoever|who|players? (?:who|that)) (?:\\w+ ){1,9}(?:gets?|earns?|wins?|gives?|pays?|drops?|receives?) (?:\\w+ ){0,3}(?:coins?|tokens?)', '(?:earns?|gets?|wins?|gives?|pays?|drops?|receives?) (?:\\w+ ){0,3}(?:coins?|tokens?) (?:for|when|if|every|each) \\w+', '(?:every|each) \\w+ (?:\\w+ )?(?:drops?|gives?|pays?) (?:\\w+ ){0,2}(?:coins?|tokens?)',
)

const FOR_BEST = any('(?:best|top|fastest|highest|last) (?:\\w+ ){0,3}(?:splits?|shares?|wins?|gets?|takes?) (?:\\w+ ){0,4}(?:pot|prizes?|coins?|tokens?|paid)')

/** What is special about each kind of game. When one of these stands in the description, the question about it is not asked. */
const SPECIAL: Record<TemplateId, RegExp> = {
  fps: any('shotguns?', 'snipers?', 'rifles?', 'pistols?', 'revolvers?', 'flare guns?', 'mini ?guns?', 'machine guns?', 'rocket launchers?', 'rail ?guns?', 'lasers?', 'paint ?ball', 'nerf', 'cross ?bows?', 'weapons?', 'bigger guns', 'next gun', 'escopetas?', 'fusils?', 'gewehre?'),
  slasher: any('axes?', 'swords?', 'katanas?', 'hammers?', 'spears?', 'daggers?', 'staff', 'scythes?', 'blades?', 'shields?', 'bosses', 'giants?', 'dragons?', 'espadas?', 'epees?', 'schwert\\w*', 'hachas?'),
  motorsport: any('(?:super|sports?|race|racing|gt) ?cars?', 'cars?', 'coches', 'autos?', 'voitures?', 'carros?'),
  gunrace: any('(?:machine ?)?guns?', 'weapons?', 'armou?r', 'waffen', 'armas', 'armes', '(?:super|sports?|race|racing|gt) ?cars?', 'cars?', 'coches', 'autos?', 'voitures?', 'carros?'),
  boatrace: any('(?:power|speed|motor|race|racing)? ?boats?', 'ships?', 'lanchas?', 'barcos?', 'bateaux?', '\\w*boote?', 'buoys?'),
  hunt: any('hunts?', 'hunting', 'hunters?', 'deers?', 'stags?', 'caza', 'chasse', 'jagd'),
  planerace: any('(?:race|racing|stunt|propeller)? ?(?:air ?|aero)?planes?', 'aircrafts?', 'aviones', 'avions?', 'avioes', 'flugzeuge?', 'pylons?'),
  bikerace: any('(?:motor|super|sports?|race|racing)? ?bikes?', 'motor ?cycles?', 'motos?', 'motocicletas?', 'motorr(?:ad|ader|aeder)'),
  racer: any('karts?', 'bikes?', 'motor ?\\w*', 'trucks?', 'cars?', 'coches', 'hover\\w*', 'carts?', 'boats?', 'horses?', 'snails?', 'motos?', 'traktor\\w*', 'tuk tuk', 'lawn ?mowers?', 'weapons', 'boosts?', 'nitro', 'ghosts?', 'autos?', 'voitures?', 'carros?'),
  runner: any('lava', 'coins?', 'stars?', 'fish', 'carrots?', 'wall\\w*', 'double jumps?', 'checkpoints?', 'mushrooms?', 'avalanches?', 'police', 'falling \\w+', 'moving \\w+', 'wind'),
  survivors: any('level up', 'powers?', 'spells?', 'weapons?', 'fire by themselves', 'upgrades?', 'abilities', 'new power\\w*'),
  royale: any('loot\\w*', 'zone', 'storm', 'parachutes?', 'circle', 'vehicles?', 'weapons?', 'drops? (?:on|in)\\w*'),
  skies: any('missiles?', 'dog ?fights?', 'bombs?', 'bombers?', 'lasers?', 'biplanes?', 'jets?', 'star ?ships?', 'space ?ships?', 'canyon', 'carriers?'),
  tanks: any('cannons?', 'shells?', 'mines?', 'artillery', 'two teams', 'upgrades?', 'breakable', 'destroy\\w*'),
  fighter: any('kung ?fu', 'boxing', 'karate', 'wrestl\\w+', 'combos?', 'special(?: moves?)?', 'throws?', 'kicks?', 'weapons?', 'swords?'),
  dungeon: any('mage', 'wizards?', 'knights?', 'classes', 'loot', 'traps?', 'potions?', 'spells?', 'bow', 'treasures?'),
  horror: any('keys?', 'battery', 'flash ?lights?', 'monster', 'hid(?:e|ing)', 'clues?', 'notes', 'chased?', 'generators?', 'dolls?'),
  dash: any('trains?', 'surf\\w*', 'skat\\w+', 'jet ?packs?', 'magnets?', 'police', 'obstacles?', 'lanes?', 'coins?'),
  towers: any('towers? (?:that|which|with)', 'archers?', 'cannons?', 'ice', 'fire', 'maze', 'heroes', 'upgrades?', 'plants?', 'traps?', 'turrets?'),
  blocks: any('creepers?', 'monsters?', 'night', 'craft\\w*', 'mine\\w*', 'castles?', 'diamonds?', 'tools?', 'survival', 'creative'),
  farm: any('fish\\w*', 'animals?', 'cows?', 'chickens?', 'crops?', 'market', 'tractors?', 'bees', 'wine', 'orchard', 'seasons?'),
  tycoon: any('workers?', 'machines?', 'customers?', 'upgrades?', 'staff', 'factory', 'bakery', 'restaurant', 'lemonade', 'pizza', 'min(?:e|ing)', 'hotel', 'cafe', 'zoo'),
  tactics: any('cover', 'grid', 'turns?', 'turn based', 'units?', 'spells?', 'classes', 'archers?', 'squad', 'chess', 'mechs?'),
  carball: any('boosts?', 'nitro', 'wrecks?', 'demolitions?', 'power ?ups?', 'fly\\w*', 'aerials?', 'gravity', 'walls?', 'trucks?', 'karts?', 'hockey', 'basket ?ball', 'pucks?', '(?:big|giant|huge|heavy) ball', 'strange ball', 'neon'),
  football: any('penalt(?:y|ies)', 'free kicks?', 'goal ?keeper', 'skills?', 'tricks?', 'no fouls', 'power ?ups?', 'robots?', 'animals?', 'headers?'),
  golf: any('wind ?mills?', 'ramps?', 'loops?', 'water', 'moving \\w+', 'portals?', 'jumps?', 'tricks?', 'sand'),
  puzzle: any('match ?(?:3|three)', 'gems?', 'candy', 'falling blocks', 'tiles?', 'words?', 'physics', 'pipes?', 'merge\\w*', 'sudoku', 'numbers', 'colou?rs?', 'swap\\w*', 'chains?'),
  party: any('obstacles?', 'balls?', 'slides?', 'hammers?', 'falling \\w+', 'doors?', 'spinning \\w+', 'slime', 'eliminat\\w+'),
  rhythm: any('drums?', 'guitar', 'piano', 'techno', 'k ?pop', 'rock', 'jazz', 'disco', 'arrows?', 'lanes?', 'dj', 'electronic', 'hip ?hop'),
  city: any('missions?', 'police', 'deliver\\w*', 'taxi', 'gangs?', 'heists?', 'jobs?', 'chases?', 'explore', 'free roam'),
  cards: any('decks?', 'creatures?', 'monsters?', 'spells?', 'summon\\w*', 'dragons?', 'energy', 'mana', 'heroes', 'poker', 'war'),
}

/** A kind of game from types.ts, or one that none of them is like. */
export type Kind = TemplateId | 'other'

export interface Reading {
  words: number
  /** What the description says already. */
  said: Set<Topic>
  cannot: Found[]
  /** It says that it is easy, and also that it is hard. */
  easyAndHard: boolean
  /** Something it wants and does not want, as it would stand in a sentence ("enemies"), and the wishes that want it. */
  both: { what: string; wishes: string[]; /** "a shooter": the kind of game that is nothing without it. */ needs?: string } | null
  /** Two numbers for one thing, or alone and with others. */
  others: { text: string; answers: [text: string, line: string][] } | null
}

const count = (low: string, re: RegExp) => new Set([...low.matchAll(re)].map((m) => m[0].trim().slice(0, 4))).size
const has = (low: string, re: RegExp) => count(low, re) > 0
const blank = (m: string) => ' '.repeat(m.length)
const PAID = any('(?:wins?|gets?|earns?|gan(?:a|an|e|en)|gewinn\\w*|bekomm\\w*|gagn\\w*|ganh\\w*) (?:\\w+ ){0,3}(?:coins?|tokens?|prizes?|monedas?|munzen|moedas?)')

/** A contest or an event with its time: "every 30 minutes the best 3". It is offered in step 3, and nothing the AI could build. */
const isTimed = (text: string) => { const { contests, events } = timedInPrompt(text); return contests.length + events.length > 0 }

const bare = (s: string) => evenly(writtenOut(s)).replace(/[^a-z0-9]+/g, ' ').trim()
/** Whether two texts are about the same words of a description. */
export function overlaps(a: string, b: string): boolean {
  const [x, y] = [bare(a), bare(b)], words = x.split(' ')
  return x.length > 0 && y.length > 0 && (x.includes(y) || y.includes(x) || words.some((_, i) => i + 4 <= words.length && ` ${y} `.includes(` ${words.slice(i, i + 4).join(' ')} `)))
}
const FILLS = new Set('a an the and but so then also ok please pls you they we i it is are be will get gets getting to for of my your their our this that with players player everyone everybody somebody someone'.split(' '))
/** Whether a wish asks for nothing beyond these words, only said a little longer. "The first player who beats the boss" asks for more than "beats the boss". */
export const saysNoMore = (wish: string, words: string[]) => { const known = new Set(words.flatMap((x) => bare(x).split(' '))), own = bare(wish).split(' ').filter(Boolean); return own.length > 0 && words.some((x) => overlaps(x, wish)) && own.every((w) => known.has(w) || FILLS.has(w)) }
/** Whether all of the first text stands in the second one. */
export const within = (a: string, b: string) => ` ${bare(b)} `.includes(` ${bare(a)} `)
/** A prize for the best without a time the site can read, like "best 3 split half the event pot" on a weekend. */
export const prizesLeft = (prompt: string) => wishesIn(prompt).filter((s) => has(evenly(s), FOR_BEST) && !isTimed(s) && !cannotIn(s, true).length)
/** Everything in it that says who earns coins and that nothing on the page offers yet. offered: the words that offers stand on. */
export function earningsLeft(prompt: string, offered: string[]): string[] {
  const whole = prompt.split(PARTS).map((s) => s?.trim() ?? ''), seen: string[] = []
  for (const s of [...wishesIn(prompt), ...whole]) if (has(evenly(s), EARNS) && !/(?<![a-z])(?:no|not|dont|never|nobody|nothing|without)(?![a-z])/.test(bare(s)) && !isTimed(s) && !noPayment(s) && ![...offered, ...seen].some((o) => overlaps(o, s)) && !cannotIn(s).some((f) => isMoney(f.id))) seen.push(s)
  return seen
}
/** Nobody shall earn anything. "Headshots pay 5 coins, the parrot is just for fun" is about the parrot. */
export function isForFun(prompt: string): boolean {
  if (!has(evenly(prompt), FOR_FUN)) return false
  const rest = wishesIn(prompt, Infinity).filter((w) => !has(evenly(w), FOR_FUN)).join('. ')
  return !earningsIn(rest, []).found.length
}

/** It says what players get coins for, with or without a number. */
const paysIn = (prompt: string, moments: Moment[], without: readonly Without[]) => { const book = readPrompt(prompt, moments, without); return book.said.some((s) => paysCoins(s.rule)) || book.open.length + book.unclear.length > 0 }

export function readDescription(prompt: string, kind: Kind, moments: Moment[], without: readonly Without[] = []): Reading {
  const cannot = cannotIn(prompt)
  const low = evenly(writtenOut(prompt))
  const words = (low.match(/[a-z0-9']+/g) ?? []).length
  const said = new Set<Topic>()
  const acts = count(low, ACTIONS)
  // Of a kind we do not know there is only a question for any game, and one thing they do is more than that would find out.
  if (acts > 1 || (acts > 0 && (kind === 'other' || has(low, SHAPE)))) said.add('play')
  // What only stands in a wish that cannot be done says nothing: "the winner gets the pot".
  const rest = cannot.reduce((s, f) => s.slice(0, f.at) + ' '.repeat(f.end - f.at) + s.slice(f.end), evenly(prompt))
  // "The best of the week win coins" says who earns, and not how a run ends.
  if (has(rest.replace(EARNS, blank).replace(PAID, blank), END)) said.add('end')
  if (has(low, PLACES) || SOMEWHERE.test(low)) said.add('place')
  if (kind !== 'other' && has(low, SPECIAL[kind])) said.add('must')
  if (has(low, MOOD)) said.add('mood')
  if (has(low, HARD)) said.add('hard')
  // Runs of half an hour do not fit into a round of ten minutes. The builder hears how long the rounds are, see contestsPart() in prompts.ts.
  if (has(low, LONG) || timedInPrompt(prompt).contests.some((c) => lengthOf(c) < UNITS.hour)) said.add('long')
  if (has(low, NEVER)) said.add('never')
  if (has(low, FOR_FUN) || has(rest, EARNS) || isTimed(rest) || paysIn(prompt, moments, without)) said.add('coins')
  return { words, said, cannot, easyAndHard: has(low, EASY) && has(low, TOUGH) && !has(low, IN_TURN), both: wantedAndNot(prompt) ?? withoutItsCore(prompt, kind), others: twoAnswers(prompt) }
}

// ---- Single wishes --------------------------------------------------------------------

/** Words in front of a wish that say nothing about the game. */
const HELLO = /^(?:(?:hi|hey|hello|hola|ola(?! de\b)|hallo|moin|servus|salut|bonjour|oi|buenas|yo(?= (?:make|give|build|can|i|quiero)\b))[\s,!.]+)+/i
const ASKING = /^(?:mach(?:e|t)? mir|ich (?:will|möchte)|haz(?:me)?|quiero|fais[- ]moi|je veux|faz(?:-me)?|quero|(?:(?:hi|hey|hello|ok|please|pls|so|and|but|also|then|y|et|und|e)[\s,]+)*(?:(?:can|could|would) (?:you|u) (?:please )?)?(?:(?:i(?:['’]d like| want| need| would like)|let['’]?s|we want)(?: you)?(?: to)? ?)?(?:(?:make|build|create|do|give|design|develop|have)(?: me| us)? )?(?=(?:an?|the|some|something|un|une|una|ein|eine|um|uma)\b))/i
const A_GAME = /^(?:an?|the|some) (?:3d |browser |fun |cool |new |simple |little |small )*(?:video ?)?games? (?:where|in which|with|about|that has|of)(?: an?)? (?=\S)/i
const POLITE = /[\s,]*(?<![\p{L}])(?:please|pls|plz|thanks|thx|porfa(?:vor)?|por favor|gracias|bitte|danke|svp|stp|s['’]il (?:te|vous) pla[iî]t|merci|obrigad[oa])(?![\p{L}])/giu
/** "With my friends would be cool" without the friends. */
const OPINION = /^(?:(?:that|this|it|das|eso|ce|ça)\s+)?(?:would|will|w[aä]h?re|ser[ií]a|serait|must|should)(?:\s+\S+){0,3}$/i
const EMPTY = new Set('a an the me us my your of like type kind style game games and or but with where that which is are it its in on for to make build create do want i we you he she they please just some something have has be can will would should also then so very really un una el la los las de del le les des et y und der die das ein eine o os as e um uma mach mir wer wenn gewinnt bekommt spiel mit quiero haz hazme juego donde quien gana que fais moi jeu ou celui qui gagne faz jogo quem ganha give wins win gets get takes winners winner who players player'.split(' '))
/** In front of a name that somebody plays, or plays against. Elsewhere a borrowed name is just left out. */
const SOMEBODY = /(?:^|\s)(?:vs\.?|versus|against|as|fights?|beats?|play(?:s|ing)?|kills?|chas(?:e|es|ing)|saves?)\s+$/i

/** "A shooter where 100 players fight each other in the streets": without the fight, "where" has nothing to say any more. */
const LEADS_IN = /(?<![\p{L}])(?:where|in which|who|that)(?:\s+(?:you|i|we|they|everybody|everyone|(?:the )?players?))?\s*$/iu
const SOMEWHERE_ELSE = /^\s*(?:in|on|at|inside|under|over|above|below|through|across|along|near|between|behind|around|during|with)(?![\p{L}])/iu
/** In front of a store or a console, where it only says to bring the game there. */
const PUT_IT_ON = /(^|[\s,;.!?])(?:(?:and|also|then|please|pls|plz|i (?:want|need|d like) (?:you )?to|can (?:you|u|we)|lets|let's|so)\s+)*(?:(?:put|release|publish|launch|bring|get|ship|upload|make|port|drop|have|sell)(?:ed|s|ing)?\s+(?:it|this|that|the game|my game)(?:\s+(?:out|up|available|work|run|playable))?(?:\s+(?:on|for|to|in|onto))?|for|on|to|in|onto)(?:\s+(?:the|an?|my|your))?\s*$/i

/** "There is a | after each round", "where the | and bases stay": the word in front lost the one it belongs to. */
const DANGLING = /(?:\b(?:where|there is|there are|and|with|by|in|on|of|for|that|which)\s+)*\b(?:the|a|an|my|your)(?=\s+(?:and|or|with|where|but|to|for|of|in|on|at|after|before|when)\b|\s*[,;.])/gi
/** "If you die you | lose all your coins": the first half says nothing without the second. */
const CONDITION = /^(?:and |but )?(?:if|when|whenever|once|as soon as|every time) /i
/** A line without what cannot be done and without borrowed names, or nothing when only filler is left. */
export function withoutHits(text: string, hits: Found[]): string {
  if (!hits.length) return text
  let out = ''
  let from = 0
  let last: Found | null = null
  for (const h of hits) {
    if (h.at < from) continue
    const between = text.slice(from, h.at)
    // "Pikachu runs slot machines": without both, what stands between them says nothing any more.
    const stranded = last?.id === 'brands' && h.id !== 'together' && h.id !== 'brands' && !/[,;.]/.test(between) && between.trim().split(/\s+/).length < 3
    // "Put it on the app store and on playstation": without the two of them nothing of it is left to say.
    const shop = last?.id === 'platform' && h.id === 'platform' && /^[\s,&/]*(?:and|or|y|und|et|e|o)?\s*$/i.test(between)
    out += stranded || shop ? ' ' : between
    if (h.id === 'platform') out = out.replace(PUT_IT_ON, '$1') + (/^ (?:games?|shooters?|racers?|runners?|puzzles?|adventures?|worlds?)(?![a-z])/i.test(text.slice(h.end)) ? /^(?:an?|the) /i.exec(text.slice(h.at, h.end))?.[0].trim() ?? '' : '')
    // "The pikachu is in a cave": without the name somebody still is.
    const does = h.id === 'brands' && /^\s+(?:is|are|was|has|have|can|must|will|\w+(?<!s)s)\b/i.test(text.slice(h.end)) && /(?:^|[\s.])(?:the|a|an)\s+$/i.test(out)
    if (does) out = out.replace(/(?:the|a|an)\s+$/i, '')
    if (does || h.id === 'people' || (h.id === 'brands' && SOMEBODY.test(out))) out += 'somebody'
    else if (SOMEWHERE_ELSE.test(text.slice(h.end))) out = out.replace(LEADS_IN, '')
    from = h.end + (h.id === 'platform' ? /^\s*(?:headsets?|glasses|goggles|stores?|consoles?|versions?|too|as well|also)(?![\p{L}\p{N}])/iu.exec(text.slice(h.end))?.[0].length ?? 0 : 0)
    last = h
  }
  out = (out + text.slice(from)).replace(/\b(?:like|as|similar to|based on|inspired by|in the style of)\b(?=\s*(?:$|[,.]|(?:game|type|style|and|but|with)\b))/gi, ' ')
    // What stood between two words is gone, and with it the reason for one of them: "with slot machines and roulette where".
    .replace(/\b(?:with|and|or|of|from|for)(?=\s+(?:and|or|with|where|but|to|for|of)\b)/gi, ' ').replace(/\b(?:with|and|or|of|from|for)(?=\s+(?:and|or|with|where|but|to|for|of|in|on|at|after|online)\b)/gi, ' ').replace(DANGLING, ' ').replace(/^\s*(?:style|type|like|clone)\b/i, ' ').replace(/^\s*(?:but|and|or)\s+/i, '').replace(/\s+/g, ' ').replace(/\s(?=[,;.])/g, '').replace(/,\s*(?=[,;.])/g, '').replace(/^[\s,;:.]+|[\s,;:]+$/g, '')
  for (let last = ''; last !== out;) { last = out; out = out.replace(/\s(?:and|or|but|with|where|who|that|for|against|from|of|to|a|an|the|some|real)$/i, '').replace(/\s(?:where|that|so) (?:you|they|players?|we|i|everybody|everyone)(?: can| could| will)?$/i, '').replace(/[\s,;:]+$/, '') }
  out = out.replace(/\s(?:that |which |it )?(?:looks?|looking|can be|could be|should be|with (?:graphics|textures|visuals))$/i, '')
  if (CONDITION.test(text) && !/,/.test(out) && hits.some((h) => h.id !== 'brands' && h.id !== 'people' && h.end > text.length - 4)) return ''
  return (evenly(out).match(/[a-z0-9']+/g) ?? []).some((w) => !EMPTY.has(w)) ? out : ''
}

const PARTS = /(?<=[^\s\d])[.!?;\n]+(?=\s|$)|\n+/
const LIST = /,\s+(?:and |but |also |then )?|\s+(?:and|but|also|plus|y|et|und)\s+(?=(?:(?:the|a|an|every|each|last|no|with|when|you|players?|it|there|they|my|your|if|whoever|after|el|la|un|una|der|die|das|le)\b))/i
/** What stands in front of a line in a list: "- ", "* ", "2) ". */
const BULLET = /^(?:[-–—*•·>#]+(?:\s+|(?=\p{L}))|\d{1,2}[.)]\s+)+/u
/** "How it plays:" announces something and wishes for nothing. */
const HEADING = /^\S+(?:\s+\S+){0,4}\s*:$/
const hasWords = (x: string | undefined) => /[\p{L}\p{N}]/u.test(x ?? '')
/** Nobody lists more than that. What comes after stays together as one part. */
const MOST_PARTS = 60

function sentencesIn(prompt: string): string[] {
  const all = prompt.split(PARTS).map((s) => s?.trim().replace(BULLET, '') ?? '').filter(hasWords)
  const some = all.filter((s) => !HEADING.test(s)), out = some.length ? some : all
  return out.length <= MOST_PARTS ? out : [...out.slice(0, MOST_PARTS - 1), out.slice(MOST_PARTS - 1).join('. ')]
}
/** The parts of one sentence, as they were written. Two words are not a wish of their own, they belong to the one in front: "with fog, rain and mud". */
function partsOf(sentence: string): string[] {
  const parts: [from: number, to: number][] = []
  const text = ([from, to]: [number, number]) => sentence.slice(from, to).trim()
  let at = 0
  for (const m of [...[...sentence.matchAll(new RegExp(LIST.source, 'gi'))].slice(0, MOST_PARTS - 1), null]) {
    const part: [number, number] = [at, m ? m.index : sentence.length]
    at = m ? m.index + m[0].length : at
    const p = text(part)
    if (!hasWords(p)) continue
    const last = parts.at(-1)
    const goesOn = p.split(/\s+/).length < 3 ? !/^(?:only|just|but)\b/i.test(p) : /^(?:with|about|who|which|like|from) /i.test(p) && !!last && !NO.test(text(last))
    if (last && goesOn && !NO.test(p) && !cannotIn(p).length) last[1] = part[1]
    else parts.push(part)
  }
  return parts.map(text)
}

/** "But only first time" says how often what stands before it happens. Alone it reads like a wish for something that is remembered from run to run. */
const HOW_OFTEN = /^(?:(?:but|and|only|just|thats|that['’]?s|its|it['’]?s|max|maximum|at most|up to|not more than|no more than)\s+)*(?:(?:for\s+)?(?:the\s+|their\s+|your\s+)?(?:very\s+)?first time|once|one time|twice|(?:\d{1,3}|two|three|five|ten)\s?(?:x|times?))(?:\s+(?:only|ever|max|in total|(?:a|an|per|each|every)\s+(?:hour|day|week|month|run|round|game|player|person|user|wallet|one)))*$/i
const withHowOften = (parts: string[]) => parts.reduce<string[]>((all, part) => (all.length && HOW_OFTEN.test(part.trim().replace(/[.!]+$/, '')) ? [...all.slice(0, -1), `${all.at(-1)}, ${part}`] : [...all, part]), [])

/** The description cut into single wishes: sentences, and their parts when there are few. Every word is in one of them. */
export function wishesIn(prompt: string, most = 40): string[] {
  const sentences = sentencesIn(prompt)
  const parts = sentences.flatMap((s) => withHowOften(partsOf(s)))
  const fit = parts.length <= most ? parts : sentences
  return fit.length <= most ? fit : [...fit.slice(0, most - 1), fit.slice(most - 1).join('. ')]
}

/** "Last one to survive" and what people mean by it. */
const KNOWN: [RegExp, string][] = [
  [/^(?:the )?last (?:one|man|player|person) (?:standing|to survive|alive|left)(?: wins?)?$/i, 'The last one standing wins'],
]
const quiet = (s: string) => (/\p{Lu}{4}/u.test(s) && s === s.toUpperCase() ? s.charAt(0) + s.slice(1).toLowerCase() : s)
const clean = (part: string) => { const asked = quiet(part).replace(HELLO, '').replace(ASKING, '').replace(POLITE, '').trim(); const rest = asked.replace(A_GAME, ''); const t = rest.split(/\s+/).length > 3 ? rest : asked; return KNOWN.find(([re]) => re.test(t))?.[1] ?? t }

/** "The winners get a part of the fee pot" without what they get. */
const WHO_ONLY = /^(?:and )?(?:the |each |every )?(?:winners?|winning (?:side|team|squad|duo|player)s?|(?:last|first|best) (?:one|side|team|squad|duo|player)s?)[\s.!]*$/i
/** The description without what cannot be done, as sentences. Whole sentences stay as they were written. without: wishes that stand somewhere else in the brief, so that a line can be changed without the text saying the opposite. */
export function sayAgain(prompt: string, without: string[] = []): string {
  const gone = new Set(without)
  return sentencesIn(oneConsole(prompt)).flatMap((s) => {
    const parts = partsOf(s)
    const some = parts.some((w) => gone.has(w) || (gone.size > 0 && endsWithout(w)))
    if (!some && !cannotIn(s).length) return [asSentence(clean(s))]
    const left = parts.filter((w) => !gone.has(w)).map((w) => (gone.size ? w.slice(0, endsWithout(w)?.at) : w)).map((w) => (cannotIn(w).length ? withoutHits(w, cannotIn(w)) : w))
    if (!cannotIn(s).length) return [asSentence(clean(left.join(', ')))]
    return left.map(clean).filter((w) => /\p{L}{4}|\s/u.test(w) && !OPINION.test(w)).map(asSentence)
  }).filter((s) => /[\p{L}\p{N}]{2}/u.test(s)).join(' ').split(/(?<=[.!?]) /).filter((s) => !WHO_ONLY.test(s)).join(' ')
}

/** Sentences that say what must be there, and what must not. */
const MUST = /(?<![\p{L}])(?:must|has to|have to|needs? to|needs?|always|make sure|important)(?![\p{L}])/iu
const NO = /^(?:and |but |with |please )?(?:(?:no|not any|nothing)(?! (?:one|body|limits?|idea|matter|way|end|escape|mercy|second|more than|fouls?)\b)|never (?:any|have|show|add|use|put)|without(?! \w+ing\b)|do(?: not|n['’]?t) (?:want|add|use|put|show|have)(?: any)?|sin|nada de|sans|pas de|ohne|keine?n?|sem)\s+(?=\S)/i
/** "A shooter without any weapons": the same at the end of a wish. */
const WITHOUT = /[\s,]+(?:without|with no|sin|sans|ohne|sem)\s+(?:any |all |an? |the )?(?!(?:limits?|end|mercy|pauses?|breaks?|rest|fear|delay|warning|you|me|him|her|it|them|parar|que|fin)\b)((?!\p{L}+(?:ing|er|ar|ir)(?![\p{L}]))\p{L}[\p{L}'’-]*(?:\s+(?:and|or|y|et|und|e|o|ou|oder)\s+\p{L}[\p{L}'’-]*)?)$/iu
function endsWithout(wish: string): { at: number; what: string } | null {
  const m = WITHOUT.exec(wish.replace(POLITE, blank).trimEnd())
  return m && !cannotIn(wish).length && !NO.test(wish) ? { at: m.index, what: m[1]! } : null
}
/** "No coins for second place" is about who earns, and nothing a build could leave out. */
const NOBODY_EARNS = /^(?:any )?(?:(?:free|extra) )?(?:coins?|tokens?|\$\w+|rewards?|prizes?|payouts?|money) (?:for|to|when|if|after|per)(?!\p{L})/iu
/** "No blood zombie shooter with 10 waves": without a comma the game itself comes right behind what must not be in it. */
const GAME_ITSELF = /\s+(?:(?:first[- ]person|zombie|car|kart|racing|sword|card|tower|endless|battle|jump\p{L}*|space|arcade|survival|puzzle|street|drift|football|soccer)\s+)?(?:shooters?|games?|fps|racers?|racing|runners?|platformers?|royale|defen[cs]e|puzzles?|parkour|football|soccer)(?![\p{L}'’])/iu
const JOINED = /(?<![\p{L}])(?:in|on|of|for|like|from|to|with|the|this|my|as|a|an|at|between|during|while)(?![\p{L}])/iu
/** What must not be in it, without the game that is spoken of behind it. null: it says nothing that could be left out. */
function notWanted(what: string): { line: string; more: boolean } | null {
  const m = GAME_ITSELF.exec(what), thing = m && !JOINED.test(what.slice(0, m.index)) ? what.slice(0, m.index).trim() : null
  const line = (thing ?? what).replace(/[\s,;:]+$/, '').replace(/\s+(?:needed|required|necessary)$/i, '')
  return /^(?:rules|internet|downloads?|sign ?ups?|registration)[.!]?$/i.test(line) ? null : { line, more: thing !== null }
}
export interface Lines { must: string[]; never: string[]; /** The wishes they stand in. */ from: string[] }
/** most: how many of each there is room for. What has no room stays in the text about the game. */
export function linesIn(prompt: string, most = Infinity): Lines {
  const must: string[] = [], never: string[] = [], from: string[] = []
  const add = (to: string[], line: string, w?: string) => { const text = asSentence(line); if (line.trim().length < 3) return; if (to.includes(text)) { if (w) from.push(w); return } if (to.length < most) { to.push(text); if (w) from.push(w) } }
  for (const w of wishesIn(prompt, Infinity)) {
    const clear = withoutHits(w, cannotIn(w)).replace(POLITE, '')
    // Who earns coins is a rule or a contest, and never something the AI has to build.
    if (!clear || cannotIn(w, true).some((f) => f.id === 'paying') || isTimed(w)) continue
    if (NO.test(clear)) { const what = clear.replace(NO, '').trim(); if (!cannotIn(what).length && !NOBODY_EARNS.test(what) && !/^(?:wait|sorry|actually|i mean|scratch that|just|but|or rather)(?!\p{L})/iu.test(what)) { const not = notWanted(what); if (not) add(never, not.line, not.more ? undefined : w) } } else if (MUST.test(clear)) add(must, clear.replace(ASKING, ''), w)
    else { const end = endsWithout(w); if (end) add(never, end.what) }
  }
  return { must, never, from }
}

const stems = (text: string) => (evenly(text).match(/[a-z]{3,}/g) ?? []).map((w) => w.replace(/(?:es|s)$/, ''))
/** The wishes that say easy and hard at once, and little else. */
export const levelWishes = (prompt: string) => wishesIn(prompt, Infinity).filter((w) => w.split(/\s+/).length < 9 && has(evenly(w), EASY) && has(evenly(w), TOUGH))

/** Wishes that say a time and a contest or an event together: "30 minutes after the launch, a race for an hour" is one, in two parts. A day of the calendar is a time as well. */
export const timedWishes = (prompt: string) => sentencesIn(prompt).filter((s) => isTimed(s) || isDatedEvent(s)).flatMap((s) => { const parts = partsOf(s), own = parts.filter((p) => isTimed(p) || isDatedEvent(p)); return own.length ? own : parts })
/** The same as a creator reads them: "30 minutes after the launch, a race for an hour" says it only as a whole. */
export const coinLines = (prompt: string, moments: Moment[] = []) => {
  const whole = sentencesIn(prompt).filter((s) => isTimed(s) && !partsOf(s).some(isTimed))
  const parts = new Set(whole.flatMap(partsOf))
  return [...coinWishes(prompt, moments).filter((w) => !parts.has(w)), ...whole]
}
/** The wishes that say who earns coins. */
export function coinWishes(prompt: string, moments: Moment[] = []): string[] {
  const timed = new Set(timedWishes(prompt)), { found, unclear } = earningsIn(prompt, moments), paid = [...found.map((f) => f.quote), ...unclear]
  // "Nobody gets coins for dying" is nothing that still has to be set.
  const denied = (w: string) => /^(?:(?:and|but|also|so) )?(?:nobody|no one|noone|nothing|never|no|u dont|you dont|you do not|players? (?:dont|do not)) /.test(bare(w)) && !paid.some((p) => overlaps(p, w))
  return wishesIn(prompt, Infinity).filter((w) => timed.has(w) || (has(evenly(w), EARNS) && !denied(w)) || has(evenly(w), FOR_BEST) || (/\d|coin|token|\$/i.test(w) && paid.some((p) => overlaps(p, w))) || (cannotIn(w, true).some((f) => f.id === 'paying') && !denied(w)))
}

/** "A shooter without weapons": it says no to what the game is made of. With a bow or paint something else is meant. */
function withoutItsCore(prompt: string, kind: Kind): Reading['both'] {
  if ((kind !== 'fps' && kind !== 'royale') || /(?<![a-z])(?:bows?|paint|water|snow ?balls?|magic|spells?|lasers?|cross ?bows?|camera|photos?|swords?|fists?|bare hands)(?![a-z])/i.test(prompt)) return null
  const what = linesIn(prompt).never.map((l) => l.replace(/\.$/, '').toLowerCase()).find((l) => /^(?:weapons?|guns?|shooting)$/.test(l))
  return what ? { what, wishes: [], needs: kind === 'fps' ? 'a shooter' : 'a battle royale' } : null
}

const COUNTS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }
/** "4 laps, one lap only" and "multiplayer but only single player". Any word that puts them in an order makes it one wish. */
function twoAnswers(prompt: string): Reading['others'] {
  const low = evenly(prompt)
  if (/(?<![a-z])(?:only|just) (?:for )?(?:one|1|a single|single) ?player|(?<![a-z])single ?player only/.test(low) && /(?<![a-z])(?:multi ?player|with (?:my |your )?friends|co ?op|pvp)(?![a-z])/.test(low) && !/(?<![a-z])(?:no|not|without|or|later|also|mode|modes|option\w*) (?:\w+ )?(?:multi|co ?op|pvp|with|single)|(?<![a-z])modes?(?![a-z])/.test(low)) {
    return { text: 'You want it for one player only, and you also write about other people.', answers: [['For one player', 'The game is for one player.'], ['With other people', '']] }
  }
  if (/(?<![a-z])(?:then|or|first|later|after|every|each|per|unlocks?|starts?|until|from|to|up|choose|between|bonus|new|next|modes?|than|not|last|no|day|coins?|points)(?![a-z])/.test(low)) return null
  for (const thing of ['lap', 'level', 'wave']) {
    // "10 levels, 3 levels are under water": those three are among the ten.
    if (new RegExp(`(?<![a-z])${thing}s? (?:are|is|have|has|take|takes|play|plays|where|under|of|in) `).test(low)) continue
    const said = new Map([...low.matchAll(new RegExp(`(?<![a-z0-9.])(\\d{1,4}|${Object.keys(COUNTS).join('|')}) (?:single |big |huge )?${thing}s?(?![a-z])`, 'g'))].map((m) => [COUNTS[m[1]!] ?? Number(m[1]), true]))
    const [a, b, more] = [...said.keys()].map((n) => `${n} ${thing}${n === 1 ? '' : 's'}`)
    if (a && b && !more) return { text: `You wrote ${a}, and also ${b}.`, answers: [[a, `There ${a.startsWith('1 ') ? 'is' : 'are'} ${a}.`], [b, `There ${b.startsWith('1 ') ? 'is' : 'are'} ${b}.`]] }
  }
  return null
}

/** What the description does not want and speaks about all the same, or null. "No enemies, and you kill as many enemies as you can." */
function wantedAndNot(prompt: string): Reading['both'] {
  const wants = (w: string) => (NO.test(w) ? [] : stems(w.slice(0, endsWithout(w)?.at).replace(/(?:no|not|never|without|sin|ohne|sans|sem|kein\w*)\s+(?:any\s+)?\p{L}+/giu, ' ')))
  const parts = wishesIn(prompt, Infinity)
  for (const line of linesIn(prompt).never) {
    const words = stems(line)
    const wishes = words.length === 1 ? parts.filter((w) => wants(w).includes(words[0]!)) : []
    if (wishes.length) return { what: line.replace(/\.$/, '').toLowerCase(), wishes }
  }
  return null
}
