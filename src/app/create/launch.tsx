'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { playLink, PlayFullScreen, useCopy } from '@/components/game/bits'
import { Button, ButtonLink, CoinMark, cx, Sheet, Spinner, useToast } from '@/components/ui'
import { useWallet, WalletCancelled } from '@/components/wallet'
import { api, ApiFailure, errorText, gamePath } from '@/lib/client'
import type { Signable } from '@/lib/types'
import { clearSaved, type Ready } from './form'

type Step = 'signin' | 'prepare' | 'sign' | 'confirm' | 'done'
const STEPS: { id: Step; title: string; text: string }[] = [
  { id: 'signin', title: 'Log in with your wallet', text: 'Signing a message is free and moves nothing.' },
  { id: 'prepare', title: 'Prepare the coin', text: 'Coinop builds the one transaction you will sign.' },
  { id: 'sign', title: 'Sign the launch', text: 'Check the cost in your wallet, then approve.' },
  { id: 'confirm', title: 'Wait for the network', text: 'Your coin and the first version of the game go live together.' },
]

/** A launch that was signed. Kept until the server confirms it, so a closed tab never loses a coin. */
interface Pending { gameId: string; mint: string; name: string; signature: string }
const PENDING = 'coinop:pending-launch'

function readPending(): Pending | null {
  try {
    const p = JSON.parse(localStorage.getItem(PENDING) ?? 'null') as (Partial<Pending> & { slug?: string }) | null
    // A launch from before pages had the address of the coin only knows the short name, which the server still understands.
    const mint = p?.mint ?? p?.slug
    return p?.gameId && p.signature && mint ? { gameId: p.gameId, signature: p.signature, mint, name: p.name ?? '' } : null
  } catch {
    return null
  }
}
const writePending = (p: Pending | null) => {
  try {
    if (p) localStorage.setItem(PENDING, JSON.stringify(p))
    else localStorage.removeItem(PENDING)
  } catch { /* the server also finishes signed launches by itself */ }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** `code` is the server's reason, so the page can point at the field behind it. */
type LaunchState = { step: Step; error: string | null; code?: string; pending: Pending | null; live?: { mint: string; name: string } } | null

export function useLaunch(onDone: () => void) {
  const { signIn, send, isDemo } = useWallet()
  const toast = useToast()
  const [state, setState] = useState<LaunchState>(null)
  const [unfinished, setUnfinished] = useState<Pending | null>(null)
  const running = useRef(false)

  useEffect(() => setUnfinished(readPending()), [])

  const confirm = useCallback(async (p: Pending) => {
    setState({ step: 'confirm', error: null, pending: p })
    // Only a dropped connection or a busy server is worth repeating. The server ignores repeats of a finished launch.
    for (let attempt = 0; ; attempt++) {
      try {
        const { mint } = await api<{ mint: string }>('/api/launch/confirm', { body: { gameId: p.gameId, signature: p.signature } })
        writePending(null)
        setUnfinished(null)
        clearSaved()
        onDone()
        setState({ step: 'done', error: null, pending: null, live: { mint, name: p.name } })
        return
      } catch (e) {
        const again = e instanceof ApiFailure && (e.status === 0 || e.status === 429 || e.status >= 502)
        if (!again || attempt >= 5) throw e
        await wait(1500 * (attempt + 1))
      }
    }
  }, [onDone])

  const guard = useCallback(async (work: () => Promise<void>) => {
    if (running.current) return
    running.current = true
    try {
      await work()
    } catch (e) {
      setState((s) => ({
        step: s?.step ?? 'signin', pending: s?.pending ?? null,
        code: e instanceof ApiFailure ? e.code : undefined,
        error: e instanceof WalletCancelled ? (s?.step === 'sign' ? 'You declined in your wallet. Nothing was launched and nothing was spent.' : 'You did not log in, so nothing was launched. Your draft is saved.') : errorText(e),
      }))
    } finally {
      running.current = false
    }
  }, [])

  /** `ready` is asked for last, so an answer from the planner that is still on its way gets in. */
  const launch = useCallback((ready: () => Promise<Ready>) => guard(async () => {
    setState({ step: 'signin', error: null, pending: null })
    await signIn()
    setState({ step: 'prepare', error: null, pending: null })
    const { draft, firstBuy } = await ready()
    const prepared = await api<{ gameId: string; mint: string; signable: Signable }>('/api/launch/prepare', { body: { draft, firstBuy: String(firstBuy) } })
    setState({ step: 'sign', error: null, pending: null })
    const signature = await send(prepared.signable)
    const p: Pending = { gameId: prepared.gameId, mint: prepared.mint, name: draft.name, signature }
    writePending(p)
    setUnfinished(p)
    await confirm(p)
  }), [confirm, guard, send, signIn])

  const checkAgain = useCallback((p: Pending) => guard(async () => {
    setState({ step: 'confirm', error: null, pending: p })
    await signIn()
    await confirm(p)
  }), [confirm, guard, signIn])

  /** Asks first. A coin that did launch is opened, and only one the server says never happened is dropped. */
  const forget = useCallback((p: Pending) => guard(async () => {
    setState({ step: 'confirm', error: null, pending: p })
    await signIn()
    try {
      await confirm(p)
      return
    } catch (e) {
      if (!(e instanceof ApiFailure)) throw e
      if (e.status === 403) {
        // Signed with another wallet, so only the public page can tell. It exists once the coin does.
        const live = await api(`/api/games/${p.mint}`).then(() => true, (x: unknown) => { if (x instanceof ApiFailure && x.status === 404) return false; throw x })
        if (!live) throw e
      } else if (e.status !== 404 && e.status !== 409) throw new Error(`${e.message} This launch is kept until we know.`)
      writePending(null)
      setUnfinished(null)
      setState(null)
      toast(e.status === 403 ? `${p.name} did launch, with your other wallet. You can start a new one.` : 'That launch never went through, so no coin was made. You can launch again.', 'good')
    }
  }), [confirm, guard, signIn, toast])

  return { state, launch, checkAgain, forget, close: () => setState(null), unfinished, isDemo, busy: state !== null && !state.error }
}

/** `onFix` is set when the reason sits in a field of the form. */
export function LaunchSheet({ state, name, isDemo, onClose, onRetry, onCheck, onForget, onFix, fix = 'Go to that field' }: { fix?: string; state: LaunchState; name: string; isDemo: boolean; onClose: () => void; onRetry: () => void; onCheck: (p: Pending) => void; onForget: (p: Pending) => void; onFix?: () => void }) {
  const router = useRouter()
  const [hidden, setHidden] = useState(false)
  const live = state?.live
  const busy = state !== null && !state.error && !live
  // A launch that finished behind a closed panel brings the panel back.
  useEffect(() => { if (state === null || state.step === 'signin' || live) setHidden(false) }, [state, live])
  const at = STEPS.findIndex((s) => s.id === state?.step)
  const close = () => {
    // The draft on the page behind is spent. Nobody may end up there and launch it a second time.
    if (live) router.push(gamePath(live.mint))
    // While a launch is running, closing only hides the panel. The button on the page brings it back.
    else if (busy) setHidden(true)
    else onClose()
  }

  return (
    <Sheet open={state !== null && !hidden} onClose={close} title={live ? `${live.name} is live` : state?.error ? 'The launch stopped' : `Launching ${name}`}>
      {live ? <Finished {...live} /> : state && (
        <>
          <ol aria-live="polite" className="space-y-1">
            {STEPS.map((s, i) => {
              const now = i === at
              const done = i < at
              return (
                <li key={s.id} className={cx('flex gap-4 rounded-[20px] py-2.5', !now && !done && 'opacity-55')}>
                  <span className="grid size-7 shrink-0 place-items-center">
                    {done ? <CoinMark className="size-6" />
                      : now && state.error ? <span className="size-3 rounded-full bg-down" />
                      : now ? <Spinner className="size-5" />
                      : <span className="size-3 rounded-full bg-line" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-semibold">{s.title}{done && <span className="sr-only">, done</span>}</span>
                    {now && !state.error && <span className="block text-sm text-ink-2">{isDemo && s.id === 'sign' ? 'The demo wallet signs by itself.' : s.text}</span>}
                    {now && state.error && <span role="alert" className="block text-[15px] text-down">{state.error}</span>}
                  </span>
                </li>
              )
            })}
          </ol>
          {state.error && (state.pending ? (
            <div className="mt-5 space-y-2">
              <p className="pb-2 text-sm text-ink-2">You already signed this launch, so do not launch again until you know. Checking twice never costs anything.</p>
              <Button tone="ink" className="w-full" onClick={() => onCheck(state.pending!)}>Check again</Button>
              <Button tone="ghost" className="w-full" onClick={() => onForget(state.pending!)}>Forget this launch</Button>
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-2 gap-2">
              <Button onClick={onFix ? onRetry : onClose}>{onFix ? 'Try again' : 'Back to the draft'}</Button>
              <Button tone="ink" onClick={onFix ?? onRetry}>{onFix ? fix : 'Try again'}</Button>
            </div>
          ))}
        </>
      )}
    </Sheet>
  )
}

/** The end of a launch: into the game, to its page, or pass the link on. */
function Finished({ mint, name }: { mint: string; name: string }) {
  const copy = useCopy()
  const [copied, setCopied] = useState(false)
  const top = useRef<HTMLParagraphElement>(null)
  // The steps this replaces were being read out. Going on from here needs no searching.
  useEffect(() => top.current?.focus(), [])
  const link = playLink(mint)
  return (
    <>
      <p ref={top} tabIndex={-1} className="text-ink-2 outline-none">Your coin is trading. Play the first version of {name} now, or pass the link on.</p>
      <div className="mt-6 grid gap-2">
        <PlayFullScreen mint={mint}>Play it full screen</PlayFullScreen>
        <ButtonLink href={gamePath(mint)} size="lg">Open the game page</ButtonLink>
        <ButtonLink href={`${gamePath(mint)}/studio`} tone="ghost" size="lg">Open your studio</ButtonLink>
      </div>
      <div className="mt-6 flex items-center gap-2 rounded-control bg-sunken py-1.5 pl-4 pr-1.5 dark:bg-line/50">
        <span className="min-w-0 flex-1 select-all truncate text-[15px] text-ink-2">{link.replace(/^https?:\/\//, '')}</span>
        <Button size="sm" className="h-10! bg-surface! hover:bg-line!" onClick={() => void copy(link).then(setCopied)}>{copied ? 'Copied' : 'Copy play link'}</Button>
        <span role="status" className="sr-only">{copied && 'Play link copied'}</span>
      </div>
    </>
  )
}
