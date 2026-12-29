import { span } from '@/components/game/units'
import { coins } from '@/lib/client'
import { AFTER_WHY, BEFORE_WHY, lateInto, LEAST_HOLD, WORTH_SAYS, type MatchGot, type MatchWorth, type Person, type PersonState, type RoomInfo, type RoomKind, type RoomLook, type RoomWay } from '@/lib/rooms'
import { partyFits, type MatchFormat } from '@/lib/match'
import { allEven, cameIn, orderWord, sharedPlace, type CameIn } from '@/lib/places'
import { listed } from '@/lib/rules'
import type { GameDetail } from '@/lib/types'
import type { LinkView } from './link'

// Everything a player reads around a match. The reasons are the finished sentences of rooms.ts, and exactly one is shown.

type RoomGame = Pick<GameDetail, 'symbol' | 'economy' | 'rulePot'>
const DAY = 86_400_000
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const amount = (n: number, game: Pick<GameDetail, 'symbol'>) => `${coins(n)} ${game.symbol}`
/** What somebody has to hold to be paid for a match. */
const toHold = ({ economy, rulePot }: RoomGame) => economy.treasury.matchPrize?.minHold ?? rulePot?.minHold ?? LEAST_HOLD

/** The line over the countdown, and under it why there is no prize for him. */
export function worthLines(w: MatchWorth, game: RoomGame, now: number): { text: string; why: string | null } {
  const why = w.why && BEFORE_WHY[w.why].replace('{n}', amount(w.need ?? toHold(game), game)).replace('{t}', span(DAY - (now % DAY)))
  return { text: w.prize >= 1 ? WORTH_SAYS.prize.replace('{n}', amount(w.prize, game)) : WORTH_SAYS[w.counts], why }
}
/** What stays at the top while they play. Null when there is nothing to win. */
export const prizeLine = (w: MatchWorth | null, game: RoomGame) => (w && w.prize >= 1 ? `If you win: ${amount(w.prize, game)}` : null)

/** The format that is played or comes next. Null in a game without. */
export const formatIn = (view: Pick<LinkView, 'room'> & Partial<Pick<LinkView, 'frame'>>): MatchFormat | null => view.frame?.facts.formats?.find((f) => f.id === view.room?.format) ?? null
const isSided = (f: MatchFormat | null) => f?.sides.as === 'uneven' || (f?.sides.as === 'equal' && f.sides.of > 1)
/** Whether friends in a room of their own can go and play against others now, and why not. Null: yes. */
export function whyNotTogether(f: MatchFormat | null, people: number): string | null {
  if (!f) return 'none'
  if (people > 1 && !f.join.includes('party')) return `In “${f.name}” everybody is for himself, so friends cannot stay together.`
  return partyFits(f, people) ? null : `You are ${people}, and that is more than one side takes in “${f.name}”.`
}

/** "You came in third of 4." Whoever shares his place reads that too: three times "first" would be nobody's. */
function placeWords(c: CameIn | null, way: RoomWay): string {
  // Against computers only a place says nothing. What everybody has reached stands in the game.
  if (way === 'team' || !c || c.of < 2) return 'The match is over.'
  const shared = sharedPlace(c)
  if (shared) return `${allEven(c) ? 'A draw. ' : ''}${shared}.`
  return c.sided ? (c.place === 1 ? 'Your side was first.' : `Your side came in ${orderWord(c.place)}${c.of > 2 ? ` of ${c.of}` : ''}.`) : `You came in ${orderWord(c.place)} of ${c.of}.`
}
/** Who had which place in the last match, as this screen has seen it. */
export const placedIn = ({ match, room }: Pick<LinkView, 'match' | 'room'>, f: MatchFormat | null, seat = room?.seat ?? 0): CameIn | null =>
  match?.places && room ? cameIn(match.places, seat, isSided(f) || (!f && room.side > 1) ? (n) => match.sides?.[n] : null) : null

export interface Result { title: string; /** What it has brought, the coins first. */ lines: string[]; /** One reason, or none. */ why: string | null; /** Signing in would help with the next one. */ guest: boolean; waits: boolean }
/** The end of a match for this player. Null until it is over. signed: he is signed in by now. */
export function resultOf(view: Pick<LinkView, 'match' | 'room'> & Partial<Pick<LinkView, 'frame'>>, game: RoomGame, signed = false): Result | null {
  const { match, room } = view
  if (!match?.over || !room) return null
  const f = formatIn(view), { got } = match, mine = placedIn(view, f)
  if (!got || got.waits) return { title: placeWords(mine, room.way), lines: [], why: got ? AFTER_WHY.waits : null, guest: false, waits: true }
  const why = got.why && ({ ...BEFORE_WHY, ...AFTER_WHY })[got.why].replace('{n}', got.why === 'dear' ? amount(got.prize, game) : amount(got.need ?? toHold(game), game)).replace('{t}', 'a while')
  const guest = got.why === 'guest'
  // The site says who has come in where. Until it has, there is what this screen saw. It counts only those who can win, so whom he shares its place with nobody here knows.
  const place = got.place === null || got.place === mine?.place ? mine : { place: got.place, shares: 0, of: Math.max(mine?.of ?? 0, got.place), sided: isSided(f) }
  return {
    title: got.won ? (isSided(f) ? 'Your side won.' : 'You won.') : placeWords(place, room.way), lines: got.lines,
    // The line about his prize says already that it is on its way.
    why: got.why === 'waits' && got.lines.length > 0 ? null : guest && signed ? WORTH_SAYS.signed : why, guest: guest && !signed, waits: false,
  }
}
/**
 * What he reads when he is out of the room. The creator can end playing together in the second in which somebody wins, and
 * the next ticket is refused before he has read that he has won. So the end of the match comes first.
 */
export function outOf(view: Pick<LinkView, 'match' | 'room'> & Partial<Pick<LinkView, 'frame'>>, text: string, game: RoomGame, signed = false): { title: string; lines: string[]; why: string | null; text: string } {
  const r = resultOf(view, game, signed)
  return r ? { title: r.title, lines: r.lines, why: r.why, text: `There is no next match for you here. ${text}` } : { title: 'You are not in the room', lines: [], why: null, text }
}
/** The same as one line, for a match that is long over when the site knows. */
export const lateNews = (got: MatchGot, game: RoomGame): string | null => {
  // Somebody who has won and gets nothing, or another number, wants to know why.
  const why = got.won && (got.why === 'sold' || got.why === 'stuck' || got.why === 'taken' || got.why === 'dear') ? AFTER_WHY[got.why].replace('{n}', amount(got.why === 'dear' ? got.prize : got.need ?? toHold(game), game)) : ''
  const text = [got.won ? 'You won your last match.' : '', ...got.lines, why].filter(Boolean).join(' ')
  return text ? `${got.won ? '' : 'From your last match: '}${text}` : got.why === 'differ' || got.why === 'even' || got.why === 'silent' || got.why === 'apart' || got.why === 'high' || got.why === 'idle' || got.why === 'broke' ? `About your last match: ${AFTER_WHY[got.why]}` : null
}

// ---- Who is here ---------------------------------------------------------------------------------

/** Who has come while a match runs and is in the next one. null: nobody. */
export function waitsFor(room: Pick<RoomInfo, 'people' | 'seat'> | null): { seats: number[]; text: string } | null {
  const seats = room?.people.filter((p) => p.state === 'watching').map((p) => p.seat) ?? []
  return seats.length === 0 ? null : { seats, text: seats.length === 1 ? 'Your friend is here and waits for the next match.' : `${seats.length} friends are here and wait for the next match.` }
}
/** He is the only person who plays, so he can end the match for himself. With rounds only this round would be over. */
export const canBeginAnew = (room: Pick<RoomInfo, 'people' | 'seat'>, f: MatchFormat | null) => (f?.rounds.of ?? 1) < 2 && room.people.every((p) => p.seat === room.seat || p.state === 'watching')

/** The room with only those who are really there. Whoever has closed the page or put it aside keeps his seat for a while, and nobody can play with him. */
export const present = <R extends Pick<RoomInfo, 'people' | 'seat'>>(room: R): R => ({ ...room, people: room.people.filter((p) => p.seat === room.seat || p.state !== 'away') })

const STATE: Record<PersonState, string> = { loading: 'Loading', here: '', playing: 'Playing', out: 'Out', watching: 'Comes in next', away: 'Away' }
export const stateWords = (p: Person, phase: RoomInfo['phase']) => (p.state === 'playing' && phase !== 'match' ? '' : STATE[p.state])

/** Under the names, about the places nobody has taken. */
export function freePlaces(room: Pick<RoomInfo, 'people' | 'most' | 'bots' | 'as' | 'side'>, f: MatchFormat | null = null): string {
  const n = room.most - room.people.length
  if (n <= 0) return 'Every place is taken.'
  const free = `${n} free ${n === 1 ? 'place' : 'places'}.`
  // Next to "One more person is needed" the computers would only confuse.
  if (f) return f.fill > room.people.length && !needsOneMore(room, f) ? `${free} ${f.fill >= room.most ? 'Computer players take them.' : `Computer players come in until ${f.fill} are in the match.`}` : free
  return room.bots && !needsOneMore(room) ? `${free} Computer players take ${n === 1 ? 'it' : 'them'}.` : free
}
/** Against computers only there is nobody to be the last one, and a duel needs a second person. */
export const needsOneMore = (room: Pick<RoomInfo, 'people' | 'bots' | 'as' | 'side'>, f: MatchFormat | null = null) => f ? f.fill === 0 && room.people.length < leastOf(f) : room.people.length < (room.as === 'last' ? room.side + 1 : room.as === 'turns' && !room.bots ? 2 : 1)
/** The same number as least() in rooms/room.ts. */
const leastOf = (f: MatchFormat) => Math.max(f.people.least, f.sides.as === 'together' ? 1 : 2)
export function startWords(room: Pick<RoomInfo, 'people' | 'bots' | 'as' | 'side'>, f: MatchFormat | null = null): string {
  if (needsOneMore(room, f)) { const n = f ? leastOf(f) - room.people.length : 1; return n > 1 ? `${n} more people are needed` : 'One more person is needed' }
  return room.people.length === 1 ? (room.bots ? 'Start with computer players' : 'Start alone') : 'Start'
}
/** Said in a private lobby before the start, and on the card behind its link. The same rule as pointsCount() on the server. */
export const PRIVATE_COUNTS = 'This is a private lobby, so nothing in it counts: no points, no coins, no progress.'

/** The same in a starting game of /try, where nothing ever counts. */
export const PRACTICE_FRIENDS = 'It is practice, so nothing in it counts.'

/** The card behind a link: who is there, and what happens to somebody who comes in now. */
export function lookWords(look: RoomLook, as: RoomKind | null): string {
  const { names, people, most, way, phase, late } = look
  if (people === 0) return 'Nobody is there right now. Go in first, and the others find you there.'
  const more = people - names.length, who = listed([...names, ...(more > 0 ? [`${more} more`] : [])])
  const here = `${who || `${people} people`} ${people === 1 ? 'is' : 'are'} here. ${people} of ${most}.`
  if (people >= most) return `${here} The room is full right now.`
  if (phase !== 'match' && phase !== 'countdown') return here
  const into = late ?? (way && lateInto(way, as)), next = `You come in with the next ${as === 'race' ? 'race' : 'match'}.`
  return `${here} They are playing. ${into === 'now' ? 'You come in at once.' : into === 'seat' ? 'You take the place of a computer player, or come in with the next match.' : next}`
}

/** The same for a link into a starting game. Whoever opens it knows one of them, but not under the name he has in here. */
export function friendWords(look: RoomLook, as: RoomKind | null): string {
  const { names, people, most, way, phase, late } = look, more = most - people
  if (people === 0) return 'Nobody is there right now. Go in first, and the others find you there.'
  const here = people === 1 ? `Your friend is here${names[0] ? ` as ${names[0]}` : ''}.` : `${people} people are here.`
  if (more <= 0) return `${here} Every place is taken right now.`
  if (phase !== 'match' && phase !== 'countdown') return `${here} There is room for ${more} more.`
  const into = late ?? (way && lateInto(way, as)), is = as === 'race' ? 'race' : 'match'
  return `${here} ${people === 1 ? `A ${is} has begun.` : 'They are playing.'} ${into === 'now' ? 'You come in at once.' : into === 'seat' ? 'You take the place of a computer player, or come in with the next match.' : `You come in with the next ${is}.`}`
}

/** One line about the room for the bar at the top. */
export function barWords(view: Pick<LinkView, 'step' | 'open' | 'room'>): string {
  const { step, open, room } = view
  if (step === 'lost') return 'Connection lost. Coming back'
  if (!room) return 'Going in'
  const others = room.people.length - 1, me = room.people.find((p) => p.seat === room.seat)
  switch (room.phase) {
    // starts: a lobby that somebody has opened, before its first match. It waits a little for more people.
    case 'waiting': return others === 0 ? (open ? (room.starts ? 'Your lobby is on the list. Waiting for others' : 'Waiting for somebody to play with') : 'Send the link to your friends') : open ? (room.starts && room.left !== null ? 'It starts in a moment, or at once when everybody has pressed Start' : 'It starts when everybody has loaded') : upper(`${others === 1 ? 'one friend is' : `${others} friends are`} here`)
    case 'countdown': return me && me.state !== 'watching' ? 'Get ready' : 'You come in with the next match'
    case 'match': return me?.state === 'watching' ? 'You come in with the next match' : me?.state === 'out' ? 'You are out. You can watch the others' : 'The match goes on while you are here'
    case 'result': return open ? (others ? 'The next match starts by itself' : 'Nobody else is here right now') : 'Anybody can start the next match'
  }
}
