'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useShareCoin } from './coin-in-game'
import { Button, CoinMark, cx } from './ui'

// The front of an arcade machine: name your coin, put it in.
// Without JavaScript it is still a plain form that opens /create?name=...&symbol=...

const DROP_MS = 600

export function CoinBox() {
  const router = useRouter()
  const [name, setName] = useState('')
  const [symbol, setSymbol] = useState('')
  const [error, setError] = useState<{ field: 'name' | 'symbol'; text: string } | null>(null)
  const [dropping, setDropping] = useState(false)
  const nameBox = useRef<HTMLInputElement>(null)
  const symbolBox = useRef<HTMLInputElement>(null)
  const id = useId()

  useEffect(() => router.prefetch('/create'), [router])
  useShareCoin(name, symbol)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (dropping) return
    if (name.trim().length < 2) {
      setError({ field: 'name', text: 'Give your coin a name first.' })
      return nameBox.current?.focus()
    }
    if (symbol.length < 2) {
      setError({ field: 'symbol', text: 'Add a ticker of 2 to 10 letters or numbers.' })
      return symbolBox.current?.focus()
    }
    setDropping(true)
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    setTimeout(() => router.push(`/create?${new URLSearchParams({ name: name.trim(), symbol })}`), calm ? 0 : DROP_MS)
  }

  const well = (bad: boolean) => cx('flex min-w-0 flex-1 cursor-text flex-col justify-center rounded-[26px] bg-sunken px-5 py-3 outline-ink transition has-focus-visible:outline-2 dark:bg-line/50', bad && 'outline-2 outline-down')
  const box = 'block w-full min-w-0 bg-transparent font-display text-2xl font-semibold tracking-[-0.01em] outline-none placeholder:font-normal'

  return (
    <form action="/create" method="get" noValidate onSubmit={submit} className="w-full">
      <div className="flex flex-col gap-2.5 rounded-[36px] bg-surface p-2.5 sm:flex-row">
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <label htmlFor={`${id}-name`} className={well(error?.field === 'name')}>
            <span className="text-sm font-semibold">Coin name</span>
            <input ref={nameBox} id={`${id}-name`} name="name" required minLength={2} maxLength={32} autoComplete="off" value={name} placeholder="Lamp Oil"
              aria-invalid={error?.field === 'name' || undefined} aria-describedby={error?.field === 'name' ? `${id}-error` : undefined}
              onChange={(e) => { setName(e.target.value); setError(null) }} className={box} />
          </label>
          <label htmlFor={`${id}-symbol`} className={well(error?.field === 'symbol')}>
            <span className="text-sm font-semibold">Ticker</span>
            <span className="flex items-baseline gap-0.5">
              <span aria-hidden className="font-display text-2xl text-ink-3">$</span>
              <input ref={symbolBox} id={`${id}-symbol`} name="symbol" required minLength={2} maxLength={10} autoCapitalize="characters" autoComplete="off" spellCheck={false} value={symbol} placeholder="LAMP"
                aria-invalid={error?.field === 'symbol' || undefined} aria-describedby={error?.field === 'symbol' ? `${id}-error` : undefined}
                onChange={(e) => { setSymbol(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')); setError(null) }} className={cx(box, 'uppercase')} />
            </span>
          </label>
        </div>
        <CoinDoor dropping={dropping} />
      </div>
      {error
        ? <p id={`${id}-error`} role="alert" className="mt-3 px-5 text-sm font-medium text-down">{error.text}</p>
        : <p className="mt-3 px-5 text-sm text-ink-3">Logo, links and the game come next. Nothing is made until you sign.</p>}
    </form>
  )
}

/** The slot at the side. The coin falls in front of it, turns edge-on and slides through. */
function CoinDoor({ dropping }: { dropping: boolean }) {
  return (
    <div className="flex shrink-0 gap-2.5 sm:w-44 sm:flex-col">
      <div aria-hidden className="relative grid w-20 shrink-0 place-items-center overflow-hidden rounded-[24px] bg-sunken sm:min-h-24 sm:w-full sm:flex-1 sm:rounded-[26px] dark:bg-line/60">
        <div className="grid h-10 w-5 place-items-center rounded-full bg-line sm:h-16 sm:w-8 dark:bg-ink-3/40">
          <div className="h-7 w-1.5 rounded-full bg-ink sm:h-11 sm:w-2.5 dark:bg-bg" />
        </div>
        {/* Clipped at the bottom of the slot, so the coin looks like it goes in. */}
        {dropping && (
          <div className="absolute inset-x-0 bottom-1/2 -mb-3.5 grid h-28 place-content-end justify-center overflow-hidden sm:-mb-[22px] sm:h-44">
            <CoinMark className="size-7 animate-coin-drop sm:size-11" />
          </div>
        )}
      </div>
      <Button type="submit" tone="coin" size="lg" className="min-w-0 flex-1 rounded-[24px]! px-4! text-[17px]! sm:w-full sm:flex-none">Set up my coin</Button>
    </div>
  )
}
