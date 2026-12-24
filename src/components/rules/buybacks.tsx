'use client'

import { cx } from '@/components/ui'
import { setAside } from '@/lib/split'
import { BUYBACK_RULE, buybackLacks, buybackRules, describeBuyback, describeBuybacks } from '@/lib/rules'
import { BUYBACK_LIMITS, type Buyback, type BuybackOn } from '@/lib/types'
import { BuybackOffer, BuybackSet, openBuyback, withBuyback } from './buyback-said'
import { ruleLine } from './chapters'
import { asItRuns, itself, useDesk, waysNow } from './context'
import { AddButton, Entry, Example, Examples, Part } from './entry'
import { NumberField, Select, Slider, TextButton } from './fields'
import { PotIcon } from './icons'
import { newId } from './ids'
import { MinutesField } from './length'

export const MOST_BUYBACKS = 4
const NAMES: Record<BuybackOn, string> = {
  minutes: 'Time', volume: 'Trading', cap: 'Market cap', runs: 'Runs played', matches: 'Matches played', players: 'New players', spent: 'Coins spent in the shop',
}
/** What the number is counted in. */
const COUNTED: Record<Exclude<BuybackOn, 'minutes'>, { label: string; unit?: string; before?: string; hint: string }> = {
  volume: { label: 'Every so much traded', before: '$', hint: 'Buying and selling both count.' },
  cap: { label: 'Every time it has grown by', before: '$', hint: 'Counted from where it was at the last buyback.' },
  runs: { label: 'Every so many runs', hint: 'Only runs that count for the boards.' },
  matches: { label: 'Every so many matches', hint: 'Only matches that were played to the end.' },
  players: { label: 'Every so many new players', hint: 'Players who come for the first time and play a run that counts.' },
  spent: { label: 'Every so many coins spent', hint: 'Everything players buy in your shop.' },
}
const IDEAS: Omit<Buyback, 'id'>[] = [{ on: 'minutes', every: 60, share: 100 }, { on: 'volume', every: 500, share: 100 }, { on: 'matches', every: 100, share: 100 }, { on: 'runs', every: 100, share: 100 }]
const said = (b: Buyback, symbol: string) => describeBuyback(b, symbol).replace(/\bNaN\b/g, '...')
const Coin = () => <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-pot-burn text-white"><PotIcon pot="burn" className="size-6" /></span>

/** When the money that is set aside buys coins back: on every so much of something, or by itself. */
export function Buybacks() {
  const desk = useDesk(), { book, change, game, goTo, showNew, problem, checked, terms } = desk
  const e = book.economy, t = e.treasury, runs = asItRuns(desk)
  const written = itself(desk) && game.buyback, mine = t.buybacks ?? [], rules = buybackRules(e)
  const set = (next: Buyback[]) => { const { buybacks: _old, ...rest } = t; change({ treasury: next.length ? { ...rest, buybacks: next } : rest }) }
  const patch = (id: string, next: Partial<Buyback>) => set(mine.map((b) => (b.id === id ? { ...b, ...next } : b)))
  const add = (b: Omit<Buyback, 'id'>) => { const next = { ...b, id: newId() }; set([...mine, next]); showNew(next.id) }
  // Matches only where there are any. One that was chosen before stays to be seen.
  const matches = waysNow(desk).length > 0
  const options = (b: Buyback) => (Object.keys(NAMES) as BuybackOn[]).filter((on) => on !== 'matches' || matches || b.on === 'matches')
  const money = runs.treasury.fees.burn > 0 || runs.treasury.shop.burn > 0
  const offer = written ? null : openBuyback(game.buyback, e)
  const alone = written || mine.length || rules.length ? [] : describeBuybacks(runs, game.symbol)
  return (
    <Part id="part-buybacks" title="Buybacks" text={`The money you set aside for this buys ${game.symbol} on the market and burns it, so those coins are gone for good. You say when, or it runs by itself.`}>
      {offer && <div className="mb-6"><BuybackOffer said={offer} terms={terms} title="From your description. It counts once you add it." onTake={() => change(withBuyback(e, offer, !!game.live, !!book.events?.length, game.asked))} /></div>}
      {written && <div className="mb-6"><BuybackSet said={written} terms={terms}>It runs like this. <TextButton className="inline! min-h-0! py-0!" onClick={() => change(withBuyback(e, written, false, !!book.events?.length, game.asked))}>Change it</TextButton></BuybackSet></div>}
      {mine.length > 0 && (
        <ul className="space-y-2">
          {mine.map((b) => (
            <Entry key={b.id} id={b.id} at={`buybacks.${b.id}`} name={NAMES[b.on]} text={said(b, game.symbol)} mark={<Coin />} removeLabel="Remove this buyback" onRemove={() => set(mine.filter((x) => x.id !== b.id))}>
              <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
                <div>
                  <label htmlFor={`on-${b.id}`} className="mb-1.5 block text-sm font-semibold">What starts it</label>
                  <Select id={`on-${b.id}`} className="h-12 w-full" value={b.on} onChange={(ev) => patch(b.id, { on: ev.target.value as BuybackOn, every: ev.target.value === 'minutes' ? 60 : NaN })}>
                    {options(b).map((on) => <option key={on} value={on}>{NAMES[on]}</option>)}
                  </Select>
                </div>
                {b.on === 'minutes' ? <MinutesField label="One every" value={b.every} onChange={(every) => patch(b.id, { every })} units={['minute', 'hour', 'day', 'week']} {...BUYBACK_LIMITS.minutes} checked={checked} minText="A buyback is a trade that costs fees, so they come no closer together." />
                  : <NumberField {...COUNTED[b.on]} unit={b.on === 'spent' ? game.symbol : undefined} value={b.every} onChange={(every) => patch(b.id, { every })} error={problem(`buybacks.${b.id}.every`)} checked={checked} />}
                <div className="lg:col-span-2">
                  <p className="num text-sm font-semibold">{b.share === 100 ? 'It uses all of the buyback money' : `It uses ${b.share}% of the buyback money`}</p>
                  <Slider aria-label="How much of the buyback money it uses" aria-valuetext={`${b.share}%`} value={b.share} min={5} max={100} step={5} onChange={(share) => patch(b.id, { share })} />
                  <p className="text-[13px] text-ink-3">Of what is there at that moment. The rest waits for the next one.</p>
                </div>
              </div>
            </Entry>
          ))}
        </ul>
      )}
      {rules.length > 0 && (
        <div className={cx(mine.length > 0 && 'mt-5')}>
          <p className="mb-1 text-[15px] font-semibold text-ink-2">From your rules</p>
          <ul className="divide-y divide-line">{rules.map((r) => <li key={r.id} className="num py-2.5">{ruleLine(r, terms)}</li>)}</ul>
        </div>
      )}
      {alone.map((line) => <p key={line} className="num mb-5 max-w-[64ch]">{line}</p>)}
      {!mine.length && !rules.length && !offer && !written && (
        <Examples>
          {IDEAS.filter((b) => b.on !== (matches ? 'runs' : 'matches')).map((b) => (
            <Example key={b.on} name={NAMES[b.on]} text={describeBuyback(b, game.symbol)} mark={<Coin />} onTake={() => add(b)} />
          ))}
        </Examples>
      )}
      {mine.length > 0 && <AddButton full={mine.length >= MOST_BUYBACKS ? `${MOST_BUYBACKS} of them is the most a game can have.` : null} onClick={() => add({ on: 'minutes', every: 60, share: 100 })}>Add another</AddButton>}
      {buybackLacks(runs) && (
        <p role="note" className="mt-3 flex flex-wrap items-center gap-x-4 rounded-[18px] bg-down-soft px-5 py-2.5 text-down">
          Nothing is set aside for buybacks, so no new money comes in for them.
          <TextButton className="text-down! decoration-current!" onClick={() => change({ treasury: setAside(t, 20) })}>Set aside 20%</TextButton>
        </p>
      )}
      <p className="mt-4 max-w-[70ch] text-pretty text-[15px] text-ink-2">
        {(money || mine.length > 0 || rules.length > 0) && `${BUYBACK_RULE} `}Something in the game can start one too, like every 100 bosses beaten. <TextButton className="inline! min-h-0! py-0!" onClick={() => goTo('rules')}>Write a rule for that</TextButton>
      </p>
    </Part>
  )
}
