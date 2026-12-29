'use client'

import Image from 'next/image'
import { PacksLine } from '@/components/plugins-panel'
import { Switch } from '@/components/rules/fields'
import { borrowedNames } from '@/components/rules/plugins'
import type { Problems } from '@/components/rules/problems'
import { PLAIN_SIGNS, ShowCoin } from '@/components/rules/signs'
import { BuybackOffer, BuybackSet, openBuyback, withBuyback } from '@/components/rules/buyback-said'
import { TogetherQuestion } from '@/components/together/question'
import { alsoRead } from '@/components/together/words'
import { Button, cx, Spinner } from '@/components/ui'
import { COMPUTER_LINE, needsComputer } from '@/lib/base-limits'
import { undecided } from '@/lib/rules'
import { BUILDERS, TEMPLATES, type Builder, type GamePlan, type Plugins, type PublicConfig } from '@/lib/types'
import { MIN_PROMPT, promptParts, type Form } from './form'
import { BorrowedNote } from './parts'
import { MixLine } from './mix-line'
import { PartsLine } from './parts-line'
import { ChosenBase, type Choice } from './start'
import { KindQuestion } from './kind'
import { Talk } from './talk'
import type { TalkView } from './use-talk'

export const IDEAS = [
  { label: 'Lighthouse in the fog', prompt: 'You are the keeper of a lighthouse and hold it with an old rifle against smugglers who come out of the fog. Take back the harbour house by house, then get to the last boat.' },
  { label: 'Night noodle delivery', prompt: 'Drift a noodle cart down a mountain road at night. Do not spill the soup, and beat your own ghost to the harbour.' },
  { label: 'The sleeping giant', prompt: 'A tiny knight climbs and fights a sleeping stone giant. Each blow wakes another part of it, and the last fight is the heart.' },
  { label: 'Karts with cannons', prompt: 'Race karts through a harbour at night. Every kart has a gun on the roof, so you shoot the other drivers on the straights and drift past them in the bends. Three laps, and the first one home wins.' },
  { label: 'The locked clock tower', prompt: 'Climb a clock tower by jumping from ledge to ledge. Every floor stays shut until you solve a small puzzle with its gears. A fall costs one floor.' },
  { label: 'Bosses that drop card packs', prompt: 'A first-person shooter in an old arcade at night. Every machine hides a boss. After each boss the player can open a pack of Pokemon cards.' },
]

const BUILDER_TEXT: Record<Builder, { name: string; by: string }> = {
  claude: { name: 'Claude', by: 'Made by Anthropic' },
  chatgpt: { name: 'ChatGPT', by: 'Made by OpenAI' },
}

export interface PlanView { plan: GamePlan | null; busy: boolean; error: string | null; finalise: (again?: boolean) => Promise<GamePlan> }

/** Everything about the game besides its text, which stands on the stage. It is in the panel that Next opens. */
export function GameStep({ onWrite, form, own, problems, refusedPacks, config, plan, starters, talk, held, led, onRule, onChange, onPlugins, onPlanEvent }: {
  /** Back into the description. */ onWrite: () => void
  /** A match at a set time is an event, and those are planned in the next step. */ onPlanEvent: () => void
  talk: TalkView; held: boolean; /** How often the page has led here to what is open. */ led: number; /** They want a rule from these words. */ onRule: (words: string) => void
  /** As it would be launched now. */ form: Form; /** What the creator has decided. */ own: Form; problems: Problems; refusedPacks?: string; config: PublicConfig | undefined; plan: PlanView; starters: Choice[]
  onChange: (next: Partial<Form>) => void; onPlugins: (next: Plugins) => void
}) {
  const start = starters.find((s) => s.id === form.start)
  const typed = form.prompt.trim().length >= MIN_PROMPT
  const missing = typed && !talk.stale ? talk.talk?.ask.missing : undefined
  /** The other questions depend on the game it starts from, so this one comes alone. */
  const asks = !!missing && !start
  const written = plan.plan?.buyback, counts = !!written && undecided(form.economy.treasury), buyback = counts ? null : openBuyback(written, form.economy)
  const terms = { symbol: form.symbol || 'coins', economy: form.economy, moments: plan.plan?.moments ?? [], without: plan.plan?.without ?? [] }
  return (
    <div id="game" className="@container">
      <BorrowedNote className="mb-3 mt-0!" names={borrowedNames(form.prompt).filter((n) => !(form.plugins['collector-crypt'] && /^pok[eé]mon$/i.test(n)))}>
        You can still launch. The AI will build something original in the same genre, without the name or the characters.
      </BorrowedNote>
      {/* Everything that has to be settled before the launch is in here, and the line beside the launch button leads to it. */}
      <div id="questions" className="scroll-mt-6 scroll-mb-40">
        {asks && missing
          ? <KindQuestion missing={missing} understood={talk.talk!.ask.understood} starters={starters} signIn={talk.signIn} onRead={talk.retry} onStart={(id) => onChange({ start: id })} onWrite={onWrite} />
          : (
            <>
              {start ? <ChosenBase start={start} starters={starters} plan={plan} missing={missing} onStart={(id) => onChange({ start: id })} /> : <Base typed={typed} plan={plan} sure={!!plan.plan?.ours || (!!talk.talk && !talk.stale)} />}
              <MixLine mix={plan.plan?.mix} busy={plan.busy} onLead={(lead) => onChange(start ? { start: lead, mix: undefined } : { mix: { lead } })} onChoice={(mix) => onChange({ mix })} />
              <PartsLine parts={plan.plan?.parts} busy={plan.busy} />
              {problems.brief && <p role="alert" className="mt-3 max-w-[62ch] text-pretty text-[15px] font-medium text-down">{problems.brief}</p>}
              <Talk key={led} onRule={onRule} view={talk} config={config} typed={typed} held={held} money={{ buyback: written, asked: plan.plan?.asked, economy: form.economy, symbol: form.symbol || 'coins', onEconomy: (economy) => onChange({ economy }) }} />
            </>
          )}
      </div>

      {(plan.plan?.packs || form.plugins['collector-crypt'] || refusedPacks) && (
        <PacksLine value={form.plugins} onChange={onPlugins} config={config} prompt={promptParts(form.prompt).used} words={[form.name, form.symbol, form.description]} refused={refusedPacks} />
      )}

      {config?.together && plan.plan && (
        <TogetherQuestion said={alsoRead(plan.plan.together, talk.stale ? undefined : talk.talk?.ask.matches)} plays={plan.plan} book={form} own={own} error={problems.together} onTake={({ economy, settings }) => onChange({ economy, settings })} onPlan={onPlanEvent} />
      )}

      {buyback && (
        <div className="mt-7">
          <BuybackOffer said={buyback} title="Your description says something about buybacks. It counts once you add it." terms={terms}
            onTake={() => onChange({ economy: withBuyback(form.economy, buyback, false, !!form.events.length, plan.plan?.asked) })} />
        </div>
      )}

      {written && counts && <div className="mt-7"><BuybackSet said={written} terms={terms}>It runs like this. You can change it in the next step.</BuybackSet></div>}
      {written && !counts && !buyback && <p role="status" className="mt-9 max-w-[62ch] text-pretty text-[15px] text-ink-2">What you wrote about buybacks is in your rules. You can change it in the next step.</p>}

      <fieldset className="mt-7">
        <legend className="mb-2.5 text-sm font-semibold">Who builds it</legend>
        <div className="grid grid-cols-2 gap-2">
          {BUILDERS.map((b) => (
            <label key={b} className="flex min-h-16 cursor-pointer items-center gap-3 rounded-[20px] bg-sunken px-4 py-3 outline-ink transition has-checked:outline-[2.5px] has-focus-visible:outline-[2.5px] has-focus-visible:outline-offset-4 dark:bg-line/50">
              <input type="radio" name="builder" value={b} checked={form.builder === b} onChange={() => onChange({ builder: b })} className="size-5 shrink-0 accent-ink" />
              <span className="min-w-0"><span className="block font-semibold">{BUILDER_TEXT[b].name}</span><span className="block text-[15px] text-ink-2">{BUILDER_TEXT[b].by}</span></span>
            </label>
          ))}
        </div>
        <p className="mt-2.5 text-[15px] text-ink-3">{config?.aiMode === 'demo' ? 'In demo mode a scripted builder stands in for both, so this choice changes nothing yet.' : 'Both get the same instructions, tools and budget.'}</p>
      </fieldset>

      <div className="mt-7">
        <ShowCoin on={form.settings.signs?.on !== false} symbol={form.symbol ? `$${form.symbol}` : 'your ticker'} onChange={(on) => onChange({ settings: { ...form.settings, signs: { ...PLAIN_SIGNS, ...form.settings.signs, on } } })}>What they say, and where you want them, is in the next step under Feel.</ShowCoin>
      </div>

      <Higgsfield on={form.higgsfield} config={config} onChange={(higgsfield) => onChange({ higgsfield })} />
    </div>
  )
}

/** Which game of the library it starts from. The prompt decides that, so it is shown and not asked, unless none of them is the one it describes. */
function Base({ typed, sure, plan: { plan, busy, error, finalise } }: { typed: boolean; plan: PlanView; /** It is one of ours. Before that is known, nothing is claimed. */ sure: boolean }) {
  const base = plan && TEMPLATES[plan.template]
  return (
    <div aria-live="polite" aria-busy={busy} className="flex min-h-24 items-center gap-4 rounded-[22px] bg-sunken p-3 pr-5 @lg:gap-5 dark:bg-line/50">
      {base
        ? <Image key={base.cover} src={base.cover} alt="" width={176} height={99} className="animate-unfold aspect-4/3 w-24 shrink-0 rounded-[14px] object-cover @lg:aspect-video @lg:w-44" />
        : <span className="grid aspect-4/3 w-24 shrink-0 place-items-center rounded-[14px] bg-line/70 text-ink-3 @lg:aspect-video @lg:w-44">{typed && !error && <Spinner />}</span>}
      {error ? (
        <div className="flex flex-1 flex-wrap items-center gap-3"><p className="flex-1 basis-48">We could not pick a starting game yet. {error}</p><Button size="sm" className="h-10! bg-surface!" onClick={() => void finalise().catch(() => {})}>Try again</Button></div>
      ) : !typed ? <p className="text-ink-2">Write a few words. We pick the closest game from our library, and the AI turns it into yours.</p>
        : !base ? <p className="text-ink-2">Picking the closest game from our library</p>
          : (
            <div className={cx('min-w-0 transition-opacity', busy && 'opacity-60')}>
              <p className="text-[15px] text-ink-2">{sure ? 'It starts from our' : 'Closest so far'}</p>
              <p className="font-display text-xl font-semibold leading-tight tracking-[-0.015em] @lg:text-2xl">{base.name}</p>
              <p className="mt-1 text-[15px] leading-snug text-ink-2">{sure ? 'The AI turns it into your game.' : 'You hear whether it fits when you are done writing.'}</p>
              {plan && needsComputer(plan.template) && <p className="mt-2 text-pretty text-[15px] leading-snug">{COMPUTER_LINE}</p>}
            </div>
          )}
    </div>
  )
}

function Higgsfield({ on, config, onChange }: { on: boolean; config: PublicConfig | undefined; onChange: (on: boolean) => void }) {
  const off = config !== undefined && !config.higgsfield
  return (
    <label className={cx('mt-7 flex min-h-11 items-start justify-between gap-5', off || !config ? 'cursor-default' : 'cursor-pointer')}>
      <span className="min-w-0">
        <span id="higgsfield" className={cx('block font-semibold', off && 'text-ink-2')}>Use Higgsfield for the pictures</span>
        <span id="higgsfield-note" className="block text-[15px] text-ink-2">
          {off ? 'Higgsfield is not connected on this site right now. The standard image model makes the pictures instead.' : 'Higgsfield makes the cover and the textures instead of ChatGPT. About $0.01 per picture, paid from the budget of the game.'}
          {config?.aiMode === 'demo' && ' In demo mode no pictures are made.'}
        </span>
      </span>
      <Switch checked={on && !off} disabled={off || !config} aria-labelledby="higgsfield" aria-describedby="higgsfield-note" onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}
