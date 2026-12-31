import type { Entry } from './can'
import type { Lock } from './locks'

// What our realistic hunt cannot do yet: it has one autumn wood, one morning, one rifle, deer, wild boars, foxes, wolves and a brown bear, and one hunter.
// Read by can.ts and locks.ts like every other entry there, and found only when a game starts from the hunt. The same list for the builder stands in games/templates/hunt/TEMPLATE.md.

export type HuntCannot = 'hunt-sky' | 'hunt-land' | 'hunt-prey' | 'hunt-arms' | 'hunt-extras' | 'hunt-size' | 'hunt-rivals'

const only = { only: 'hunt', can: false } as const
const HUNT = '(?:hunt|hunts|hunting|hunter|hunters|stalk|stalks|stalking)', SHOT = '(?:hunt|hunts|hunting|shoot|shoots|shooting|stalk|stalks|stalking|track|tracks|tracking|chase|chases|chasing)'
const PLACES = '(?:deserts?|savannah?s?|jungles?|rain ?forests?|mountains?|alps|arctic|tundra|swamps?|marsh(?:es)?|islands?|cit(?:y|ies)|towns?|villages?|farms?|beach(?:es)?|canyons?|caves?|prairies?|outback|space|moon|mars|snow|ice|volcano(?:es)?|castles?)'
const BIG = '(?:[5-9]\\d|\\d{3,}|fifty|sixty|seventy|eighty|ninety|a hundred|hundreds of|a thousand|thousands of|millions of)'
const LONG = '(?:1[3-9]|[2-9]\\d|\\d{3,}|fifteen|twenty|thirty|forty|sixty|ninety)'
/** Animals that are not in this wood. */
const OTHERS = [
  '(?:polar|black|white|ice|panda|cave) bears?', 'griz{1,2}l(?:y|ies)', 'moose', 'elks?', 'reindeers?', 'caribous?', 'roe ?deers?', '(?:mountain )?lions?', 'tigers?', 'leopards?', 'panthers?', 'cougars?', 'pumas?', 'lynx(?:es)?', 'coyotes?', 'jackals?', 'hyenas?', 'elephants?', 'rhinos?', 'rhinoceros(?:es)?', 'hippos?', 'buffalos?', 'buffaloes', 'bisons?', 'zebras?', 'giraffes?', 'gazelles?', 'antelopes?', 'kangaroos?', 'monkeys?', 'gorillas?',
  'rabbits?', 'hares', '(?:a|the) hare', 'squirrels?', 'rac{1,2}oons?', 'badgers?', 'beavers?', 'mountain goats?', 'ibex(?:es)?', 'ducks', `duck(?= ${HUNT})`, 'geese', 'pheasants?', 'grouse', 'partridges?', 'quails?', 'wild turkeys?', 'turkeys', `turkey(?= ${HUNT})`, `${SHOT} (?:\\w+ ){0,2}birds?`, `bird(?= ${HUNT})`, 'crocodiles?', 'alligators?', 'snakes?', 'sharks?', 'whales?', 'fishing',
  'dinosaurs?', 't ?rex(?:es)?', 'raptors?', 'mammoths?', 'dragons?', 'unicorns?', 'monsters?', 'zombies?', 'aliens?', 'ghosts?', 'robots?', 'demons?', 'big ?foots?', 'yetis?', 'were ?wol(?:f|ves)', 'vampires?', 'goblins?',
]

export const HUNT_CANNOT: Record<HuntCannot, Entry> = {
  'hunt-sky': {
    ...only, what: 'another time of day, season or weather in this hunt: night, rain, snow, storms, winter, summer, a day that goes on',
    says: 'This wood is in autumn. The light can be a low morning sun, a clear day or a grey sky. Night, rain, snow and other seasons are not possible yet.',
    build: 'It stays autumn and dry. The light is one of the three of the param light.',
    words: [
      '(?:at|by) (?:night|midnight)', `night ?(?:time)? ?(?:${HUNT}|vision|time)`, 'in the (?:dark|moonlight)', 'moon ?light', 'full moon', '(?:(?:in|with|under|through) )?(?:(?:the|some|a|heavy|pouring|light|deep|fresh) )*(?:rain|snow|thunder ?storms?|storms?|blizzards?)', 'rain(?:y|ing)', 'snow(?:y|ing|fall)', 'stormy', '(?:in|during) (?:the )?(?:spring|summer|winter)', `(?:winter|summer|spring) (?:${HUNT}|forests?|woods?|landscapes?|mornings?|seasons?)`, '(?:four|all|different|changing) seasons', 'seasons (?:that )?change', 'day (?:and|to|or) night', 'day night cycles?', '(?:changing|dynamic|different|bad) weather',
      'nachts', 'bei (?:nacht|regen|schnee)', 'in der nacht', 'nacht ?jagd', 'im (?:regen|schnee|dunkeln|winter|sommer|fruhling)', 'de noche', '(?:en|por) la noche', '(?:(?:bajo|con|en) (?:la )?)?(?:lluvia|nieve|tormenta)', 'en (?:invierno|verano|primavera)', 'de nuit', 'la nuit', '(?:sous|dans) la (?:pluie|neige)', 'en (?:hiver|ete)', '(?:a|de) noite', '(?:(?:na|com|sob) (?:a )?)?(?:chuva|neve)', 'no (?:inverno|verao)',
    ],
  },
  'hunt-land': {
    ...only, what: 'another place for this hunt: a savanna, mountains, a jungle, a desert, an island, a bigger land, an open world, or more than one map',
    says: 'This hunt has one place: an old wood with clearings and long open rides. A savanna, mountains, a bigger land and more maps are not possible yet.',
    build: 'The wood, its trunks and its ground stay exactly where they are.',
    words: [
      `(?:in|into|through|across|around|over|on) (?:(?:the|a|an|some|big|huge|wild|frozen|snowy|high|african|small|lonely) )*${PLACES}`, `${PLACES} ${HUNT}`, 'savannah?s?', 'safaris?', 'africa(?:n)?', 'alaska(?:n)?', 'siberia(?:n)?', 'australia(?:n)?', 'rocky mountains',
      '(?:several|many|different|multiple|more|various|two|three|four|five|ten|[2-9]|\\d\\d+) (?:\\w+ )?(?:maps|regions|areas|biomes|places|lands|reserves|forests)', '(?:another|new|random|generated|own) (?:map|region|area|reserve)', 'open worlds?', '(?:huge|giant|massive|endless|infinite|gigantic) (?:open )?(?:maps?|worlds?|lands?|wilderness|areas?)', 'free roam(?:ing)?', 'procedural(?:ly)?(?: generated)?(?: \\w+)?',
      '(?:in|durch) (?:der|die|einer|eine) (?:wuste|stadt|savanne)', '(?:im|durch den) (?:dschungel|weltall)', 'in den bergen', 'afrika', '(?:en|por) (?:el|la|las|una|un) (?:desierto|ciudad|selva|sabana|montanas?)', 'dans (?:le|la|les|une|un) (?:desert|ville|jungle|savane|montagnes?)', '(?:n|pel)[ao]s? (?:deserto|cidade|selva|savana|montanhas?)',
    ],
  },
  'hunt-prey': {
    ...only, what: 'other animals than red deer, wild boars, foxes, wolves and brown bears in this hunt: moose, rabbits, birds, fish, lions, polar bears, dinosaurs, monsters',
    says: 'Red deer, wild boars, foxes, a pack of wolves and a brown bear live in this wood. Moose, birds and other animals are not possible yet.',
    build: 'Only the red deer, wild boars, foxes, wolves and brown bears that are there, bears are the dial bears, 0 to 2. No other animal and no monster.',
    words: [
      ...OTHERS, `${SHOT} (?:\\w+ ){0,2}(?:fish|fishes)`, '(?:\\d\\d+|dozens of|hundreds of|many|lots of|all) (?:different )?(?:species|kinds of animals|types of animals)', '(?:legendary|mythical|magic(?:al)?) (?:animals?|beasts?|creatures?|deers?|stags?)', 'big five',
      'eisbaren?', 'hasen', 'kaninchen', 'enten', 'elche?', 'rehe?', 'osos? polar(?:es)?', 'conejos?', 'liebres?', 'patos?', 'leones', 'alces?', 'lapins?', 'lievres?', 'canards?', 'orignaux', 'ursos? polar(?:es)?', 'coelhos?', 'lebres?', 'leoes',
    ],
  },
  'hunt-arms': {
    ...only, what: 'other weapons, tools and helpers in this hunt: bows, crossbows, traps, knives, shotguns, calls, bait, dogs, horses, cars, or rifles to choose, buy and upgrade',
    says: 'Every hunter here has the same rifle with a scope and goes on foot. Bows, traps, dogs, horses, cars and other rifles are not possible yet.',
    build: 'The rifle and its glass stay as they are, the same for everybody. No other weapon, no trap, no call, no dog, no horse and no vehicle.',
    words: [
      'bows? and arrows?', 'bow ?(?:hunts?|hunting|hunters?)', '(?:a|the|with|compound|long|recurve|wooden) bow(?! ?ties?)', 'bows', '(?:long|cross) ?bows?', 'arrows?(?! ?keys?)', 'archer(?:s|y)?', 'traps?', 'snares?', 'spears?', 'kni(?:fe|ves)', 'shot ?guns?', 'pistols?', 'revolvers?', '(?:machine|assault|laser) ?(?:guns?|rifles?)', 'grenades?', 'rockets?', 'explosives?',
      '(?:deer|animal|game|hunting|duck) (?:calls?|whistles?)', 'decoys?', 'baits?', 'dogs?', 'hounds?', 'falcons?', 'horses?', 'horse ?back', 'jeeps?', '(?:pick ?up )?trucks?', 'quads?', 'quad ?bikes?', 'atvs?', 'off ?roaders?', 'cars?', 'helicopters?', 'drones?', 'ghillie(?: suits?)?', 'camouflage(?: suits?)?',
      '(?:different|several|many|various|other|new|more|better|bigger) (?:kinds of |types of |hunting )?(?:weapons|guns|rifles|scopes|gear|equipment)', '(?:choose|pick|select|buy|unlock|upgrade|swap|switch|earn)(?:s|es|ing)? (?:\\w+ ){0,3}(?:weapons?|guns?|rifles?|scopes?|gear|equipment|bullets|ammo|cartridges)', '(?:weapon|gun|rifle|gear) (?:upgrades?|shops?|stores?)',
      'pfeil und bogen', 'bogen ?(?:jagd|schiessen)', 'mit (?:dem |einem )?bogen', 'armbrust', 'fallen stellen', 'hunden?', 'pferden?', 'arcos? y flechas?', 'con arco', 'ballestas?', 'trampas?', 'perros?', 'caballos?', 'a l ?\'?arc', 'arbaletes?', 'pieges?', 'chiens?', 'chevaux', 'arco e flecha', 'armadilhas?', 'caes', 'cavalos?',
    ],
  },
  'hunt-extras': {
    ...only, what: 'survival in this hunt: hunger, health, dying, animals that attack him by themselves or hunt him, cooking, crafting, taking the hide of anything but a grown deer, guts and torn off parts, selling hides, meat or fur, building a camp, trophies on a wall, skills to level up',
    says: 'Nothing kills the hunter. An angry boar, wolf or bear can knock him down after a warning. He can take the hide of a stag or a hind to the camp. Hunger, crafting, selling and levels are not possible.',
    build: 'No health, hunger, crafting, selling, guts or skills. Taking the hide of a stag or a hind instead of carrying all of it is there already, dial skinning 0 or 1; boars, foxes, wolves and young deer have none to take. Only a boar that was hit, one wolf of the pack after a shot at them or beside their food, or a bear he comes too near and does not step back from, turns on the hunter, always with a warning, and it never kills him: that is there already, dial attacks 0 or 1. No animal hunts him. Blood is the dial blood, 0 to 2, and nothing beyond it. Points come from points.js alone.',
    words: [
      '(?:animals?|deers?|stags?|boars?|foxes|fox|they|prey) (?:that |which |who )?(?:(?:can|will|may|also|sometimes) )*(?:attacks?(?! (?:\\w+ ){0,3}(?:deers?|stags?|hinds?|herds?|boars?|each other))|fights? back)', '(?:wolf|wolves|packs?|bears?) (?:that |which |who )?(?:(?:can|will|may|also|sometimes) )*attacks? (?:\\w+ ){0,3}(?:all the time|all at once|all together|by themselves|without (?:a )?(?:reason|warning)|everywhere|at night)',
      '(?:animals?|deers?|stags?|boars?|foxes|fox|wolf|wolves|packs?|bears?|they|prey) (?:that |which |who )?(?:(?:can|will|may|also|sometimes) )*(?:(?:hunts?|chases?|stalks?) (?:you|me|him|the (?:hunter|player))|kills? (?:you|the (?:hunter|player))|eats? (?:you|the (?:hunter|player)))', '(?:attacked|killed|eaten|chased|mauled) by (?:\\w+ ){0,2}(?:animals?|deers?|stags?|boars?|foxes|beasts?)', '(?:you|me|he|him|hunters?|players?) (?:(?:is|are|am|gets?|being|can|be) )*(?:killed|eaten|chased|hunted|mauled) by (?:\\w+ ){0,3}(?:wolf|wolves|bears?)', '(?:run|runs|running|escape|flee) from (?:\\w+ ){0,2}(?:wolf|wolves|bears?)', '(?:play|plays|playing) (?:as )?(?:a|the) (?:wolf|bear)', '(?:you|the hunter|the player|hunters|players) (?:(?:can|will|may) )?(?:dies?|starves?|bleeds?|freezes?)', 'health ?(?:bars?|points|packs?)', '(?:until|before) (?:you|the hunter|the player) dies?',
      'surviv(?:e|es|al|ing)', 'hunger', 'thirst', 'starv(?:e|ing|ation)', 'crafting', 'craft(?:s)? (?:\\w+ ){0,3}(?:gear|weapons?|clothes|coats?|tools?|arrows?|rifles?|camps?)', 'cook(?:s|ing)?', 'skin(?:s|ning)? (?:(?:the|your|an?|every|each) )?(?:\\w+ )?(?:boars?|foxes|fox|wolf|wolves)', '(?:boar|fox|wolf) (?:pelts?|furs?|skins?|hides?)', 'furs', '(?:sell|sells|selling) (?:\\w+ ){0,2}(?:furs?|meat|antlers|hides?|pelts?|skins?|animals?)', '(?:collect|collects) (?:\\w+ ){0,2}(?:fur|meat|antlers)', 'meat', '(?:sea|seas|rivers?|fountains?|pools?|buckets?) of blood', 'blood (?:everywhere|fountains?|baths?)', 'gore', 'gory', 'guts', 'entrails', 'intestines', 'butcher(?:s|ing)?',
      'trophy (?:rooms?|walls?|lodges?|houses?|hall)', '(?:trophies|heads|antlers) on (?:the|a|your|my) walls?', '(?:build|builds|building|upgrade|upgrades|upgrading) (?:\\w+ ){0,2}(?:camps?|cabins?|shelters?|lodges?|houses?|base)', 'skill (?:trees?|points)', 'level(?:s|ling|ing)? up', 'x ?p', 'perks?',
      'uberleben', 'kochen', 'supervivencia', 'sobrevivir', 'hambre', 'cocinar', 'survie', 'survivre', 'faim', 'cuisiner', 'sobrevivencia', 'sobreviver', 'fome', 'cozinhar',
    ],
  },
  'hunt-size': {
    ...only, what: 'fifty animals or more, more than six wolves, more than two bears, more than six tags, more than twenty cartridges, or a hunt of more than twelve minutes',
    says: 'A hunt has up to five herds, six wolves, two bears, six tags, twenty cartridges and twelve minutes. More than that is not possible yet.',
    build: 'Never more than five herds, six wolves, two bears, six tags, twenty cartridges or twelve minutes.',
    words: [
      `${BIG} (?:\\w+ ){0,2}(?:animals?|deers?|stags?|boars?|foxes|wolves|bears|herds?|hinds?)`, '(?:[3-9]|\\d\\d+|three|four|five|six|seven|eight|nine|ten|twelve|twenty|many|lots of|dozens of) (?:\\w+ )?bears', '(?:[7-9]|\\d\\d+|seven|eight|nine|ten|twelve|fifteen|twenty) (?:\\w+ )?wolves', '(?:[7-9]|\\d\\d+|seven|eight|nine|ten|twelve|fifteen|twenty|fifty) tags', '(?:2[1-9]|[3-9]\\d|\\d{3,}|thirty|forty|fifty|a hundred) (?:cartridges|bullets|rounds|shots)', '(?:unlimited|endless|infinite) (?:ammo|bullets|cartridges|shots|time|tags|animals|hunts?|hunting)', 'endless mode',
      `${LONG} minutes? (?:long )?(?:hunts?|runs?|games?)`, `(?:hunts?|runs?|games?) (?:\\w+ ){0,2}(?:of|for|takes?|lasts?|lasting|is|are) (?:\\w+ )?${LONG} minutes?`, '(?:an|one|two|half an) hours? (?:long )?(?:hunts?|runs?)', `(?:hunts?|runs?) (?:\\w+ ){0,2}(?:of|for|takes?|lasts?|lasting) (?:an|one|two|half an) hours?`,
      '(?:hunderte|tausende)(?: von)? (?:tiere|tieren|hirsche|hirschen)', '(?:cientos|miles) de (?:animales|ciervos|venados)', '(?:centaines|milliers) d(?:e |\')(?:animaux|cerfs)', '(?:centenas|milhares) de (?:animais|veados|cervos)',
    ],
  },
  'hunt-rivals': {
    ...only, what: 'other people in this wood run by the computer: rival hunters, poachers, rangers, enemies',
    says: 'The hunter is alone in this wood. Other hunters, poachers and enemies run by the computer are not possible yet.',
    build: 'Nobody else is in the wood. No other person, also none run by the computer.',
    words: [
      '(?:rival|enemy|computer|ai|bot|npc) hunters?', '(?:against|with|fight|fights|shoot|shoots|meet|meets|race|races) (?:\\w+ )?other hunters(?: run by (?:the|a) computer)?', 'poachers?', '(?:hunt|hunts|hunting|shoot|shoots|shooting|fight|fights|fighting) (?:\\w+ ){0,2}(?:enem(?:y|ies)|soldiers?|bandits?|criminals?|outlaws?)', 'gun ?fights?', 'wilderer', 'furtivos', 'cazadores furtivos', 'braconniers?', 'cacadores furtivos',
    ],
  },
}

/** Other games of ours can be played together, so the general sentence would not be true about this one. */
export const HUNT_ALONE = 'This hunt is for one player. Hunting with or against other people is not possible yet, but the best hunters of a day or a week can win coins.'
/** Nobody run by the computer can stand in for them here either. */
export const HUNT_TOGETHER: Pick<Lock, 'ask' | 'ways'> = { ask: 'Is a hunt alone fine for now?', ways: [['Yes, alone in a quiet wood', 'The player hunts alone in a quiet wood.']] }

const stops = 'game' as const
export const HUNT_LOCKS: Record<HuntCannot, Lock & { stops: 'game' }> = {
  'hunt-sky': { stops, why: 'Somebody who asks for a hunt in the snow gets another one.', ask: 'Which light is fine instead?', ways: [['A low morning sun', 'The hunt is on an autumn morning with a low sun.'], ['A clear day', 'The hunt is on a clear autumn day.'], ['A grey sky', 'The hunt is on an autumn day under a grey sky.']] },
  'hunt-land': { stops, why: 'Another place is what they want to see.', ask: 'Is one old autumn wood fine?', ways: [['Yes, an old autumn wood', 'The hunt is in an old autumn wood with clearings and long open rides.']] },
  'hunt-prey': { stops, why: 'The animal is the hunt. A hunt for moose is not one for deer.', ask: 'Which animals are fine instead?', ways: [['Deer, wild boars and wolves', 'Red deer, wild boars, a fox and a pack of wolves live in the wood.'], ['A brown bear', 'A brown bear lives in the wood, beside the red deer.'], ['Mostly wild boars', 'More wild boars than usual live in the wood, beside the red deer.'], ['Only red deer', 'Only red deer live in the wood.']] },
  'hunt-arms': { stops, why: 'A hunt with a bow, a dog or a car is another game than one on foot with a rifle.', ask: 'Is one rifle with a scope fine?', ways: [['Yes, on foot with one rifle', 'The hunter goes on foot and has one rifle with a scope.']] },
  'hunt-extras': { stops, why: 'A fight to stay alive is another game than a quiet hunt.', ask: 'Is a quiet hunt that nobody dies in fine?', ways: [['Yes, a quiet hunt', 'It is a quiet hunt, and nothing can kill the hunter.'], ['Yes, with boars that turn on him', 'A wild boar that was hit may turn on the hunter and knock him down.'], ['Yes, with wolves that turn on him', 'A wolf may turn on the hunter after a shot at the pack, and knock him down.'], ['Yes, with a bear that warns him', 'A brown bear warns the hunter who comes too near, and may knock him down.']] },
  'hunt-size': { stops, why: 'The size of a hunt is said to players.', ask: 'Which hunt is fine instead?', ways: [['A long one with many herds', 'A hunt takes twelve minutes, with five herds in the wood.'], ['The usual one', 'A hunt takes five minutes, with three herds in the wood.']] },
  'hunt-rivals': { stops, why: 'Whoever comes to beat other hunters finds nobody there.', ask: 'Is it fine to be alone in the wood?', ways: [['Yes, alone', 'The hunter is alone in the wood.']] },
}
