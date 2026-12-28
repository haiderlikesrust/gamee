'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useShareCoin, useTypedCoin } from '../coin-in-game'
import { Button, CoinMark, cx } from '../ui'

// One field to start with: name your coin, put it in. It stands at the top of the home page and again at its end, and
// both have the same name in them. Without JavaScript it is still a plain form that opens /create?name=...

const DROP_MS = 600

export function LaunchLine({ children, field, note, light }: { /** What stands next to it, for example the way to a game. */ children?: ReactNode; /** Its size, for the place it is in. */ field?: string; note?: string; /** It stands on a dark ground and is light in both themes. */ light?: boolean }) {
  const router = useRouter()
  const typed = useTypedCoin()
  const [own, setOwn] = useState<string | null>(null)
  const [wrong, setWrong] = useState(false)
  const [dropping, setDropping] = useState(false)
  const box = useRef<HTMLInputElement>(null)
  const id = useId()
  /** What was typed in the other field stands here too, until somebody types here. */
  const name = own ?? typed?.name ?? ''

  useEffect(() => router.prefetch('/create'), [router])
  useShareCoin(own)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (dropping) return
    if (name.trim().length < 2) {
      setWrong(true)
      return box.current?.focus()
    }
    setDropping(true)
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    setTimeout(() => router.push(`/create?${new URLSearchParams({ name: name.trim() })}`), calm ? 0 : DROP_MS)
  }

  return (
    <form action="/create" method="get" noValidate onSubmit={submit} className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
      <div data-theme={light ? 'light' : undefined} className={cx('flex h-19 min-w-0 flex-1 basis-full items-center gap-2 rounded-full bg-surface p-2 text-ink outline-ink transition has-[input:focus-visible]:outline-[3px]', wrong && 'outline-[3px] outline-down!', field)}>
        <CoinSlot dropping={dropping} />
        <label htmlFor={id} className="min-w-0 flex-1 cursor-text pl-1.5 text-left">
          <span className="block text-[13px] font-semibold leading-tight text-ink-2">Name your coin</span>
          <input ref={box} id={id} name="name" required minLength={2} maxLength={32} autoComplete="off" value={name} placeholder="Lamp Oil"
            aria-invalid={wrong || undefined} aria-describedby={`${id}-note`} onChange={(e) => { setOwn(e.target.value); setWrong(false) }}
            className="block w-full min-w-0 bg-transparent font-display text-[22px] font-semibold leading-tight tracking-[-0.02em] outline-none placeholder:font-normal lg:text-[28px]" />
        </label>
        <Button type="submit" tone="coin" size="lg" className="h-full! rounded-full! px-5! text-[17px]! lg:px-8! lg:text-xl!">Launch it</Button>
      </div>
      {children}
      <p id={`${id}-note`} role={wrong ? 'alert' : undefined} className={cx('px-3 text-[15px] leading-snug', wrong ? 'font-medium text-down' : 'text-ink-2', note)}>
        {wrong ? 'Give your coin a name first. Two letters are enough.' : 'Ticker, logo and the game come next. Nothing is made until you sign.'}
      </p>
    </form>
  )
}

/** The coin falls in front of the slot, turns edge-on and slides through. */
function CoinSlot({ dropping }: { dropping: boolean }) {
  return (
    <span aria-hidden className="relative grid aspect-square h-full shrink-0 place-items-center overflow-hidden rounded-full bg-sunken dark:bg-line/60">
      <span className="grid h-9 w-4.5 place-items-center rounded-full bg-line dark:bg-ink-3/40"><span className="h-6 w-1.5 rounded-full bg-ink dark:bg-bg" /></span>
      {/* Clipped at the bottom of the slot, so the coin looks like it goes in. */}
      {dropping && <span className="absolute inset-x-0 bottom-1/2 -mb-3 grid h-24 place-content-end justify-center overflow-hidden"><CoinMark className="size-6 animate-coin-drop" /></span>}
    </span>
  )
}
