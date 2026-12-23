import { templateFromWords } from './plan'

// Whether a prompt asks for card packs. People never say "Collector Crypt" in the
// same way twice: they rip, open and pull packs, boosters and slabs, in several
// languages. A game that is about cards does not ask for any of it.

const A = '(?:an?|the|some|one|two|three|another|more|his|her|their|your|my|new|real|random|rare|free|of|un|una|unos|unas|el|la|los|las|sus?|des|les|le|du|de|ses|ein|eine|einen|die|das|den|ihre?|um|uma|uns|os|as|seus?|card|cards|trading|collectibles?|collectors?|graded|pokemon|tcg|booster|cartas?|cartes?|karten|sammelkarten)'
const PACK = '(?:(?:card|booster|sammelkarten|karten)?packs?|boosters?|booster ?box(?:es)?|slabs?|sobres?|paquetes?|paquets?|sachets?|pacotes?|envelopes?|packungen|packung|packchen|kartenpackchen)'
const OPEN = '(?:rip(?:s|ped|ping)?|open(?:s|ed|ing)?|pull(?:s|ed|ing)?|crack(?:s|ed|ing)?|tear(?:s|ing)?|unbox(?:es|ing)?|unwrap(?:s|ping)?|bust(?:s|ing)?|buy(?:s|ing)?|abr(?:e|es|en|ir|imos|iendo|em|indo|a|an)|ouvr(?:e|es|ez|ent|ir|ant)|dechir(?:e|er|ez|ent)|offne(?:t|n|st)?|aufmach(?:en|t)|zieh(?:t|en))'

/** Nothing else can be meant. */
const SURE = [
  'collectors? ?crypt', 'card ?packs?', 'booster ?(?:packs?|box(?:es)?)', 'packs? of (?:\\w+ )?cards', 'pack ?(?:openings?|rips?|ripping|breaks?)', '(?:rip|open)(?: and (?:rip|open))? (?:and ship|n ship)',
  'graded (?:\\w+ )?cards?', '(?:psa|bgs|cgc)(?: \\d+)?(?: cards?| graded| slabs?)?', 'slabs', 'tcg packs?', 'real (?:pokemon |trading |collectible )?cards',
  `pokemon (?:tcg |card )?(?:${PACK}|cards?(?! (?:games?|battles?|battlers?|duels?|rpgs?|decks?)))`,
  'sobres? de (?:cartas|cromos)', 'cartas? (?:graduadas?|gradeadas?|certificadas?)', 'boosters? de cartes', 'cartes? gradees?', '(?:sammel)?kartenpack(?:s|ungen|ung|chen)?', 'gegradete karten', 'boosterpacks?',
  'pacotes? de (?:cartas|figurinhas)', 'boosters? de cartas',
  `${OPEN} (?:${A} ){0,4}${PACK}`, `(?:${A} )?${PACK} (?:offnen|aufreissen|aufmachen|ziehen|zu offnen|abrir)`,
]
/** Also what a card game is made of, so it only counts in a game that is about something else. */
const LIKELY = ['(?:trading|collectible|collectable) cards?(?! (?:games?|battles?|battlers?|duels?|rpgs?|decks?))', 'cartas (?:coleccionables|intercambiables|colecionaveis)', 'cartes a (?:collectionner|echanger)', 'sammelkarten']
/** Things called packs that have no cards in them. */
const OTHER = '(?:health|power|ammo|weapon|jet|back|battery|med|medical|food|fuel|sound|texture|starter|wolf|ice|six|resource|supply|energy|item|skin)'
const NOT = /(?: no| not| non| never| without| dont| don t| nothing| skip| avoid| nunca| sin| ningun\w*| nada de| ohne| nie| niemals| kein\w*| sans| jamais| aucun\w*| pas de| sem| nem| nenhum\w*) (?:\w+ ){0,3}$/

const words = (list: string[]) => new RegExp(`(?<= )(?:${list.join('|')})(?= )`, 'g')
const [sure, likely, other] = [words(SURE), words(LIKELY), new RegExp(`${OTHER} ?packs?`)]

const NAMES = '(?:jupiter|collectors? ?crypt)'
const asking = words(SURE), brands = words(['collectors? ?crypt', `${NAMES}(?: (?:and|with) ${NAMES})+`])
const without = (plain: string, re: RegExp) => plain.replace(re, '').replace(/ {2,}/g, ' ')
/** A crypt and a planet are places in a game, but not in these names. */
export const withoutBrands = (plain: string) => without(plain, brands)
/** A prompt without the words about packs. They say what players can open, and not what kind of game it is. */
export const withoutPacks = (plain: string) => without(plain, asking)

export function wantsPacks(prompt: string): boolean {
  // A sentence of its own keeps "no" where it belongs.
  const parts = prompt.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ß/g, 'ss').split(/[.!?;,:()\n]+/).map((s) => ` ${s.replace(/[^a-z0-9]+/g, ' ').trim()} `)
  const asked = (re: RegExp) => parts.some((p) => [...p.matchAll(re)].some((m) => !NOT.test(` ${p.slice(0, m.index)}`) && !other.test(m[0]) && !new RegExp(`${OTHER} $`).test(p.slice(0, m.index))))
  if (asked(sure)) return true
  const game = asked(likely) && templateFromWords(prompt)
  return !!game && !(game.template === 'cards' && game.clear)
}

/** A pack in a sentence, with the verb in front of it or behind, for the rule reader. In lower case without accents. */
export const PACK_IN_A_SENTENCE = `(?:${OPEN} )?(?:${A} )*(?:${PACK})(?: (?:de|of) (?:${A} )*(?:cards?|cartas?|cartes?|cromos|figurinhas))?(?: (?:offnen|aufreissen|aufmachen|ziehen|offnet|aufreisst|aufmacht))?`
