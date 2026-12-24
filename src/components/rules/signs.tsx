'use client'

import { useId } from 'react'
import { SIGN_LINE } from '@/lib/signs'
import type { SignSettings } from '@/lib/types'
import { useDesk } from './context'
import { Part } from './entry'
import { countOf, Switch, TextField } from './fields'

// The coin on posters, flags and boards inside its own game, see src/lib/signs.ts. It is on until the creator says no.
// The create page has the switch next to the game, and everything else is in the chapter Feel.

/** What holds while nobody has said anything. */
export const PLAIN_SIGNS: SignSettings = { on: true, line: '', wish: '' }

export function ShowCoin({ on, symbol, children, onChange }: { on: boolean; symbol: string; /** What else there is to say about it. */ children?: string; onChange: (on: boolean) => void }) {
  const id = useId()
  return (
    <label className="flex min-h-11 cursor-pointer items-start justify-between gap-5">
      <span className="min-w-0">
        <span id={id} className="block font-semibold">Show my coin in the game</span>
        <span id={`${id}-note`} className="block max-w-[62ch] text-pretty text-[15px] text-ink-2">
          {on ? `Your logo and ${symbol} hang in it on posters, flags and boards.${children ? ` ${children}` : ''}` : `No posters, flags or boards with your coin. Amounts of ${symbol} still carry its ticker.`}
        </span>
      </span>
      <Switch checked={on} aria-labelledby={id} aria-describedby={`${id}-note`} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

const WISH = 300
export function CoinSigns() {
  const { book: { settings }, set, game, problem, checked } = useDesk(), s = settings.signs ?? PLAIN_SIGNS, ticker = game.symbol === 'coins' ? 'your ticker' : `$${game.symbol}`
  const change = (next: Partial<SignSettings>) => set({ signs: { ...s, ...next } })
  return (
    <Part title="Your coin in the game" text="Signs are only something to look at. They change nothing about how the game plays, and they never name a price.">
      <div className="max-w-2xl space-y-6">
        <ShowCoin on={s.on} symbol={ticker} onChange={(on) => change({ on })}>{game.live ? 'If the game has none yet, the AI puts them up with its next build.' : undefined}</ShowCoin>
        {s.on && (
          <>
            <TextField label="A short line on them" max={SIGN_LINE} value={s.line} placeholder="The goblins never sleep" onChange={(line) => change({ line })} error={problem('signs.line')} checked={checked || s.line !== ''}
              hint={countOf(s.line, SIGN_LINE) ?? `Optional. It stands under ${ticker}. Without one, the name of your coin stands there.`} />
            <TextField label="Where you want them" rows={2} max={WISH} value={s.wish} placeholder={`My logo on every billboard, and ${ticker} runs around the stadium.`} onChange={(wish) => change({ wish })} error={problem('signs.wish')} checked={checked}
              hint={countOf(s.wish, WISH) ?? 'Optional. The AI reads it at every build. Until then they hang where the game has them.'} />
          </>
        )}
      </div>
    </Part>
  )
}
