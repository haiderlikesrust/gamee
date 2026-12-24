import type { Terms } from '../../../rules'
import { COIN_SUPPLY, type Then } from '../../../types'
import { PACK_IN_A_SENTENCE } from '../plan-packs'
import { secondsOf, takeItem, TIME } from './when'
import { NUM, PEOPLE, setOf, SMALL, toNumber, type Clause } from './words'

// The second half of a rule: "500 points and an extra life", "make it night",
// "double score for 10 seconds". Everything has to be understood, or nothing is.

const POINTS = '(?:points?|pts|xp|puntos?|punkten?|pontos?)', SCORE = '(?:score|points?|pts|xp|puntuacion|puntos|punktzahl|punkten?|pontuacao|pontos)'
const HEALTH = '(?:health|hp|vida|salud|vie|sante|gesundheit|leben|saude)'
const OF = '(?:(?:of |the |their |his |her |your |de |la |su |sa |leur |der |die |das |ihrer? |seiner? |da |do |a |sua |seu )*)'
const LASTS = `(?:(?:for|during|lasting|por|durante|pendant|fur|lang) )?(?:the next |los proximos |les prochaines |die nachsten |os proximos )?${TIME}(?: lang)?`
/** "double", "3x", "x2", "50% more" */
const TIMES = `(double[sd]?|twice|2 ?x|x ?2|triple[sd]?|\\d+(?:[.,]\\d+)? ?(?:x|times|times as much)|x ?\\d+(?:[.,]\\d+)?|\\d+ ?%|doble|dobles|el doble de|triples?|le double de|doppelte[nrs]?|dreifache[nrs]?|verdoppelte[nrs]?|dobro d[eo]s?|em dobro|dobrad[oa]s?|duplos?)`

const UNLOCKS = 'for free|unlocks?|desbloquea|debloque|schaltet frei|freischalten|desbloqueia'
/** Words that never belong to the name of a badge. */
const GOES_ON = 'next|beside|under|behind|just|to|for|and|plus|with|when|whenever|if|once|as|after|every|each|only|then|at|on|in|para|por|y|con|cuando|si|cada|pour|et|avec|quand|und|fur|für|mit|wenn|wer|e|com|quando|se'
const GIVES = setOf(PEOPLE, SMALL, 'pay pays bring brings yield yields net nets out give gives giving given get gets getting receive receives award awards awarded grant grants add adds reward rewards rewarded win wins earn earns gain gains gift gifts hand hands extra bonus free offer offers offered let lets another more plus some reward prize as well immediately instantly now worth put puts back own again only offer can may could will drop drops each winner winners killer ganador gagnant gewinner vencedor te llevas lleva llevan '
  + 'da dan dar dale dales darles darle recibe reciben recibir obtiene obtienen gana ganan ganar regala regalar otorga entrega ofrece ofrecer deja dejar premio gratis adicional adicionales mas otra otro pueden puede podran donne donner donnez recoit recoivent obtient obtiennent gagne gagnent offre offrir offrez laisse supplementaire supplementaires bonus gratuit gratuite recompense encore peut peuvent peux '
  + 'gib gibt geben bekommt bekommen bekommst erhalt erhalten kriegt kriegen schenk schenke schenkt biete bietet anbieten lass lasst zusatzlich zusatzliche extra kostenlos gratis belohnung belohne gutschreiben kann konnen darf durfen ganha ganham recebe recebem dar de oferece oferecer deixa deixe premio gratis extra mais outra outro pode podem')
const LOOKS = setOf(PEOPLE, SMALL, 'make makes making turn turns turning change changes switch switches set sets it becomes become starts start begin begins starting to go goes get gets let bring brings sky weather everything sky world map outside suddenly time all light sun comes come up down in fill fills fall falls falling air '
  + 'haz hace hacer que se vuelve cambia empieza empiece ponga pon ponlo cielo tiempo todo fais fait faire devient tombe tomber commence met mets ciel temps mach macht machen lass lassen wird werden soll sollen anfangen beginnt fangt an himmel wetter dunkel faz fazer fica ficar comeca comece ceu tempo')

const clamp = (n: number, min: number, max: number) => Math.min(Math.max(n, min), max)
function timesOf(s: string): number {
  const n = Number(/\d+(?:[.,]\d+)?/.exec(s)?.[0].replace(',', '.'))
  if (s.includes('%')) return Math.round(100 + n) / 100
  return Number.isFinite(n) ? n : /^(?:tri|dre)/.test(s) ? 3 : 2
}

export interface Read { then: Then[]; notes: string[] }
/** Reads everything a rule does, or null when a word is left that nobody understood. name: for a badge that got none. */
export function readThen(clause: Clause, g: Terms, name: string): Read | null {
  const c = clause.copy(), found: { at: number; then: Then }[] = [], notes: string[] = []
  const add = (at: number, then: Then) => void found.push({ at, then })
  const most = (n: number, max: number, what: string) => { if (n > max) notes.push(`A rule can give ${max.toLocaleString('en-US')} ${what} at most.`); return Math.min(Math.round(n), max) }
  let looks = false

  // ---- What the player keeps
  // "A VIP badge": the name can stand in front.
  const named = /(?:^|\s)(?:an?|the|your|their)\s+(\p{Lu}[\p{L}\p{N}'-]*(?:\s+\p{Lu}[\p{L}\p{N}'-]*){0,2})\s+(?=(?:badge|title|medal)(?![\p{L}\p{N}]))/u.exec(c.raw)
  if (named) c.low = c.low.slice(0, named.index) + ' '.repeat(named[0].length) + c.low.slice(named.index + named[0].length)
  const badge = c.take("(?:(?:a|an|the|un|una|el|la|une|le|ein|eine|das|die|um|uma|o) )?(?:badge|title|medal|insignia|medalla|titulo|medaille|abzeichen|titel|distintivo|medalha|emblema?)(?: (?:called|named|saying|that says|of|llamad[oa]|que se llama|que dice|appelee?|nommee?|namens|mit dem namen|chamad[oa]))?")
  if (badge) {
    const quote = c.quoted()
    // "the badge Harbor rat to everybody": a name starts with a capital, or behind "called", and ends where the sentence goes on.
    const after = c.raw.slice(badge.index + badge[0].length), called_ = /(?:called|named|says|llamad[oa]|llama|dice|appelee?|nommee?|namens|namen|chamad[oa])$/.test(badge[0])
    const capital = new RegExp(`^[\\s:]*(${called_ ? '[\\p{L}\\p{N}]' : '\\p{Lu}'}[\\p{L}\\p{N}'-]*(?:\\s+(?!(?:${GOES_ON})(?![\\p{L}\\p{N}]))[\\p{L}\\p{N}'-]+){0,3})`, 'u').exec(after)
    if (!quote && capital) { const at = badge.index + badge[0].length; c.low = c.low.slice(0, at) + ' '.repeat(capital[0].length) + c.low.slice(at + capital[0].length) }
    const called = quote ?? capital?.[1] ?? named?.[1]
    c.take('(?:next to|beside|under|over|behind) (?:the |your |their )?(?:name|profile|nickname|username|wallet)s?')
    if (!called) notes.push('The badge needs a name. Change this one if you like.')
    add(badge.index, { do: 'badge', name: (called ?? name).slice(0, 24).trim() })
    c.drop(UNLOCKS)
  }
  const symbol = g.symbol.toLowerCase().replace(/[^a-z0-9]/g, '')
  const coins = c.take(`(?:up to )?${NUM} (?:of )?(?:free |extra |bonus |game )?(?:coins?|tokens?|\\$?${symbol || 'coins'}|monedas?|fichas?|pieces?|jetons?|munzen?|moedas?)(?: ${symbol || 'coins'})?`) ?? c.take(`\\$${symbol || 'coins'} ${NUM}`)
  if (coins) { const n = most(toNumber(coins[1]), COIN_SUPPLY, 'coins'); if (!n) return null; add(coins.index, { do: 'coins', coins: n }) }

  // ---- What happens on the screen
  const says = c.take("(?:the game |el juego |le jeu |das spiel |o jogo )?(?:says?|saying|shows?|displays?|announces?|writes?|tells?|shout|muestra|mostrar|di|dice|decir|diga|dit|dire|affiche[rz]?|sagt?|sagen|zeigt?|zeigen|anzeigen|mostra|mostre|diz|diga|dizer)(?: (?:the |a |el |un |le |die |eine |a |uma )?(?:message|text|words|line|mensaje|texto|frase|nachricht|mensagem))?(?: on (?:the )?screen)?")
  if (says) {
    const quote = c.quoted()
    if (quote) add(says.index, { do: 'say', text: quote.slice(0, 80) })
    else {
      // "say welcome back" ends the sentence. "show a map" is something else.
      if (!/(?:^| )(?:say|di|dis|sag|diz)\w* ?$/.test(says[0])) return null
      const from = says.index + says[0].length, rest = clause.raw.slice(from).replace(/^[\s:,]+|[\s.,;]+$/g, '')
      if (found.length || !rest || rest.length > 80 || /\s(?:and|y|et|und|e)\s/.test(rest)) return null
      c.low = c.low.slice(0, from)
      add(says.index, { do: 'say', text: rest })
    }
  }

  // ---- Boosts, before points, because "double points" is one of them
  const lasts = (what: string, seconds: number) => {
    const t = c.take(LASTS)
    if (!t) { notes.push(`You did not say how long the ${what} lasts, so it is ${seconds} seconds.`); return seconds }
    const s = secondsOf(t[1], t[2]!)
    if (s < 5 || s > 120) notes.push('A boost lasts from 5 seconds to 2 minutes.')
    return clamp(s, 5, 120)
  }
  const strong = (n: number, min: number, max: number, what: string) => { if (n > max) notes.push(`The strongest ${what} is ${max} times.`); return clamp(Math.round(n * 100) / 100, min, max) }
  const RAISED = '(?:(?:goes|go|is|are|gets?|counts?|becomes?) )?(?:up |raised |increased |boosted |worth )?(?:by )?', RAISE = '(?:increases?|raises?|boosts?|multiply|multiplies) (?:the |their |your |his |her )?'
  const score = c.take(`${SCORE} ${RAISED}${TIMES}`) ?? c.take(`${RAISE}${SCORE} by ${TIMES}`) ?? c.take(`${TIMES} (?:more |extra |of )?(?:the |their |los |la |les |le |die |os |a )?${SCORE}`) ?? c.take(`(?:los |les |die |os )?${SCORE} (?:x ?)?(dobles|doubles?|doppelt|em dobro|dobrad[oa]s|duplos|x ?\\d+(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)? ?x)`)
    ?? c.take(`(double|doubles|triple|triples|duplica\\w*|doubler|verdopple|verdoppelt|dobra|dobrar) (?:the |their |los |la |les |le |die |os |a )?${SCORE}`) ?? c.take(`(?:a |an )?()(?:score|points?) (?:boost|multiplier|bonus)`)
  if (score) {
    const times = score[1] ? timesOf(score[1]) : 1.5
    if (!score[1]) notes.push('You did not say how strong the score boost is, so it is 50% more.')
    if (times < 1.05) return null
    add(score.index, { do: 'score', times: strong(times, 1.1, 3, 'score boost'), seconds: lasts('score boost', 20) })
  }
  const FASTER = 'faster|mas rapidos?|plus (?:vite|rapides?)|schneller|mais rapidos?', SPEED = '(?:speed|velocidad|vitesse|geschwindigkeit|tempo|velocidade)', DAMAGE = '(?:damage|strength|power|dano|fuerza|degats|force|schaden|starke|forca)'
  for (const [what, pattern, bare, max] of [
    ['damage', `(?:special (?:stones|gems|jewels) )?(?:(?:is|are|gets?|hits?) )?${TIMES} (?:more |extra |mas |plus de |mehr |mais |as )?(?:the |de |des |el |o )?(?:${DAMAGE}|strong|stronger)`, `(?:a |more |extra )*${DAMAGE}(?: boost)?|(?:hits?|shoots?|deals?) harder|(?:mas|mehr|mais|plus de) ${DAMAGE}`, 2],
    ['speed', `(?:everything )?(?:(?:move|moves|run|runs|go|goes|are|is) )?${TIMES} (?:more |extra |mas |mehr |mais |as )?(?:${SPEED}|${FASTER}|fast)`, `(?:a |more |extra )*${SPEED}(?: boost)?|(?:everything )?(?:(?:move|moves|run|runs|go|goes|is) )?(?:${FASTER})`, 2],
  ] as const) {
    const m = c.take(pattern) ?? c.take(`(?:${what === 'damage' ? DAMAGE : SPEED}) ${RAISED}${TIMES}`) ?? c.take(`${RAISE}${what === 'damage' ? DAMAGE : SPEED} by ${TIMES}`), plain = m ? null : c.take(bare)
    if (!m && !plain) continue
    const start = what === 'damage' ? 1.5 : 1.3
    if (!m) notes.push(`You did not say how strong the ${what} boost is, so it is ${Math.round((start - 1) * 100)}% more.`)
    add((m ?? plain)!.index, { do: 'boost', what, times: strong(m ? timesOf(m[1]!) : start, 1.05, max, `${what} boost`), seconds: lasts(`${what} boost`, 15) })
  }

  // ---- Points, lives and health
  const points = c.take(`\\+?${NUM} (?:extra |bonus |more |mas |zusatzliche )?${POINTS}(?: extra| bonus| mas| de plus| a mais)?`) ?? c.take(`${POINTS} ?[+:=] ?${NUM}`)
  if (points) { const n = most(toNumber(points[1]), 1_000_000, 'points'); if (!n) return null; add(points.index, { do: 'points', points: n }) }
  const FULL = `(?:full|max|maximum|all|complete) ${OF}${HEALTH}|(?:fully|completely) heal(?:s|ed)?|heals? (?:them |him |her |you |the player |players )?(?:fully|completely|up|to full)|(?:vida|salud) (?:completa|llena|al maximo)|toda la (?:vida|salud)|vie (?:complete|pleine|au maximum)|toute (?:la |sa )?vie|volle[sr]? (?:gesundheit|leben)|(?:heilt?|heilen) (?:komplett|voll|ganz|vollstandig)|(?:komplett|voll|vollstandig) (?:geheilt|heilen)|vida (?:cheia|completa)|toda a vida`
  const HEAL = '(?:heals?|healed|healing|restores?|refills?|recovers?|cura|curar|recupera|recuperar|soigne[rz]?|rend|recupere[rz]?|heilt?|heilen|restaura|restaurar)'
  const full = c.take(FULL)
  const part = full ? null : c.take(`(?:${HEAL} )?(?:them |him |her |you |the player |les |le |sie |ihn )?(?:(\\d+) ?%|(half|la mitad|la moitie|die halfte|a metade)) ?${OF}(?:${HEALTH})(?: back)?`) ?? c.take(`${HEAL} (?:them |him |her |you |the player |les |le |sie |ihn )?(?:by |for |um |de |un |el |a )?(?:(\\d+) ?%|(half|la mitad|la moitie|die halfte|a metade))`) ?? c.take(`\\+?(\\d+)()() (?:extra )?(?:health|hp)`)
  if (part?.[3] === '') notes.push('Health is given back in percent.')
  if (full) { c.take(HEAL); add(full.index, { do: 'heal', percent: 100 }) } else if (part) add(part.index, { do: 'heal', percent: clamp(part[2] ? 50 : Number(part[1]), 10, 100) })
  else {
    const heal = c.take(`${HEAL}(?: (?:them|him|her|you|the player|players))?(?: ${OF}${HEALTH})?`)
    if (heal) { notes.push('You did not say how much health, so it is half of it.'); add(heal.index, { do: 'heal', percent: 50 }) }
  }
  const life = c.take(`${NUM} (?:extra |additional |bonus |more |zusatzliche )?(?:life|lives|vidas?|vies?|leben|extraleben)(?: extras?| mas| supplementaires?| de plus| en plus| a mais)?`) ?? c.take('(?:extra |additional |bonus |another |one more |zusatzliches )(?:life|try|leben)|extraleben|(?:otra|outra) vida|vida extra|1 ?up')
  if (life) {
    const n = life[1] ? toNumber(life[1]) : 1
    if (n > 3) notes.push('A rule can give 3 lives at most.')
    add(life.index, { do: 'life', lives: clamp(Math.round(n), 1, 3) })
  }

  // ---- A card pack, a shop item
  const paid = c.has('free|gratis|gratuit|kostenlos|give|gives|win|wins')
  const pack = c.take(PACK_IN_A_SENTENCE)
  if (pack) { add(pack.index, { do: 'pack' }); if (paid) notes.push('Players pay for a pack themselves. The game only offers it, and they can say no.') }
  const before = c.low, item = takeItem(c, g)
  if (item) { let at = 0; while (before[at] === c.low[at]) at++; add(at, { do: 'item', item }); c.drop(UNLOCKS) }

  // ---- Light and weather
  const look: Extract<Then, { do: 'look' }> = { do: 'look' }
  const sky = [
    ['time', 'night', 'night(?: ?time)?|dark(?:ness)?|noche|nuit|nacht|noite'], ['time', 'dusk', 'dusk|sunset|evening|sun (?:goes down|sets)|atardecer|anochecer|crepuscule|coucher de soleil|sonnenuntergang|abend|dammerung|por do sol|entardecer'],
    ['time', 'dawn', 'dawn|sunrise|morning|sun (?:comes up|rises)|amanecer|aube|lever de soleil|sonnenaufgang|morgen|amanhecer|nascer do sol'], ['time', 'day', 'day ?(?:time|light)|day|de dia|dia|jour|tag'],
    ['weather', 'snow', 'snow(?:s|ing|y|fall)?|nieve|nieva|nevar|neige|neiger|schnee|schneit|schneien|neve|neva'], ['weather', 'rain', 'rain(?:s|ing|y)?|lluvia|llueva|llueve|llover|pluie|pleut|pleuvoir|pleuve|regen|regnet|regnen|chuva|chove|chova|chover'],
    ['weather', 'fog', 'fog(?:gy)?|mist|niebla|brouillard|brume|nebel|neblina|nevoeiro|nevoa'], ['weather', 'embers', 'embers?|sparks|brasas|braises|glut|funken'], ['weather', 'clear', 'clears?(?: up| sky| skies)?|sunny|despejado|ciel degage|klar(?:er himmel)?|ceu limpo'],
  ] as const
  // "The last rival of the night" is about the rival.
  c.drop('(?:of|for|in) the (?:night|evening|morning)')
  const before2 = c.copy()
  let at = -1
  for (const [part_, value, said] of sky) { const m = look[part_] ? null : c.take(said); if (m) { at = at < 0 ? m.index : Math.min(at, m.index); (look as Record<string, string>)[part_] = value } }
  if (at >= 0) {
    // "On day one" is not the light. It takes a word like "make" or "turn", or nothing else in the sentence.
    if (c.left(LOOKS).length && !found.length) return null
    looks = true
    add(at, look)
  } else c.low = before2.low

  if (!found.length || found.length > 3 || c.left(looks ? new Set([...GIVES, ...LOOKS]) : GIVES).length) return null
  return { then: found.sort((a, b) => a.at - b.at).map((f) => f.then), notes }
}
