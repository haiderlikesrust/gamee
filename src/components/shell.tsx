'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { BRAND } from '@/lib/types'
import { holdPlace } from './hold-place'
import { ThemeToggle } from './theme'
import { WIDE } from './game/wide'
import { cx, Sheet, ToastProvider, Wordmark } from './ui'
import { useWallet, WalletButton, WalletProvider, type ChainMode } from './wallet'

const pageClass = 'mx-auto w-full max-w-[1280px] px-5 sm:px-8'

/** Only the page of a game itself and the list of all of them. A studio is a page like any other. */
const wide = (path: string) => (path === '/' ? 'max-w-[1920px]! lg:px-10!' : /^\/(g\/[^/]+|explore)$/.test(path) && WIDE)

/** Page width and side padding. Every full page uses this. */
export function Page({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx(pageClass, className)}>{children}</div>
}

const NAV = [
  { href: '/explore', label: 'Explore' },
  { href: '/stats', label: 'Stats' },
  { href: '/create', label: 'Create' },
  { href: '/how', label: 'How it works' },
  { href: '/docs', label: 'Docs' },
]

/** In the menu of a phone and in the footer. The row at the top has no place for more. */
const MORE = [{ href: '/building', label: 'Building now' }]

export function Shell({ mode, children }: { mode: ChainMode; children: ReactNode }) {
  return (
    <ToastProvider>
      <WalletProvider mode={mode}>
        <a href="#main" className="sr-only z-50 rounded-control bg-ink px-5 py-3 font-semibold text-bg focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
        <Notice mode={mode} />
        <Header />
        <main id="main" tabIndex={-1} className="min-h-[70dvh] outline-none">{children}</main>
        <Footer />
      </WalletProvider>
    </ToastProvider>
  )
}

// Next leaves the scroll position alone when a route shows its loading state first,
// so a game opened from further down a page would start halfway. Back and forward
// keep the position the browser restores.
function useStartAtTop(path: string) {
  const last = useRef(path)
  const travelled = useRef(false)
  useEffect(() => {
    const mark = () => { travelled.current = true; holdPlace() }
    window.addEventListener('popstate', mark)
    return () => window.removeEventListener('popstate', mark)
  }, [])
  useLayoutEffect(() => {
    if (last.current === path) return
    last.current = path
    if (!travelled.current && !window.location.hash) window.scrollTo(0, 0)
    travelled.current = false
  }, [path])
}

function Notice({ mode }: { mode: ChainMode }) {
  if (mode === 'mainnet') return null
  return (
    <p role="note" className="bg-sunken px-4 py-2 text-center text-[13px] text-ink-2">
      {mode === 'demo' ? <><b className="font-semibold text-ink">Demo.</b> Coins and SOL here are play money.</> : <><b className="font-semibold text-ink">Devnet.</b> Coins here are for testing and worth nothing.</>}
    </p>
  )
}

function useNav() {
  const { admin } = useWallet()
  return admin ? [...NAV, { href: '/admin', label: 'Admin' }] : NAV
}

function Header() {
  const path = usePathname()
  const nav = useNav()
  /** An admin has one entry more, and a small tablet just fits the others. */
  const tight = nav.length > NAV.length
  const [menu, setMenu] = useState(false)
  useEffect(() => setMenu(false), [path])
  useStartAtTop(path)

  return (
    <header className={cx(pageClass, wide(path), path === '/' && 'side:max-w-none!', 'flex h-[72px] items-center gap-2')}>
      <Link href="/" className="group -ml-1 flex h-11 items-center rounded-control px-1" aria-label={`${BRAND.name} home`}>
        <Wordmark className="h-9 w-auto" />
      </Link>
      <nav aria-label="Main" className={cx('hidden items-center md:flex lg:ml-6 lg:gap-1', !tight && 'ml-2')}>
        {nav.map((n) => (
          <Link key={n.href} href={n.href} aria-current={path === n.href ? 'page' : undefined}
            className={cx('flex h-11 items-center whitespace-nowrap rounded-control text-[15px] font-medium text-ink-2 transition hover:text-ink aria-[current=page]:text-ink lg:px-3.5', tight ? 'px-2' : 'px-3')}>
            {n.label}
          </Link>
        ))}
      </nav>
      <div className="ml-auto flex items-center gap-1.5">
        <div className="hidden md:block"><ThemeToggle /></div>
        <WalletButton />
        <button type="button" onClick={() => setMenu(true)} aria-label="Open menu" className="-mr-2 grid size-11 place-items-center rounded-full text-ink-2 hover:text-ink md:hidden">
          <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden><path d="M3 7h14M3 13h14" /></svg>
        </button>
      </div>
      <Sheet open={menu} onClose={() => setMenu(false)} title="Menu">
        <nav aria-label="Menu" className="-mx-2 flex flex-col">
          {[...nav, ...MORE].map((n) => (
            <Link key={n.href} href={n.href} onClick={() => setMenu(false)} aria-current={path === n.href ? 'page' : undefined}
              className="flex h-14 items-center rounded-control px-3 font-display text-xl font-medium text-ink-2 aria-[current=page]:text-ink">
              {n.label}
            </Link>
          ))}
          <ThemeToggle label className="mt-2 h-14! justify-start! rounded-control! bg-sunken px-4 font-medium dark:bg-line/50" />
        </nav>
      </Sheet>
    </header>
  )
}

function Footer() {
  const nav = useNav()
  const path = usePathname()
  /** The home page ends in a dark wallet, and the footer is its lower part. */
  const inside = path === '/'
  return (
    // --dock: the bar a page keeps at the bottom of a small screen.
    <footer className={inside ? 'bg-pocket' : 'mt-24'}><div data-theme={inside ? 'dark' : undefined} className={cx(pageClass, wide(path), inside && 'text-ink', 'pb-[calc(2.5rem+var(--dock,0px))]')}>
      <div className="flex flex-col gap-6 pt-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Wordmark className="h-8 w-auto" />
          <p className="mt-3 max-w-md text-sm text-ink-3">Coins can lose all their value, and games are written by AI and can break. Only spend what you can afford to lose.</p>
        </div>
        <nav aria-label="Footer" className="-mx-3 flex flex-wrap">
          {[...nav, ...MORE].map((n) => <Link key={n.href} href={n.href} className="flex h-11 items-center rounded-control px-3 text-sm font-medium text-ink-2 hover:text-ink">{n.label}</Link>)}
          <a href={`https://x.com/${BRAND.x}`} target="_blank" rel="noopener noreferrer" aria-label={`@${BRAND.x} on X`} className="flex h-11 items-center gap-2 rounded-control px-3 text-sm font-medium text-ink-2 hover:text-ink">
            <svg viewBox="0 0 24 24" className="size-3.5" fill="currentColor" aria-hidden><path d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.66l-5.21-6.82-5.97 6.82H1.67l7.73-8.84L1.25 2.25h6.83l4.71 6.23zm-1.16 17.52h1.83L7.08 4.13H5.12z" /></svg>
            @{BRAND.x}
          </a>
        </nav>
      </div>
    </div></footer>
  )
}
