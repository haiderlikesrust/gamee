'use client'

import { Button, Sheet } from '@/components/ui'
import { coins } from '@/lib/client'
import { describePerks } from '@/lib/rules'
import { earnLine, fillFor, PRACTICE, tierOf, type Purse, type TryGame } from '@/lib/try'

/** What practice coins are, and a way to try each holder tier. */
export function PracticeSheet({ open, onClose, game, purse, onChange }: { open: boolean; onClose: () => void; game: TryGame; purse: Purse; onChange: (p: Purse) => void }) {
  const at = tierOf(game.tiers, purse.balance).id, full = fillFor(game.tiers, at)
  const hold = (id: string) => onChange({ ...purse, balance: fillFor(game.tiers, id) })
  return (
    <Sheet open={open} onClose={onClose} title="Practice coins">
      <p className="text-ink-2">They are worth nothing. Nobody can buy or sell them, and they are gone when you close this page. They show what a coin does in a game.</p>
      <fieldset className="mt-5">
        <legend className="mb-2 font-semibold">Try being a holder</legend>
        <div className="grid gap-1.5">
          {game.tiers.map((t) => (
            <label key={t.id} className="flex min-h-14 cursor-pointer items-center gap-3.5 rounded-[18px] bg-sunken px-4 py-2.5 outline-ink transition has-checked:outline-[2.5px] has-focus-visible:outline-[2.5px] has-focus-visible:outline-offset-4 dark:bg-line/50">
              <input type="radio" name="tier" value={t.id} checked={t.id === at} onChange={() => hold(t.id)} className="size-5 shrink-0 accent-ink" />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="font-semibold">{t.name}</span><span className="num text-[15px] text-ink-2">{t.minHold ? `from ${coins(t.minHold)}` : 'no coins needed'}</span></span>
                <span className="block text-[15px] leading-snug text-ink-2">{t.minHold ? describePerks(t.perks, { economy: { items: game.items, tiers: game.tiers, groups: [] } }).replace(/^./, (c) => c.toUpperCase()) : 'The whole game, without perks'}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {game.rules.map((r) => <p key={r.id} className="mt-4 text-[15px] text-ink-2"><b className="font-semibold text-ink">Earn some.</b> {earnLine(r, game.moments)}</p>)}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <p className="num" aria-live="polite">You hold <b className="font-semibold">{coins(purse.balance)} {PRACTICE}</b></p>
        <div className="flex gap-2">
          {purse.balance < full && <Button onClick={() => hold(at)}>Fill up</Button>}
          <Button tone="ink" onClick={onClose}>Done</Button>
        </div>
      </div>
    </Sheet>
  )
}
