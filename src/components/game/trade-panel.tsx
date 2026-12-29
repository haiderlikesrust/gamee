'use client'

import { useEffect, useId, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react'
import { Button, Card, cx, Tabs, useToast } from '@/components/ui'
import { useWallet } from '@/components/wallet'
import { api, ApiFailure, coins, errorText, parseUnits, sol, usd, useConfig } from '@/lib/client'
import { feeShares, percentOf } from '@/lib/prizes'
import { COIN_DECIMALS, QUOTE_DECIMALS, type GameDetail, type PlayerState, type QuoteView, type Signable } from '@/lib/types'
import { CoinLogo } from './bits'
import { waysOf } from './earn'
import { SlidersIcon } from './icons'
import { goalsOf } from './prices'
import { cleanAmount, fromUnits } from './units'
import { useProblem, useSettle, type PlayerAccount } from './use-player'

type Side = 'buy' | 'sell'
type Step = null | 'preparing' | 'wallet' | 'confirming'

/** Kept back from "Max" so the wallet can still pay network fees and open a token account. */
const SOL_RESERVE = 10_000_000n
const BUY_PRESETS = ['0.1', '0.5', '1']
const SELL_PRESETS = [25n, 50n, 100n]
const SLIPPAGE = [50, 100, 300, 500]
const COIN_UNIT = 10n ** BigInt(COIN_DECIMALS)
const WARN_IMPACT = 0.05
const HIGH_IMPACT = 0.15

export interface TradeHandle { fillFor: (wholeCoins: number) => Promise<void>; focus: () => void }

const quotePath = (mint: string, side: Side, amount: bigint, slippageBps: number) => `/api/games/${mint}/quote?side=${side}&amount=${amount}&slippageBps=${slippageBps}`
/** A share of the balance in round coins. All of it is exact, so no dust stays behind. */
const part = (balance: bigint, percent: bigint) => {
  const units = (balance * percent) / 100n
  return percent === 100n || units < COIN_UNIT ? units : units - (units % COIN_UNIT)
}
const percent = (x: number) => `${(x * 100).toLocaleString('en-US', { maximumFractionDigits: x < 0.01 ? 2 : 1 })}%`

/** A quote for what is typed, asked for after a short pause and kept fresh while the tab is visible. */
function useQuote(mint: string, side: Side, amount: bigint | null, slippageBps: number) {
  const key = amount && amount > 0n ? quotePath(mint, side, amount, slippageBps) : null
  const [state, setState] = useState<{ key: string | null; quote?: QuoteView; error?: string }>({ key: null })
  useEffect(() => {
    if (!key) return
    const stop = new AbortController()
    const load = async () => {
      if (document.visibilityState === 'hidden') return
      try {
        const quote = await api<QuoteView>(key, { signal: stop.signal })
        setState({ key, quote })
      } catch (e) {
        if (!stop.signal.aborted) setState({ key, error: errorText(e) })
      }
    }
    const first = setTimeout(load, 250)
    const again = setInterval(load, 8000)
    return () => { stop.abort(); clearTimeout(first); clearInterval(again) }
  }, [key])
  return state.key === key ? { ...state, loading: false } : { quote: undefined, error: undefined, loading: key !== null }
}

export function TradePanel({ game, account, onDone, ref, className, bare, wanted, sellOnly }: {
  game: GameDetail
  account: PlayerAccount | null
  onDone: () => void
  ref?: Ref<TradeHandle>
  className?: string
  /** Inside a sheet there is already a surface. */
  bare?: boolean
  /** Starts with the price of this many coins. */
  wanted?: number
  /** Nobody can buy this coin here any more. */
  sellOnly?: boolean
}) {
  const wallet = useWallet()
  const toast = useToast()
  const problem = useProblem()
  const settle = useSettle()
  const { data: config } = useConfig()
  const [side, setSide] = useState<Side>(sellOnly ? 'sell' : 'buy')
  const [text, setText] = useState('')
  const [slippageBps, setSlippage] = useState(100)
  const [settings, setSettings] = useState(false)
  const [step, setStep] = useState<Step>(null)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()

  const buying = side === 'buy'
  const decimals = buying ? QUOTE_DECIMALS : COIN_DECIMALS
  const unit = buying ? 'SOL' : game.symbol
  const amount = parseUnits(text, decimals)
  /** The curve is full and the open market has not begun, so for a moment there is no price. */
  const moving = game.pool.place === 'moving'
  const { quote, error, loading } = useQuote(game.mint, side, moving ? null : amount, slippageBps)

  const signedIn = wallet.session !== null && account?.player.wallet === wallet.session
  const balance = signedIn && account ? BigInt(buying ? account.quoteBalance : account.coinBalance) : null
  const short = balance !== null && amount !== null && amount > balance
  const impact = quote?.priceImpact ?? 0

  const pick = (next: Side) => { setSide(next); setText('') }

  // The quote API takes the amount paid in, so walk towards the wanted amount out.
  const fillFor = async (wholeCoins: number) => {
    setSide('buy')
    const want = BigInt(Math.ceil(wholeCoins)) * COIN_UNIT
    const fee = game.fees.totalBps / 10_000
    let pay = BigInt(Math.max(1000, Math.ceil((wholeCoins * game.pool.priceQuote * 1e9) / (1 - fee))))
    // Round up at the 4th decimal so the typed amount still reaches the goal.
    const show = () => setText(fromUnits((pay / 100_000n + 1n) * 100_000n, QUOTE_DECIMALS))
    // The estimate is there at once, and the exact amount a moment later.
    show()
    input.current?.focus()
    try {
      for (let i = 0; i < 5; i++) {
        const q = await api<QuoteView>(quotePath(game.mint, 'buy', pay, slippageBps))
        const out = BigInt(q.minOut)
        if (out >= want) break
        pay = out > 0n ? (pay * want * 1005n) / (out * 1000n) + 1n : pay * 2n
      }
    } catch (e) {
      toast(errorText(e), 'bad')
      return
    }
    show()
  }
  const newest = useRef(fillFor)
  useEffect(() => { newest.current = fillFor })
  useImperativeHandle(ref, () => ({ focus: () => input.current?.focus(), fillFor: (n) => newest.current(n) }), [])
  useEffect(() => { if (wanted) void newest.current(wanted) }, [wanted])

  const submit = async () => {
    if (step) return
    if (!wallet.address) {
      // Connecting is its own step. Buying needs a second, deliberate press.
      await wallet.signIn().then(onDone, problem)
      return
    }
    if (!amount) return
    setStep('preparing')
    try {
      await wallet.signIn()
      const { signable, quote: q } = await api<{ signable: Signable; quote: QuoteView }>(`/api/games/${game.mint}/swap`, { body: { side, amount: amount.toString(), slippageBps } })
      setStep('wallet')
      await settle(signable, () => setStep('confirming'))
      toast(buying ? `Bought about ${coins(q.amountOut)} ${game.symbol}` : `Sold ${coins(amount)} ${game.symbol} for about ${sol(q.amountOut)} SOL`, 'good')
      setText('')
      onDone()
    } catch (e) {
      if (e instanceof ApiFailure && e.status === 401) toast('Your sign-in ran out. Press the button again to sign in.', 'bad')
      else problem(e)
    } finally {
      setStep(null)
    }
  }

  const max = () => {
    if (balance === null) return
    const spend = buying ? (balance > SOL_RESERVE ? balance - SOL_RESERVE : 0n) : balance
    setText(fromUnits(spend, decimals, buying ? 4 : decimals))
  }

  const label =
    moving ? 'Moving, one moment'
      : step === 'preparing' ? 'Preparing'
      : step === 'confirming' || (step && wallet.isDemo) ? 'Confirming'
      : step === 'wallet' ? 'Approve in your wallet'
      : !wallet.address ? `Connect to ${side}`
      : !amount ? 'Enter an amount'
      : short ? `Not enough ${unit}`
      : buying && impact >= HIGH_IMPACT ? 'Buy anyway'
      : buying ? `Buy ${game.symbol}` : `Sell ${game.symbol}`

  const s = feeShares(game.fees, config, game.prizes.open)
  const feeSplit = `pump.fun takes ${percentOf(s.total)} of each trade. Ploot adds no fee of its own. ${game.origin === 'registered' ? `${percentOf(s.game)} goes to the wallet that launched this coin.`
    : game.prizes.open ? `${percentOf(s.treasury)} goes to the treasury of this game and ${percentOf(s.build)} pays the AI that builds it.` : `${percentOf(s.game)} pays the AI that builds this game.`}`
  // Not in a sheet: there the panel would change its height while somebody types. And not when the place above it already says what can be earned here.
  const goals = buying && !text && !bare && waysOf(game).length === 0 ? goalsOf(game, account?.player ?? null) : []
  const Shell = bare ? 'div' : Card
  const inputDollars = amount && buying && config ? usd((Number(amount) / 1e9) * config.solUsd) : null

  return (
    <Shell className={cx('flex flex-col', className)}>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">{sellOnly ? <h2 className="text-xl">Sell {game.symbol}</h2> : <Tabs label="Buy or sell" value={side} onChange={pick} options={[{ id: 'buy', label: 'Buy' }, { id: 'sell', label: 'Sell' }]} />}</div>
        <button type="button" aria-label="Price protection settings" aria-expanded={settings} onClick={() => setSettings(!settings)}
          className={cx('grid size-11 shrink-0 place-items-center rounded-control transition hover:bg-sunken dark:hover:bg-line/60', settings ? 'bg-sunken text-ink dark:bg-line/60' : 'text-ink-2')}>
          <SlidersIcon />
        </button>
      </div>

      {settings && (
        <fieldset className="mt-4">
          <legend className="text-sm font-semibold">Cancel if the price moves more than</legend>
          <div className="mt-2 grid grid-cols-4 gap-2">
            {SLIPPAGE.map((bps) => (
              <label key={bps} className={cx('num grid h-10 cursor-pointer place-items-center rounded-xl text-sm font-semibold transition has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink', bps === slippageBps ? 'bg-ink text-bg' : 'bg-sunken text-ink-2 hover:text-ink dark:bg-line/50')}>
                <input type="radio" name="slippage" className="sr-only" checked={bps === slippageBps} onChange={() => setSlippage(bps)} />
                {bps / 100}%
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <form className="mt-4 flex flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <div className="rounded-[20px] bg-sunken px-4 pb-3 pt-3.5 transition has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-ink dark:bg-line/50">
          <label htmlFor={id} className="flex justify-between text-[13px] text-ink-2">
            <span>{buying ? 'You pay' : 'You sell'}</span>
            {balance !== null && <span className="num">You have {buying ? sol(balance) : coins(balance)}</span>}
          </label>
          <div className="mt-0.5 flex items-baseline gap-2">
            <input ref={input} id={id} inputMode="decimal" autoComplete="off" placeholder="0" value={text} aria-describedby={`${id}-note`}
              onChange={(e) => setText(cleanAmount(e.target.value, decimals))}
              className={cx('num h-12 w-full min-w-0 bg-transparent font-display font-semibold outline-none', text.length > 13 ? 'text-xl' : text.length > 9 ? 'text-[26px]' : 'text-[34px]')} />
            <span className="flex shrink-0 items-center gap-1.5 self-center font-semibold text-ink-2">{!buying && !sellOnly && <CoinLogo src={game.logo} size={24} />}{unit}</span>
          </div>
          <div className="num h-5 text-[13px] text-ink-2">{inputDollars && `About ${inputDollars}`}</div>
        </div>

        <div className="mt-2 grid grid-cols-4 gap-2">
          {buying
            ? BUY_PRESETS.map((p) => <Preset key={p} on={text === p} onClick={() => setText(p)}>{p}</Preset>)
            : SELL_PRESETS.map((p) => (
              <Preset key={String(p)} disabled={!balance} on={!!balance && amount === part(balance, p)} onClick={() => balance && setText(fromUnits(part(balance, p), decimals))}>
                {p === 100n ? 'All' : `${p}%`}
              </Preset>
            ))}
          {buying
            ? <Preset disabled={!balance || balance <= SOL_RESERVE} onClick={max}>Max</Preset>
            : <Preset disabled={!text} onClick={() => setText('')}>Clear</Preset>}
        </div>

        <div id={`${id}-note`} aria-live="polite" className={cx('mt-4 text-[15px] transition-opacity', goals.length === 0 && (bare ? 'min-h-[154px]' : 'min-h-[147px]'), loading && 'opacity-50')}>
          {moving ? <p className="text-ink-2">The coin is moving to its open market. This usually takes a moment, and nobody can trade until it is done.</p>
            : error ? <p className="text-down">{error}</p>
            : quote ? (
              <dl className="space-y-1.5">
                <Row strong label="You get about" value={buying ? <><CoinLogo src={game.logo} size={24} className="mr-2 inline-block align-[-5px]" />{coins(quote.amountOut)} {game.symbol}</> : `${sol(quote.amountOut)} SOL`} />
                <Row label="At least" value={buying ? coins(quote.minOut) : `${sol(quote.minOut)} SOL`} />
                <Row label={`pump.fun fee, ${percentOf(quote.fees.totalBps)}`} value={`${sol(quote.feeQuote)} SOL`} />
                <Row label="Price impact" value={percent(impact)} bad={impact >= WARN_IMPACT} />
                <Row label="Fee of Ploot" value="None" />
              </dl>
            )
            : loading ? <p className="text-ink-2">Getting a price</p>
            : <p className="text-ink-2">{buying ? feeSplit : sellOnly ? '' : 'Selling below a tier removes its perks right away. Items you bought stay yours.'}</p>}
        </div>

        {goals.length > 0 && (
          <div className="mb-5 mt-auto pt-5">
            <h2 className="text-[15px]">What {game.symbol} gets you here</h2>
            <ul className="mt-1.5 divide-y divide-line">
              {goals.map((g) => (
                <li key={g.name}>
                  <button type="button" onClick={() => void fillFor(Number((g.coins + COIN_UNIT - 1n) / COIN_UNIT))} aria-label={`${g.name}, ${g.what.replace(/\.$/, '')}. Fill in the price of ${coins(g.coins)} ${game.symbol}`}
                    className="-mx-2 flex min-h-12 w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-xl px-2 py-1.5 text-left transition hover:bg-sunken dark:hover:bg-line/60">
                    <span className="min-w-0"><span className="block truncate font-semibold">{g.name}</span><span className="block truncate text-[13px] text-ink-2">{g.what}</span></span>
                    <span className="num shrink-0 text-right"><span className="block font-semibold">{coins(g.coins)}</span><span className="block text-[13px] text-ink-2">{usd((Number(g.coins) / Number(COIN_UNIT)) * game.pool.priceUsd)}</span></span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {quote?.fills && !error && <p className="num mb-3 text-[14px] text-ink-2">This buys the last coins on the curve. What is left of your SOL then buys at the price of the open market that comes next.</p>}
        {impact >= WARN_IMPACT && !error && (
          <p className="mb-3 rounded-2xl bg-down-soft px-4 py-3 text-[14px] text-down">
            This trade alone moves the price by {percent(impact)}. A smaller amount gets a better price.
          </p>
        )}

        <Button type="submit" size="lg" tone={buying ? 'coin' : 'ink'} busy={step !== null || wallet.connecting} className={cx('w-full', goals.length === 0 && 'mt-auto')}
          disabled={moving || (wallet.address !== null && (!amount || short || !!error))}>
          {label}
        </Button>
      </form>
    </Shell>
  )
}

function Preset({ on, className, ...rest }: React.ComponentProps<'button'> & { on?: boolean }) {
  return (
    <button type="button" aria-pressed={on}
      className={cx('num h-10 rounded-xl text-sm font-semibold transition disabled:opacity-45', on ? 'bg-ink text-bg' : 'bg-sunken text-ink-2 hover:text-ink dark:bg-line/50', className)} {...rest} />
  )
}

function Row({ label, value, strong, bad }: { label: string; value: ReactNode; strong?: boolean; bad?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className={bad ? 'text-down' : 'text-ink-2'}>{label}</dt>
      <dd className={cx('num text-right', strong ? 'font-display text-lg font-semibold' : bad ? 'font-semibold text-down' : 'text-ink')}>{value}</dd>
    </div>
  )
}
