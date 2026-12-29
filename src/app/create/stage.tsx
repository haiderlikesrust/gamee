'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { MotionButton } from '@/components/home/moving'
import { AgainIcon, PlayIcon } from '@/components/game/icons'
import { ThemeToggle } from '@/components/theme'
import { Button, cx, useToast, Wordmark } from '@/components/ui'
import { WalletButton } from '@/components/wallet'
import { mixName, secondIn } from '@/lib/mix'
import { withTwist } from '@/lib/stage-ideas'
import { asNoun, ideaFor, lookOf, marks, previewLine, shotFor, shows, twistsFor, type Held, type Idea, type Mark, type Pictured } from '@/lib/stage'
import { TEMPLATES, type GamePlan, type TemplateId } from '@/lib/types'
import { MAX_PROMPT, MIN_PROMPT, promptParts, type Form, type Step } from './form'
import { IDEAS } from './game-step'
import { CoinFace } from './logo'
import { StageFilm } from './stage-film'
import { MarkedText } from './stage-text'
import type { Choice } from './start'
import { StepNav } from './steps'
import { TryDraft } from './try-draft'

// The step "Your game": footage of the game the coin starts from fills the page, and one bar at the bottom holds the
// text. Words, ideas and twists come from our own lists, so nothing here asks a model. Everything else about the game
// stands in the panel that Next opens.

/** The page around it is one window: no scrolling, and as high as what a phone keyboard leaves. */
const css = 'body{position:fixed;inset-inline:0;top:var(--stage-top,0px);height:var(--stage-h,100dvh);display:flex;flex-direction:column;overflow:hidden}body>header,body>footer{display:none}body>main{flex:1;min-height:0!important}'

/** Browsers on phones differ: some make the page lower when the keyboard opens, some only cover it. This is right in both. */
function useRoom() {
  const [low, setLow] = useState(false)
  useLayoutEffect(() => {
    const v = window.visualViewport, root = document.documentElement
    const fit = () => {
      if (v && Math.abs(v.scale - 1) < 0.02) { root.style.setProperty('--stage-h', `${Math.round(v.height)}px`); root.style.setProperty('--stage-top', `${Math.round(v.offsetTop)}px`) }
      setLow((v?.height ?? innerHeight) < 560)
    }
    fit()
    v?.addEventListener('resize', fit)
    v?.addEventListener('scroll', fit)
    return () => { v?.removeEventListener('resize', fit); v?.removeEventListener('scroll', fit); root.style.removeProperty('--stage-h'); root.style.removeProperty('--stage-top') }
  }, [])
  return low
}

const list = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`)
const float = 'bg-surface text-ink shadow-float'
const chip = `${float} flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4.5 text-[15px] font-semibold transition hover:bg-sunken dark:hover:bg-line`
/** A pause in typing. After it the next letter is a new step for Undo. */
const PAUSE_MS = 1500
const MOST_STEPS = 60
const NONE: Mark[] = []
/** So many twists at a time. The round arrow brings the next ones. */
const TWISTS = 5

const UndoIcon = () => <svg viewBox="0 0 20 20" className="size-4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M7.5 4 4 7.5 7.5 11M4.4 7.5H12a4.2 4.2 0 0 1 0 8.5H8" /></svg>
const DiceIcon = () => <svg viewBox="0 0 24 24" className="size-5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden><rect x="3.5" y="3.5" width="17" height="17" rx="5" /><g fill="currentColor" stroke="none">{[[8.6, 8.6], [15.4, 8.6], [12, 12], [8.6, 15.4], [15.4, 15.4]].map(([x, y]) => <circle key={`${x} ${y}`} cx={x} cy={y} r="1.6" />)}</g></svg>
const LockIcon = ({ shut }: { shut: boolean }) => <svg viewBox="0 0 24 24" className="size-5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="5" y="11" width="14" height="9.5" rx="3" fill={shut ? 'currentColor' : undefined} /><path d={shut ? 'M8.5 11V8a3.5 3.5 0 0 1 7 0v3' : 'M8.5 11V8a3.5 3.5 0 0 1 6.8-1.2'} /></svg>

interface Machine { /** What they had written. */ was: string; n: number; idea: Idea; held: Held }
const PARTS = [['hero', 'Hero'], ['place', 'Place'], ['twist', 'Twist']] as const
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function Stage({ form, plan, sure, busy, starters, error, notes, title, box, panel, onStep, onChange, onNext, onDone, children }: {
  form: Form; plan: GamePlan | null; /** The description was read and is one of our games. */ sure: boolean; busy: boolean; starters: Choice[]
  /** What is wrong with the text. */ error?: string; /** About the text, under the field. */ notes?: ReactNode
  title: RefObject<HTMLHeadingElement | null>; box: RefObject<HTMLTextAreaElement | null>; panel: boolean
  onStep: (s: Step) => void; onChange: (next: Partial<Form>) => void; onNext: () => void; /** They left the text. */ onDone: () => void
  /** The panel, when it is open. */ children?: ReactNode
}) {
  const low = useRoom(), toast = useToast()
  const text = form.prompt, typed = text.trim().length >= MIN_PROMPT

  // ---- What the stage shows ------------------------------------------------------

  // Only ever the game the coin starts from. Before anything is written it is one of them, and the page says that.
  const picked = form.start ?? plan?.template
  const template: TemplateId = picked ?? starters[0]?.id ?? 'racer', game = TEMPLATES[template]
  const { look, missing } = useMemo(() => lookOf(text, template), [text, template])
  const { time, weather } = look
  const shot = useMemo(() => shotFor({ template, time, weather }), [template, time, weather])
  const second = secondIn(plan?.mix)
  const { lit, unseen } = useMemo(() => {
    const seen = shows(shot, { template, time, weather }), lit = [], dark: string[] = []
    // "Ghost" and "a ghost" are one thing.
    const bare = (w: string) => w.toLowerCase().replace(/^(?:an?|the|one) /, ''), gone = new Set(missing.map(bare))
    for (const m of marks(text, template)) {
      if (gone.has(bare(text.slice(m.from, m.to)))) continue
      if (m.kind === 'game' ? !form.start && picked && (!m.game || m.game === template) : m.kind === 'colour' ? false : seen[m.kind]) lit.push(m)
      else if (m.kind === 'time' || m.kind === 'weather') dark.push(asNoun(text.slice(m.from, m.to)))
    }
    const names = new Map([...(second ? [mixName(second).part] : []), ...dark, ...missing].map((w) => [bare(w), w]))
    return { lit, unseen: [...names.values()] }
  }, [text, shot, template, time, weather, picked, form.start, missing, second])
  const signs = form.settings.signs?.on !== false
  const onSign = useMemo(() => (signs ? { logo: form.logo, symbol: form.symbol } : null), [signs, form.logo, form.symbol])

  // ---- The text and its steps back -------------------------------------------------

  const [past, setPast] = useState<string[]>([])
  const [machine, setMachine] = useState<Machine | null>(null)
  const lastKey = useRef(0)
  /** The text as we have put it there. The browser's own undo knows nothing of that. */
  const ours = useRef<string | null>(null)
  const remember = () => setPast((p) => (p.at(-1) === text ? p : [...p.slice(1 - MOST_STEPS), text]))
  const put = (next: string) => { if (next === text) return; remember(); lastKey.current = 0; ours.current = next; onChange({ prompt: next }) }
  const type = (next: string) => {
    const now = Date.now()
    if (now - lastKey.current > PAUSE_MS) remember()
    lastKey.current = now
    if (machine) setMachine(null)
    onChange({ prompt: next })
  }
  const undo = () => {
    const before = past.findLast((t) => t !== text)
    if (before === undefined) return
    setPast((p) => p.slice(0, p.lastIndexOf(before)))
    setMachine(null)
    lastKey.current = 0
    ours.current = before
    onChange({ prompt: before })
  }
  const canUndo = past.some((t) => t !== text)
  const [told, setTold] = useState('')
  const back = useRef<HTMLButtonElement>(null)
  const twist = (sentence: string) => {
    put(withTwist(text, sentence))
    setTold(`Added: ${sentence}`)
    // The one that was pressed is gone, and somebody with a keyboard has to stay somewhere.
    requestAnimationFrame(() => back.current?.focus({ preventScroll: true }))
  }
  // For the game on the stage, so none before there is one.
  const all = useMemo(() => (typed && picked ? twistsFor(template, text).filter((t) => t.id !== shot?.time && t.id !== shot?.weather) : []), [typed, picked, template, text, shot])
  /** Whose picture stands there. A new one takes its time on a slow line, and until then nothing says it is there. */
  const [there, setThere] = useState<Pictured>(null), lost = there === 'lost'
  const onShown = useCallback((template: TemplateId, ok: boolean) => setThere(ok ? template : 'lost'), [])
  const [turn, setTurn] = useState(0)
  const ideas = IDEAS.map((_, i) => IDEAS[(turn * 3 + i) % IDEAS.length]!), row = useRef<HTMLDivElement>(null)
  const many = all.length > TWISTS, twists = many ? Array.from({ length: TWISTS }, (_, i) => all[(turn * TWISTS + i) % all.length]!) : all

  // ---- Surprise me ---------------------------------------------------------------

  const roll = (m: Omit<Machine, 'idea' | 'n'> & { n: number }) => {
    const seed = form.name.trim() || form.symbol || 'Ploot'
    let n = m.n, idea = ideaFor(`${seed} ${n}`, m.held, form.start)
    // Two numbers can give the same idea, and a press that changes nothing looks broken.
    while (idea.text === text && n < m.n + 12) idea = ideaFor(`${seed} ${++n}`, m.held, form.start)
    setMachine({ ...m, n: n + 1, idea })
    put(idea.text)
  }
  const rolls = useRef(1)
  useEffect(() => { if (machine) rolls.current = machine.n }, [machine])
  const surprise = () => (machine ? again() : roll({ was: text.trim() ? text : '', n: rolls.current, held: {} }))
  const again = () => {
    if (!machine) return
    if (Object.keys(machine.held).length === 3) return toast('All three parts are held. Tap one to let it go.')
    roll(machine)
  }

  // ---- The rest of the page ---------------------------------------------------------

  const [trying, setTrying] = useState(false)
  const bar = useRef<HTMLDivElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  /** How much of the stage the bar covers on a phone. The footage stands above it. */
  const [covered, setCovered] = useState(220)
  useEffect(() => {
    if (!bar.current) return
    const o = new ResizeObserver(([e]) => { const h = (e?.target as HTMLElement | undefined)?.offsetHeight; if (h) setCovered(h) })
    o.observe(bar.current)
    return () => o.disconnect()
  }, [])
  const was = useRef(panel)
  useEffect(() => { if (was.current && !panel) next.current?.focus({ preventScroll: true }); was.current = panel; if (panel) setMachine(null) }, [panel])

  const name = !picked || !typed ? (form.start ? game.name : 'One of our games') : sure || form.start ? game.name : `Closest so far: ${game.name}`
  const tryIt = picked && (
    <>
      <PlayIcon className="size-5" /><span>Try it</span>
    </>
  )
  const { used, rest } = promptParts(text)
  return (
    <div className="flex h-full flex-col">
      <style>{css}</style>
      <header className={cx('flex shrink-0 items-center gap-3 px-4 sm:gap-6 sm:px-6', low ? 'h-13' : 'h-15 sm:h-18')}>
        <Link href="/" aria-label="Ploot home" className="group flex h-11 shrink-0 items-center rounded-control"><Wordmark className="h-6.5 w-auto sm:h-8.5" /></Link>
        <StepNav step="game" title={title} onGo={onStep} small />
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <div className="max-sm:hidden"><ThemeToggle /></div>
          <div className="max-md:hidden"><WalletButton /></div>
          <button type="button" onClick={() => onStep('coin')} aria-label={`Your coin${form.symbol ? `, $${form.symbol}` : ''}`} className="flex h-11 items-center gap-2.5 rounded-full font-semibold sm:bg-surface sm:pl-1 sm:pr-4 sm:hover:bg-sunken dark:sm:hover:bg-line">
            <CoinFace logo={form.logo} className="size-9" /><span className="num max-sm:hidden">{form.symbol ? `$${form.symbol}` : 'Your coin'}</span>
          </button>
        </div>
      </header>

      <section aria-label="Your game" className="relative isolate min-h-0 flex-1 overflow-hidden rounded-t-[26px] bg-[#20242c] sm:mx-4 sm:mb-4 sm:rounded-[32px]">
        {/* On a phone the panel lies over the lower part, and the footage stands above it. On a tablet it is not as wide as the stage. */}
        <div className={cx('absolute inset-x-0 top-0', panel && !low ? 'max-sm:bottom-[calc(74%-30px)] sm:bottom-0' : 'max-sm:bottom-(--under) sm:bottom-0')} style={{ '--under': low ? '0px' : `${Math.max(0, covered - 30)}px` } as Record<string, string>}>
          <StageFilm shot={shot} onShown={onShown} sign={onSign} on={!trying} />
        </div>

        <div className={cx('absolute left-3 top-3 z-10 flex max-w-[calc(100%-7.25rem)] items-center gap-2 rounded-[20px] p-1.5 pr-3 sm:left-5 sm:top-5 sm:max-w-[min(27rem,60%)] sm:gap-3 sm:p-2 sm:pr-4.5', float, low && 'hidden', panel && 'max-lg:hidden')}>
          <Image src={game.cover} alt="" width={62} height={46} className="h-10 w-11 shrink-0 rounded-[14px] object-cover sm:h-11.5 sm:w-15.5" />
          <p className="min-w-0 leading-tight" aria-live="polite">
            <span className="block font-display text-base font-semibold tracking-[-0.01em] sm:text-lg">{name}{second && <span className="sr-only"> with parts of {mixName(second).part}</span>}</span>
            <span className="block text-[12.5px] text-ink-2 sm:text-sm">{picked && typed ? previewLine(template, there) : 'It changes with what you say.'}</span>
          </p>
        </div>
        <div className={cx('absolute right-3 top-3 z-10 flex flex-col items-end gap-2 sm:right-5 sm:top-5', low && 'hidden', panel && 'hidden')}>
          {tryIt && <button type="button" onClick={() => setTrying(true)} className={cx(chip, 'h-13! rounded-[20px]! gap-1! pl-2.5! pr-3.5! sm:hidden')}>{tryIt}</button>}
          <MotionButton short className="bg-surface! shadow-float dark:bg-surface!" />
        </div>

        <div className={cx('absolute z-20 transition-[left,right] duration-500 ease-soft max-sm:inset-x-0 max-sm:bottom-0 sm:bottom-5', panel ? 'max-lg:hidden sm:left-5 lg:right-[500px]' : 'sm:left-[max(1.25rem,calc(50%-450px))] sm:right-[max(1.25rem,calc(50%-450px))]')}>
          {machine && (
            <section aria-label="Surprise me" className={cx('mx-2.5 mb-2.5 grid gap-1.5 rounded-[28px] p-2 sm:mx-0 sm:grid-cols-3 sm:gap-2 sm:p-2.5', float, low && 'hidden')}>
              {PARTS.map(([key, label]) => {
                const held = machine.held[key] !== undefined
                return (
                  <button key={key} type="button" aria-pressed={held} onClick={() => setMachine((m) => m && { ...m, held: held ? Object.fromEntries(Object.entries(m.held).filter(([k]) => k !== key)) : { ...m.held, [key]: m.idea[key] } })}
                    className={cx('flex min-h-12 items-center gap-2 rounded-[20px] py-1.5 pl-4 pr-3 text-left transition sm:min-h-21 sm:items-start sm:rounded-[22px] sm:py-3', held ? 'bg-ink text-bg' : 'bg-sunken hover:bg-line dark:bg-line/60 dark:hover:bg-line')}>
                    <span className="min-w-0 flex-1 max-sm:flex max-sm:items-baseline max-sm:gap-2">
                      <span className={cx('block shrink-0 text-sm max-sm:w-11', !held && 'text-ink-2')}>{label}<span className="sr-only">{held ? ', held:' : ':'}</span></span>
                      <span key={machine.idea[key]} className="block animate-swap font-display text-[17px] font-semibold leading-tight tracking-[-0.01em] [overflow-wrap:anywhere] sm:text-[19px]">{upper(machine.idea[key])}</span>
                    </span>
                    <LockIcon shut={held} />
                  </button>
                )
              })}
              <div className="flex items-center gap-1.5 max-sm:[&>button]:flex-1 sm:col-span-full sm:gap-2">
                <p className="mr-auto px-2 text-sm text-ink-2 max-sm:hidden">Tap a part to hold it. Again changes the others.</p>
                <Button tone="ink" onClick={again} aria-disabled={Object.keys(machine.held).length === 3} className="aria-disabled:opacity-45">Again</Button>
                <Button onClick={() => { setMachine(null); setTold('The idea is your text now.'); requestAnimationFrame(() => next.current?.focus({ preventScroll: true })) }}>Keep it</Button>
                {machine.was && <Button onClick={() => { put(machine.was); setMachine(null); requestAnimationFrame(() => back.current?.focus({ preventScroll: true })) }}>My text</Button>}
              </div>
              <p className="px-2 pb-0.5 text-[13px] text-ink-2 sm:hidden">Tap a part to hold it.</p>
            </section>
          )}

          {!(low && panel) && (canUndo || twists.length > 0 || !text.trim()) && (
            <div ref={row} role="group" aria-label={text.trim() ? 'Change the idea' : 'Or start from'} className={cx('swipe mb-1 scroll-px-3 gap-2 px-3 py-1.5 sm:mb-2 sm:h-14 sm:flex-wrap sm:gap-y-6 sm:overflow-hidden sm:px-0', machine && 'max-sm:hidden', low && !canUndo && 'max-sm:hidden')}>
              {canUndo && <button ref={back} type="button" onClick={undo} className={cx(chip, 'text-ink-2')}><UndoIcon />Undo</button>}
              {!machine && (typed ? many : !text.trim()) && <button type="button" onClick={() => { setTurn((n) => n + 1); row.current?.scrollTo({ left: 0 }) }} aria-label={typed ? 'Other changes' : 'Other ideas'} className={cx(chip, 'w-11 justify-center px-0! text-ink-2')}><AgainIcon className="size-5" /></button>}
              {!machine && (text.trim()
                ? twists.map((t) => <button key={t.id} type="button" onClick={() => twist(t.sentence)} className={chip}>{t.label}</button>)
                : ideas.map((i) => <button key={i.label} type="button" onClick={() => put(i.prompt)} className={chip}>{i.label}</button>))}
            </div>
          )}

          <div ref={bar} className={cx('max-sm:rounded-t-[28px] max-sm:p-3 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:rounded-[30px] sm:p-2', float, error && 'outline-2 outline-down outline-solid')}>
            <div className="mx-1.5 mb-1 mt-1 sm:mx-3.5 sm:mt-2">
              <MarkedText value={text} marks={lost ? NONE : lit} box={box} aria-label="What is the game?" aria-invalid={error ? true : undefined} aria-describedby="stage-heard" enterKeyHint="enter" autoCapitalize="sentences"
                placeholder="What is the game? One sentence is enough." onChange={(e) => type(e.target.value)} onBlur={onDone}
                onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z' && ours.current === text && canUndo) { e.preventDefault(); undo() } }} />
              <div id="stage-heard" className="mt-0.5 text-[13px] leading-snug text-ink-2 sm:text-sm">
                {error && <p role="alert" className="font-medium text-down">{error}</p>}
                {!error && typed && !lost && (lit.length > 0 || unseen.length > 0) && (
                  <p>{lit.length > 0 && <><span className="max-sm:hidden">The yellow words change the preview. The AI builds the rest.</span><span className="sm:hidden">Yellow words change the preview.</span> </>}
                    {unseen.length > 0 && <span className="[overflow-wrap:anywhere]">Not in the preview: {list(unseen.length > 3 ? [...unseen.slice(0, 3), 'more'] : unseen)}.</span>}</p>
                )}
                {rest ? <p role="status" className="font-medium text-ink [overflow-wrap:anywhere]">The AI reads the first {MAX_PROMPT.toLocaleString('en-US')} characters. This part does not count: “{rest.length > 90 ? `${rest.slice(0, 80).trimEnd()}...` : rest}”</p>
                  : used.length >= MAX_PROMPT * 0.85 && <p className="tabular-nums">{used.length.toLocaleString('en-US')} of {MAX_PROMPT.toLocaleString('en-US')} characters</p>}
                {notes}
              </div>
            </div>
            <div className="mt-2 flex items-center gap-1.5 sm:gap-2">
              <Button onClick={surprise} aria-expanded={!!machine} className="h-12.5! rounded-[20px]! sm:h-13! sm:rounded-[22px]!"><DiceIcon />Surprise me</Button>
              {tryIt && <Button onClick={() => setTrying(true)} className="ml-auto h-13! rounded-[22px]! max-sm:hidden">{tryIt}</Button>}
              <Button ref={next} tone={typed ? 'coin' : 'quiet'} onClick={onNext} className={cx('h-12.5! rounded-[20px]! px-6! sm:h-13! sm:rounded-[22px]!', !tryIt ? 'ml-auto' : 'max-sm:ml-auto', !typed && 'text-ink-3!', panel && 'lg:hidden')}>Next</Button>
            </div>
          </div>
        </div>
        {children}
        <p role="status" className="sr-only">{told}</p>
        <span aria-busy={busy} className="hidden" />
      </section>
      {picked && <TryDraft open={trying} kind={template} name={game.name} form={form} look={asked(text, look, form)} without={plan?.without ?? []} onClose={() => setTrying(false)} onNext={() => { setTrying(false); onNext() }} />}
    </div>
  )
}

/** What the game is told when somebody tries it: what they set in the rules, then what the text says. Without either it keeps its own light. */
function asked(text: string, look: { template: TemplateId; time: 'day' | 'dusk' | 'night'; weather: 'clear' | 'snow' | 'rain' | 'fog' }, form: Pick<Form, 'settings'>) {
  const said = marks(text, look.template), has = (kind: 'time' | 'weather') => said.some((m) => m.kind === kind), own = form.settings.look
  return { ...(has('time') && { time: look.time }), ...(has('weather') && { weather: look.weather }), ...own }
}
