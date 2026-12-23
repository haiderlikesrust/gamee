'use client'

import Image, { type ImageProps } from 'next/image'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { api } from '@/lib/client'
import type { GameCard } from '@/lib/types'
import { cx } from './ui'

// The picture of a coin. It starts as one that we draw ourselves, then comes the title view of the game, and then the
// painted cover, which takes about a minute. Whoever is looking sees each of them arrive without a reload or a jump.

type News = Pick<GameCard, 'cover' | 'coverComing'>

// ---- News ---------------------------------------------------------------------
// One question for all pictures on the page, and only as long as one of them can still change.

const known = new Map<string, News>()
const watched = new Map<string, Set<() => void>>()
let timer: ReturnType<typeof setTimeout> | undefined
const changing = () => [...watched.keys()].filter((mint) => known.get(mint)?.coverComing)

function plan() {
  clearTimeout(timer)
  const open = changing()
  if (open.length) timer = setTimeout(look, open.some((mint) => known.get(mint)!.coverComing === 'painting') ? 4000 : 12_000)
}

async function look() {
  const open = changing().slice(0, 60)
  if (open.length && !document.hidden) {
    try {
      const { covers } = await api<{ covers: Record<string, News> }>(`/api/covers?of=${open.join(',')}`)
      for (const [mint, news] of Object.entries(covers)) tell(mint, news)
    } catch { /* The next look comes anyway. */ }
  }
  plan()
}

function tell(mint: string, { cover, coverComing }: News) {
  const old = known.get(mint)
  if (old?.cover === cover && old.coverComing === coverComing) return
  // A page that was kept from before still has the drawn picture. There is a better one by now.
  if (old?.cover.startsWith('/uploads/') && cover.startsWith('/covers/')) return
  known.set(mint, { cover, coverComing })
  for (const say of watched.get(mint) ?? []) say()
}

function useNews({ mint, cover, coverComing }: Pick<GameCard, 'mint'> & News): News {
  const [subscribe] = useState(() => (say: () => void) => {
    watched.set(mint, (watched.get(mint) ?? new Set()).add(say))
    plan()
    return () => {
      watched.get(mint)?.delete(say)
      if (!watched.get(mint)?.size) watched.delete(mint)
    }
  })
  useEffect(() => { tell(mint, { cover, coverComing }); plan() }, [mint, cover, coverComing])
  return useSyncExternalStore(subscribe, () => known.get(mint), () => undefined) ?? { cover, coverComing }
}

// ---- The picture ----------------------------------------------------------------

type Props = Omit<ImageProps, 'src' | 'alt' | 'fill' | 'width' | 'height' | 'onLoad'> & {
  game: Pick<GameCard, 'mint'> & News
  alt?: string
  /** Says so while the cover is being painted. */
  label?: boolean
}

/** Fills the box around it, which needs a size and `relative`. */
export const Cover = (props: Props) => <Layers key={props.game.mint} {...props} />

function Layers({ game, alt = '', label, className, preload, ...image }: Props) {
  const { cover, coverComing } = useNews(game)
  const [shown, setShown] = useState(cover)
  const [loaded, setLoaded] = useState<string | null>(null)
  // The new picture lies on top of the old one and appears once all of it is there.
  const next = cover === shown ? null : cover
  useEffect(() => {
    if (!next || loaded !== next) return
    const t = setTimeout(() => setShown(next), 900)
    return () => clearTimeout(t)
  }, [next, loaded])
  const layer = cx('object-cover transition duration-700 ease-soft', className)
  // Our own drawing is small already, and packing it again only makes its soft colours blocky.
  const drawn = (src: string) => src.startsWith('/covers/')
  return (
    <>
      <Image key={shown} src={shown} unoptimized={drawn(shown)} alt={alt} fill preload={preload} className={layer} {...image} />
      {next && <Image key={next} src={next} unoptimized={drawn(next)} alt="" fill loading="eager" className={cx(layer, loaded !== next && 'opacity-0')} {...image} onLoad={() => setLoaded(next)} />}
      {label && coverComing === 'painting' && (
        <span className="pointer-events-none absolute bottom-3 left-3 inline-flex h-8 max-w-[calc(100%-1.5rem)] animate-swap items-center gap-2 rounded-full bg-surface pl-3 pr-3.5 text-sm font-medium text-ink-2">
          <span aria-hidden className="size-2 shrink-0 animate-working rounded-full bg-coin" />
          <span className="truncate">Cover is being painted</span>
        </span>
      )}
    </>
  )
}
