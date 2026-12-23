'use client'

import { useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Page } from '@/components/shell'
import { CoinInGameCard } from '@/components/coin-in-game'
import { Button, Card, cx } from '@/components/ui'
import { useWallet } from '@/components/wallet'
import { useConfig } from '@/lib/client'
import { TEMPLATES, type Economy, type GamePlan } from '@/lib/types'
import { CoinStep } from './coin-step'
import { blankForm, checkCoin, checkGame, clearSaved, finish, loadSaved, saveDraft, spotProblems, usablePlugins, type Form, type Part, type Problems, type RowId, type Step, type Touched } from './form'
import { GameStep } from './game-step'
import { LaunchSheet, useLaunch } from './launch'
import { usePlan } from './plan'
import { Summary } from './summary'

const TITLES: Record<Step, string> = { coin: 'Your coin', game: 'Your game' }

/** Reasons the server can give at launch that sit in one field. Everything else is only shown in the panel. */
const FIELD_OF: Record<string, string> = { low_balance: 'firstBuy', bad_amount: 'firstBuy', bad_name: 'name', bad_symbol: 'symbol', no_logo: 'logo', no_image: 'logo', no_plugin: 'plugins', no_pack: 'plugins', brand: 'plugins', wording: 'plugins' }

const has = (problems: Problems) => Object.keys(problems).length > 0

function openStep(step: Step, how: 'push' | 'replace' = 'push') {
  const url = step === 'game' ? '/create?step=game' : '/create'
  if (how === 'push') window.history.pushState(null, '', url)
  else window.history.replaceState(null, '', url)
}

/** Brings the first field with a problem into view and focuses it. */
function showProblem() {
  const el = document.querySelector<HTMLElement>('main [aria-invalid="true"], main [data-problem]')
  el?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  el?.focus({ preventScroll: true })
}

export function CreateForm({ incoming }: { incoming: { name: string; symbol: string } }) {
  const step: Step = useSearchParams().get('step') === 'game' ? 'game' : 'coin'
  const { isDemo } = useWallet()
  const config = useConfig()
  const c = config.data
  const [form, setForm] = useState<Form>(() => blankForm(incoming.name, incoming.symbol))
  const [touched, setTouched] = useState<Touched>({})
  const [checked, setChecked] = useState<Partial<Record<Step, true>>>({})
  const [refused, setRefused] = useState<Problems>({})
  const [part, setPart] = useState<RowId | null>(null)
  const [loaded, setLoaded] = useState(false)
  const latest = useRef({ form, touched })
  latest.current = { form, touched }

  // ---- The draft in this browser ------------------------------------------

  // Once a launch is through, its draft must not be written back.
  const launched = useRef(false)
  const { state: launching, launch, checkAgain, forget, close, unfinished, busy } = useLaunch(useCallback(() => { launched.current = true }, []))
  const [shows, setShows] = useState(0)

  // A different coin from the home page starts a new draft. Otherwise continue where they left off.
  const arrived = useRef({ incoming, step })
  useEffect(() => {
    const { incoming: { name, symbol }, step: at } = arrived.current
    const saved = loadSaved()
    const same = saved && (!name || saved.form.name.trim().toLowerCase() === name.toLowerCase())
    const start = same ? { ...saved.form, symbol: symbol || saved.form.symbol } : blankForm(name, symbol)
    setForm(start)
    if (same) setTouched(saved.touched)
    // Step 2 without a coin can only be a stale address, for example Back after a launch.
    const stale = at === 'game' && has(checkCoin(start, undefined))
    // Next starts listening to the address in an effect of its own, which runs after this one.
    if (name || symbol || stale) queueMicrotask(() => openStep('coin', 'replace'))
    setLoaded(true)
  }, [])

  useEffect(() => {
    if (!loaded) return
    const t = setTimeout(() => { if (!launched.current) saveDraft({ form, touched }) }, 250)
    return () => clearTimeout(t)
  }, [form, touched, loaded])

  const change = (next: Partial<Form>) => {
    setForm((f) => ({ ...f, ...next }))
    if (has(refused)) setRefused({})
  }

  // ---- What the server suggests for this prompt -----------------------------

  const suggest = useCallback((plan: GamePlan, parts: Part[]) => {
    setForm((f) => ({ ...f, economy: { ...f.economy, ...Object.fromEntries(parts.map((p) => [p, plan.economy[p]])) } as Economy }))
  }, [])
  const plan = usePlan(form.prompt, useCallback((p: GamePlan) => {
    const kept = latest.current.touched
    suggest(p, (['tiers', 'items', 'rewards'] as const).filter((x) => !kept[x]))
  }, [suggest]))
  const base = plan.plan && TEMPLATES[plan.plan.template].name

  // ---- Moving between the steps ---------------------------------------------

  const title = useRef<HTMLHeadingElement>(null)
  const wantsProblem = useRef(false)
  const shown = useRef(step)
  useEffect(() => {
    if (shown.current === step) return
    shown.current = step
    if (wantsProblem.current) showProblem()
    else {
      window.scrollTo(0, 0)
      title.current?.focus({ preventScroll: true })
    }
    wantsProblem.current = false
  }, [step])

  const goToProblem = (at: Step) => {
    if (at === step) return void requestAnimationFrame(showProblem)
    wantsProblem.current = true
    openStep(at)
  }

  const goTo = (next: Step) => {
    if (next === 'game') {
      setChecked((x) => ({ ...x, coin: true }))
      setRefused({})
      if (has(checkCoin(form, c))) return goToProblem('coin')
    }
    if (next !== step) openStep(next)
  }

  const { plugins: noPlugins, ...refusedCoin } = refused
  const coinProblems = { ...(checked.coin ? checkCoin(form, c) : {}), ...refusedCoin }
  // The wording of a pack spot is checked while typing, the rest when you launch.
  const gameProblems: Problems = { ...(checked.game ? checkGame(form, c) : spotProblems(usablePlugins(form.plugins, c))), ...(noPlugins && { plugins: noPlugins }) }
  const count = Object.keys(step === 'coin' ? coinProblems : gameProblems).length

  // ---- Launching --------------------------------------------------------------

  const go = () => {
    if (busy) return setShows((n) => n + 1)
    // One is already signed. Launching again could make a second coin.
    if (unfinished) return void checkAgain(unfinished)
    if (!c) return
    setChecked({ coin: true, game: true })
    setRefused({})
    if (has(checkCoin(form, c))) return goToProblem('coin')
    const inGame = Object.keys(checkGame(form, c))[0]
    if (inGame) {
      const row = inGame.split('.')[0]
      if (row !== 'prompt') setPart(row as RowId)
      return goToProblem('game')
    }
    void launch(async () => {
      await plan.finalise()
      return finish(latest.current.form, c)
    })
  }

  const field = launching?.error && launching.code ? FIELD_OF[launching.code] : undefined
  const fix = field === undefined ? undefined : () => {
    setRefused({ [field]: launching!.error! })
    close()
    if (field === 'plugins') setPart('plugins')
    goToProblem(field === 'plugins' ? 'game' : 'coin')
  }

  const startOver = () => {
    clearSaved()
    setForm(blankForm())
    setTouched({})
    setChecked({})
    setRefused({})
    setPart(null)
    if (step === 'game') openStep('coin')
    else window.scrollTo(0, 0)
  }

  const action = step === 'coin'
    ? <Button tone="ink" size="lg" className="w-full" onClick={() => goTo('game')}>Next: your game</Button>
    : <Button tone={busy || unfinished ? 'ink' : 'coin'} size="lg" className="w-full" onClick={go} disabled={!c}>{busy ? 'Show progress' : unfinished ? 'Check my launch' : `Launch $${form.symbol || 'COIN'}`}</Button>
  const signed = step === 'game' && !!unfinished

  return (
    <Page className="pb-28 pt-4 lg:pb-0">
      <nav aria-label="Steps" className="mb-6 sm:mb-8">
        <ol className="flex flex-wrap items-center gap-x-6 gap-y-1 sm:gap-x-12">
          {(['coin', 'game'] as const).map((s, i) => {
            const label = <><span aria-hidden className={cx('num grid size-8 shrink-0 place-items-center rounded-full font-display text-lg font-semibold tracking-normal sm:size-12 sm:text-2xl', s === step ? 'bg-ink text-bg' : 'bg-sunken text-ink-2 dark:bg-line/60')}>{i + 1}</span>{TITLES[s]}</>
            return (
              <li key={s}>
                {s === step
                  ? <h1 ref={title} id="step-title" tabIndex={-1} aria-current="step" className="flex items-center gap-2.5 rounded-xl text-[22px] tracking-[-0.02em] min-[380px]:text-[26px] sm:gap-4 sm:text-5xl sm:tracking-[-0.025em]">{label}</h1>
                  : <button type="button" onClick={() => goTo(s)} className="flex min-h-11 items-center gap-2.5 rounded-xl font-display text-[22px] font-semibold leading-[1.1] min-[380px]:text-[26px] tracking-[-0.02em] text-ink-3 transition hover:text-ink sm:gap-4 sm:text-5xl sm:tracking-[-0.025em]">{label}</button>}
              </li>
            )
          })}
        </ol>
      </nav>

      {unfinished && !launching && (
        <div role="status" className="mb-6 flex flex-col gap-4 rounded-card bg-surface p-5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
          <p><b className="font-semibold">You signed a launch for {unfinished.name}, but it was never confirmed here.</b> Check it before launching anything new.</p>
          <Button tone="ink" onClick={() => void checkAgain(unfinished)}>Check that launch</Button>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-8">
        <div className="min-w-0 space-y-5">
          {step === 'coin'
            ? <CoinStep form={form} problems={coinProblems} config={c} onChange={change} />
            : <GameStep form={form} problems={gameProblems} touched={touched} config={c} plan={plan} open={part} onOpen={setPart} onChange={change}
                onEconomy={(p, value) => { change({ economy: { ...form.economy, [p]: value } }); setTouched((t) => ({ ...t, [p]: true })) }}
                onSuggest={(p) => { if (plan.plan) suggest(plan.plan, [p]); setTouched((t) => ({ ...t, [p]: undefined })) }} />}
        </div>

        <aside aria-label="Launch summary" className="lg:sticky lg:top-6">
          <Card>
            {c ? (
              <Summary form={form} base={base} config={c}>
                {/* Phones have the same button fixed to the bottom of the screen. */}
                <div className="mt-5 hidden lg:block">{action}</div>
                <p className={cx('mt-3 text-center text-sm', count && !signed ? 'font-medium text-down' : 'text-ink-3')} role={count && !signed ? 'alert' : undefined}>
                  {signed ? 'You already signed a launch. Check it before you start another.'
                    : count ? `${count} ${count === 1 ? 'thing needs' : 'things need'} a fix first.`
                    : step === 'coin' ? 'Nothing is made until you sign.'
                    : isDemo ? 'You sign once, with a demo wallet.' : 'You sign once. Your wallet shows the exact cost.'}
                </p>
              </Summary>
            ) : config.error ? (
              <div>
                <h2 className="text-2xl">Prices did not load</h2>
                <p className="mt-2 text-ink-2">{config.error.message} You can keep editing. Your draft is saved in this browser.</p>
                <Button tone="ink" className="mt-5" onClick={() => void config.refresh()}>Try again</Button>
              </div>
            ) : <div role="status" aria-label="Loading launch details" className="h-[520px] animate-pulse rounded-[20px] bg-sunken" />}
          </Card>
          {/* Until there is a plan, the shop in the form is only a placeholder. */}
          {step === 'game' && (plan.plan || touched.items || touched.tiers) && <CoinInGameCard name={form.name} symbol={form.symbol} economy={form.economy} className="mt-4" />}
          {loaded && (form.name || form.logo || form.prompt) && <div className="mt-2 text-center"><Button tone="ghost" size="sm" className="h-10!" onClick={startOver}>Start over</Button></div>}
        </aside>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 bg-surface px-5 pb-[max(14px,env(safe-area-inset-bottom))] pt-3.5 shadow-float lg:hidden">{action}</div>

      <LaunchSheet key={shows} state={launching} name={form.name.trim()} isDemo={isDemo} onClose={close} onRetry={go} onCheck={(p) => void checkAgain(p)} onForget={(p) => void forget(p)} onFix={fix} />
    </Page>
  )
}
