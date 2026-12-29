import type { Entry } from './can'
import type { Lock } from './locks'

// What our two realistic races cannot do yet and other games can: both have one road, one evening, one car and eight places.
// motorsport is the plain one, gunrace has guns on the cars. Read by can.ts and locks.ts like every other entry there, and
// found only when a game starts from the race that an entry names.

export type RaceCannot = 'race-sky' | 'race-road' | 'race-ride' | 'race-damage' | 'race-field' | 'race-arms' | 'race-tune' | 'armed-gun' | 'armed-out' | 'armed-extras'

const MANY = '(?:9|[1-9]\\d+|nine|ten|eleven|twelve|fifteen|sixteen|twenty|thirty|forty|fifty|a hundred|hundreds of)', LAPS = '(?:[6-9]|[1-9]\\d+|six|seven|eight|nine|ten|twelve|fifteen|twenty|fifty|endless)'
/** "The 10 fastest drivers win" is a contest. */
const DRIVERS = '(?:(?!best|fastest|quickest|top|first)\\w+ )?(?:cars?|racers?|drivers?|opponents?|rivals?|computers?)', NOT_BEST = '(?<!(?:best|top|first|fastest) )'
const OTHERS = '(?:boats?|speed ?boats?|ships?|planes?|air ?planes?|jets?|helicopters?|horses?|buses|vans?)', MOVES = '(?:rac(?:e|es|ing)|driv(?:e|es|ing)|rid(?:e|es|ing)|fl(?:y|ies|ying)|pilot(?:s|ing)?|steer(?:s|ing)?)'
const PLACES = '(?:deserts?|cit(?:y|ies)|towns?|jungles?|forests?|woods|rain ?forests?|mountains?|villages?|stadiums?|space|moon|mars|ice|snow|high ?ways?|motor ?ways?|downtown|arctic|antarctica|volcano(?:es)?|castles?|streets of \\w+)'

const can = false, plain = { only: 'motorsport', can } as const, armed = { only: 'gunrace', can } as const, both = { only: ['motorsport', 'gunrace'], can } as const
export const RACE_CANNOT: Record<RaceCannot, Entry> = {
  'race-sky': {
    ...both, what: 'another time of day or other weather in this race: night, morning, rain, snow, fog',
    says: 'This race is at dusk under a clear sky. Night, rain and other weather are not possible yet.',
    build: 'The light of the race stays: dusk, a clear sky, a dry road.',
    words: [
      '(?:at|by) (?:night|sunrise|dawn|noon|midday)', 'night ?(?:time )?(?:rac(?:e|es|ing)|driv(?:e|es|ing)|roads?|tracks?|time)', 'in the (?:dark|morning|moonlight)', '(?:(?:in|with|under|through) )?(?:(?:the|some|a|heavy|pouring|light) )*(?:rain|snow|fog|thunder ?storms?|storms?|blizzards?)', 'rain(?:y|ing)', 'snow(?:y|ing|fall)', 'stormy', 'foggy', '(?:wet|icy) (?:roads?|tracks?|asphalt|tarmac)', 'day (?:and|to|or) night', 'day night cycles?', '(?:changing|dynamic|different|bad) weather', 'time of day',
      'nachts', 'bei (?:nacht|regen|schnee|nebel)', 'in der nacht', 'im (?:regen|schnee|nebel|dunkeln)', 'nachtrennen', 'de noche', '(?:en|por) la noche', '(?:(?:bajo|con|en) (?:la )?)?(?:lluvia|nieve|niebla)', 'de nuit', 'la nuit', '(?:sous|dans) la (?:pluie|neige)', '(?:a|de) noite', '(?:(?:na|com|sob) (?:a )?)?chuva',
    ],
  },
  'race-road': {
    ...both, what: 'another road, track, circuit or place for this race, or more than one',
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
  'race-damage': { stops, why: 'Whoever plans around pit stops gets a race without them.', ask: 'Is it fine when a crash only costs time?', ways: [['Yes, a crash only costs time', 'A crash costs time and nothing else.']] },
  'race-field': { stops, why: 'The size of a race is said to players.', ask: 'Are eight cars and up to five laps enough?', ways: [['Yes, eight cars', 'Eight cars are in a race.'], ['Yes, five laps', 'A race has five laps.']] },
  'race-arms': { stops, why: 'A race with weapons is another game than one of driving.', ask: 'Shall only the driving count?', ways: [['Yes, only the driving', 'Only good driving decides a race.']] },
  'race-tune': { stops, why: 'Nobody may be sold a faster car than the others have.', ask: 'Are your own colours and numbers enough?', ways: [['Yes, colours and numbers', 'The cars differ in colours and numbers and all drive the same.']] },
  'armed-gun': { stops, why: 'Whoever comes for rockets finds none.', ask: 'Are the same machine guns on every car fine?', ways: [['Yes, the same guns for everybody', 'Every car has the same machine guns.']] },
  'armed-out': { stops, why: 'A race that the last one alive wins is another game than one to the finish.', ask: 'Is it fine when a beaten car comes back?', ways: [['Yes, it comes back', 'A beaten car is back on the road after a moment.']] },
  'armed-extras': { stops, why: 'Whoever plans around pit stops or pickups gets a race without them.', ask: 'Shall driving and shooting be enough?', ways: [['Yes, driving and shooting', 'Good driving and good aim decide the race.']] },
}
