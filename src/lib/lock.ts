import type { Brief } from './brief'
import type { Draft, TemplateId } from './types'

// No coin without a game that can be built. Before a launch, the creator has settled every wish this site cannot fulfil,
// and has said which game it starts from when none of ours is the one they described. The create page and the server ask
// the same function here, with what the server read in the same text, so both always say the same. See docs/QUESTIONS.md.

/** Something a description asks for that this site cannot do. id: its entry in can.ts. */
export interface Wish { id: string; /** Every place that says so, in the creator's words. */ quotes: string[]; says: string; /** Places outside of the description of the game that say it. */ where?: Where[]; /** The description of the game says it as well. */ both?: true }

/** What a launch says about the game apart from its description. Buyers read the first two, and the AI builds the others. */
export interface About { name: string; description: string; wishes: string[]; rules: string[] }
export type Where = keyof About
export function aboutOf({ name = '', description = '', settings, economy }: Partial<Pick<Draft, 'name' | 'description' | 'settings' | 'economy'>>): About {
  const words = (x: object) => ('text' in x && typeof x.text === 'string' ? [x.text] : [])
  return {
    name, description, wishes: Object.values(settings?.wishes ?? {}),
    rules: (economy?.rules ?? []).flatMap((r) => [...(r.when.on === 'words' ? words(r.when) : []), ...r.then.flatMap((t) => (t.do === 'words' ? words(t) : []))]),
  }
}
const PLACES: Record<Where, string> = { name: 'the name of your coin', description: 'the description of your coin', wishes: 'a wish for a build step', rules: 'a rule in your words' }
/** Where else it has to be changed, because the answer to a question changes no text. */
export function whereLine({ where = [], both }: Pick<Wish, 'where' | 'both'>): string {
  if (!where.length) return ''
  const names = where.map((w) => PLACES[w])
  return `This ${both ? 'also ' : ''}stands in ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]}.${where.some((w) => w === 'name' || w === 'description') ? ' Buyers read that, so change it there too.' : ''}`
}

/** No game of ours is surely the one that was described. */
export interface Missing {
  /** kind: understood, but not possible yet. unclear: it could be more than one of ours. nothing: it does not say what the player does. */
  why: 'kind' | 'unclear' | 'nothing'
  /** What was understood. Empty for "nothing". */
  wish: string
  says: string
  /** Games that can be built today, the closest first. */
  close: TemplateId[]
}

/** instead: something possible takes its place. out: it is left out. meant: it was not meant that way. you: the AI decides, and `instead` says what it will be. */
export const HOWS = ['instead', 'out', 'meant', 'you'] as const
export type How = (typeof HOWS)[number]
type Not = Pick<Brief['not'][number], 'wish' | 'id' | 'how' | 'instead'>

/** The reasons the server refuses a launch for. The create page leads from each of them to the open question. */
export const OPEN_CODES = ['open_kind', 'open_words', 'open_wish', 'open_line'] as const
export interface Open {
  code: (typeof OPEN_CODES)[number]
  /** Id of the wish. "kind" for the kind of game. */
  id: string
  /** For the line beside the launch button. */
  short: string
  /** The whole sentence, with what to do about it. */
  text: string
}

const MAX = 180
const bare = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, ' ').trim()} `
/** Only whole quotes, as many as one line of the brief holds. */
const fitting = (quotes: string[]) => quotes.reduce<string[]>((all, q) => ([...all, q].join(', ').length <= MAX ? [...all, q] : all), [])
export const wishText = (quotes: string[]) => fitting(quotes).join(', ')

/** "I did not mean it that way" counts for the words it was said about. New words are a new question. */
export const isMeant = (id: string, quotes: string[], not: Not[]) =>
  not.some((n) => n.id === id && n.how === 'meant' && fitting(quotes).every((q) => bare(n.wish).includes(bare(q))))
const isSettled = ({ id, quotes }: Wish, not: Not[]) => not.some((n) => n.id === id && n.how && n.how !== 'meant') || isMeant(id, quotes, not)

/** Everything that is still open, in the order it is asked. Empty: the coin can be launched. */
export function openIn(read: { wishes?: Wish[]; missing?: Missing }, by: { start?: TemplateId; not?: Not[] }): Open[] {
  const out: Open[] = []
  const { wishes = [], missing } = read
  if (missing && !by.start) {
    out.push(missing.why === 'nothing'
      ? { code: 'open_words', id: 'kind', short: 'Say what the player does.', text: `${missing.says} Write one more sentence, or pick the game it should start from.` }
      : { code: 'open_kind', id: 'kind', short: missing.why === 'kind' ? 'This kind is not possible right now.' : 'Which game should it start from?', text: `${missing.says} Pick the game that comes closest. Your description stays as it is.` })
  }
  for (const w of wishes) {
    if (isSettled(w, by.not ?? [])) continue
    const quote = wishText(w.quotes)
    out.push({ code: 'open_wish', id: w.id, short: `“${quote.length > 26 ? `${quote.slice(0, 23).trimEnd()}...` : quote}” is not possible.`, text: `“${quote}”: ${[w.says, whereLine(w)].filter(Boolean).join(' ')} Say what it should be instead.` })
  }
  return out
}

/** How a wish was settled, as a sentence under what is told about it. */
export function settledLine({ how, instead }: Pick<Not, 'how' | 'instead'>): string | null {
  if (how === 'instead') return instead ? `Instead: ${instead}` : null
  if (how === 'you') return `You left it to the AI: ${instead || 'It is left out.'}`
  return how === 'out' ? 'You left it out.' : how === 'meant' ? 'You did not mean it that way, so the AI reads it another way.' : null
}
