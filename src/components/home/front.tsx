'use client'

import { useRef, useState } from 'react'
import type { Activity, Pulse } from '@/lib/server/activity'
import type { Place } from '@/lib/server/home'
import type { Idea } from '@/lib/server/ideas'
import { Page } from '../shell'
import { Ideas, type Found } from './ideas'
import { Lately } from './lately'
import { Stage, type Shown } from './stage'

/** The stage and what stands under it: the news of the site, or ideas for a game as long as there is little to tell. An idea shows on the stage what it would start from. */
export function Front({ places, rest, ideas, news }: { places: Place[]; rest: Place[]; ideas: Idea[]; news: { latest: Activity[]; pulse: Pulse } | null }) {
  const [shown, setShown] = useState<Shown>({ id: places[0]?.id ?? '' })
  const panel = useRef<HTMLDivElement>(null), title = useRef<HTMLHeadingElement>(null)
  const onFind = ({ kind, text, loose }: Found) => {
    setShown({ id: `start-${kind}`, idea: { text, loose } })
    // The answer is further up. A screen reader and the keyboard go on from there.
    title.current?.focus({ preventScroll: true })
    panel.current?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
  return (
    <>
      {places.length > 0 && <Page><Stage places={places} rest={rest} shown={shown} onShow={setShown} panel={panel} title={title} /></Page>}
      {news ? <Page className="mt-14"><Lately initial={news} /></Page> : ideas.length > 0 && <Page className="mt-14 sm:mt-16"><Ideas ideas={ideas} picked={shown.idea?.text} onFind={onFind} /></Page>}
    </>
  )
}
