'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { api, errorText } from '@/lib/client'
import type { Idea } from '@/lib/server/ideas'
import type { Starter } from '@/lib/server/starters'
import type { GamePlan } from '@/lib/types'
import { PlayIcon } from '../game/icons'
import { Button, cx, Spinner } from '../ui'
import { Moving, useMoving, useSeen } from './moving'
import { INK } from './part'

/** What an idea would start from. loose: we have nothing close, so more of it has to be rebuilt. */
interface Found extends Idea { loose?: boolean }

const SHOWN = 4
/** What the create page asks for at least. */
const SHORTEST = 8
/** How long a sentence can be read before its game opens, and how long the game stays. */
const READ = 1300, STAYS = 5600

/**
 * One sentence, and out of its full stop comes the game it would start from. Ours go round by themselves until somebody
 * takes one or types their own. Which game it is comes from the words, by the same code as when a coin is launched.
 */
export function Say({ ideas, games }: { ideas: Idea[]; games: Pick<Starter, 'id' | 'name' | 'cover' | 'clip' | 'tryPath'>[] }) {
  const moving = useMoving()
  const [ref, seen] = useSeen<HTMLDivElement>(0.3)
  const [found, setFound] = useState<Found>(ideas[0]!)
  const [open, setOpen] = useState(false)
  const [mine, setMine] = useState(false)
  const [from, setFrom] = useState(0)
  const [typed, setTyped] = useState('')
  const [wrong, setWrong] = useState('')
  const [busy, setBusy] = useState(false)
  const [spot, setSpot] = useState({ x: 60, y: 200 })
  const stop = useRef<HTMLSpanElement>(null), box = useRef<HTMLInputElement>(null)
  const id = useId()
  const shown = Array.from({ length: Math.min(SHOWN, ideas.length) }, (_, i) => ideas[(from + i) % ideas.length]!)
  const game = games.find((g) => g.id === found.kind) ?? games[0]!

  const show = (f: Found) => { setOpen(false); setFound(f) }
  const take = (f: Found) => { setMine(true); show(f); if (!moving) setOpen(true) }

  // Read, open, look, next. A held page does nothing by itself.
  useEffect(() => {
    if (!moving || !seen) return
    if (!open) {
      const t = setTimeout(() => {
        const dot = stop.current, page = ref.current
        if (dot && page) { const d = dot.getBoundingClientRect(), p = page.getBoundingClientRect(); setSpot({ x: d.left + d.width / 2 - p.left, y: d.bottom - p.top - d.height * 0.24 }) }
        setOpen(true)
      }, READ)
      return () => clearTimeout(t)
    }
    if (mine) return
    const t = setTimeout(() => show(ideas[(ideas.indexOf(found) + 1) % SHOWN % ideas.length]!), STAYS)
    return () => clearTimeout(t)
  }, [moving, seen, open, mine, found, ideas, ref])

  const find = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    const text = typed.replace(/\s+/g, ' ').trim()
    if (text.length < SHORTEST) {
      setWrong('Say a little more, for example who it is about and what they do.')
      return box.current?.focus()
    }
    setBusy(true)
    try {
      const { plan } = await api<{ plan: GamePlan }>('/api/plan', { body: { prompt: text } })
      take({ kind: plan.template, text, loose: !plan.ours })
      ref.current?.scrollIntoView({ block: 'nearest', behavior: moving ? 'smooth' : 'auto' })
    } catch (e) {
      setWrong(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const text = found.text.replace(/[.!?]+$/, '')
  const start = found.loose ? <>The closest we have is {game.name}, so the AI has more to rebuild.</> : <>Starts from {game.name}. The AI makes it yours.</>
  return (
    // Beside each other on a large screen: a window over its whole width would be larger than the clips are.
    <div className="grid gap-x-8 gap-y-5 min-[1536px]:grid-cols-[minmax(0,1460px)_minmax(320px,1fr)]">
      <div ref={ref} className="relative overflow-hidden rounded-[56px] bg-surface sm:rounded-[clamp(56px,8.5vw,150px)]">
        <p aria-hidden={open || undefined} className="loud flex min-h-[520px] items-start px-7 pb-40 pt-12 text-[clamp(38px,7vw,104px)] sm:min-h-[min(47vw,730px)] min-[1536px]:min-h-[min(38vw,730px)] sm:items-center sm:px-[min(6vw,110px)] sm:pb-[min(8vw,150px)] sm:pt-[min(3vw,56px)]">
          <span key={text} className="max-w-[12.5em]">
            {text.split(' ').map((w, i, all) => <span key={i}><span className="inline-block animate-swap whitespace-nowrap" style={{ animationDelay: `${i * 90}ms`, animationFillMode: 'backwards' }}>{w}{i === all.length - 1 && <span ref={stop}>.</span>}</span> </span>)}
          </span>
        </p>
        <div aria-hidden style={{ clipPath: `circle(${open ? '160%' : '0px'} at ${spot.x}px ${spot.y}px)` }} className={cx('absolute inset-0 max-sm:bottom-[156px] motion-reduce:transition-none', moving && (open ? 'transition-[clip-path] duration-[1300ms] ease-[cubic-bezier(.6,0,.2,1)]' : 'transition-[clip-path] duration-500 ease-soft'))}>
          <Image key={game.id} src={game.clip?.still ?? game.cover} alt="" fill sizes="(min-width: 1900px) 1460px, (min-width: 1536px) 77vw, (min-width: 640px) 92vw, 200vw" className="object-cover" />
          {game.clip && <Moving key={`${game.id}-clip`} clip={game.clip} first={2} on={open} />}
        </div>
        <div className="absolute inset-x-3 bottom-3 flex flex-col gap-4 rounded-[44px] bg-surface p-4 pl-6 sm:inset-x-auto sm:bottom-[7%] sm:left-[min(4vw,77px)] sm:max-w-[min(880px,86%)] sm:flex-row sm:items-center sm:gap-8 sm:rounded-full sm:p-3 sm:pl-9">
          <div className="min-w-0">
            {open && <p className="line-clamp-2 text-[15px] font-semibold leading-snug sm:line-clamp-1 sm:text-lg">“{found.text}”</p>}
            <p className="text-[15px] leading-snug text-ink-2 sm:text-lg">{start}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <a href={game.tryPath} aria-label={`Play ${game.name}`} className={cx(INK, 'h-13 px-6 text-[17px] max-sm:flex-1')}><PlayIcon className="-ml-1 size-5" />Play</a>
            <Link href={`/create?${new URLSearchParams({ prompt: found.text })}`} className="inline-flex h-13 items-center justify-center whitespace-nowrap rounded-full bg-sunken px-5 text-[15px] font-semibold transition hover:bg-line max-sm:flex-1 dark:bg-line/60 dark:hover:bg-line">Launch it<span className="sr-only"> with this idea</span></Link>
          </div>
        </div>
      </div>
      <p role="status" className="sr-only min-[1536px]:col-span-2">{mine ? <>{found.text}. {start}</> : ''}</p>

      <div className="grid items-start gap-x-8 gap-y-5 lg:max-[1535px]:grid-cols-[minmax(0,1fr)_minmax(0,460px)] min-[1536px]:content-center min-[1536px]:items-stretch">
        <ul aria-label="Ideas" className="flex flex-wrap gap-2 min-[1536px]:flex-col min-[1536px]:items-start">
          {shown.map((idea) => (
            <li key={idea.text} className="min-w-0">
              <button type="button" aria-pressed={found.text === idea.text} onClick={() => take(idea)} className={cx('min-h-12 rounded-[24px] px-5 py-2.5 text-left text-base font-medium leading-snug transition duration-200 ease-soft active:scale-[0.985]', found.text === idea.text ? 'bg-ink text-bg' : 'bg-surface hover:bg-sunken')}>{idea.text}</button>
            </li>
          ))}
          {ideas.length > SHOWN && <li><Button tone="ghost" className="h-12! rounded-full! px-4! text-base!" onClick={() => { setMine(true); setFrom((n) => (n + SHOWN) % ideas.length) }}>Show me others</Button></li>}
        </ul>
        {/* Without JavaScript the sentence goes straight to the create page. */}
        <form action="/create" method="get" noValidate onSubmit={(e) => void find(e)}>
          <div className={cx('flex h-17 items-center gap-2 rounded-full bg-surface p-2 outline-ink transition has-[input:focus-visible]:outline-[3px]', wrong && 'outline-[3px] outline-down!')}>
            <label htmlFor={`${id}-own`} className="block min-w-0 flex-1 cursor-text pl-5">
              <span className="block text-[13px] font-semibold leading-tight text-ink-2">Your own, in one sentence</span>
              <input ref={box} id={`${id}-own`} name="prompt" value={typed} minLength={SHORTEST} maxLength={200} autoComplete="off" placeholder="A fox robs a night train"
                aria-invalid={!!wrong || undefined} aria-describedby={wrong ? `${id}-wrong` : undefined} onChange={(e) => { setTyped(e.target.value); setWrong('') }}
                className="block w-full min-w-0 bg-transparent text-lg leading-snug outline-none" />
            </label>
            <button type="submit" aria-busy={busy || undefined} className={cx(INK, 'h-full px-6 text-base')}>{busy && <Spinner />}Show it</button>
          </div>
          {wrong && <p id={`${id}-wrong`} role="alert" className="mt-2.5 px-5 text-[15px] font-medium text-down">{wrong}</p>}
        </form>
      </div>
    </div>
  )
}
