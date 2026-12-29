'use client'

import Image from 'next/image'
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { cx, useToast } from '@/components/ui'
import { ago, playPath } from '@/lib/client'
import { serverNow } from '@/lib/clock'
import { CheckIcon, CopyIcon, ExpandIcon, RightIcon, ShareIcon } from './icons'
import { shortSpan, span } from './units'

/** The time by the server's clock, rounded to `every` ms. Null while rendering on the server, so times never mismatch. */
export function useNow(every = 1000): number | null {
  const subscribe = useCallback((cb: () => void) => {
    const t = setInterval(cb, Math.min(every, 1000))
    return () => clearInterval(t)
  }, [every])
  return useSyncExternalStore(subscribe, () => Math.floor(serverNow() / every) * every, () => 0) || null
}

const never = () => () => {}
/** Something only the browser knows and that never changes. `before` stands in until it has been asked. */
export function useBrowser<T>(ask: () => T, before: T): T {
  return useSyncExternalStore(never, ask, () => before)
}

export function Ago({ ts, className }: { ts: number; className?: string }) {
  useNow(10_000)
  return <time dateTime={new Date(ts).toISOString()} suppressHydrationWarning className={cx('num', className)}>{ago(ts)}</time>
}

/** Saved in the same moment, so the time stands there once. */
export const together = (a: { ts: number }, b: { ts: number } | undefined) => !!b && Math.abs(a.ts - b.ts) < 5000

/** "in 5h 12m", or `due` once the time has passed. */
export function Until({ ts, due }: { ts: number; due: string }) {
  const now = useNow(1000)
  if (now === null) return null
  return <span className="num">{ts <= now ? due : `in ${span(ts - now)}`}</span>
}

/** "5h 12m". The server writes it already, and the browser takes over from there. */
export function TimeLeft({ ts, brief, className }: { ts: number; /** Only days, or only hours. */ brief?: boolean; className?: string }) {
  const now = useNow(1000) ?? serverNow()
  return <time dateTime={new Date(ts).toISOString()} suppressHydrationWarning className={cx('num whitespace-nowrap', className)}>{(brief ? shortSpan : span)(ts - now)}</time>
}

/** "5h 12m left", for pages that stay open and are not told when it is over. */
export function StillLeft({ ts, brief }: { ts: number; brief?: boolean }) {
  const now = useNow(1000)
  return now !== null && ts <= now ? <>over now</> : <><TimeLeft ts={ts} brief={brief} /> left</>
}

/** The coin's own picture, round like in a wallet. The ticker is always next to it, so it stays silent for screen readers. */
export function CoinLogo({ src, size, preload, className }: { src: string; size: number; preload?: boolean; className?: string }) {
  return <Image src={src} alt="" width={size} height={size} preload={preload} className={cx('shrink-0 rounded-full object-cover', className)} style={{ width: size, height: size }} />
}

/** The head of a part of the game page. The tab above already names the section, so these say what is in the part. */
export function SectionHead({ title, children, aside, id }: { title: ReactNode; /** One sentence under it. */ children?: ReactNode; /** A link or a number on the same line. */ aside?: ReactNode; id?: string }) {
  return (
    <div className="mb-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 id={id} className="text-[26px] sm:text-[30px]">{title}</h2>
        {aside}
      </div>
      {children && <p className="mt-1.5 max-w-[62ch] text-pretty text-[17px] text-ink-2">{children}</p>}
    </div>
  )
}

/** Goes to another section of the page. */
export function GoTo({ children, onClick, className }: { children: ReactNode; onClick: () => void; className?: string }) {
  return <button type="button" onClick={onClick} className={cx('-mx-2 inline-flex min-h-10 items-center gap-0.5 rounded-xl px-2 text-[15px] font-semibold text-ink-2 transition hover:text-ink', className)}>{children}<RightIcon className="size-4.5" /></button>
}

/**
 * The owner stopped payouts for a while. Without PAYOUTS_ENABLED nothing ever was paid, and the sections say that themselves.
 * on: from the server, so it is there in the first picture of the page. A game says it itself (payoutsPaused), and says so again when it changes.
 */
export function PayoutsPaused({ on, className }: { on: boolean; className?: string }) {
  if (!on) return null
  return <p role="status" className={cx('rounded-2xl bg-sunken px-5 py-3 text-[15px]', className)}><b className="font-semibold">Payouts are paused right now.</b> Games and contests go on, and what players earn is written down. It is paid when payouts run again. Until then, keep the coins that a game wants you to hold.</p>
}

/** An amount of the game's coin, with the coin in front of it. */
export function CoinAmount({ logo, amount, symbol, className }: { logo: string; amount: string; symbol?: string; className?: string }) {
  return <span className={cx('num inline-flex items-center gap-1.5 whitespace-nowrap font-semibold', className)}><Image src={logo} alt="" width={40} height={40} className="size-[1.2em] rounded-full object-cover" />{amount}{symbol && ` ${symbol}`}</span>
}

/** How far a game is that takes a while to come. null: it has not said anything, then nothing is there and nothing moves when it comes. */
export const Loaded = ({ share }: { share: number | null }) => (
  <span role="progressbar" aria-label="Loaded" aria-valuemin={0} aria-valuemax={100} aria-valuenow={share === null ? undefined : Math.round(share * 100)} className={cx('mt-3 block h-1.5 overflow-hidden rounded-full bg-line', share === null && 'opacity-0')}>
    <span className="block h-full rounded-full bg-ink transition-[width] duration-500" style={{ width: `${Math.max(0.03, share ?? 0) * 100}%` }} />
  </span>
)

export function IconButton({ label, onClick, children, className, pressed }: { label: string; onClick: () => void; children: ReactNode; className?: string; pressed?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={pressed} onClick={onClick}
      className={cx('grid size-10 shrink-0 place-items-center rounded-full text-ink-2 transition hover:bg-line/70 hover:text-ink', className)}>
      {children}
    </button>
  )
}

/** Resolves to true when it worked. Otherwise the text is shown, so it can still be taken by hand. */
export function useCopy(): (value: string) => Promise<boolean> {
  const toast = useToast()
  return useCallback(async (value) => {
    try {
      await navigator.clipboard.writeText(value)
      return true
    } catch {
      toast(`Your browser blocked copying. Here it is to copy by hand: ${value}`, 'bad')
      return false
    }
  }, [toast])
}

/**
 * An address, short to look at and whole to take. One press anywhere on it copies all of it, and somebody who selects it by
 * hand gets all of it too: the middle is there without any width, and the dots are only drawn.
 */
export function CopyAddress({ value, label, className }: { value: string; label: string; className?: string }) {
  const toast = useToast()
  const copy = useCopy()
  const take = () => void copy(value).then((ok) => { if (ok) toast(`${label} copied`) })
  return (
    <span className={cx('group/copy num -mx-2 inline-flex min-h-10 items-center gap-1.5 rounded-xl pl-2 text-ink-2 transition hover:bg-line/60 hover:text-ink', className)}>
      {/* The button next to it says the same to a screen reader and to a keyboard. */}
      <span aria-hidden translate="no" title={value} onClick={take} className="cursor-pointer select-all whitespace-nowrap py-2">{value.slice(0, 4)}<span className="text-[0px] before:text-[15px] before:content-['…']">{value.slice(4, -4)}</span>{value.slice(-4)}</span>
      <button type="button" onClick={take} aria-label={`Copy ${label.toLowerCase()} ${value}`} className="grid size-10 -ml-3 place-items-center rounded-xl"><CopyIcon className="size-4 opacity-70" /></button>
    </span>
  )
}

/**
 * The way into a game. An ordinary link on purpose: a full page load is what makes
 * the browser read the game's own app manifest. Looks like the large ink Button.
 */
export function PlayFullScreen({ mint, className, children = 'Play full screen' }: { mint: string; className?: string; children?: ReactNode }) {
  return (
    <a href={playPath(mint)} className={cx('inline-flex h-14 shrink-0 select-none items-center justify-center gap-2.5 whitespace-nowrap rounded-[20px] bg-ink px-7 text-lg font-semibold text-bg transition duration-200 ease-soft hover:opacity-88 active:scale-[0.98]', className)}>
      <ExpandIcon />
      {children}
    </a>
  )
}

/** The address people pass on: the game alone in its window. Only call it in the browser. */
export const playLink = (mint: string) => location.origin + playPath(mint)

const canShare = () => typeof navigator.share === 'function'

/** The device's own share menu where there is one, otherwise a copied link. compact: no room for words next to the button. */
export function ShareGame({ mint, name, compact }: { mint: string; name: string; compact?: boolean }) {
  const copy = useCopy()
  const native = useBrowser(canShare, true)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 2500)
    return () => clearTimeout(t)
  }, [copied])
  const share = async () => {
    const url = playLink(mint)
    if (native) {
      try {
        return await navigator.share({ title: name, url })
      } catch (e) {
        // Closing the menu is an answer. Anything else means it never opened.
        if (e instanceof DOMException && e.name === 'AbortError') return
      }
    }
    // Said on the button itself. A toast would lie over the game.
    setCopied(await copy(url))
  }
  return (
    <>
      <IconButton label={native ? 'Share this game' : 'Copy the link to this game'} onClick={() => void share()} className={cx(copied && 'text-up!')}>{copied ? <CheckIcon /> : native ? <ShareIcon /> : <CopyIcon />}</IconButton>
      <span role="status" className={copied && !compact ? '-ml-1 whitespace-nowrap pr-2 text-sm font-semibold text-up max-sm:sr-only' : 'sr-only'}>{copied && 'Link copied'}</span>
    </>
  )
}
