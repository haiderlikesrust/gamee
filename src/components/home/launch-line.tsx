'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useShareCoin } from '../coin-in-game'
import { Button, CoinMark, cx } from '../ui'

// One field to start with: name your coin, put it in.
// Without JavaScript it is still a plain form that opens /create?name=...

const DROP_MS = 600

export function LaunchLine() {
  const router = useRouter()
  const [name, setName] = useState('')
  const [wrong, setWrong] = useState(false)
  const [dropping, setDropping] = useState(false)
  const box = useRef<HTMLInputElement>(null)
  const id = useId()

  useEffect(() => router.prefetch('/create'), [router])
  useShareCoin(name, '')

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
    <form action="/create" method="get" noValidate onSubmit={submit}>
      <div className={cx('flex items-center gap-2 rounded-[28px] bg-surface p-2 outline-ink transition has-[input:focus-visible]:outline-2', wrong && 'outline-2 outline-down!')}>
        <CoinSlot dropping={dropping} />
        <label htmlFor={id} className="min-w-0 flex-1 cursor-text pl-1.5">
          <span className="block text-[13px] font-semibold leading-tight text-ink-2">Name your coin</span>
          <input ref={box} id={id} name="name" required minLength={2} maxLength={32} autoComplete="off" value={name} placeholder="Lamp Oil"
            aria-invalid={wrong || undefined} aria-describedby={`${id}-note`} onChange={(e) => { setName(e.target.value); setWrong(false) }}
            className="block w-full min-w-0 bg-transparent font-display text-xl font-semibold leading-snug tracking-[-0.01em] outline-none placeholder:font-normal sm:text-2xl" />
        </label>
        <Button type="submit" tone="coin" size="lg" className="px-5! text-[17px]! sm:px-7!">Launch it</Button>
      </div>
      <p id={`${id}-note`} role={wrong ? 'alert' : undefined} className={cx('mt-2.5 px-3 text-sm', wrong ? 'font-medium text-down' : 'text-ink-3')}>
        {wrong ? 'Give your coin a name first. Two letters are enough.' : 'Ticker, logo and the game come next. Nothing is made until you sign.'}
      </p>
    </form>
  )
}

/** The coin falls in front of the slot, turns edge-on and slides through. */
function CoinSlot({ dropping }: { dropping: boolean }) {
  return (
    <span aria-hidden className="relative grid h-14 w-12 shrink-0 place-items-center overflow-hidden rounded-[20px] bg-sunken dark:bg-line/60">
      <span className="grid h-9 w-4.5 place-items-center rounded-full bg-line dark:bg-ink-3/40"><span className="h-6 w-1.5 rounded-full bg-ink dark:bg-bg" /></span>
      {/* Clipped at the bottom of the slot, so the coin looks like it goes in. */}
      {dropping && <span className="absolute inset-x-0 bottom-1/2 -mb-3 grid h-24 place-content-end justify-center overflow-hidden"><CoinMark className="size-6 animate-coin-drop" /></span>}
    </span>
  )
}
