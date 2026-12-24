import { KIND_NAMES, LEAST_HOLD, ROOM_MOST, SAID_NOT, WAY_NAMES, waysOf, type ManifestRoom, type RoomKind, type SaidPart, type Together, type TogetherSaid } from '@/lib/rooms'
import type { Economy, Settings } from '@/lib/types'

// What a creator reads about playing together, and what a press on "Use it" does. Only what a game can do is ever named.

export const versusKinds = (rooms: readonly ManifestRoom[]): RoomKind[] => [...new Set(rooms.flatMap((r) => (r.way === 'versus' ? [r.as ?? 'race'] : [])))]
export const canVersus = (rooms: readonly ManifestRoom[]) => rooms.some((r) => r.way === 'versus')
export const canTeam = (rooms: readonly ManifestRoom[]) => rooms.some((r) => r.way === 'team')

const low = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
/** "Against each other, last one standing, up to 8". */
export function togetherWords(t: Together | undefined, rooms: readonly ManifestRoom[]): string {
  if (!t || t.way === 'alone') return 'For one player'
  return waysOf(t, rooms, 'works').ways.map((w) => `${WAY_NAMES[w.way]}${w.as ? `, ${low(KIND_NAMES[w.as])}` : ''}, ${w.as === 'turns' ? '2 people' : `up to ${w.most}`}`).join('. ')
}
/** The line of the closed chapter in the studio. */
export const togetherLine = (t: Together | undefined, rooms: readonly ManifestRoom[]) => (!t ? null : t.way === 'alone' ? 'Everybody plays alone.' : `${togetherWords(t, rooms) || 'Waits until your game can do it'}.`)
/** What was chosen and this game cannot do, for example after the base game was changed. */
export const cannotPlay = (t: Together | undefined, rooms: readonly ManifestRoom[]) => !!t && t.way !== 'alone' && waysOf(t, rooms, 'works').waits.length > 0

export interface Tile { id: Together['way']; name: string; text: string }
/** The answers this game can give, and nothing else. */
export function tilesFor(rooms: readonly ManifestRoom[], chosen: Together | undefined): Tile[] {
  const line = (way: 'team' | 'versus') => waysOf({ ...chosen, way, ...(way === 'team' && { as: undefined }) }, rooms, 'works').ways[0]?.line ?? rooms.find((r) => r.way === way)!.line.replaceAll('{n}', String(ROOM_MOST))
  return [
    { id: 'alone', name: 'Alone', text: 'One player in a game.' },
    ...(canTeam(rooms) ? [{ id: 'team' as const, name: WAY_NAMES.team, text: line('team') }] : []),
    ...(canVersus(rooms) ? [{ id: 'versus' as const, name: WAY_NAMES.versus, text: line('versus') }] : []),
    ...(canTeam(rooms) && canVersus(rooms) ? [{ id: 'both' as const, name: 'Both', text: 'Players choose before they start.' }] : []),
  ]
}

// ---- What was found in the description -------------------------------------------------

interface Book { economy: Economy; settings: Settings }
/** What a press adds, in the words of the page. */
export function partText(p: SaidPart, rooms: readonly ManifestRoom[]): string {
  switch (p.take) {
    case 'together': return `${togetherWords(p.together, rooms)}.`
    case 'prize': return `Whoever wins a match gets up to ${p.share}% of the prize pot.`
    case 'fees': return p.to === 'prizes' ? 'All trading fees of your game go into the prize pot.' : 'All trading fees of your game are saved for events.'
    case 'big': return `A big match at a set time is an event. It can pay up to ${p.share}% of what is saved for events.`
  }
}
export function isTaken(p: SaidPart, { economy: e, settings: s }: Book): boolean {
  switch (p.take) {
    case 'together': return !!s.together && s.together.way === p.together.way && (!p.together.as || s.together.as === p.together.as) && (!p.together.most || s.together.most === p.together.most)
    case 'prize': return e.treasury.matchPrize !== undefined
    case 'fees': return e.treasury.fees[p.to] === 100
    case 'big': return false
  }
}
/** The book with this part in it. An event needs a time, so that one opens the planner instead. */
export function withPart<B extends Book>(p: SaidPart, book: B): B {
  const { treasury } = book.economy
  const set = (next: Partial<Economy['treasury']>): B => ({ ...book, economy: { ...book.economy, treasury: { ...treasury, ...next } } })
  switch (p.take) {
    case 'together': return { ...book, settings: { ...book.settings, together: p.together } }
    case 'prize': return set({ matchPrize: { share: p.share, minHold: treasury.matchPrize?.minHold ?? LEAST_HOLD } })
    case 'fees': return set({ fees: { prizes: 0, events: 0, build: 0, burn: 0, [p.to]: 100 } })
    case 'big': return book
  }
}
/**
 * The answer "whoever wins a match gets a part of it": people play against each other, the winner gets a part, and money
 * comes into that pot. A creator who already sends something there keeps their own split.
 */
export function withMatch<B extends Book>(said: TogetherSaid | null | undefined, book: B): B {
  const { fees, shop } = book.economy.treasury, filled = fees.prizes + shop.prizes > 0
  return (said?.parts ?? []).filter((p) => p.take === 'together' || p.take === 'prize' || (p.take === 'fees' && p.to === 'prizes' && !filled)).reduce((b, p) => withPart(p, b), book)
}
/** A game saves its fees for events anyway, so that part is only shown when it changes something. */
export const worthSaying = (said: TogetherSaid | null | undefined, book: Book): SaidPart[] => (said?.parts ?? []).filter((p) => p.take !== 'fees' || p.to === 'prizes' || book.economy.treasury.fees.events < 100)

/** Everything that cannot be had like that, each sentence once. */
export const notSaid = (said: TogetherSaid | null | undefined): { said: string; text: string }[] =>
  (said?.not ?? []).filter((n, i, all) => all.findIndex((x) => x.why === n.why) === i).map((n) => ({ said: n.said, text: SAID_NOT[n.why].replace('{n}', String(ROOM_MOST)) }))
