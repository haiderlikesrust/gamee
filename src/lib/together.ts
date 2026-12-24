import { FIT, linesOf, togetherFor, withOwnId, type MatchFormat } from './match'
import { LEAST_HOLD, type SaidPart, type TogetherSaid } from './rooms'
import { undecided } from './rules'
import type { Economy, Settings } from './types'

// What a description says about playing together, and how it gets into a game. The create page and the launch on the server
// ask the same function here, so what the page shows is what is launched.

/** What a creator has chosen: the old question, or ways to play of their own. */
export type Meets = Pick<Settings, 'together' | 'match'>
export interface Book { economy: Economy; settings: Settings }

export const ownWays = (s: Meets) => (s.together?.way === 'alone' ? undefined : s.match)
/** The same match, whatever it is called. */
const sameFormat = (a: MatchFormat, b: MatchFormat) => linesOf(a).join() === linesOf(b).join()

/** The settings with these ways to play, and none of the old question's. Without any it is up to the old question again. */
export function withFormats<S extends Meets>(s: S, formats: readonly MatchFormat[]): S {
  const { match: _old, together: _way, ...rest } = s
  return (formats.length ? { ...rest, match: { formats: [...formats] }, together: togetherFor(formats) } : rest) as unknown as S
}
/** One more, unless it is there or there is no room for it. */
export function withFormat<S extends Meets>(s: S, f: MatchFormat): S {
  const has = (ownWays(s)?.formats ?? []) as MatchFormat[]
  return has.length >= FIT.formats || has.some((x) => sameFormat(x, f)) ? s : withFormats(s, [...has, withOwnId(f, has)])
}

export function isTaken(p: SaidPart, { economy: e, settings: s }: Book): boolean {
  switch (p.take) {
    case 'together': return !!s.together && s.together.way === p.together.way && (!p.together.as || s.together.as === p.together.as) && (!p.together.most || s.together.most === p.together.most)
    case 'format': return !!ownWays(s)?.formats.some((f) => sameFormat(f as MatchFormat, p.format))
    case 'prize': return e.treasury.matchPrize !== undefined
    case 'fees': return e.treasury.fees[p.to] === 100 && !undecided(e.treasury)
    case 'quiet': return s.chat === false
    case 'big': return false
  }
}
/** The book with this part in it. An event needs a time, so that one opens the planner instead. */
export function withPart<B extends Book>(p: SaidPart, book: B): B {
  const { treasury } = book.economy
  const set = (next: Partial<Economy['treasury']>): B => ({ ...book, economy: { ...book.economy, treasury: { ...treasury, ...next } } })
  switch (p.take) {
    case 'together': { const { match: _old, ...settings } = book.settings; return { ...book, settings: { ...settings, together: p.together } } }
    case 'format': return { ...book, settings: withFormat(book.settings, p.format) }
    case 'prize': return set({ matchPrize: { share: p.share, minHold: treasury.matchPrize?.minHold ?? LEAST_HOLD } })
    case 'fees': return set({ fees: { prizes: 0, events: 0, build: 0, burn: 0, [p.to]: 100 }, ...(p.to === 'events' && { own: true }) })
    case 'quiet': return { ...book, settings: { ...book.settings, chat: false } }
    case 'big': return book
  }
}

/** Nobody has answered "Can people play it together?" yet. "Alone" is an answer too. */
export const unanswered = (s: Meets) => s.together === undefined && s.match === undefined

/**
 * The book as it will be launched. As long as the creator has not answered the question, what the words of the description
 * plainly say about it counts: who plays with whom, and what the winner gets. It is worked out from the description every
 * time and never kept, so another description is another game. Their own answer always wins. said: what the words say, never
 * what only a model found. near: also what comes closest to a match this game cannot play, which needs a press of its own.
 */
export function asSaid<B extends Book>(said: TogetherSaid | null | undefined, book: B, near = false): B {
  if (!said || !unanswered(book.settings)) return book
  const ways = said.parts.filter((p) => p.take === 'together' || (p.take === 'format' && (near || !p.near)))
  if (!ways.length) return book
  const t = book.economy.treasury, more = said.parts.filter((p) => (p.take === 'quiet' ? true : p.take === 'prize' ? !t.matchPrize : p.take === 'fees' && undecided(t)))
  return [...ways, ...more].reduce((b, p) => withPart(p, b), book)
}

const FIELDS: ((b: Book) => unknown)[] = [(b) => b.settings.together, (b) => b.settings.match, (b) => b.settings.chat, (b) => b.economy.treasury.matchPrize, (b) => b.economy.treasury.fees]
const looksLike = (a: Book, b: Book) => FIELDS.every((of) => JSON.stringify(of(a)) === JSON.stringify(of(b)))
/**
 * What is kept of a change on a page that shows asSaid(). own: what the creator had decided. next: the page after the
 * change. What still follows the description is left out again, and everything they touched is their own from now on.
 */
export function keepOpen<B extends Book>(said: TogetherSaid | null | undefined, own: B, next: B): B {
  if (!unanswered(own.settings)) return next
  const { together: _way, match: _own, chat: _chat, ...settings } = next.settings, { matchPrize: _prize, ...rest } = next.economy.treasury, { matchPrize } = own.economy.treasury
  const open = (fees: Economy['treasury']['fees'], chat: Settings['chat']): B => ({ ...next, settings: { ...settings, ...(chat === false && { chat }) } as Settings, economy: { ...next.economy, treasury: { ...rest, fees, ...(matchPrize && { matchPrize }) } } })
  const both = [own, next]
  return both.flatMap((f) => both.map((c) => open(f.economy.treasury.fees, c.settings.chat))).find((b) => looksLike(asSaid(said, b), next)) ?? next
}
