import { ordinal, span } from '@/components/game/units'
import { coins } from '@/lib/client'
import { AFTER_WHY, BEFORE_WHY, lateInto, LEAST_HOLD, WORTH_SAYS, type MatchGot, type MatchWorth, type Person, type PersonState, type RoomInfo, type RoomKind, type RoomLook, type RoomWay } from '@/lib/rooms'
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

/** "You came in third of 4." */
function placeWords(place: number | null, of: number, way: RoomWay): string {
  if (way === 'team' || !place) return 'The match is over.'
  const words = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth']
  return `You came in ${words[place - 1] ?? ordinal(place)}${of > 1 ? ` of ${of}` : ''}.`
}

export interface Result { title: string; /** What it has brought, the coins first. */ lines: string[]; /** One reason, or none. */ why: string | null; /** Signing in would help with the next one. */ guest: boolean; waits: boolean }
/** The end of a match for this player. Null until it is over. signed: he is signed in by now. */
export function resultOf(view: Pick<LinkView, 'match' | 'room'>, game: RoomGame, signed = false): Result | null {
  const { match, room } = view
  if (!match?.over || !room) return null
  const { got } = match, mine = match.places?.[room.seat] ?? null, of = match.places?.filter(Boolean).length ?? 0
  // The site says who has come in where. Until it has, there is what this screen saw.
  const place = got?.place ?? mine
  if (!got || got.waits) return { title: placeWords(mine, of, room.way), lines: [], why: got ? AFTER_WHY.waits : null, guest: false, waits: true }
  const why = got.why && ({ ...BEFORE_WHY, ...AFTER_WHY })[got.why].replace('{n}', got.why === 'dear' ? amount(got.prize, game) : amount(got.need ?? toHold(game), game)).replace('{t}', 'a while')
  const guest = got.why === 'guest'
  return {
    title: got.won ? 'You won.' : placeWords(place, Math.max(of, place ?? 0), room.way), lines: got.lines,
    // The line about his prize says already that it is on its way.
    why: got.why === 'waits' && got.lines.length > 0 ? null : guest && signed ? WORTH_SAYS.signed : why, guest: guest && !signed, waits: false,
  }
}
/**
 * What he reads when he is out of the room. The creator can end playing together in the second in which somebody wins, and
 * the next ticket is refused before he has read that he has won. So the end of the match comes first.
 */
export function outOf(view: Pick<LinkView, 'match' | 'room'>, text: string, game: RoomGame, signed = false): { title: string; lines: string[]; why: string | null; text: string } {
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

const STATE: Record<PersonState, string> = { loading: 'Loading', here: '', playing: 'Playing', out: 'Out', watching: 'Comes in next', away: 'Away' }
export const stateWords = (p: Person, phase: RoomInfo['phase']) => (p.state === 'playing' && phase !== 'match' ? '' : STATE[p.state])

/** Under the names, about the places nobody has taken. */
export function freePlaces(room: Pick<RoomInfo, 'people' | 'most' | 'bots' | 'as' | 'side'>): string {
  const n = room.most - room.people.length
  if (n <= 0) return 'Every place is taken.'
  const free = `${n} free ${n === 1 ? 'place' : 'places'}.`
  // Next to "One more person is needed" the computers would only confuse.
  return room.bots && !needsOneMore(room) ? `${free} Computer players take ${n === 1 ? 'it' : 'them'}.` : free
}
/** Against computers only there is nobody to be the last one, and a duel needs a second person. */
export const needsOneMore = (room: Pick<RoomInfo, 'people' | 'bots' | 'as' | 'side'>) => room.people.length < (room.as === 'last' ? room.side + 1 : room.as === 'turns' && !room.bots ? 2 : 1)
export function startWords(room: Pick<RoomInfo, 'people' | 'bots' | 'as' | 'side'>): string {
  if (needsOneMore(room)) return 'One more person is needed'
  return room.people.length === 1 ? (room.bots ? 'Start with computer players' : 'Start alone') : 'Start'
}
/** What a match among friends counts for. The same rule as pointsCount() on the server. */
export function friendsCount(way: RoomWay, as: RoomKind | null): string {
  if (way === 'team') return 'As a team it counts like a run alone.'
  return as === 'race' || as === null ? 'Your points count. A win over friends who came by a link earns nothing.' : 'This is for fun. Against friends who came by a link nothing can be earned.'
}

/** The card behind a link: who is there, and what happens to somebody who comes in now. */
export function lookWords(look: RoomLook, as: RoomKind | null): string {
  const { names, people, most, way, phase } = look
  if (people === 0) return 'Nobody is there right now. Go in first, and the others find you there.'
  const more = people - names.length, who = listed([...names, ...(more > 0 ? [`${more} more`] : [])])
  const here = `${who || `${people} people`} ${people === 1 ? 'is' : 'are'} here. ${people} of ${most}.`
  if (people >= most) return `${here} The room is full right now.`
  if (phase !== 'match' && phase !== 'countdown') return here
  const into = way && lateInto(way, as)
  return `${here} They are playing. ${into === 'now' ? 'You come in at once.' : into === 'seat' ? 'You take the place of a computer player, or come in with the next match.' : 'You come in with the next match.'}`
}

/** One line about the room for the bar at the top. */
export function barWords(view: Pick<LinkView, 'step' | 'open' | 'room'>): string {
  const { step, open, room } = view
  if (step === 'lost') return 'Connection lost. Coming back'
  if (!room) return 'Going in'
  const others = room.people.length - 1, me = room.people.find((p) => p.seat === room.seat)
  switch (room.phase) {
    case 'waiting': return others === 0 ? (open ? 'Waiting for somebody to play with' : 'Send the link to your friends') : open ? 'It starts when everybody has loaded' : upper(`${others === 1 ? 'one friend is' : `${others} friends are`} here`)
    case 'countdown': return me && me.state !== 'watching' ? 'Get ready' : 'You come in with the next match'
    case 'match': return me?.state === 'watching' ? 'You come in with the next match' : me?.state === 'out' ? 'You are out. You can watch the others' : 'The match goes on while you are here'
    case 'result': return open ? (others ? 'The next match starts by itself' : 'Nobody else is here right now') : 'Anybody can start the next match'
  }
}
