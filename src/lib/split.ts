import type { Treasury } from './types'

// Dividing 100 whole percents. Whatever somebody does to one part, the others make room,
// so there is never a sum to fix.

export type Parts<P extends string> = Record<P, number>

const whole = (n: number) => (Number.isFinite(n) ? Math.min(Math.max(Math.round(n), 0), 100) : 0)
const keys = <P extends string>(parts: Parts<P>) => Object.keys(parts) as P[]

/** Cuts `total` by weight into whole numbers. What rounding leaves over goes to those who lost most by it. */
function cut<P extends string>(total: number, weights: Parts<P>): Parts<P> {
  const sum = keys(weights).reduce((n, k) => n + weights[k], 0)
  const exact = keys(weights).map((k) => ({ k, x: (total * weights[k]) / sum }))
  const out = Object.fromEntries(exact.map(({ k, x }) => [k, Math.floor(x)])) as Parts<P>
  let left = total - exact.reduce((n, { x }) => n + Math.floor(x), 0)
  for (const { k } of exact.toSorted((a, b) => (b.x % 1) - (a.x % 1))) {
    if (left <= 0) break
    out[k]++
    left--
  }
  return out
}

/**
 * Gives one part a new size. The others keep their proportions. When none of them has anything, `rest` takes what is
 * left, or `other` if the part itself is `rest`. Always start from the split as it was before this part was touched:
 * then going up and back down again ends where it began.
 */
export function setPart<P extends string>(from: Parts<P>, part: NoInfer<P>, to: number, rest: NoInfer<P>, other: NoInfer<P>): Parts<P> {
  const size = whole(to)
  const others = Object.fromEntries(keys(from).filter((k) => k !== part && from[k] > 0).map((k) => [k, from[k]])) as Parts<P>
  const taken = keys(others).length ? cut(100 - size, others) : ({ [part === rest ? other : rest]: 100 - size } as Parts<P>)
  return Object.fromEntries(keys(from).map((k) => [k, k === part ? size : taken[k] ?? 0])) as Parts<P>
}

/** Moves the divider between two parts. Nobody else is touched. */
export function moveDivider<P extends string>(from: Parts<P>, left: NoInfer<P>, right: NoInfer<P>, by: number): Parts<P> {
  const both = from[left] + from[right]
  const size = Math.min(Math.max(Math.round(from[left] + by), 0), both)
  return { ...from, [left]: size, [right]: both - size }
}

/** Half of everything goes to prizes from now on. For a page that found contests or rules with nothing to pay them. */
export const halfToPrizes = (t: Treasury): Treasury => ({ ...t, fees: setPart(t.fees, 'prizes', 50, 'events', 'prizes'), shop: setPart(t.shop, 'prizes', 50, 'events', 'prizes') })

/** So many percent of the trades go to buybacks from now on. What is saved for events makes room first. */
export function setAside(t: Treasury, percent: number): Treasury {
  const { fees } = t, need = Math.max(percent - fees.burn, 0)
  return { ...t, fees: fees.events >= need ? { ...fees, events: fees.events - need, burn: fees.burn + need } : setPart(fees, 'burn', percent, 'events', 'prizes') }
}

/** The parts that have something, in their fixed order. */
export const filled = <P extends string>(parts: Parts<P>): P[] => keys(parts).filter((k) => parts[k] > 0)

/** The coins from the shop, divided like the trading fees. They cannot pay the AI, so that part is shared by the others. */
export function likeTrades({ prizes, events, burn }: Treasury['fees']): Treasury['shop'] {
  return prizes + events + burn ? cut(100, { prizes, events, burn }) : { prizes: 0, events: 100, burn: 0 }
}

/** What each part gets, in dollars, when this much is traded. */
export const ofTrades = (percent: number, traded: number, treasuryBps: number) => (traded * treasuryBps * percent) / 1_000_000

/** What each winner gets of a prize, as a fraction. The same weights the server pays by. */
export function places(split: 'ladder' | 'steep' | 'even', winners: number): number[] {
  const n = Math.min(Math.max(Math.round(winners) || 1, 1), 50)
  const weights = Array.from({ length: n }, (_, i) => (split === 'even' ? 1 : split === 'steep' ? 2 ** -i : 1 / (i + 1)))
  const all = weights.reduce((a, b) => a + b, 0)
  return weights.map((w) => w / all)
}
