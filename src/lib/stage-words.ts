import type { Heard, Mark, MarkKind, StageTime, StageWeather } from './stage'
import type { TemplateId } from './types'

// Reads a description for the stage of the create page: which light and sky it asks for, which words did that, and what
// no footage shows. Lists only, and safe in the browser. The world behind the words is the one of settingFor() in
// server/ai/flavor.ts, from which a coin really starts. tests/stage-words.test.ts holds both against each other.

type Sky = readonly [time: StageTime, weather: StageWeather]

/** How our own games look before anybody says a word, from their manifests. Dawn is dusk here. */
const OWN: Partial<Record<TemplateId, Sky>> = {
  fps: ['dusk', 'clear'], slasher: ['dusk', 'snow'], racer: ['dusk', 'clear'], motorsport: ['dusk', 'clear'], gunrace: ['dusk', 'clear'], boatrace: ['dusk', 'clear'], planerace: ['dusk', 'clear'], bikerace: ['dusk', 'clear'], hunt: ['day', 'clear'], runner: ['day', 'clear'], royale: ['day', 'clear'], dash: ['night', 'rain'],
  towers: ['dusk', 'clear'], blocks: ['day', 'clear'], football: ['dusk', 'clear'], carball: ['night', 'clear'], puzzle: ['night', 'clear'], cards: ['night', 'clear'],
}
/** Games over a table have no sky, so no word about one changes them. The same as `without` in their manifests. */
const WITHOUT: Partial<Record<TemplateId, readonly ('time' | 'weather')[]>> = { puzzle: ['time', 'weather'], cards: ['weather'], motorsport: ['time', 'weather'], gunrace: ['time', 'weather'], boatrace: ['time', 'weather'], planerace: ['time', 'weather'], bikerace: ['time', 'weather'], hunt: ['time', 'weather'] }

// ---- The lists ---------------------------------------------------------------

/** The settings of flavor.ts in their order. The first of two that are named as often wins there as well. */
const SETTINGS: [id: string, words: RegExp, sky: Sky][] = [
  ['ice', /\b(?:ice|icy|snow\w*|frozen|frost\w*|arctic|winter|glacier|norse|viking)\b/g, ['dusk', 'snow']],
  ['fire', /\b(?:lava|(?<=\b(?:shoots?|breathes?|spits?|throws?|of|with|on|the) )fire|volcan\w*|hell|hellish|demon\w*|inferno|ember\w*|ash|burn\w*|underworld)\b/g, ['dusk', 'clear']],
  ['neon', /\b(?:neon|cyber\w*|synth\w*|retro|hacker|futur\w*|tokyo|android|robot\w*|mechs?|city)\b/g, ['night', 'rain']],
  ['space', /\b(?:space\w*|planet\w*|galax\w*|stars?|starship\w*|moon|orbit\w*|alien\w*|asteroid\w*|cosmic|mars)\b/g, ['night', 'clear']],
  ['jungle', /\b(?:jungle|forest|tree\w*|swamp|garden|nature|elf|elves|fairy|dinosaur\w*|monkey|ape)\b/g, ['day', 'fog']],
  ['desert', /\b(?:desert|sand\w*|dune\w*|egypt\w*|pharaoh|cowboy\w*|western|wasteland|canyon)\b/g, ['dusk', 'clear']],
  ['sea', /\b(?:ocean|sea|pirate\w*|island\w*|beach|underwater|shark\w*|ships?|water|tropical)\b/g, ['day', 'clear']],
  ['dark', /\b(?:zombie\w*|horror|ghost\w*|vampire\w*|graveyard|haunted|undead|dark|night|scary|gothic|skeleton\w*)\b/g, ['night', 'fog']],
  ['sweet', /\b(?:candy|cute|cozy|kawaii|cats?|kittens?|dogs?|pupp(?:y|ies)|frog\w*|duck\w*|bunny|pastel|toys?|food|cake)\b/g, ['day', 'clear']],
  ['war', /\b(?:wars?|warfare|warzone|soldier\w*|military|army|sniper\w*|tanks?|battle\w*|commando|trench\w*|spec ops)\b/g, ['dusk', 'fog']],
]

const TIMES: [StageTime, RegExp][] = [
  ['night', /\b(?:nights?|nighttime|nightfall|tonight|midnight|moonlight|moonlit|starlit|dark|darkness|nite)\b/g],
  ['day', /\b(?:sunny|sun (?:is )?(?:shines|shining|out)|noon|midday|daytime|daylight|sunshine|mornings?|by day|(?:in|during) the day|in the sun|afternoon)\b/g],
  ['dusk', /\b(?:sunsets?|sunrise|dusk|dawn|twilight|evenings?|golden hour)\b/g],
]
const WEATHERS: [StageWeather, RegExp][] = [
  ['snow', /\b(?:snow|snowy|snows|snowing|snowfall|snowstorms?|snowed|blizzards?|winter|wintry|frozen|icy|ice)\b/g],
  ['rain', /\b(?:rain|rainy|rains|raining|rainstorms?|thunder|thunderstorms?|stormy|storms?|drizzle|monsoon)\b/g],
  ['fog', /\b(?:fog|foggy|mist|misty|haze|hazy)\b/g],
  ['clear', /\b(?:sunny|clear sk(?:y|ies)|blue sk(?:y|ies)|cloudless|sunshine)\b/g],
]
const COLOURS = /\b(?:pink|red|blue|green|purple|violet|orange|yellow|white|black|turquoise|brown|gr[ae]y|beige)\b/g

/** Here such a word means something else, so it is read as if it were not there. */
const ELSE = new RegExp(`\\b(?:${[
  'ice ?creams?', 'iced? (?:tea|coffee|cubes?)', 'ice cold', 'break the ice', 'snow white', 'rain(?:s|ing)?(?= (?:of|money|coins?|tokens?|candy|bullets|fire|cats|dogs|fish|meatballs|frogs|gold|arrows|bombs)\\b)',
  'fog of war', 'fog lights?', '(?:storm|storms|storming)(?= (?:of|the|a|an|into|out|my|your|their)\\b)', '(?:in|the) (?:perfect|eye of the) storm', 'cup of storms?',
  'battle(?= royale)', 'dark(?= (?:humou?r|jokes?|souls?|chocolate|magic|arts?|lords?|elf|elves|knights?|side|matter|web|horse|blue|red|green|pink|purple|brown|gr[ae]y|mode|wizards?|secrets?)\\b)',
  'before (?:it gets |the )?(?:nightfall|night|dark)', 'good ?night', 'opening night', 'day (?:and|or|to|by) night', 'night (?:and|or) day', 'day ?night', 'morning coffee',
  '(?:red|black|white|blue|green|orange|pink|yellow|brown)(?= (?:bull|markets?|holes?|house|cards?|flags?|friday|belts?|panthers?|juice|peel|chips?|pages?|whales?|energy|tea|noise|lists?|hat hackers?|magic|bears?|sky|skies|rice|bread|beans?|screens?|thumbs?|day)\\b)', '(?:an|the|one|giant) orange(?= *(?:$|[.,;:!?]|and |that |who |is |with ))', 'oranges',
  'rocket league', '(?:next to a|lights? a|strikes? a|box of) match(?:es)?', 'frozen (?:pizza|food|peas|yog?h?urt)', 'golden retriever',
].join('|')})`, 'g')
/** How what is not shown is called, whatever word asked for it. */
const CALLED: Record<StageTime | StageWeather, string> = { day: 'daylight', dusk: 'sunset', night: 'night', clear: 'clear sky', snow: 'snow', rain: 'rain', fog: 'fog' }
/** "foggy" and "while it rains" ask for a thing, and a list names things. A word that is one already stays as it was typed. */
export function asNoun(word: string): string {
  const w = word.toLowerCase()
  if (/^(?:rainy|rains|raining)$/.test(w)) return CALLED.rain
  if (/^(?:snowy|snows|snowing|snowed|frozen|icy|wintry)$/.test(w)) return CALLED.snow
  if (/^(?:foggy|misty|hazy)$/.test(w)) return CALLED.fog
  if (w === 'stormy') return 'a storm'
  if (/\bday/.test(w)) return CALLED.day
  if (/^(?:sunny|in the sun|sun)/.test(w)) return 'sunshine'
  if (w === 'dark') return 'darkness'
  if (w === 'cloudless') return 'a clear sky'
  return w
}
const BOTH = /\b(?:day (?:and|to) night|night and day|day ?night)(?: cycles?)?\b/

/** What a game of this kind is described with, and what its own footage has in it. Only the words of the game on the stage light up. */
const GAME: Partial<Record<TemplateId, RegExp>> = {
  fps: /\b(?:(?:first person |zombie )?shooters?|fps|shoot|shoots|shooting|guns?|gunfights?|rifles?|pistols?|shotguns?|snipers?|soldiers?|bullets?|headshots?|special forces)\b/g,
  slasher: /\b(?:sword ?fights?|sword ?fighting|swords?|axes?|hack and slash|slash|slashes|slashing|katanas?|knights?|vikings?|samurai|gladiators?|boss fights?|boss|bosses)\b/g,
  racer: /\b(?:race|races|racing|racers?|(?:go ?)?karts?|drift|drifts|drifting|laps?|driv(?:e|es|ing|ers?)|cars?|carts?|roads?|race ?tracks?)\b/g,
  motorsport: /\b(?:(?:realistic|car|sports? ?car) (?:race|racing)|race|races|racing|racers?|race ?tracks?|laps?|driv(?:e|es|ing|ers?)|cars?|(?:super|hyper) ?cars?|roads?|bends?|braking|slipstream)\b/g,
  boatrace: /\b(?:(?:(?:power|speed|motor) ?)?boat (?:race|racing)|race|races|racing|racers?|laps?|(?:(?:power|speed|motor) ?)?boats?|buoys?|waves?|sea|spray|cliffs?)\b/g,
  hunt: /\b(?:hunts?|hunting|hunters?|stalk(?:s|ing)?|deers?|stags?|antlers?|herds?|forests?|woods?|ferns?|rifles?|scopes?|wind)\b/g,
  planerace: /\b(?:(?:(?:race|racing|air|propeller) ?)?planes? (?:race|racing)|air rac(?:e|es|ing)|race|races|racing|racers?|laps?|(?:(?:race|racing|air|propeller) ?)?planes?|pylons?|gates?|sea|coast|mountains?|cliffs?)\b/g,
  bikerace: /\b(?:(?:(?:motor|super|sports?) ?bikes?|motorcycles?) (?:race|racing)|race|races|racing|racers?|riders?|laps?|rid(?:e|es|ing)|(?:motor|super|sports?)? ?bikes?|motorcycles?|roads?|bends?|braking|leans?|leaning|slipstream)\b/g,
  gunrace: /\b(?:(?:armed|realistic|car|sports? ?car) (?:race|racing)|race|races|racing|racers?|laps?|driv(?:e|es|ing|ers?)|cars?|(?:super|hyper) ?cars?|roads?|bends?|braking)\b/g,
  runner: /\b(?:platformers?|platforms?|parkour|obby|jump|jumps|jumping|climb|climbs|climbing|floating islands?|islands? to island|sky islands?|double jumps?)\b/g,
  royale: /\b(?:battle royale|last (?:one|man|person) standing|parachutes?|loot|drop zone|shrinking (?:ring|zone|circle)|islands?)\b/g,
  dash: /\b(?:endless runners?|endless run|never stops?|never stopping|run|runs|running|runners?|rooftops?|roofs?|trains?|three lanes|lanes?|subway)\b/g,
  towers: /\b(?:tower defen[cs]e|towers?|turrets?|waves?|defend|defends|defending|catapults?)\b/g,
  blocks: /\b(?:blocks?|blocky|build|builds|building|dig|digs|digging|mine|mines|mining|craft|crafts|crafting|pickaxes?|caves?)\b/g,
  football: /\b(?:football|soccer|futsal|goals?|goalkeepers?|keepers?|penalt(?:y|ies)|pitch|stadiums?|headers?|free kicks?)\b/g,
  carball: /\b(?:car (?:football|soccer|ball)|rocket cars?|cars?|goals?|balls?|arenas?|boost)\b/g,
  puzzle: /\b(?:match (?:three|3)|puzzles?|gems?|jewels?|tiles?|trays?|match|matches|matching)\b/g,
  cards: /\b(?:card (?:duels?|games?|battles?)|cards?|decks?|deck ?build(?:er|ing)|duels?)\b/g,
}

/** People, animals and places that come with the AI and stand in no footage. A word that a game has in its own is left out there. */
const THINGS: [words: string, has?: TemplateId[]][] = [
  ['dragons?|unicorns?|dinosaurs?|monsters?|ghosts?|zombies?|vampires?|witch(?:es)?|wizards?|mermaids?|aliens?|robots?|skeletons?|goblins?|trolls?|ninjas?|pirates?|cowboys?|astronauts?|clowns?|snowm[ae]n|princess(?:es)?|elves|gnomes?|demons?|mechs?'],
  ['giants|giant(?= *(?:$|[|,]|who |that |with |and |is ))|golems?|vikings?', ['slasher']], ['knights?|samurai|gladiators?', []],
  ['cats?|kittens?|dogs?|pupp(?:y|ies)|frogs?|toads?|ducks?|goose|geese|chickens?|penguins?|bears?|foxe?s?|wol(?:f|ves)|monkeys?|apes?|gorillas?|raccoons?|squirrels?|hamsters?|mouse|mice|rats?|rabbits?|bunn(?:y|ies)|horses?|cows?|sheep|goats?|pigs?|sharks?|whales?|fish|octopus|snails?|snakes?|spiders?|bees?|birds?|pigeons?|seagulls?|turtles?|beavers?|moles?|llamas?|owls?|lions?|tigers?|elephants?|crabs?'],
  ['sandstorms?|lightning|tornado(?:es)?|earthquakes?|rainbows?|fireworks?'], ['lava|volcano(?:es)?'], ['jungles?|swamps?|graveyards?|pyramids?|space ?stations?|moon|mars|planets?|space|underwater'],
  ['deserts?|forests?|lakes?', ['blocks']], ['castles?|temples?', ['slasher']], ['city|cities|skyscrapers?', ['dash']], ['beach(?:es)?', ['royale']],
  ['motorbikes?|motorcycles?|bicycles?|trucks?|boats?|submarines?|helicopters?|spaceships?|rockets?|tractors?|bathtubs?'], ['trains?', ['dash']],
]
/** Shown by games that have them anyway: islands to jump on are under the feet, a ghost of the last lap is in the race. */
const HAS: Partial<Record<TemplateId, RegExp>> = {
  fps: /^(?:soldiers?)$/, motorsport: /^(?:cliffs?|bridges?|tunnels?)$/, boatrace: /^(?:cliffs?|bridges?|boats?|harbou?rs?)$/, planerace: /^(?:cliffs?|bridges?|mountains?|planes?)$/, hunt: /^(?:forests?|deers?)$/, bikerace: /^(?:cliffs?|bridges?|tunnels?|motorbikes?|motorcycles?)$/, gunrace: /^(?:cliffs?|bridges?|tunnels?)$/, runner: /^(?:islands?)$/, cards: /^(?:candles?)$/, towers: /^(?:knights?|castles?|giants?)$/, blocks: /^(?:monsters?|sheep|caves?|mines?)$/, royale: /^(?:forests?|boats?|lighthouses?)$/, slasher: /^(?:monsters?)$/, racer: /^(?:cliffs?)$/,
}
const THING_WORDS = THINGS.map(([words, has]) => ({ re: new RegExp(`\\b(?:(?:an?|one) )?(?:${words})\\b(?! (?:town|ship|train|hotel|house|costume|suit|hat|mask|kitchen|sled|engine|van|themed?|styled?|ears)\\b)`, 'g'), has: new Set(has) }))

/** Goes without "a". */
const MANY = /s$|^(?:sheep|fish|mice|geese|snowmen|lightning|lava|mars|space|underwater)$/

// ---- Reading -----------------------------------------------------------------

/** As in genres.ts, and with what stands between "not" and "night" when people talk. Dots are words that were already found. */
const NEGATED = /(?:^|[^a-z])(?:no|not|nothing|without|never|avoid|less|(?:is|are|do|does|did|wo|should|must|ca|was)n ?t|cannot|instead of|rather than|anything but|sick of|tired of|zero|free of)(?: (?:a|an|any|the|about|another|more|like|want|or|nor|at|in|on|by|during|of|to|be|is|ever|even|it|make|makes|let|go|race|drive|run|fight|set|have|has|there|some|much|too|very|so|really|that|take|place|happen|play|·+))* $/
/** "No snow, rain or fog": what stands in a list belongs to the "no" before it. */
const LIST = '(?:^|[^a-z])(?:no|not|without|never) (?:(?:a|an|any|at|in) )*·+(?: ?, ·+)*(?: ?,)? '
const LAST = new RegExp(`${LIST}(?:or|nor) $`), LISTED = new RegExp(`${LIST}$`), GOES_ON = /^(?: ?, ?·+)*(?: ?,)? ?(?:(?:or|nor) ·|[|]|$)/
const BEHIND = /^(?: ?free\b| (?:is|are) (?:over|not allowed|forbidden)\b)/

const SMALL = new Set('a an the in on at of and or but with to for from by is are it its you your i me my we our he she they as if when this that where who no not into over'.split(' '))
/** Little words of other languages, and of ours. Whoever has more of theirs did not write English, and "Winter" is a word of theirs too. */
const THEIRS = new Set('el la los las un una unos unas del y con por para que es en su mi le les des du et avec pour dans qui est sur une au aux der die das ein eine einen einem einer und mit im ist auf bei nicht fur von zum zur wo du ich wir il lo gli e di che con per nel della sono um uma os as do da dos com na no em para het een van met op je en ik niet voor te jest w z na i ve bir ile icin yang di dan dengan och pa som ett med'.split(' '))
const OURS = new Set('a an the in on at of and or but with to for from by is are it its you your i my we our he she they as if when this that where who not into over be can have has like want make game play while up down through every each all no do'.split(' '))

function isOurs(low: string): boolean {
  const letters = low.replace(/[^\p{L}]/gu, '')
  if (letters.replace(/[^a-z]/g, '').length < letters.length * 0.85) return false
  let ours = 0, theirs = 0
  for (const w of low.match(/\p{L}+/gu) ?? []) { if (OURS.has(w)) ours++; if (THEIRS.has(w)) theirs++ }
  return theirs === 0 || ours >= theirs
}

/** Places of the text that are a name: "Midnight Cats", what stands in quotes or behind "called", $NIGHT and #snow. */
function namesIn(text: string): { at: number; end: number }[] {
  const found = [...text.matchAll(/[$#@][\p{L}\p{N}_]+|"[^"\n]{1,60}"|“[^”\n]{1,60}”|(?<![\p{L}])['‘][^'’\n]{1,40}['’](?!\p{L})/gu)].map((m) => ({ at: m.index, end: m.index + m[0].length }))
  for (const m of text.matchAll(/\b(?:called|named|titled) (\p{L}[\p{L}\p{N}]*(?: \p{Lu}[\p{L}\p{N}]*)*)/gu)) found.push({ at: m.index, end: m.index + m[0].length })
  const words = [...text.matchAll(/[\p{L}\p{N}'’]+/gu)], big = (w: string) => /^\p{Lu}/u.test(w)
  // Somebody Who Writes Like This, or in capitals, has no names we could tell apart.
  const long = words.filter((w) => !SMALL.has(w[0].toLowerCase()))
  if (!/\p{Ll}/u.test(text) || long.filter((w) => big(w[0])).length > Math.max(3, long.length * 0.6)) return found
  for (let i = 0; i < words.length;) {
    let j = i
    while (j < words.length && big(words[j]![0]) && !SMALL.has(words[j]![0].toLowerCase()) && (j === i || /^ $/.test(text.slice(words[j - 1]!.index + words[j - 1]![0].length, words[j]!.index)))) j++
    const name = { at: words[i]!.index, end: j > i ? words[j - 1]!.index + words[j - 1]![0].length : 0 }
    // "Night Race" and nothing else is a description. "Midnight Cats" is not.
    const alone = !/[\p{L}\p{N}]/u.test(text.slice(0, name.at) + text.slice(name.end)) && Object.values(GAME).some((re) => text.toLowerCase().search(re) >= 0)
    if (j - i > 1 && !alone) found.push(name)
    i = Math.max(j, i + 1)
  }
  return found
}

interface Hit { at: number; end: number; word: string }
/** Everything the lists know in a text, without what is not wanted, a name, or meant in another way. */
function reader(text: string) {
  // Every letter stays at its place, so a place in it is one in the text.
  let low = text.replace(/[A-Z]/g, (c) => c.toLowerCase()).replace(/['’]/g, ' ').replace(/[\t\r]/g, ' ')
  const ours = isOurs(low), both = ours && BOTH.exec(low)
  const blank = (at: number, end: number) => { low = low.slice(0, at) + '_'.repeat(end - at) + low.slice(end) }
  for (const { at, end } of namesIn(text)) blank(at, end)
  for (const m of [...low.matchAll(ELSE)]) blank(m.index, m.index + m[0].length)
  const read = low.replace(/[;:!?()\n]|\.(?=\s|$)/g, '|').replace(/-/g, ' ')
  const all = (re: RegExp): Hit[] => (ours ? [...read.matchAll(re)].map((m) => ({ at: m.index, end: m.index + m[0].length, word: m[0] })) : [])
  const known = [...SETTINGS.map(([, re]) => re), ...TIMES.map(([, re]) => re), ...WEATHERS.map(([, re]) => re)].flatMap(all)
  const used = known.reduce((s, f) => s.slice(0, f.at) + '·'.repeat(f.end - f.at) + s.slice(f.end), read)
  const wanted = (f: Hit) => {
    const before = used.slice(Math.max(0, f.at - 90), f.at).replace(/ +/g, ' ')
    if (/\bnot (?:only|just|always) (?:\w+ ){0,3}$/.test(before)) return true
    return !NEGATED.test(before) && !BEHIND.test(read.slice(f.end)) && !LAST.test(before) && !(LISTED.test(before) && GOES_ON.test(used.slice(f.end)))
  }
  return { find: (re: RegExp) => all(re).filter(wanted), both: both ? both[0] : null }
}

/** The value that most words speak for. The first one named wins a tie. */
function chosen<T>(lists: { value: T; hits: Hit[] }[]) {
  const said = lists.filter((l) => l.hits.length)
  return said.toSorted((a, b) => b.hits.length - a.hits.length || a.hits[0]!.at - b.hits[0]!.at)[0]
}

function hear(text: string, template: TemplateId) {
  const { find, both } = reader(text)
  const own = OWN[template] ?? ['day', 'clear'] as const, without = WITHOUT[template] ?? []
  const times = TIMES.map(([value, re]) => ({ value, hits: find(re) }))
  // In a battle royale the storm is what drives people together, and no weather.
  const weathers = WEATHERS.map(([value, re]) => ({ value, hits: find(re).filter((h) => template !== 'royale' || !/^storms?$/.test(h.word)) }))
  const saidTime = chosen(times), saidWeather = chosen(weathers)
  // "At night" says what time it is. It is not the reason for the fog that a haunted world has.
  const worlds = SETTINGS.map(([id, re, sky]) => ({ value: { id, sky }, hits: find(re).filter((h) => !(id === 'dark' && /^(?:night|dark)$/.test(h.word))) }))
  // Most words win, and between two the one that comes first in flavor.ts.
  const world = worlds.reduce((a, b) => (b.hits.length > a.hits.length ? b : a)), setting = world.hits.length ? world : null

  const time = without.includes('time') ? own[0] : saidTime?.value ?? setting?.value.sky[0] ?? own[0]
  const weather = without.includes('weather') ? own[1] : saidWeather?.value ?? (setting && !(saidTime?.value === 'day' && setting.value.sky[1] !== 'snow') ? setting.value.sky[1] : setting ? 'clear' : own[1])
  const marks: Mark[] = []
  const add = (hits: Hit[] | undefined, kind: MarkKind) => { for (const h of hits ?? []) if (!marks.some((m) => m.from < h.end && h.at < m.to)) marks.push({ from: h.at, to: h.end, kind, ...(kind === 'game' && { game: template }) }) }
  if (!without.includes('time')) add(saidTime?.hits, 'time')
  if (!without.includes('weather')) add(saidWeather?.hits, 'weather')
  if (setting && !saidTime && time !== own[0]) add(setting.hits, 'time')
  if (setting && !saidWeather && weather !== own[1] && weather === setting.value.sky[1]) add(setting.hits, 'weather')
  if (GAME[template]) add(find(GAME[template]), 'game')

  const tints = find(COLOURS)
  const missing: { at: number; word: string }[] = []
  const lacks = (at: number, word: string) => { if (!missing.some((m) => m.word === word)) missing.push({ at, word }) }
  if (both) lacks(0, 'day and night')
  if (tints[0]) lacks(tints[0].at, tints[0].word)
  // A frozen lake is no weather that could be missed.
  const unseen = <T extends StageTime | StageWeather>(lists: { value: T; hits: Hit[] }[], value: T) => { for (const l of lists) { const h = l.hits.find((x) => !/^(?:frozen|icy|ice|dark)$/.test(x.word)); if (h && l.value !== value) lacks(h.at, CALLED[l.value]) } }
  unseen(times, time); unseen(weathers, weather)
  for (const { re, has } of THING_WORDS) if (!has.has(template)) for (const h of find(re)) {
    const noun = h.word.replace(/^(?:an?|one) /, '')
    if (!HAS[template]?.test(noun)) lacks(h.at, noun !== h.word || MANY.test(noun) ? h.word : noun === 'moon' ? 'the moon' : `${/^[aeio]|^u(?!ni)/.test(noun) ? 'an' : 'a'} ${noun}`)
  }
  return { look: { template, time, weather, ...(tints[0] && { tint: tints[0].word }) }, missing: missing.sort((a, b) => a.at - b.at).map((m) => m.word).slice(0, 4), marks: marks.sort((a, b) => a.from - b.from), setting: setting?.value.id ?? 'plain' }
}

/** The world the words speak of, for the test that holds it against flavor.ts. */
export const worldOf = (text: string) => hear(text, 'fps').setting
/** The game that most of its own words speak for, for a text nobody has planned yet. */
const likely = (text: string) => { const { find } = reader(text); return chosen((Object.entries(GAME) as [TemplateId, RegExp][]).map(([value, re]) => ({ value, hits: find(re) })))?.value }

/** The look a description asks of its game, and in short words what no footage shows. A game with no sky keeps its own. */
export function lookOf(text: string, template: TemplateId): Heard {
  const { look, missing } = hear(text, template)
  return { look, missing }
}
/**
 * The words that change the preview. template: the game on the stage, and then only its words count as "game".
 * A colour is never among them, because no footage has it: it stands in look.tint and in missing.
 */
export function marks(text: string, template: TemplateId | undefined = likely(text)): Mark[] {
  return hear(text, template ?? 'fps').marks
}
