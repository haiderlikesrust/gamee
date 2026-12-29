'use client'

import { useMemo } from 'react'
import { inDescription } from '@/components/rules/chapters'
import type { Chapter, Problems } from '@/components/rules/problems'
import { Rulebook } from '@/components/rules/rulebook'
import type { Suggested } from '@/components/rules/suggest'
import { Button } from '@/components/ui'
import type { Loose, Offer, Read } from '@/lib/brief'
import type { ManifestRoom } from '@/lib/rooms'
import { COIN_SUPPLY, type Plugins, type PublicConfig, type Rule, type Without } from '@/lib/types'
import { promptParts, type Form } from './form'
import type { PlanView } from './game-step'

const CHAPTERS: Chapter[] = ['money', 'rules', 'players', 'shop', 'feel', 'notes']

const NOTHING: Without[] = []
const NO_ROOMS: ManifestRoom[] = []

export function RulesStep({ form, config, plan, offers, problems, checked, suggested, open, target, making, onHeard, onStarted, onOpen, onChange, onSuggested, onPlugins, onBack }: {
  form: Form; config: PublicConfig | undefined; plan: PlanView; problems: Problems; checked: boolean; suggested: Suggested
  open: Chapter | null; target: { key: string } | null; onOpen: (c: Chapter | null) => void
  /** What the answers about the game lead to. */ offers: { offers: Offer[]; rules: Rule[]; read: Read[]; loose: Loose[] }
  /** The words they want a rule from, when that is how they came here. */ making: string | null; onHeard: (words: string) => void; onStarted: () => void
  onChange: (next: Partial<Form>) => void; onSuggested: (s: Suggested) => void; onPlugins: (p: Plugins) => void; onBack: () => void
}) {
  const written = useMemo(() => inDescription(plan.plan, offers.read), [plan.plan, offers.read])
  return (
    <>
      <p className="max-w-[62ch] px-4 pb-3 text-lg text-ink-2 sm:px-8">All of this is optional. You can change it after the launch, as often as you like.</p>
      {!plan.plan && !plan.busy && (
        <div className="mx-4 mb-2 flex flex-wrap items-center justify-between gap-3 rounded-[22px] bg-sunken px-5 py-4 sm:mx-8 dark:bg-line/50"><p>Your prompt decides what can happen in the game. Write it first.</p><Button tone="ink" onClick={onBack}>Describe the game</Button></div>
      )}
      <Rulebook chapters={CHAPTERS} checked={checked} problems={problems} suggested={suggested} open={open} onOpen={onOpen} target={target}
        game={{ symbol: form.symbol || 'coins', prompt: promptParts(form.prompt).used, price: config ? (config.launch.startCapSol * config.solUsd) / COIN_SUPPLY : 0, dials: plan.plan?.dials ?? [], moments: plan.plan?.moments ?? [], without: plan.plan?.without ?? NOTHING, rooms: (config?.together && plan.plan?.rooms) || NO_ROOMS, match: config?.together ? plan.plan?.match : undefined, ...written, open: plan.plan?.open, timed: plan.plan?.timed, asked: plan.plan?.asked, buyback: plan.plan?.buyback, config, template: plan.plan?.template ?? null, live: null, answers: offers, loose: { lines: offers.loose, start: making, onHeard, onStarted } }}
        book={form} onChange={({ economy, settings, events = [] }) => onChange({ economy, settings, events })} onSuggested={onSuggested} plan={plan.finalise} plugins={form.plugins} onPlugins={onPlugins} />
    </>
  )
}
