import { formatsOf, linesOf, type Plays } from '@/lib/match'
import { KIND_NAMES, SAID_NOT, WAY_MOST, WAY_NAMES, waysOf, type ManifestRoom, type RoomKind, type SaidPart, type Together, type TogetherSaid } from '@/lib/rooms'
import { undecided } from '@/lib/rules'
import { asSaid, ownWays as own, withPart, type Book, type Meets } from '@/lib/together'

export { asSaid, isTaken, withFormat, withFormats, withPart, type Meets } from '@/lib/together'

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
/** The same with formats: "Duos, up to 24. Duel, 2 people". */
export const meetWords = (s: Meets, plays: Plays): string => (own(s) ? formatsOf(s, plays, 'works').formats.map(({ format: { name, people } }) => `${name}, ${people.most === people.least ? people.most : `up to ${people.most}`}${people.most === 2 ? ' people' : ''}`).join('. ') : togetherWords(s.together, plays.rooms))
/** The line of the closed chapter in the studio. */
export const togetherLine = (s: Meets, plays: Plays) => (own(s) ? `${meetWords(s, plays) || 'Waits until your game can do it'}.` : oldLine(s.together, plays.rooms))
const oldLine = (t: Together | undefined, rooms: readonly ManifestRoom[]) => (!t ? null : t.way === 'alone' ? 'Everybody plays alone.' : `${togetherWords(t, rooms) || 'Waits until your game can do it'}.`)
/** What was chosen and this game cannot do, for example after the base game was changed. */
export const cannotPlay = (s: Meets, plays: Plays) => (own(s) ? formatsOf(s, plays, 'works').waits.length > 0 : !!s.together && s.together.way !== 'alone' && waysOf(s.together, plays.rooms, 'works').waits.length > 0)

export interface Tile { id: Together['way']; name: string; text: string }
/** The answers this game can give, and nothing else. */
export function tilesFor(rooms: readonly ManifestRoom[], chosen: Together | undefined): Tile[] {
  const line = (way: 'team' | 'versus') => waysOf({ ...chosen, way, ...(way === 'team' && { as: undefined }) }, rooms, 'works').ways[0]?.line ?? rooms.find((r) => r.way === way)!.line.replaceAll('{n}', String(WAY_MOST))
  return [
    { id: 'alone', name: 'Alone', text: 'One player in a game.' },
    ...(canTeam(rooms) ? [{ id: 'team' as const, name: WAY_NAMES.team, text: line('team') }] : []),
    ...(canVersus(rooms) ? [{ id: 'versus' as const, name: WAY_NAMES.versus, text: line('versus') }] : []),
    ...(canTeam(rooms) && canVersus(rooms) ? [{ id: 'both' as const, name: 'Both', text: 'Players choose before they start.' }] : []),
  ]
}

// ---- What was found in the description -------------------------------------------------

/** What a press adds, in the words of the page. */
export function partText(p: SaidPart, rooms: readonly ManifestRoom[]): string {
  switch (p.take) {
    case 'together': return `${togetherWords(p.together, rooms)}.`
    case 'format': return `${p.near ? 'The closest your game can do. ' : ''}${p.format.name}: ${linesOf(p.format).join(' ')}`
    case 'prize': return `Whoever wins a match gets up to ${p.share}% of the prize pot.`
    case 'fees': return p.to === 'prizes' ? 'All trading fees of your game go into the prize pot.' : 'All trading fees of your game are saved for events.'
    case 'quiet': return 'People cannot write to each other.'
    case 'big': return `A big match at a set time is an event. It can pay up to ${p.share}% of what is saved for events.`
  }
}
/**
 * The answer "whoever wins a match gets a part of it": people play against each other, the winner gets a part, and money
 * comes into that pot. A creator who already sends something there keeps their own split.
 */
export function withMatch<B extends Book>(said: TogetherSaid | null | undefined, book: B): B {
  const { fees, shop } = book.economy.treasury, filled = fees.prizes + shop.prizes > 0
  return (said?.parts ?? []).filter((p) => p.take === 'together' || p.take === 'format' || p.take === 'prize' || (p.take === 'fees' && p.to === 'prizes' && !filled)).reduce((b, p) => withPart(p, b), book)
}
/** What the words of a description say, and what only a model found in it. */
export const alsoRead = (said: TogetherSaid | null | undefined, more: unknown[] | undefined): TogetherSaid | null => (more?.length ? { parts: [...(said?.parts ?? []), ...more as SaidPart[]], not: said?.not ?? [] } : said ?? null)
/** The answer "the closest": every way to play that was read in the description, as far as this game can do it. */
export const withNear = <B extends Book>(said: TogetherSaid | null | undefined, book: B): B => (said?.parts ?? []).filter((p) => p.take === 'format').reduce((b, p) => withPart(p, b), asSaid(said, book, true))
/** Saving the fees for events is only shown when it changes something. */
export const worthSaying = (said: TogetherSaid | null | undefined, book: Book): SaidPart[] => (said?.parts ?? []).filter((p) => p.take !== 'fees' || p.to === 'prizes' || book.economy.treasury.fees.events < 100 || undecided(book.economy.treasury))

/** Everything that cannot be had like that, each sentence once. */
export const notSaid = (said: TogetherSaid | null | undefined): { said: string; text: string }[] =>
  (said?.not ?? []).filter((n, i, all) => all.findIndex((x) => x.why === n.why && x.text === n.text) === i).map((n) => ({ said: n.said, text: n.text ?? SAID_NOT[n.why].replace('{n}', String(n.n ?? WAY_MOST)) }))
