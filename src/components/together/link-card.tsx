'use client'

import Image from 'next/image'
import { useEffect, useState, type ReactNode } from 'react'
import { Button, cx, Spinner } from '@/components/ui'
import { api, errorText } from '@/lib/client'
import type { RoomLook } from '@/lib/rooms'
import type { RoomGame } from './room-game'
import { friendWords, lookWords, PRACTICE_FRIENDS, PRIVATE_COUNTS } from './room-words'

/** The picture of the game with one card on it: at the bottom on a phone, in the middle of a larger window. */
export function CoverCard({ game, children }: { game: Pick<RoomGame, 'cover' | 'free'>; children: ReactNode }) {
  return (
    <div className="absolute inset-0 grid items-end justify-items-center sm:items-center">
      <Image src={game.cover} alt="" fill sizes="100vw" preload className={cx('object-cover', game.free && 'max-sm:h-3/5! max-sm:[mask-image:linear-gradient(#000_78%,transparent)]')} />
      <div className="relative m-3 max-h-[calc(100%-1.5rem)] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto rounded-[32px] bg-surface p-6 text-ink shadow-float max-sm:mb-[max(0.75rem,env(safe-area-inset-bottom))]">{children}</div>
    </div>
  )
}

const LOOK_MS = 5000
export const NOT_NOW = 'Playing together does not work right now. Try the link again in a few minutes.'

/** What somebody sees who was sent a link: who is there, one large button, and that it costs nothing. */
export function LinkCard({ game, code, onJoin, onAlone }: { game: Pick<RoomGame, 'mint' | 'name' | 'cover' | 'together' | 'free'>; code: string; onJoin: () => void; onAlone: () => void }) {
  const { mint, free } = game
  const [look, setLook] = useState<RoomLook | null>(null)
  const [problem, setProblem] = useState<{ text: string; final: boolean } | null>(null)
  /** Goes up with every press of Try again. */
  const [times, setTimes] = useState(0)
  useEffect(() => {
    let on = true
    const ask = () => {
      if (document.visibilityState === 'hidden') return
      (free ? free.look(code) : api<RoomLook>(`/api/games/${mint}/rooms/look`, { body: { code } })).then((l) => { if (on) { setLook(l); setProblem(null) } }, (e: unknown) => {
        if (!on) return
        const final = ['room_off', 'room_code', 'room_rests'].includes((e as { code?: string }).code ?? '')
        setProblem({ text: free && !final ? NOT_NOW : errorText(e), final })
      })
    }
    ask()
    const t = setInterval(ask, LOOK_MS)
    return () => { on = false; clearInterval(t) }
  }, [mint, free, code, times])
  /** Nobody can be reached. Join would only lead to a page that waits for nothing. */
  const down = !!free && problem !== null && !problem.final
  const as = game.together?.ways.find((w) => w.way === look?.way)?.as ?? null
  return (
    <CoverCard game={game}>
      <p className="text-[15px] text-ink-2">You are invited to play</p>
      <h2 className="mt-0.5 text-[28px] leading-tight [overflow-wrap:anywhere]">{game.name}</h2>
      <p role="status" className="num mt-3 min-h-[3em]">{problem ? problem.text : look ? (free ? friendWords : lookWords)(look, as) : <span className="inline-flex items-center gap-2.5 text-ink-2"><Spinner />Looking who is there</span>}</p>
      <div className="mt-5 space-y-2.5">
        {!problem?.final && !down && <Button tone="ink" size="lg" className="w-full" onClick={onJoin}>Join</Button>}
        <Button tone={problem?.final || down ? 'ink' : 'quiet'} size="lg" className="w-full" onClick={onAlone}>Play alone</Button>
        {down && <Button size="lg" className="w-full" onClick={() => { setLook(null); setProblem(null); setTimes((n) => n + 1) }}>Try again</Button>}
      </div>
      <p className="mt-5 text-[15px] font-semibold">{free ? 'Free. You need no wallet and no account.' : 'Free. You need no wallet.'}</p>
      <p className="mt-1 text-[15px] text-ink-2">{free ? PRACTICE_FRIENDS : PRIVATE_COUNTS}</p>
      <p className="mt-1 text-[13px] leading-snug text-ink-2">If anybody ever asks you for the secret words of a wallet, do not type them. This game never does.</p>
    </CoverCard>
  )
}
