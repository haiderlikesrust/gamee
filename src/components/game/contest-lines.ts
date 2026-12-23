import { coins } from '@/lib/client'
import { byCalendar, isShort, LONG_EVENT, SHORT, startOfNext } from '@/lib/limits'
import { BOARD_ROWS, type Contest, type ContestView, type GameDetail } from '@/lib/types'

// What the page says about a contest or an event, in whole sentences.

const CLOCK = { dawn: 'at dawn', day: 'by day', dusk: 'at dusk', night: 'at night' } as const
const AIR = { clear: 'under a clear sky', fog: 'in fog', rain: 'in the rain', snow: 'in the snow', embers: 'in flying embers' } as const

/** What is different in the game while an event runs, in sentences. */
export function twistLine(c: ContestView, dials: GameDetail['dials']): string | null {
  if (!c.twist) return null
  const look = [c.twist.look?.time && CLOCK[c.twist.look.time], c.twist.look?.weather && AIR[c.twist.look.weather]].filter(Boolean).join(' and ')
  const turned = Object.entries(c.twist.dials ?? {}).flatMap(([key, v]) => {
    const d = dials.find((x) => x.key === key)
    return d ? [`${d.label}: ${v.toLocaleString('en-US')} instead of ${d.start.toLocaleString('en-US')}.`] : []
  })
  const all = [...(look ? [`Played ${look}.`] : []), ...turned]
  return all.length ? all.join(' ') : null
}

const day = (ts: number) => new Date(ts).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
/** "Saturday 26 December at 18:00 to 21:00", in the time of whoever reads it. Only a browser knows that time. */
export const spanLine = (from: number, to: number) =>
  `${day(from)} to ${new Date(from).toDateString() === new Date(to).toDateString() ? new Date(to).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : day(to)}`

/** When the round after this one starts. plan: what the creator has set for this contest now. Whole days and weeks wait for midnight or Monday. */
export const againAt = (c: Pick<ContestView, 'endsAt'>, plan: Contest) => (byCalendar(plan) ? startOfNext(plan, c.endsAt - 1) : c.endsAt)

/** Short rounds need three players who could win. The same check as in rounds.ts. */
const needsThree = (c: ContestView) => (c.every === 'event' ? c.endsAt - c.startsAt < LONG_EVENT : isShort({ every: c.every, step: c.step })) && c.board.length < SHORT.players

/** What can be won, in dollars. A round that would pass its prize on has nothing to win. */
export const toWin = (c: Pick<ContestView, 'prizeUsd' | 'pays'>) => (c.pays === false ? 0 : c.prizeUsd)

/** Why a place that wins brings nothing as things stand. Null when it does. */
export const notYet = (c: ContestView): string | null =>
  needsThree(c) ? `It counts once ${SHORT.players} players who can win have a score.` : c.pays === false ? 'The prize is still too small to send, so it goes on to the next round.' : null

/** What somebody who is signed in should know about their place. */
export function placeLine(c: ContestView, { creator, symbol }: Pick<GameDetail, 'creator' | 'symbol'>, wallet: string | null, balance: number | null): string {
  if (wallet === creator) return 'The wallet that launched the game cannot win.'
  if (!wallet) return 'Connect a wallet before you play, or your score cannot win.'
  const at = c.board.findIndex((r) => r.wallet === wallet)
  const short = c.minHold > 0 && balance !== null && balance < c.minHold ? ` To win you need ${coins(c.minHold - balance)} more ${symbol} in your wallet.` : ''
  // Only the first ones are sent, so somebody further down may well have played.
  if (at < 0) return `${c.board.length >= BOARD_ROWS ? `You are not among the first ${BOARD_ROWS} yet.` : 'You are not on this board yet.'}${short}`
  return `You are in place ${at + 1}. ${at < c.winners ? notYet(c) ?? 'That wins if it stays so.' : `The first ${c.winners} win.`}${short}`
}
