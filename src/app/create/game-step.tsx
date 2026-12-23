'use client'

import { useRef } from 'react'
import { PluginsPanel } from '@/components/plugins-panel'
import { Button, cx, Field, Spinner } from '@/components/ui'
import { BUILDERS, COIN_SUPPLY, TEMPLATES, type Builder, type Economy, type GamePlan, type PublicConfig } from '@/lib/types'
import { EconomyRows } from './economy'
import { borrowedNames, MIN_PROMPT, pluginText, type Form, type Part, type Problems, type RowId, type Touched } from './form'
import { BorrowedNote, PartRow, Section } from './parts'

const IDEAS = [
  { label: 'Lighthouse in the fog', prompt: 'A lighthouse keeper holds off fog monsters with a flare gun. Each wave the fog gets thicker, and the lamp needs fuel between rounds.' },
  { label: 'Night noodle delivery', prompt: 'Drift a noodle cart down a mountain road at night. Do not spill the soup, and beat your own ghost to the harbour.' },
  { label: 'The sleeping giant', prompt: 'A tiny knight climbs and fights a sleeping stone giant. Each blow wakes another part of it, and the last fight is the heart.' },
  { label: 'Kites to the moon', prompt: 'Jump from kite to kite above the clouds to catch a runaway moon. The wind changes every minute and the string can snap.' },
]

const BUILDER_TEXT: Record<Builder, { name: string; by: string }> = {
  claude: { name: 'Claude', by: 'Made by Anthropic' },
  chatgpt: { name: 'ChatGPT', by: 'Made by OpenAI' },
}

const tile = 'flex min-h-16 items-center gap-3.5 rounded-[20px] bg-sunken px-4 py-3 outline-ink transition has-focus-visible:outline-[2.5px] has-focus-visible:outline-offset-4 dark:bg-line/50'

export interface PlanView { plan: GamePlan | null; busy: boolean; error: string | null; finalise: () => Promise<void> }

export function GameStep({ form, problems, touched, config, plan, open, onOpen, onChange, onEconomy, onSuggest }: {
  form: Form; problems: Problems; touched: Touched; config: PublicConfig | undefined; plan: PlanView
  open: RowId | null; onOpen: (p: RowId | null) => void
  onChange: (next: Partial<Form>) => void
  onEconomy: <K extends Part>(part: K, value: Economy[K]) => void
  onSuggest: (part: Part) => void
}) {
  const box = useRef<HTMLTextAreaElement>(null)
  return (
    <>
      <Section id="game">
        <Field label="What is the game?" error={problems.prompt} hint="Setting, what the player does, and what ends a run. The AI reads this first at every build.">
          {(p) => <textarea {...p} ref={box} className={cx(p.className, 'block resize-y py-3 text-lg leading-relaxed')} rows={4} maxLength={2000} value={form.prompt}
            placeholder="A first-person shooter on a mining moon, where low gravity makes every jump a gamble."
            onChange={(e) => onChange({ prompt: e.target.value })} onBlur={() => void plan.finalise()} />}
        </Field>
        <div className="-mx-3 mt-2 flex flex-wrap items-center">
          <span className="w-full px-3 text-sm text-ink-3 sm:w-auto">Or start from</span>
          {IDEAS.map((idea) => (
            <button key={idea.label} type="button" onClick={() => { onChange({ prompt: idea.prompt }); box.current?.focus() }}
              className="h-10 rounded-full px-3 text-sm font-medium text-ink-2 underline decoration-line decoration-2 underline-offset-4 transition hover:text-ink hover:decoration-ink-3">
              {idea.label}
            </button>
          ))}
        </div>
        <BaseLine typed={form.prompt.trim().length >= MIN_PROMPT} plan={plan} />
        <BorrowedNote names={borrowedNames(form.prompt)}>
          You can still launch. The AI will build something original in the same genre, without the name or the characters.
        </BorrowedNote>

        <fieldset className="mt-8">
          <legend className="mb-2 text-sm font-semibold">Built by</legend>
          <div className="grid gap-3 min-[420px]:grid-cols-2">
            {BUILDERS.map((b) => (
              <label key={b} className={cx(tile, 'cursor-pointer has-checked:outline-[2.5px]')}>
                <input type="radio" name="builder" value={b} checked={form.builder === b} onChange={() => onChange({ builder: b })} className="size-5 shrink-0 accent-ink" />
                <span className="min-w-0"><span className="block font-semibold">{BUILDER_TEXT[b].name}</span><span className="block text-[13px] text-ink-2">{BUILDER_TEXT[b].by}</span></span>
              </label>
            ))}
          </div>
          <p className="mt-2.5 text-[13px] text-ink-3">{config?.aiMode === 'demo' ? 'In demo mode a scripted builder stands in for both, so this choice changes nothing yet.' : 'Both get the same instructions, tools and budget.'}</p>
        </fieldset>

        <Higgsfield on={form.higgsfield} config={config} onChange={(higgsfield) => onChange({ higgsfield })} />
      </Section>

      <Section id="economy" title="What the coin does" text={plan.plan ? 'Filled in to fit your game. Launch with it as it is, or open a row and change it.' : 'We fill this in from your prompt. You can launch with it as it is, or open a row and change it.'}>
        <EconomyRows form={form} price={(config?.startCapUsd ?? 0) / COIN_SUPPLY} problems={problems} touched={touched} open={open} onOpen={onOpen} onChange={onEconomy} onSuggest={plan.plan ? onSuggest : undefined}
          note={config && !config.payoutsEnabled ? 'Payouts are switched off on this site right now. Your settings apply as soon as they are switched on.' : undefined}>
          <PartRow id="plugins" title="Plugins" text={pluginText(form, config)} bad={Object.keys(problems).some((k) => k.startsWith('plugins'))} open={open === 'plugins'} onToggle={() => onOpen(open === 'plugins' ? null : 'plugins')}>
            <p className="mb-6 max-w-xl text-[15px] text-ink-3">Things from other companies that players can use inside your game. All of them are off until you switch them on.</p>
            <PluginsPanel value={form.plugins ?? {}} onChange={(plugins) => onChange({ plugins })} config={config} words={[form.name, form.symbol, form.description]} refused={problems.plugins} />
          </PartRow>
        </EconomyRows>
      </Section>
    </>
  )
}

/** Which base the server picked. It is not a choice, so it is a sentence and not a control. */
function BaseLine({ typed, plan: { plan, busy, error, finalise } }: { typed: boolean; plan: PlanView }) {
  const base = plan && TEMPLATES[plan.template].name
  return (
    <div aria-live="polite" aria-busy={busy} className="mt-3 flex min-h-12 items-center gap-3 text-[15px] text-ink-2">
      {error ? (
        <>
          <p className="flex-1">We could not pick a starting game yet. {error}</p>
          <Button size="sm" className="h-10!" onClick={() => void finalise()}>Try again</Button>
        </>
      ) : !typed ? <p>Write a few words and we pick the closest game from our library to start from.</p>
        : !base ? <><Spinner /><p>Picking the closest game from our library</p></>
        : <p className={cx('transition-opacity', busy && 'opacity-60')}>{plan.fit === 'loose' ? `Nothing in our library is close, so we start from ${base} and the AI rebuilds more of it.` : `We will start from our ${base}. The AI turns it into your game.`}</p>}
    </div>
  )
}

function Higgsfield({ on, config, onChange }: { on: boolean; config: PublicConfig | undefined; onChange: (on: boolean) => void }) {
  const off = config !== undefined && !config.higgsfield
  return (
    <label className={cx(tile, 'mt-6', off || !config ? 'cursor-default' : 'cursor-pointer')}>
      <input type="checkbox" checked={on && !off} disabled={off || !config} onChange={(e) => onChange(e.target.checked)} aria-describedby="higgsfield-note" className="size-5 shrink-0 accent-ink disabled:opacity-45" />
      <span className="min-w-0">
        <span className={cx('block font-semibold', off && 'text-ink-2')}>Use Higgsfield for the art</span>
        <span id="higgsfield-note" className="block text-[13px] text-ink-2">
          {off ? 'Higgsfield is not connected on this site right now. The standard image model makes the art instead.' : 'It makes the cover and textures. About $0.01 per picture, paid from the game’s budget.'}
          {config?.aiMode === 'demo' && ' In demo mode no pictures are made.'}
        </span>
      </span>
    </label>
  )
}
