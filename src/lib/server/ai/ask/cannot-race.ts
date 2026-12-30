import type { Entry } from './can'
import type { Lock } from './locks'

// What our realistic races cannot do yet and other games can: each has one course, one evening, one car, boat, plane or bike and eight places.
// motorsport is the plain one, gunrace has guns on the cars, boatrace is out at sea, planerace above it, bikerace has motorbikes on the road of the cars. Read by can.ts and locks.ts like every other entry there, and
// found only when a game starts from the race that an entry names.

export type RaceCannot = 'race-sky' | 'race-road' | 'race-ride' | 'race-damage' | 'race-field' | 'race-arms' | 'race-tune' | 'armed-gun' | 'armed-out' | 'armed-extras' | 'boat-sky' | 'boat-sea' | 'boat-ride' | 'boat-field' | 'boat-extras' | 'boat-tune' | 'plane-sky' | 'plane-land' | 'plane-ride' | 'plane-field' | 'plane-extras' | 'plane-tune' | 'bike-ride' | 'bike-field' | 'bike-extras' | 'bike-tune'

const MANY = '(?:9|[1-9]\\d+|nine|ten|eleven|twelve|fifteen|sixteen|twenty|thirty|forty|fifty|a hundred|hundreds of)', LAPS = '(?:[6-9]|[1-9]\\d+|six|seven|eight|nine|ten|twelve|fifteen|twenty|fifty|endless)'
/** "The 10 fastest drivers win" is a contest. */
const DRIVERS = '(?:(?!best|fastest|quickest|top|first)\\w+ )?(?:cars?|racers?|drivers?|opponents?|rivals?|computers?)', NOT_BEST = '(?<!(?:best|top|first|fastest) )'
const OTHERS = '(?:boats?|speed ?boats?|ships?|planes?|air ?planes?|jets?|helicopters?|horses?|buses|vans?)', MOVES = '(?:rac(?:e|es|ing)|driv(?:e|es|ing)|rid(?:e|es|ing)|fl(?:y|ies|ying)|pilot(?:s|ing)?|steer(?:s|ing)?)'
const PLACES = '(?:deserts?|cit(?:y|ies)|towns?|jungles?|forests?|woods|rain ?forests?|mountains?|villages?|stadiums?|space|moon|mars|ice|snow|high ?ways?|motor ?ways?|downtown|arctic|antarctica|volcano(?:es)?|castles?|streets of \\w+)'

const can = false, plain = { only: 'motorsport', can } as const, armed = { only: 'gunrace', can } as const, both = { only: ['motorsport', 'gunrace'], can } as const, boat = { only: 'boatrace', can } as const, plane = { only: 'planerace', can } as const, bike = { only: 'bikerace', can } as const
/** Cars, armed cars and motorbikes have the same road and the same evening. */
const onRoad = { only: ['motorsport', 'gunrace', 'bikerace'], can } as const
const BIKES = '(?:(?!best|fastest|quickest|top|first)\\w+ )?(?:(?:motor|super)? ?bikes?|motor ?cycles?|racers?|riders?|drivers?|opponents?|rivals?|computers?)'
const BOATS = '(?:(?!best|fastest|quickest|top|first)\\w+ )?(?:boats?|racers?|skippers?|drivers?|opponents?|rivals?|computers?)'
const PLANES = '(?:(?!best|fastest|quickest|top|first)\\w+ )?(?:(?:air ?)?planes?|racers?|pilots?|opponents?|rivals?|computers?)'
export const RACE_CANNOT: Record<RaceCannot, Entry> = {
  'race-sky': {
    ...onRoad, what: 'another time of day or other weather in this race: night, morning, rain, snow, fog',
    says: 'This race is at dusk under a clear sky. Night, rain and other weather are not possible yet.',
    build: 'The light of the race stays: dusk, a clear sky, a dry road.',
    words: [
      '(?:at|by) (?:night|sunrise|dawn|noon|midday)', 'night ?(?:time )?(?:rac(?:e|es|ing)|driv(?:e|es|ing)|roads?|tracks?|time)', 'in the (?:dark|morning|moonlight)', '(?:(?:in|with|under|through) )?(?:(?:the|some|a|heavy|pouring|light) )*(?:rain|snow|fog|thunder ?storms?|storms?|blizzards?)', 'rain(?:y|ing)', 'snow(?:y|ing|fall)', 'stormy', 'foggy', '(?:wet|icy) (?:roads?|tracks?|asphalt|tarmac)', 'day (?:and|to|or) night', 'day night cycles?', '(?:changing|dynamic|different|bad) weather', 'time of day',
      'nachts', 'bei (?:nacht|regen|schnee|nebel)', 'in der nacht', 'im (?:regen|schnee|nebel|dunkeln)', 'nachtrennen', 'de noche', '(?:en|por) la noche', '(?:(?:bajo|con|en) (?:la )?)?(?:lluvia|nieve|niebla)', 'de nuit', 'la nuit', '(?:sous|dans) la (?:pluie|neige)', '(?:a|de) noite', '(?:(?:na|com|sob) (?:a )?)?chuva',
    ],
  },
  'race-road': {
    ...onRoad, what: 'another road, track, circuit or place for this race, or more than one',
    says: 'This race has one road: 6.4 kilometres along a coast, with a bridge and a tunnel. Other tracks and places are not possible yet.',
    build: 'The road and its land stay exactly as they are.',
    words: [
      `(?:in|into|through|across|around|over|on|along) (?:(?:the|a|an|some|big|huge|modern|old|snowy|dark|busy) )*${PLACES}`, `${PLACES.replace('ice|snow|', '')} (?:rac(?:e|es|ing)|tracks?|circuits?|roads?)`,
      'monaco', 'monte carlo', 'nurburgring', 'nordschleife', 'le mans', 'silverstone', 'monza', 'suzuka', 'daytona', 'indianapolis', 'spa francorchamps', 'tokyo', 'new york', 'paris', 'london', 'dubai', 'las vegas', 'miami', 'los angeles', 'berlin', 'route 66',
      '(?:several|many|different|multiple|more|various|two|three|four|five|ten|[2-9]|\\d\\d+) (?:\\w+ )?(?:tracks|maps|circuits|courses|roads)', '(?:another|new|random|generated|own) (?:track|map|circuit|course)', 'oval(?: tracks?)?', 'drag (?:strips?|rac(?:e|es|ing))', 'off ?road', 'rally(?:e|es)?', 'dirt (?:roads?|tracks?)', 'open world',
      '(?:in|durch) (?:der|die|einer|eine) (?:wuste|stadt|innenstadt)', '(?:im|durch den) (?:wald|dschungel|weltall)', 'in den bergen', 'auf dem mond', '(?:en|por) (?:el|la|una|un) (?:desierto|ciudad|selva|bosque|espacio|luna|montana)', 'dans (?:le|la|une|un) (?:desert|ville|foret|jungle|montagne)', 'en ville', '(?:n|pel)[ao] (?:deserto|cidade|floresta|selva|espaco|lua|montanha)',
    ],
  },
  'race-ride': {
    ...both, what: 'other vehicles in this race: motorbikes, boats, planes, trucks, karts, open wheel cars',
    says: 'Everybody in this race drives the same fast car. Motorbikes, boats, planes, trucks and karts are not possible yet.',
    build: 'Everybody drives the car that is there. No other vehicle.',
    words: [
      '(?:motor|dirt|super|sports?) ?(?:bikes?|cycles?)', '(?:motor)?bikes?', 'bicycles?', '(?:monster |pick ?up )?trucks?', '(?:go ?)?karts?', 'jet ?skis?', 'hover ?(?:cars?|bikes?|crafts?)', 'tractors?', 'scooters?', '(?:formula (?:1|one)|f1|open wheel)(?: cars?)?', `${MOVES} (?:(?:the|a|an|in|with|on|fast|small|big|old) )*${OTHERS}`, `${OTHERS} (?:rac(?:e|es|ing))`,
      'motorr(?:ad|ader|aeder)', 'lkws?', 'lastwagen', '(?:boots|flugzeug)rennen', 'motos?', 'motocicletas?', 'motocyclettes?', 'camion(?:es|s)?', 'caminh(?:ao|oes)', 'carreras? de (?:barcos|lanchas|aviones)', 'courses? de (?:bateaux|avions)', 'corridas? de (?:barcos|lanchas|avioes)',
    ],
  },
  'boat-sky': {
    ...boat, what: 'another time of day or other weather in this boat race: night, morning, rain, snow, fog, a storm',
    says: 'This race is at dusk under a clear sky. Night, rain and storms are not possible yet, but the waves can be calm or rough.',
    build: 'The light of the race stays: dusk and a clear sky. Rough water comes from the param waves.',
    words: [
      '(?:at|by) (?:night|sunrise|dawn|noon|midday)', 'night ?(?:time )?(?:rac(?:e|es|ing)|driv(?:e|es|ing)|time)', 'in the (?:dark|morning|moonlight)', '(?:(?:in|with|under|through) )?(?:(?:the|some|a|heavy|pouring|light) )*(?:rain|snow|fog|thunder ?storms?|storms?|blizzards?|hurricanes?)', 'rain(?:y|ing)', 'snow(?:y|ing|fall)', 'foggy', 'day (?:and|to|or) night', 'day night cycles?', '(?:changing|dynamic|different|bad) weather', 'time of day',
      'nachts', 'bei (?:nacht|regen|schnee|nebel)', 'in der nacht', 'im (?:regen|schnee|nebel|dunkeln|sturm)', 'de noche', '(?:en|por) la noche', '(?:(?:bajo|con|en) (?:la )?)?(?:lluvia|nieve|niebla|tormenta)', 'de nuit', 'la nuit', '(?:sous|dans) la (?:pluie|neige)', '(?:a|de) noite', '(?:(?:na|com|sob) (?:a )?)?chuva',
    ],
  },
  'boat-sea': {
    ...boat, what: 'another course, sea, river, lake, canal or place for this boat race, or more than one',
    says: 'This race has one course: 3.1 kilometres around buoys in a bay below high cliffs. Rivers, canals and other places are not possible yet.',
    build: 'The bay, its rocks and the buoys stay exactly where they are.',
    words: [
      '(?:in|into|through|across|around|over|on|along|down|up) (?:(?:the|a|an|some|big|wild|narrow|frozen) )*(?:rivers?|canals?|lakes?|swamps?|jungles?|cit(?:y|ies)|space|rapids?|icebergs?|arctic)', '(?:river|canal|lake|swamp|jungle|city) (?:rac(?:e|es|ing)|tracks?|courses?)', 'venice', 'amsterdam', 'monaco', 'miami', 'dubai', 'amazon', 'mississippi', 'thames', 'caribbean', 'waterfalls?', 'jumping ramps?',
      '(?:several|many|different|multiple|more|various|two|three|four|five|ten|[2-9]|\\d\\d+) (?:\\w+ )?(?:tracks|maps|circuits|courses|places|islands)', '(?:another|new|random|generated|own) (?:track|map|circuit|course)', 'open (?:world|sea exploration)', 'free roam(?:ing)?',
      '(?:auf|in) (?:dem|der|einem|einer) (?:fluss|see|kanal)', '(?:en|por) (?:el|un) (?:rio|lago|canal)', 'sur (?:le|la|un|une) (?:lac|fleuve|riviere|canal)', '(?:n|pel)o (?:rio|lago|canal)',
    ],
  },
  'boat-ride': {
    ...boat, what: 'other vehicles in this boat race: jet skis, sailing boats, rowing boats, ships, cars, planes, submarines',
    says: 'Everybody in this race drives the same power boat. Jet skis, sailing boats, cars and planes are not possible here.',
    build: 'Everybody drives the power boat that is there. No other vehicle.',
    words: [
      'jet ?skis?', 'water ?(?:scooters?|bikes?)', 'sail(?:ing|s)?(?: ?(?:boats?|ships?|yachts?))?', 'sail ?boats?', 'row(?:ing)? ?boats?', 'rowing', 'canoes?', 'kayaks?', 'rafts?', 'catamarans?', 'hover ?crafts?', 'hydro ?foils?', 'submarines?', 'war ?ships?', 'pirate ships?', 'cruise ships?', 'dragon boats?', '(?:cars?|motor ?bikes?|planes?|helicopters?) (?:too|as well|and boats?)', '(?:cars?|motor ?bikes?|planes?|helicopters?) (?:rac(?:e|es|ing))',
      'segel(?:boot|boote|schiff|schiffe|n)', 'ruderboote?', 'motos? de agua', 'veleros?', 'voiliers?', 'veleiros?',
    ],
  },
  'boat-field': {
    ...boat, what: 'more than eight boats or more than six laps in this race',
    says: 'A race has up to eight boats and up to six laps.',
    build: 'Never more than eight boats or six laps.',
    words: [
      `${NOT_BEST}${MANY} ${BOATS}`, `rac(?:e|es|ing) (?:\\w+ ){0,3}(?:of|with|over|has|have|for|in) ${LAPS.replace('[6-9]', '[7-9]').replace('six|', '')} laps?`, `${LAPS.replace('[6-9]', '[7-9]').replace('six|', '')} laps? (?:long )?(?:\\w+ )?rac(?:e|es|ing)`, '24 (?:hours?|h) rac(?:e|es|ing)',
      '(?:9|[1-9]\\d+|zehn|zwolf|zwanzig|dreissig) (?:boote|fahrer|gegner)', '(?:9|[1-9]\\d+|diez|doce|veinte|treinta) (?:barcos|lanchas|pilotos|rivales)', '(?:9|[1-9]\\d+|dix|douze|vingt|trente) (?:bateaux|pilotes|adversaires)', '(?:9|[1-9]\\d+|dez|doze|vinte|trinta) (?:barcos|lanchas|pilotos|adversarios)',
    ],
  },
  'boat-extras': {
    ...boat, what: 'weapons, nitro, boosts, things to pick up, points for tricks or jumps, sinking, damage, fuel or pit stops in this boat race',
    says: 'Only the driving decides this race. Weapons, nitro, things to pick up, sinking boats, fuel and points for tricks are not possible.',
    build: 'No weapons, no nitro, nothing to pick up, nobody sinks and no fuel. Points come from points.js alone.',
    words: [
      'nitro\\w*', 'turbo boosts?', '(?:speed )?boost(?:ers?| pads?| buttons?)', 'speed boosts?', 'weapons?', '(?:machine )?guns?', 'cannons?', 'missiles?', 'rockets?', 'torpedo(?:es)?', '(?:sea |water )?mines(?! (?:is|are)(?![a-z]))', 'shoot(?:s|ing)?(?! stars?)', 'power ?ups?', '(?:ammo |health )?pick ?ups?', 'gadgets?', 'stunts?', '(?:tricks?|flips?|loopings?)', 'ramps?', '(?:points?|scores?) for (?:\\w+ )?(?:jumps?|jumping|drift(?:s|ing)?)',
      '(?:(?:realistic|crash|boat|full|heavy) )*damages?', 'wreck(?:s|ed|ing)', 'explosions?', '(?:boats? )?(?:(?:can|will) )?(?:sink|sinks|sinking|capsize|capsizes)', 'pit ?stops?', '(?:running out of |low on )?fuel(?: (?:tanks?|consumption|use))?', 'refuel\\w*', 'waffen', 'raketen', 'schiessen', 'armas?', 'disparar', 'misiles', 'armes?', 'tirer', 'atirar', 'schaden', 'danos', 'degats',
    ],
  },
  'boat-tune': {
    ...boat, what: 'tuning, upgrades that make a boat faster, other boat models, a garage in this race',
    says: 'Every boat in this race drives the same, so nobody can buy or tune a faster one. Colours and logos can be your own.',
    build: 'No tuning, no upgrades and no second boat model. Nothing may change how a boat drives for one player only.',
    words: [
      'tuning(?: shops?)?', 'tun(?:e|es) (?:(?:your|the|my|their|his|a|own) )*(?:boats?|engines?)', 'upgrad(?:e|es|ing|able) (?:\\w+ ){0,3}(?:boats?|engines?|speed|parts)', '(?:boat|engine|speed|performance) (?:upgrades?|parts)', 'garages?', 'unlock(?:s|ing)? (?:\\w+ ){0,2}boats?(?! (?:colou?rs?|paints?|numbers?|liver(?:y|ies)|skins?))', '(?:buy|collect|choose|pick|select)(?:s|ing)? (?:\\w+ ){0,3}boats?(?! (?:colou?rs?|paints?|numbers?|liver(?:y|ies)|skins?))', '(?:different|several|many|various|other) (?:(?:kinds|types) of )?(?:boat models|boat classes|types of boats|boats to (?:choose|pick|drive))',
      'boote? (?:aufrusten|kaufen|freischalten)', '(?:mejorar|comprar) (?:(?:el|los|un|tu|su|la|las|una) )?(?:barcos?|lanchas?)', '(?:ameliorer|acheter) (?:(?:le|son|des|un) )?bateaux?', '(?:melhorar|comprar) (?:(?:o|os|um|a) )?(?:barcos?|lanchas?)',
    ],
  },
  'plane-sky': {
    ...plane, what: 'another time of day or other weather in this plane race: night, morning, rain, snow, fog, a storm',
    says: 'This race is at dusk under a clear sky. Night, rain and storms are not possible yet, but the air can be calm or rough.',
    build: 'The light of the race stays: dusk and a clear sky. Rough air comes from the param gusts.',
    words: [
      '(?:at|by) (?:night|sunrise|dawn|noon|midday)', 'night ?(?:time )?(?:rac(?:e|es|ing)|driv(?:e|es|ing)|time)', 'in the (?:dark|morning|moonlight)', '(?:(?:in|with|under|through) )?(?:(?:the|some|a|heavy|pouring|light) )*(?:rain|snow|fog|thunder ?storms?|storms?|blizzards?|hurricanes?)', 'rain(?:y|ing)', 'snow(?:y|ing|fall)', 'foggy', 'day (?:and|to|or) night', 'day night cycles?', '(?:changing|dynamic|different|bad) weather', 'time of day',
      'nachts', 'bei (?:nacht|regen|schnee|nebel)', 'in der nacht', 'im (?:regen|schnee|nebel|dunkeln|sturm)', 'de noche', '(?:en|por) la noche', '(?:(?:bajo|con|en) (?:la )?)?(?:lluvia|nieve|niebla|tormenta)', 'de nuit', 'la nuit', '(?:sous|dans) la (?:pluie|neige)', '(?:a|de) noite', '(?:(?:na|com|sob) (?:a )?)?chuva',
    ],
  },
  'plane-land': {
    ...plane, what: 'another course, city, desert, canyon, island or place for this plane race, or more than one',
    says: 'This race has one course: 6.5 kilometres through eighteen gates along a mountain coast. Cities, canyons and other places are not possible yet.',
    build: 'The coast, its mountains and the gates stay exactly where they are.',
    words: [
      '(?:in|into|through|across|around|over|on|along|down|up|above|between) (?:(?:the|a|an|some|big|wild|narrow|frozen|tall) )*(?:cit(?:y|ies)|sky ?scrapers?|deserts?|canyons?|jungles?|space|arctic|volcano(?:es)?|towns?|rivers?|lakes?|castles?|stadiums?)', '(?:city|desert|canyon|jungle|river|arctic) (?:rac(?:e|es|ing)|tracks?|courses?)', 'new york', 'tokyo', 'dubai', 'paris', 'london', 'las vegas', 'grand canyon', 'alps', 'himalayas?', 'air ?ports?',
      '(?:several|many|different|multiple|more|various|two|three|four|five|ten|[2-9]|\\d\\d+) (?:\\w+ )?(?:tracks|maps|circuits|courses|places|islands)', '(?:another|new|random|generated|own) (?:track|map|circuit|course)', 'open world',
      '(?:uber|durch) (?:die|eine|der|einer) (?:stadt|wuste)', '(?:en|por|sobre) (?:la|una) (?:ciudad|selva)', '(?:sur|dans) (?:la|une) ville', '(?:n|pel)a cidade',
    ],
  },
  'plane-ride': {
    ...plane, what: 'other aircraft in this plane race: jets, helicopters, airliners, gliders, drones, dragons, birds, spaceships, or cars and boats',
    says: 'Everybody in this race flies the same propeller plane. Jets, helicopters, gliders and cars are not possible here.',
    build: 'Everybody flies the race plane that is there. No other aircraft and no vehicle on the ground.',
    words: [
      '(?:fighter |private )?jets?(?! streams?)', 'helicopters?', 'choppers?', 'air ?liners?', 'passenger planes?', 'boeings?', 'airbus', 'gliders?', 'hang ?gliders?', 'wing ?suits?', 'drones?', 'dragons?', 'space ?ships?', 'biplanes?', 'sea ?planes?', 'paper planes?', 'air ?ships?', '(?:hot air )?balloon rac(?:e|es|ing)', 'jet ?packs?', 'parachutes?', '(?:cars?|motor ?bikes?|boats?) (?:too|as well|and planes?)', '(?:cars?|motor ?bikes?|boats?) (?:rac(?:e|es|ing))',
      'hubschrauber', 'helicopteros?', 'helicopteres?', 'segelflugzeuge?', 'drachen', 'planeadores?', 'planeurs?',
    ],
  },
  'plane-field': {
    ...plane, what: 'more than eight planes or more than six laps in this race',
    says: 'A race has up to eight planes and up to six laps.',
    build: 'Never more than eight planes or six laps.',
    words: [
      `${NOT_BEST}${MANY} ${PLANES}`, `rac(?:e|es|ing) (?:\\w+ ){0,3}(?:of|with|over|has|have|for|in) ${LAPS.replace('[6-9]', '[7-9]').replace('six|', '')} laps?`, `${LAPS.replace('[6-9]', '[7-9]').replace('six|', '')} laps? (?:long )?(?:\\w+ )?rac(?:e|es|ing)`,
      '(?:9|[1-9]\\d+|zehn|zwolf|zwanzig|dreissig) (?:flugzeuge|piloten|gegner)', '(?:9|[1-9]\\d+|diez|doce|veinte|treinta) (?:aviones|pilotos|rivales)', '(?:9|[1-9]\\d+|dix|douze|vingt|trente) (?:avions|pilotes|adversaires)', '(?:9|[1-9]\\d+|dez|doze|vinte|trinta) (?:avioes|pilotos|adversarios)',
    ],
  },
  'plane-extras': {
    ...plane, what: 'weapons, dogfights, nitro, boosts, things to pick up, points for tricks, damage, fuel, landing or missions in this plane race',
    says: 'Only the flying decides this race. Weapons, nitro, things to pick up, fuel, landing and points for tricks are not possible. A roll is there, but only for fun.',
    build: 'No weapons, no nitro, nothing to pick up, no damage, no landing and no fuel. Points come from points.js alone, and free flight pays nothing.',
    words: [
      'nitro\\w*', 'turbo boosts?', '(?:speed )?boost(?:ers?| pads?| buttons?)', 'speed boosts?', 'weapons?', '(?:machine )?guns?', 'cannons?', 'missiles?', 'rockets?', 'bomb(?:s|ing|ers?)?', 'dog ?fights?', 'dog ?fighting', 'shoot(?:s|ing)?(?! stars?)', 'power ?ups?', '(?:ammo |health )?pick ?ups?', '(?:points?|scores?) for (?:\\w+ )?(?:tricks?|rolls?|loops?|loopings?|stunts?)', 'land(?:s|ing)? (?:the |a |your |my |on )+(?:planes?|run ?ways?|carriers?)', 'cargo', 'passengers?', 'rescue missions?', 'missions?',
      '(?:(?:realistic|crash|plane|full|heavy) )*damages?', 'wreck(?:s|ed|ing)', 'explosions?', 'pit ?stops?', '(?:running out of |low on )?fuel(?: (?:tanks?|consumption|use))?', 'refuel\\w*', 'waffen', 'raketen', 'schiessen', 'armas?', 'disparar', 'misiles', 'armes?', 'tirer', 'atirar', 'schaden', 'danos', 'degats',
    ],
  },
  'plane-tune': {
    ...plane, what: 'tuning, upgrades that make a plane faster, other plane models, a hangar in this race',
    says: 'Every plane in this race flies the same, so nobody can buy or tune a faster one. Colours and logos can be your own.',
    build: 'No tuning, no upgrades and no second plane model. Nothing may change how a plane flies for one player only.',
    words: [
      'tuning(?: shops?)?', 'tun(?:e|es) (?:(?:your|the|my|their|his|a|own) )*(?:planes?|engines?)', 'upgrad(?:e|es|ing|able) (?:\\w+ ){0,3}(?:planes?|engines?|speed|parts)', '(?:plane|engine|speed|performance) (?:upgrades?|parts)', 'hangars?', 'unlock(?:s|ing)? (?:\\w+ ){0,2}planes?(?! (?:colou?rs?|paints?|numbers?|liver(?:y|ies)|skins?))', '(?:buy|collect|choose|pick|select)(?:s|ing)? (?:\\w+ ){0,3}planes?(?! (?:colou?rs?|paints?|numbers?|liver(?:y|ies)|skins?))', '(?:different|several|many|various|other) (?:(?:kinds|types) of )?(?:plane models|plane classes|types of planes|planes to (?:choose|pick|fly))',
      'flugzeuge? (?:aufrusten|kaufen|freischalten)', '(?:mejorar|comprar) (?:(?:el|los|un|tu|su|la|las|una) )?(?:aviones?|avion)', '(?:ameliorer|acheter) (?:(?:le|son|des|un) )?avions?', '(?:melhorar|comprar) (?:(?:o|os|um|a) )?(?:aviao|avioes)',
    ],
  },
  'bike-ride': {
    ...bike, what: 'other vehicles in this motorbike race: dirt bikes, bicycles, scooters, quads, cars, boats, planes, two people on one bike',
    says: 'Everybody in this race rides the same fast road bike. Dirt bikes, scooters, cars and planes are not possible here.',
    build: 'Everybody rides the bike that is there, alone on it. No other vehicle.',
    words: [
      'dirt ?bikes?', 'moto ?cross', 'enduros?', 'off ?road', 'bicycles?', 'mountain ?bikes?', 'bmx', 'e ?bikes?', 'scooters?', 'mopeds?', 'quad(?: ?bikes?|s)?', 'side ?cars?', 'choppers?', 'tri ?(?:kes|cycles?)', 'hover ?bikes?', 'jet ?skis?', '(?:cars?|trucks?|boats?|planes?|helicopters?|horses?) (?:too|as well|and (?:motor)?bikes?)', '(?:motor)?bikes? (?:and|against|versus|vs) (?:cars?|trucks?|boats?|planes?)', '(?:cars?|trucks?|karts?|boats?|planes?) (?:rac(?:e|es|ing))', 'police (?:chases?|cars?)', 'traffic', 'two (?:people|players|riders) on (?:one|a) (?:motor)?bike',
      'fahrrad(?:er)?', 'mofas?', 'motorroller', 'bicicletas?', 'velos?', 'ciclomotor(?:es)?',
    ],
  },
  'bike-field': {
    ...bike, what: 'more than eight motorbikes or more than five laps in this race',
    says: 'A race has up to eight bikes and up to five laps.',
    build: 'Never more than eight bikes or five laps.',
    words: [
      `${NOT_BEST}${MANY} ${BIKES}`, `rac(?:e|es|ing) (?:\\w+ ){0,3}(?:of|with|over|has|have|for|in) ${LAPS} laps?`, `${LAPS} laps? (?:long )?(?:\\w+ )?rac(?:e|es|ing)`, `${LAPS} laps? long`, '24 (?:hours?|h) rac(?:e|es|ing)',
      '(?:9|[1-9]\\d+|zehn|zwolf|zwanzig|dreissig) (?:motorr(?:ader|aeder)|fahrer|gegner)', '(?:9|[1-9]\\d+|diez|doce|veinte|treinta) (?:motos|pilotos|rivales)', '(?:9|[1-9]\\d+|dix|douze|vingt|trente) (?:motos|pilotes|adversaires)', '(?:9|[1-9]\\d+|dez|doze|vinte|trinta) (?:motos|pilotos|adversarios)',
    ],
  },
  'bike-extras': {
    ...bike, what: 'weapons, kicking rivals, nitro, boosts, things to pick up, points for wheelies or tricks, damage, injuries, fuel or pit stops in this motorbike race',
    says: 'Only the riding decides this race. Weapons, kicks, nitro, things to pick up, damage, fuel and points for wheelies or tricks are not possible.',
    build: 'No weapons, no kicks, no nitro, nothing to pick up, no damage, no injuries and no fuel. Whoever falls is back on the road after a moment. Points come from points.js alone.',
    words: [
      'nitro\\w*', 'turbo boosts?', '(?:speed )?boost(?:ers?| pads?| buttons?)', 'speed boosts?', 'weapons?', '(?:machine )?guns?', 'missiles?', 'rockets?', 'chains?', 'baseball bats?', '(?:kick|punch)(?:s|es|ing)? (?:\\w+ ){0,3}(?:rivals?|riders?|bikes?|off|others?)', 'shoot(?:s|ing)?(?! stars?)', 'power ?ups?', '(?:ammo |health )?pick ?ups?', 'gadgets?', 'oil slicks?', 'stunts?', '(?:tricks?|flips?|loopings?)', 'ramps?', '(?:points?|scores?) for (?:\\w+ )?(?:jumps?|jumping|wheelies?|drift(?:s|ing)?)', 'wheelies? (?:for|gives?|earns?|brings?) (?:\\w+ ){0,2}points?',
      '(?:(?:realistic|crash|bike|full|heavy) )*damages?', 'wreck(?:s|ed|ing)', 'explosions?', 'injur(?:y|ies|ed)', 'blood', 'pit ?(?:stops?|lanes?|crews?)', '(?:running out of |low on )?fuel(?: (?:tanks?|consumption|use))?', 'refuel\\w*', '(?:tyre|tire) (?:wear|changes?)', 'waffen', 'raketen', 'schiessen', 'armas?', 'disparar', 'misiles', 'armes?', 'tirer', 'atirar', 'schaden', 'danos', 'degats',
    ],
  },
  'bike-tune': {
    ...bike, what: 'tuning, upgrades that make a bike faster, other bike models, a garage in this race',
    says: 'Every bike in this race rides the same, so nobody can buy or tune a faster one. Colours and logos can be your own.',
    build: 'No tuning, no upgrades and no second bike model. Nothing may change how a bike rides for one player only.',
    words: [
      'tuning(?: shops?)?', 'tun(?:e|es) (?:(?:your|the|my|their|his|a|own) )*(?:(?:motor)?bikes?|engines?)', 'upgrad(?:e|es|ing|able) (?:\\w+ ){0,3}(?:(?:motor)?bikes?|engines?|speed|parts|tyres|tires)', '(?:bike|engine|speed|performance) (?:upgrades?|parts)', 'garages?', 'unlock(?:s|ing)? (?:\\w+ ){0,2}(?:motor)?bikes?(?! (?:colou?rs?|paints?|numbers?|liver(?:y|ies)|skins?))', '(?:buy|collect|choose|pick|select)(?:s|ing)? (?:\\w+ ){0,3}(?:motor)?bikes?(?! (?:colou?rs?|paints?|numbers?|liver(?:y|ies)|skins?))', '(?:different|several|many|various|other) (?:(?:kinds|types) of )?(?:bike models|bike classes|types of (?:motor)?bikes|(?:motor)?bikes to (?:choose|pick|ride))',
      'motorr(?:ad|ader|aeder) (?:aufrusten|kaufen|freischalten)', '(?:mejorar|comprar) (?:(?:el|los|un|tu|su|la|las|una) )?motos?', '(?:ameliorer|acheter) (?:(?:la|sa|des|une) )?motos?', '(?:melhorar|comprar) (?:(?:a|as|uma) )?motos?',
    ],
  },
  'race-damage': {
    ...plain, what: 'damage to cars, wrecks, pit stops, fuel, worn tyres in this race',
    says: 'Cars take no damage in this race, and there are no pit stops, no fuel and no worn tyres. A crash costs time.',
    build: 'No damage, no wrecks, no pit lane, no fuel and no wear.',
    words: [
      '(?:(?:realistic|crash|car|full|heavy) )*damages?', 'damaged (?:cars?|engines?|parts?)', 'wreck(?:s|ed|ing)', 'dents?', 'cars? (?:(?:can|will|should|that) )*(?:break|breaks|explode|explodes|burn|burns|fall apart|get destroyed|get wrecked)', 'explosions?', 'pit ?(?:stops?|lanes?|crews?)', '(?:running out of |low on )?fuel(?: (?:tanks?|consumption|use))?', 'refuel\\w*', '(?:tyre|tire) (?:wear|changes?)', '(?:worn|worn out|new) (?:tyres|tires)', 'chang(?:e|es|ing) (?:the |your |their )?(?:tyres|tires)', 'demolition',
      'schaden', 'schadensmodell', 'boxenstopps?', 'boxengasse', 'benzin', 'danos', 'paradas? en (?:los )?boxes', 'gasolina', 'combustible', 'degats', 'arrets? aux? stands?', 'carburant', 'pit ?stops?', 'combustivel',
    ],
  },
  'race-field': {
    ...both, what: 'more than eight cars or more than five laps in this race',
    says: 'A race has up to eight cars and up to five laps.',
    build: 'Never more than eight cars or five laps.',
    words: [
      `${NOT_BEST}${MANY} ${DRIVERS}`, `rac(?:e|es|ing) (?:\\w+ ){0,3}(?:of|with|over|has|have|for|in) ${LAPS} laps?`, `${LAPS} laps? (?:long )?rac(?:e|es|ing)`, `${LAPS} laps? long`, '24 (?:hours?|h) rac(?:e|es|ing)',
      '(?:9|[1-9]\\d+|zehn|zwolf|zwanzig|dreissig) (?:autos|wagen|fahrer|gegner)', '(?:9|[1-9]\\d+|diez|doce|veinte|treinta) (?:coches|autos|carros|pilotos|rivales)', '(?:9|[1-9]\\d+|dix|douze|vingt|trente) (?:voitures|pilotes|adversaires)', '(?:9|[1-9]\\d+|dez|doze|vinte|trinta) (?:carros|pilotos|adversarios)',
    ],
  },
  'race-arms': {
    ...plain, what: 'nitro, boosts, weapons, things to pick up, points for drifting, tricks or stunts in this race',
    says: 'Only the driving decides this race. Nitro, weapons, things to pick up and points for drifting or tricks are not possible.',
    build: 'No nitro, no weapons and nothing to pick up on the road. Points come from points.js alone.',
    words: [
      'nitro\\w*', 'turbo boosts?', '(?:speed )?boost(?:ers?| pads?| buttons?)', 'speed boosts?', 'weapons?', '(?:machine )?guns?', 'missiles?', '(?:fir(?:e|es|ing)|shoot(?:s|ing)?|with|launch(?:es|ing)?) (?:\\w+ )?rockets?', 'shoot(?:s|ing)?(?! stars?)', 'power ?ups?', 'gadgets?', 'oil slicks?', 'drift(?:s|ing)? (?:points?|scores?|combos?|modes?|contests?)', '(?:points?|scores?) for (?:\\w+ )?drift(?:s|ing)?', 'drift(?:s|ing)? (?:for|gives?|earns?|brings?) (?:\\w+ ){0,2}points?', 'stunts?', '(?:tricks?|flips?|loopings?)', 'ramps?',
      'waffen', 'raketen', 'schiessen', 'armas?', 'disparar', 'misiles', 'armes?', 'missiles', 'tirer', 'atirar',
    ],
  },
  'race-tune': {
    ...both, what: 'tuning, upgrades that make a car faster, other car models, a garage in this race',
    says: 'Every car in this race drives the same, so nobody can buy or tune a faster one. Colours and numbers can be your own.',
    build: 'No tuning, no upgrades and no second car model. Nothing may change how a car drives for one player only.',
    words: [
      'tuning(?: shops?)?', 'tun(?:e|es) (?:(?:your|the|my|their|his|a|own) )*(?:cars?|engines?)', 'upgrad(?:e|es|ing|able) (?:\\w+ ){0,3}(?:cars?|engines?|speed|parts|tyres|tires)', '(?:car|engine|speed|performance) (?:upgrades?|parts)', 'garages?', 'unlock(?:s|ing)? (?:\\w+ ){0,2}cars?(?! (?:colou?rs?|paints?|numbers?|liver(?:y|ies)|skins?))', '(?:buy|collect|choose|pick|select)(?:s|ing)? (?:\\w+ ){0,3}cars?(?! (?:colou?rs?|paints?|numbers?|liver(?:y|ies)|skins?))', '(?:different|several|many|various|other) (?:(?:kinds|types) of )?(?:car models|car classes|types of cars|cars to (?:choose|pick|drive))',
      'werkstatt', '(?:autos?|wagen) (?:aufrusten|kaufen|freischalten)', '(?:mejorar|comprar) (?:(?:el|los|un|tu|su) )?(?:coches?|autos?|carros?|motor)', '(?:ameliorer|acheter) (?:(?:la|sa|des|une) )?voitures?', '(?:melhorar|comprar) (?:(?:o|os|um) )?(?:carros?|motor)',
    ],
  },
  'armed-gun': {
    ...armed, what: 'other weapons than the machine guns on the cars of this race: rockets, missiles, mines, lasers, flame throwers, weapons to choose or to upgrade',
    says: 'Every car in this race has the same machine guns. Rockets, mines, lasers and better guns are not possible yet.',
    build: 'The guns of the cars stay as they are, the same for everybody. No other weapon.',
    words: [
      '(?:homing |guided )?(?:missiles?|rockets?)(?! (?:cars?|engines?|fuel))', '(?:rocket|grenade) launchers?', 'bazookas?', '(?:land ?)?mines(?! (?:is|are)(?![a-z]))', 'lasers?', 'laser (?:guns?|cannons?|beams?)', 'flame ?throwers?', 'cannons?', 'bombs?', 'grenades?', 'torpedo(?:es)?',
      '(?:different|several|many|various|other|new|more|better|bigger) (?:kinds of |types of )?(?:weapons|guns)', '(?:choose|pick|select|buy|unlock|upgrade|swap|switch)(?:s|es|ing)? (?:\\w+ ){0,3}(?:weapons?|guns?)', '(?:weapon|gun) (?:upgrades?|shops?|classes)',
      'raketen(?:werfer)?', 'minen', 'granaten', 'flammenwerfer', 'misiles', 'cohetes', 'lanzacohetes', 'minas', 'missiles', 'lance ?roquettes', 'foguetes', 'granadas?',
    ],
  },
  'armed-out': {
    ...armed, what: 'cars that are out of the race for good, or a race that the last car standing wins',
    says: 'A beaten car is back on the road after a moment. Nobody is out of the race for good, and the first over the line wins.',
    build: 'A beaten car always comes back. The place at the finish decides who wins.',
    words: [
      'last (?:car|one|driver|man|racer) (?:standing|alive|left|driving)', '(?:the )?last (?:car|one|driver|racer) (?:that |who )?(?:survives|wins)', 'eliminat(?:e|es|ed|ion|ing)', 'knock ?outs?', '(?:out of the race|dead|gone) (?:for good|forever)', 'perma ?death', 'only one life', 'no re ?spawns?', '(?:destroyed|beaten|wrecked) (?:cars?|drivers?|rivals?) (?:are|is|stay|stays) (?:out|gone|dead)', '(?:kill|destroy|wreck|beat) (?:all|every|everyone|everybody)(?: \\w+){0,3} (?:to win|and win)',
    ],
  },
  'armed-extras': {
    ...armed, what: 'nitro, boosts, things to pick up on the road, pit stops, fuel, worn tyres, points for drifting, tricks or stunts in this race',
    says: 'Driving and shooting decide this race. Nitro, things to pick up on the road, pit stops, fuel and points for drifting or tricks are not possible.',
    build: 'No nitro, nothing to pick up on the road, no pit lane, no fuel and no wear. Points come from points.js and hunt.js alone.',
    words: [
      'nitro\\w*', 'turbo boosts?', '(?:speed )?boost(?:ers?| pads?| buttons?)', 'speed boosts?', 'power ?ups?', '(?:weapon |ammo |armou?r |health )?pick ?ups?(?! trucks?)', '(?:ammo|weapon|health|repair|mystery) (?:crates?|box(?:es)?|kits?)', 'gadgets?', 'oil slicks?', 'smoke screens?', 'drift(?:s|ing)? (?:points?|scores?|combos?|modes?|contests?)', '(?:points?|scores?) for (?:\\w+ )?drift(?:s|ing)?', 'drift(?:s|ing)? (?:for|gives?|earns?|brings?) (?:\\w+ ){0,2}points?', 'stunts?', '(?:tricks?|flips?|loopings?)', 'ramps?',
      'pit ?(?:stops?|lanes?|crews?)', '(?:running out of |low on )?fuel(?: (?:tanks?|consumption|use))?', 'refuel\\w*', '(?:tyre|tire) (?:wear|changes?)', '(?:worn|worn out|new) (?:tyres|tires)', 'chang(?:e|es|ing) (?:the |your |their )?(?:tyres|tires)', 'boxenstopps?', 'boxengasse', 'benzin', 'paradas? en (?:los )?boxes', 'gasolina', 'combustible', 'arrets? aux? stands?', 'carburant', 'combustivel',
    ],
  },
}

/** Other games of ours can be played together, so the general sentence would not be true about this one. */
const ALONE = 'This race is for one player, against up to seven computers. Racing other people with guns is not possible yet.'
/** What is said about something in this one game, where the general sentence does not fit. */
export const saidIn = (id: string, template?: string): string | null => (id === 'together' && template === 'gunrace' ? ALONE : null)

const stops = 'game' as const
export const RACE_LOCKS: Record<RaceCannot, Lock & { stops: 'game' }> = {
  'race-sky': { stops, why: 'Somebody who asks for a race in the rain gets another race.', ask: 'Is a race at dusk fine?', ways: [['Yes, at dusk with a clear sky', 'The race is at dusk under a clear sky.']] },
  'race-road': { stops, why: 'Another place is what they want to see.', ask: 'Is the coast road fine?', ways: [['Yes, the road along the coast', 'The race runs along the coast, over a bridge and through a tunnel.']] },
  'race-ride': { stops, why: 'A race of motorbikes is another game than one of cars.', ask: 'Is a race of fast cars fine?', ways: [['Yes, fast cars', 'Everybody drives a fast car.']] },
  'boat-sky': { stops, why: 'Somebody who asks for a race in the rain gets another race.', ask: 'Is a boat race at dusk fine?', ways: [['Yes, at dusk with a clear sky', 'The boat race is at dusk under a clear sky.']] },
  'boat-sea': { stops, why: 'Another place is what they want to see.', ask: 'Is the bay below the cliffs fine?', ways: [['Yes, the bay below the cliffs', 'The boats race around buoys in a bay below high cliffs.']] },
  'boat-ride': { stops, why: 'A race of jet skis or sailing boats is another game than one of power boats.', ask: 'Is a race of power boats fine?', ways: [['Yes, power boats', 'Everybody drives a power boat.']] },
  'boat-field': { stops, why: 'The size of a race is said to players.', ask: 'Are eight boats and up to six laps enough?', ways: [['Yes, eight boats', 'Eight boats are in a race.'], ['Yes, six laps', 'A race has six laps.']] },
  'boat-extras': { stops, why: 'A race with weapons is another game than one of driving.', ask: 'Shall only the driving count?', ways: [['Yes, only the driving', 'Only good driving decides the race.']] },
  'boat-tune': { stops, why: 'Nobody may be sold a faster boat than the others have.', ask: 'Are your own colours and logo enough?', ways: [['Yes, colours and a logo', 'The boats differ in colours and logos and all drive the same.']] },
  'plane-sky': { stops, why: 'Somebody who asks for a race in the rain gets another race.', ask: 'Is a plane race at dusk fine?', ways: [['Yes, at dusk with a clear sky', 'The plane race is at dusk under a clear sky.']] },
  'plane-land': { stops, why: 'Another place is what they want to see.', ask: 'Is the mountain coast fine?', ways: [['Yes, the mountain coast', 'The planes race through gates along a mountain coast.']] },
  'plane-ride': { stops, why: 'A race of jets or helicopters is another game than one of propeller planes.', ask: 'Is a race of propeller planes fine?', ways: [['Yes, propeller planes', 'Everybody flies a propeller plane.']] },
  'plane-field': { stops, why: 'The size of a race is said to players.', ask: 'Are eight planes and up to six laps enough?', ways: [['Yes, eight planes', 'Eight planes are in a race.'], ['Yes, six laps', 'A race has six laps.']] },
  'plane-extras': { stops, why: 'A race with weapons is another game than one of flying.', ask: 'Shall only the flying count?', ways: [['Yes, only the flying', 'Only good flying decides the race.']] },
  'plane-tune': { stops, why: 'Nobody may be sold a faster plane than the others have.', ask: 'Are your own colours and logo enough?', ways: [['Yes, colours and a logo', 'The planes differ in colours and logos and all fly the same.']] },
  'bike-ride': { stops, why: 'A race of dirt bikes or scooters is another game than one of fast road bikes.', ask: 'Is a race of fast road bikes fine?', ways: [['Yes, fast road bikes', 'Everybody rides a fast road bike.']] },
  'bike-field': { stops, why: 'The size of a race is said to players.', ask: 'Are eight bikes and up to five laps enough?', ways: [['Yes, eight bikes', 'Eight bikes are in a race.'], ['Yes, five laps', 'A race has five laps.']] },
  'bike-extras': { stops, why: 'A race with weapons or tricks is another game than one of riding.', ask: 'Shall only the riding count?', ways: [['Yes, only the riding', 'Only good riding decides the race.']] },
  'bike-tune': { stops, why: 'Nobody may be sold a faster bike than the others have.', ask: 'Are your own colours and logo enough?', ways: [['Yes, colours and a logo', 'The bikes differ in colours and logos and all ride the same.']] },
  'race-damage': { stops, why: 'Whoever plans around pit stops gets a race without them.', ask: 'Is it fine when a crash only costs time?', ways: [['Yes, a crash only costs time', 'A crash costs time and nothing else.']] },
  'race-field': { stops, why: 'The size of a race is said to players.', ask: 'Are eight cars and up to five laps enough?', ways: [['Yes, eight cars', 'Eight cars are in a race.'], ['Yes, five laps', 'A race has five laps.']] },
  'race-arms': { stops, why: 'A race with weapons is another game than one of driving.', ask: 'Shall only the driving count?', ways: [['Yes, only the driving', 'Only good driving decides a race.']] },
  'race-tune': { stops, why: 'Nobody may be sold a faster car than the others have.', ask: 'Are your own colours and numbers enough?', ways: [['Yes, colours and numbers', 'The cars differ in colours and numbers and all drive the same.']] },
  'armed-gun': { stops, why: 'Whoever comes for rockets finds none.', ask: 'Are the same machine guns on every car fine?', ways: [['Yes, the same guns for everybody', 'Every car has the same machine guns.']] },
  'armed-out': { stops, why: 'A race that the last one alive wins is another game than one to the finish.', ask: 'Is it fine when a beaten car comes back?', ways: [['Yes, it comes back', 'A beaten car is back on the road after a moment.']] },
  'armed-extras': { stops, why: 'Whoever plans around pit stops or pickups gets a race without them.', ask: 'Shall driving and shooting be enough?', ways: [['Yes, driving and shooting', 'Good driving and good aim decide the race.']] },
}
