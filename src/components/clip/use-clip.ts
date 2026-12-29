'use client'

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { CLIP, readRecorder, type ClipWords, type FromRecorder, type NoClip, type ToRecorder } from '@/lib/clip'
import { canClip, makeClip, type Made } from './make-clip'

export interface ClipOf {
  /** off: nothing recorded yet. has: the last run can become a clip. */
  state: 'off' | 'recording' | 'has' | 'no'
  why: NoClip | null
  /** Counts the runs that can become one, so that a sheet of an old one closes. */
  nr: number
  /** Tell it when a run begins and when it is over. */
  runStart: () => void
  runEnd: () => void
  /** The server says that this player has won. The answer comes a moment after the end. */
  won: () => void
  /** Makes the file on this computer. Throws when it does not work out. */
  make: (signal: AbortSignal, onPart: (part: number) => void) => Promise<Made>
}

type Pieces = Extract<FromRecorder, { is: 'pieces' }>

/** The page side of the recorder in the frame. words: what stands on the clip. */
export function useClip(frame: RefObject<HTMLIFrameElement | null>, words: ClipWords): ClipOf {
  const [now, setNow] = useState<Pick<ClipOf, 'state' | 'why' | 'nr'>>({ state: 'off', why: null, nr: 0 })
  const live = useRef({ words, which: 'best' as 'best' | 'last', on: false })
  useEffect(() => { live.current.words = words })
  /** Somebody waits for pieces, and only then any are read. */
  const asked = useRef<{ ask: string; got: (p: Pieces) => void } | null>(null)
  const post = useCallback((m: ToRecorder) => frame.current?.contentWindow?.postMessage(m, '*'), [frame])

  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return
      // The game is loaded anew, and with the old one its pictures are gone.
      if ((e.data as { t?: unknown } | null)?.t === 'hello') { live.current.on = false; return setNow((s) => (s.state === 'off' ? s : { ...s, state: 'off', why: null })) }
      const m = readRecorder(e.data, asked.current?.ask ?? null)
      if (!m) return
      if (m.is === 'pieces') { const a = asked.current; asked.current = null; return a?.got(m) }
      if (!live.current.on) return
      live.current.on = false
      setNow((s) => (m.is === 'can' ? { state: 'has', why: null, nr: s.nr + 1 } : { ...s, state: 'no', why: m.why }))
    }
    window.addEventListener('message', listen)
    return () => window.removeEventListener('message', listen)
  }, [frame])

  const runStart = useCallback(() => {
    if (!canClip()) return
    live.current.on = true
    live.current.which = 'best'
    setNow((s) => ({ ...s, state: 'recording', why: null }))
    post({ t: 'clip', do: 'start' })
  }, [post])
  const runEnd = useCallback(() => { if (live.current.on) post({ t: 'clip', do: 'end' }) }, [post])
  // Whoever has won wants to see how, and that is the end of it.
  const won = useCallback(() => { live.current.which = 'last' }, [])
  const make = useCallback(async (signal: AbortSignal, onPart: (part: number) => void) => {
    const ask = crypto.randomUUID()
    const got = await new Promise<Pieces>((done, no) => {
      asked.current = { ask, got: (p) => { clearTimeout(t); done(p) } }
      const t = setTimeout(() => { if (asked.current?.ask === ask) asked.current = null; no(new Error('no pieces')) }, CLIP.answer)
      post({ t: 'clip', do: 'give', ask, which: live.current.which })
    })
    signal.throwIfAborted()
    const w = live.current.words, name = `${w.title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'game'}-clip.mp4`
    const own = AbortSignal.any([signal, AbortSignal.timeout(CLIP.make)])
    return makeClip(got, w, name, own, onPart)
  }, [post])
  return { ...now, runStart, runEnd, won, make }
}
