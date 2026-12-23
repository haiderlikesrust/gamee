'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button, Sheet, Spinner } from '@/components/ui'
import { useWallet, WalletCancelled } from '@/components/wallet'
import { api, ApiFailure, coins, errorText } from '@/lib/client'
import { describeSplit } from '@/lib/rules'
import { COIN_DECIMALS, type GameDetail, type Item, type Signable } from '@/lib/types'
import { CoinLogo } from './bits'
import { lasts } from './shop'
import { SentButUnconfirmed, useSettle, type PlayerAccount } from './use-player'

/** price is in base units, after the tier discount. */
interface Offer { signable: Signable; price: string; at: number }

/** A prepared payment goes stale (its blockhash expires), so an old one is prepared again before signing. */
const FRESH_MS = 40_000
/** Clicks meant for the game must not land on "Pay" when the sheet pops up under the pointer. */
const ARM_MS = 700

const COIN = 10n ** BigInt(COIN_DECIMALS)

/**
 * Drawn by Coinop, never by the game. The game only says which item. The price
 * comes from the server and nothing is signed until the player presses Pay here.
 */
export function PurchaseSheet({ game, item, account, onClose, onTrade }: {
  game: GameDetail
  item: Item | null
  account: PlayerAccount | null
  onClose: (bought: boolean, reason?: string) => void
  onTrade: () => void
}) {
  return (
    <Sheet open={item !== null} onClose={() => onClose(false, 'Purchase cancelled.')} title={item ? `Buy ${item.name}?` : 'Buy'}>
      {item && <Offering key={item.id} game={game} item={item} account={account} onClose={onClose} onTrade={onTrade} />}
    </Sheet>
  )
}

function Offering({ game, item, account, onClose, onTrade }: { game: GameDetail; item: Item; account: PlayerAccount | null; onClose: (bought: boolean, reason?: string) => void; onTrade: () => void }) {
  const wallet = useWallet()
  const settle = useSettle()
  const [offer, setOffer] = useState<Offer | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [poor, setPoor] = useState(false)
  const [sent, setSent] = useState(false)
  const [step, setStep] = useState<null | 'wallet' | 'confirming'>(null)
  const [armed, setArmed] = useState(false)
  const [tries, setTries] = useState(0)
  /** The browser still remembers the wallet but the server's sign-in ran out. */
  const [expired, setExpired] = useState(false)
  const session = expired ? null : wallet.session

  const prepare = useCallback(async () => {
    const o = await api<Omit<Offer, 'at'>>(`/api/games/${game.mint}/purchase`, { body: { itemId: item.id } })
    const next = { ...o, at: Date.now() }
    setOffer(next)
    return next
  }, [game.mint, item.id])

  useEffect(() => {
    if (!session) return
    let gone = false
    setError(null)
    setPoor(false)
    prepare().catch((e: unknown) => {
      if (gone) return
      if (e instanceof ApiFailure && e.status === 401) return setExpired(true)
      setPoor(e instanceof ApiFailure && e.code === 'not_enough')
      setError(errorText(e))
    })
    return () => { gone = true }
  }, [session, prepare, tries])

  useEffect(() => {
    if (!offer) return
    const t = setTimeout(() => setArmed(true), ARM_MS)
    return () => clearTimeout(t)
  }, [offer])

  const pay = async () => {
    if (!offer) return
    setError(null)
    setStep('wallet')
    try {
      let o = offer
      if (Date.now() - o.at > FRESH_MS) {
        o = await prepare()
        if (o.price !== offer.price) {
          setError('The price changed while this was open. Check it and press Pay again.')
          return
        }
      }
      if (document.fullscreenElement && !wallet.isDemo) await document.exitFullscreen()
      await settle(o.signable, () => setStep('confirming'))
      onClose(true)
    } catch (e) {
      if (!(e instanceof WalletCancelled)) setError(errorText(e))
      if (e instanceof SentButUnconfirmed) setSent(true)
      // Each prepared payment can be used once, so get a new one for the next try.
      else prepare().catch(() => setOffer(null))
    } finally {
      setStep(null)
    }
  }

  const price = offer?.price ?? null
  const listPrice = BigInt(item.price) * COIN

  return (
    <div>
      {item.description && <p className="text-ink-2">{item.description}</p>}
      <p className="num mt-1 text-[15px] font-medium">{lasts(item, session ? account?.player.inventory[item.id] ?? 0 : 0)}</p>
      {!session ? (
        <>
          <p className="mt-4 text-[15px]">{expired ? `Your sign-in ran out. Sign in again to buy this.` : `Connect a wallet that holds ${game.symbol} to buy this.`}</p>
          {error && <p role="alert" className="mt-3 text-[15px] text-down">{error}</p>}
          {/* Its own key, or it would fade over from the yellow Pay button. */}
          <Button key="sign-in" tone="ink" size="lg" className="mt-6 w-full" busy={wallet.connecting}
            onClick={() => { setError(null); wallet.signIn().then(() => setExpired(false), (e: unknown) => { if (!(e instanceof WalletCancelled)) setError(errorText(e)) }) }}>
            {expired ? 'Sign in' : 'Connect wallet'}
          </Button>
        </>
      ) : (
        <>
          <div className="mt-5 flex min-h-[76px] items-center gap-4 rounded-[20px] bg-sunken px-5 py-4 dark:bg-line/50">
            {price === null ? (error ? <p role="alert" className="text-[15px] text-down">{error}</p> : <><Spinner /><span className="text-ink-2">Getting the price</span></>) : (
              <>
                <CoinLogo src={game.logo} size={40} />
                <div className="min-w-0">
                  <div className="num font-display text-2xl font-semibold leading-tight">{coins(price)} {game.symbol}</div>
                  <div className="num text-[13px] text-ink-2">
                    {BigInt(price) < listPrice && `${account?.player.tier.name ?? 'Tier'} price, normally ${coins(item.price)}. `}
                    {account && `You hold ${coins(account.player.balance)}.`}
                  </div>
                </div>
              </>
            )}
          </div>
          {price !== null && error && <p role="alert" className="mt-3 text-[15px] text-down [overflow-wrap:anywhere]">{error}</p>}
          {price === null && error && !poor && !sent ? (
            <Button tone="ink" size="lg" className="mt-6 w-full" onClick={() => setTries((n) => n + 1)}>Try again</Button>
          ) : poor ? (
            <Button tone="ink" size="lg" className="mt-6 w-full" onClick={onTrade}>Get {game.symbol}</Button>
          ) : (
            <Button tone="coin" size="lg" className="mt-6 w-full" busy={step !== null} disabled={price === null || !armed || sent} onClick={pay}>
              {step === 'confirming' || (step && wallet.isDemo) ? 'Confirming' : step === 'wallet' ? 'Approve in your wallet' : price === null ? 'Pay' : `Pay ${coins(price)} ${game.symbol}`}
            </Button>
          )}
          <p className="mt-3 text-center text-[13px] text-ink-3">The coins go to the treasury of {game.name}. {describeSplit(game.economy.treasury.shop, 'shop')}</p>
        </>
      )}
    </div>
  )
}
