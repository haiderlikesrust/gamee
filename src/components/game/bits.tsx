'use client'

import Image from 'next/image'
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { cx, useToast } from '@/components/ui'
import { ago, playPath } from '@/lib/client'
import { CheckIcon, CopyIcon, ExpandIcon, ShareIcon } from './icons'
import { span } from './units'

/** The current time, rounded to `every` ms. Null while rendering on the server, so times never mismatch. */
export function useNow(every = 1000): number | null {
  const subscribe = useCallback((cb: () => void) => {
    const t = setInterval(cb, Math.min(every, 1000))
    return () => clearInterval(t)
  }, [every])
  return useSyncExternalStore(subscribe, () => Math.floor(Date.now() / every) * every, () => 0) || null
}

const never = () => () => {}
/** Something only the browser knows and that never changes. `before` stands in until it has been asked. */
export function useBrowser<T>(ask: () => T, before: T): T {
  return useSyncExternalStore(never, ask, () => before)
}

export function Ago({ ts, className }: { ts: number; className?: string }) {
  const now = useNow(10_000)
  return <time dateTime={new Date(ts).toISOString()} className={cx('num', className)}>{now === null ? '' : ago(ts)}</time>
}

/** "in 5h 12m", or `due` once the time has passed. */
export function Until({ ts, due }: { ts: number; due: string }) {
  const now = useNow(1000)
  if (now === null) return null
  return <span className="num">{ts <= now ? due : `in ${span(ts - now)}`}</span>
}

/** The coin's own picture, round like in a wallet. The ticker is always next to it, so it stays silent for screen readers. */
export function CoinLogo({ src, size, preload, className }: { src: string; size: number; preload?: boolean; className?: string }) {
  return <Image src={src} alt="" width={size} height={size} preload={preload} className={cx('shrink-0 rounded-full object-cover', className)} style={{ width: size, height: size }} />
}

export function SectionHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
      <h2 className="text-[28px]">{title}</h2>
      {children && <p className="text-[15px] text-ink-2">{children}</p>}
    </div>
  )
}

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

/** Text that copies its full value. */
export function Copy({ value, label, children, className }: { value: string; label: string; children: ReactNode; className?: string }) {
  const toast = useToast()
  const copy = useCopy()
  return (
    <button type="button" onClick={() => void copy(value).then((ok) => { if (ok) toast(`${label} copied`) })} aria-label={`Copy ${label.toLowerCase()} ${value}`}
      className={cx('num -mx-2 inline-flex min-h-10 items-center gap-1.5 rounded-xl px-2 text-ink-2 transition hover:bg-line/60 hover:text-ink', className)}>
      {children}
      <CopyIcon className="size-4 opacity-70" />
    </button>
  )
}

/**
 * The way into a game. An ordinary link on purpose: a full page load is what makes
 * the browser read the game's own app manifest. Looks like the large ink Button.
 */
export function PlayFullScreen({ slug, className, children = 'Play full screen' }: { slug: string; className?: string; children?: ReactNode }) {
  return (
    <a href={playPath(slug)} className={cx('inline-flex h-14 shrink-0 select-none items-center justify-center gap-2.5 whitespace-nowrap rounded-[20px] bg-ink px-7 text-lg font-semibold text-bg transition duration-200 ease-soft hover:opacity-88 active:scale-[0.98]', className)}>
      <ExpandIcon />
      {children}
    </a>
  )
}

/** The address people pass on: the game alone in its window. Only call it in the browser. */
export const playLink = (slug: string) => location.origin + playPath(slug)

const canShare = () => typeof navigator.share === 'function'

/** The device's own share menu where there is one, otherwise a copied link. compact: no room for words next to the button. */
export function ShareGame({ slug, name, compact }: { slug: string; name: string; compact?: boolean }) {
  const copy = useCopy()
  const native = useBrowser(canShare, true)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 2500)
    return () => clearTimeout(t)
  }, [copied])
  const share = async () => {
    const url = playLink(slug)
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
