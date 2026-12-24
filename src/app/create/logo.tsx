'use client'

import Image from 'next/image'
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Button, cx, Sheet, useToast } from '@/components/ui'
import { useWallet, WalletCancelled } from '@/components/wallet'
import { api, errorText } from '@/lib/client'
import { TextButton } from '@/components/rules/fields'
import { letterLogo, letterOf } from './letter-logo'

// The logo is stored square, as coin metadata expects, and shown round, as wallets draw it.

const SIZE = 1024
const SMALLEST = 256
const MAX_FILE = 25 * 1024 * 1024

/** The coin as it will look. Before there is a logo it is a blank coin with a slot. */
export function CoinFace({ logo, className, onMissing }: { logo: string; className?: string; onMissing?: () => void }) {
  if (!logo) {
    return (
      <span aria-hidden className={cx('grid shrink-0 place-items-center rounded-full bg-sunken dark:bg-line/60', className)}>
        <span className="h-[46%] w-[15%] rounded-full bg-line dark:bg-bg" />
      </span>
    )
  }
  return <Image src={logo} alt="" width={256} height={256} loading="eager" onError={onMissing} className={cx('shrink-0 rounded-full bg-sunken object-cover', className)} />
}

/** Saves a square picture and says where it is. The upload belongs to a wallet, so somebody without one is asked to connect first. */
function useUpload() {
  const { signIn } = useWallet()
  return async (picture: Blob): Promise<string> => {
    const body = new FormData()
    body.append('file', picture, picture.type === 'image/webp' ? 'logo.webp' : 'logo.png')
    await signIn()
    return (await api<{ path: string }>('/api/upload', { method: 'POST', body })).path
  }
}
const whyNot = (e: unknown) => (e instanceof WalletCancelled ? 'Connect a wallet to upload. It only signs you in.' : errorText(e))

export function LogoField({ logo, name, error, onChange }: { logo: string; /** What a letter is taken from when there is no picture. */ name: string; error?: string; onChange: (path: string) => void }) {
  const file = useRef<HTMLInputElement>(null)
  const change = useRef<HTMLButtonElement>(null)
  const [source, setSource] = useState<{ url: string; w: number; h: number } | null>(null)
  const [drawing, setDrawing] = useState(false)
  const toast = useToast()
  const upload = useUpload()

  useEffect(() => () => { if (source) URL.revokeObjectURL(source.url) }, [source])

  const pick = async (f: File | undefined) => {
    if (file.current) file.current.value = ''
    if (!f) return
    if (f.size > MAX_FILE) return toast('That picture is over 25 MB. Pick a smaller one.', 'bad')
    const url = URL.createObjectURL(f)
    try {
      const img = document.createElement('img')
      img.src = url
      await img.decode()
      if (Math.min(img.naturalWidth, img.naturalHeight) < SMALLEST) throw new Error('small')
      setSource({ url, w: img.naturalWidth, h: img.naturalHeight })
    } catch (e) {
      URL.revokeObjectURL(url)
      toast(e instanceof Error && e.message === 'small' ? `That picture is too small. Use one at least ${SMALLEST} by ${SMALLEST} pixels.` : 'That file could not be opened as a picture. Use a PNG, JPG or WebP.', 'bad')
    }
  }

  /** The ready-made one is a finished logo, so there is nothing to crop. */
  const takeLetter = async () => {
    if (drawing) return
    setDrawing(true)
    try {
      const picture = await letterLogo(name, SIZE)
      if (!picture) throw new Error('This browser could not draw the letter. Upload a picture instead.')
      onChange(await upload(picture))
      // The line that was pressed is gone now.
      change.current?.focus()
    } catch (e) {
      toast(whyNot(e), 'bad')
    } finally {
      setDrawing(false)
    }
  }

  return (
    <div className="flex items-center gap-5 sm:w-52 sm:flex-col sm:gap-4 sm:text-center">
      <CoinFace logo={logo} className="size-24 sm:size-32" onMissing={() => onChange('')} />
      <div>
        <Button ref={change} onClick={() => file.current?.click()} data-problem={error ? '' : undefined} aria-describedby="logo-note" className={cx(error && 'outline-2 outline-down')}>{logo ? 'Change logo' : 'Upload a logo'}</Button>
        <p id="logo-note" className={cx('mt-2 text-[13px]', error ? 'text-down' : 'text-ink-3')}>{error ?? (logo ? 'How your coin looks in wallets, and on posters in the game.' : 'Every coin needs one. PNG, JPG or WebP.')}</p>
        {!logo && letterOf(name) && <TextButton aria-busy={drawing || undefined} onClick={() => void takeLetter()}>{drawing ? 'Making your logo' : <>No picture? Use the letter {letterOf(name)}</>}</TextButton>}
      </div>
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-label="Logo file" onChange={(e) => void pick(e.target.files?.[0])} />
      <Sheet open={!!source} onClose={() => setSource(null)} title="Crop your logo">
        {source && <Cropper source={source} onDone={(path) => { setSource(null); onChange(path) }} />}
      </Sheet>
    </div>
  )
}

function Cropper({ source, onDone }: { source: { url: string; w: number; h: number }; onDone: (path: string) => void }) {
  const save = useUpload()
  const [view, setView] = useState({ zoom: 1, x: 0.5, y: 0.5 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const frame = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)

  // Size of the picture relative to the square. 1 means it just covers it.
  const short = Math.min(source.w, source.h)
  const w = (source.w / short) * view.zoom
  const h = (source.h / short) * view.zoom
  // x and y are 0 to 1 across whatever does not fit, so the picture can never leave a gap.
  const left = -(w - 1) * view.x
  const top = -(h - 1) * view.y
  const clamp = (n: number) => Math.min(1, Math.max(0, n))
  const pan = (dx: number, dy: number) => setView((v) => ({ ...v, x: w > 1.001 ? clamp(v.x - dx / (w - 1)) : 0.5, y: h > 1.001 ? clamp(v.y - dy / (h - 1)) : 0.5 }))

  const move = (e: PointerEvent) => {
    const box = frame.current?.getBoundingClientRect()
    if (!drag.current || !box) return
    pan((e.clientX - drag.current.x) / box.width, (e.clientY - drag.current.y) / box.height)
    drag.current = { x: e.clientX, y: e.clientY }
  }
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowLeft: [0.04, 0], ArrowRight: [-0.04, 0], ArrowUp: [0, 0.04], ArrowDown: [0, -0.04] }[e.key]
    if (!step) return
    e.preventDefault()
    pan(step[0]!, step[1]!)
  }

  const upload = async () => {
    setBusy(true)
    setError(null)
    try {
      const img = document.createElement('img')
      img.src = source.url
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = SIZE
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('This browser could not crop the picture. Try another browser.')
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, left * SIZE, top * SIZE, w * SIZE, h * SIZE)
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.92))
      if (!blob) throw new Error('This browser could not save the crop. Try a smaller picture.')
      onDone(await save(blob))
    } catch (e) {
      setError(whyNot(e))
      setBusy(false)
    }
  }

  return (
    <div>
      <div ref={frame} tabIndex={0} role="group" aria-label="Drag to move the picture, or use the arrow keys" onKeyDown={keys}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY } }}
        onPointerMove={move} onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
        className="relative mx-auto aspect-square w-full max-w-80 cursor-grab touch-none select-none overflow-hidden rounded-[24px] bg-sunken active:cursor-grabbing">
        {/* eslint-disable-next-line @next/next/no-img-element -- a local file that has not been uploaded yet */}
        <img src={source.url} alt="" draggable={false} className="pointer-events-none absolute max-w-none" style={{ width: `${w * 100}%`, height: `${h * 100}%`, left: `${left * 100}%`, top: `${top * 100}%` }} />
        {/* Everything outside the coin is dimmed, so the circle is easy to read on any picture. */}
        <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 size-full" aria-hidden><path d="M0 0h100v100H0Zm50 1a49 49 0 1 0 0 98 49 49 0 0 0 0-98Z" fill="#000" fillOpacity="0.45" fillRule="evenodd" /></svg>
      </div>
      <p className="mt-3 text-center text-sm text-ink-2">Keep what matters inside the circle.</p>
      <label className="mt-3 flex items-center gap-4 text-sm font-semibold">
        Zoom
        <input type="range" min={1} max={4} step={0.01} value={view.zoom} onChange={(e) => setView((v) => ({ ...v, zoom: Number(e.target.value) }))} className="h-10 flex-1 accent-ink" />
      </label>
      {error && <p role="alert" className="mt-3 text-sm font-medium text-down">{error}</p>}
      <Button tone="ink" busy={busy} className="mt-4 w-full" onClick={() => void upload()}>Use this logo</Button>
    </div>
  )
}
