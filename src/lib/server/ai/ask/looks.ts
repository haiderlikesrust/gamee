import type { GameLook } from '../../../types'

// How a game is drawn, and which words of a creator ask for it to be drawn another way. A look belongs to the finished game
// it starts from and no build can change it. So a wish for another one is named before the launch, and so is a wish against
// the look the game has. A thing or an enemy that is "blocky" or "cartoon" is no such wish: the builder can make that.
// All of it reads the text of evenly() in can.ts: small letters, no accents, signs only at the end of a part.

type Family = 'photo' | 'cubes' | 'pixel' | 'toon' | 'cute' | 'art'
/** What a look is already. Asked for, it says nothing new. Ruled out, it cannot be done. */
const IS: Record<GameLook, Family[]> = { soft: ['toon', 'cute'], real: ['photo'], blocky: ['cubes', 'pixel'] }
/** What it cannot be. A base with a new look brings its own row into play. */
const IS_NOT: Record<GameLook, Family[]> = { soft: ['photo', 'cubes', 'pixel', 'art'], real: ['cubes', 'pixel', 'toon', 'cute', 'art'], blocky: ['photo', 'toon', 'art'] }

/** For the page, behind "This game is drawn". */
const SHORT: Record<GameLook, string> = { soft: 'with soft, rounded shapes', real: 'like a photo', blocky: 'from blocks' }
export const lookSays = (look: GameLook) => `This game is drawn ${SHORT[look]}, and that stays. The AI comes as close to your wish as colours, light and shapes allow.`

const PICTURE = '(?:graphics?|visuals?|looks?|style|art(?: ?style)?|textures?|render\\w*|grafik\\w*|graficos?|graficas?|graphismes?|aspecto|stil)'
/** The same without "style", which can also mean how a game plays: "a fortnite style battle royale". */
const DRAWING = '(?:graphics?|visuals?|looks?|art(?: ?style)?|textures?|skins?|aesthetics?|grafik\\w*|graficos?|graficas?|graphismes?)'
const VERY = '(?:(?:very|super|really|highly|extremely|more|fully|as|hyper|ultra|sehr|muy|tres|muito) )*'
/** The adjectives of a look with their noun, and as a sentence about the picture. */
const pictured = (like: string) => [
  `(?:(?:with|in|using|and|mit|con|avec|com) )?(?:(?:a|an|the|eine[rnm]?|un|une|una) )?${VERY}${like} (?:\\w+ )?${PICTURE}`,
  `(?:(?:with|and|the|make) )*${PICTURE} (?!(?:and|but|with) )(?:(?!(?:not|no|never|nicht|pas|without) )\\w+ ){0,3}${VERY}${like}(?: as possible)?`,
]
const alone = (like: string) => `(?:and )?${VERY}${like}`
/** "Looks like Minecraft", "Forza graphics": a look that is said by the name of a game. */
const named = (games: string, style = false) => [
  `(?:(?:with|in|using|and) )?(?:the )?${games} (?:(?:style|styled|like|level|type|quality) )*${style ? `(?:${DRAWING}|style|styled)` : DRAWING}`,
  `(?:(?:that|which|it|should|must|and) )*(?:looks?|looking|drawn|${DRAWING}|${style ? 'style' : 'drawing'}) (?:(?:just|exactly|a bit|kind of|should be|are|is) )*(?:like|of|as in|from) (?:in )?(?:the )?${games}`,
]

const PHOTO = '(?:photo ?real\\w*|foto ?real\\w*|realistic|realism|lifelike|photo ?like|ultra ?real|real(?: ?life)? looking|realistas?|realistes?|realistisch\\w*)'
/** How something behaves is not how it is drawn. */
const BEHAVES = '(?! (?:\\w+ )?(?:physics|driving|handling|sounds?|recoil|ballistics|damage|weather|speeds?|controls?|movement|distances?|ai|behaviou?r|fisica|physik|physique|fahr\\w*))'
const ENGINES = '(?:unreal(?: engine)?(?: ?[345])?|ue ?[45]|aaa|next ?gen|ps ?5|real(?: life| world)?)'
const AT_THE_END = '(?= ?(?:[.,;:!?\\n]|$|(?:and|with|in|but|for|not) ))'
const CUBES = '(?:voxels?|blocky|blockig\\w*|lego)'
const PIXEL = '(?:pixel(?:s|ated)?(?: ?art)?|(?:8|16) ?bits?)'
const TOON = '(?:cartoon(?:s|ish|y)?|toon|low ?poly|cel ?shad(?:ed|ing)|clay(?:mation)?|comic(?: ?book)?|styli[sz]ed|pixar|disney)'
const CUTE = '(?:cute|kawaii|adorable|chibi)'
const ART = '(?:anime|manga|hand ?(?:drawn|painted)|water ?colou?rs?|wire ?frame|stick ?(?:figures?|man|men)|paper ?craft|origami|ghibli)'

interface Words { /** Wherever they stand. */ said: string[]; /** An adjective that can also belong to a thing. */ bare?: string }
const WORDS: Record<Family, Words> = {
  photo: {
    said: [
      ...pictured(PHOTO), ...named('(?:call of duty|cod|battlefield|gta(?: ?(?:5|6|v|vi))?|forza(?: horizon)?|gran turismo|need for speed|dark souls|elden ring|red dead(?: redemption)?(?: 2)?|the last of us|cyberpunk 2077|god of war|the witcher)'),
      '(?:looks? |(?:graphics?|visuals?) )(?:\\w+ ){0,2}like (?:in )?(?:real life|a (?:real )?(?:photo|film|movie)|reality)', '(?<=(?:games?|shooter|racing|racer|platformer|runner|royale|football|soccer) )like (?:in )?real life',
      `(?:(?:with|in|and) )?(?:the )?${ENGINES} (?:(?:level|style|like|type) )?(?:graphics?|visuals?|looks?|quality|grafik)`, `(?:(?:that|which|it|make it|must|should|has to|and) )*(?:looks?|looking) (?:(?:very|super|really|as|so|totally|completely) )*real${AT_THE_END}`,
      '(?:(?:in|with|on) )?(?:unreal engine(?: ?[345])?|ue ?[45])', 'aaa(?! ?(?:batter|meeting))', 'real ?life(?= cars?(?: |$))',
    ],
    bare: `${PHOTO}${BEHAVES}`,
  },
  cubes: {
    said: [...pictured('(?:voxels?|blocky|blockig\\w*|lego|cub(?:e|es|ic))'), ...named('(?:minecraft|mincraft|roblox|lego|krunker|pixel gun)', true), '(?:made|built) (?:out )?of (?:\\w+ )?(?:voxels|cubes|pixels|lego)', '(?:everything|world|all of it) (?:is |should be )?(?:made|built) (?:out )?(?:of|from) blocks'],
    bare: CUBES,
  },
  pixel: {
    said: [...pictured(`${PIXEL}(?! (?:music|sounds?|songs?|soundtrack|tunes?|beats?))`), ...named('(?:ps ?[12]|n ?64|nes|snes|game ?boy|sega|atari|nintendo|playstation 1)', true), '(?:(?:with|in) )?(?:80s|90s|old ?school|retro) (?:graphics?|visuals?)'],
    bare: `${PIXEL}(?! (?:music|sounds?|songs?|soundtrack|tunes?|beats?))`,
  },
  toon: { said: [...pictured(TOON), ...named('(?:fortnite|borderlands|overwatch|team fortress(?: 2)?|tf2|valorant|mario|zelda)'), 'soft and round(?:ed)?'], bare: `${TOON}(?! (?:courts?|pigeons?|pots?|pits?)(?![a-z]))` },
  // What is cute can be a teddy bear in any game. Only of the game itself it is a look.
  cute: { said: [...pictured(CUTE), `${CUTE}(?= (?:\\w+ )?(?:games?|shooters?|fps|battle royale|royale|football|soccer|car (?:soccer|football)|racing|racers?|runners?|platformers?)(?![a-z]))`] },
  art: { said: [...pictured(ART), ...named('(?:genshin(?: impact)?|initial d|naruto|dragon ?ball|cuphead|paper mario)', true)], bare: ART },
}
const compile = (words: string[]) => new RegExp(`(?<![a-z0-9'])(?:${words.join('|').replaceAll(' ', ' +').replaceAll(' +?', ' *')})(?![a-z0-9'])`, 'g')
const FIND = Object.fromEntries(Object.entries(WORDS).map(([f, w]) => [f, { said: compile(w.said), bare: w.bare ? compile([alone(w.bare)]) : null }])) as Record<Family, { said: RegExp; bare: RegExp | null }>
/** "Without blocks" of a world that is made of them. */
const NO_CUBES = compile(['blocks?(?! (?:puzzles?|breaking|placing|the)(?![a-z]))', 'cubes?'])

// ---- What an adjective belongs to -----------------------------------------------------------------------

/** What hangs on a wall or stands in a menu. */
const SMALL = /^(?:logos?|icons?|hud|menus?|letters?|fonts?|posters?|banners?|stickers?|title|badges?|signs?|cover|coins?|water|blood|books?|stores?|shops?|museum|convention|con)$/
const SOMEBODY = /^(?:enemy|hero|heroine|character|figure|boss|monster|robot|zombie|person|man|woman|girl|boy|guy|animal|duck|dog|cat|frog|bear|bird|chicken|cow|pig|horse|dragon|monkey|penguin|mascot|gun|weapon|sword|car|tree|house|villain|villains?)$/
const THE_GAME = /^(?:games?|shooters?|fps|battle|royale|rac\w+|karts?|runners?|platformers?|parkour|puzzles?|football|soccer|fight\w*|hack|slash\w*|towers?|defen[cs]e|cards?|survival|craft\w*|arena|worlds?|cit(?:y|ies)|towns?|islands?|maps?|levels?|adventure|rpg|war|arcade|sim\w*|tennis|endless)$/
const JOINS = /^(?:and|or|but|with|in|on|of|for|to|where|that|which|like|about|against|vs|versus|at|from|by|as|is|are|please|not|no|mit|und|con|y|avec|et|com|e|the|a|an|my|so|if|you)$/
const MANY = /^(?!graphics$|visuals$|textures$|looks$|vibes$|shapes$|streets$|landscapes$|always$|races$)[a-z]{2,}[^suia]s$/
/** "A shooter against cartoon ducks", "a pixel art logo": the thing is drawn that way, and not the game. */
function isOfAThing(low: string, at: number, end: number, family: Family): boolean {
  const next = (/^[a-z0-9' ]*/.exec(low.slice(end))![0]).trim().split(/ +/).filter(Boolean).slice(0, 2)
  if (next[0] && (SMALL.test(next[0]) || (next[1] && SMALL.test(next[1]) && !JOINS.test(next[0]) && !THE_GAME.test(next[0])))) return family !== 'photo' || !/^(?:water|blood)$/.test(next[0])
  // A photo is drawn the same for all of it, so realistic cars are a realistic game.
  if (family === 'photo') return false
  // "An anime sword game": what stands right in front of the game belongs to the game.
  if (next[1] && !JOINS.test(next[0]!) && THE_GAME.test(next[1])) return false
  // All the people in it are more than a thing: "a shooter with blocky characters".
  if (/^(?:characters|figures|people|players|skins)$/.test(next[0] ?? '')) return false
  for (const w of next) {
    if (JOINS.test(w) || THE_GAME.test(w)) return false
    if (SOMEBODY.test(w) || MANY.test(w)) return true
  }
  return !next.length && /(?:^| )(?:against|kill(?:s|ing)?|shoot(?:s|ing)?|fight(?:s|ing)?|hunt(?:s|ing)?) +$/.test(low.slice(0, at))
}

/** "Our coin is called BLOCKY", "VOXEL is my coin" */
const IS_NAMED = /(?:called|named|(?:name|coin|token|ticker) (?:is|will be)|(?:coin|token|ticker)) *$/, COIN_BEHIND = /^ *(?:(?:is|will be) (?:the |my |our )?(?:name of (?:the |my |our )?)?)?(?:coin|token|ticker)(?![a-z])/
const REFUSED = /(?:(?:i|we|it|that|should|must|shall|is|be|really|please|but|and|the|do) +)*(?:no|not|never|without|don ?'?t|isn ?'?t|sin|sans|pas de|ohne|kein\w*|nicht|sem)(?: +(?!but |just |only |and |with )[a-z]+){0,2} +$/

export interface LookHit { at: number; end: number }
/** Every wish for another look in it, and every one against the look it has. off: whether what stands at a place is not wanted. */
export function looksIn(low: string, look: GameLook, off: (at: number) => boolean): LookHit[] {
  const placesOf = (re: RegExp | null) => (re ? [...low.matchAll(re)].map((m) => ({ at: m.index, end: m.index + m[0].length })) : [])
  const inFamily = (f: Family): LookHit[] => { const said = placesOf(FIND[f].said).filter((h) => !SMALL.test(/^ +([a-z]+)/.exec(low.slice(h.end))?.[1] ?? '')); return [...said, ...placesOf(FIND[f].bare).filter((h) => !said.some((s) => s.at < h.end && h.at < s.end) && !isOfAThing(low, h.at, h.end, f))] }
  // "For my doge coin with cartoon graphics" is about the game again.
  const isName = (h: LookHit) => (!/^(?:with|in|using|and|that|which) /.test(low.slice(h.at)) && IS_NAMED.test(low.slice(Math.max(0, h.at - 40), h.at))) || COIN_BEHIND.test(low.slice(h.end))
  const wanted = IS_NOT[look].flatMap(inFamily).filter((h) => !off(h.at))
  const refused = [...IS[look].flatMap(inFamily), ...(look === 'blocky' ? placesOf(NO_CUBES) : [])].filter((h) => off(h.at)).map((h) => ({ at: h.at - (REFUSED.exec(low.slice(0, h.at))?.[0].length ?? 0), end: h.end }))
  const all = [...wanted, ...refused].filter((h) => !isName(h)).sort((a, b) => a.at - b.at || b.end - a.end)
  // "Anime pixel graphics" are two families in the same words.
  return all.filter((h, i) => !all.some((x, k) => k !== i && x.at <= h.at && h.end <= x.end && (k < i || x.end - x.at > h.end - h.at)))
}

// ---- From where it is seen ------------------------------------------------------------------------------

export type View = 'eyes' | 'behind' | 'above' | 'side'
const SEEN: Record<View, string> = { eyes: 'through the eyes of the player', behind: 'from behind the player', above: 'from above', side: 'from the side' }
const VIEWS: [View, RegExp][] = [
  ['above', /(?<![a-z])(?:top ?down|twin ?stick|isometric|bird ?'?s? ?eye(?: view)?|(?<=(?:games?|shooter|fps|racing|racer|football|soccer|royale|platformer|fighting|runner) )from above|over ?head (?:view|camera)|(?:seen|viewed|view|camera|look(?:s|ing)?(?: down)?) (?:is )?(?:straight )?from above|von oben|vue de dessus|vista (?:aerea|desde arriba))(?![a-z])/],
  ['side', /(?<![a-z])(?:side ?scroll\w*|side(?: on)? view|(?<=(?:games?|shooter|fps|racing|racer|football|soccer|royale|platformer|fighting|runner) )from the side|(?:seen|viewed|view|camera) from the side)(?![a-z])/],
  ['eyes', /(?<![a-z])(?:first ?person|1st person|(?:from|in|inside) (?:the |a )?cockpit(?: view)?|cockpit (?:view|camera)|ego ?perspe\w+)(?![a-z])/],
  ['behind', /(?<![a-z])(?:third ?person|3rd person|over the shoulder)(?![a-z])/],
]
/** Nobody has tried it for every game, so the page promises nothing and refuses nothing. has: how this game is seen, and the second half of a mix. */
export function viewWished(low: string, off: (at: number) => boolean, has: (View | undefined)[]): { at: number; end: number; says: string } | null {
  if (!has[0]) return null
  for (const [view, re] of VIEWS) {
    const m = re.exec(low)
    if (m && !has.includes(view) && !off(m.index)) return { at: m.index, end: m.index + m[0].length, says: `The starting game is seen ${SEEN[has[0]]}. The AI is told your wish and tries it, but the view can stay as it is.` }
  }
  return null
}
