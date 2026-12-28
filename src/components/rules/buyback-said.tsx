'use client'

import type { ReactNode } from 'react'
import { setPart } from '@/lib/split'
import { describeBuyback, describeRule, runsByItself, sameRule, undecided, type Terms } from '@/lib/rules'
import type { BuybackSaid, Contest, Economy } from '@/lib/types'
import { Example, Examples } from './entry'
import { newId, newRuleId } from './ids'

// "Use 30% of the treasury for buybacks, every hour." What somebody wrote about buybacks, ready to be added with one press.

const MOST = { buybacks: 4, rules: 20 } as const

/** What of it is not in the rules yet. Null when all of it is. */
export function openBuyback(said: BuybackSaid | null | undefined, e: Economy): BuybackSaid | null {
  if (!said) return null
  const { percent, rule, ...rest } = said, mine = e.treasury.buybacks ?? []
  const buybacks = said.buybacks.filter((b) => !mine.some((x) => x.on === b.on && x.every === b.every && x.share === b.share))
  const open = { ...rest, buybacks, ...(percent !== undefined && (undecided(e.treasury) || e.treasury.fees.burn !== percent) && { percent }), ...(rule && !e.rules.some((r) => sameRule(r, rule)) && { rule }) }
  return open.percent === undefined && !open.buybacks.length && !open.rule ? null : open
}

/** One sentence for each part of it. */
export function buybackLines(said: BuybackSaid, terms: Terms): string[] {
  return [
    ...(said.percent === 0 ? ['Nothing goes to buybacks.'] : said.percent !== undefined ? [`${said.percent}% of the treasury’s fees and of the coins from the shop go to buybacks.`] : []),
    ...said.buybacks.map((b) => describeBuyback(b, terms.symbol)), ...(said.rule ? [describeRule(said.rule, terms)] : []),
  ]
}

/** The rules with it. launched: the game is live, so nothing that nobody decided runs by itself any more. */
export function withBuyback(e: Economy, said: BuybackSaid, launched: boolean, events = false, asked?: readonly Contest[]): Economy {
  const { percent, rule } = said
  let t = e.treasury
  if (percent !== undefined) {
    // The rest goes where it goes by itself: to the players.
    const from = launched ? t : runsByItself(e, events, null, asked).treasury, { own: _own, ...rest } = from
    t = { ...rest, fees: setPart(from.fees, 'burn', percent, 'events', 'prizes'), shop: setPart(from.shop, 'burn', percent, 'events', 'prizes') }
  }
  // Whoever wants none has no use for a time either.
  const { buybacks: before = [], ...without } = t, mine = percent === 0 ? [] : before.filter((b) => !said.buybacks.some((x) => x.on === b.on))
  const buybacks = [...mine, ...said.buybacks.map((b) => ({ ...b, id: newId() }))].slice(0, MOST.buybacks)
  return {
    ...e, treasury: buybacks.length ? { ...t, buybacks } : without,
    rules: rule && e.rules.length < MOST.rules && !e.rules.some((r) => sameRule(r, rule)) ? [{ ...rule, id: newRuleId() }, ...e.rules] : e.rules,
  }
}

/** What counts already because the creator wrote it, as long as they have not divided the money themselves. */
export const BuybackSet = ({ said, terms, children }: { said: BuybackSaid; terms: Terms; children: ReactNode }) => (
  <div role="status" className="rounded-[22px] bg-sunken px-5 py-4 dark:bg-line/50">
    <p className="font-semibold">Buybacks, from your description</p>
    <ul className="num mt-1 space-y-0.5">{buybackLines(said, terms).map((line) => <li key={line} className="max-w-[64ch] text-pretty text-ink-2">{line}</li>)}</ul>
    {said.note && <p className="mt-2 max-w-[64ch] text-pretty text-[15px] font-medium">{said.note}</p>}
    <div className="mt-2 text-[15px] text-ink-2">{children}</div>
  </div>
)

/** The offer, wherever it is found. */
export const BuybackOffer = ({ said, terms, title, onTake }: { said: BuybackSaid; terms: Terms; title: string; onTake: () => void }) => {
  const [first, ...more] = buybackLines(said, terms)
  return first ? <Examples title={title}><Example name={first} text={[...more, ...(said.note ? [said.note] : [])].join(' ') || 'It counts once you add it.'} onTake={onTake} /></Examples> : null
}
