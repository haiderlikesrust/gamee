'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IconButton } from '@/components/game/bits'
import { MutedIcon, SoundIcon } from '@/components/game/icons'
import { useTry, type TryIn } from '@/components/try/use-try'
import { Button, Spinner, useToast } from '@/components/ui'
import { lookIn, type GameSetup } from '@/lib/bridge'
import { api, errorText } from '@/lib/client'
import type { TryGame } from '@/lib/try'
import type { Without } from '@/lib/types'
import type { Form } from './form'

// "Try it" on the stage: our starting game over the whole window, as it is, with the coin of this draft on its signs and
// the light its description asks for. Nothing is sent, saved or earned, and no AI has touched it. It says so.

type Look = GameSetup['look']
const WORD: Partial<Record<NonNullable<Look['time'] | Look['weather']>, string>> = { night: 'at night', dusk: 'at dusk', dawn: 'at dawn', snow: 'in the snow', rain: 'in the rain', fog: 'in the fog' }

export function TryDraft({ open, kind, name, form, look, without, onClose, onNext }: { open: boolean; kind: string; /** Of our game. */ name: string; form: Pick<Form, 'name' | 'symbol' | 'logo' | 'settings'>; /** Only what the description asks for. */ look: Look; /** What this game does not have. */ without: readonly Without[]; onClose: () => void; onNext: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (open && d && !d.open) d.showModal()
    if (!open && d?.open) d.close()
  }, [open])
  // The switch for the sound stands in the bar above: the corners of a game are its own.
  const [bar, setBar] = useState<HTMLElement | null>(null)
  const shown = lookIn(look, without)
  const said = [shown.time, shown.weather].flatMap((x) => (x && WORD[x]) || []).join(' and ')
  return (
    <dialog ref={ref} aria-label={`Try our ${name}`} onClose={() => { if (open) onClose() }} className="m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-bg p-0 text-ink">
      {open && (
        <div className="flex h-full flex-col">
          <div className="flex min-h-16 shrink-0 items-center gap-3 px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-6">
            <div className="min-w-0 flex-1">
              <h2 className="text-lg leading-tight sm:truncate sm:text-2xl">Our {name}{said && ` ${said}`}</h2>
              <p className="text-sm leading-snug text-ink-2 sm:text-[15px]">Our starting game, with your coin on its signs. <span className="max-sm:hidden">The AI builds yours after the launch, and it will look different.</span></p>
            </div>
            <span ref={setBar} className="contents" />
            <Button size="md" onClick={onClose}>Close</Button>
          </div>
          <Loaded kind={kind} name={name} form={form} look={shown} bar={bar} />
          <div className="flex shrink-0 items-center gap-3 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-6">
            <p className="min-w-0 flex-1 text-sm leading-snug text-ink-2 sm:text-[15px]"><span className="sm:hidden">The AI builds yours after the launch, and it will look different. </span><span className="max-sm:hidden">What you collect in it are practice coins. They are worth nothing.</span></p>
            <Button tone="coin" onClick={onNext}>Next</Button>
          </div>
        </div>
      )}
    </dialog>
  )
}

function Loaded({ kind, form, look, name, bar }: { bar: HTMLElement | null; kind: string; name: string; form: Pick<Form, 'name' | 'symbol' | 'logo' | 'settings'>; look: Look }) {
  const [game, setGame] = useState<TryGame | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [again, setAgain] = useState(0)
  useEffect(() => {
    let live = true
    setError(null)
    api<{ game: TryGame }>(`/api/try/${kind}`).then((r) => { if (live) setGame(r.game) }, (e: unknown) => { if (live) setError(errorText(e)) })
    return () => { live = false }
  }, [kind, again])
  // As it was when it was opened. A game cannot change its light while it runs.
  const [start] = useState({ form, look })
  const draft = useMemo((): (TryIn & Pick<TryGame, 'src'>) | null => game && {
    ...game, setup: { dials: {}, look: start.look, minutes: 0 },
    ...((start.form.name.trim() || start.form.symbol) && { coin: { name: start.form.name.trim() || start.form.symbol, symbol: start.form.symbol || 'COIN', settings: start.form.settings, logo: start.form.logo } }),
  }, [game, start])
  if (!draft) {
    return (
      <div className="grid min-h-0 flex-1 place-items-center bg-[#20242c] p-4">
        <div role="status" className="max-w-sm rounded-3xl bg-surface px-6 py-5 text-center">
          {error ? <div className="space-y-4"><p>{error}</p><Button tone="ink" onClick={() => setAgain((n) => n + 1)}>Try again</Button></div> : <span className="flex items-center gap-3 font-semibold"><Spinner /> Loading {name}</span>}
        </div>
      </div>
    )
  }
  return <Frame game={draft} name={name} bar={bar} />
}

function Frame({ game, name, bar }: { bar: HTMLElement | null; game: TryIn & Pick<TryGame, 'src'>; name: string }) {
  const frame = useRef<HTMLIFrameElement>(null), toast = useToast()
  const { phase, load, reload, muted, setMuted } = useTry(game, frame, {
    paused: false,
    onCoins: useCallback(() => toast('These are practice coins. Nobody can buy them.'), [toast]),
    onBoard: useCallback(() => toast('Practice runs are not ranked.'), [toast]),
  })
  return (
    <div className="relative min-h-0 flex-1 bg-[#20242c]">
      <iframe key={load} ref={frame} title={`${name}, playable game`} src={game.src} sandbox="allow-scripts allow-pointer-lock" allow="fullscreen; gamepad; autoplay" className="absolute inset-0 size-full border-0" />
      {phase !== 'ready' && (
        <div className="absolute inset-0 grid place-items-center bg-[#20242c] p-4">
          <div role="status" className="max-w-sm rounded-3xl bg-surface px-6 py-5 text-center">
            {phase === 'loading' ? <span className="flex items-center gap-3 font-semibold"><Spinner /> Loading {name}</span>
              : <div className="space-y-4"><p>{phase === 'slow' ? 'Still loading. It starts on its own once everything has arrived.' : 'This game did not start. Check your connection, then load it again.'}</p><Button tone="ink" onClick={reload}>Load it again</Button></div>}
          </div>
        </div>
      )}
      {bar && createPortal(<IconButton label={muted ? 'Turn sound on' : 'Turn sound off'} onClick={() => setMuted(!muted)}>{muted ? <MutedIcon /> : <SoundIcon />}</IconButton>, bar)}
    </div>
  )
}
