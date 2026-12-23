import type { Moment } from '../../../types'
import { Clause, PEOPLE, setOf, SMALL } from './words'

// Finds the moment of a game that a sentence means. Both are turned into the same
// few ideas: "someone kills the boss", "wenn der Endgegner besiegt ist" and the
// label "a boss is beaten" are all "boss" and "done". A word that fits nothing
// stops it, because a wrong moment is worse than none.

/** idea, and how it is said. The first ones are taken first, so longer phrases stand before their words. */
const IDEAS: [string, string][] = [
  ['weak', '(?:health|life) (?:is |gets |runs |falls )?(?:very |nearly |almost )?(?:low|gone|empty)|low (?:on )?health|(?:nearly|almost) dead|poca (?:vida|salud)|peu de (?:vie|sante)|wenig (?:leben|gesundheit)|pouca vida'],
  ['dawn', '(?:surviv\\w*|gets? through|makes? it through) (?:(?:a|the|one|another|every|each) )?nights?|nights? (?:is |are )?(?:survived|over)|(?:morning|dawn|daybreak|sunrise)(?: (?:comes|breaks|arrives))?|sun (?:rises|comes up)|sobreviv\\w* (?:a )?(?:la |una )?noche|amanec\\w*|surviv\\w* (?:a )?(?:la |une )?nuit|(?:die|eine) nacht (?:uberleb\\w*|ubersteh\\w*)|(?:der )?morgen (?:kommt|graut)|sobreviv\\w* (?:a )?(?:uma )?noite'],
  ['night', 'nights?|nightfall|(?:gets?|goes|turns) dark|sun (?:goes down|sets)|noches?|anochec\\w*|nuits?|nachte?|noites?|anoitec\\w*'],
  ['clean', "clean|flawless(?:ly)?|unhurt|untouched|without (?:a |any |getting |being |taking (?:a |any )?|losing )?(?:scratch|crash(?:es|ing)?|damage|hit|hurt|health)|no damage|sin (?:recibir )?(?:dano|golpes|chocar)|sans (?:prendre de |une )?(?:degats|egratignure|accident)|ohne (?:schaden|treffer|unfall|crash)|sem (?:levar |tomar )?(?:dano|bater)|(?<=(?:vuelta|volta|oleada|onda)s? )limp\\w+|(?<=(?:tour|vague)s? )propres?|sauber\\w*"],
  ['chain', "(?:kill ?)?streaks?|combos?|chains?|multi ?kills?|in a row|without a break|cadenas?|seguid[oa]s|de suite|d'affilee|hintereinander|in folge|ketten?|sequencias?"],
  ['headshot', "head ?shots?|shots? (?:in|to) the head|(?:tiros?|disparos?) (?:en|a) la cabeza|tirs? (?:dans|en pleine|a) la tete|kopfschus\\w*|kopfschuss\\w*|tiros? na cabeca"],
  ['podium', '(?:finish\\w* )?(?:(?:in|on) )?(?:the )?(?:podiums?|podios?|top (?:three|3)|first three)'],
  ['win', 'wins?|won|winning|winners?|ganador(?:es)?|gagnants?|gewinner|vencedor(?:es)?|victor(?:y|ies)|(?:first|1st) place|(?:comes?|finish(?:es)?) (?:first|1st)|ganas?|ganan|ganar|gane|victorias?|primer lugar|gagnes?|gagnent|gagner|victoires?|premiere place|gewinnst|gewinnt|gewinnen|gewonnen|sieg|ersten platz|ganha|ganham|ganhar|vitorias?|primeiro lugar'],
  ['lead', '(?:takes? |gets? |is in |goes into )?(?:the )?lead|(?:toma|prend|ubernimmt|assume) (?:la |die |a )?(?:delantera|tete|fuhrung|lideranca)'],
  ['overtake', '(?:overtak\\w*|passes?|passing) (?:an?other |a |an )?(?:racers?|cars?|karts?|drivers?|rivals?)|overtak\\w*|moves? up a place|passes? (?:a|another|someone|somebody|an?other) ?(?:racer|car|kart|driver|rival)?|adelanta\\w*|double(?:nt|r)?|depasse(?:nt|r)?|uberhol\\w*|ultrapassa\\w*'],
  ['come', 'arrives?|appears?|comes|shows? up|spawns? in|aparece\\w*|apparait|apparaissent|erscheint|kommt|auftaucht|aparecer|surge'],
  ['win', '(?:vences?|vencem|vencer|venceu) (?:a |la |uma |una )?(?:corrida|carrera)'],
  ['done', 'beats?|beaten|beating|defeat\\w*|kill(?:s|ed|ing)?|slay\\w*|slain|slew|destroy\\w*|dies|died|dead|(?:shot |goes |taken |is )?down|(?:take|takes|taking|taken) (?:down|out)|eliminat\\w*|shoots? down|blows? up|clear(?:s|ed|ing)?|complet\\w*|finish(?:es|ed|ing)?|surviv\\w*|gets? through|over|'
    + 'derrot\\w*|vence\\w*|vencid[oa]|matas?|matan|matar|mates?|muere|muerto|elimin\\w*|abat\\w*|termin\\w*|supera\\w*|acaba\\w*|limpia\\w*|sobreviv\\w*|'
    + 'bats?|battre|battu|battent|battus|vainc\\w*|vainqu\\w*|tue|tues|tuer|tuent|meurt|finit|fini|finie|finir|nettoy\\w*|surviv\\w*|'
    + 'besieg\\w*|totest|totet|toten|getotet|schlagst|schlagt|schlagen|geschlagen|erledig\\w*|stirbt|vernichtet|schafft|geschafft|schaffen|abgeschlossen|abschliesst|beendet|uberlebst|uberlebt|uberleben|uberstanden|'
    + 'matam|matou|morre|mort[oae]s?|conclu\\w*|limpar|passa'],
  ['reach', 'reach(?:es|ed|ing)?|gets? to|makes? it to|alcanza\\w*|llega(?:n|r)? a|atteint|atteindre|erreicht|erreichen|chega(?:m|r)? (?:a|ao|na|no)|atinge\\w*'],
  ['take', 'takes?|taken|taking|took|picks?(?: up)?|picked(?: up)?|picking up|collect\\w*|grabs?|grabbed|finds?|found|finding|recog\\w*|coge\\w*|agarra\\w*|encuentra\\w*|encontra\\w*|recolecta\\w*|ramass\\w*|prend|prendre|trouve\\w*|recuper\\w*|sammelt|sammeln|aufsammelt|eingesammelt|gesammelt|nimmt|findet|finden|gefunden|pega|pegar|coleta\\w*'],
  ['catch', 'catch(?:es|ing)?|caught|atrapa\\w*|attrape\\w*|fangt|fangen|gefangen|apanha\\w*'],
  ['break', 'breaks?|broken|breaking|smash\\w*|shatter\\w*|rompe\\w*|roto|brise\\w*|casse\\w*|zerbricht|zerbrochen|quebra\\w*'],
  ['burn', 'lights?|lit|lighting|burns?|burning|ignit\\w*|encend\\w*|encien\\w*|allum\\w*|anzund\\w*|angezundet|entzund\\w*|brennt|brennen|acend\\w*'],
  ['take', 'digs?|dug|digging|mined|mining|mines?(?= (?:gold|opals?|ore|iron|coal|copper|stone))|(?:ex)?cava\\w*|creus\\w*|grabt|graben|ausgegraben'],
  ['cave', 'caves?|caverns?|mines?|cuevas?|cavernas?|minas?|grottes?|hohlen?'],
  ['boss', 'boss(?:es)?|jefes?(?: final(?:es)?)?|chefes?|chefao|chefoes|chefs?|endgegner\\w*|endbosse?s?'],
  ['health', 'health ?(?:packs?|kits?)|med ?kits?|first aid(?: kits?)?|botiquin(?:es)?|trousses? de soin|verbandskasten|kits? medicos?'],
  ['enemy', 'enem(?:y|ies)|foes?|monsters?|baddies|bad guys?|opponents?|enemigos?|monstruos?|ennemis?|monstres?|gegnern?|feinde?n?|inimigos?|monstros?|kills?'],
  ['wave', 'waves?|oleadas?|hordas?|hordes?|vagues?|wellen?|ondas?'],
  ['level', 'levels?|stages?|niveles|nivel|niveaux?|fases?|niveis|trays?|puzzles?|bandejas?|plateaux?|tabletts?|tabuleiros?'],
  ['lap', 'laps?|vueltas?|tours?|runden?|voltas?'],
  ['race', 'races?|carreras?|courses?|rennens?|corridas?'],
  ['drift', 'drift(?:s|ed|ing)?|derrap\\w*|derapages?|driftet|driften'],
  ['perfect', 'perfect(?:ly)?|perfect[oa]s?|parfaite?s?|perfekte?[rsn]?|perfeit[oa]s?'],
  ['coin', 'coins?|monedas?|pieces?|munzen?|moedas?'],
  ['gem', 'gems?|diamonds?|jewels?|gemas?|gemmes?|diamantes?|edelsteine?n?|juwelen?'],
  ['camp', 'camps?|campamentos?|campements?|lagern?|acampamentos?'],
  ['tower', 'towers?|torres?|torri|turme?n?'], ['gate', 'gates?|puertas?|portes?|portao|stadttor|tor'], ['duel', 'duels?|duelos?|duells?|duellen?|duelli?'], ['creature', 'creatures?|criaturas?|kreaturen?'],
  ['barrel', 'barrels?|barril(?:es)?|barris|tonneaux?|fasser|fass'], ['drone', 'drones?|drohnen?'], ['axe', 'axes?|hachas?|haches?|axte?n?|machados?'],
  ['shield', 'shields?|escudos?|boucliers?|schilde?|schilds'], ['box', 'box(?:es)?|crates?|cajas?|boites?|kisten?|caixas?'], ['trick', 'tricks?|stunts?|trucos?|figures?|manobras?'],
  ['fall', 'falls?(?: off| down)?|fell(?: off)?|falling|se cae|cae|caer|tombe\\w*|fallt|runterfallt|herunterfallt|cai|cair'], ['parry', 'parr(?:y|ies|ied|ying)|blocks? a blow|bloquea un golpe|pariert'],
  ['hit', 'hits?|blows?|golpes?|coups?|treffern?|golpe'], ['best', 'best|record|mejor|meilleur|beste[nr]?|melhor'],
  ['n3', 'three|3|tres|trois|drei'], ['n5', 'five|fifth|5|5th|cinco|quinto|quinta|cinq|cinquieme|funf|funften?'], ['n10', 'ten|10|diez|dix|zehn|dez'], ['n20', 'twenty|20|veinte|vingt|zwanzig|vinte'],
]
/** Said about nearly everything, so it never decides. */
const EMPTY = setOf(PEOPLE, SMALL, 'time times gets get got getting make makes made making land lands landed landing score scores scored perform performs do does pull pulls off manage manages achieve achieves successfully goes go let loose another more by gives give '
  + 'every each per pro one any whole after through again when if once happen happens happened occurs consigue hace logra cada fait reussit obtient chaque macht jede jeder jedes schafft faz consegue nach apres tras despues depois new next')

const stem = (w: string) => { const s = w.replace(/ies$/, 'y').replace(/(?:ing|ed|es|s|e)$/, ''); return (s.length < 3 ? w : s).replace(/([bdgklmnprt])\1$/, '$1') }

/** The ideas in a sentence. A word nobody knows counts as an idea of its own. */
export function concepts(c: Clause): Set<string> {
  // One space between two words again, where others have been taken out.
  const s = new Clause(c.low.replace(/\s+/g, ' ')), out = new Set<string>()
  for (const [idea, said] of IDEAS) if (s.take(said)) { out.add(idea); s.drop(said) }
  for (const w of s.left(EMPTY)) out.add(/^\d+$/.test(w) ? `n${w}` : stem(w))
  // "Every kill" is every enemy.
  if (out.has('enemy') && out.size === 1 && /\bkills?\b/.test(c.low)) out.add('done')
  if (out.has('done') && out.size === 1 && /\bkill/.test(c.low)) out.add('enemy')
  return out
}

/** What a game never has to be told, because it goes without saying. */
const WEAK = new Set(['done', 'take'])
const same = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((x) => b.has(x))
const inside = (a: Iterable<string>, b: ReadonlySet<string>) => [...a].every((x) => b.has(x))

/** Whether it says what happens, and not just to whom. */
export const hasVerb = (said: ReadonlySet<string>) => ['done', 'take', 'come', 'reach', 'win', 'break', 'catch', 'overtake', 'lead', 'fall', 'parry', 'headshot', 'burn', 'dawn', 'weak'].some((v) => said.has(v))

/** The key of the moment that is meant, or null when none is, or two are about as likely. */
export function momentFor(said: ReadonlySet<string>, moments: readonly Moment[]): string | null {
  if (!said.size) return null
  // "Attraper une gemme" is to pick it up, unless the game has something to catch.
  if (said.has('catch') && !moments.some((m) => known(m.label).has('catch'))) said = new Set([...said].map((x) => (x === 'catch' ? 'take' : x)))
  const verb = hasVerb(said)
  const found = moments.filter((m) => !m.key.startsWith('rule-')).flatMap((m) => {
    const key = known(m.key.replaceAll('-', ' ')), label = known(m.label)
    const all = new Set([...key, ...label])
    if (!inside(said, all)) return []
    if (same(said, key)) return [{ m, score: 4 }]
    if (same(said, label)) return [{ m, score: 3 }]
    // An enemy is beaten by a headshot. Nobody says both.
    const needed = (ideas: Set<string>) => [...ideas].filter((x) => !(x === 'enemy' && ideas.size > 2) && !(x === 'race' && ideas.has('win')) && !(!verb && WEAK.has(x)))
    const [k, l] = [needed(key), needed(label)]
    if (k.length && inside(k, said)) return [{ m, score: 2 }]
    return l.length && inside(l, said) ? [{ m, score: 1 }] : []
  }).sort((a, b) => b.score - a.score)
  return found[0] && found[0].score > (found[1]?.score ?? 0) ? found[0].m.key : null
}

const read = new Map<string, Set<string>>()
function known(text: string): Set<string> {
  let ideas = read.get(text)
  if (!ideas) { if (read.size > 2000) read.clear(); read.set(text, ideas = concepts(Clause.of(text))) }
  return ideas
}
