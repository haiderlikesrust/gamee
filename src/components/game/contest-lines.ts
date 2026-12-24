import { coins } from '@/lib/client'
import { HOLD } from '@/lib/fair'
import { byCalendar, isShort, LONG_EVENT, SHORT, startOfNext } from '@/lib/limits'
import { serverNow } from '@/lib/clock'
import { CAP_RULE } from '@/lib/rules'
import { BOARD_ROWS, type Contest, type ContestView, type GameDetail, type PlayerState } from '@/lib/types'

// What the page says about a contest or an event, in whole sentences.

const CLOCK = { dawn: 'at dawn', day: 'by day', dusk: 'at dusk', night: 'at night' } as const
const AIR = { clear: 'under a clear sky', fog: 'in fog', rain: 'in the rain', snow: 'in the snow', embers: 'in flying embers' } as const

/** What is different in the game while an event runs, in sentences. set: how the creator has set the game for every other day. */
export function twistLine(c: ContestView, dials: GameDetail['dials'], set?: Pick<GameDetail['settings'], 'dials' | 'look'>): string | null {
  if (!c.twist) return null
  const { time, weather } = c.twist.look ?? {}
  const look = [time && time !== set?.look.time && CLOCK[time], weather && weather !== set?.look.weather && AIR[weather]].filter(Boolean).join(' and ')
  const turned = Object.entries(c.twist.dials ?? {}).flatMap(([key, v]) => {
    const d = dials.find((x) => x.key === key)
    const usual = d && (set?.dials[key] ?? d.start)
    return d && v !== usual ? [`${d.label}: ${v.toLocaleString('en-US')} instead of ${usual!.toLocaleString('en-US')}.`] : []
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

/** Short rounds need three players. The same check as in rounds.ts: those who sit it out were there too, and they are not on the board. */
const needsThree = (c: ContestView) => (c.every === 'event' ? c.endsAt - c.startsAt < LONG_EVENT : isShort({ every: c.every, step: c.step })) && (c.rivals ?? c.board.length) < SHORT.players

/** For somebody who won a recent round. from: when they can win again. */
export const restLine = (from: number) =>
  `You won a recent round, so you sit this one out. You can win again from ${new Date(from).toDateString() === new Date(serverNow()).toDateString() ? new Date(from).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : day(from)}.`

/** What can be won, in dollars. A round that would pass its prize on has nothing to win. */
export const toWin = (c: Pick<ContestView, 'prizeUsd' | 'pays'>) => (c.pays === false ? 0 : c.prizeUsd)

/** An empty pot that trades do not fill either, because the creator gives nothing to prizes. sells: there is something in the shop, whose sales can fill it. Events are paid out of savings of their own. */
export const neverFills = (c: Pick<ContestView, 'every' | 'prizeUsd'>, { fees, shop }: GameDetail['economy']['treasury'], sells = true) => c.every !== 'event' && c.prizeUsd < 0.01 && !fees.prizes && !(shop.prizes && sells)
/** Beside the prize, wherever it is shown: what somebody has to hold for all of it. Null when nothing limits it. */
export const capLine = (c: Pick<ContestView, 'holdCap' | 'holdLine'>): string | null => (c.holdCap ? c.holdLine ?? CAP_RULE : null)
/** The most this player can win where a prize is limited by what the winner holds, in dollars. About, because the price moves. */
export const capUsd = (c: Pick<ContestView, 'holdCap'>, player: Pick<PlayerState, 'balance'> | null, price: number) => (c.holdCap && player ? Number(HOLD.times) * player.balance * price : Infinity)

/** The same as a sentence, when that is nothing at all: a place that wins would then bring no coins. */
export const emptyHands = (c: Pick<ContestView, 'holdCap'>, { symbol, pool }: { symbol: string; pool: Pick<GameDetail['pool'], 'priceUsd'> }, balance: number | null): string | null =>
  c.holdCap && balance !== null && capUsd(c, { balance }, pool.priceUsd) < 0.01 ? `You win up to ${HOLD.times} times what you hold, so you need ${symbol} in your wallet before the run.` : null

/** Why a place that wins brings nothing as things stand. Null when it does. */
export const notYet = (c: ContestView): string | null =>
  needsThree(c) ? `It counts once ${SHORT.players} players who can win have a score.` : c.pays === false ? 'The prize is still too small to send, so it goes on to the next round.' : null

/** What somebody who is signed in should know about their place. */
export function placeLine(c: ContestView, { creator, symbol, pool }: Pick<GameDetail, 'creator' | 'symbol' | 'pool'>, wallet: string | null, balance: number | null, rests?: PlayerState['rests'], off?: PlayerState['off']): string {
  if (wallet === creator) return 'The wallet that launched the game cannot win.'
  if (!wallet) return 'Connect a wallet before you play, or your score cannot win.'
  if (rests?.[c.id]) return restLine(rests[c.id]!)
  const at = c.board.findIndex((r) => r.wallet === wallet)
  const short = c.minHold > 0 && balance !== null && balance < c.minHold ? ` To win you need ${coins(c.minHold - balance)} more ${symbol} in your wallet.` : ''
  // Without a word they would only see that their score is gone.
  if (at < 0 && off) return `Your run with ${coins(off.score)} ${off.score === 1 ? 'point' : 'points'} is on no board right now. Under “Earn” you can read why.${short}`
  // Only the first ones are sent, so somebody further down may well have played.
  if (at < 0) return `${c.board.length >= BOARD_ROWS ? `You are not among the first ${BOARD_ROWS} yet.` : 'You are not on this board yet.'}${short}`
  return `You are in place ${at + 1}. ${at < c.winners ? notYet(c) ?? emptyHands(c, { symbol, pool }, balance) ?? 'That wins if it stays so.' : `The first ${c.winners} win.`}${short}`
}
