'use client'

import { useEffect, useRef, useState } from 'react'
import { Button, buttonClass, cx, Sheet, Spinner } from '@/components/ui'
import { NO_CLIP } from '@/lib/clip'
import type { Made } from './make-clip'
import type { ClipOf } from './use-clip'

const FilmIcon = () => <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4.5 5.5h7a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2zM13.5 9l4-2.3v6.6l-4-2.3" /></svg>
const canShare = (file: File) => { try { return navigator.canShare?.({ files: [file] }) === true } catch { return false } }

/**
 * "Make a clip" after a run, over the lower edge of the game, with the sheet to look at it, save it and share it. Shows nothing
 * when there is no clip, and one line when this computer cannot record without slowing the game down.
 */
export function ClipButton({ clip, className }: { clip: ClipOf; /** Where it is. It lies in the box of the game. */ className?: string }) {
  const [open, setOpen] = useState(false)
  // A new run has begun, so this one is gone.
  useEffect(() => { if (clip.state === 'recording') setOpen(false) }, [clip.state])
  const told = clip.state === 'no' && (clip.why === 'slow' || clip.why === 'chip') ? NO_CLIP[clip.why] : null
  if (clip.state !== 'has' && !told) return null
  // The sheet is not inside the box: a press goes through that one, and a sheet in it would take none either.
  return <>
    <div className={cx('pointer-events-none absolute bottom-4 right-4 z-10 flex max-w-[min(22rem,calc(100%-2rem))] justify-end', className)}>
      {told ? <p className="rounded-3xl bg-surface px-4 py-2 text-[13px] leading-snug text-ink-2 shadow-float">{told}</p>
        : <button type="button" onClick={() => setOpen(true)} className="pointer-events-auto flex h-11 animate-sheet-in items-center gap-2 rounded-full bg-surface pl-4 pr-5 text-[15px] font-semibold text-ink shadow-float hover:bg-sunken"><FilmIcon />Make a clip</button>}
    </div>
    <Sheet open={open} onClose={() => setOpen(false)} title="Your clip" wide>{open && <Film key={clip.nr} clip={clip} />}</Sheet>
  </>
}

function Film({ clip }: { clip: ClipOf }) {
  const [made, setMade] = useState<(Made & { url: string }) | null>(null)
  const [part, setPart] = useState(0)
  const [broken, setBroken] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const { make } = clip, go = useRef(make)
  useEffect(() => {
    const stop = new AbortController()
    let url: string | null = null
    go.current(stop.signal, (p) => { if (!stop.signal.aborted) setPart(p) }).then((m) => {
      if (stop.signal.aborted) return
      url = URL.createObjectURL(m.file)
      setMade({ ...m, url })
    }, () => { if (!stop.signal.aborted) setBroken(true) })
    return () => { stop.abort(); if (url) URL.revokeObjectURL(url) }
  }, [])
  if (broken) return <p role="alert" className="pb-2">{NO_CLIP.broken}</p>
  if (!made) return (
    <div role="status" className="grid aspect-video place-items-center rounded-control bg-sunken dark:bg-line/50">
      <p className="num flex items-center gap-3 font-semibold"><Spinner />Making your clip, {Math.round(part * 100)}%</p>
    </div>
  )
  const share = () => navigator.share({ files: [made.file] }).catch((e: unknown) => { if ((e as Error)?.name !== 'AbortError') setNote('Sharing did not work here. Save it, and send the file.') })
  return (
    <div>
      <video src={made.url} controls autoPlay loop muted playsInline className={cx('mx-auto block max-h-[60dvh] rounded-control bg-black', made.width > made.height ? 'aspect-video w-full' : 'aspect-[9/16]')} />
      <div className="mt-4 flex flex-wrap gap-2">
        <a href={made.url} download={made.file.name} onClick={() => setNote('Saved to your downloads.')} className={buttonClass('ink', 'lg', 'flex-1')}>Save the video</a>
        {canShare(made.file) && <Button size="lg" className="flex-1" onClick={() => void share()}>Share</Button>}
      </div>
      <p role="status" className="num mt-3 text-[15px] text-ink-2">{note ?? `${Math.round(made.long)} seconds, ${(made.file.size / 1e6).toFixed(1)} MB, no sound. It is only on this computer until you share it.`}</p>
    </div>
  )
}
