import type { LinkView } from '@/components/together/link'
import { formatIn, needsOneMore, present, startWords, type Result } from '@/components/together/room-words'

// What a visitor reads while he tries a starting game with others. All of it is what the rooms program has just said: nobody is
// told that others are here when they are not, and no button is there that would do nothing.

/** Under the choice, about public lobbies only. Nobody writes down who plays alone, so nobody is counted who does. */
export const hereWords = (n: number) => (n < 1 ? 'Nobody else is here right now.' : n === 1 ? 'One person is here now.' : `${n} people are here now.`)

/** What a press does. start: this match. again: one more with the same friends. together: the first one for somebody who had to wait. look: a new public lobby. friends: a private lobby of his own. invite: the link of the one he is in. */
export type Does = 'start' | 'again' | 'together' | 'look' | 'friends' | 'invite' | 'alone' | 'launch'
export interface FootSays { title: string; text: string; does: Does[] }

/** Below the game, whenever he is in a room and not in a match. The way out is Leave, in the bar at the top. "Play alone" stands here only where it cannot be taken for starting this lobby alone. */
export function footSays(view: Pick<LinkView, 'step' | 'open' | 'room' | 'match'> & Partial<Pick<LinkView, 'frame'>>, result: Result | null): FootSays {
  const { open } = view, room = view.room && present(view.room)
  if (!room || view.step === 'lost') return { title: 'Connection lost. Coming back', text: 'We are trying to bring you back.', does: ['alone'] }
  const n = room.people.length, me = room.people.find((p) => p.seat === room.seat), alone = n === 1, needs = needsOneMore(room, formatIn(view))
  const others = n - 1, friends = others === 1 ? 'One friend is here.' : `${others} friends are here.`
  if (room.phase === 'match' || room.phase === 'countdown') {
    // Whoever has closed the page in the middle of a match still has his seat for a while, and the match goes on without anybody.
    if (alone && me?.state !== 'playing' && me?.state !== 'out') return { title: 'Nobody else is here right now.', text: 'Somebody has just left in the middle of a match.', does: open ? ['look', 'friends', 'alone'] : ['invite', 'alone'] }
    const is = room.as === 'race' ? 'race' : 'match', f = formatIn(view), most = room.phase !== 'match' || room.left === null || (f?.rounds.of ?? 1) > 1 ? null : Math.max(1, Math.ceil(room.left / 60_000))
    const time = most === null ? '' : ` That takes ${most} more ${most === 1 ? 'minute' : 'minutes'} at most.`
    if (!open) return { title: others === 1 ? `Your friend is in a ${is}.` : `Your friends are in a ${is}.`, text: `You start together after it.${time}`, does: ['alone'] }
    return { title: 'A match is running.', text: `You come in with the next one.${time}`, does: ['alone'] }
  }
  if (result) {
    // He came while it ran and has not played yet, so "again" would be a strange word.
    if (!open && view.match?.played === false && !alone) return { title: 'Now you can play together.', text: 'Anybody here can press Start.', does: [...(needs ? ['invite' as const] : ['together' as const]), 'alone', 'launch'] }
    if (!open) return { title: result.title, text: alone ? 'The others have left. The link still works.' : 'Again starts one more match with the same people.', does: [...(needs ? ['invite' as const] : ['again' as const]), 'alone', 'launch'] }
    // The program starts the next match with whoever is still here, so there is no button for it.
    return alone ? { title: result.title, text: 'The others have left.', does: ['look', 'alone', 'launch'] } : { title: result.title, text: 'Stay for the next match with the same people. It starts by itself.', does: ['alone', 'launch'] }
  }
  if (!open) return alone ? { title: 'Send the link to your friends.', text: 'Whoever opens it plays with you.', does: ['invite', ...(needs ? [] : ['start' as const])] } : { title: friends, text: 'Anybody here can press Start.', does: [...(needs ? [] : ['start' as const]), 'invite'] }
  const said = room.starts?.includes(room.seat) ?? false
  if (alone) {
    // Only a lobby that he has opened himself, and that has had no match yet, can be started by one person.
    if (!room.starts) return { title: 'Nobody else is here right now.', text: 'You can wait here, or open a new lobby.', does: ['look', 'friends'] }
    if (said) return { title: 'It starts in a moment.', text: 'Others can still come in.', does: [] }
    return { title: 'Nobody else is here right now.', text: 'Wait here and the next player joins you.', does: [...(needs ? [] : ['start' as const]), 'friends'] }
  }
  return {
    title: `${n} of ${room.most} are here.`,
    text: me?.state === 'loading' || room.people.some((p) => p.state === 'loading') ? 'It starts when everybody has loaded.' : said ? 'You are ready. It starts in a moment.' : room.starts ? 'It starts in a moment, or at once when everybody has pressed Start.' : 'It starts in a moment.',
    does: room.starts && !said ? ['start'] : [],
  }
}

export function doesWords(does: Does, view: Pick<LinkView, 'room'> & Partial<Pick<LinkView, 'frame'>>): string {
  switch (does) {
    case 'start': return view.room ? startWords(present(view.room), formatIn(view)) : 'Start'
    case 'together': return 'Start'
    case 'again': return 'Again'
    case 'look': return 'Open a new lobby'
    case 'friends': return 'Play with friends instead'
    case 'invite': return 'Invite'
    case 'alone': return 'Play alone'
    case 'launch': return 'Launch a coin with this game'
  }
}
