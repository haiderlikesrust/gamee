import type { Moment } from '../../../types'
import { Clause, PEOPLE, setOf, SMALL, toNumber } from './words'

// Finds the moment of a game that a sentence means. Both are turned into the same
// few ideas: "someone kills the boss", "wenn der Endgegner besiegt ist" and the
// label "a boss is beaten" are all "boss" and "done". A word that fits nothing
// stops it, because a wrong moment is worse than none.

export const MOBS = 'zombies?|aliens?|goblins?|skeletons?|(?:ro)?bots?|soldiers?|soldados?|soldats?|soldaten?|orcs?|demons?|vampires?|bandits?|mutants?|ghosts?|ghouls?|mumm(?:y|ies)|trolls?|ogres?|cultists?|clowns?|rats?|spiders?|bugs?|wol(?:f|ves)|sharks?|nazis?|thugs?|gangsters?|cops?|raiders?|invaders?|attackers?|hostiles?|minions?|mobs?|creeps?|dinosaurs?|dinos?|raptors?|slimes?|imps?|werewol(?:f|ves)|cyborgs?|androids?|terrorists?|pirates?|ninjas?|samurais?|knights?|barbarians?|vikings?|draugrs?|undead|cowboys?|bears?|guys?|dudes?|ratas?|esqueletos?|zumbis?'
/** idea, and how it is said. The first ones are taken first, so longer phrases stand before their words. */
const IDEAS: [string, string][] = [
  ['thegame', '(?:finish\\w*|beat(?:s|en|ing)?|complet\\w*|win(?:s|ning)?|won) (?:the (?:(?:whole|entire|full) )?|(?:whole|entire) )(?:game|run|thing)'],
  ['weak', '(?:health|life) (?:is |gets |runs |falls )?(?:very |nearly |almost )?(?:low|gone|empty)|low (?:on )?health|(?:nearly|almost) dead|poca (?:vida|salud)|peu de (?:vie|sante)|wenig (?:leben|gesundheit)|pouca vida'],
  ['dawn', '(?:surviv\\w*|(?:gets?|getting) through|(?:makes?|making|made) it through|(?:lasts?|lasting) (?:through )?) ?(?:(?:a|the|one|another|every|each|whole) )*nights?|nights? (?:is |are )?(?:survived|over)|nights? (?:that )?(?:(?:you|they|we|he|she|it|someone|a player|the player|players) )(?:surviv\\w*|(?:makes?|made|gets?|got|lives?) (?:it )?through)|(?:morning|dawn|daybreak|sunrise)(?: (?:comes|breaks|arrives|(?:that )?(?:you|they|players?) (?:wakes? up|gets? up|see|are)(?: alive)?))?|sun (?:rises|comes up)|sobreviv\\w* (?:a )?(?:la |una )?noche|amanec\\w*|surviv\\w* (?:a )?(?:la |une )?nuit|(?:die|eine|jede) nacht (?:uberleb\\w*|ubersteh\\w*)|(?:uberleb\\w*|ubersteh\\w*) (?:du|man|er|sie|ihr|jemand) (?:die |eine |jede )?nacht|(?:uberleb\\w*|ubersteh\\w*) (?:die |eine |jede )?nacht|(?:der )?morgen (?:kommt|graut)|sobreviv\\w* (?:a )?(?:uma )?noite'],
  ['night', 'nights?|nightfall|(?:gets?|goes|turns) dark|sun (?:goes down|sets)|noches?|anochec\\w*|nuits?|nachte?|noites?|anoitec\\w*'],
  ['clean', "clean|flawless(?:ly)?|unhurt|untouched|without (?:a |any |a single |getting |being |taking (?:a |any )?|losing (?:any |a )?|making (?:a |any )?)?(?:scratch|crash(?:es|ing)?|collisions?|contact|bump(?:s|ing)?|damage|hits?|hurt|health|mistakes?)|(?:no|zero) (?:damage|crash(?:es)?|collisions?|mistakes?|hits?)(?: taken)?|sin (?:recibir )?(?:dano|golpes|chocar)|sans (?:prendre de |une )?(?:degats|egratignure|accident)|ohne (?:schaden|treffer|unfall|crash)|sem (?:levar |tomar )?(?:dano|bater)|(?<=(?:vuelta|volta|oleada|onda)s? )limp\\w+|(?<=(?:tour|vague)s? )propres?|sauber\\w*"],
  ['chain', "(?:kill ?)?streaks?|combos?|chains?|multi ?kills?|in a row|(?:without|no) (?:an? |any |taking a )?(?:breaks?|stopping|stops?|pauses?)|cadenas?|seguid[oa]s|de suite|d'affilee|hintereinander|in folge|ketten?|sequencias?"],
  ['headshot', `head ?shots?|shots? (?:in|to) the head|(?:tiros?|disparos?) (?:en|a) la cabeza|tirs? (?:dans|en pleine|a) la tete|(?:(?:shoot|pop|hit|shot|snip|blast)\\w* (?:(?:an?|the|one|them|him|her|it|every|each|enem(?:y|ies)|${MOBS}) )*)(?:right |straight )?(?:in|to|through|between) the (?:head|eyes|face)|kopfschus\\w*|kopfschuss\\w*|tiros? na cabeca`],
  // Two things around a goal that are not one: the pass before it, and the one the others score.
  ['assist', 'assists?|(?:sets?|setting) up (?:(?:a|the|another|every|each|your|my|their) )*(?:team ?mates? |friends? |goals?|scorers?)(?: (?:for|to score) (?:a )?goals?)?|(?:lays?|laid) on (?:a |the )?goals?|asistencias?|assistencias?|passes? decisives?|(?:tor)?vorlagen?'],
  ['letin', '(?:lets?|letting) (?:in )?(?:(?:a|the|another|any|no) )*goals?(?: in)?|conced(?:e|es|ed|ing)(?: (?:(?:a|the|another) )*goals?)?|goals? against (?:you|us|them|me|him|her)|gegentore?|gegentreffern?|encaja\\w* (?:un )?gol(?:es)?|sofre\\w* (?:um )?gols?'],
  ['podium', '(?:finish\\w* )?(?:(?:in|on) )?(?:the )?(?:podiums?|podios?|top (?:three|3)|first three)(?: (?:finish(?:es)?|places?))?'],
  ['win', 'wins?|won|winning|winners?|ganador(?:es)?|gagnants?|gewinner|vencedor(?:es)?|victor(?:y|ies)|(?:(?:gets?|getting|takes?|taking) )?(?:first|1st) place|(?:comes?|coming|finish(?:es|ing)?) (?:in )?(?:first|1st)|(?:first|1st) (?:over|across) the (?:finish )?line|ganas?|ganan|ganar|gane|victorias?|primer lugar|gagnes?|gagnent|gagner|victoires?|premiere place|gewinnst|gewinnt|gewinnen|gewonnen|sieg|ersten platz|sieger(?:in)?|(?:der|die) erste(?! [a-z0-9])|1st(?! [a-z])|(?:the )?first(?: one| (?:car|driver|racer))?(?! ?[a-z0-9])|(?:el|la) primer[oa](?! [a-z])|(?:le|la) premi(?:er|ere)(?! [a-z])|[oa] primeir[oa](?! [a-z])|ganha|ganham|ganhar|ganhe|ganhou|gewonne\\w*|vitorias?|primeiro lugar'],
  ['lead', '(?:takes? |gets? |is in |goes into )?(?:the )?lead|(?:toma|prend|ubernimmt|assume) (?:la |die |a )?(?:delantera|tete|fuhrung|lideranca)'],
  ['overtake', '(?:overtak\\w*|passes?|passing) (?:an?other |a |an )?(?:racers?|cars?|karts?|drivers?|rivals?)|overtak\\w*|moves? up a place|passes? (?:a|another|someone|somebody|an?other) ?(?:racer|car|kart|driver|rival)?|adelanta\\w*|double(?:nt|r)?|depasse(?:nt|r)?|uberhol\\w*|ultrapassa\\w*'],
  ['come', 'arrives?|appears?|comes|shows? up|spawns? in|aparece\\w*|apparait|apparaissent|erscheint|kommt|auftaucht|aparecer|surge'],
  ['win', '(?:vences?|vencem|vencer|venceu) (?:a |la |uma |una )?(?:corrida|carrera)'],
  ['done', 'done|knock(?:s|ed|ing)? out|killt|killst|beats?|beaten|beating|defeat\\w*|kill(?:s|ed|ing)?|slay\\w*|slain|slew|destroy\\w*|dies|died|dead|(?:shot |goes |taken |is )?down|(?:take|takes|taking|taken) (?:down|out)|eliminat\\w*|(?:shoots?|shooting) down|(?:blows?|blowing|blown) up|clear(?:s|ed|ing)?|complet\\w*|finish(?:es|ed|ing)?|surviv\\w*|(?:gets?|getting) through|(?:makes?|making|made) it through|over|'
    + 'pass(?:a|ar|ou|em|e)|aguant\\w*|fertige[nrsm]?|derrot\\w*|vence\\w*|vencid[oa]|matas?|matan|matar|mates?|muere|muerto|elimin\\w*|abat\\w*|termin\\w*|super[ae]\\w*|acaba\\w*|limpia\\w*|sobreviv\\w*|'
    + 'bats?|battre|battu|battent|battus|vainc\\w*|vainqu\\w*|tue|tues|tuer|tuent|meurt|finit|fini|finie|finir|nettoy\\w*|surviv\\w*|'
    + 'besieg\\w*|totest|totet|toten|getotet|schlagst|schlagt|schlagen|geschlagen|erledig\\w*|stirbt|vernichtet|schafft|geschafft|schaffen|abgeschlossen|abschliesst|beendet|uberlebst|uberlebt|uberleben|uberstanden|'
    + 'matam|matou|morre|mort[oae]s?|conclu\\w*|limpar|passa'],
  ['reach', 'reach(?:es|ed|ing)?|gets? to|makes? it to|alcanza\\w*|llega(?:n|r)? a|atteint|atteindre|erreicht|erreichen|chega(?:m|r)? (?:a|ao|na|no)|atinge\\w*'],
  ['strike', 'shoots?|shooting|shot|blast(?:s|ed|ing)?|slic(?:e|es|ed|ing)|crush(?:es|ed|ing)?|squash(?:es|ed|ing)?|stomp(?:s|ed|ing)?(?= (?:an? |the |any |every |each |on )?(?:enem|foe|mob))|slaughter(?:s|ed|ing)?|murder(?:s|ed|ing)?|frag(?:s|ged|ging)?|whack(?:s|ed|ing)?|wip(?:e|es|ed|ing) out|waste[sd]?|snip(?:e|es|ed|ing)|drops?(?= (?:the|an?|that|this|every|each) )'],
  ['take', '(?<=(?<![a-z])(?:you|they|i|we|he|she|players?|someone|somebody|anyone|who) )mines?'],
  ['take', 'takes?|taken|taking|took|picks?(?: up)?|picked(?: up)?|picking up|grabbing|gathers?|gathering|collect\\w*|grabs?|grabbed|finds?|found|finding|recog\\w*|coge\\w*|agarra\\w*|encuentra\\w*|encontra\\w*|recolecta\\w*|ramass\\w*|prend|prendre|trouve\\w*|recuper\\w*|sammelt|sammeln|aufsammelt|eingesammelt|gesammelt|nimmt|findet|finden|gefunden|pega|pegar|coleta\\w*'],
  ['catch', 'catch(?:es|ing)?|caught|atrapa\\w*|attrape\\w*|fangt|fangen|gefangen|apanha\\w*'],
  ['break', 'breaks?|broken|breaking|smash\\w*|shatter\\w*|rompe\\w*|roto|brise\\w*|casse\\w*|zerbricht|zerbrochen|quebra\\w*'],
  ['burn', 'lights?|lit|lighting|burns?|burning|ignit\\w*|encend\\w*|encien\\w*|allum\\w*|anzund\\w*|angezundet|entzund\\w*|brennt|brennen|acend\\w*'],
  ['take', 'digs?|dug|digging|mined|mining|mines?(?= (?:gold|opals?|ore|iron|coal|copper|stone))|(?:ex)?cava\\w*|creus\\w*|grabt|graben|ausgegraben'],
  ['cave', 'caves?|caverns?|mines?|cuevas?|cavernas?|minas?|grottes?|hohlen?'],
  ['boss', 'boss(?:es)?|jefes?(?: final(?:es)?)?|chefes?|chefao|chefoes|chefs?|endgegner\\w*|endbosse?s?'],
  ['beast', 'beasts?|bestias?|betes?|bestie'],
  ['health', 'health ?(?:packs?|kits?)|med ?kits?|first aid(?: kits?)?|botiquin(?:es)?|trousses? de soin|verbandskasten|kits? medicos?'],
  ['enemy', 'enem(?:y|ies)|foes?|monsters?|baddies|bad guys?|opponents?|enemigos?|monstruos?|ennemis?|monstres?|gegnern?|feinde?n?|inimigos?|monstros?|kills?'],
  ['mission', 'missions?|mission(?:en|s)|mision(?:es)?|missao|missoes|einsatz|einsatze'], ['n4', 'four|4|cuatro|quatre|vier|quatro'],
  // Whom a creator lets the players fight. In most games they are all just "an enemy".
  ['mob', `(?:${MOBS})`],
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
  ['fall', 'falls?(?: off| down)?|fell(?: off)?|falling|se cae|cae|caer|tombe\\w*|fallt|runterfallt|herunterfallt|cai|cair'], ['parry', 'parr(?:y|ies|ied|ying)|block(?:s|ed|ing)? (?:a |an |the |every |each )?(?:blow|attack|strike)s?|bloquea un golpe|pariert'],
  ['hit', 'hits?|blows?|golpes?|coups?|treffern?|golpe'], ['best', 'best|record|mejor|meilleur|beste[nr]?|melhor'],
  ['all', 'all(?: (?:of )?the)?|todos|todas|toutes|tous|alle'], ['lose', 'loses?|losers?|losing|lost|pierd\\w*|perd\\w*|verlier\\w*|verloren'], ['hold', 'holds?|held|holding|haltst|halt|halten|gehalten|aguanta\\w*|resist\\w*|tiens|tient|tenir|segura\\w*'],
  ['jetpack', 'jet ?packs?'], ['headof', '(?:the )?heads?'],
  ['n3', 'three|3|tres|trois|drei'], ['n5', 'five|fifth|5|5th|cinco|quinto|quinta|cinq|cinquieme|funf|funften?'], ['n10', 'ten|10|diez|dix|zehn|dez'], ['n20', 'twenty|20|veinte|vingt|zwanzig|vinte'],
]
/** Said about nearly everything, so it never decides. */
const EMPTY = setOf(PEOPLE, SMALL, 'time times gets get got getting make makes made making land lands landed landing score scores scored perform performs do does pull pulls off manage manages achieve achieves successfully goes go let loose another more by gives give '
  + 'every each per pro one any whole after through again when if once happen happens happened occurs consigue hace logra something somebody else off up ups out into onto still even really finally actually ever set sets setting ez lol lmao lfg whole entire entirely single normal regular own more very real just maybe there here now lol cada fait reussit obtient chaque macht jede jeder jedes schafft faz consegue nach apres tras despues depois new next')

const stem = (w: string) => { const s = w.replace(/ies$/, 'y').replace(/(?:ing|ed|es|s|e)$/, ''); return (s.length < 3 ? w : s).replace(/([bdgklmnprt])\1$/, '$1') }

/** The ideas in a sentence. A word nobody knows counts as an idea of its own. */
export function concepts(c: Clause): Set<string> {
  // One space between two words again, where others have been taken out.
  const s = new Clause(c.low.replace(/\s+/g, ' ').replace(/(?<![a-z0-9])hp(?![a-z0-9])/g, 'health')), out = new Set<string>()
  for (const [idea, said] of IDEAS) if (s.take(said)) { out.add(idea); s.drop(said) }
  for (const w of s.left(EMPTY)) { const n = /^\d+$/.test(w) ? Number(w) : toNumber(w); out.add(n > 1 ? `n${n}` : stem(w)) }
  // "Every kill" is every enemy.
  if (out.has('enemy') && out.size === 1 && /\bkills?\b/.test(c.low)) out.add('done')
  if (out.has('done') && out.size === 1 && /\bkill/.test(c.low)) out.add('enemy')
  // "Just finishing" says more than "done".
  if (out.has('done') && out.size === 1 && /\bfinish/.test(c.low)) out.add('finish')
  return out
}

/** What a game never has to be told, because it goes without saying. */
const WEAK = new Set(['done', 'take'])
const same = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((x) => b.has(x))
const inside = (a: Iterable<string>, b: ReadonlySet<string>) => [...a].every((x) => b.has(x))

/** Whether it says what happens, and not just to whom. */
/** The everyday words are for reading sentences. A published game goes without them, so nobody downloads or pays for them. */
export const withoutWords = (moments: Moment[]): Moment[] => moments.map(({ key, label }) => ({ key, label }))
/** And they come back from its template when somebody writes a rule for it. */
export const withWords = (moments: Moment[], template: Moment[]): Moment[] => moments.map((m) => { const also = m.also ?? template.find((t) => t.key === m.key)?.also; return also ? { ...m, also } : m })

const VERBS = new Set(['done', 'take', 'come', 'reach', 'win', 'break', 'catch', 'overtake', 'lead', 'fall', 'parry', 'headshot', 'burn', 'dawn', 'weak', 'thegame', 'lose', 'strike'])
export const hasVerb = (said: ReadonlySet<string>) => [...said].some((v) => VERBS.has(v))

/** Said about everything that can happen, so it does not tell one moment from another. */
const GENERIC = new Set(['done', 'take', 'come', 'reach', 'win', 'break', 'lead', 'fall', 'lose', 'strike', 'thegame', 'all', 'every', 'enemy'])
/** Every idea in the words for a moment. */
export const ideasOf = (m: Moment) => new Set([m.key.replaceAll('-', ' '), m.label, ...(m.also ?? [])].flatMap((x) => [...known(x)]))
/** Whether a condition can be about a moment that somebody else picked for it, like a small model: it has to share what the moment is about, and not only "is beaten". */
export function couldMean(condition: ReadonlySet<string>, m: Moment): boolean {
  const ways = [m.key.replaceAll('-', ' '), m.label, ...(m.also ?? [])].map(known), ideas = new Set(ways.flatMap((x) => [...x])), said = inThisGame(condition, ideas)
  const own = (x: string) => ideas.has(x) && !GENERIC.has(x) && !/^n\d/.test(x)
  // "Beat an enemy" is about nothing special. Then all of it has to be said, and nothing else.
  return [...said].some(own) || ways.some((x) => x.size > 1 && [...x].every((i) => GENERIC.has(i)) && same(x, new Set([...said].filter((i) => i !== 'every' && i !== 'all'))))
}

const swap = (said: ReadonlySet<string>, from: string, to: string) => new Set([...said].map((x) => (x === from ? to : x)))
/** The same thought in the words of this game: its enemies are "foes" or "creatures", and nobody has to know that. */
function inThisGame(said: ReadonlySet<string>, ideas: ReadonlySet<string>): ReadonlySet<string> {
  // "Attraper une gemme" is to pick it up, unless the game has something to catch.
  if (said.has('catch') && !ideas.has('catch')) said = swap(said, 'catch', 'take')
  if (said.has('mob') && !ideas.has('mob')) said = swap(said, 'mob', 'enemy')
  if (said.has('enemy') && !ideas.has('enemy') && ideas.has('creature')) said = swap(said, 'enemy', 'creature')
  // To smash an enemy is to beat it. To smash a shield is not.
  for (const v of ['strike', 'break']) if (said.has(v) && !said.has('done') && ['enemy', 'creature', 'boss', 'beast', 'golem', 'guard', 'drone'].some((x) => said.has(x))) said = swap(said, v, 'done')
  // To drive a lap is to finish it.
  if ((said.has('lap') || said.has('race')) && !ideas.has('driv')) said = new Set([...said].filter((x) => x !== 'driv'))
  // "Hold all 25 waves": how many there are is the game's business.
  if (said.has('all')) said = new Set([...said].filter((x) => !/^n\d+$/.test(x) || ideas.has(x)))
  return said
}

/** The key of the moment that is meant, or null when none is, or two are about as likely. word: only when it is said in the very words of the game. */
export function momentFor(said: ReadonlySet<string>, moments: readonly Moment[], word = false): string | null {
  if (!said.size) return null
  const own = moments.filter((m) => !m.key.startsWith('rule-')).map((m) => {
    const key = known(m.key.replaceAll('-', ' ')), label = known(m.label)
    // "goals-done" is all of them, and not one goal.
    return { m, key: label.has('all') ? new Set([...key, 'all']) : key, label, also: (m.also ?? []).map(known) as ReadonlySet<string>[] }
  })
  const ideas = new Set(own.flatMap((o) => [...o.key, ...o.label]))
  said = inThisGame(said, ideas)
  // The other ways to say it go through the same change, or "the other guy" would never be found.
  for (const o of own) o.also = [...o.also, ...o.also.map((a) => inThisGame(a, ideas))]
  const verb = hasVerb(said)
  // An enemy is beaten by a headshot. Nobody says both.
  const needed = (ideas: Set<string>) => [...ideas].filter((x) => !(x === 'enemy' && ideas.size > 2) && !(x === 'race' && ideas.has('win')) && !(!verb && WEAK.has(x)))
  const fits = (ideas: Set<string>) => { const n = needed(ideas); return n.length > 0 && inside(n, said) }
  const found = own.flatMap(({ m, key, label, also }) => {
    const all = new Set([...key, ...label])
    if (inside(said, all)) {
      if (same(said, key)) return [{ m, score: 4 }]
      if (same(said, label)) return [{ m, score: 3 }]
    }
    if (also.some((a) => same(said, a))) return [{ m, score: 3 }]
    if (word) return []
    if (inside(said, all)) { if (fits(key)) return [{ m, score: 2 }]; if (fits(label)) return [{ m, score: 1 }] }
    // Other words have to be there in full: "a new tower" is not what "your towers kill an enemy" means.
    return also.some((a) => inside(said, new Set([...all, ...a])) && inside([...a].filter((x) => verb || !WEAK.has(x)), said)) ? [{ m, score: 1 }] : []
  }).sort((a, b) => b.score - a.score)
  if (!found.length && !verb && !word) {
    const about = own.filter(({ key, label, also }) => [key, label, ...also].some((ideas) => [...said].every((x) => ideas.has(x))))
    if (about.length === 1 && [about[0]!.key, about[0]!.label, ...about[0]!.also].some((ideas) => same(said, new Set([...ideas].filter((x) => !VERBS.has(x)))))) return about[0]!.m.key
  }
  return found[0] && found[0].score > (found[1]?.score ?? 0) ? found[0].m.key : null
}

const read = new Map<string, Set<string>>()
function known(text: string): Set<string> {
  let ideas = read.get(text)
  if (!ideas) { if (read.size > 4000) read.clear(); read.set(text, ideas = concepts(Clause.of(text))) }
  return ideas
}
