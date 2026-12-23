'use client'

import { Field, cx } from '@/components/ui'
import { coins, parseUnits, usd } from '@/lib/client'
import { QUOTE_DECIMALS, type PublicConfig } from '@/lib/types'
import { fieldClass } from '@/components/rules/fields'
import { borrowedNames } from '@/components/rules/plugins'
import type { Problems } from '@/components/rules/problems'
import { estimateBuy, type Form } from './form'
import { LogoField } from './logo'
import { BorrowedNote, Section } from './parts'

const LINKS = [
  ['x', 'X', 'x.com/yourname'],
  ['telegram', 'Telegram', 't.me/yourgroup'],
  ['website', 'Website', 'yourgame.com'],
] as const

export function CoinStep({ form, problems, config, onChange }: { form: Form; problems: Problems; config: PublicConfig | undefined; onChange: (next: Partial<Form>) => void }) {
  const symbol = form.symbol || 'coins'
  const lamports = parseUnits(form.firstBuy, QUOTE_DECIMALS)
  const buy = config && lamports && !problems.firstBuy ? estimateBuy(lamports, config) : null

  return (
    <>
      <Section id="coin" text={`${form.symbol || 'Your coin'} is the money in your game. Players can earn it by playing, spend it in the shop and hold it for perks. You decide how, now or after the launch.`}>
        <div className="grid gap-x-10 gap-y-7 sm:grid-cols-[minmax(0,1fr)_auto]">
          <div className="space-y-5">
            <Field label="Name" error={problems.name} hint="The coin and the game share it.">
              {(p) => <input {...p} className={fieldClass(p.className)} maxLength={32} autoComplete="off" value={form.name} onChange={(e) => onChange({ name: e.target.value })} />}
            </Field>
            <Field label="Ticker" error={problems.symbol} hint={form.symbol ? `Shown as $${form.symbol}` : '2 to 10 letters or numbers'}>
              {(p) => <input {...p} className={fieldClass(p.className, 'uppercase')} maxLength={10} autoCapitalize="characters" autoComplete="off" spellCheck={false} value={form.symbol} onChange={(e) => onChange({ symbol: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} />}
            </Field>
          </div>
          <LogoField logo={form.logo} name={form.name.trim() || form.symbol} error={problems.logo} onChange={(logo) => onChange({ logo })} />
        </div>
        <BorrowedNote names={borrowedNames(form.name, form.symbol)}>
          Coins using other people&apos;s names can be taken down. You can still launch, but an original name is safer.
        </BorrowedNote>

        <div className="mt-7">
          <Field label="Description" error={problems.description} hint={`Optional. Shown on Coinop and in wallets. ${form.description.length} of 500.`}>
            {(p) => <textarea {...p} className={cx(p.className, 'block resize-y py-3')} rows={3} maxLength={500} value={form.description} onChange={(e) => onChange({ description: e.target.value })} />}
          </Field>
        </div>

        <fieldset className="mt-8">
          <legend className="mb-3 font-display text-xl font-semibold">Links <span className="font-sans text-sm font-normal text-ink-3">Optional</span></legend>
          <div className="grid gap-4 sm:grid-cols-3">
            {LINKS.map(([key, label, example]) => (
              <Field key={key} label={label} error={problems[key]}>
                {(p) => <input {...p} className={fieldClass(p.className)} maxLength={200} inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder={example} value={form.links[key] ?? ''} onChange={(e) => onChange({ links: { ...form.links, [key]: e.target.value || undefined } })} />}
              </Field>
            ))}
          </div>
        </fieldset>
      </Section>

      <Section id="buy" title="Dev buy" text="Optional. Buy some of your own coin in the same step that launches it, so nobody can buy before you.">
        <div className="grid items-start gap-x-10 gap-y-5 sm:grid-cols-2">
          <Field label="SOL to spend" error={problems.firstBuy} hint={buy ? `About ${usd(buy.usd)}, on top of the launch cost.` : 'Leave it empty to launch without one.'}>
            {(p) => <input {...p} className={fieldClass(p.className, 'num')} inputMode="decimal" autoComplete="off" placeholder="0" value={form.firstBuy} onChange={(e) => onChange({ firstBuy: e.target.value.replace(',', '.').replace(/[^\d.]/g, '') })} />}
          </Field>
          <div aria-live="polite">
            {buy && (
              <>
                <p className="text-sm font-semibold">You get about</p>
                <p className="num mt-2 truncate font-display text-2xl font-semibold leading-tight">{coins(buy.coins)} <span className="text-ink-2">{symbol}</span></p>
                <p className="num mt-1.5 text-[13px] text-ink-3">At most {percent(buy.share)} of the supply.</p>
              </>
            )}
          </div>
        </div>
      </Section>
    </>
  )
}

/** Rounded up, so "at most" stays true. */
function percent(share: number) {
  const p = share * 100
  const step = p < 1 ? 1000 : p < 10 ? 100 : 10
  return `${Math.ceil(p * step) / step}%`
}
