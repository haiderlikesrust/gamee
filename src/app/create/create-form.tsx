'use client'

import { useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CoinInGameCard } from '@/components/coin-in-game'
import { showProblem } from '@/components/rules/fields'
import { packsOn } from '@/components/rules/plugins'
import { fieldWith, refusedField, type Chapter, type Problems } from '@/components/rules/problems'
import type { Suggested } from '@/components/rules/suggest'
import { Page } from '@/components/shell'
import { alsoRead, withMatch, withNear } from '@/components/together/words'
import type { Plays } from '@/lib/match'
import { asSaid, keepOpen } from '@/lib/together'
import { Button, Card, cx } from '@/components/ui'
import { useWallet } from '@/components/wallet'
import { paysMatches, takesNear } from '@/lib/brief'
import { useConfig } from '@/lib/client'
import { aboutOf, OPEN_CODES, type Open } from '@/lib/lock'
import { secondIn } from '@/lib/mix'
import { TEMPLATES, type GamePlan, type TemplateId } from '@/lib/types'
import { CoinStep } from './coin-step'
import { blankForm, checkCoin, checkGame, checkRules, clearSaved, finish, loadSaved, hasRules, promptParts, saveDraft, STEPS, withIdea, type Form, type Step } from './form'
import { GameStep } from './game-step'
import { EarlierText, IdeaLine } from './idea'
import { LaunchSheet, useLaunch } from './launch'
import { usePlan } from './plan'
import { RulesStep } from './rules-step'
import { StartLine, type Choice } from './start'
import { Stage } from './stage'
import { StagePanel } from './stage-panel'
import { StepNav } from './steps'
import { Summary } from './summary'
import { useTalk } from './use-talk'

/** Reasons the server can give at launch that sit in one field. The rest is found by the line it quotes, or only shown in the panel. */
const FIELD_OF: Record<string, string> = { not_together: 'together', low_balance: 'firstBuy', bad_amount: 'firstBuy', bad_name: 'name', bad_symbol: 'symbol', no_logo: 'logo', no_image: 'logo', no_plugin: 'plugins', no_pack: 'plugins', brand: 'plugins', wording: 'plugins' }
const COIN_FIELDS = ['firstBuy', 'name', 'symbol', 'logo', 'description']
const isOpen = (code: string | undefined): code is (typeof OPEN_CODES)[number] => (OPEN_CODES as readonly string[]).includes(code ?? '')

/** To the question that has to be settled before the launch. */
function showOpen() {
  const at = [...document.querySelectorAll<HTMLElement>('#questions h3')].at(-1)
  at?.focus({ preventScroll: true })
  ;(at ?? document.getElementById('questions'))?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}

/** Beside the launch button: what is still open, and the way there. */
function OpenLine({ open: [first, ...more], onGo, className }: { open: Open[]; onGo: () => void; className?: string }) {
  if (!first) return null
  return (
    <button type="button" onClick={onGo} title={first.text} className={cx('group flex min-h-11 min-w-0 items-center gap-2 text-left text-[15px] font-medium', className)}>
      <span className="min-w-0 truncate">{first.short}</span>
      <span className="shrink-0 font-semibold underline decoration-line decoration-2 underline-offset-[5px] transition group-hover:decoration-ink-3">{more.length ? `Settle ${more.length + 1} things` : 'Settle it'}</span>
    </button>
  )
}

/** Before there is a plan. */
const NOBODY: Plays = { rooms: [] }
const has = (problems: Problems) => Object.keys(problems).length > 0

/** panel: what stands beside the text of the game. The address knows it, so Back on a phone closes it. */
function openStep(step: Step, how: 'push' | 'replace' = 'push', panel = false) {
  const url = step === 'coin' ? '/create' : `/create?step=${step}${panel ? '&panel=1' : ''}`
  if (how === 'push') window.history.pushState(null, '', url)
  else window.history.replaceState(null, '', url)
}

export function CreateForm({ incoming, starters }: { incoming: { name: string; symbol: string; /** The base game they came from. */ start?: TemplateId; /** The game in a sentence, from the home page. */ prompt?: string }; starters: Choice[] }) {
  const address = useSearchParams(), asked = address.get('step')
  const step: Step = STEPS.find((s) => s === asked) ?? 'coin'
  const panel = step === 'game' && address.has('panel')
  const { isDemo } = useWallet()
  const config = useConfig()
  const c = config.data
  // What the creator has decided. The page shows `form`, which has in it what the description says about playing together.
  const [typed, setForm] = useState<Form>(() => blankForm(incoming.name, incoming.symbol, incoming.start))
  const [suggested, setSuggested] = useState<Suggested>({})
  const [packsSet, setPacksSet] = useState(false)
  const [checked, setChecked] = useState<Partial<Record<Step, true>>>({})
  const [refused, setRefused] = useState<Problems>({})
  const [chapter, setChapter] = useState<Chapter | null>(null)
  const [target, setTarget] = useState<{ key: string } | null>(null)
  const [loaded, setLoaded] = useState(false)
  const latest = useRef(typed)
  latest.current = typed

  // ---- The draft in this browser ------------------------------------------

  // Once a launch is through, its draft must not be written back.
  const launched = useRef(false)
  const { state: launching, launch, checkAgain, forget, close, unfinished, busy } = useLaunch(useCallback(() => { launched.current = true }, []), useCallback((name) => latest.current.name.trim() === name, []))
  const [shows, setShows] = useState(0)

  // A different coin from the home page starts a new draft. Otherwise continue where they left off.
  // A base game they came from is only added to it.
  const arrived = useRef({ incoming, step, starters })
  useEffect(() => {
    const { incoming: { name, symbol, start: chosen, prompt }, step: at, starters: ready } = arrived.current
    const saved = loadSaved()
    const same = saved && (!name || saved.form.name.trim().toLowerCase() === name.toLowerCase())
    const draft = same ? { ...saved.form, symbol: symbol || saved.form.symbol, start: chosen ?? ready.find((s) => s.id === saved.form.start)?.id } : blankForm(name, symbol, chosen)
    // The words of an idea decide what it starts from, whatever they chose before.
    const start = prompt ? { ...withIdea(draft, prompt), start: chosen } : draft
    setForm(start)
    if (same) {
      setSuggested(saved.suggested)
      setPacksSet(saved.packsSet)
    }
    // A later step without a coin can only be a stale address, for example Back after a launch.
    const stale = at !== 'coin' && has(checkCoin(start, undefined))
    // Next starts listening to the address in an effect of its own, which runs after this one.
    if (name || symbol || chosen || prompt || stale) queueMicrotask(() => openStep('coin', 'replace'))
    setLoaded(true)
  }, [])

  useEffect(() => {
    if (!loaded) return
    const write = () => { if (!launched.current) saveDraft({ form: typed, suggested, packsSet }) }
    const t = setTimeout(write, 250)
    // A tab that is closed within the quarter second keeps its last letters too.
    window.addEventListener('pagehide', write)
    return () => { clearTimeout(t); window.removeEventListener('pagehide', write) }
  }, [typed, suggested, packsSet, loaded])

  const words = useRef<GamePlan['together']>(undefined)
  const change = useCallback((next: Partial<Form>) => {
    // Only what they touched becomes theirs. The rest goes on following the description.
    setForm((f) => (next.economy || next.settings ? keepOpen(words.current, f, { ...asSaid(words.current, f), ...next }) : { ...f, ...next }))
    setRefused((r) => (has(r) ? {} : r))
  }, [])

  // ---- What the server makes of this prompt -----------------------------------

  const { used: prompt } = useMemo(() => promptParts(typed.prompt), [typed.prompt])
  const plan = usePlan(prompt, typed.start, typed.mix)
  words.current = plan.plan?.together
  const form = useMemo(() => asSaid(plan.plan?.together, typed), [plan.plan, typed])
  const about = useMemo(() => aboutOf(form), [form])
  const aboutWith = useCallback((p: GamePlan) => aboutOf(asSaid(p.together, latest.current)), [])
  const talk = useTalk({ prompt, start: form.start, mix: form.mix, about, aboutWith, loaded, plan, ai: c?.aiMode === 'openrouter' })
  const from = starters.find((s) => s.id === form.start)
  const base = from?.name ?? (talk.view.open.some((o) => o.id === 'kind') ? null : plan.plan && TEMPLATES[plan.plan.template].name)
  const mixed = secondIn(plan.plan?.mix), second = base && mixed ? TEMPLATES[mixed].name : null
  /** How people can play what it starts from. Nobody knows before there is a plan. */
  const plays = c?.together ? plan.plan ?? undefined : undefined
  const onStart = (id: TemplateId | undefined) => change({ start: id })
  const onTalk: typeof talk.view.set = (next) => {
    setRefused((r) => (r.brief ? {} : r))
    // "Whoever wins a match gets a part of it" changes the game and its money at once. The same parts stand under "Can people play it together?".
    if (paysMatches(next) && !paysMatches(talk.view.talk)) setForm((f) => withMatch(plan.plan?.together, asSaid(plan.plan?.together, f)))
    if (takesNear(next) && !takesNear(talk.view.talk)) setForm((f) => withNear(alsoRead(plan.plan?.together, next?.ask.matches), f))
    talk.view.set(next)
  }
  // The prompt switches card packs on and off, until the creator does.
  const wants = plan.plan?.packs
  useEffect(() => {
    if (!loaded || packsSet || wants === undefined || !c) return
    if (wants !== !!latest.current.plugins['collector-crypt']) setForm((f) => ({ ...f, plugins: wants ? packsOn(c) : {} }))
  }, [wants, packsSet, loaded, c])
  const setPlugins = (plugins: Form['plugins']) => { setPacksSet(true); change({ plugins }) }

  // ---- Moving between the steps ---------------------------------------------

  const title = useRef<HTMLHeadingElement>(null)
  const wantsProblem = useRef<boolean | 'open'>(false)
  const panelTitle = useRef<HTMLHeadingElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const place = panel ? 'panel' : step
  const shown = useRef<typeof place>(place)
  useEffect(() => {
    const was = shown.current
    if (was === place) return
    shown.current = place
    if (wantsProblem.current === 'open') showOpen()
    else if (wantsProblem.current) showProblem()
    else if (place === 'panel') panelTitle.current?.focus({ preventScroll: true })
    // The stage puts somebody back on Next when the panel closes.
    else if (was !== 'panel' || place !== 'game') {
      window.scrollTo(0, 0)
      title.current?.focus({ preventScroll: true })
    }
    wantsProblem.current = false
  }, [place])

  const goToProblem = (at: Step, key?: string) => {
    if (at === 'rules' && key) setTarget({ key })
    // Of the game only the text stands on the stage itself. Everything else is in the panel.
    const beside = at === 'game' && !!key && key !== 'prompt'
    if (at === step && (at !== 'game' || beside === panel)) return void (at !== 'rules' && requestAnimationFrame(() => showProblem()))
    wantsProblem.current = at !== 'rules'
    openStep(at, 'push', beside)
  }

  /** What has to be settled comes up as the question it is, wherever they were. */
  const [led, setLed] = useState(0)
  const open = talk.view.open
  const lead = () => {
    const [first] = open
    // The question is answered, and the text still promises it. So this leads to the text.
    const field = !first?.at ? null : first.at === 'name' || first.at === 'description' ? first.at : fieldWith(first.quotes ?? [], form)
    if (field) {
      setRefused({ [field]: first!.text })
      return goToProblem(COIN_FIELDS.includes(field) ? 'coin' : 'rules', field)
    }
    setLed((n) => n + 1)
    if (panel) return void requestAnimationFrame(showOpen)
    wantsProblem.current = 'open'
    openStep('game', 'push', true)
  }

  /** Somebody who wants to go on without having seen the questions is shown them once. The next press goes on. */
  const [held, setHeld] = useState(false)
  const arrives = useRef(false)
  const holds = () => {
    if (step !== 'game' || held || !talk.view.waits) return false
    setHeld(true)
    arrives.current = true
    talk.view.read()
    if (!panel) openStep('game', 'push', true)
    else document.getElementById('questions')?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    return true
  }

  /** An event has a time, and that is said in the chapter Money. */
  const planEvent = () => {
    setChapter('money')
    goTo('rules')
    setTimeout(() => document.getElementById('part-events')?.scrollIntoView({ block: 'start' }), 120)
  }

  // The questions are there a moment later, and somebody with a keyboard has to get to them as well.
  const read = !!talk.view.talk && !talk.view.busy && !talk.view.stale
  useEffect(() => {
    if (!held || !read || !arrives.current) return
    arrives.current = false
    if (open.length) showOpen()
    else [...document.querySelectorAll<HTMLElement>('#questions h3')].at(-1)?.focus({ preventScroll: true })
  }, [held, read, open.length])

  /** The words about coins they want to make a rule from. The next step opens with them. */
  const [making, setMaking] = useState<string | null>(null)
  const makeRule = (words: string) => {
    if (has(checkCoin(form, c))) { setChecked((x) => ({ ...x, coin: true })); return goToProblem('coin') }
    setMaking(words)
    openStep('rules')
  }

  const goTo = (next: Step) => {
    if (next === step) return
    if (next !== 'coin') {
      setChecked((x) => ({ ...x, coin: true }))
      setRefused({})
      if (has(checkCoin(form, c))) return goToProblem('coin')
      if (next === 'rules' && has(checkGame(form, plays))) {
        setChecked((x) => ({ ...x, game: true }))
        return goToProblem('game', Object.keys(checkGame(form, plays))[0])
      }
      if (next === 'rules' && holds()) return
    }
    openStep(next)
  }

  /** Done with the text: the AI reads it, and what it makes of it stands beside it. */
  const next = () => {
    if (checkGame(form).prompt) { setChecked((x) => ({ ...x, game: true })); return goToProblem('game', 'prompt') }
    void plan.finalise().catch(() => {})
    talk.view.read()
    if (!panel) openStep('game', 'push', true)
  }
  const toText = () => { if (panel) openStep('game', 'replace'); requestAnimationFrame(() => setTimeout(() => box.current?.focus(), 60)) }

  const { plugins: noPacks, brief: noLine, together: noWay, ...refusedFields } = refused
  const refusedCoin = Object.fromEntries(Object.entries(refusedFields).filter(([k]) => COIN_FIELDS.includes(k)))
  const refusedRules = Object.fromEntries(Object.entries(refusedFields).filter(([k]) => !COIN_FIELDS.includes(k)))
  const inRules = useMemo(() => checkRules(form, plan.plan?.dials ?? []), [form, plan.plan])
  const problems: Record<Step, Problems> = {
    coin: { ...(checked.coin ? checkCoin(form, c) : {}), ...refusedCoin },
    game: { ...(checked.game ? checkGame(form, plays) : {}), ...(noPacks && { plugins: noPacks }), ...(noLine && { brief: noLine }), ...(noWay && { together: noWay }) },
    rules: { ...inRules, ...refusedRules },
  }
  const count = step === 'rules' && !checked.rules ? 0 : Object.keys(problems[step]).length

  // ---- Launching --------------------------------------------------------------

  const looking = useRef(false)
  const go = async () => {
    if (busy) return setShows((n) => n + 1)
    // One is already signed. Launching again could make a second coin.
    if (unfinished?.signature) return void checkAgain(unfinished)
    if (!c) return
    setChecked({ coin: true, game: true, rules: true })
    setRefused({})
    if (has(checkCoin(form, c))) return goToProblem('coin')
    if (has(checkGame(form, plays))) return goToProblem('game', Object.keys(checkGame(form, plays))[0])
    const [first] = Object.keys(inRules)
    if (first) return goToProblem('rules', first)
    if (open.length) return lead()
    if (holds() || looking.current) return
    // They may have typed until now. What is open in it comes up as a question, and not as a launch that was refused.
    looking.current = true
    const left = await talk.openNow().finally(() => { looking.current = false })
    if (left.length) return lead()
    void launch(async () => {
      // An answer that does not come must not stop a launch. The server plans again anyway.
      const last = await plan.finalise().catch(() => plan.plan)
      const brief = await talk.settle()
      return finish({ ...latest.current, brief }, c, last?.dials ?? [], last ?? undefined)
    })
  }

  const field = launching?.error ? (launching.code && FIELD_OF[launching.code]) || refusedField(launching.error, form) : null
  const refusedOpen = launching?.error && isOpen(launching.code) ? launching.code : null
  const fix = refusedOpen ? () => {
    // The server read something this page did not know yet, so the page reads the same words again.
    if (refusedOpen === 'open_line') setRefused({ brief: launching!.error! })
    else if (talk.view.talk && !talk.view.stale) talk.reopen()
    else talk.view.read()
    close()
    lead()
  } : !field ? undefined : () => {
    setRefused({ [field]: launching!.error! })
    close()
    const at = field === 'plugins' || field === 'together' ? 'game' : COIN_FIELDS.includes(field) ? 'coin' : 'rules'
    goToProblem(at, field)
  }

  const startOver = () => {
    clearSaved()
    talk.forget()
    setHeld(false)
    setForm(blankForm())
    setSuggested({})
    setPacksSet(false)
    setChecked({})
    setRefused({})
    setChapter(null)
    if (step === 'coin') window.scrollTo(0, 0)
    else openStep('coin')
  }

  const isSigned = !!unfinished?.signature
  const start = <Button tone={busy || isSigned ? 'ink' : 'coin'} size="lg" className="w-full min-w-0 flex-1" onClick={() => void go()} disabled={!c}>{busy ? 'Show progress' : isSigned ? 'Check my launch' : <span className="truncate">Launch ${form.symbol || 'COIN'}</span>}</Button>
  const signed = step !== 'coin' && isSigned
  const wide = step === 'rules'
  const wrong = count > 0 && !signed
  const settles = step !== 'coin' && !signed && !wrong && open.length > 0
  const note = signed ? 'You already signed a launch. Check it before you start another.'
    : count ? `${count} ${count === 1 ? 'thing needs' : 'things need'} a fix first.`
    : step === 'coin' ? 'Nothing is made until you sign.'
    : step === 'game' ? 'Rules are optional. You can launch now and write them later.'
    : isDemo ? 'You sign once, with a demo wallet.' : 'You sign once. Your wallet shows the exact cost.'

  const news = (
    <>
      {unfinished && !launching && (
        <div role="status" className={cx('mb-6 flex flex-col gap-4 rounded-card p-5', step === 'game' ? 'bg-sunken dark:bg-line/50' : 'bg-surface sm:flex-row sm:items-center sm:justify-between sm:px-7')}>
          <p><b className="font-semibold">{isSigned ? `You signed a launch for ${unfinished.name}, but it was never confirmed here.` : `A launch for ${unfinished.name} was begun, and your wallet never said whether you signed it.`}</b> Check it before launching anything new.</p>
          <Button tone="ink" onClick={() => void checkAgain(unfinished)}>Check that launch</Button>
        </div>
      )}

      {c?.paused.launches && <p role="status" className={cx('mb-6 rounded-card p-5', step === 'game' ? 'bg-sunken dark:bg-line/50' : 'bg-surface sm:px-7')}><b className="font-semibold">New launches are paused on this site right now.</b> You can prepare everything. Your draft stays in this browser until launches go on.</p>}
    </>
  )
  const noPrices = config.error && (
    <div>
      <h2 className="text-2xl">Prices did not load</h2>
      <p className="mt-2 text-ink-2">{config.error.message} You can keep editing. Your draft is saved in this browser.</p>
      <Button tone="ink" className="mt-5" onClick={() => void config.refresh()}>Try again</Button>
    </div>
  )
  const over = loaded && (form.name || form.logo || form.prompt) && <div className="mt-2 text-center"><Button tone="ghost" size="sm" className="h-11!" onClick={startOver}>Start over</Button></div>
  const inGame = step !== 'coin' && (form.economy.items.length > 0 || form.economy.tiers.length > 1) && <CoinInGameCard name={form.name} symbol={form.symbol} economy={form.economy} className="mt-4" />
  const sheet = <LaunchSheet key={shows} state={launching} name={form.name.trim()} isDemo={isDemo} onClose={close} onRetry={() => void go()} onCheck={(p) => void checkAgain(p)} onForget={(p) => void forget(p)} onFix={fix} fix={refusedOpen ? (refusedOpen === 'open_line' ? 'Go to the brief' : 'Go to the question') : undefined} />

  if (step === 'game') {
    return (
      <Stage form={form} plan={plan.plan} busy={plan.busy} sure={!!plan.plan?.ours || (!!talk.view.talk && !talk.view.stale && !talk.view.talk.ask.missing)} starters={starters} error={problems.game.prompt} title={title} box={box} panel={panel}
        notes={form.before && <EarlierText text={form.before} onBack={() => { change({ prompt: form.before, before: undefined }); box.current?.focus() }} />}
        onStep={goTo} onChange={change} onNext={next} onDone={() => { if (panel) { void plan.finalise().catch(() => {}); talk.view.read() } }}>
        <style>{`:root{--dock:${panel ? '6rem' : '12rem'}}`}</style>
        {panel && (
          <StagePanel head={panelTitle} onClose={() => openStep('game', 'replace')} foot={(
            <>
              {settles ? <OpenLine open={open} onGo={lead} className="mx-auto mb-1 max-w-full" /> : <p className={cx('mb-2 text-center text-[13px]', wrong ? 'font-medium text-down' : 'text-ink-2')} role={wrong ? 'alert' : undefined}>{note}</p>}
              <div className="flex gap-2"><Button size="lg" className="px-5! text-base!" onClick={() => goTo('rules')}>Your rules</Button>{start}</div>
            </>
          )}>
            {news}
            <GameStep onWrite={toText} form={form} own={typed} problems={problems.game} refusedPacks={noPacks} config={c} plan={plan} starters={starters} talk={{ ...talk.view, set: onTalk }} held={held} led={led} onRule={makeRule} onChange={change} onPlugins={setPlugins} onPlanEvent={planEvent} />
            <section aria-label="Launch summary" className="mt-8 border-t border-line pt-6">
              {c ? <Summary form={form} written={hasRules(typed)} base={base} second={second} plays={plays ?? NOBODY} buyback={plan.plan?.buyback} asked={plan.plan?.asked} config={c}>{null}</Summary> : noPrices || <div role="status" aria-label="Loading launch details" className="h-[320px] animate-pulse rounded-[20px] bg-sunken" />}
            </section>
            {inGame}
            {over}
          </StagePanel>
        )}
        {sheet}
      </Stage>
    )
  }

  return (
    <Page className={'pt-4'}>
      {/* The bar at the bottom of a small screen. Messages appear above it. */}
      <style>{`@media (max-width:${wide ? 1279.98 : 1023.98}px){:root{--dock:calc(${settles ? '8.25rem' : '5.5rem'} + env(safe-area-inset-bottom))}}`}</style>
      <StepNav step={step} title={title} onGo={goTo} />

      {news}
      {/* The rulebook needs the room, so the summary moves under it earlier. */}
      <div className={cx('grid grid-cols-1 items-start gap-6', wide ? 'xl:grid-cols-[minmax(0,1fr)_340px] xl:gap-10' : 'lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-8')}>
        <div className="min-w-0 space-y-5">
          {step === 'coin' && incoming.prompt && form.prompt === incoming.prompt && <IdeaLine text={form.prompt} />}
          {step === 'coin' && from && <StartLine start={from} starters={starters} onStart={onStart} />}
          {step === 'coin' && <CoinStep form={form} problems={problems.coin} config={c} onChange={change} />}
          {step === 'rules' && (
            <RulesStep making={making} onHeard={talk.heard} onStarted={() => setMaking(null)} form={form} config={c} plan={plan} offers={talk.offers} problems={problems.rules} checked={!!checked.rules} suggested={suggested} open={chapter} target={target}
              onOpen={setChapter} onChange={change} onSuggested={setSuggested} onPlugins={setPlugins} onBack={() => openStep('game')} />
          )}
        </div>

        <aside aria-label="Launch summary" className={cx(wide ? 'xl:sticky xl:top-6' : 'lg:sticky lg:top-6')}>
          <Card>
            {c ? (
              <Summary form={form} written={hasRules(typed)} base={base} second={second} plays={plays ?? NOBODY} buyback={plan.plan?.buyback} asked={plan.plan?.asked} config={c}>
                {/* Phones have the same buttons fixed to the bottom of the screen. */}
                <div className={cx('mt-5 hidden', wide ? 'xl:block' : 'lg:block')}>
                  {step === 'coin' ? <Button tone="ink" size="lg" className="w-full" onClick={() => goTo('game')}>Next: your game</Button> : start}
                  {settles && <OpenLine open={open} onGo={lead} className="mx-auto mt-1.5 max-w-full" />}
                </div>
                {/* Between a phone and a wide screen the bar at the bottom says it already. */}
                {!settles && <p className={cx('mt-3 text-center text-[15px]', wide ? 'md:max-xl:sr-only' : 'md:max-lg:sr-only', wrong ? 'font-medium text-down' : 'text-ink-3')} role={wrong ? 'alert' : undefined}>{note}</p>}
              </Summary>
            ) : config.error ? (
              noPrices
            ) : <div role="status" aria-label="Loading launch details" className="h-[520px] animate-pulse rounded-[20px] bg-sunken" />}
          </Card>
          {inGame}
          {over}
        </aside>
      </div>

      <div className={cx('fixed inset-x-0 bottom-0 z-20 bg-surface px-4 pb-[max(14px,env(safe-area-inset-bottom))] pt-3.5 shadow-float', wide ? 'xl:hidden' : 'lg:hidden')}>
        <div className="mx-auto flex w-full max-w-[1216px] items-center gap-2 max-md:flex-col md:px-4">
          {settles ? <OpenLine open={open} onGo={lead} className="-mt-2 mr-auto max-w-full md:mt-0" />
            : <p aria-hidden className={cx('mr-auto text-[15px] max-md:hidden', wrong ? 'font-medium text-down' : 'text-ink-2')}>{note}</p>}
          <div className="flex w-full shrink-0 gap-2 md:w-[380px]">
            {step === 'coin' ? <Button tone="ink" size="lg" className="w-full" onClick={() => goTo('game')}>Next: your game</Button> : start}
          </div>
        </div>
      </div>

      {sheet}
    </Page>
  )
}
