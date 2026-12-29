import { mixName } from './mix'
import { TEMPLATES, TEST_GAMES, type Dial, type GameLook, type Moment, type TemplateId } from './types'

// Building blocks that already play in a finished game. A label says what one does, where it was tried and how it is
// connected. Here is what the pages need: the label, which ones a prompt asks for, and whether they fit a starting game.
// All of it plain code, no model and no cost. Reading the labels and copying a part: server/ai/parts.ts.

/** What stands in games/parts/<id>/part.json. */
export interface Part {
  id: string
  v: number
  /** "Carry a case" */
  name: string
  what: string
  /** own: files beside the label. A game: files in its folder. engine: a call the engine has. */
  from: 'own' | 'engine' | TemplateId
  files: string[]
  /** take: tried by itself, can be copied. set: works only together with its set. engine: nothing to copy. */
  how: 'take' | 'set' | 'engine'
  look: GameLook[]
  /** Starting games in which it was really tried. */
  tried: TemplateId[]
  /** Named things from outside, what it hands on, and what only one part can have. */
  needs: string[]
  gives: string[]
  holds: string[]
  params: Record<string, number | string | boolean>
  dials: Dial[]
  moments: Moment[]
  /** The moment that shows that it works. */
  prove: string | null
  /** How much more a second and a run can bring with it. */
  points: { second: number; run: number }
  /** 1 light, 2 middle, 3 heavy. */
  cost: 1 | 2 | 3
  /** True only when somebody or a test tried it. */
  matches: boolean
  touch: boolean
  /** Patterns for the words of a creator who wants it. */
  words: string[]
  /** The exact lines that connect it. */
  use: { file: string; add: string; where: string }[]
  close: string[]
  mistakes: string
}

/** What a part has to fit to. The last ones may be left out by a page that does not know them. */
export interface Start {
  template: string
  look: string
  /** People can or should play it together. */
  matches: boolean
  /** Fingers alone have to be enough. */
  touch?: boolean
  /** Parts that are in it already. With them it is also asked what a part needs, and what only one can have. */
  has?: readonly Part[]
  /** Starting games that people can choose now. Left out: all that are finished. */
  open?: readonly string[]
}

/** The most that all parts taken for one game may cost together, see Part.cost. */
export const MOST_COST = 10
/** The most letters of a part in a list. */
export const LINE = 110

const lower = (s: string) => s[0]!.toLowerCase() + s.slice(1)
const listed = (all: readonly string[]) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`)
/** "the shooter", "the armed race" */
export function gameName(id: string): string {
  const own = mixName(id as TemplateId).part
  return own !== mixName('' as TemplateId).part ? own : id in TEMPLATES ? `the ${lower(TEMPLATES[id as TemplateId].name)}` : 'this game'
}

/** Why a part cannot be in this game, and what else would change with it. Both are sentences for a creator, or null. */
export function judgePart(p: Part, start: Start, others: readonly Part[] = []): { no: string | null; but: string | null } {
  const open = start.open ?? (Object.keys(TEMPLATES) as TemplateId[]).filter((t) => !TEST_GAMES.includes(t))
  const all = [...(start.has ?? []).filter((x) => x.id !== p.id), ...others]
  const no = (): string | null => {
    if (!(p.tried as string[]).includes(start.template)) {
      const there = p.tried.filter((t) => open.includes(t)).map(gameName)
      return `${p.name}: this does not work in ${gameName(start.template)}.${there.length ? ` ${there.length > 1 ? 'These have it' : 'This one has it'}: ${listed(there)}.` : ''}`
    }
    if (!(p.look as string[]).includes(start.look)) return `${p.name}: this was made for games with another look.`
    if (start.has) {
      const given = new Set(all.flatMap((x) => x.gives)), lacks = p.needs.filter((n) => !given.has(n))
      if (lacks.length) return `${p.name}: this needs something that is not in this game: ${listed(lacks)}.`
    }
    const taken = p.holds.flatMap((h) => all.filter((x) => x.holds.includes(h)).slice(0, 1))[0]
    if (taken) return `${p.name}: this does not go together with “${lower(taken.name)}”. A game can only have one of them.`
    const cost = [...all.filter((x) => x.how === 'take'), p].reduce((sum, x) => sum + x.cost, 0)
    return cost > MOST_COST ? `${p.name}: there is no room left for this beside the other parts.` : null
  }
  const but = start.matches && !p.matches ? `${p.name}: this part works alone only. Matches would be switched off.`
    : start.touch && !p.touch ? `${p.name}: this part needs a keyboard or a gamepad, so it does not work on a phone.` : null
  return { no: no(), but }
}

/**
 * Which of these parts can go into a game from this start. ready: their ids, see readyLine(). no: the others, each with
 * a sentence for the creator. Earlier ones come first when two do not go together.
 */
export function fit(wanted: readonly Part[], start: Start): { ready: string[]; no: { id: string; says: string }[] } {
  const ready: Part[] = [], no: { id: string; says: string }[] = [], there = new Set(start.has?.map((p) => p.id))
  for (const p of new Map(wanted.map((x) => [x.id, x])).values()) {
    if (there.has(p.id)) { ready.push(p); continue }
    const j = judgePart(p, start, ready.filter((x) => !there.has(x.id))), says = j.no ?? j.but
    if (says) no.push({ id: p.id, says })
    else ready.push(p)
  }
  return { ready: ready.map((p) => p.id), no }
}

/** "Ready for this game: carry a case, place a charge.", or null when nothing is. */
export function readyLine(ids: readonly string[], parts: readonly Part[]): string | null {
  const names = ids.flatMap((id) => parts.find((p) => p.id === id)?.name ?? [])
  return names.length ? `Ready for this game: ${names.map(lower).join(', ')}.` : null
}

const NO = /(?:^|[^a-z])(?:no|not|never|nothing|without|avoid|leave out|instead of|rather than|(?:do|does|is|are|should|must|ca|wo)n['’ ]?t|cannot)(?: (?:a|an|any|the|have to|need to|want to|let players?|players?|like|want|be|me|you|them|more)){0,3} ?$/
/** The parts that a creator asks for in this text. What the text does not want is left out. A broken pattern finds nothing. */
export function wantedIn(text: string, parts: readonly Part[]): Part[] {
  const t = text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ')
  return parts.filter((p) => p.words.some((w) => {
    let re: RegExp
    try { re = new RegExp(`(?<![a-z0-9])(?:${w})(?![a-z0-9])`, 'gi') } catch { return false }
    return [...t.matchAll(re)].some((m) => m[0] && !NO.test(t.slice(Math.max(0, m.index - 60), m.index)))
  }))
}

/** One line about a part for the builder: "carry: Fetch a heavy case ...". A part of a set says which files hold it. */
export function partLine(p: Part): string {
  const line = `${p.id}${p.how === 'set' ? ` (${p.files.join(' ')})` : ''}: ${p.what}`
  return line.length <= LINE ? line : `${line.slice(0, LINE - 3).replace(/[\s,.;:]+\S*$/, '')}...`
}
