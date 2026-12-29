'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type ReactNode } from 'react'
import { LogoField } from '@/app/create/logo'
import { CopyAddress } from '@/components/game/bits'
import { GoldTag, OWN_COIN } from '@/components/gold'
import { Button, Field, Stat, useToast } from '@/components/ui'
import { useWallet } from '@/components/wallet'
import { api, errorText, gamePath, usd } from '@/lib/client'
import type { PlatformState } from '@/lib/server/platform'
import type { Looked } from '@/lib/server/register'
import { BRAND, type Place, type TemplateId } from '@/lib/types'

/** The games a coin can start from. */
export interface Start { id: TemplateId; name: string }
type Entered = Pick<Looked, 'description' | 'links'> & { logo: string }

const WHERE: Record<Place, string> = { curve: 'On the curve of pump.fun', moving: 'Moving to PumpSwap', pool: 'On PumpSwap' }
const URL_ = '/api/admin/platform'

/** Enters the coin that the owner launched by hand, gives it a game later, and takes the pin off again. Each of these is signed by the wallet. */
export function OwnCoinSection({ state: s, starts }: { state: PlatformState; starts: Start[] }) {
  const toast = useToast(), router = useRouter(), { signMessage } = useWallet()
  const [address, setAddress] = useState(''), [coin, setCoin] = useState<Looked | null>(null), [entered, setEntered] = useState<Entered>({ logo: '', description: '', links: {} })
  const [other, setOther] = useState(false), [sending, setSending] = useState<string | null>(null), [error, setError] = useState<string | null>(null)
  const [refreshing, start] = useTransition()
  const busy = (what: string) => sending === what || (refreshing && sending === null)

  const doing = async (what: string, fn: () => Promise<void>) => {
    setSending(what)
    setError(null)
    try { await fn() } catch (e) { setError(errorText(e)); toast(errorText(e), 'bad') } finally { setSending(null) }
  }
  const look = () => doing('look', async () => {
    setCoin(null)
    const { coin: c } = await api<{ coin: Looked }>(URL_, { body: { do: 'look', mint: address } })
    setCoin(c)
    setEntered({ logo: c.logo ?? '', description: c.description, links: c.links })
  })
  /** The wallet signs the message that the server wrote, and only then anything changes. */
  const sign = (body: { do: 'pin' | 'unpin' | 'game'; mint: string } & Record<string, unknown>, done: string) => doing(body.do, async () => {
    const { sign: ask } = await api<{ sign: { message: string; nonce: string } }>(URL_, { body })
    await api(URL_, { body: { ...body, nonce: ask.nonce, signature: await signMessage(ask.message) } })
    toast(done, 'good')
    setCoin(null)
    setAddress('')
    setOther(false)
    start(() => router.refresh())
  })
  const pin = (c: Looked) => sign({ do: 'pin', mint: c.mint, ...(!c.here && entered) }, `Done. ${c.name} is the coin of ${BRAND.name} now.`)
  const link = (kind: keyof Looked['links'], label: string) => (
    <Field label={label}>{({ className, ...p }) => <input {...p} className={`${className} h-11`} value={entered.links[kind] ?? ''} onChange={(e) => setEntered({ ...entered, links: { ...entered.links, [kind]: e.target.value } })} autoComplete="off" spellCheck={false} maxLength={200} />}</Field>
  )

  return (
    <section className="mt-10" aria-labelledby="own-coin">
      <h2 id="own-coin" className="text-2xl">{OWN_COIN}</h2>
      {s.is !== 'unset' && (
        <div className="mt-3 rounded-card bg-surface p-6 lg:p-8">
          {s.is === 'works' ? (
            <>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <Link href={gamePath(s.mint)} className="inline-flex min-h-10 items-center text-lg font-semibold underline-offset-4 hover:underline">{s.name}<span className="ml-2 font-normal text-ink-3">${s.symbol}</span></Link>
                <CopyAddress value={s.mint} label="Coin address" />
                <GoldTag />
              </div>
              <p className="mt-2 max-w-[80ch] text-[15px] text-ink-2">{s.hasGame ? 'It comes first in every list and has the gold look. ' : 'It has the gold look. It comes first on Explore and under Just launched. Under Live now it comes first as soon as it has a game. Until then its page shows the chart, trading and its address. '}{s.ours ? '' : 'The wallet that launched it is not in ADMIN_WALLETS, so signed in with an owner’s wallet you cannot change its page as its creator.'}</p>
              {s.origin === 'registered' && <Fees treasury={s.treasury} studio={s.hasGame ? `${gamePath(s.mint)}/studio` : undefined} />}
              {s.origin === 'registered' && !s.hasGame && <GameForm starts={starts} busy={busy('game')} onSend={(game) => void sign({ do: 'game', mint: s.mint, ...game }, `${s.name} has a game now.`)} />}
            </>
          ) : (
            <>
              <p className="num font-medium wrap-anywhere">{s.mint}</p>
              <p className="mt-2 text-[15px] text-down">No coin is pinned at the moment. {s.why}</p>
            </>
          )}
          <div className="mt-6 flex flex-wrap gap-3 border-t border-line pt-5">
            <Button busy={busy('unpin')} onClick={() => void sign({ do: 'unpin', mint: s.mint }, 'The pin is off.')}>Take the pin off</Button>
            {!other && <Button onClick={() => setOther(true)}>Choose another coin</Button>}
          </div>
          <p className="mt-3 text-[13px] text-ink-3">Taking the pin off changes nothing about the coin. Its page, its trading and its money stay.</p>
        </div>
      )}

      {(s.is === 'unset' || other) && (
        <div className="mt-3 rounded-card bg-surface p-6 lg:p-8">
          <p className="max-w-[80ch] text-[15px] text-ink-2">{s.is === 'unset' ? `None is chosen. Launch your coin on pump.fun with your own wallet and enter its address here. It then has a page with a chart and trading, has the gold look, and comes first on Explore and under Just launched. With a game it comes first in every list. A coin that was launched on ${BRAND.name} works too.` : `The new one takes the place of ${s.name}.`}</p>
          <form className="mt-5 grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); void look() }}>
            <Field label="Address of the coin">{({ className, ...p }) => <input {...p} className={`${className} h-11`} value={address} onChange={(e) => setAddress(e.target.value)} autoComplete="off" spellCheck={false} maxLength={400} required />}</Field>
            <Button type="submit" tone={coin ? 'quiet' : 'ink'} busy={busy('look')} disabled={!address.trim()}>Look up</Button>
          </form>
          {error && <p role="alert" className="mt-3 text-[15px] font-medium text-down">{error}</p>}
          {coin && (
            <div className="mt-7 border-t border-line pt-6">
              <h3 className="text-xl wrap-anywhere">{coin.name}<span className="ml-2 font-normal text-ink-3">${coin.symbol}</span></h3>
              <p className="num mt-1 text-[15px] text-ink-2 wrap-anywhere">{coin.mint}</p>
              <div className="mt-5 grid gap-x-6 gap-y-5 sm:grid-cols-3">
                <Stat label="Market cap" value={usd(coin.marketCapUsd)} />
                <Stat label="Price" value={usd(coin.priceUsd)} />
                <Stat label="Where it trades" value={<span className="text-base">{WHERE[coin.place]}</span>} />
              </div>
              <p className="mt-5 text-[15px] wrap-anywhere">{coin.here === 'launched' ? 'Launched by' : 'Its creator fees go to'} <span className="num">{coin.creator}</span>. {coin.ours ? 'That is a wallet from ADMIN_WALLETS.' : <strong className="text-down">That wallet is not in ADMIN_WALLETS. Is this really your coin?</strong>}</p>
              {coin.here ? <p className="mt-3 text-[15px] text-ink-2">It has a page here already, so only the pin is new.</p> : (
                <>
                  {coin.trouble && <p className="mt-4 text-[15px] text-down">{coin.trouble} Fill in below what is missing.</p>}
                  <div className="mt-6 flex flex-col gap-6 sm:flex-row sm:gap-8">
                    <LogoField logo={entered.logo} name={coin.name} onChange={(logo) => setEntered({ ...entered, logo })} />
                    <div className="grid min-w-0 flex-1 gap-4">
                      <Field label="Description">{({ className, ...p }) => <textarea {...p} className={`${className} py-3`} rows={3} value={entered.description} onChange={(e) => setEntered({ ...entered, description: e.target.value })} maxLength={500} />}</Field>
                      {link('x', 'X')}
                      {link('telegram', 'Telegram')}
                      {link('website', 'Website')}
                    </div>
                  </div>
                  <Fees treasury={coin.treasury} />
                </>
              )}
              <Button tone="ink" className="mt-6" busy={busy('pin')} disabled={coin.pinned || (!coin.here && !entered.logo)} onClick={() => void pin(coin)}>{coin.pinned ? 'It is the coin of the site already' : `Make it the coin of ${BRAND.name}`}</Button>
              <p className="mt-2 text-[13px] text-ink-3">Your wallet signs a message with the address of the coin. It is free and sends no transaction.</p>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

/** Said before he signs, because it is different from every coin that is launched here. */
function Fees({ treasury, studio }: { treasury: string; /** Of its game, once it has one. */ studio?: string }): ReactNode {
  return (
    <div className="mt-6 max-w-[80ch] rounded-[20px] bg-sunken px-5 py-4 text-[15px] dark:bg-line/40">
      <p className="font-semibold">Its creator fees go to your wallet, not to the game.</p>
      <p className="mt-1">The game’s treasury is <CopyAddress value={treasury} label="Treasury address" /> You can send SOL to it at any time. Or give it a share under creator rewards on pump.fun. That can be set only once and never changed again.</p>
      <p className="mt-1">{studio ? <>At the start nothing of it is set aside for building. Choose a share for building in <Link href={studio} className="font-semibold underline underline-offset-4">the studio</Link>, or the game stops growing when the starter money is used up.</> : 'Once it has a game, choose in the studio how much of it is set aside for building. At the start that is nothing.'}</p>
    </div>
  )
}

function GameForm({ starts, busy, onSend }: { starts: Start[]; busy: boolean; onSend: (game: { prompt: string; start?: TemplateId }) => void }) {
  const [prompt, setPrompt] = useState(''), [from, setFrom] = useState<TemplateId | ''>('')
  return (
    <form className="mt-6 max-w-[80ch] space-y-4 border-t border-line pt-6" onSubmit={(e) => { e.preventDefault(); onSend({ prompt, ...(from && { start: from }) }) }}>
      <h3 className="text-xl">Give it a game</h3>
      <Field label="What is the game like?" hint="There is something to play at once. The AI then builds from the starter money. After that it needs what you set aside for building, which is nothing until you choose a share in the studio. Prizes start when the AI has built the first version.">
        {({ className, ...p }) => <textarea {...p} className={`${className} py-3`} rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)} minLength={8} maxLength={2000} required />}
      </Field>
      <Field label="Start from">{({ className, ...p }) => <select {...p} className={`${className} h-11`} value={from} onChange={(e) => setFrom(e.target.value as TemplateId | '')}><option value="">What fits the description best</option>{starts.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>}</Field>
      <Button type="submit" tone="ink" busy={busy} disabled={prompt.trim().length < 8}>Give it this game</Button>
    </form>
  )
}
