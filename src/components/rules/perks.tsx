'use client'

import { cx } from '@/components/ui'
import { sellsNothing } from '@/lib/base-limits'
import type { Perks } from '@/lib/types'
import { useDesk } from './context'
import { Slider, Stepper, Toggle } from './fields'

/** What a tier or a group gives. Everything starts at nothing. */
export function PerkFields({ value: p, onChange }: { value: Perks; onChange: (next: Partial<Perks>) => void }) {
  const { book: { economy: e }, game } = useDesk()
  const more = Math.round((p.scoreMultiplier - 1) * 100)
  const items = e.items.filter((i) => i.kind !== 'consumable')
  return (
    <div className="space-y-6">
      <div>
        <p className="num flex items-baseline justify-between text-sm font-semibold"><span>More score</span><span className={cx('text-lg', !more && 'text-ink-3')}>{more ? `${more}% more` : 'None'}</span></p>
        <Slider aria-label="More score" aria-valuetext={more ? `${more}% more` : 'None'} value={more} min={0} max={200} step={5} onChange={(n) => onChange({ scoreMultiplier: Math.round(100 + n) / 100 })} />
      </div>
      <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
        {/* What this game does not have is not offered. What was set before stays in sight, so it can be taken away. */}
        {(p.extraLives > 0 || !game.without.includes('life')) && <div><p className="mb-1.5 text-sm font-semibold">Extra lives</p><Stepper label="Extra lives" value={p.extraLives} min={0} max={5} onChange={(extraLives) => onChange({ extraLives: Math.round(extraLives) })} className="w-full" /></div>}
        {(p.discount > 0 || !sellsNothing(game.template)) && <div><p className="mb-1.5 text-sm font-semibold">Off in the shop</p><Stepper label="Discount in the shop, percent" suffix="%" value={p.discount} min={0} max={90} step={5} onChange={(discount) => onChange({ discount: Math.round(discount) })} className="w-full" /></div>}
      </div>
      <Toggle label="Gold look" note="Their player shines in gold." checked={p.unlocks.includes('gold')} onChange={(on) => onChange({ unlocks: on ? [...p.unlocks, 'gold'] : p.unlocks.filter((u) => u !== 'gold') })} />
      {items.length > 0 && (
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">Shop items they can use for free</legend>
          <div className="flex flex-wrap gap-2">
            {items.map((i) => (
              <label key={i.id} className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[14px] bg-sunken px-4 font-medium text-ink-2 outline-ink transition has-checked:bg-ink has-checked:text-bg has-focus-visible:outline-[2.5px] has-focus-visible:outline-offset-2 dark:bg-line/60">
                <input type="checkbox" className="sr-only" checked={p.items.includes(i.id)} onChange={(ev) => onChange({ items: ev.target.checked ? [...p.items, i.id] : p.items.filter((x) => x !== i.id) })} />
                {i.name || 'No name yet'}
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </div>
  )
}
