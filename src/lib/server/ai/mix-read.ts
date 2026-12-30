import { fitOf, mixName, type Mix, type MixChoice } from '../../mix'
import type { GameLook, TemplateId } from '../../types'
import { hitsSaid, kindSaid, templateManifest } from './plan'

// Whether a prompt mixes two of our games, and which one leads. Read from the prompt alone and by its words, which is
// free. Only where the small model is asked about a prompt anyway (keptPlan() in plan.ts) may its answer name a second.
// Rather one too few than one too many: a mix that is missed is built like every game, and its words still reach the AI.

// ---- What speaks of a half --------------------------------------------------------------------------

const VEHICLES = '(?:go )?(?:karts?|cars?|race cars?|racing cars?|buggy|buggies|motor ?bikes?|motorcycles?|dirt bikes?|monster trucks?)'
const GUNS = '(?:machine |mini|laser |hand|big )?(?:guns?|pistols?|rifles?|shotguns?|bazookas?|rocket launchers?)'
const SWORDS = '(?:swords?|katanas?|light ?sabers?)'
/** "with" in other languages. The words of genres.ts know the kinds there, and not what is only a part. */
const WITH = '(?:mit|con|com|avec|et|und|с|со)(?: (?:des|de|einer|einem|vielen|un|una|uma))?'

interface Speaks { named: string[]; does?: string[]; loose?: string[] }
/**
 * named: what people call this kind of game, or a part of a game. does: what a player does in it, and in hardly any other.
 * loose: says little alone and counts only where the text joins two things, as in "football mixed with blocks".
 * Words for a place, a mood or an enemy are in neither: a castle is no sword fight. Read on the text of plain() in plan.ts,
 * where a comma is a word of its own.
 */
const HALVES: Partial<Record<TemplateId, Speaks>> = {
  fps: {
    named: ['(?:(?:first|third) person |arena |zombie |looter |boomer |tactical |military )?shooters?', '(?:first person )?shooting (?:games?|parts?|sections?|levels?|modes?)', 'fps', 'gun games?', 'gun ?fights?'],
    does: [GUNS, 'weapons? (?:mounted )?on (?:them|it|top|the \\w+|your \\w+)', 'shoot(?:s|ing)? (?:at )?(?:each other|one another|back|(?:the |other |your )*(?:enemies|rivals|zombies|players|racers|drivers|monsters|robots|aliens))', 'shoot(?:s|ing)? (?:while|as) (?:you |they )?(?:\\w+ )?(?:driv|rac|run|jump)\\w*', 'shoot(?:s|ing)? (?:too|as well)', '(?<= )with (?:a bit of |some |a little )?shooting', '(?<= (?:you|i|we|players?) (?:(?:can|could|also|must) ){1,2})shoot(?:s|ing)?', '(?<= (?:cars|karts|trucks|bikes|vehicles) (?:(?:that|which|who|can) ){1,2})(?:shoot|fire)s?', '(?<= (?:walk|walks|run|move|jump)(?: \\w+){0,6} and (?:also )?)shoot(?:s|ing)?', 'shoot yourself', `(?<= ${WITH} )(?:waffen|pistolen|pistols|gewehren?|armas|pistolas|armes|pistolets|fusils|оруж[^ ]*|стрельб[^ ]*)`],
    loose: ['shoot(?:ing)?'],
  },
  slasher: {
    named: ['sword ?(?:fights?|fighting|duels?|combat|battles?)(?: (?:games?|parts?))?', 'hack (?:and |n )?slash', 'slashers?', 'souls ?likes?', 'beat (?:em|them) ups?', '(?:samurai|katana|melee) (?:duels?|fights?|combat|fighting)'],
    does: [`(?:with|fight(?:s|ing)? with|swing(?:s|ing)?|and|using|have|has|get|gets|carry|draw) (?:\\w+ )?${SWORDS}`, `(?<= ${WITH} )(?:schwertern?|espadas|epees|мечами)`],
    loose: [SWORDS],
  },
  racer: {
    named: ['(?:kart|car|bike|street|drift) ?(?:rac(?:es?|ing|ers?))(?: (?:games?|parts?))?', 'racing (?:games?|parts?|sections?|levels?|modes?|sims?|cars?|tracks?)', 'racer', 'race games?', 'racing(?! (?:to|against|through|across|from|for|the|your|my|time|heart|thoughts|up|down|ahead|towards?)(?= ))', 'go karts?', 'karting'],
    does: ['karts?', `driv(?:e|es|ing) (?:(?:a|an|the|your|my|fast|big|own|armou?red|tiny|little|around|in) ){0,3}${VEHICLES}`, `(?:on|in|with) (?:(?:fast|armou?red|tiny) )?(?:race|racing|sports?|battle) ?cars`, '(?:on|with|race|racing) (?:karts|motor ?bikes|motorcycles)', 'drift(?:s|ing)? (?:(?:a|the|your|around|through|into) )*(?:cars?|karts?|corners?|bends?|curves?|turns?)', 'rac(?:e|es|ing) (?:(?:the|your|other|against|a|fast) )*(?:cars?|karts?|laps?|rivals|bikes?)', '(?:is|are|re|ride|rides|riding) (?:on )?(?:dirt bikes?|motor ?bikes?|karts?)', 'cars (?:that |which )?(?:you|i|we|players) can (?:drive|race)', '(?<= (?:royale|fortnite|pubg|warzone|minecraft) )with cars(?= (?:$|,))', '(?:cars|karts|trucks)(?= (?:(?:that|which|who|can) ){1,2}(?:shoot|fire)s? )', `(?<= ${WITH} )(?:autos|coches|carros|voitures|машинами)`],
    loose: ['cars?', 'races?', 'driving'],
  },
  runner: {
    named: ['(?:3d |2d |precision )?platformers?', 'platform(?:ing)? (?:games?|parts?|levels?|sections?)', 'platforming', 'parkour', 'obb(?:y|ies)', 'jump(?:ing)? (?:games?|parts?|levels?|sections?)', 'jump (?:and|n) runs?', 'climbing games?'],
    does: ['(?:jump|leap|hop)(?:s|ing)? (?:from|between|across|over|on) (?:\\w+ ){0,3}(?:platforms?|islands?|roof ?tops?|roofs?|clouds?|ledges?)(?: to \\w+)?', '(?:double|wall) ?jumps?'],
    loose: ['jumping'],
  },
  royale: { named: ['bat{1,2}le ?royale?s?(?: games?)?', '(?<!(?:clash|casino) )royales?'] },
  dash: {
    named: ['(?:endless|infinite|auto|lane) ?runners?(?: games?)?', '(?:endless|infinite|never ending) (?:running|runs?)', 'runner games?', 'runner'],
    does: ['run(?:s|ning)? (?:forever|endlessly|non ?stop)', '(?:never|can t|cannot) stops? running'],
  },
  towers: {
    named: ['(?:tower|turret) ?defen[cs]es?(?: games?)?', 'td games?'],
    loose: ['towers'],
    does: ['(?:build|place|put|set|upgrade|buy)(?:s|ing)? (?:up |down )?(?:\\w+ ){0,3}(?:towers|turrets)(?! of)', 'defend(?:s|ing)? with (?:towers|turrets)'],
  },
  blocks: {
    named: ['block ?building(?: games?)?', '(?:building|crafting|mining|voxel building) games?', 'survival craft(?:ing)?(?: games?)?'],
    does: ['build(?:s|ing)? (?:\\w+ ){0,3}(?:walls?|forts?|bridges?|houses?|shelters?|bases?) (?:out of|from|with) (?:\\w+ )?blocks', 'build(?:s|ing)? (?:up )?(?:your |own |a |an |some )*(?:walls|forts?|houses?|shelters?)', '(?:place|stack|break|dig|mine)(?:s|ing)? (?:and (?:place|break|stack) )?(?:\\w+ )?blocks', 'build(?:s|ing)? (?:\\w+ )?(?:with|out of|from) blocks', '(?:mine|mining|dig|digging) (?:for )?(?:ores?|stones?|iron|diamonds)(?: and craft\\w*)?', '(?<= but (?:\\w+ )?)(?:everything|the world|it all) (?:is )?(?:made |built )?(?:out )?of blocks'],
    loose: ['blocks'],
  },
  puzzle: {
    named: ['puzzles? (?:games?|rooms?|parts?|levels?|sections?|rounds?)', 'match (?:3|three)(?: (?:games?|puzzles?))?', 'puzzlers?', 'sudoku', 'sokoban'],
    does: ['solv(?:e|es|ing) (?:\\w+ ){0,2}(?:puzzles?|riddles?)', 'match(?:es|ing)? (?:\\w+ ){0,3}(?:gems?|jewels?|cand(?:y|ies)|tiles)'],
    loose: ['puzzles?'],
  },
  carball: { named: ['car ?(?:ball|football|soccer)(?: games?)?'] },
  football: {
    named: ['(?:street )?(?:football|soccer)(?: (?:games?|match(?:es)?|parts?))?', 'penalty shoot ?outs?'],
    does: ['kick(?:s|ing)? (?:the |a )?balls? (?:into|in|at) (?:the |a )?(?:goals?|nets?)'],
  },
  cards: {
    named: ['cards? ?(?:games?|battles?|battlers?|duels?)', 'clash royale', 'deck ?build(?:ers?|ing)(?: games?)?', 'trading cards? games?'],
    does: ['build(?:s|ing)? (?:a |your |the )?(?:\\w+ )?decks?', 'play(?:s|ing)? (?:\\w+ )?cards', 'cards? (?:that|which|to) (?:\\w+ ){0,2}(?:move|summon|call|spawn|send|cast|command|attack)s?(?: \\w+){0,2}', 'cards (?:that )?(?:you|i|we|players) (?:draw|play)'],
    loose: ['cards?'],
  },
}
/** Counts beside cards alone. In a shooter an army is who one fights. */
const ARMY = '(?:move|send|command|lead|control|call)s? (?:\\w+ ){0,2}(?:arm(?:y|ies)|troops|units)'

/** Looks like a half and is none: what games of every kind have, and turns of phrase. */
const NEVER = [
  '(?:race|races|racing) (?:against|with) (?:the )?(?:time|clock)', '(?:football|soccer|penalty|free kick) shooters?', 'shoot(?:s|ing)? (?:the |a |for |at )*(?:balls?|goals?|hoops?|stars?|nets?)', 'jump scares?', 'build(?:s|ing)? (?:a|the|your) (?:team|name)', 'driv(?:e|es|ing) (?:the |your |all )*(?:enem(?:y|ies)|invaders?|monsters?) \\w+',
  '(?:weapon|gun|sword|car|card|kart) (?:shops?|stores?|skins?|packs?)', '(?:upgrade|reward|perk|power ?up|bonus|event) cards?', '(?:glue|water|tattoo|nail|speed|heat) guns?', 'gun ?men', '(?:abandoned|parked|burning|burnt|wrecked|police|old|broken) cars', 'race cars? (?:drivers?|parts)', 'runners? up', '(?:rum|gun|drug|bull|front|blade) runners?', 'missing (?:puzzle )?pieces?', 'jumping puzzles?', 'puzzle platformers?',
  'driv(?:e|es|ing) (?:\\w+ ){0,3}cars? out of', '(?:football|soccer|racing) (?:players?|stars?|teams?|clubs?|legends?|fans?|shirts?|heads?|hooligans?|ultras|coins?|referees?|mascots?)', '(?:on|in|at|inside|of) (?:a |an |the )?(?:\\w+ )?rac(?:e|ing) (?:tracks?|circuits?|arenas?)', 'puzzle pieces?',
]
const list = (words: string[]) => new RegExp(`(?<= )(?:${words.join('|')})(?= )`, 'g')
type Kind = 'named' | 'does' | 'loose'
/** What the page itself calls each of them is among the loose ones, so that its own line is read back as what it says. */
const READ = (Object.entries(HALVES) as [TemplateId, Speaks][]).flatMap(([side, { named, does = [], loose = [] }]) => (
  [['named', named], ['does', does], ['loose', [...loose, mixName(side).part.replace(/^the /, '')]]] as [Kind, string[]][]).flatMap(([kind, words]) => (words.length ? [{ side, kind, re: list(words) }] : [])))
const [never, army] = [list(NEVER), list([ARMY])]

/** "It should look like Minecraft" is about the look, and "Call of Duty graphics" too. */
const LOOKS_BEFORE = /(?:looks?|looking|drawn|graphics|style|styled|visuals?|art)(?: (?:just|a bit|exactly|kind of))? (?:like|of|as in|from)(?: in)? $/
const LOOKS_BEHIND = /^ (?:(?:like|style|styled|level|type|quality) )*(?:graphics|looks?|visuals?|art(?: style)?|style|styled|textures?|aesthetics?|skins?|characters?|vibes?|themes?|themed)(?= )/

/** How a finished game is drawn, which nobody can change. Read from its manifest, so a game that comes later needs no word here. */
const lookOf = (id: TemplateId): GameLook => templateManifest(id).look

/**
 * "A blocky shooter": our shooter is drawn like a photo and cannot be drawn in cubes, while the block world is made of them.
 * So a wish for cubes is a wish for that world, and it leads, wherever it has room for the kind of game that is wanted.
 * What is only about the figures or a thing is no such wish.
 */
const THINGS = '(?:enem(?:y|ies)|robots?|zombies|monsters?|aliens?|boss(?:es)?|characters?|figures?|people|men|heads?|guns?|weapons?|swords?|cars?|karts?|trees?|walls?|houses?|buildings?|platforms?|cover|logos?|hud|menus?|letters?|fonts?|cards?|coins?|tokens?)(?! (?:games?|fights?|fighting|rac(?:e|es|ing)|battles?|shooters?|worlds?) )'
const CUBES = [
  `(?<! (?:less|too|un) )(?:blocky|blockig\\w*|voxels?|pixelated|cubic(?:al|o|a)?|boxy|minecraft(?:y|ish)|klotzchen|кубическ[^ ]*|кубиках)(?! (?:\\w+ )?${THINGS} )`, '(?<=^ )blocky people', 'pixel (?:gun(?: 3d)?|cubes?)', '(?<= (?:in|inside) (?:a|the) )(?:block|cube) worlds?', `legos?(?! (?:\\w+ )?${THINGS} )`, '[^ ]*方块[^ ]*',
  `(?<! ${THINGS} (?:(?:that |which )?(?:is|are) )?)made (?:out )?of (?:\\w+ )?(?:voxels|cubes|blocks|legos?|bricks)`, 'everything (?:is )?(?:in )?(?:voxels|cubes|blocks|legos?)', '(?:map|world|arena|city|island) (?:is|are) (?:all |only |just |fully |full of |in |from |out of )*(?:voxels|cubes|blocks|legos?)(?! (?:away|high|long|wide) )', '(?:cubes|blocks) for everything', '(?:cubes?|blocks?) (?:graphics|styled?|looks?|visuals|art|aesthetics?)', 'worlds? (?:full )?of (?:cubes|blocks|voxels|legos?|bricks)',
  '(?:minecraft|lego) (?:like|styled?|type|graphics|looks?|visuals?|textures?|worlds?|art)', '(?:looks?|looking|styled?|graphics|visuals|drawn|estilo|stil|stile) (?:just |exactly |a bit )?(?:(?:like|of|as in|from) )?(?:in |a )?(?:minecraft|legos?)', 'world is minecraft',
]
/** These say less, so they count only for a kind that we have like a photo, which is as far from it as can be. */
const CUBES_THERE = [
  `(?:roblox|krunker)(?! (?:\\w+ )?${THINGS} )`, '(?<! (?:apartment|tower|office|city|prison|cell|flat|housing|engine|road) )(?:cubes?|blocks?)(?= (?:shooters?|fps|(?:battle )?royales?) )', '(?<! (?:build|building|play|playing|walls|forts|fight) )with (?:blocks|cubes)(?= (?:$|,))', `(?<= ${WITH} )(?:bloques|blocos|blocs|blocken|klotzen|cubos|cubes)`,
]
/** Titles that are two of our kinds at once, the one that leads first. */
const BOTH: [titles: string, main: TemplateId, second: TemplateId][] = [
  ['mad max|twisted metal|carmageddon|smash karts|crossout|(?:car|vehicle|vehicular) combat', 'racer', 'fps'], ['orcs must die', 'towers', 'slasher'], ['metal slug|cuphead|mega ?man', 'runner', 'fps'], ['ghostrunner', 'runner', 'slasher'],
  ['fortnite save the world', 'royale', 'towers'], ['clash royale', 'cards', 'towers'],
]

/** "Burn GOW" is a coin and no famous game. */
const TICKER = / (?:burns?|buys?|back|hold|earn|win) $/

/** These two are one game of ours already, or one is always a part of the other. */
const ONE_GAME: [TemplateId, TemplateId][] = [['fps', 'royale'], ['racer', 'motorsport'], ['racer', 'gunrace'], ['motorsport', 'gunrace'], ['fps', 'gunrace'], ['racer', 'boatrace'], ['motorsport', 'boatrace'], ['gunrace', 'boatrace'], ['racer', 'planerace'], ['motorsport', 'planerace'], ['gunrace', 'planerace'], ['boatrace', 'planerace'], ['racer', 'bikerace'], ['motorsport', 'bikerace'], ['gunrace', 'bikerace'], ['boatrace', 'bikerace'], ['planerace', 'bikerace'], ['racer', 'football'], ['racer', 'carball'], ['football', 'carball']]
export const isOneGame = (a: TemplateId, b: TemplateId) => ONE_GAME.some((p) => p.includes(a) && p.includes(b) && a !== b)

interface Half { side: TemplateId; kind: Kind; named: boolean; famous?: boolean; at: number; end: number; words: string }
type Span = Pick<Half, 'at' | 'end'>
const across = (a: Span, b: Span) => a.at < b.end && b.at < a.end

// ---- What is said about a half without asking for it -------------------------------------------------

/** Where a thought ends. What is not wanted in one says nothing about the next. */
const TURN = / (?:,|but|though|however)(?= )/g
const NO = '(?:no|not|never|nobody|no one|none|nothing|without|(?:don|doesn|didn|isn|aren|shouldn|mustn|couldn|wouldn|won|can) t|(?:shouldn|mustn|couldn|wouldn)t|cannot|nor|neither|hates?|dislikes?|avoid|(?:leave|leaves|leaving|keep|cut|take|taking) (?:\\w+ ){0,2}out|skip|remove|bans?|banned|forbids?|forbidden|instead of|rather than|except|minus|free of|ohne|keine?n?|nicht)'
const NO_BEFORE = new RegExp(` ${NO}(?= )`)
/** These say nothing against what follows: "not only a shooter", "do not crash while you shoot". */
const NO_HARM = / (?:not (?:just|only)|(?:never|don t|can t|cannot|do not) (?:stop\w*|end\w*|die|fall|crash|spill|touch|miss|lose|let|get)|no (?:limits?|mercy|time|escape|end|stops?))(?= )/g
const NO_BEHIND = /^(?: (?:are|is|would|should|must|will|shall|may|can)(?: be)? (?:not|never|forbidden|banned|boring|prohibited|disabled|unwanted|off|out)| (?:aren|isn|shouldn|mustn|won|don) t| (?:not allowed|forbidden|banned|prohibited|not wanted|not needed|never|no thanks|suck))(?= )/
/** Only what goes on with a list: "no guns, swords or puzzles". */
const LIST_ON = /^[ ,]*(?:(?:or|and|nor|any|the|a|an)[ ,]+)*$/

/** Whether somebody says that they do not want it. In doubt they do not, because a half that is built against their word is worse than one that is missed. */
function ruledOut(text: string, all: Span[]): (h: Span) => boolean {
  const ends = [0, ...[...text.matchAll(TURN)].map((m) => m.index), text.length], bare = text.replace(NO_HARM, (m) => ' '.padEnd(m.length, '·'))
  const parts = ends.slice(1).map((end, i) => ({ at: ends[i]!, end, no: -1 }))
  parts.forEach((p, i) => {
    const m = NO_BEFORE.exec(bare.slice(p.at, p.end)), first = all.filter((h) => h.at >= p.at && h.at < p.end).sort((a, b) => a.at - b.at)[0]
    p.no = m ? p.at + m.index : i && parts[i - 1]!.no >= 0 && first && text.startsWith(' ,', p.at) && LIST_ON.test(text.slice(p.at, first.at)) && all.some((h) => h.at > parts[i - 1]!.no && h.at < p.at) ? p.at : -1
  })
  return (h) => parts.some((p) => h.at >= p.at && h.at < p.end && ((p.no >= 0 && p.no < h.at) || NO_BEHIND.test(text.slice(h.end))))
}

/** The name of the coin, what it is compared with, who it is for and what somebody made before: none of these is in the game. */
const ASIDE = / (?:called|named|titled|(?:name|coin|token|ticker) is|name it|call it|for (?:the )?(?:fans|lovers|people|those|everyone|anyone|players)(?: (?:of|who|that))?|(?:better|harder|cooler|bigger|more fun) than|unlike|as good as|(?:my|our|the) (?:last|previous|other|old|first|next)(?: \w+)? (?:was|is|were)|used to (?:be|make|play))(?: (?!where|with|but|in|and|has|that)\w+){0,3} $/
const COIN_BEHIND = /^ (?:coins?|tokens?|ticker)(?= )/
/** "The enemies are race cars" is about how they look. */
const THEY_ARE = / (?!(?:players|drivers|racers) )\w+s are (?:the |a |like |all )?$/
/** Somebody else has it, or it is only there to get away from. */
const THEIRS = /(?<!(?: (?:fight|kill|shoot|beat|hit|slay|smash|slash|against)\w* (?:\w+ )?))(?: (?:enem(?:y|ies)|bosses|boss|monsters?|cops|police|guards?|zombies|knights?|warriors?|archers?|gangsters?|bandits?|troops|soldiers?|towers|figures?|guy|men|people)(?: (?:who|that|which))?)(?: (?:have|has|carry|use|hold))?(?: \w+)? $/
const FLEE = / (?:dodg(?:e|es|ing)|avoid(?:s|ing)?|escap(?:e|es|ing)|hid(?:e|es|ing)|flee|fleeing|running)(?: from)?(?: \w+){0,2} $/
/** "A sword as trophy" */
const AS_THING = /^ as (?:(?:a|an|the|my|your|secret) )*(?!weapons? )\w+/

/** "Cartes" are maps as well, and to survive or to build a house is in many games. */
const UNSURE_ABROAD: Partial<Record<TemplateId, RegExp>> = { cards: /^(?!.*(?:juego|jogo|jeu|gioco|spiel|игр|permainan|卡牌|カード|카드))/, blocks: /^(?!.*(?:blo[ck]|bloq|klotz|маинкрафт|кубик|блок|我的世界|方块|マイン|マイクラ|마인))/ }

/** Every place that speaks of a kind that is ready, in the order of the text. Null when it names one that we do not have. denied: kinds that are only spoken of to keep them out. */
function halvesIn(prompt: string, ready: readonly TemplateId[]): { text: string; found: Half[]; denied: TemplateId[]; cubes: Span | null; cubesThere: Span | null } | null {
  // A plus sign is a word here. For the kind of game it says nothing, so plan.ts leaves it out.
  const { text, hits } = hitsSaid(prompt.replace(/\s[+&]\s/g, ' plus '))
  const spans = (re: RegExp) => [...text.matchAll(re)].map((m) => ({ at: m.index, end: m.index + m[0].length }))
  const out = [...spans(never), ...hits.filter((h) => h.side === null)]
  const known = READ.flatMap(({ side, kind, re }) => spans(re).map((s) => ({ ...s, side, kind })))
  // A kind that is named in another language. Behind its word for "with" it is only a part, and a few of these words mean too much.
  const abroad = hits.filter((h) => h.abroad && !known.some((o) => across(o, h)) && !UNSURE_ABROAD[h.side as TemplateId]?.test(text.slice(h.at, h.end)))
    .map((h) => ({ at: h.at, end: h.end, side: h.side as TemplateId, kind: (new RegExp(` ${WITH} $`).test(text.slice(0, h.at)) ? 'does' : 'named') as Kind }))
  const ours = [...known, ...abroad]
  const all = [
    ...ours,
    // Its own name in the lists above says better what a famous game is about.
    ...hits.flatMap((h) => (h.famous && h.side && h.side !== 'other' && !ours.some((o) => o.kind === 'named' && o.side !== h.side && across(o, h)) ? [{ at: h.at, end: h.end, side: h.side, kind: 'named' as Kind, famous: true }] : [])),
  ].filter((h) => !('famous' in h) || (!TICKER.test(text.slice(0, h.at)) && !LOOKS_BEFORE.test(text.slice(0, h.at)) && !LOOKS_BEHIND.test(text.slice(h.end))))
  const found = all.filter((h) => !out.some((o) => across(o, h))
    // Inside a longer phrase for another kind: the shooter in "bubble shooter", the football in "football with cars".
    && !hits.some((o) => o.name && o.side !== h.side && across(o, h) && o.end - o.at > h.end - h.at && !JOINS.test(text.slice(o.at, o.end)) && !ours.some((x) => x.side === h.side && x.kind === 'named' && x.at <= o.at && o.end <= x.end))
    // Who solves a puzzle on the way plays no puzzle game, so there it is a deed and no name.
    && !(h.kind !== 'does' && all.some((o) => o.side === h.side && o.kind === 'does' && o.at < h.at && h.end <= o.end))
    && !all.some((o) => o.side !== h.side && across(o, h) && o.end - o.at > h.end - h.at && (o.kind !== 'loose' || h.kind === 'loose')))
  const isOut = ruledOut(text, all), first = Math.min(...found.map((h) => h.at))
  const isAside = (h: (typeof all)[number]) => {
    const before = text.slice(0, h.at), behind = text.slice(h.end), thought = before.slice(before.lastIndexOf(' , ') + 1 || 0)
    return ASIDE.test(` ${thought}`) || COIN_BEHIND.test(behind) || THEY_ARE.test(before) || (h.at > first && (LOOKS_BEHIND.test(behind) || ('famous' in h && h.side !== 'blocks' && /^ (?:worlds?|universe|setting)(?= )/.test(behind))))
      || (h.kind !== 'named' && (AS_THING.test(behind) || THEIRS.test(before) || FLEE.test(before)))
      // "A card game about football stars" is a card game.
      || (h.kind !== 'does' && all.some((x) => x.side !== h.side && x.kind === 'named' && x.end <= h.at && /^ about (?!.*(?: (?:,|where|but|with) ))/.test(text.slice(x.end, h.at))))
  }
  const wanted = found.filter((h) => !isOut(h))
  // Its name is there and we have no such game. What becomes of that is the question before the launch, see ask/kinds.ts.
  const missing = hits.some((h) => h.name && h.side && !ready.some((t) => t === h.side) && !found.some((f) => across(f, h)) && !isOut(h))
  if (missing) return null
  const halves = wanted.filter((h) => !isAside(h) && ready.includes(h.side)).map((h): Half => ({ side: h.side, kind: h.kind, named: h.kind === 'named', ...('famous' in h && { famous: true }), at: h.at, end: h.end, words: text.slice(h.at, h.end) })).sort((a, b) => a.at - b.at)
  const cube = (words: string[]) => spans(list(words)).find((c) => !ruledOut(text, [...all, c])(c) && !ASIDE.test(` ${text.slice(0, c.at)}`) && !COIN_BEHIND.test(text.slice(c.end))) ?? null
  return { text, cubes: cube(CUBES), cubesThere: cube(CUBES_THERE), found: halves, denied: [...new Set(found.filter(isOut).map((h) => h.side))].filter((t) => !halves.some((h) => h.side === t && h.kind !== 'loose')) }
}

// ---- Where the text says that it joins two things -------------------------------------------------------

const wordsIn = (s: string) => (s.match(/[^ ,]+/g) ?? []).length
const JOINS = / (?:mixed|mixes|combined|crossed|merged|fused|blended|meets|x|plus|(?:parts|elements|bits) of|half)(?= )/
const JOINS_BEFORE = / (?:(?:mix|mash ?up|combination|combo|blend|cross|crossover|hybrid)(?: of| between)|fusion(?: of| between| ,)?|combin(?:e|es|ing)|mix(?:es|ing)?|merg(?:e|es|ing)|fus(?:e|es|ing)|blend(?:s|ing)?)(?: \w+){0,2} $/
const JOINS_BEHIND = /^ (?:hybrid|mash ?up|mix|mixed|combined|combo|fusion|crossover|(?:all )?in one)(?= )/
/** a stands before b. */
function joined(text: string, a: Half, b: Half): boolean {
  const gap = text.slice(a.end, b.at)
  if (a.side === b.side || b.at < a.end || wordsIn(gap) > 6) return false
  return (JOINS.test(gap) && !/ , /.test(gap)) || (/ (?:and|with|plus|or|into|,)(?= )/.test(gap) && (JOINS_BEFORE.test(text.slice(0, a.at)) || JOINS_BEHIND.test(text.slice(b.end))))
}
/** The loose ones stay only where they are joined to another kind, and then they are as good as a name. */
/** "Puzzle, then parkour, then shooter": one of a list in which at least two others are named. */
function listed(text: string, h: Half, all: Half[]): boolean {
  const next = (a: Half, b: Half) => a.end <= b.at && /^ (?:(?:,|and|then|or) )+$/.test(text.slice(a.end, b.at))
  return new Set(all.filter((o) => o.named && o.side !== h.side).map((o) => o.side)).size > 1 && all.some((o) => o.named && o.side !== h.side && (next(o, h) || next(h, o)))
}
const settle = (text: string, all: Half[]) => all.flatMap((h) => (h.kind !== 'loose' ? [h] : listed(text, h, all) || all.some((o) => joined(text, o, h) || joined(text, h, o)) ? [{ ...h, named: true }] : []))

/** Whether the player does it: "you also fight with a sword", or an order at the start of a sentence. */
const DOER = / (?:you|i|we|players?|everyone|everybody|yourself|myself|he|she)(?: (?:can|could|may|might|will|must|have|has|to|also|then|just|even|still|sometimes|get|gets|and|or|yourself|myself|fight|run|walk|around|jump|in|play|use|swing|hold|carry|shoot|kill|move|with|a|an|the|\w+ly)){0,5} $/
const doesIt = (text: string, h: Half) => DOER.test(text.slice(0, h.at)) || / (?:you|i|we|players) /.test(h.words) || /(?:^| ,) $/.test(text.slice(0, h.at))

const REAL = / (?:realistic|realism|lifelike) /, SOFT = '(?:cartoon\\w*|toon|cute|clay|low poly)'
/** "With building like Minecraft" is about building, not about the world. */
const ONLY_BUILDING = [/ (?:build\w*|craft\w*|min(?:e|ing)|blocks|parts|elements|bits)(?: \w+){0,2} $/, /^ (?:building|crafting|mining|blocks|elements|parts)(?= )/] as const
const MOSTLY = '(?:mostly|mainly|primarily|above all|most of (?:the time|it)(?: (?:it is|it s|is))?)'

/** Which of two leads, by what the words say about it. a stands first in the text. */
function leads(text: string, a: Half, b: Half, found: Half[]): Half {
  for (const x of found.filter((h) => h.side === a.side || h.side === b.side)) if (new RegExp(` ${MOSTLY} (?:\\w+ ){0,2}$`).test(text.slice(0, x.at)) || new RegExp(`^ ${MOSTLY}(?= (?:,|$))`).test(text.slice(x.end))) return x.side === a.side ? a : b
  const between = text.slice(a.end, b.at)
  const only = (yes: boolean, look: GameLook) => (yes && (lookOf(a.side) === look) !== (lookOf(b.side) === look) ? (lookOf(a.side) === look ? a : b) : null)
  const real = () => only(REAL.test(text), 'real')
  // "Call of Duty but Minecraft": its name stands for the cubes, and only that world has them.
  const [cubes, other] = a.side === 'blocks' ? [a, b] : [b, a]
  if (cubes.side === 'blocks' && /minecraft/.test(cubes.words) && lookOf(other.side) === 'real' && fitOf('blocks', other.side) !== 'little' && !REAL.test(text) && !ONLY_BUILDING[0].test(text.slice(0, cubes.at)) && !ONLY_BUILDING[1].test(text.slice(cubes.end))) return cubes
  // "Football in Minecraft", and "add some parkour to a shooter".
  if (b.famous && / in $/.test(between)) return real() ?? b
  if (b.named && / (?:add|adding|put|bring)(?: \w+){0,2} $/.test(text.slice(0, a.at)) && / (?:to|into) (?:\w+ ){0,2}$/.test(between)) return b
  // "A parkour shooter" is a shooter: the last word says what it is. But "Minecraft racing" is Minecraft with races, and a battle royale is also a way to play another game.
  if (between === ' ' && a.named && b.named && !a.famous && a.side !== 'blocks' && a.side !== 'royale' && b.side !== 'royale' && !JOINS_BEHIND.test(text.slice(b.end))) return real() ?? b
  // "A cartoon shooter with tower defence": the shooter cannot be a cartoon, and the tower defence nearly is one.
  if (b.named && new RegExp(` ${SOFT} (?:\\w+ )?$`).test(text.slice(0, a.at)) && lookOf(a.side) !== 'soft' && lookOf(b.side) === 'soft' && fitOf(b.side, a.side) !== 'little') return b
  // "Guns in a racing game", and what is only a deed belongs into the game that has a name.
  if (b.named && / (?:in|into|inside) (?:a|an|the|my|your|this)(?: \w+){0,2} $/.test(between) && !/ , | (?:turn\w*|chang\w*) into /.test(between)) return (a.named ? real() : null) ?? b
  if (a.named !== b.named) return a.named ? a : b
  if (/ (?:with|where|but|also|plus|meets|and|x|has|have|that|or|then|mixed|combined|crossed|plus|half|parts|turns|becomes)(?= )/.test(between) && !/ , (?:\w+ ){6}/.test(between)) return a
  const rank = { well: 2, some: 1, little: 0 }
  return real() ?? only(/ (?:blocky|voxels?|pixel blocks) /.test(text), 'blocky')
    ?? (rank[fitOf(b.side, a.side)] > rank[fitOf(a.side, b.side)] ? b : a)
}

/** One for each kind: its name, or what stands first. */
function oneEach(found: Half[]): (Half & { points: number })[] {
  const best = new Map<TemplateId, Half & { points: number }>()
  for (const h of found) {
    const had = best.get(h.side)
    if (!had || (h.named && !had.named)) best.set(h.side, { ...h, points: (had?.points ?? 0) + (h.named ? 3 : 2) })
    else had.points += 0.5
  }
  return [...best.values()].sort((a, b) => a.at - b.at)
}
const leader = (text: string, all: Half[], found: Half[]) => all.slice(1).reduce<Half>((a, b) => (a.at < b.at ? leads(text, a, b, found) : leads(text, b, a, found)), all[0]!)

type Read = NonNullable<ReturnType<typeof halvesIn>>
/** A game that people know by its title and that is two of ours. Not when another kind is named: then it is only a world like that one. */
function titled({ text, found, denied }: Read, ready: readonly TemplateId[]): ReadMix | null {
  for (const [titles, main, second] of BOTH) for (const m of text.matchAll(list([titles]))) {
    const span = { at: m.index, end: m.index + m[0].length }, before = text.slice(0, span.at)
    if (![main, second].every((t) => ready.includes(t) && !denied.includes(t)) || ruledOut(text, [span])(span) || ASIDE.test(` ${before}`) || LOOKS_BEFORE.test(before) || / (?:in|from) (?:(?:a|an|the) )?$/.test(before) || LOOKS_BEHIND.test(text.slice(span.end).replace(/^ (?:style|styled|like)(?= )/, ''))) continue
    if (found.every((h) => !h.named || across(h, span) || h.side === main)) return { main, second, words: { main: m[0], second: m[0] } }
  }
  return null
}

/** A wish for cubes, met by the game that is made of them. The kind that would lead without it becomes the second. */
function inCubes(prompt: string, read: Read, found: Half[], ready: readonly TemplateId[]): ReadMix | null {
  const { text, cubes, cubesThere } = read, wish = cubes ?? cubesThere
  if (!wish || read.denied.includes('blocks')) return null
  const named = found.filter((h) => h.side !== 'blocks'), kind = named.length ? leader(text, oneEach(named), named) : kindBeside(text, wish, ready)
  if (!kind || lookOf(kind.side) === 'blocky' || (!cubes && lookOf(kind.side) !== 'real')) return null
  const rank = { well: 2, some: 1, little: 0 }
  const main = ready.filter((t) => lookOf(t) === 'blocky' && fitOf(t, kind.side) !== 'little').sort((a, b) => rank[fitOf(b, kind.side)] - rank[fitOf(a, kind.side)])[0]
  // A "block puzzle" is a puzzle with blocks in it, and no world of them.
  if (!main || (kind.side === 'puzzle' && /^block/.test(text.slice(wish.at, wish.end)))) return null
  const said = kindSaid(prompt)
  if (said.other || (said.alone && !ready.includes(said.template))) return null
  return { main, second: kind.side, words: { main: text.slice(wish.at, wish.end), second: kind.words } }
}
/** The kind that the rest of the text is about, where no half says it: "blocky sniper game", "last man standing, blocky graphics". */
function kindBeside(text: string, wish: Span, ready: readonly TemplateId[]): Half | null {
  const rest = `${text.slice(0, wish.at)}${text.slice(wish.end)}`, said = kindSaid(rest)
  if (!said.own || !(said.clear || said.alone) || !ready.includes(said.template) || said.template === 'blocks') return null
  const hit = hitsSaid(rest).hits.filter((h) => h.side === said.template).sort((a, b) => Number(b.name) - Number(a.name))[0]
  // Whoever fights, jumps or builds in a world of blocks plays that game. And the last one standing is one of its own matches.
  if (!hit || (!hit.name && lookOf(said.template) !== 'real') || (said.template === 'royale' && /^ (?:games?|worlds?|sandbox)(?= )/.test(text.slice(wish.end)))) return null
  return { side: said.template, kind: 'named', named: true, at: 0, end: 0, words: rest.slice(hit.at, hit.end) }
}

/** The two halves that the words speak of, main first, or null. Never with a game that is not ready. */
export type ReadMix = Pick<Mix, 'main' | 'second' | 'words'>
export function mixInWords(prompt: string, ready: readonly TemplateId[]): ReadMix | null {
  // The armed race is two of ours in one already, so whoever clearly means it wants no mix. "Mad max karts" is not that clear.
  if (ready.includes('gunrace')) { const said = kindSaid(prompt); if (said.clear && said.template === 'gunrace') return null }
  const read = halvesIn(prompt, ready)
  if (!read) return null
  const { text } = read, found = settle(text, read.found)
  if (found.some((h) => h.side === 'cards') && ready.includes('towers') && !found.some((h) => h.side === 'towers')) for (const m of text.matchAll(army)) found.push({ side: 'towers', kind: 'does', named: false, at: m.index, end: m.index + m[0].length, words: m[0] })
  const title = titled(read, ready) ?? inCubes(prompt, read, found, ready)
  if (title) return title
  const all = oneEach(found)
  if (all.length < 2) return null
  const main = leader(text, all, found)
  const goes = (h: Half) => {
    const pair = [main, h], has = (t: TemplateId) => pair.find((x) => x.side === t)
    if (h.side === main.side || isOneGame(main.side, h.side)) return false
    // Towers shoot by themselves. It is a mix when the player does it too.
    if (has('towers') && has('fps')) return has('fps')!.named || has('fps')!.words.startsWith('with ') || / (?:you|i|we|players?)(?: (?:can|also))* (?:walk|run|move|jump)s?(?: \w+){0,6} and (?:also )?shoot/.test(text) || / (?:you|i|we|player|players|yourself|myself)(?: \w+){0,2} (?:shoot|fire|hold|carry|aim|have|get|use)s?(?: \w+){0,4} /.test(text)
    // Whoever runs without end jumps as well.
    if (has('dash') && has('runner')) return pair.every((x) => x.named)
    if (h.named) return true
    // Only a deed from here on, so it has to be one that the main game has not got and that the player does.
    // Pieces of a world in blocks hold swords already, and whoever shoots, fights or races jumps as well.
    if (main.side === 'blocks' && h.side === 'slasher') return false
    if (h.side === 'runner' && ['fps', 'slasher', 'racer', 'royale'].includes(main.side)) return false
    // In football one shoots at the goal.
    if (h.side === 'fps' && ['football', 'carball'].includes(main.side) && /^shoot(?:s|ing)?$/.test(h.words)) return false
    if (h.side === 'dash' || (h.side === 'racer' && main.side === 'dash')) return false
    if (h.side === 'blocks' && main.side !== 'royale') return / (?:blocks|min(?:e|es|ing)|dig(?:s|ging)?)(?= )/.test(` ${h.words} `)
    if (!main.named && ['fps', 'slasher'].includes(main.side) && ['fps', 'slasher'].includes(h.side)) return false
    // Knights, guns and football stars are what a card, a tower or a stone can show.
    if (['towers', 'cards', 'puzzle'].includes(main.side) || (h.side === 'slasher' && ['fps', 'royale'].includes(main.side))) return ` ${h.words} `.match(army) !== null || /^with .*shooting$/.test(h.words) || doesIt(text, h)
    return true
  }
  const second = all.filter(goes).sort((a, b) => b.points - a.points || a.at - b.at)[0]
  if (!second) return null
  // Read as a whole it is clearly about something else, so these were only words in it.
  const said = kindSaid(prompt)
  if (said.other || (said.alone && !ready.includes(said.template)) || (said.clear && ![main.side, second.side].includes(said.template) && !isOneGame(said.template, main.side) && !isOneGame(said.template, second.side))) return null
  return { main: main.side, second: second.side, words: { main: main.words, second: second.words } }
}

/** Kinds the text speaks of only to keep them out. A model that names one of them as the second is not believed. */
export const deniedIn = (prompt: string, ready: readonly TemplateId[]): TemplateId[] => halvesIn(prompt, ready)?.denied ?? []

/**
 * What was read, with what the creator has decided about it. start: the base they chose. When it is one of the two it leads,
 * and with another one there is no mix. choice: what they pressed on the line, which counts only for this very pair.
 */
export function mixFor(read: ReadMix | null, by: { start?: TemplateId; choice?: MixChoice } = {}): Mix | undefined {
  if (!read || read.main === read.second) return undefined
  const both = [read.main, read.second], choice = by.choice && both.includes(by.choice.lead) ? by.choice : undefined
  if (by.start && !both.includes(by.start)) return undefined
  const main = by.start ?? choice?.lead ?? read.main
  if (main === read.main) return { ...read, fit: fitOf(main, read.second), ...(choice?.only && { only: true }) }
  return {
    main, second: read.main, turned: true, fit: fitOf(main, read.main), ...(choice?.only && { only: true }),
    ...(read.words && { words: { main: read.words.second, second: read.words.main } }),
  }
}
