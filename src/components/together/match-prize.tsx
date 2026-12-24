'use client'

import { PeopleIcon } from '@/components/rules/icons'
import { asItRuns, useDesk, waysNow, worth } from '@/components/rules/context'
import { AddButton, Part } from '@/components/rules/entry'
import { Choice, NumberField, Slider, Stepper, TextButton } from '@/components/rules/fields'
import { matchWorth } from '@/components/rules/earn-ways'
import { halfToPrizes } from '@/lib/split'
import { usd } from '@/lib/client'
import { SHORT } from '@/lib/limits'
import { formatsOf, forPoints, onSide } from '@/lib/match'
import { LEAST_HOLD, type MatchPrize } from '@/lib/rooms'

// Whoever wins a match gets a part of the prize pot. Only offered when people can play against each other.

export const MATCH_SHARE = { min: 0.5, max: 5 } as const
/** Prizes for matches one player can win a day. See docs/ROOMS.md. */
const WINS_A_DAY = 2

/** How the prize is shared among the places. A place pays only when as many are behind it as in front of it, see partOf(). */
const SPLITS = [{ id: '100', name: 'Only the first' }, { id: '70-30', name: 'First two' }, { id: '60-30-10', name: 'First three' }]

export function MatchPrizePart() {
  const desk = useDesk(), { book: { settings, economy: { treasury: t } }, change, game, problem, checked } = desk
  const versus = waysNow(desk).some((w) => w.way === 'versus')
  const p = t.matchPrize, runs = asItRuns(desk).treasury
  if (!versus && !p) return null
  const set = (next: MatchPrize | undefined) => { const { matchPrize: _old, ...rest } = t; change({ treasury: next ? { ...rest, matchPrize: next } : rest }) }
  // In a match that nobody has shaped only the first place is ever paid, so there is nothing to share out.
  const formats = settings.match ? formatsOf(settings, game, 'works').formats.map((f) => f.format) : [], split = p?.places?.join('-') ?? '100'
  const pot = game.live?.treasury.pots.prizes.usd ?? 0
  const holds = pot >= 1 ? pot : 100
  const one = p && Number.isFinite(p.share) ? matchWorth(holds, p.share) : null
  const bad = checked ? problem('matchPrize.share') : undefined
  // With this little to hold, a second wallet pays for itself with a single win.
  const cheap = pot >= 1 && one !== null && Number.isFinite(p!.minHold) && one > p!.minHold * game.price
  return (
    <Part id="part-match" title="Winning a match" text="Whoever wins a match against others gets a part of the prize pot, right after the match. Nobody pays to take part, and nobody loses coins.">
      {!p ? <AddButton onClick={() => set({ share: NaN, minHold: LEAST_HOLD })}>Pay the winner of a match</AddButton> : (
        <div className="rounded-[22px] bg-sunken px-4 py-5 sm:px-5 dark:bg-line/40">
          {!versus && <p role="note" className="mb-5 rounded-[18px] bg-down-soft px-5 py-3 text-[15px] text-down">Nobody can play this game against each other now, so this pays nobody. It waits here until they can.</p>}
          <div className="flex items-start gap-4">
            <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-pot-prizes text-white max-sm:hidden"><PeopleIcon className="size-6" /></span>
            <div className="min-w-0 flex-1 space-y-6">
              <div>
                <div className="flex items-end justify-between gap-4">
                  <label htmlFor="match-share" className="text-sm font-semibold">Part of the prize pot for one match</label>
                  <Stepper label="Part of the prize pot for one match, percent" value={p.share} min={MATCH_SHARE.min} max={MATCH_SHARE.max} step={0.5} decimals suffix="%" onChange={(share) => set({ ...p, share })} className="w-[156px] shrink-0" aria-invalid={bad ? true : undefined} />
                </div>
                <Slider id="match-share" aria-label="Part of the prize pot for one match" aria-valuetext={`${p.share}%`} value={p.share} min={MATCH_SHARE.min} max={MATCH_SHARE.max} step={0.5} onChange={(share) => set({ ...p, share })} />
                {bad ? <p className="text-[13px] text-down">{bad}</p> : (
                  <p className="num text-[15px] text-ink-2">{one === null ? 'Say how much the winner gets.' : `${pot >= 1 ? `The prize pot has ${usd(pot)} now, so the winner of a full match gets coins for about` : 'If the prize pot holds $100, the winner of a full match gets coins for about'} ${usd(one)}. One against one is a seventh of that.`}</p>
                )}
              </div>
              {(formats.length > 0 || p.places) && (
                <div className="space-y-2">
                  <Choice label="Who gets a part of it" value={split} options={SPLITS.some((s) => s.id === split) ? SPLITS : [...SPLITS, { id: split, name: `${split.replaceAll('-', '% / ')}%` }]}
                    onChange={(id) => { const { places: _was, ...rest } = p; set(id === '100' ? rest : { ...rest, places: id.split('-').map(Number) }) }} />
                  {split !== '100' && <p className="max-w-[64ch] text-pretty num text-[15px] text-ink-2">{`${split.split('-').map((n, i) => `${n}% for the ${['first', 'second', 'third'][i]}`).join(', ')}. The second place pays from 4 sides on, the third from 6. With fewer, that part stays in the pot.`}</p>}
                  {formats.filter((f) => forPoints(f) && f.sides.as !== 'together').map((f) => <p key={f.id} role="note" className="max-w-[64ch] text-pretty text-[15px] text-ink-2">“{f.name}” has a goal of its own, and we cannot check yet who wins it. So it pays no prize.</p>)}
                  {formats.some((f) => onSide(f) > 1) && <p className="max-w-[64ch] text-pretty text-[15px] text-ink-2">People on one side share what their side wins. A larger side wins no more than a small one.</p>}
                </div>
              )}
              <NumberField label="Coins a winner must hold" unit={game.symbol} value={p.minHold} onChange={(minHold) => set({ ...p, minHold })} error={problem('matchPrize.minHold')} checked={checked} hint={`${worth(p.minHold, game.price, usd)}. At least ${LEAST_HOLD.toLocaleString('en-US')}.`} />
              {cheap && <p role="note" className="num rounded-[18px] bg-surface px-5 py-3 text-[15px] dark:bg-line">One win is worth more than the coins a player must hold. Ask for more, or it pays to play with several wallets.</p>}
              <p className="max-w-[64ch] text-pretty text-[15px] text-ink-2">The number of coins is fixed before the match. So a fifth of the money is held back in case the price goes up, and stays in the pot. Each prize is a little smaller than the one before, so that later matches get something too. In 24 hours, matches and contests shorter than a day pay {SHORT.aDay}% of the prize pot at most. One player can win {WINS_A_DAY} of these prizes a day. A match among friends, by link, does not pay it.</p>
            </div>
          </div>
          <TextButton className="mt-4" onClick={() => set(undefined)}>Take this prize out</TextButton>
        </div>
      )}
      {p && !runs.fees.prizes && !runs.shop.prizes && pot < 0.01 && (
        <p role="note" className="mt-3 flex flex-wrap items-center gap-x-4 rounded-[18px] bg-down-soft px-5 py-2.5 text-down">
          Nothing goes to prizes yet, so there is nothing to win.
          <TextButton className="text-down! decoration-current!" onClick={() => change({ treasury: halfToPrizes(t) })}>Give prizes half</TextButton>
        </p>
      )}
    </Part>
  )
}
